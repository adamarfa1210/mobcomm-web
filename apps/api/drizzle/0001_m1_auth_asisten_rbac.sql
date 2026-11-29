CREATE TABLE IF NOT EXISTS "jabatan_positions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL UNIQUE,
  "description" text,
  "is_system" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jabatan_permissions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "jabatan_id" uuid NOT NULL REFERENCES "jabatan_positions"("id") ON DELETE CASCADE,
  "rule_key" text NOT NULL,
  "access_level" text NOT NULL,
  CONSTRAINT "jabatan_permissions_jabatan_rule_idx" UNIQUE ("jabatan_id", "rule_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "proker_role_permissions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "proker_role" text NOT NULL,
  "rule_key" text NOT NULL,
  "access_level" text NOT NULL,
  CONSTRAINT "proker_role_permissions_role_rule_idx" UNIQUE ("proker_role", "rule_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "assistants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "nim" text NOT NULL UNIQUE,
  "password_hash" text NOT NULL,
  "full_name" text,
  "nickname" text,
  "birth_date" text,
  "avatar_url" text,
  "jabatan_id" uuid NOT NULL REFERENCES "jabatan_positions"("id") ON DELETE RESTRICT,
  "prodi" text,
  "angkatan" text,
  "whatsapp_number" text,
  "instagram" text,
  "status" text DEFAULT 'Aktif' NOT NULL,
  "profile_completed" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "assistant_id" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "password_reset_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "assistant_id" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE CASCADE,
  "reason" text NOT NULL,
  "rejection_note" text,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "reviewed_by" uuid REFERENCES "assistants"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
