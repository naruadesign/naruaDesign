import { z } from 'zod';
import { emailSchema } from './auth';

/** A 6-digit authenticator code, or a recovery code like "a1b2-c3d4". */
export const twoFactorCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^(\d{6}|[a-z0-9]{4}-[a-z0-9]{4})$/, 'Enter the 6-digit code from your app'),
});

export const USER_FILTERS = [
  'all',
  'clients',
  'subscribers',
  'unverified',
  'disabled',
  'admins',
] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

export const userListQuerySchema = z.object({
  q: z.string().trim().max(254).default(''),
  filter: z.enum(USER_FILTERS).default('all'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const addAdminSchema = z.object({ email: emailSchema });
