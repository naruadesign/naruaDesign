/**
 * Gives an existing, activated account the owner or admin role, from the command line.
 * This is how the very first owner is created (nobody can do it from the website yet).
 *
 *   npm run admin:promote -w @narua/api -- you@example.com owner
 *
 * The person then signs in and is asked to set up an authenticator app.
 */
import { eq } from 'drizzle-orm';
import { loadEnv } from '../config/env';
import { createDb } from '../db/client';
import { users } from '../db/schema';

const [email, role = 'admin'] = process.argv.slice(2);
if (!email || !['admin', 'owner'].includes(role)) {
  console.error('Usage: npm run admin:promote -w @narua/api -- <email> [admin|owner]');
  process.exit(1);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));

if (!user) {
  console.error(`No account found for ${email}. Register on the website first.`);
} else if (!user.emailVerifiedAt) {
  console.error(`${email} has not activated their account yet (check the activation email).`);
} else {
  await db
    .update(users)
    .set({ role: role as 'admin' | 'owner' })
    .where(eq(users.id, user.id));
  console.log(`${email} is now ${role}. Sign in to set up two-factor sign-in.`);
}
await pool.end();
