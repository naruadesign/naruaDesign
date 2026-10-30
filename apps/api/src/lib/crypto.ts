import { createHash, createHmac, randomBytes } from 'node:crypto';

/** Keyed hash so stored values (like IPs) can be compared but not reversed or brute-forced. */
export function hmac(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

/** 256 bits of randomness, URL-safe. Used for session cookies and email links. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Tokens are stored hashed so a database leak can't be used to log in or reset passwords. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
