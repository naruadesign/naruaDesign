import type { RequestHandler } from 'express';
import { HttpError } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for cookie-authenticated requests. Browsers always send an Origin header
 * on cross-site POST/PUT/PATCH/DELETE, so rejecting foreign origins blocks forged requests.
 * Requiring JSON bodies adds a second layer: other sites cannot send JSON without CORS,
 * and this API enables no CORS. File uploads (multipart) are the one exception, and they
 * must carry our own Origin header.
 */
export function sameOriginOnly(appUrl: string): RequestHandler {
  const allowed = new URL(appUrl).origin;
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get('origin');
    if (origin && origin !== allowed) {
      return next(new HttpError(403, 'Request blocked.'));
    }
    const hasBody = Number(req.get('content-length') ?? 0) > 0;
    if (hasBody && !req.is('application/json')) {
      const sameSiteUpload = req.is('multipart/form-data') && origin === allowed;
      if (!sameSiteUpload) return next(new HttpError(415, 'Requests must be JSON.'));
    }
    next();
  };
}
