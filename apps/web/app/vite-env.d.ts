/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Cloudflare Turnstile site key (public). Falls back to Cloudflare's test key in development. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}
