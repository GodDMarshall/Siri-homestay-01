import type { MetadataRoute } from 'next';
import { site } from '@/content/site';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: site.name,
    short_name: 'Siri',
    description: site.description,
    lang: site.locale,
    start_url: '/',
    display: 'minimal-ui',
    // forest-950, the ground of the header and of the opening scene.
    background_color: '#0d1712',
    theme_color: '#0d1712',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/apple-icon', type: 'image/png', sizes: '180x180' },
    ],
  };
}
