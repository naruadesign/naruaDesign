/** Only allow redirects to our own pages ("/dashboard"), never to other sites ("//evil.com"). */
export function safeNext(next: string | null, fallback = '/dashboard'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return fallback;
  }
  return next;
}
