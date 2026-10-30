import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export function createDb(databaseUrl: string, logger?: { logQuery(query: string): void }) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  return { db: drizzle(pool, { schema, logger }), pool };
}

export type Db = ReturnType<typeof createDb>['db'];
