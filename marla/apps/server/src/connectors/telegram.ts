import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { config } from '../config.ts';
import { asObject, prisma, type Prisma } from '../db.ts';
import { badRequest } from '../lib/errors.ts';
import { fetchWithRetry, HttpError, NetworkError } from '../lib/http.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, type ConnectorCheckResult } from './base.ts';
import type { PhotoFile } from './facebook.ts';

/* Telegram, with a bot of the person: https://core.telegram.org/bots/api
 *
 * They create the bot with @BotFather and make it an administrator of their channel, or a member of their group. The bot
 * only writes where it was put. It never gets into their account, does not read their chats, and cannot read back what a
 * channel has: what is known of a post is the number that Telegram gave it when it accepted it. */

export interface TelegramChat {
  id: string;
  title: string;
  kind: 'channel' | 'group';
  /** Of the public ones, without @. */
  username: string | null;
  /** Whether Telegram says that the bot may write there. */
  can: boolean;
}
export interface TelegramConfig {
  bot?: { id: string; name: string; username: string };
  chats?: TelegramChat[];
  /** Up to where the news of the bot have been read. */
  offset?: number;
}

/** What fits: 4096 letters alone, 1024 when it goes with photos, and up to 10 photos together. */
export const TEXT_LENGTH = 4096;
export const CAPTION_LENGTH = 1024;

/** What Telegram answered, in words that help. */
export class TelegramError extends HttpError {
  constructor(status: number, said: string, wait?: number) {
    super(status, explain(status, said, wait));
  }
}

function explain(status: number, said: string, wait?: number): string {
  if (status === 401 || status === 404) return 'Telegram no reconoce la clave de tu bot. Pide otra en @BotFather (/token) y ponla en Conexiones → Telegram.';
  if (status === 409) return 'Otro programa está usando ese mismo bot. Crea uno solo para Juanita en @BotFather.';
  if (status === 429) return `Telegram pide ir más despacio${wait ? `: espera ${wait < 90 ? `${wait} segundos` : `${Math.ceil(wait / 60)} minutos`}` : ' y probar dentro de un rato'}.`;
  if (/chat not found|upgraded to a supergroup/i.test(said)) return 'Telegram no encuentra ese canal. En Conexiones → Telegram pulsa «Buscar mis canales».';
  if (status === 403 || /not enough rights|need administrator|CHAT_ADMIN_REQUIRED|CHAT_WRITE_FORBIDDEN|not a member/i.test(said)) return 'Tu bot no puede escribir ahí. Hazlo administrador del canal, con permiso para publicar mensajes.';
  if (/too long/i.test(said)) return `El texto es demasiado largo para Telegram (${CAPTION_LENGTH} letras con fotos, ${TEXT_LENGTH} sin ellas).`;
  return `Telegram respondió: ${said}`;
}

type Me = { id: number; first_name: string; username: string };
type RawChat = { id: number; type: string; title?: string; username?: string };
type Member = { status: string; can_post_messages?: boolean; can_send_messages?: boolean };
type Update = { update_id: number } & Partial<Record<'my_chat_member' | 'channel_post' | 'message', { chat: RawChat }>>;

export class TelegramClient {
  constructor(private token: string) {}

  private async call<T>(method: string, body: Record<string, unknown> | FormData = {}, sends = false): Promise<T> {
    const form = body instanceof FormData;
    const res = await fetchWithRetry(`${config.TELEGRAM_API_URL.replace(/\/+$/, '')}/bot${this.token}/${method}`, {
      method: 'POST',
      body: form ? body : JSON.stringify(body),
      headers: form ? {} : { 'content-type': 'application/json' },
      // What publishes is never repeated by itself: a lost answer does not mean that it did not come out.
      ...(sends ? { attempts: 1, timeoutMs: 90_000 } : { attempts: 2 }),
    }).catch((err: unknown) => {
      if (err instanceof NetworkError) throw new NetworkError('No pude llegar a Telegram. Mira si tienes internet y prueba otra vez.', { cause: err });
      throw err;
    });
    const text = await res.text();
    let r: { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } } = {};
    try {
      r = JSON.parse(text) as typeof r;
    } catch {
      /* not the JSON of the API */
    }
    if (!res.ok || !r.ok) throw new TelegramError(res.ok ? 502 : res.status, redactString(r.description ?? `error ${res.status}`).slice(0, 300), r.parameters?.retry_after);
    return r.result as T;
  }

  me = () => this.call<Me>('getMe');
  chat = (id: string) => this.call<RawChat>('getChat', { chat_id: id });
  member = (chat: string, user: string) => this.call<Member>('getChatMember', { chat_id: chat, user_id: Number(user) });
  updates = (offset?: number) => this.call<Update[]>('getUpdates', { offset, timeout: 0, limit: 100, allowed_updates: ['my_chat_member', 'channel_post', 'message'] });

  /** External action — only invoked by the approval executor. Gives back the number of the message. */
  async publish(chat: string, text: string, photos: PhotoFile[] = []): Promise<number> {
    if (!photos.length) return (await this.call<{ message_id: number }>('sendMessage', { chat_id: chat, text }, true)).message_id;
    const form = new FormData();
    form.set('chat_id', chat);
    const file = (p: PhotoFile) => new Blob([new Uint8Array(p.data)], { type: p.mimeType });
    if (photos.length === 1) {
      if (text) form.set('caption', text);
      form.set('photo', file(photos[0]!), photos[0]!.name);
      return (await this.call<{ message_id: number }>('sendPhoto', form, true)).message_id;
    }
    // Telegram shows under the album the words of its first photo.
    form.set('media', JSON.stringify(photos.map((_, i) => ({ type: 'photo', media: `attach://photo${i}`, ...(i === 0 && text ? { caption: text } : {}) }))));
    photos.forEach((p, i) => form.set(`photo${i}`, file(p), p.name));
    return (await this.call<{ message_id: number }[]>('sendMediaGroup', form, true))[0]!.message_id;
  }
}

export function telegramClient(c: Pick<ConnectorAccount, 'encryptedCredentials'>) {
  const creds = credentialsOf<{ token: string }>(c);
  if (!creds?.token) throw new Error('El bot de Telegram no está conectado');
  return new TelegramClient(creds.token);
}

/** The key of the bot, also when they paste the whole message of @BotFather. */
export function botToken(pasted: string): string {
  const token = /\d{6,}:[A-Za-z0-9_-]{30,}/.exec(pasted)?.[0];
  if (!token) throw badRequest('Eso no parece la clave de un bot. Es la que te da @BotFather, con números, dos puntos y letras: 123456789:AAH…');
  return token;
}

export const chatsOf = (c: Pick<ConnectorAccount, 'config'>) => asObject<TelegramConfig>(c.config).chats ?? [];
/** Where a message is seen: a public address, or the one that opens it for those who are inside. */
export const messageUrl = (chat: Pick<TelegramChat, 'id' | 'username'>, message: number) => `https://t.me/${chat.username ?? `c/${chat.id.replace(/^-100/, '')}`}/${message}`;
export const chatUrl = (chat: Pick<TelegramChat, 'username'>) => (chat.username ? `https://t.me/${chat.username}` : null);

/** Asks Telegram whether the bot may write there. Null: it is not in there. */
async function look(t: TelegramClient, bot: string, id: string): Promise<TelegramChat | null> {
  try {
    const chat = await t.chat(id);
    if (chat.type === 'private') return null;
    const m = await t.member(String(chat.id), bot);
    if (['left', 'kicked'].includes(m.status)) return null;
    const kind = chat.type === 'channel' ? 'channel' : 'group';
    const boss = m.status === 'creator' || (m.status === 'administrator' && (kind === 'group' || m.can_post_messages === true));
    return { id: String(chat.id), title: (chat.title ?? chat.username ?? 'Telegram').slice(0, 150), kind, username: chat.username ?? null, can: boss || (kind === 'group' && (m.status === 'member' || (m.status === 'restricted' && m.can_send_messages === true))) };
  } catch (err) {
    // "Chat not found" and "the bot is not in there" are answers. Anything else is not known, and is said.
    if (err instanceof TelegramError && [400, 403].includes(err.status)) return null;
    throw err;
  }
}

const save = (c: ConnectorAccount, cfg: TelegramConfig) => prisma.connectorAccount.update({ where: { id: c.id }, data: { config: { ...asObject<TelegramConfig>(c.config), ...cfg } as unknown as Prisma.InputJsonValue } });

/** The key works: whose it is, and what is known of each channel is asked again. */
export async function verifyTelegram(c: ConnectorAccount): Promise<ConnectorAccount> {
  const t = telegramClient(c);
  const me = await t.me();
  const bot = { id: String(me.id), name: me.first_name, username: me.username };
  const chats = await Promise.all(chatsOf(c).map((x) => look(t, bot.id, x.id)));
  return save(c, { bot, chats: chats.filter((x) => x !== null) });
}

/**
 * The channels and groups where the bot was put. Telegram only tells it as news, and keeps them for one day; a channel
 * from before shows up when something is published in it.
 */
export async function findChats(c: ConnectorAccount): Promise<ConnectorAccount> {
  const t = telegramClient(c);
  const row = await verifyTelegram(c);
  const cfg = asObject<TelegramConfig>(row.config);
  const known = new Map((cfg.chats ?? []).map((x) => [x.id, x]));
  const seen = new Set<string>();
  let offset = cfg.offset;
  for (let page = 0; page < 20; page++) {
    const news = await t.updates(offset);
    for (const u of news) {
      const chat = (u.my_chat_member ?? u.channel_post ?? u.message)?.chat;
      if (chat && chat.type !== 'private') seen.add(String(chat.id));
      offset = u.update_id + 1;
    }
    if (news.length < 100) break;
  }
  for (const id of seen) {
    const chat = known.has(id) ? null : await look(t, cfg.bot!.id, id);
    if (chat) known.set(id, chat);
  }
  return save(row, { chats: [...known.values()], offset });
}

/** A public channel by its name: @micanal, t.me/micanal. */
export async function addChat(c: ConnectorAccount, said: string): Promise<ConnectorAccount> {
  if (/t\.me\/(\+|joinchat)/i.test(said)) throw badRequest('Ese es un enlace de invitación, de un canal privado. Haz administrador a tu bot, publica algo en el canal y pulsa «Buscar mis canales».');
  const name = /^(?:https?:\/\/)?(?:t\.me\/|@)?([A-Za-z]\w{3,31})\/?$/.exec(said.trim())?.[1];
  if (!name) throw badRequest('Escribe el nombre público del canal, por ejemplo @micanal.');
  const row = await verifyTelegram(c);
  const chat = await look(telegramClient(c), asObject<TelegramConfig>(row.config).bot!.id, `@${name}`);
  if (!chat) throw badRequest(`No veo a tu bot en @${name}. Abre el canal en Telegram → Administradores → Añadir, busca tu bot y vuelve aquí.`);
  return save(row, { chats: [...chatsOf(row).filter((x) => x.id !== chat.id), chat] });
}

export async function checkTelegram(c: ConnectorAccount): Promise<ConnectorCheckResult> {
  const chats = chatsOf(await verifyTelegram(c));
  const can = chats.filter((x) => x.can);
  return {
    ok: true,
    summary: chats.length ? `Tu bot puede publicar en ${can.length} de ${chats.length} ${chats.length === 1 ? 'sitio' : 'sitios'}` : 'El bot funciona. Falta ponerlo en tu canal',
    items: chats.map((x) => ({ title: `${x.title}${x.can ? '' : ' (tu bot no puede escribir ahí)'}`, url: chatUrl(x) })),
    changes: [],
  };
}
