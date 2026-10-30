import { describe, expect, it } from 'vitest';
import { createTotpSecret, currentTotp, verifyTotp } from './totp';

describe('totp', () => {
  it('creates a scannable secret', async () => {
    const setup = await createTotpSecret('owner@naruadesign.com');
    expect(setup.otpauthUrl).toMatch(
      /^otpauth:\/\/totp\/Narua%20Design:owner%40naruadesign\.com\?/,
    );
    expect(setup.qrDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('accepts the current code once and refuses to accept it again', async () => {
    const { secret } = await createTotpSecret('a@b.co');
    const now = Date.now();
    const step = verifyTotp(secret, currentTotp(secret, now), null, now);
    expect(step).not.toBeNull();
    expect(verifyTotp(secret, currentTotp(secret, now), step, now)).toBeNull();
  });

  it('rejects wrong and expired codes', async () => {
    const { secret } = await createTotpSecret('a@b.co');
    const now = Date.now();
    expect(verifyTotp(secret, '000000', null, now)).toBeNull();
    const old = currentTotp(secret, now - 5 * 60_000);
    expect(verifyTotp(secret, old, null, now)).toBeNull();
  });
});
