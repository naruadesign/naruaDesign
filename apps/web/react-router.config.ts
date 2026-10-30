import type { Config } from '@react-router/dev/config';

export default {
  // No Node server for the website: public pages are pre-rendered to static HTML (good for SEO),
  // everything else (login, dashboard, admin) runs in the browser and talks to the API.
  ssr: false,
  // Add every PUBLIC route here so search engines get real HTML.
  prerender: ['/', '/about', '/pricing', '/contact', '/terms', '/privacy'],
} satisfies Config;
