import argon2 from 'argon2';

/** OWASP-recommended argon2id settings. Changing these is safe: old hashes upgrade at next login. */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  needsRehash(hash: string): boolean;
}

// Verified against when the email doesn't exist, so "no such user" takes as long as
// "wrong password" and response times don't reveal which emails are registered.
let dummyHash: Promise<string> | undefined;

export const argon2Hasher: PasswordHasher = {
  hash: (password) => argon2.hash(password, OPTIONS),
  async verify(hash, password) {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  },
  needsRehash: (hash) => argon2.needsRehash(hash, OPTIONS),
};

/** Runs a verify that always fails, taking the same time as a real one. */
export async function verifyAgainstDummy(hasher: PasswordHasher, password: string): Promise<false> {
  dummyHash ??= hasher.hash('dummy-password-for-timing');
  await hasher.verify(await dummyHash, password);
  return false;
}
