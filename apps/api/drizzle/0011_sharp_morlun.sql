ALTER TABLE "task_files" ADD COLUMN "update_id" uuid;--> statement-breakpoint
ALTER TABLE "task_images" ADD COLUMN "update_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "chat_team_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task_files" ADD CONSTRAINT "task_files_update_id_task_updates_id_fk" FOREIGN KEY ("update_id") REFERENCES "public"."task_updates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_images" ADD CONSTRAINT "task_images_update_id_task_updates_id_fk" FOREIGN KEY ("update_id") REFERENCES "public"."task_updates"("id") ON DELETE cascade ON UPDATE no action;