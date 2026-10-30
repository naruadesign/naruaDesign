import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { contactMessages } from '../../db/schema';

export interface NewContactMessage {
  name: string;
  email: string;
  phoneCountry: string;
  phoneE164: string;
  message: string;
  /** The visitor's country (ISO code), time zone and preferred call time. */
  country: string;
  timeZone: string;
  preferredAt: Date;
  ipHash: string | null;
}

export interface ContactRepository {
  create(message: NewContactMessage): Promise<{ id: string }>;
  markEmailSent(id: string): Promise<void>;
}

export function createContactRepository(db: Db): ContactRepository {
  return {
    async create(message) {
      const [row] = await db
        .insert(contactMessages)
        .values(message)
        .returning({ id: contactMessages.id });
      if (!row) throw new Error('Insert returned no row');
      return row;
    },
    async markEmailSent(id) {
      await db.update(contactMessages).set({ emailSent: true }).where(eq(contactMessages.id, id));
    },
  };
}
