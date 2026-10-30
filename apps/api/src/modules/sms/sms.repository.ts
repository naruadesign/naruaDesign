import { and, count, eq, gte } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { smsMessages } from '../../db/schema';

export type SmsStatus = 'sent' | 'failed' | 'skipped_budget' | 'skipped_unconfigured';

export interface SmsRecord {
  to: string;
  purpose: string;
  status: SmsStatus;
  providerId?: string | null;
}

export interface SmsRepository {
  record(entry: SmsRecord): Promise<void>;
  countSince(status: SmsStatus, since: Date): Promise<number>;
}

export function createSmsRepository(db: Db): SmsRepository {
  return {
    async record(entry) {
      await db.insert(smsMessages).values({ ...entry, providerId: entry.providerId ?? null });
    },
    async countSince(status, since) {
      const [row] = await db
        .select({ value: count() })
        .from(smsMessages)
        .where(and(eq(smsMessages.status, status), gte(smsMessages.createdAt, since)));
      return row?.value ?? 0;
    },
  };
}
