import type { MetadataRoute } from 'next'

/** PWA manifest (D16) — installable, standalone, portrait, thème HPP. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'HPP Import-Export',
    short_name: 'HPP',
    description: 'Plateforme HPP : devis, expéditions, documents, gestion — clients et équipe HPP.',
    lang: 'fr',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#FFFFFF',
    theme_color: '#1B3A6B',
    categories: ['business', 'logistics', 'productivity'],
    icons: [
      { src: '/hpp-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/hpp-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/hpp-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
