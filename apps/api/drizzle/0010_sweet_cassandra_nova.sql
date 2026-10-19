ALTER TABLE "contact_messages" ADD COLUMN "country" varchar(2);--> statement-breakpoint
ALTER TABLE "contact_messages" ADD COLUMN "time_zone" varchar(64);--> statement-breakpoint
ALTER TABLE "contact_messages" ADD COLUMN "preferred_at" timestamp with time zone;