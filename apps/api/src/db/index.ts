import bcrypt from 'bcryptjs';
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
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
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
      birth_date TEXT,
      avatar_url TEXT,
      jabatan_id UUID NOT NULL REFERENCES jabatan_positions(id) ON DELETE RESTRICT,
      prodi TEXT,
      angkatan TEXT,
      whatsapp_number TEXT,
      instagram TEXT,
      status TEXT NOT NULL DEFAULT 'Aktif',
      profile_completed BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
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
    CREATE TABLE IF NOT EXISTS finance_transactions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      type TEXT NOT NULL,
      category TEXT NOT NULL,
      proker_id UUID,
      source_or_target TEXT NOT NULL,
      amount INTEGER NOT NULL,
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
      target_division_id UUID NOT NULL REFERENCES proker_divisions(id) ON DELETE CASCADE,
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
}

export interface DefaultJabatanSeedItem {
  name: string;
  description: string;
  is_system: boolean;
  permissions: Record<string, string>;
}

export const DEFAULT_JABATAN_SEED: readonly DefaultJabatanSeedItem[] = [
  {
    name: 'Admin',
    description: 'Administrator sistem dengan akses penuh pengaturan RBAC, master data, dan integrasi',
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.jabatan': 'CRUD',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'CRUD',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'ALLOWED',
      'settings.access': 'ALLOWED',
    },
  },
  {
    name: 'Koordinator Lab',
    description: 'Pimpinan tertinggi kepengurusan laboratorium dengan akses penuh sistem',
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.jabatan': 'CRUD',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'CRUD',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'ALLOWED',
      'settings.access': 'ALLOWED',
    },
  },
  {
    name: 'Wakil Koordinator',
    description: 'Wakil pimpinan laboratorium dan pengawas operasional proker',
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.jabatan': 'VIEW_ONLY',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'VIEW_ONLY',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'ALLOWED',
      'settings.access': 'HIDDEN',
    },
  },
  {
    name: 'Sekretaris Lab',
    description: 'Pengelola administrasi data asisten, agenda kalender, dan publikasi',
    is_system: true,
    permissions: {
      'master.asisten': 'CRUD',
      'master.jabatan': 'VIEW_ONLY',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'VIEW_ONLY',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'CRUD',
      'berita.kelola': 'CRUD',
      'reset_pw.acc': 'ALLOWED',
      'cms.manage': 'CRUD',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
    },
  },
  {
    name: 'Bendahara Lab',
    description: 'Pengelola kas asisten, transaksi keuangan, dan persetujuan pengajuan kas',
    is_system: true,
    permissions: {
      'master.asisten': 'VIEW_ONLY',
      'master.jabatan': 'HIDDEN',
      'proker.manager': 'DENIED',
      'kas.asisten': 'CRUD',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'VIEW_ONLY',
      'berita.kelola': 'VIEW_ONLY',
      'reset_pw.acc': 'DENIED',
      'cms.manage': 'DENIED',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
    },
  },
  {
    name: 'Kepala Divisi',
    description: 'Koordinator divisi riset/praktikum dan penyedia program kerja divisi',
    is_system: false,
    permissions: {
      'master.asisten': 'VIEW_ONLY',
      'master.jabatan': 'HIDDEN',
      'proker.manager': 'ALLOWED',
      'kas.asisten': 'HIDDEN',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'VIEW_ONLY',
      'berita.kelola': 'VIEW_ONLY',
      'reset_pw.acc': 'DENIED',
      'cms.manage': 'DENIED',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
    },
  },
  {
    name: 'Asisten Divisi',
    description: 'Anggota aktif kepengurusan dan pelaksana kegiatan laboratorium',
    is_system: false,
    permissions: {
      'master.asisten': 'HIDDEN',
      'master.jabatan': 'HIDDEN',
      'proker.manager': 'DENIED',
      'kas.asisten': 'HIDDEN',
      'kas.pengajuan': 'ALLOWED',
      'kalender.lab': 'VIEW_ONLY',
      'berita.kelola': 'DENIED',
      'reset_pw.acc': 'DENIED',
      'cms.manage': 'DENIED',
      'settings.integrasi': 'DENIED',
      'settings.access': 'HIDDEN',
    },
  },
];

export const DEFAULT_PROKER_ROLE_PERMISSIONS: ReadonlyArray<{
  proker_role: string;
  rule_key: string;
  access_level: string;
}> = [
  {
    proker_role: 'PENANGGUNG_JAWAB',
    rule_key: 'proker.panitia',
    access_level: 'CRUD',
  },
  {
    proker_role: 'PENANGGUNG_JAWAB',
    rule_key: 'proker.kanban',
    access_level: 'CREATE_AND_APPROVE',
  },
  {
    proker_role: 'INTI',
    rule_key: 'proker.panitia',
    access_level: 'CRUD',
  },
  {
    proker_role: 'INTI',
    rule_key: 'proker.kanban',
    access_level: 'CREATE_AND_APPROVE',
  },
  {
    proker_role: 'KEPALA_DIVISI',
    rule_key: 'proker.panitia',
    access_level: 'VIEW_ONLY',
  },
  {
    proker_role: 'KEPALA_DIVISI',
    rule_key: 'proker.kanban',
    access_level: 'MANAGE_DIVISION_TASKS',
  },
  {
    proker_role: 'STAFF_DIVISI',
    rule_key: 'proker.panitia',
    access_level: 'VIEW_ONLY',
  },
  {
    proker_role: 'STAFF_DIVISI',
    rule_key: 'proker.kanban',
    access_level: 'SUBMIT_PROGRESS',
  },
];

export async function seedDefaultRbacAndUsers(
  dbInstance: AppDatabase = getDb()
): Promise<Map<string, string>> {
  const jabatanMap = new Map<string, string>();

  for (const item of DEFAULT_JABATAN_SEED) {
    const existing = await dbInstance
      .select()
      .from(schema.jabatanPositions)
      .where(eq(schema.jabatanPositions.name, item.name));

    let jabatanId: string;
    if (existing[0]) {
      jabatanId = existing[0].id;
    } else {
      const [inserted] = await dbInstance
        .insert(schema.jabatanPositions)
        .values({
          name: item.name,
          description: item.description,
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

  const koorId = jabatanMap.get('Koordinator Lab');
  const bendaharaId = jabatanMap.get('Bendahara Lab');
  const kadivId = jabatanMap.get('Kepala Divisi');
  const asistenId = jabatanMap.get('Asisten Divisi');

  if (koorId && bendaharaId && kadivId && asistenId) {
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
        jabatan_id: asistenId,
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
    }
  }

  return jabatanMap;
}
