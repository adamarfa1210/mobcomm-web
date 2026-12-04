import bcrypt from 'bcryptjs';
import { NOTIFICATION_EVENT_CATALOG, PROKER_ROLES } from '@mobcomm/shared';
import dotenv from 'dotenv';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import * as schema from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const { Pool } = pg;

export type AppDatabase = NodePgDatabase<typeof schema>;

let defaultPool: pg.Pool | null = null;
let defaultDb: AppDatabase | null = null;

export function createDatabaseClient(connectionString?: string): {
  pool: pg.Pool;
  db: AppDatabase;
} {
  const url =
    connectionString ??
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:5433/erp_mobcomm_dev';
  const pool = new Pool({
    connectionString: url,
    max: 15,
    idleTimeoutMillis: 30_000,
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

export function getDb(): AppDatabase {
  if (!defaultDb) {
    const client = createDatabaseClient();
    defaultPool = client.pool;
    defaultDb = client.db;
  }
  return defaultDb;
}

export async function closeDefaultDb(): Promise<void> {
  if (defaultPool) {
    await defaultPool.end();
    defaultPool = null;
    defaultDb = null;
  }
}

export async function checkDatabaseConnection(
  dbInstance: AppDatabase = getDb()
): Promise<boolean> {
  try {
    await dbInstance.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}

export async function applySchemaMigrations(
  dbInstance: AppDatabase = getDb()
): Promise<void> {
  await dbInstance.execute(sql`CREATE EXTENSION IF NOT EXISTS "pgcrypto";`);
  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      performed_by TEXT NOT NULL,
      details JSONB DEFAULT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS jabatan_positions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      category TEXT NOT NULL DEFAULT 'INTI',
      sort_order INTEGER NOT NULL DEFAULT 0,
      exclude_from_count BOOLEAN NOT NULL DEFAULT FALSE,
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    ALTER TABLE jabatan_positions
    ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'INTI';
  `);

  await dbInstance.execute(sql`
    ALTER TABLE jabatan_positions
    ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
  `);

  await dbInstance.execute(sql`
    ALTER TABLE jabatan_positions
    ADD COLUMN IF NOT EXISTS exclude_from_count BOOLEAN NOT NULL DEFAULT FALSE;
  `);

  await dbInstance.execute(sql`
    UPDATE jabatan_positions
    SET name = 'Staff Divisi'
    WHERE name = 'Asisten Divisi'
      AND NOT EXISTS (SELECT 1 FROM jabatan_positions WHERE name = 'Staff Divisi');
  `);

  await dbInstance.execute(sql`
    UPDATE jabatan_positions
    SET category = 'KEPALA_DIVISI'
    WHERE name = 'Kepala Divisi';
  `);

  await dbInstance.execute(sql`
    UPDATE jabatan_positions
    SET category = 'STAFF_DIVISI'
    WHERE name = 'Staff Divisi';
  `);

  await dbInstance.execute(sql`
    UPDATE jabatan_positions
    SET exclude_from_count = TRUE
    WHERE name = 'Admin'
      AND NOT EXISTS (SELECT 1 FROM jabatan_positions WHERE exclude_from_count = TRUE);
  `);

  await dbInstance.execute(sql`
    WITH ordered AS (
      SELECT
        id,
        ROW_NUMBER() OVER (
          ORDER BY
            CASE name
              WHEN 'Admin' THEN 1
              WHEN 'Koordinator Lab' THEN 2
              WHEN 'Wakil Koordinator' THEN 3
              WHEN 'Sekretaris Lab' THEN 4
              WHEN 'Bendahara Lab' THEN 5
              WHEN 'Kepala Divisi' THEN 6
              WHEN 'Staff Divisi' THEN 7
              ELSE 100
            END,
            created_at ASC
        ) AS rn
      FROM jabatan_positions
    )
    UPDATE jabatan_positions jp
    SET sort_order = ordered.rn
    FROM ordered
    WHERE jp.id = ordered.id
      AND NOT EXISTS (SELECT 1 FROM jabatan_positions WHERE sort_order > 0);
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS lab_divisions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    ALTER TABLE lab_divisions
    ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
  `);

  await dbInstance.execute(sql`
    WITH ordered_div AS (
      SELECT
        id,
        ROW_NUMBER() OVER (
          ORDER BY
            CASE name
              WHEN 'Riset & Teknologi' THEN 1
              WHEN 'Praktikum' THEN 2
              WHEN 'Media & Publikasi' THEN 3
              ELSE 100
            END,
            created_at ASC
        ) AS rn
      FROM lab_divisions
    )
    UPDATE lab_divisions ld
    SET sort_order = ordered_div.rn
    FROM ordered_div
    WHERE ld.id = ordered_div.id
      AND NOT EXISTS (SELECT 1 FROM lab_divisions WHERE sort_order > 0);
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS jabatan_permissions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      jabatan_id UUID NOT NULL REFERENCES jabatan_positions(id) ON DELETE CASCADE,
      rule_key TEXT NOT NULL,
      access_level TEXT NOT NULL,
      CONSTRAINT jabatan_permissions_jabatan_rule_idx UNIQUE (jabatan_id, rule_key)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS proker_role_permissions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      proker_role TEXT NOT NULL,
      rule_key TEXT NOT NULL,
      access_level TEXT NOT NULL,
      CONSTRAINT proker_role_permissions_role_rule_idx UNIQUE (proker_role, rule_key)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS assistants (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      nim TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT,
      nickname TEXT,
      assistant_code TEXT,
      birth_date TEXT,
      avatar_url TEXT,
      jabatan_id UUID NOT NULL REFERENCES jabatan_positions(id) ON DELETE RESTRICT,
      division_id UUID REFERENCES lab_divisions(id) ON DELETE RESTRICT,
      prodi TEXT,
      angkatan TEXT,
      whatsapp_number TEXT,
      instagram TEXT,
      status TEXT NOT NULL DEFAULT 'Aktif',
      profile_completed BOOLEAN NOT NULL DEFAULT FALSE,
      must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    ALTER TABLE assistants
    ADD COLUMN IF NOT EXISTS division_id UUID REFERENCES lab_divisions(id) ON DELETE RESTRICT;
  `);

  await dbInstance.execute(sql`
    ALTER TABLE assistants
    ADD COLUMN IF NOT EXISTS assistant_code TEXT;
  `);

  await dbInstance.execute(sql`
    ALTER TABLE assistants
    ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      rejection_note TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      reviewed_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    UPDATE assistants a
    SET
      must_change_password = TRUE,
      profile_completed = TRUE
    WHERE a.profile_completed = FALSE
      AND a.must_change_password = FALSE
      AND a.nickname IS NOT NULL
      AND a.prodi IS NOT NULL
      AND a.angkatan IS NOT NULL
      AND a.birth_date IS NOT NULL
      AND a.whatsapp_number IS NOT NULL
      AND a.instagram IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM password_reset_requests r
        WHERE r.assistant_id = a.id
          AND r.status = 'APPROVED'
      );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS finance_transactions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      type TEXT NOT NULL,
      category TEXT NOT NULL,
      proker_id UUID,
      source_or_target TEXT NOT NULL,
      amount INTEGER NOT NULL,
      transaction_date TEXT,
      external_ref TEXT,
      description TEXT,
      proof_url TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      rejection_note TEXT,
      requested_by UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      approved_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      approved_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    ALTER TABLE finance_transactions
    ADD COLUMN IF NOT EXISTS transaction_date TEXT;
  `);

  await dbInstance.execute(sql`
    UPDATE finance_transactions
    SET transaction_date = to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')
    WHERE transaction_date IS NULL;
  `);

  await dbInstance.execute(sql`
    ALTER TABLE finance_transactions
    ALTER COLUMN transaction_date SET NOT NULL;
  `);

  await dbInstance.execute(sql`
    ALTER TABLE finance_transactions
    ADD COLUMN IF NOT EXISTS external_ref TEXT;
  `);

  await dbInstance.execute(sql`
    DROP INDEX IF EXISTS finance_transactions_external_ref_idx;
  `);

  await dbInstance.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS finance_transactions_external_ref_idx
    ON finance_transactions(external_ref);
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS finance_dues_periods (
      period_key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      start_month TEXT NOT NULL,
      months_count INTEGER NOT NULL DEFAULT 12,
      monthly_amount INTEGER NOT NULL DEFAULT 15000,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    INSERT INTO finance_dues_periods (
      period_key,
      label,
      start_month,
      months_count,
      monthly_amount,
      is_active
    )
    VALUES (
      '2026/2027',
      'Uang Kas Mobcomm 2026/2027',
      '2026-06',
      12,
      15000,
      TRUE
    )
    ON CONFLICT (period_key) DO NOTHING;
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS assistant_dues_payments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      period_key TEXT NOT NULL REFERENCES finance_dues_periods(period_key) ON DELETE CASCADE,
      month_key TEXT NOT NULL,
      is_paid BOOLEAN NOT NULL DEFAULT FALSE,
      amount INTEGER NOT NULL DEFAULT 15000,
      paid_at TIMESTAMPTZ,
      transaction_id UUID REFERENCES finance_transactions(id) ON DELETE SET NULL,
      updated_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT assistant_dues_payments_unique_idx UNIQUE (assistant_id, period_key, month_key)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS prokers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      description TEXT,
      cover_image_url TEXT,
      status TEXT NOT NULL DEFAULT 'PERLU_DILENGKAPI',
      lead_assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE RESTRICT,
      start_date TEXT,
      end_date TEXT,
      paused_at TIMESTAMPTZ,
      created_by UUID NOT NULL REFERENCES assistants(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS proker_divisions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      proker_id UUID NOT NULL REFERENCES prokers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT NOT NULL
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS proker_members (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      proker_id UUID NOT NULL REFERENCES prokers(id) ON DELETE CASCADE,
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      proker_role TEXT,
      proker_division_id UUID REFERENCES proker_divisions(id) ON DELETE SET NULL,
      CONSTRAINT proker_members_proker_assistant_idx UNIQUE (proker_id, assistant_id)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS proker_tasks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      proker_id UUID NOT NULL REFERENCES prokers(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      target_division_id UUID REFERENCES proker_divisions(id) ON DELETE CASCADE,
      is_all_divisions BOOLEAN NOT NULL DEFAULT FALSE,
      description TEXT,
      image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
      external_links JSONB NOT NULL DEFAULT '[]'::jsonb,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
      created_by UUID NOT NULL REFERENCES assistants(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    ALTER TABLE proker_tasks
    ADD COLUMN IF NOT EXISTS is_all_divisions BOOLEAN NOT NULL DEFAULT FALSE;
  `);

  await dbInstance.execute(sql`
    ALTER TABLE proker_tasks
    ALTER COLUMN target_division_id DROP NOT NULL;
  `);

  await dbInstance.execute(sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'proker_tasks_division_scope_chk'
      ) THEN
        ALTER TABLE proker_tasks
        ADD CONSTRAINT proker_tasks_division_scope_chk
        CHECK (
          (is_all_divisions = TRUE AND target_division_id IS NULL) OR
          (is_all_divisions = FALSE AND target_division_id IS NOT NULL)
        );
      END IF;
    END $$;
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS task_status_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      task_id UUID NOT NULL REFERENCES proker_tasks(id) ON DELETE CASCADE,
      requested_by UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      target_status TEXT NOT NULL,
      progress_description TEXT NOT NULL,
      image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
      external_links JSONB NOT NULL DEFAULT '[]'::jsonb,
      approval_status TEXT NOT NULL DEFAULT 'PENDING',
      reviewed_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      reviewed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      encrypted_value TEXT NOT NULL,
      updated_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS news_articles (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      cover_url TEXT,
      target_audience TEXT NOT NULL DEFAULT 'INTERNAL',
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by UUID NOT NULL REFERENCES assistants(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS cms_sections (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      section_key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      subtitle TEXT,
      banner_url TEXT,
      content_json JSONB DEFAULT NULL,
      updated_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS cms_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      section_id UUID NOT NULL REFERENCES cms_sections(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      image_url TEXT,
      link_url TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS calendar_categories (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT 'blue',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const existingCategories = await dbInstance
    .select({ id: schema.calendarCategories.id })
    .from(schema.calendarCategories)
    .limit(1);

  if (existingCategories.length === 0) {
    await dbInstance
      .insert(schema.calendarCategories)
      .values([...DEFAULT_CALENDAR_CATEGORIES_SEED])
      .onConflictDoNothing({ target: schema.calendarCategories.name });
  }

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS calendar_events (
      id TEXT PRIMARY KEY,
      calendar_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      location TEXT,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Agenda Lab',
      created_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    ALTER TABLE calendar_events
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES assistants(id) ON DELETE SET NULL;
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS attendance_locations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL UNIQUE,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      radius_meters INTEGER NOT NULL DEFAULT 100,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS meeting_role_permissions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      meeting_role TEXT NOT NULL,
      rule_key TEXT NOT NULL,
      access_level TEXT NOT NULL,
      CONSTRAINT meeting_role_permissions_role_rule_idx UNIQUE (meeting_role, rule_key)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS meeting_attendance_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      calendar_event_id TEXT NOT NULL UNIQUE REFERENCES calendar_events(id) ON DELETE CASCADE,
      created_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      qr_token TEXT NOT NULL UNIQUE,
      qr_is_open BOOLEAN NOT NULL DEFAULT TRUE,
      qr_expires_at TIMESTAMPTZ NOT NULL,
      geofence_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      location_id UUID REFERENCES attendance_locations(id) ON DELETE SET NULL,
      location_name TEXT,
      target_lat DOUBLE PRECISION,
      target_lng DOUBLE PRECISION,
      radius_meters INTEGER,
      participant_mode TEXT NOT NULL,
      participant_scope_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS meeting_attendance_records (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id UUID NOT NULL REFERENCES meeting_attendance_sessions(id) ON DELETE CASCADE,
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      participation_tag TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'TIDAK_HADIR',
      checked_in_at TIMESTAMPTZ,
      selfie_url TEXT,
      checkin_lat DOUBLE PRECISION,
      checkin_lng DOUBLE PRECISION,
      distance_meters INTEGER,
      is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
      override_by UUID REFERENCES assistants(id) ON DELETE SET NULL,
      override_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT meeting_attendance_records_session_assistant_idx UNIQUE (session_id, assistant_id)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS draft_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      draft_type TEXT NOT NULL,
      title TEXT NOT NULL,
      reference_id TEXT NOT NULL,
      owner_assistant_id UUID REFERENCES assistants(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT draft_items_type_reference_idx UNIQUE (draft_type, reference_id)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS agent_tokens (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'personal',
      oauth_client_id TEXT,
      token_hash TEXT NOT NULL UNIQUE,
      refresh_token_hash TEXT UNIQUE,
      token_prefix TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      expires_at TIMESTAMPTZ,
      last_used_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    ALTER TABLE agent_tokens
    ADD COLUMN IF NOT EXISTS auth_type TEXT NOT NULL DEFAULT 'personal';
  `);
  await dbInstance.execute(sql`
    ALTER TABLE agent_tokens
    ADD COLUMN IF NOT EXISTS oauth_client_id TEXT;
  `);
  await dbInstance.execute(sql`
    ALTER TABLE agent_tokens
    ADD COLUMN IF NOT EXISTS refresh_token_hash TEXT UNIQUE;
  `);
  await dbInstance.execute(sql`
    ALTER TABLE agent_tokens
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS oauth_clients (
      client_id TEXT PRIMARY KEY,
      client_secret_hash TEXT,
      client_name TEXT NOT NULL,
      redirect_uris JSONB NOT NULL,
      grant_types JSONB NOT NULL,
      token_endpoint_auth_method TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
      code_hash TEXT PRIMARY KEY,
      client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      redirect_uri TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      code_challenge_method TEXT NOT NULL,
      scope TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT id, 'mcp.access', 'ALLOWED'
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT
      id,
      'master.asisten_admin',
      CASE
        WHEN exclude_from_count = TRUE OR name IN ('Admin', 'Koordinator Lab') THEN 'ALLOWED'
        ELSE 'DENIED'
      END
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT
      id,
      'kalender.kategori',
      CASE
        WHEN exclude_from_count = TRUE OR name IN ('Admin', 'Koordinator Lab') THEN 'ALLOWED'
        ELSE 'DENIED'
      END
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  for (const rolePerm of DEFAULT_PROKER_ROLE_PERMISSIONS) {
    await dbInstance
      .insert(schema.prokerRolePermissions)
      .values(rolePerm)
      .onConflictDoNothing({
        target: [
          schema.prokerRolePermissions.proker_role,
          schema.prokerRolePermissions.rule_key,
        ],
      });
  }

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT
      id,
      'kalender.qr',
      CASE
        WHEN exclude_from_count = TRUE OR name IN ('Admin', 'Koordinator Lab', 'Wakil Koordinator', 'Sekretaris Lab', 'Kepala Divisi') THEN 'ALLOWED'
        ELSE 'DENIED'
      END
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT id, 'absensi.scan', 'ALLOWED'
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT
      id,
      'absensi.lokasi',
      CASE
        WHEN exclude_from_count = TRUE OR name IN ('Admin', 'Koordinator Lab') THEN 'ALLOWED'
        ELSE 'DENIED'
      END
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT
      id,
      'draft.access',
      CASE
        WHEN exclude_from_count = TRUE OR name IN ('Admin', 'Koordinator Lab', 'Wakil Koordinator', 'Sekretaris Lab') THEN 'ALL'
        ELSE 'SCOPED'
      END
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  for (const meetingPerm of DEFAULT_MEETING_ROLE_PERMISSIONS) {
    await dbInstance
      .insert(schema.meetingRolePermissions)
      .values(meetingPerm)
      .onConflictDoNothing({
        target: [
          schema.meetingRolePermissions.meeting_role,
          schema.meetingRolePermissions.rule_key,
        ],
      });
  }

  const existingLocations = await dbInstance
    .select({ id: schema.attendanceLocations.id })
    .from(schema.attendanceLocations)
    .limit(1);
  if (existingLocations.length === 0) {
    await dbInstance
      .insert(schema.attendanceLocations)
      .values([...DEFAULT_ATTENDANCE_LOCATIONS_SEED])
      .onConflictDoNothing({ target: schema.attendanceLocations.name });
  }

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      event_key TEXT NOT NULL,
      module TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      action_url TEXT,
      entity_type TEXT,
      entity_id TEXT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      dedupe_key TEXT UNIQUE,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_notifications_assistant_read_created
    ON notifications (assistant_id, is_read, created_at DESC);
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS notification_role_policies (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      scope_type TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      event_key TEXT NOT NULL,
      in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT notification_role_policies_scope_event_idx UNIQUE (scope_type, scope_key, event_key)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS notification_user_preferences (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      event_key TEXT NOT NULL,
      in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT notification_user_preferences_assistant_event_idx UNIQUE (assistant_id, event_key)
    );
  `);

  await dbInstance.execute(sql`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      assistant_id UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT,
      last_used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await dbInstance.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_assistant
    ON push_subscriptions (assistant_id);
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT id, 'notifikasi.manage_self', 'ALLOWED'
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT
      id,
      'notifikasi.settings',
      CASE
        WHEN exclude_from_count = TRUE OR name IN ('Admin', 'Koordinator Lab') THEN 'ALLOWED'
        ELSE 'DENIED'
      END
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  await seedDefaultNotificationPolicies(dbInstance);
}

export async function seedDefaultNotificationPoliciesForJabatan(
  dbInstance: AppDatabase,
  jabatanId: string
): Promise<void> {
  const jabatanEvents = NOTIFICATION_EVENT_CATALOG.filter(
    (item) => item.scopeType === 'JABATAN'
  );
  for (const ev of jabatanEvents) {
    await dbInstance
      .insert(schema.notificationRolePolicies)
      .values({
        scope_type: 'JABATAN',
        scope_key: jabatanId,
        event_key: ev.key,
        in_app_enabled: ev.defaultInApp,
        push_enabled: ev.defaultPush,
      })
      .onConflictDoNothing({
        target: [
          schema.notificationRolePolicies.scope_type,
          schema.notificationRolePolicies.scope_key,
          schema.notificationRolePolicies.event_key,
        ],
      });
  }
}

export async function seedDefaultNotificationPolicies(
  dbInstance: AppDatabase = getDb()
): Promise<void> {
  const allPositions = await dbInstance.select().from(schema.jabatanPositions);
  for (const pos of allPositions) {
    await seedDefaultNotificationPoliciesForJabatan(dbInstance, pos.id);
  }

  const prokerEvents = NOTIFICATION_EVENT_CATALOG.filter(
    (item) => item.scopeType === 'PROKER_ROLE'
  );
  for (const role of PROKER_ROLES) {
    for (const ev of prokerEvents) {
      await dbInstance
        .insert(schema.notificationRolePolicies)
        .values({
          scope_type: 'PROKER_ROLE',
          scope_key: role,
          event_key: ev.key,
          in_app_enabled: ev.defaultInApp,
          push_enabled: ev.defaultPush,
        })
        .onConflictDoNothing({
          target: [
            schema.notificationRolePolicies.scope_type,
            schema.notificationRolePolicies.scope_key,
            schema.notificationRolePolicies.event_key,
          ],
        });
    }
  }
}

export interface DefaultAttendanceLocationSeedItem {
  name: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  is_active: boolean;
  sort_order: number;
}

export const DEFAULT_ATTENDANCE_LOCATIONS_SEED: readonly DefaultAttendanceLocationSeedItem[] =
  [
    {
      name: 'Telkom University Landmark Tower (TULT)',
      latitude: -6.969282,
      longitude: 107.628157,
      radius_meters: 100,
      is_active: true,
      sort_order: 1,
    },
    {
      name: 'Universitas Telkom (Area Kampus)',
      latitude: -6.9734163,
      longitude: 107.630406,
      radius_meters: 500,
      is_active: true,
      sort_order: 2,
    },
  ];

export const DEFAULT_MEETING_ROLE_PERMISSIONS: ReadonlyArray<{
  meeting_role: string;
  rule_key: string;
  access_level: string;
}> = [
  { meeting_role: 'PEMBUAT_RAPAT', rule_key: 'meeting.qr_control', access_level: 'ALLOWED' },
  { meeting_role: 'PEMBUAT_RAPAT', rule_key: 'meeting.draft_view', access_level: 'FULL' },
  { meeting_role: 'PEMBUAT_RAPAT', rule_key: 'meeting.attendance_override', access_level: 'ALLOWED' },
  { meeting_role: 'PEMBUAT_RAPAT', rule_key: 'meeting.export', access_level: 'ALLOWED' },
  { meeting_role: 'PESERTA_RAPAT', rule_key: 'meeting.qr_control', access_level: 'DENIED' },
  { meeting_role: 'PESERTA_RAPAT', rule_key: 'meeting.draft_view', access_level: 'SELF_ONLY' },
  { meeting_role: 'PESERTA_RAPAT', rule_key: 'meeting.attendance_override', access_level: 'DENIED' },
  { meeting_role: 'PESERTA_RAPAT', rule_key: 'meeting.export', access_level: 'DENIED' },
];

export interface DefaultCalendarCategorySeedItem {
  name: string;
  color: 'blue' | 'amber' | 'green' | 'purple';
  sort_order: number;
}

export const DEFAULT_CALENDAR_CATEGORIES_SEED: readonly DefaultCalendarCategorySeedItem[] =
  [
    { name: 'Rapat Internal', color: 'blue', sort_order: 1 },
    { name: 'Tech Talk', color: 'amber', sort_order: 2 },
    { name: 'Training', color: 'purple', sort_order: 3 },
    { name: 'Maintenance', color: 'green', sort_order: 4 },
  ];

export interface DefaultDivisionSeedItem {
  name: string;
  description: string;
  sort_order: number;
}

export const DEFAULT_DIVISION_SEED: readonly DefaultDivisionSeedItem[] = [
  {
    name: 'Riset & Teknologi',
    description:
      'Pengembangan riset 5G/6G, OpenRAN, SDR, dan inovasi teknologi laboratorium',
    sort_order: 1,
  },
  {
    name: 'Praktikum',
    description:
      'Pengelolaan modul, jadwal, dan pelaksanaan praktikum sistem komunikasi',
    sort_order: 2,
  },
  {
    name: 'Media & Publikasi',
    description:
      'Desain visual, dokumentasi kegiatan, media sosial, dan publikasi laboratorium',
    sort_order: 3,
  },
];

export interface DefaultJabatanSeedItem {
  name: string;
  description: string;
  category: 'INTI' | 'KEPALA_DIVISI' | 'STAFF_DIVISI';
  sort_order: number;
  exclude_from_count: boolean;
  is_system: boolean;
  permissions: Record<string, string>;
}

export const DEFAULT_JABATAN_SEED: readonly DefaultJabatanSeedItem[] = [
  {
    name: 'Admin',
    description: 'Administrator sistem dengan akses penuh pengaturan RBAC, master data, dan integrasi',
    category: 'INTI',
    sort_order: 1,
    exclude_from_count: true,
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.asisten_admin': 'ALLOWED',
      'master.jabatan': 'CRUD',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'CRUD',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'kalender.kategori': 'ALLOWED',
      'kalender.qr': 'ALLOWED',
      'absensi.scan': 'ALLOWED',
      'absensi.lokasi': 'ALLOWED',
      'draft.access': 'ALL',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'ALLOWED',
      'settings.access': 'ALLOWED',
      'mcp.access': 'ALLOWED',
      'notifikasi.manage_self': 'ALLOWED',
      'notifikasi.settings': 'ALLOWED',
    },
  },
  {
    name: 'Koordinator Lab',
    description: 'Pimpinan tertinggi kepengurusan laboratorium dengan akses penuh sistem',
    category: 'INTI',
    sort_order: 2,
    exclude_from_count: false,
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.asisten_admin': 'ALLOWED',
      'master.jabatan': 'CRUD',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'CRUD',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'kalender.kategori': 'ALLOWED',
      'kalender.qr': 'ALLOWED',
      'absensi.scan': 'ALLOWED',
      'absensi.lokasi': 'ALLOWED',
      'draft.access': 'ALL',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'ALLOWED',
      'settings.access': 'ALLOWED',
      'mcp.access': 'ALLOWED',
      'notifikasi.manage_self': 'ALLOWED',
      'notifikasi.settings': 'ALLOWED',
    },
  },
  {
    name: 'Wakil Koordinator',
    description: 'Wakil pimpinan laboratorium dan pengawas operasional proker',
    category: 'INTI',
    sort_order: 3,
    exclude_from_count: false,
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.asisten_admin': 'DENIED',
      'master.jabatan': 'VIEW_ONLY',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'VIEW_ONLY',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'kalender.kategori': 'DENIED',
      'kalender.qr': 'ALLOWED',
      'absensi.scan': 'ALLOWED',
      'absensi.lokasi': 'DENIED',
      'draft.access': 'ALL',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'ALLOWED',
      'settings.access': 'HIDDEN',
      'mcp.access': 'ALLOWED',
      'notifikasi.manage_self': 'ALLOWED',
      'notifikasi.settings': 'DENIED',
    },
  },
  {
    name: 'Sekretaris Lab',
    description: 'Pengelola administrasi data asisten, agenda kalender, dan publikasi',
    category: 'INTI',
    sort_order: 4,
    exclude_from_count: false,
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.asisten_admin': 'DENIED',
      'master.jabatan': 'VIEW_ONLY',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'VIEW_ONLY',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'kalender.kategori': 'DENIED',
      'kalender.qr': 'ALLOWED',
      'absensi.scan': 'ALLOWED',
      'absensi.lokasi': 'DENIED',
      'draft.access': 'ALL',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
      'mcp.access': 'ALLOWED',
      'notifikasi.manage_self': 'ALLOWED',
      'notifikasi.settings': 'DENIED',
    },
  },
  {
    name: 'Bendahara Lab',
    description: 'Pengelola kas asisten, transaksi keuangan, dan persetujuan pengajuan kas',
    category: 'INTI',
    sort_order: 5,
    exclude_from_count: false,
    is_system: true,
    permissions: {
      'master.asisten': 'VIEW_ONLY',
      'master.asisten_admin': 'DENIED',
      'master.jabatan': 'HIDDEN',
      'proker.manager': 'DENIED',
      'kas.asisten': 'CRUD',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'VIEW_ONLY',
      'kalender.kategori': 'DENIED',
      'kalender.qr': 'DENIED',
      'absensi.scan': 'ALLOWED',
      'absensi.lokasi': 'DENIED',
      'draft.access': 'SCOPED',
      'berita.kelola': 'VIEW_ONLY',
      'reset_pw.acc': 'DENIED',
      'cms.manage': 'DENIED',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
      'mcp.access': 'ALLOWED',
      'notifikasi.manage_self': 'ALLOWED',
      'notifikasi.settings': 'DENIED',
    },
  },
  {
    name: 'Kepala Divisi',
    description: 'Koordinator divisi riset/praktikum dan penyedia program kerja divisi',
    category: 'KEPALA_DIVISI',
    sort_order: 6,
    exclude_from_count: false,
    is_system: false,
    permissions: {
      'master.asisten': 'VIEW_ONLY',
      'master.asisten_admin': 'DENIED',
      'master.jabatan': 'HIDDEN',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'HIDDEN',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'VIEW_ONLY',
      'kalender.kategori': 'DENIED',
      'kalender.qr': 'ALLOWED',
      'absensi.scan': 'ALLOWED',
      'absensi.lokasi': 'DENIED',
      'draft.access': 'SCOPED',
      'berita.kelola': 'VIEW_ONLY',
      'reset_pw.acc': 'DENIED',
      'cms.manage': 'DENIED',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
      'mcp.access': 'ALLOWED',
      'notifikasi.manage_self': 'ALLOWED',
      'notifikasi.settings': 'DENIED',
    },
  },
  {
    name: 'Staff Divisi',
    description: 'Anggota aktif kepengurusan dan pelaksana kegiatan divisi laboratorium',
    category: 'STAFF_DIVISI',
    sort_order: 7,
    exclude_from_count: false,
    is_system: false,
    permissions: {
      'master.asisten': 'HIDDEN',
      'master.asisten_admin': 'DENIED',
      'master.jabatan': 'HIDDEN',
      'proker.manager': 'DENIED',
      'kas.asisten': 'HIDDEN',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'VIEW_ONLY',
      'kalender.kategori': 'DENIED',
      'kalender.qr': 'DENIED',
      'absensi.scan': 'ALLOWED',
      'absensi.lokasi': 'DENIED',
      'draft.access': 'SCOPED',
      'berita.kelola': 'DENIED',
      'reset_pw.acc': 'DENIED',
      'cms.manage': 'DENIED',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
      'mcp.access': 'ALLOWED',
      'notifikasi.manage_self': 'ALLOWED',
      'notifikasi.settings': 'DENIED',
    },
  },
];

export const DEFAULT_PROKER_ROLE_PERMISSIONS: ReadonlyArray<{
  proker_role: string;
  rule_key: string;
  access_level: string;
}> = [
  // Penanggung Jawab (Ketua Pelaksana)
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.panitia', access_level: 'CRUD' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.panitia.add', access_level: 'ALLOWED' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.kanban.visibility', access_level: 'ALL_DIVISIONS' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.kanban', access_level: 'CREATE_AND_APPROVE' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.kanban.all_divisions_task', access_level: 'MANAGE_AND_ACC' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.progress.visibility', access_level: 'ALL_DIVISIONS' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.progress.manage', access_level: 'MANAGE' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.calendar.visibility', access_level: 'ALL_DIVISIONS' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.calendar.manage', access_level: 'MANAGE' },
  { proker_role: 'PENANGGUNG_JAWAB', rule_key: 'proker.settings', access_level: 'CRUD' },

  // Inti (Sekretaris / Bendahara Proker)
  { proker_role: 'INTI', rule_key: 'proker.panitia', access_level: 'CRUD' },
  { proker_role: 'INTI', rule_key: 'proker.panitia.add', access_level: 'ALLOWED' },
  { proker_role: 'INTI', rule_key: 'proker.kanban.visibility', access_level: 'ALL_DIVISIONS' },
  { proker_role: 'INTI', rule_key: 'proker.kanban', access_level: 'CREATE_AND_APPROVE' },
  { proker_role: 'INTI', rule_key: 'proker.kanban.all_divisions_task', access_level: 'MANAGE_AND_ACC' },
  { proker_role: 'INTI', rule_key: 'proker.progress.visibility', access_level: 'ALL_DIVISIONS' },
  { proker_role: 'INTI', rule_key: 'proker.progress.manage', access_level: 'MANAGE' },
  { proker_role: 'INTI', rule_key: 'proker.calendar.visibility', access_level: 'ALL_DIVISIONS' },
  { proker_role: 'INTI', rule_key: 'proker.calendar.manage', access_level: 'MANAGE' },
  { proker_role: 'INTI', rule_key: 'proker.settings', access_level: 'CRUD' },

  // Kepala Divisi
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.panitia', access_level: 'VIEW_ONLY' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.panitia.add', access_level: 'DENIED' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.kanban.visibility', access_level: 'OWN_DIVISION' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.kanban', access_level: 'MANAGE_DIVISION_TASKS' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.kanban.all_divisions_task', access_level: 'SUBMIT_PROGRESS' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.progress.visibility', access_level: 'OWN_DIVISION' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.progress.manage', access_level: 'MANAGE' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.calendar.visibility', access_level: 'OWN_DIVISION' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.calendar.manage', access_level: 'MANAGE' },
  { proker_role: 'KEPALA_DIVISI', rule_key: 'proker.settings', access_level: 'HIDDEN' },

  // Staff Divisi
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.panitia', access_level: 'VIEW_ONLY' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.panitia.add', access_level: 'DENIED' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.kanban.visibility', access_level: 'OWN_DIVISION' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.kanban', access_level: 'SUBMIT_PROGRESS' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.kanban.all_divisions_task', access_level: 'VIEW_ONLY' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.progress.visibility', access_level: 'OWN_DIVISION' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.progress.manage', access_level: 'VIEW_ONLY' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.calendar.visibility', access_level: 'OWN_DIVISION' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.calendar.manage', access_level: 'VIEW_ONLY' },
  { proker_role: 'STAFF_DIVISI', rule_key: 'proker.settings', access_level: 'HIDDEN' },
];

export async function seedDefaultRbacAndUsers(
  dbInstance: AppDatabase = getDb()
): Promise<Map<string, string>> {
  const divisionMap = new Map<string, string>();
  for (const divItem of DEFAULT_DIVISION_SEED) {
    const existingDiv = await dbInstance
      .select()
      .from(schema.labDivisions)
      .where(eq(schema.labDivisions.name, divItem.name));

    let divisionId: string;
    if (existingDiv[0]) {
      divisionId = existingDiv[0].id;
      if (existingDiv[0].sort_order === 0) {
        await dbInstance
          .update(schema.labDivisions)
          .set({ sort_order: divItem.sort_order })
          .where(eq(schema.labDivisions.id, divisionId));
      }
    } else {
      const [insertedDiv] = await dbInstance
        .insert(schema.labDivisions)
        .values({
          name: divItem.name,
          description: divItem.description,
          sort_order: divItem.sort_order,
        })
        .returning();
      if (!insertedDiv) {
        throw new Error(`Failed to seed division: ${divItem.name}`);
      }
      divisionId = insertedDiv.id;
    }
    divisionMap.set(divItem.name, divisionId);
  }

  const jabatanMap = new Map<string, string>();

  for (const item of DEFAULT_JABATAN_SEED) {
    const existing = await dbInstance
      .select()
      .from(schema.jabatanPositions)
      .where(eq(schema.jabatanPositions.name, item.name));

    let jabatanId: string;
    if (existing[0]) {
      jabatanId = existing[0].id;
      const updates: Partial<typeof schema.jabatanPositions.$inferInsert> = {};
      if (existing[0].category !== item.category) {
        updates.category = item.category;
      }
      if (existing[0].sort_order === 0) {
        updates.sort_order = item.sort_order;
      }
      if (Object.keys(updates).length > 0) {
        await dbInstance
          .update(schema.jabatanPositions)
          .set(updates)
          .where(eq(schema.jabatanPositions.id, jabatanId));
      }
    } else {
      const [inserted] = await dbInstance
        .insert(schema.jabatanPositions)
        .values({
          name: item.name,
          description: item.description,
          category: item.category,
          sort_order: item.sort_order,
          exclude_from_count: item.exclude_from_count,
          is_system: item.is_system,
        })
        .returning();
      if (!inserted) {
        throw new Error(`Failed to seed jabatan: ${item.name}`);
      }
      jabatanId = inserted.id;
    }

    jabatanMap.set(item.name, jabatanId);

    for (const [ruleKey, accessLevel] of Object.entries(item.permissions)) {
      await dbInstance
        .insert(schema.jabatanPermissions)
        .values({
          jabatan_id: jabatanId,
          rule_key: ruleKey,
          access_level: accessLevel,
        })
        .onConflictDoUpdate({
          target: [
            schema.jabatanPermissions.jabatan_id,
            schema.jabatanPermissions.rule_key,
          ],
          set: { access_level: accessLevel },
        });
    }
  }

  await dbInstance.execute(sql`
    INSERT INTO jabatan_permissions (jabatan_id, rule_key, access_level)
    SELECT
      id,
      'kalender.kategori',
      CASE
        WHEN exclude_from_count = TRUE OR name IN ('Admin', 'Koordinator Lab') THEN 'ALLOWED'
        ELSE 'DENIED'
      END
    FROM jabatan_positions
    ON CONFLICT (jabatan_id, rule_key) DO NOTHING;
  `);

  for (const rolePerm of DEFAULT_PROKER_ROLE_PERMISSIONS) {
    await dbInstance
      .insert(schema.prokerRolePermissions)
      .values(rolePerm)
      .onConflictDoUpdate({
        target: [
          schema.prokerRolePermissions.proker_role,
          schema.prokerRolePermissions.rule_key,
        ],
        set: { access_level: rolePerm.access_level },
      });
  }

  for (const meetingPerm of DEFAULT_MEETING_ROLE_PERMISSIONS) {
    await dbInstance
      .insert(schema.meetingRolePermissions)
      .values(meetingPerm)
      .onConflictDoUpdate({
        target: [
          schema.meetingRolePermissions.meeting_role,
          schema.meetingRolePermissions.rule_key,
        ],
        set: { access_level: meetingPerm.access_level },
      });
  }

  const existingLocations = await dbInstance
    .select({ id: schema.attendanceLocations.id })
    .from(schema.attendanceLocations)
    .limit(1);
  if (existingLocations.length === 0) {
    await dbInstance
      .insert(schema.attendanceLocations)
      .values([...DEFAULT_ATTENDANCE_LOCATIONS_SEED])
      .onConflictDoNothing({ target: schema.attendanceLocations.name });
  }

  const koorId = jabatanMap.get('Koordinator Lab');
  const bendaharaId = jabatanMap.get('Bendahara Lab');
  const kadivId = jabatanMap.get('Kepala Divisi');
  const staffId = jabatanMap.get('Staff Divisi');
  const risetId = divisionMap.get('Riset & Teknologi') ?? null;
  const praktikumId = divisionMap.get('Praktikum') ?? null;

  if (koorId && bendaharaId && kadivId && staffId) {
    const defaultPasswordHash = await bcrypt.hash('Password123!', 10);
    const onboardingHash = await bcrypt.hash('1101210112', 10);

    const sampleUsers = [
      {
        nim: '1101210001',
        password_hash: defaultPasswordHash,
        full_name: 'Adam Arfa Sidqi',
        nickname: 'Adam',
        birth_date: '2003-05-14',
        jabatan_id: koorId,
        division_id: null,
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2022',
        whatsapp_number: '081288990011',
        instagram: '@adamarfa',
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210088',
        password_hash: defaultPasswordHash,
        full_name: 'Nabila Safitri',
        nickname: 'Nabila',
        birth_date: '2003-08-21',
        jabatan_id: bendaharaId,
        division_id: null,
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2022',
        whatsapp_number: '081344556677',
        instagram: '@nabilasaf',
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210105',
        password_hash: defaultPasswordHash,
        full_name: 'Dimas Prasetyo',
        nickname: 'Dimas',
        birth_date: '2004-01-19',
        jabatan_id: kadivId,
        division_id: risetId,
        prodi: 'S1 Informatika',
        angkatan: '2023',
        whatsapp_number: '082199887766',
        instagram: '@dimaspr',
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210112',
        password_hash: onboardingHash,
        full_name: null,
        nickname: null,
        birth_date: null,
        jabatan_id: staffId,
        division_id: praktikumId,
        prodi: null,
        angkatan: null,
        whatsapp_number: null,
        instagram: null,
        status: 'Aktif',
        profile_completed: false,
      },
    ];

    for (const user of sampleUsers) {
      await dbInstance
        .insert(schema.assistants)
        .values(user)
        .onConflictDoNothing({ target: schema.assistants.nim });

      if (user.division_id) {
        const existingUser = await dbInstance
          .select()
          .from(schema.assistants)
          .where(eq(schema.assistants.nim, user.nim));
        if (existingUser[0] && existingUser[0].division_id === null) {
          await dbInstance
            .update(schema.assistants)
            .set({ division_id: user.division_id })
            .where(eq(schema.assistants.id, existingUser[0].id));
        }
      }
    }
  }

  const existingCalCategories = await dbInstance
    .select({ id: schema.calendarCategories.id })
    .from(schema.calendarCategories)
    .limit(1);
  if (existingCalCategories.length === 0) {
    await dbInstance
      .insert(schema.calendarCategories)
      .values([...DEFAULT_CALENDAR_CATEGORIES_SEED])
      .onConflictDoNothing({ target: schema.calendarCategories.name });
  }

  const existingCalEvents = await dbInstance
    .select({ id: schema.calendarEvents.id })
    .from(schema.calendarEvents);
  if (existingCalEvents.length === 0) {
    await dbInstance
      .insert(schema.calendarEvents)
      .values([
        {
          id: 'gcal-evt-01',
          calendar_id: 'mobcomm-lab-2026@telkomuniversity.ac.id',
          title: 'Rapat Koordinasi Bulanan Asisten Mobcomm',
          description:
            'Evaluasi praktikum sistem komunikasi & persiapan riset 5G',
          location: 'Ruang Lab Mobcomm TULT 11.04',
          start_date: '2026-12-03',
          end_date: '2026-12-03',
          category: 'Rapat Internal',
        },
        {
          id: 'gcal-evt-02',
          calendar_id: 'mobcomm-lab-2026@telkomuniversity.ac.id',
          title: 'Sesi Hands-On USRP B210 & OpenAirInterface',
          description: 'Pelatihan kalibrasi perangkat SDR bagi asisten riset',
          location: 'Lab Riset Mobcomm',
          start_date: '2026-12-10',
          end_date: '2026-12-10',
          category: 'Riset & Praktikum',
        },
        {
          id: 'gcal-evt-03',
          calendar_id: 'mobcomm-lab-2026@telkomuniversity.ac.id',
          title: 'Maintenance Server & Inventaris Perangkat RF',
          description: 'Pengecekan berkala spectrum analyzer dan antena',
          location: 'Ruang Server Lab Mobcomm',
          start_date: '2026-12-18',
          end_date: '2026-12-18',
          category: 'Operasional Lab',
        },
      ])
      .onConflictDoNothing();
  }

  return jabatanMap;
}
