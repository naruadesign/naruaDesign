import { describe, expect, it } from 'vitest';
import { argon2Hasher, verifyAgainstDummy } from './password';

describe('argon2Hasher', () => {
  it('hashes with argon2id and verifies', async () => {
    const hash = await argon2Hasher.hash('correct horse battery');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await argon2Hasher.verify(hash, 'correct horse battery')).toBe(true);
    expect(await argon2Hasher.verify(hash, 'wrong')).toBe(false);
    expect(argon2Hasher.needsRehash(hash)).toBe(false);
  });

  it('treats malformed hashes as a failed match', async () => {
    expect(await argon2Hasher.verify('not-a-hash', 'x')).toBe(false);
  });

  it('dummy verification always fails', async () => {
    expect(await verifyAgainstDummy(argon2Hasher, 'anything')).toBe(false);
  });
});
