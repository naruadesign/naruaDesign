import { useState, type SubmitEvent } from 'react';
import type { z } from 'zod';
import { ApiError } from './api';

type Values = Record<string, unknown>;

interface Options<V extends Values> {
  /** Shared zod schema: checked in the browser first for instant feedback. */
  schema?: z.ZodType;
  /** Turns the form into the values to send (default: every field as a string). */
  getValues?: (form: HTMLFormElement) => V;
  onSubmit: (values: V, form: HTMLFormElement) => Promise<void>;
}

/**
 * Standard form behaviour: client-side validation, a pending state, and showing
 * the API's field errors next to the right inputs.
 */
export function useApiForm<V extends Values = Record<string, string>>({
  schema,
  getValues,
  onSubmit,
}: Options<V>) {
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [errorCode, setErrorCode] = useState<string | undefined>();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = getValues ? getValues(form) : (Object.fromEntries(new FormData(form)) as V);

    if (schema) {
      const parsed = schema.safeParse(values);
      if (!parsed.success) {
        const fieldErrors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          fieldErrors[String(issue.path[0] ?? 'form')] ??= issue.message;
        }
        setErrors(fieldErrors);
        setFormError('');
        return;
      }
    }

    setErrors({});
    setFormError('');
    setErrorCode(undefined);
    setPending(true);
    try {
      await onSubmit(values, form);
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        setErrors(error.fields ?? {});
        setErrorCode(error.code);
      } else {
        setFormError('Something went wrong. Please try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return { handleSubmit, pending, errors, formError, errorCode };
}
