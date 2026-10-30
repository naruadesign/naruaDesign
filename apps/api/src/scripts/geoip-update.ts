/**
 * Downloads the free DB-IP "City Lite" database (IP address to country, state and city) to
 * GEOIP_DB_PATH, so the admin Analytics page can show where visitors are. Servers do this by
 * themselves every month; this is for your own computer.
 *
 *   npm run geoip:update -w @narua/api
 *
 * Note: on your own computer all visits come from 127.0.0.1, which has no location. Use
 * `npm run analytics:seed -w @narua/api` to see the dashboard with sample data.
 */
import { loadEnv } from '../config/env';
import { createGeoLocator, refreshGeoDatabase } from '../modules/analytics/geoip';

const env = loadEnv();
console.log(`Downloading to ${env.GEOIP_DB_PATH} (about 100 MB) …`);
const updated = await refreshGeoDatabase({ file: env.GEOIP_DB_PATH, force: true });
if (!updated) {
  console.error(
    'Could not download the database (see the warnings above). Is this computer online?',
  );
  process.exit(1);
}
const geo = createGeoLocator(env.GEOIP_DB_PATH);
if (!(await geo.load())) {
  console.error('Downloaded, but the file could not be read.');
  process.exit(1);
}
console.log('Test lookup of 8.8.8.8:', geo.lookup('8.8.8.8') ?? 'unknown');
console.log('Done.');
