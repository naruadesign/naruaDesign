import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [reactRouter()],
  // One .env file at the repo root for web + api. Only VITE_* variables reach the browser.
  envDir: '../../',
  resolve: {
    tsconfigPaths: true,
  },
  css: {
    modules: {
      // Readable class names in development, short hashed names in production.
      generateScopedName:
        process.env.NODE_ENV === 'production' ? '[hash:base64:6]' : '[name]__[local]',
    },
  },
  // Pre-bundle the editor at dev-server start. Otherwise Vite discovers it the first time an
  // admin opens a task, re-optimizes, and reloads the page mid-navigation (dev only).
  optimizeDeps: {
    include: [
      '@tiptap/react',
      '@tiptap/starter-kit',
      '@tiptap/extension-table',
      '@tiptap/extensions',
    ],
  },
  server: {
    // During development the API runs on :4000; the browser only ever talks to one origin.
    proxy: {
      '/api': { target: 'http://localhost:4000', ws: true },
    },
  },
});
