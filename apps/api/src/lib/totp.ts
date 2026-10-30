import { Secret, TOTP } from 'otpauth';
import QRCode from 'qrcode';

const ISSUER = 'Narua Design';
const PERIOD = 30;

function totpFor(secretBase32: string, label = '') {
  return new TOTP({
    issuer: ISSUER,
    label,
    algorithm: 'SHA1', // what Google Authenticator, 1Password, Authy etc. expect
    digits: 6,
    period: PERIOD,
    secret: Secret.fromBase32(secretBase32),
  });
}

/** A new random secret plus what the authenticator app needs to add it. */
export async function createTotpSecret(email: string) {
  const secret = new Secret({ size: 20 }).base32;
  const otpauthUrl = totpFor(secret, email).toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 });
  return { secret, otpauthUrl, qrDataUrl };
}

/**
 * Checks a 6-digit code, allowing one step of clock drift either way.
 * Returns the code's time step (so it can be stored and never accepted again), or null.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  lastUsedStep: number | null,
  now = Date.now(),
) {
  const delta = totpFor(secretBase32).validate({ token: code, window: 1, timestamp: now });
  if (delta === null) return null;
  const step = Math.floor(now / 1000 / PERIOD) + delta;
  if (lastUsedStep !== null && step <= lastUsedStep) return null; // replayed code
  return step;
}

/** For tests: the current code for a secret. */
export function currentTotp(secretBase32: string, now = Date.now()) {
  return totpFor(secretBase32).generate({ timestamp: now });
}
