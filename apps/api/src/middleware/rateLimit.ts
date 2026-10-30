import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

interface RateLimitOptions {
  windowMinutes: number;
  max: number;
  /** Count requests per value (e.g. the email being logged into) instead of per IP. */
  keyBy?: (req: Request) => string;
  /** Only count failed requests (status >= 400), e.g. wrong passwords. */
  onlyFailures?: boolean;
}

/** Limits how often an endpoint can be hit. Create one per route so limits don't mix. */
export function createRateLimit({ windowMinutes, max, keyBy, onlyFailures }: RateLimitOptions) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: onlyFailures ?? false,
    ...(keyBy && { keyGenerator: keyBy }),
    message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
  });
}

/** Rate-limit key from the email in the request body (normalised), falling back to IP. */
export function emailKey(req: Request): string {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return email ? `email:${email}` : `ip:${ipKeyGenerator(req.ip ?? '')}`;
}
