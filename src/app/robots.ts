import type { MetadataRoute } from 'next';
import { disallowedPaths } from '@/lib/seo/routes';
import { siteUrl } from '@/lib/seo/site-url';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: [...disallowedPaths] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
