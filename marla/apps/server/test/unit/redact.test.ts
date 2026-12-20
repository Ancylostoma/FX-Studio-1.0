import { describe, expect, it } from 'vitest';
import { redact, redactString } from '../../src/lib/redact.ts';

describe('log redaction', () => {
  it('removes tokens, keys and emails from strings', () => {
    const s = redactString(
      'Authorization: Bearer abcdefghijklmnop sk-ant-api03-ABCDEFGHIJKLMNOP ghp_ABCDEFGHIJKLMNOPQRSTUVWX EAABBBBBBBBBBBBBBBBBBBBBBB ya29.ABCDEFGHIJKLMNOPQRSTUV https://x.test/cb?code=XYZ&state=1 ana@example.com',
    );
    expect(s).not.toMatch(/abcdefghijklmnop|ABCDEFGHIJKLMNOP|EAAB|ya29\.A|XYZ|ana@example\.com/);
    expect(s).toContain('state=1');
  });

  it('redacts secret-looking keys recursively', () => {
    const out = redact({ user: 'ok', password: 'p', nested: { apiKey: 'k', refresh_token: 'r', list: [{ authorization: 'a' }] } });
    expect(out).toEqual({ user: 'ok', password: '[REDACTED]', nested: { apiKey: '[REDACTED]', refresh_token: '[REDACTED]', list: [{ authorization: '[REDACTED]' }] } });
  });
});

describe('key=value secrets in free text', () => {
  it('redacts token/password pairs outside query strings', () => {
    const s = redactString('fallo token=SECRET123 password: "hunter2" {"api_key":"abc"} refresh_token=zzz');
    expect(s).not.toMatch(/SECRET123|hunter2|abc"|zzz/);
    expect(s).toContain('token=[REDACTED]');
  });
});
