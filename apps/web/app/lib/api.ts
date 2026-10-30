import type { ApiErrorCode } from '@narua/shared';
import { logEvent } from './clientLog';

/**
 * The single place the web app talks to the API.
 * Same origin (/api) in every environment, so cookies stay first-party and no CORS is needed.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Per-field validation messages from the API, e.g. { email: '...' }. */
    public readonly fields?: Record<string, string>,
    /** Machine-readable reason, e.g. 'EMAIL_NOT_VERIFIED'. */
    public readonly code?: ApiErrorCode,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const started = performance.now();
  const note = (status: number | string) =>
    logEvent({
      kind: typeof status === 'number' && status < 400 ? 'api' : 'error',
      file: 'api.ts',
      action: `${method} /api${path.split('?')[0]}`,
      detail: { status, ms: Math.round(performance.now() - started) },
    });
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    note('network error');
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.');
  }
  note(res.status);

  const data = res.headers.get('content-type')?.includes('application/json')
    ? await res.json()
    : null;

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error ?? 'Something went wrong. Please try again later.',
      data?.fields,
      data?.code,
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
};

/**
 * Uploads files as multipart form data, reporting progress (0–1).
 * Uses XMLHttpRequest because fetch() can't report upload progress.
 */
export function uploadFiles<T>(
  path: string,
  field: string,
  files: File[],
  onProgress?: (fraction: number) => void,
  /** Other form fields sent with the files (text only). */
  fields: Record<string, string> = {},
): Promise<T> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const file of files) form.append(field, file);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${path}`);
    xhr.withCredentials = true;
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else
        reject(new ApiError(xhr.status, data?.error ?? 'Upload failed.', data?.fields, data?.code));
    };
    xhr.onerror = () =>
      reject(new ApiError(0, 'Could not reach the server. Check your connection.'));
    xhr.send(form);
  });
}
