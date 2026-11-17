import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/ui/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/review', '/dashboard', '/create', '/sign-in', '/auth/', '/dev/', '/my-pledges'] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
