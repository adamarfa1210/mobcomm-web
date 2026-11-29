CREATE TABLE IF NOT EXISTS "finance_transactions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "type" text NOT NULL,
  "category" text NOT NULL,
  "proker_id" uuid,
  "source_or_target" text NOT NULL,
  "amount" integer NOT NULL,
  "description" text,
  "proof_url" text,
  "status" text DEFAULT 'Pending' NOT NULL,
  "rejection_note" text,
  "requested_by" uuid NOT NULL REFERENCES "assistants"("id") ON DELETE CASCADE,
  "approved_by" uuid REFERENCES "assistants"("id") ON DELETE SET NULL,
  "approved_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
