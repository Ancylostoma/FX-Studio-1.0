import sharp from 'sharp';
import { mockServer, sendJson } from './helpers.ts';

/** A real picture, different for each colour. */
export const photo = (color = '#c33', format: 'jpeg' | 'png' | 'webp' = 'jpeg', width = 900, height = 600) => sharp({ create: { width, height, channels: 3, background: color } })[format]().toBuffer();

export function multipart(name: string, data: Buffer, type = 'image/jpeg') {
  const b = '----juanita';
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${b}` },
    payload: Buffer.concat([Buffer.from(`--${b}\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: ${type}\r\n\r\n`), data, Buffer.from(`\r\n--${b}--\r\n`)]),
  };
}

/**
 * A pretend Meta: it answers like the documentation says, over real HTTP. SIMULATED: that these tests pass
 * does not prove that the real Meta accepts it. For that a test Page with its own credentials is needed.
 */
export async function pretendMeta() {
  const meta = {
    scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    tasks: ['CREATE_CONTENT'],
    photos: [] as { id: string; form: string }[],
    posts: [] as { id: string; message: string; photos: string[]; created_time: string }[],
    /** Fails the n-th photo, or the post, with this answer. */
    failPhoto: null as null | { nth: number; status: number; error: object },
    failPost: null as null | { status: number; error: object },
    /** The post is made, but the answer never arrives. */
    loseAnswer: false,
    seen: 0,
  };
  const server = await mockServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const path = u.pathname.replace(/^\/v[\d.]+/, '');
    if (path === '/me/permissions') return sendJson(res, 200, { data: meta.scopes.map((permission) => ({ permission, status: 'granted' })) });
    if (path === '/me/accounts') return sendJson(res, 200, { data: [{ id: 'p1', name: 'Mi Negocio', access_token: 'page-token', tasks: meta.tasks }, { id: 'p2', name: 'Otra Página', access_token: 'page-token-2', tasks: meta.tasks }] });
    if (!String(req.headers.authorization).startsWith('Bearer page-token')) return sendJson(res, 401, { error: { code: 190, message: 'Invalid OAuth access token' } });
    if (req.method === 'POST' && path.endsWith('/photos')) {
      meta.seen++;
      if (meta.failPhoto?.nth === meta.seen) return sendJson(res, meta.failPhoto.status, { error: meta.failPhoto.error });
      const id = `ph${meta.photos.length + 1}`;
      meta.photos.push({ id, form: req.body });
      return sendJson(res, 200, { id });
    }
    if (req.method === 'POST' && path.endsWith('/feed')) {
      if (meta.failPost) return sendJson(res, meta.failPost.status, { error: meta.failPost.error });
      const json = String(req.headers['content-type']).includes('json');
      const form = new URLSearchParams(req.body);
      const photos = [...form].filter(([k]) => k.startsWith('attached_media')).map(([, v]) => (JSON.parse(v) as { media_fbid: string }).media_fbid);
      const page = path.split('/')[1]!;
      const post = { id: `${page}_${meta.posts.length + 1}`, message: json ? req.json().message : (form.get('message') ?? ''), photos, created_time: new Date().toISOString() };
      meta.posts.push(post);
      if (meta.loseAnswer) return void res.destroy();
      return sendJson(res, 200, { id: post.id });
    }
    if (path.endsWith('/posts')) return sendJson(res, 200, { data: meta.posts.filter((x) => x.id.startsWith(path.split('/')[1]!)).map(({ photos: _p, ...x }) => x) });
    const post = meta.posts.find((x) => path === `/${x.id}`);
    if (post) return sendJson(res, 200, { id: post.id, message: post.message, created_time: post.created_time, permalink_url: `https://www.facebook.com/${post.id}`, attachments: { data: post.photos.length > 1 ? [{ media_type: 'album', subattachments: { data: post.photos.map(() => ({})) } }] : post.photos.map(() => ({ media_type: 'photo' })) } });
    return sendJson(res, 404, { error: { code: 803, message: 'not found' } });
  });
  return { meta, server };
}
