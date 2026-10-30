/**
 * Applies pending database migrations. Runs as a one-off container before the API starts
 * (see deploy/docker-compose.prod.yml), so the production image does not need drizzle-kit.
 */
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from '../config/env';
import { createDb } from '../db/client';

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);

try {
  await migrate(db, { migrationsFolder: process.env.MIGRATIONS_DIR ?? './drizzle' });
  console.log('Migrations applied');
} catch (error) {
  console.error('Migration failed', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
