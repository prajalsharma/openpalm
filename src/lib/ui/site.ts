export function siteUrl(): string {
  const u = process.env.NEXT_PUBLIC_SITE_URL;
  return u && /^https?:\/\//.test(u) ? u.replace(/\/$/, '') : 'http://localhost:3000';
}
