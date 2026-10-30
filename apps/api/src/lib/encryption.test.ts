import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createEncryptor } from './encryption';

const enc = createEncryptor(randomBytes(32).toString('base64'));

describe('encryption', () => {
  it('round-trips and never produces the same ciphertext twice', () => {
    const a = enc.encrypt('JBSWY3DPEHPK3PXP');
    const b = enc.encrypt('JBSWY3DPEHPK3PXP');
    expect(a).not.toBe(b);
    expect(enc.decrypt(a)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('detects tampering', () => {
    const parts = enc.encrypt('secret').split('.');
    parts[3] = Buffer.from('other').toString('base64url');
    expect(() => enc.decrypt(parts.join('.'))).toThrow();
  });

  it('cannot be read with a different key', () => {
    const other = createEncryptor(randomBytes(32).toString('base64'));
    expect(() => other.decrypt(enc.encrypt('secret'))).toThrow();
  });
});
