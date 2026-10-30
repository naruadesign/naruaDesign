/**
 * Runs after `react-router build`:
 *  1. Pre-compresses every text asset (Brotli + gzip) so Caddy serves it without compressing per request.
 *  2. Writes build/csp.caddy: the Content-Security-Policy header with a hash for every inline
 *     <script> in the pre-rendered pages (so the policy needs no 'unsafe-inline' for scripts).
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const CLIENT_DIR = fileURLToPath(new URL('../build/client', import.meta.url));
export const CSP_FILE = fileURLToPath(new URL('../build/csp.caddy', import.meta.url));
export const COMPRESSIBLE = new Set([
  '.html',
  '.js',
  '.css',
  '.svg',
  '.json',
  '.txt',
  '.xml',
  '.map',
]);
const MIN_BYTES = 256;

export function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

export function isSource(path) {
  return COMPRESSIBLE.has(extname(path)) && statSync(path).size >= MIN_BYTES;
}

export function inlineScriptHashes(html) {
  const hashes = [];
  for (const match of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    if (!match[1].trim()) continue;
    hashes.push(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
  }
  return hashes;
}

export function buildCsp(hashes) {
  return [
    `default-src 'self'`,
    `script-src 'self' ${hashes.join(' ')} https://challenges.cloudflare.com`,
    // React renders inline style="" attributes; fonts are loaded from Google Fonts.
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `font-src 'self' https://fonts.gstatic.com`,
    `img-src 'self' data: blob:`,
    `connect-src 'self' https://challenges.cloudflare.com`,
    `frame-src https://challenges.cloudflare.com`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ].join('; ');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const hashes = new Set();
  let count = 0;
  for (const path of walk(CLIENT_DIR)) {
    if (path.endsWith('.br') || path.endsWith('.gz') || !isSource(path)) continue;
    const data = readFileSync(path);
    if (path.endsWith('.html'))
      inlineScriptHashes(data.toString('utf8')).forEach((h) => hashes.add(h));
    writeFileSync(
      `${path}.br`,
      brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }),
    );
    writeFileSync(`${path}.gz`, gzipSync(data, { level: 9 }));
    count++;
  }
  writeFileSync(CSP_FILE, `header Content-Security-Policy "${buildCsp([...hashes].sort())}"\n`);
  console.log(`Compressed ${count} files (br + gzip); CSP covers ${hashes.size} inline scripts`);
}
