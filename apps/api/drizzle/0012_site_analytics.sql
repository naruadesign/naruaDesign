CREATE TABLE "analytics_daily" (
	"day" date NOT NULL,
	"dimension" varchar(20) NOT NULL,
	"value" varchar(150) NOT NULL,
	"views" integer NOT NULL,
	"visitors" integer NOT NULL,
	CONSTRAINT "analytics_daily_day_dimension_value_pk" PRIMARY KEY("day","dimension","value")
);
--> statement-breakpoint
CREATE TABLE "analytics_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(40) NOT NULL,
	"label" varchar(40),
	"visitor_hash" varchar(32) NOT NULL,
	"session_id" uuid,
	"source" varchar(100),
	"medium" varchar(100),
	"campaign" varchar(100),
	"country" varchar(2),
	"region" varchar(100)
);
--> statement-breakpoint
CREATE TABLE "page_views" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"path" varchar(100) NOT NULL,
	"referrer_host" varchar(120),
	"source" varchar(100) DEFAULT 'Direct' NOT NULL,
	"medium" varchar(100) DEFAULT 'direct' NOT NULL,
	"campaign" varchar(100),
	"country" varchar(2),
	"region" varchar(100),
	"city" varchar(100),
	"device" varchar(10) DEFAULT 'unknown' NOT NULL,
	"browser" varchar(40),
	"os" varchar(40),
	"language" varchar(10),
	"time_zone" varchar(64),
	"color_scheme" varchar(5),
	"visitor_hash" varchar(32) NOT NULL,
	"session_id" uuid NOT NULL,
	"is_entry" boolean DEFAULT false NOT NULL,
	"is_bot" boolean DEFAULT false NOT NULL,
	"duration_seconds" integer
);
--> statement-breakpoint
CREATE INDEX "analytics_events_created_at_idx" ON "analytics_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "page_views_created_at_idx" ON "page_views" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "page_views_visitor_idx" ON "page_views" USING btree ("visitor_hash","created_at");--> statement-breakpoint
CREATE INDEX "page_views_session_idx" ON "page_views" USING btree ("session_id");