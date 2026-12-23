import net from 'node:net';
import { config } from '../config.ts';

/**
 * Asks clamd (ClamAV) about some bytes with its INSTREAM command. Returns null when no antivirus is
 * configured, "clean", or the name of what it found. If it is configured and does not answer, it throws:
 * a file that could not be checked is not kept.
 */
export async function scanBytes(data: Buffer, timeoutMs = 20_000): Promise<string | null> {
  if (!config.CLAMAV_HOST) return null;
  const answer = await new Promise<string>((resolve, reject) => {
    const socket = net.connect(config.CLAMAV_PORT, config.CLAMAV_HOST!);
    let text = '';
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('el antivirus no contesta')));
    socket.on('error', reject);
    socket.on('data', (d) => (text += d.toString('utf8')));
    socket.on('close', () => resolve(text));
    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      for (let i = 0; i < data.length; i += 65_536) {
        const chunk = data.subarray(i, i + 65_536);
        const size = Buffer.alloc(4);
        size.writeUInt32BE(chunk.length);
        socket.write(size);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
  });
  if (/\bOK\b/.test(answer)) return 'clean';
  const found = /stream: (.+) FOUND/.exec(answer)?.[1];
  if (found) return found;
  throw new Error(`respuesta inesperada del antivirus: ${answer.slice(0, 80)}`);
}
