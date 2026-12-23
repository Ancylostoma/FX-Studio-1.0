import type { FastifyReply, FastifyRequest } from 'fastify';
import { corsOrigins } from '../config.ts';
import { onUserEvent } from '../services/events.ts';

/** What happens in Juanita, as it happens, for whoever has a screen open (web, app or the extension's panel). */
export async function streamEvents(req: FastifyRequest, reply: FastifyReply) {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    // Hijacked responses bypass @fastify/cors: only echo allow-listed origins (never arbitrary ones).
    ...(req.headers.origin && corsOrigins.includes(req.headers.origin)
      ? { 'access-control-allow-origin': req.headers.origin, 'access-control-allow-credentials': 'true', vary: 'Origin' }
      : {}),
  });
  res.write(`event: ready\ndata: {}\n\n`);
  const off = onUserEvent(req.user!.id, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(`: ping\n\n`), 25_000);
  req.raw.on('close', () => {
    clearInterval(ping);
    off();
  });
}
