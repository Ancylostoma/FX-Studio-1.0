import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { decryptJson, decryptSecret, encryptJson, encryptSecret, hashPassword, pkcePair, safeEqual, verifyPassword } from '../../src/lib/crypto.ts';

describe('credential vault (AES-256-GCM)', () => {
  it('round-trips secrets and uses a fresh IV each time', () => {
    const a = encryptSecret('token-123');
    const b = encryptSecret('token-123');
    expect(a).not.toEqual(b);
    expect(a.startsWith('v1:')).toBe(true);
    expect(a).not.toContain('token-123');
    expect(decryptSecret(a)).toBe('token-123');
    expect(decryptJson(encryptJson({ x: 1 }))).toEqual({ x: 1 });
  });

  it('detects tampering', () => {
    const env = encryptSecret('secreto');
    const parts = env.split(':');
    const data = Buffer.from(parts[3]!, 'base64');
    data[0] = data[0]! ^ 0xff;
    parts[3] = data.toString('base64');
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });

  it('decrypts values written with the previous key during rotation', () => {
    const oldEnvelope = encryptSecret('antiguo', process.env.MARLA_ENCRYPTION_KEY_PREVIOUS!);
    expect(decryptSecret(oldEnvelope)).toBe('antiguo');
    const foreign = encryptSecret('ajeno', Buffer.alloc(32, 9).toString('base64'));
    expect(() => decryptSecret(foreign)).toThrow();
  });
});

describe('passwords and tokens', () => {
  it('hashes with scrypt and verifies', async () => {
    const h = await hashPassword('una contraseña larga');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('una contraseña larga', h)).toBe(true);
    expect(await verifyPassword('otra', h)).toBe(false);
    expect(await verifyPassword('x', 'basura')).toBe(false);
  });

  it('creates RFC 7636 S256 PKCE pairs', () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });

  it('compares in constant time safely', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
