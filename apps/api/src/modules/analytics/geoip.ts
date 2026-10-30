import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import maxmind, { type CityResponse, type Reader } from 'maxmind';
import type { Logger } from '../../logger';

/**
 * Where a visitor is, from an offline database (DB-IP "IP to City Lite", free, CC BY 4.0). The IP
 * address is looked up in memory on our own server and never leaves it or gets stored.
 * Attribution required by the licence is printed on the admin Analytics page.
 */
export interface GeoPlace {
  /** ISO 3166 code, e.g. "US". */
  country?: string;
  /** State or province, e.g. "Texas". */
  region?: string;
  city?: string;
}

export interface GeoLocator {
  /** True once a database file has been loaded. */
  readonly available: boolean;
  lookup(ip: string): GeoPlace | null;
  /** (Re)reads the database file. Never throws: a missing or broken file just means "unknown". */
  load(): Promise<boolean>;
}

/** For tests and for installs without the database: every visitor is "unknown". */
export const noGeoLocator: GeoLocator = {
  available: false,
  lookup: () => null,
  load: async () => false,
};

export function createGeoLocator(file: string, logger?: Logger): GeoLocator {
  let reader: Reader<CityResponse> | null = null;
  return {
    get available() {
      return reader !== null;
    },
    lookup(ip) {
      if (!reader) return null;
      try {
        const hit = reader.get(ip);
        if (!hit) return null;
        const place: GeoPlace = {};
        const country = hit.country?.iso_code;
        if (country) place.country = country.slice(0, 2).toUpperCase();
        const region = hit.subdivisions?.[0]?.names?.en;
        if (region) place.region = region.slice(0, 100);
        const city = hit.city?.names?.en;
        if (city) place.city = city.slice(0, 100);
        return place;
      } catch {
        return null; // not a valid IP address
      }
    },
    async load() {
      try {
        reader = await maxmind.open<CityResponse>(file);
        logger?.info({ file }, 'Visitor-location database loaded');
        return true;
      } catch (err) {
        reader = null;
        logger?.warn(
          { file, err: err instanceof Error ? err.message : String(err) },
          'Visitor-location database not available: countries will show as unknown',
        );
        return false;
      }
    },
  };
}

const DAY_MS = 86_400_000;
/** DB-IP publishes a new file every month. */
const MAX_AGE_MS = 31 * DAY_MS;

const monthUrl = (year: number, month: number) =>
  `https://download.db-ip.com/free/dbip-city-lite-${year}-${String(month).padStart(2, '0')}.mmdb.gz`;

/** The download addresses to try: this month's file, then last month's (before it is published). */
export function geoDownloadUrls(now: Date): string[] {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  return [monthUrl(y, m), m === 1 ? monthUrl(y - 1, 12) : monthUrl(y, m - 1)];
}

/**
 * Downloads the database when the file is missing or older than a month. Writes to a temporary file
 * and renames it, so a failed download never damages the file in use. Returns whether it updated.
 */
export async function refreshGeoDatabase({
  file,
  logger,
  now = new Date(),
  fetchImpl = fetch,
  force = false,
}: {
  file: string;
  logger?: Logger;
  now?: Date;
  fetchImpl?: typeof fetch;
  /** Download even if the file is recent. */
  force?: boolean;
}): Promise<boolean> {
  const existing = await stat(file).catch(() => null);
  if (!force && existing && now.getTime() - existing.mtimeMs < MAX_AGE_MS) return false;

  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.download`;
  for (const url of geoDownloadUrls(now)) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok || !response.body) continue;
      await pipeline(
        Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
        createGunzip(),
        createWriteStream(temporary, { mode: 0o644 }),
      );
      await rename(temporary, file);
      logger?.info({ url }, 'Visitor-location database downloaded');
      return true;
    } catch (err) {
      await rm(temporary, { force: true });
      logger?.warn(
        { url, err: err instanceof Error ? err.message : String(err) },
        'Visitor-location download failed',
      );
    }
  }
  return false;
}
