import { createHash, createHmac, hkdfSync } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { MAX_PHOTOS, MEDIA_TYPES } from '@marla/shared';
import type { MediaAsset } from '../generated/prisma/client.ts';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { scanBytes } from '../lib/antivirus.ts';
import { safeEqual } from '../lib/crypto.ts';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.ts';
import type { NeutralImage } from '../ai/types.ts';
import { recordActivity } from './audit.ts';

/* Photos of each person. They live in the database: the API and the worker share it and the encrypted
 * backups already cover it. The original stays as it came, and only its owner can get it. What Juanita
 * shows, sends to the AI or publishes are copies without the place, the phone or the date it was taken. */

const MB = 1024 * 1024;
/** A small file can unfold into a gigantic picture: that is refused before unfolding it. */
const MAX_PIXELS = 80_000_000;
const URL_MINUTES = 60;
const FORMATS: Record<string, (typeof MEDIA_TYPES)[number]> = { jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

export type Variant = 'thumb' | 'view' | 'publish';
export interface MediaLimits {
  types: string[];
  maxBytes: number;
  /** Bigger pictures are sent smaller: the destination would do it anyway, and worse. */
  maxSide: number;
  /** Above this, the destination spoils a PNG: it goes as JPEG. */
  pngMaxBytes?: number;
}

const expiry = () => new Date(Date.now() + config.MEDIA_KEEP_DAYS * 86400_000);
const open = (data: Buffer | Uint8Array, animated = false) => sharp(data, { limitInputPixels: MAX_PIXELS, animated, failOn: 'error' });

/** Reads the bytes, not the name nor what the browser says it is. */
async function inspect(data: Buffer) {
  const refuse = (why: string) => new AppError(415, 'not_a_photo', why);
  let meta: Metadata;
  try {
    meta = await open(data, true).metadata();
  } catch {
    const heic = data.subarray(4, 12).toString('latin1');
    throw refuse(/^ftyp(heic|heix|hevc|mif1|msf1)/.test(heic) ? 'Esta foto está en formato HEIC, que Facebook y Juanita no aceptan. Guárdala o compártela como JPG y vuelve a subirla.' : 'Ese archivo no es una foto o está dañado. Sirven JPG, PNG, GIF y WebP.');
  }
  const mimeType = FORMATS[meta.format ?? ''];
  if (!mimeType) throw refuse('Ese formato no sirve. Usa JPG, PNG, GIF o WebP.');
  const turned = (meta.orientation ?? 1) >= 5; // taken with the phone on its side
  const height = meta.pageHeight ?? meta.height;
  return { mimeType, width: turned ? height : meta.width, height: turned ? meta.width : height, animated: (meta.pages ?? 1) > 1 };
}

async function copies(data: Buffer) {
  const base = open(data).rotate();
  try {
    const [thumb, view] = await Promise.all([
      base.clone().resize(320, 320, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 72 }).toBuffer(),
      base.clone().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 82 }).toBuffer(),
    ]);
    return { thumb, view };
  } catch {
    throw new AppError(415, 'not_a_photo', 'La foto está incompleta o dañada. Vuelve a subirla.');
  }
}

export async function storageUsed(userId: string): Promise<number> {
  return (await prisma.mediaAsset.aggregate({ where: { userId }, _sum: { size: true } }))._sum.size ?? 0;
}

/** Keeps a photo. Sending the same one again (a retry, for example) gives back the one that is already there. */
export async function saveMedia(userId: string, name: string, data: Buffer): Promise<MediaAsset> {
  if (!data.length) throw badRequest('El archivo está vacío');
  if (data.length > config.MEDIA_MAX_MB * MB) throw new AppError(413, 'too_big', `La foto pesa más de ${config.MEDIA_MAX_MB} MB`);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const known = await prisma.mediaAsset.findUnique({ where: { userId_sha256: { userId, sha256 } } });
  if (known) return prisma.mediaAsset.update({ where: { id: known.id }, data: { expiresAt: expiry() } });

  const info = await inspect(data);
  let scan: string | null;
  try {
    scan = await scanBytes(data);
  } catch (err) {
    throw new AppError(503, 'antivirus_down', `No he podido revisar la foto con el antivirus (${(err as Error).message}). No la he guardado; prueba dentro de un momento.`);
  }
  if (scan && scan !== 'clean') throw new AppError(422, 'infected', `El antivirus ha encontrado algo en ese archivo (${scan}). No lo he guardado.`);
  const { thumb, view } = await copies(data);

  const clean = name.replace(/[\p{Cc}/\\]+/gu, ' ').trim().slice(0, 150) || 'foto';
  const bytes = (b: Buffer) => new Uint8Array(b);
  return prisma.$transaction(async (tx) => {
    // One at a time for each person: several uploads at once cannot go over the limit together.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const same = await tx.mediaAsset.findUnique({ where: { userId_sha256: { userId, sha256 } } });
    if (same) return same;
    const used = (await tx.mediaAsset.aggregate({ where: { userId }, _sum: { size: true } }))._sum.size ?? 0;
    if (used + data.length > config.MEDIA_QUOTA_MB * MB) throw new AppError(413, 'no_room', `No queda sitio: tienes ${Math.round(used / MB)} de ${config.MEDIA_QUOTA_MB} MB en fotos. Borra alguna en «Publicaciones».`);
    return tx.mediaAsset.create({
      data: {
        userId,
        sha256,
        name: clean,
        size: data.length,
        ...info,
        scan: scan ?? 'not_scanned',
        expiresAt: expiry(),
        blobs: {
          create: [
            { variant: 'original', mimeType: info.mimeType, data: bytes(data) },
            { variant: 'thumb', mimeType: 'image/jpeg', data: bytes(thumb) },
            { variant: 'view', mimeType: 'image/jpeg', data: bytes(view) },
          ],
        },
      },
    });
  });
}

/** The person's photos with those ids, in that order. Somebody else's do not exist for them. */
export async function ownMedia(userId: string, ids: string[]): Promise<MediaAsset[]> {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_PHOTOS) throw badRequest(`Como mucho ${MAX_PHOTOS} fotos`);
  if (!unique.length) return [];
  const rows = await prisma.mediaAsset.findMany({ where: { userId, id: { in: unique } } });
  if (rows.length !== unique.length) throw notFound('Foto');
  await prisma.mediaAsset.updateMany({ where: { id: { in: unique } }, data: { expiresAt: expiry() } });
  return unique.map((id) => rows.find((r) => r.id === id)!);
}

async function bytesOf(assetId: string, variant: 'original' | 'thumb' | 'view') {
  const b = await prisma.mediaBlob.findUnique({ where: { assetId_variant: { assetId, variant } } });
  if (!b) throw notFound('Foto');
  return { mimeType: b.mimeType, data: Buffer.from(b.data) };
}

export const originalOf = (assetId: string) => bytesOf(assetId, 'original');

/** The copy that leaves Juanita: turned the right way, without hidden data and within what the destination takes. */
export async function publishable(assetId: string, limits: MediaLimits): Promise<{ mimeType: string; data: Buffer }> {
  const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
  const { data } = await bytesOf(assetId, 'original');
  const fits = (b: Buffer) => b.length <= limits.maxBytes;
  if (asset.animated && limits.types.includes('image/gif')) {
    const gif = await open(data, true).resize(limits.maxSide, limits.maxSide, { fit: 'inside', withoutEnlargement: true }).gif().toBuffer();
    if (fits(gif)) return { mimeType: 'image/gif', data: gif };
  }
  const base = open(data).rotate().resize(limits.maxSide, limits.maxSide, { fit: 'inside', withoutEnlargement: true });
  if (asset.mimeType === 'image/png' && limits.types.includes('image/png')) {
    const png = await base.clone().png().toBuffer();
    if (png.length <= (limits.pngMaxBytes ?? limits.maxBytes)) return { mimeType: 'image/png', data: png };
  }
  for (const quality of [90, 80, 65, 50]) {
    const jpeg = await base.clone().flatten({ background: '#fff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (fits(jpeg)) return { mimeType: 'image/jpeg', data: jpeg };
  }
  throw new AppError(422, 'photo_too_big', `«${asset.name}» no cabe en lo que acepta el destino ni haciéndola más pequeña.`);
}

/** What the person should know before sending these photos to a place with these limits. */
export function warningsFor(asset: Pick<MediaAsset, 'mimeType' | 'size' | 'width' | 'height' | 'animated'>, limits: MediaLimits): string[] {
  const out: string[] = [];
  if (!limits.types.includes(asset.mimeType)) out.push(`Se enviará como JPG: el destino no acepta ${asset.mimeType.split('/')[1]!.toUpperCase()}.`);
  if (asset.size > limits.maxBytes || Math.max(asset.width, asset.height) > limits.maxSide) out.push(`Se enviará más pequeña (hasta ${limits.maxSide} píxeles y ${Math.round(limits.maxBytes / MB)} MB).`);
  if (Math.max(asset.width, asset.height) < 500) out.push('Es pequeña y puede verse borrosa.');
  if (asset.animated && !limits.types.includes('image/gif')) out.push('Se verá quieta: el destino no acepta animaciones.');
  return out;
}

/** The pictures as the AI gets them. */
export async function imagesForAi(ids: string[]): Promise<NeutralImage[]> {
  return Promise.all(ids.map(async (id) => ({ mimeType: 'image/jpeg', data: (await bytesOf(id, 'view')).data.toString('base64') })));
}

/* ------------------------------ Addresses ------------------------------ */

const key = Buffer.from(hkdfSync('sha256', Buffer.from(config.MARLA_ENCRYPTION_KEY, 'base64'), '', 'juanita media urls', 32));
const sign = (id: string, variant: Variant, until: number) => createHmac('sha256', key).update(`${id}.${variant}.${until}`).digest('base64url');

/** An address that opens one copy of one photo for an hour, so that a page or an app can show it. */
export function mediaUrl(id: string, variant: Variant): string {
  // Rounded to the half hour: the same address for a while, so that the browser does not download it again.
  const half = 30 * 60;
  const until = (Math.floor(Date.now() / 1000 / half) + 1) * half + URL_MINUTES * 60;
  return `/api/media/${id}/file?v=${variant}&e=${until}&s=${sign(id, variant, until)}`;
}

export async function openSigned(id: string, q: { v?: string; e?: string; s?: string }) {
  const variant = q.v as Variant;
  const until = Number(q.e);
  if (!['thumb', 'view', 'publish'].includes(variant) || !Number.isInteger(until) || !safeEqual(sign(id, variant, until), String(q.s ?? ''))) throw new AppError(403, 'bad_link', 'Este enlace no vale');
  if (until * 1000 < Date.now()) throw new AppError(410, 'link_expired', 'Este enlace ha caducado');
  return { seconds: until - Math.floor(Date.now() / 1000), ...(variant === 'publish' ? await publishable(id, BROWSER_LIMITS) : await bytesOf(id, variant)) };
}

/** Facebook's web page takes these. The API has its own (see destinations.ts). */
export const BROWSER_LIMITS: MediaLimits = { types: ['image/jpeg', 'image/png', 'image/gif'], maxBytes: 10 * MB, maxSide: 2048 };

export const publicMedia = (a: MediaAsset) => ({
  id: a.id,
  name: a.name,
  mimeType: a.mimeType,
  size: a.size,
  width: a.width,
  height: a.height,
  animated: a.animated,
  scanned: a.scan === 'clean',
  expiresAt: a.expiresAt,
  createdAt: a.createdAt,
  thumbUrl: mediaUrl(a.id, 'thumb'),
  viewUrl: mediaUrl(a.id, 'view'),
});

/* ------------------------------ Cleaning ------------------------------ */

const UNFINISHED = ['draft_created', 'media_ready', 'destination_checking', 'waiting_approval', 'ready_to_publish', 'publishing', 'partially_completed', 'failed', 'user_assistance_required'];

export async function deleteMedia(userId: string, id: string) {
  const a = await prisma.mediaAsset.findFirst({ where: { id, userId }, include: { publications: { include: { publication: { select: { status: true } } } } } });
  if (!a) throw notFound('Foto');
  if (a.publications.some((p) => UNFINISHED.includes(p.publication.status))) throw conflict('Esta foto está en una publicación sin terminar. Quítala de ahí primero.');
  await prisma.$transaction([prisma.publicationMedia.deleteMany({ where: { assetId: id } }), prisma.mediaAsset.delete({ where: { id } })]);
  await recordActivity({ userId, type: 'media.deleted', summary: `Borraste la foto «${a.name}»` });
}

/** Photos that nobody has used for months, except the ones that a publication under way still needs. */
export async function expireMedia(now = new Date()): Promise<number> {
  const old = await prisma.mediaAsset.findMany({ where: { expiresAt: { lt: now }, publications: { none: { publication: { status: { in: UNFINISHED } } } } }, select: { id: true }, take: 500 });
  const ids = old.map((a) => a.id);
  if (!ids.length) return 0;
  const [, r] = await prisma.$transaction([prisma.publicationMedia.deleteMany({ where: { assetId: { in: ids } } }), prisma.mediaAsset.deleteMany({ where: { id: { in: ids } } })]);
  return r.count;
}
