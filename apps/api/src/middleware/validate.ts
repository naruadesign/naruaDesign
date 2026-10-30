import type { z } from 'zod';
import { HttpError } from './errors';

/** Parses untrusted input with a zod schema, or throws a 400 with per-field messages. */
export function validate<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? 'form');
    fields[key] ??= issue.message;
  }
  throw new HttpError(400, 'Please check the highlighted fields.', fields);
}
