// Open-redirect protection for `next` parameters. Only same-origin relative
// paths survive; everything else becomes the fallback.

const DUMMY_ORIGIN = 'https://openpalm.invalid';

export function sanitizeNext(next: unknown, fallback = '/dashboard'): string {
  if (typeof next !== 'string' || next.length === 0 || next.length > 512) return fallback;
  // Must be a path: one leading slash, not "//host" or "/\host" (browsers treat "\" as "/").
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  // No control characters or whitespace tricks ("/\t/evil.example").
  if (/[\u0000-\u001f\u007f\s\\]/.test(next)) return fallback;
  let url: URL;
  try {
    url = new URL(next, DUMMY_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== DUMMY_ORIGIN) return fallback;
  // Never bounce back into the auth plumbing.
  if (url.pathname === '/sign-in' || url.pathname.startsWith('/auth/') || url.pathname.startsWith('/api/')) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
