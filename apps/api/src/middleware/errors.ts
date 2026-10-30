import type { ApiErrorCode } from '@narua/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';

/** Throw this from a route to send a specific status and message to the client. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Optional per-field messages, e.g. { email: 'Please enter a valid email' }. */
    public readonly fields?: Record<string, string>,
    /** Optional machine-readable code the web app can react to. */
    public readonly code?: ApiErrorCode,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Not found' });
};

/** Last middleware in the chain. Unknown errors are logged and never leaked to the client. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.locals.errorMessage = err.message;
    res.status(err.status).json({ error: err.message, fields: err.fields, code: err.code });
    return;
  }
  // Malformed JSON bodies from express.json()
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  req.log.error({ err }, 'Unhandled error');
  res.locals.errorMessage = err instanceof Error ? err.message : String(err);
  res.locals.errorStack = err instanceof Error ? err.stack : undefined;
  res.status(500).json({ error: 'Something went wrong. Please try again later.' });
};
