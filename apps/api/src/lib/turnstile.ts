const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Anything that can check a bot-protection token. Tests use a fake. */
export interface CaptchaVerifier {
  verify(token: string, ip?: string): Promise<boolean>;
}

/** Verifies Cloudflare Turnstile tokens server-side. Never trust the browser's word alone. */
export function createTurnstileVerifier(secret: string): CaptchaVerifier {
  return {
    async verify(token, ip) {
      const body = new URLSearchParams({ secret, response: token });
      if (ip) body.set('remoteip', ip);
      try {
        const res = await fetch(VERIFY_URL, {
          method: 'POST',
          body,
          signal: AbortSignal.timeout(5000),
        });
        const data = (await res.json()) as { success?: boolean };
        return data.success === true;
      } catch {
        // If Cloudflare is unreachable, fail closed: reject rather than let bots through.
        return false;
      }
    },
  };
}
