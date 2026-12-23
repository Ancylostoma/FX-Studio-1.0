import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { config } from '../../src/config.ts';
import { prisma } from '../../src/db.ts';
import { expireMedia, publishable, warningsFor } from '../../src/services/media.ts';
import { createUser, makeApp, resetDb, someAddress } from '../helpers.ts';
import { multipart, photo } from '../fixtures.ts';

let app: FastifyInstance;
beforeAll(async () => void (app = await makeApp()));
afterAll(() => app.close());
beforeEach(resetDb);

async function person() {
  const u = await createUser();
  const remoteAddress = someAddress();
  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, remoteAddress, url, headers: u.auth, payload });
  const upload = (data: Buffer, name = 'foto.jpg', type?: string) => {
    const m = multipart(name, data, type);
    return app.inject({ method: 'POST', remoteAddress, url: '/api/media', headers: { ...u.auth, ...m.headers }, payload: m.payload });
  };
  return { ...u, call, upload };
}

describe('photos', () => {
  it('keeps the original untouched and shows copies without the place where it was taken', async () => {
    const { upload, call } = await person();
    const original = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#48c' } })
      .withExif({ IFD0: { Model: 'Teléfono de Ana' }, IFD3: { GPSLatitude: '23/1 8/1 0/1' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const r = await upload(original, '../../etc/playa.jpg');
    expect(r.statusCode).toBe(200);
    // On its side: what the person sees is upright.
    expect(r.json()).toMatchObject({ mimeType: 'image/jpeg', width: 2000, height: 3000, scanned: false, size: original.length });
    expect(r.json().name).not.toMatch(/[/\\]/);
    expect((await call('GET', `/api/media/${r.json().id}/original`)).rawPayload.equals(original)).toBe(true);

    const view = await app.inject({ url: r.json().viewUrl });
    expect(view.statusCode).toBe(200);
    expect(view.headers['cross-origin-resource-policy']).toBe('cross-origin');
    const meta = await sharp(view.rawPayload).metadata();
    expect(meta).toMatchObject({ width: 683, height: 1024 });
    expect(meta.exif).toBeUndefined();
  });

  it('believes the bytes and not the name, and explains what it cannot take', async () => {
    const { upload } = await person();
    expect((await upload(Buffer.from('<script>alert(1)</script>'), 'foto.jpg')).statusCode).toBe(415);
    expect((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'), 'a.svg')).json().message).toMatch(/Usa JPG, PNG, GIF o WebP/);
    expect((await upload(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic0000')]), 'IMG_1.HEIC')).json().message).toMatch(/HEIC/);
    const whole = await photo();
    expect((await upload(whole.subarray(0, whole.length / 2))).statusCode).toBe(415);
    const png = await upload(await photo('#0a0', 'png'), 'foto.jpg');
    expect(png.json().mimeType).toBe('image/png');
    expect(await prisma.mediaAsset.count()).toBe(1);
  });

  it('a retry of the same photo does not keep it twice, and each person has their room', async () => {
    const a = await person();
    const data = await photo();
    const [one, two] = await Promise.all([a.upload(data), a.upload(data)]);
    expect(one.json().id).toBe(two.json().id);
    expect(await prisma.mediaAsset.count()).toBe(1);

    const before = config.MEDIA_QUOTA_MB;
    config.MEDIA_QUOTA_MB = (data.length + 100) / 1024 / 1024;
    try {
      const more = await Promise.all(['#111', '#222', '#333'].map(async (c) => a.upload(await photo(c))));
      expect(more.every((r) => r.statusCode === 413 && /No queda sitio/.test(r.json().message))).toBe(true);
      expect((await (await person()).upload(data)).statusCode).toBe(200);
    } finally {
      config.MEDIA_QUOTA_MB = before;
    }
  });

  it('an address cannot be guessed, changed nor used after it expires', async () => {
    const { upload, call } = await person();
    const m = (await upload(await photo())).json();
    const other = (await upload(await photo('#abc'))).json();
    const get = async (url: string) => (await app.inject({ url })).statusCode;
    expect(await get(m.thumbUrl)).toBe(200);
    expect(await get(`/api/media/${m.id}/file`)).toBe(403);
    expect(await get(m.thumbUrl.replace(m.id, other.id))).toBe(403);
    expect(await get(m.thumbUrl.replace('v=thumb', 'v=view'))).toBe(403);
    expect(await get(m.thumbUrl.replace(/e=\d+/, 'e=99999999999'))).toBe(403);
    expect(await get(m.thumbUrl.replace('v=thumb', 'v=original'))).toBe(403);
    expect((await app.inject({ url: `/api/media/${m.id}/original` })).statusCode).toBe(401);
    await call('DELETE', `/api/media/${m.id}`);
    expect(await get(m.thumbUrl)).toBe(404);
  });

  it('makes the copy that each place takes, and says it before sending', async () => {
    const { upload } = await person();
    const limits = { types: ['image/jpeg', 'image/png'], maxBytes: 60_000, maxSide: 800, pngMaxBytes: 5000 };
    const noise = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 12 } } }).png().toBuffer();
    const big = (await upload(noise, 'ruido.png')).json();
    const out = await publishable(big.id, limits);
    expect(out.mimeType).toBe('image/jpeg');
    expect(out.data.length).toBeLessThanOrEqual(60_000);
    expect(await sharp(out.data).metadata()).toMatchObject({ width: 800, height: 600 });
    expect(warningsFor(big, limits).join()).toMatch(/más pequeña/);
    const webp = (await upload(await photo('#fff', 'webp', 300, 200), 'a.webp')).json();
    expect((await publishable(webp.id, limits)).mimeType).toBe('image/jpeg');
    expect(warningsFor(webp, limits).join()).toMatch(/JPG.*borrosa/s);
  });

  it('forgets the ones that nobody uses, but not one of an unfinished publication', async () => {
    const { upload, call } = await person();
    const [used, unused] = [(await upload(await photo('#111'))).json(), (await upload(await photo('#222'))).json()];
    await call('POST', '/api/publications', { text: 'Hola', media: [{ id: used.id }] });
    await prisma.mediaAsset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireMedia()).toBe(1);
    expect((await prisma.mediaAsset.findMany()).map((m) => m.id)).toEqual([used.id]);
    expect((await call('DELETE', `/api/media/${used.id}`)).statusCode).toBe(409);
    expect(unused.id).not.toBe(used.id);
  });

  it('with an antivirus, what it finds is not kept, nor what it could not look at', async () => {
    const { upload } = await person();
    const clam = net.createServer((s) => {
      const parts: Buffer[] = [];
      s.on('data', (d) => {
        parts.push(d);
        const all = Buffer.concat(parts);
        if (all.subarray(-4).equals(Buffer.alloc(4))) s.end(all.includes('VIRUS-DE-PRUEBA') ? 'stream: Prueba.Virus FOUND\0' : 'stream: OK\0');
      });
    });
    await new Promise<void>((r) => clam.listen(0, '127.0.0.1', r));
    Object.assign(config, { CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: (clam.address() as AddressInfo).port });
    try {
      expect((await upload(await photo())).json().scanned).toBe(true);
      const bad = await upload(Buffer.concat([await photo('#123'), Buffer.from('VIRUS-DE-PRUEBA')]));
      expect(bad.statusCode).toBe(422);
      expect(bad.json().message).toMatch(/Prueba\.Virus/);
      await new Promise((r) => clam.close(r));
      expect((await upload(await photo('#456'))).statusCode).toBe(503);
      expect(await prisma.mediaAsset.count()).toBe(1);
    } finally {
      Object.assign(config, { CLAMAV_HOST: undefined });
    }
  });
});
