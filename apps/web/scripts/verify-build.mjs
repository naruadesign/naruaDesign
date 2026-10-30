/**
 * Fails (exit 1) if the production web build is not ready to ship:
 * a text asset without its .br / .gz twin, a stale twin, or an inline script the CSP does not allow.
 * Run: npm run verify:build -w @narua/web
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { CLIENT_DIR, CSP_FILE, inlineScriptHashes, isSource, walk } from './postbuild.mjs';

const problems = [];
const csp = existsSync(CSP_FILE) ? readFileSync(CSP_FILE, 'utf8') : '';
if (!csp) problems.push('build/csp.caddy is missing');

let checked = 0;
for (const path of walk(CLIENT_DIR)) {
  if (path.endsWith('.br') || path.endsWith('.gz') || !isSource(path)) continue;
  checked++;
  for (const ext of ['.br', '.gz']) {
    const twin = path + ext;
    if (!existsSync(twin)) problems.push(`missing ${twin.replace(CLIENT_DIR, '')}`);
    else if (statSync(twin).mtimeMs < statSync(path).mtimeMs)
      problems.push(`stale ${twin.replace(CLIENT_DIR, '')}`);
  }
  if (path.endsWith('.html')) {
    for (const hash of inlineScriptHashes(readFileSync(path, 'utf8'))) {
      if (!csp.includes(hash))
        problems.push(`inline script in ${path.replace(CLIENT_DIR, '')} not in CSP`);
    }
  }
}
if (!existsSync(`${CLIENT_DIR}/__spa-fallback.html`))
  problems.push('__spa-fallback.html is missing');
if (checked === 0) problems.push('no build output found: run the web build first');

if (problems.length) {
  console.error('Build verification failed:\n - ' + [...new Set(problems)].join('\n - '));
  process.exit(1);
}
console.log(`Build verified: ${checked} files have br + gzip twins, CSP covers all inline scripts`);
