CREATE TABLE IF NOT EXISTS "prokers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "cover_image_url" text,
  "status" text DEFAULT 'PERLU_DILENGKAPI' NOT NULL,
  "lead_assistant_id" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE RESTRICT,
  "start_date" text,
  "end_date" text,
  "paused_at" timestamp with time zone,
  "created_by" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "proker_divisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "proker_id" uuid NOT NULL REFERENCES "prokers"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "color" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "proker_members" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "proker_id" uuid NOT NULL REFERENCES "prokers"("id") ON DELETE CASCADE,
  "assistant_id" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE CASCADE,
  "proker_role" text,
  "proker_division_id" uuid REFERENCES "proker_divisions"("id") ON DELETE SET NULL,
  CONSTRAINT "proker_members_proker_assistant_idx" UNIQUE ("proker_id", "assistant_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "proker_tasks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "proker_id" uuid NOT NULL REFERENCES "prokers"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "target_division_id" uuid NOT NULL REFERENCES "proker_divisions"("id") ON DELETE CASCADE,
  "description" text,
  "image_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "external_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "due_date" text,
  "status" text DEFAULT 'Pending' NOT NULL,
  "is_hidden" boolean DEFAULT false NOT NULL,
  "created_by" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "task_status_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "task_id" uuid NOT NULL REFERENCES "proker_tasks"("id") ON DELETE CASCADE,
  "requested_by" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE CASCADE,
  "target_status" text NOT NULL,
  "progress_description" text NOT NULL,
  "image_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "external_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "approval_status" text DEFAULT 'PENDING' NOT NULL,
  "reviewed_by" uuid REFERENCES "assistants"("id") ON DELETE SET NULL,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
