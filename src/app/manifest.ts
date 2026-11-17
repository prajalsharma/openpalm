import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'OpenPalm',
    short_name: 'OpenPalm',
    description: 'Private giving. Public proof. Back the causes you trust. Your money stays with you until the cause is verified and funded.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F7F6F0',
    theme_color: '#245C46',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/brand/openpalm-app-icon-light.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}
