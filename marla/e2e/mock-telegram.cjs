/**
 * A stand-in for Telegram's Bot API, for the end-to-end tests: one bot, that is an administrator of one channel. It
 * keeps what was published, for the test to look at. It does not prove that the real one accepts it.
 */
const KEY = `987654321:AAH${'e2e'.repeat(10)}00`;
const chat = { id: -1001234567890, title: 'Dulces de prueba', type: 'channel', username: 'dulcesdeprueba' };
const posts = [];

exports.KEY = KEY;
exports.telegram = (req, res, raw) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.url === '/telegram/posts') return send(200, posts);
  const [, key, method] = /^\/telegram\/bot([^/]+)\/(\w+)/.exec(req.url) ?? [];
  if (key !== KEY) return send(401, { ok: false, error_code: 401, description: 'Unauthorized' });
  const json = String(req.headers['content-type']).includes('json') ? JSON.parse(raw || '{}') : null;
  const get = (name) => (json ? json[name] : new RegExp(`name="${name}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(raw)?.[1]);
  const say = (result) => send(200, { ok: true, result });
  if (method === 'getMe') return say({ id: 987654321, is_bot: true, first_name: 'Juanita de prueba', username: 'juanita_prueba_bot' });
  if (method === 'getUpdates') return say((get('offset') ?? 0) > 5 ? [] : [{ update_id: 5, my_chat_member: { chat } }]);
  if (![String(chat.id), `@${chat.username}`].includes(String(get('chat_id')))) return send(400, { ok: false, error_code: 400, description: 'Bad Request: chat not found' });
  if (method === 'getChat') return say(chat);
  if (method === 'getChatMember') return say({ status: 'administrator', can_post_messages: true });
  const media = method === 'sendMediaGroup' ? JSON.parse(get('media')) : null;
  posts.push({ text: media ? media[0].caption : (get('text') ?? get('caption') ?? ''), photos: media ? media.length : method === 'sendPhoto' ? 1 : 0 });
  const sent = { message_id: posts.length + 40, chat };
  return say(media ? media.map((_, i) => ({ ...sent, message_id: sent.message_id + i })) : sent);
};
