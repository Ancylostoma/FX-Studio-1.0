import { createSign } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import type { NotificationKind } from '@marla/shared';
import { config } from '../config.ts';
import { prisma, isUniqueViolation } from '../db.ts';
import { fetchJson } from '../lib/http.ts';
import { errorMessage } from '../lib/errors.ts';
import { publishEvent } from './events.ts';

export interface NotifyInput {
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string;
  important?: boolean;
  /** Same key → only one notification is created (avoids duplicates from repeated checks). */
  dedupeKey?: string;
}

export const emailConfigured = () => Boolean(config.SMTP_HOST && config.SMTP_FROM);
export const pushConfigured = () =>
  Boolean(config.FCM_PROJECT_ID && config.FCM_CLIENT_EMAIL && config.FCM_PRIVATE_KEY);

export async function notify(input: NotifyInput) {
  let row;
  try {
    row = await prisma.notification.create({
      data: {
        userId: input.userId,
        kind: input.kind,
        title: input.title.slice(0, 200),
        body: input.body.slice(0, 4000),
        link: input.link ?? null,
        important: input.important ?? false,
        dedupeKey: input.dedupeKey ?? null,
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) return null; // already notified
    throw err;
  }

  const delivered: string[] = ['in_app'];
  await publishEvent(input.userId, {
    type: 'notification',
    notificationId: row.id,
    title: row.title,
    kind: input.kind,
  });

  const user = await prisma.user.findUnique({ where: { id: input.userId } });
  if (user) {
    const external = input.important || input.kind === 'approval' || input.kind === 'deadline' || input.kind === 'briefing';
    if (external && user.notifyEmail && emailConfigured()) {
      try {
        await sendEmail(user.email, input.title, input.body);
        delivered.push('email');
      } catch (err) {
        delivered.push(`email_failed:${errorMessage(err).slice(0, 80)}`);
      }
    }
    if (external && user.notifyPush && pushConfigured()) {
      const devices = await prisma.pushDevice.findMany({ where: { userId: user.id, platform: 'android' } });
      for (const d of devices) {
        try {
          await sendFcm(d.token, input.title, input.body, input.link);
          delivered.push('push');
        } catch (err) {
          delivered.push(`push_failed:${errorMessage(err).slice(0, 80)}`);
        }
      }
    }
  }
  if (delivered.length > 1) {
    await prisma.notification.update({ where: { id: row.id }, data: { deliveredVia: delivered } });
  }
  return row;
}

/* ------------------------------- Email ------------------------------- */

let transporter: Transporter | null = null;
async function sendEmail(to: string, subject: string, text: string) {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
    });
  }
  await transporter.sendMail({ from: config.SMTP_FROM, to, subject: `Juanita: ${subject}`, text });
}

/* ---------------------- Firebase Cloud Messaging v1 ------------------- */

let fcmToken: { value: string; exp: number } | null = null;

async function fcmAccessToken(): Promise<string> {
  if (fcmToken && fcmToken.exp > Date.now() + 60_000) return fcmToken.value;
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claims = Buffer.from(
    JSON.stringify({
      iss: config.FCM_CLIENT_EMAIL,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  ).toString('base64url');
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const key = (config.FCM_PRIVATE_KEY ?? '').replace(/\\n/g, '\n');
  const jwt = `${header}.${claims}.${signer.sign(key).toString('base64url')}`;
  const { data } = await fetchJson<{ access_token: string; expires_in: number }>('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  fcmToken = { value: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

async function sendFcm(token: string, title: string, body: string, link?: string) {
  const access = await fcmAccessToken();
  await fetchJson(`https://fcm.googleapis.com/v1/projects/${config.FCM_PROJECT_ID}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body: body.slice(0, 240) },
        data: link ? { link } : {},
        android: { priority: 'high' },
      },
    }),
  });
}
