import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  applySchemaMigrations,
  createDatabaseClient,
  seedDefaultRbacAndUsers,
  type AppDatabase,
} from '../../apps/api/src/db/index.js';
import { assistants, labDivisions } from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';

function extractCookieHeader(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) {
    throw new Error('Missing Set-Cookie header');
  }
  const match = setCookie.match(/mobcomm_session=([^;]+)/);
  if (!match?.[1]) {
    throw new Error(`Invalid Set-Cookie header: ${setCookie}`);
  }
  return `mobcomm_session=${match[1]}`;
}

async function loginCookie(
  app: ReturnType<typeof createApp>,
  nim: string,
  password: string
): Promise<string> {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nim, password }),
  });
  if (res.status !== 200) {
    throw new Error(`Login failed for ${nim}: ${res.status}`);
  }
  return extractCookieHeader(res);
}

async function createPersonalMcpToken(
  app: ReturnType<typeof createApp>,
  cookie: string,
  name: string
): Promise<string> {
  const res = await app.request('/api/profile/mcp-tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name }),
  });
  if (res.status !== 201) {
    throw new Error(`Failed to create MCP token: ${res.status}`);
  }
  const json = (await res.json()) as { raw_token: string };
  return json.raw_token;
}

async function mcpRpc(
  app: ReturnType<typeof createApp>,
  bearerToken: string,
  method: string,
  params?: Record<string, unknown>,
  id = 1
): Promise<Response> {
  return app.request('/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${bearerToken}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      params: params ?? {},
    }),
  });
}

async function callMcpTool<T>(
  app: ReturnType<typeof createApp>,
  bearerToken: string,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ isError: boolean; data: T }> {
  const res = await mcpRpc(app, bearerToken, 'tools/call', {
    name,
    arguments: args,
  });
  expect(res.status).toBe(200);
  const payload = (await res.json()) as {
    result: {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
  };
  return {
    isError: Boolean(payload.result.isError),
    data: JSON.parse(payload.result.content[0]?.text ?? '{}') as T,
  };
}

describe('M8 — Dynamic Sort Order Master Asisten, Admin Label Exclusion & Hide Admin RBAC (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let rateLimiter: SlidingWindowRateLimiter;
  let mcpRateLimiter: SlidingWindowRateLimiter;
  let jabatanMap: Map<string, string>;
  let divisionMap: Map<string, string>;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        agent_tokens,
        password_reset_requests,
        sessions,
        assistants,
        jabatan_permissions,
        proker_role_permissions,
        jabatan_positions,
        lab_divisions,
        audit_logs
      RESTART IDENTITY CASCADE;
    `);
    jabatanMap = await seedDefaultRbacAndUsers(db);
    const divs = await db.select().from(labDivisions);
    divisionMap = new Map(divs.map((d) => [d.name, d.id]));
    rateLimiter = new SlidingWindowRateLimiter(30, 60_000);
    mcpRateLimiter = new SlidingWindowRateLimiter(120, 60_000);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  async function seedHierarchyUsers(): Promise<void> {
    const hash = await bcrypt.hash('Password123!', 10);
    const adminId = jabatanMap.get('Admin')!;
    const wakoorId = jabatanMap.get('Wakil Koordinator')!;
    const sekreId = jabatanMap.get('Sekretaris Lab')!;
    const kadivId = jabatanMap.get('Kepala Divisi')!;
    const staffId = jabatanMap.get('Staff Divisi')!;
    const risetId = divisionMap.get('Riset & Teknologi')!;
    const praktikumId = divisionMap.get('Praktikum')!;
    const mediaId = divisionMap.get('Media & Publikasi')!;

    await db.insert(assistants).values([
      {
        nim: '1101210000',
        password_hash: hash,
        full_name: 'Super Admin',
        jabatan_id: adminId,
        division_id: null,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210050',
        password_hash: hash,
        full_name: 'Wakil Koor',
        jabatan_id: wakoorId,
        division_id: null,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210060',
        password_hash: hash,
        full_name: 'Sekretaris Satu',
        jabatan_id: sekreId,
        division_id: null,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210220',
        password_hash: hash,
        full_name: 'Staff Riset B',
        jabatan_id: staffId,
        division_id: risetId,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210210',
        password_hash: hash,
        full_name: 'Staff Riset A',
        jabatan_id: staffId,
        division_id: risetId,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210300',
        password_hash: hash,
        full_name: 'Kadiv Praktikum',
        jabatan_id: kadivId,
        division_id: praktikumId,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210310',
        password_hash: hash,
        full_name: 'Staff Praktikum',
        jabatan_id: staffId,
        division_id: praktikumId,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210400',
        password_hash: hash,
        full_name: 'Staff Media',
        jabatan_id: staffId,
        division_id: mediaId,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '1101210010',
        password_hash: hash,
        full_name: null,
        jabatan_id: wakoorId,
        division_id: null,
        status: 'Aktif',
        profile_completed: false,
      },
    ]);
  }

  it('Scenario 1: Default hierarchy sorting (INTI -> per-division Kadiv/Staff -> Onboarding by NIM) & Hide Admin default ON', async () => {
    const app = createApp({ db, rateLimiter, mcpRateLimiter });
    await seedHierarchyUsers();

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    // Default (Hide Admin = ON) hides Admin 1101210000
    const defaultRes = await app.request('/api/assistants', {
      headers: { Cookie: koorCookie },
    });
    expect(defaultRes.status).toBe(200);
    const defaultJson = (await defaultRes.json()) as {
      assistants: Array<{ nim: string; profile_completed: boolean }>;
    };
    expect(defaultJson.assistants.map((a) => a.nim)).toEqual([
      '1101210001', // Koordinator Lab
      '1101210050', // Wakil Koordinator
      '1101210060', // Sekretaris Lab
      '1101210088', // Bendahara Lab
      '1101210105', // Kadiv Riset & Teknologi
      '1101210210', // Staff Riset & Teknologi (smaller NIM)
      '1101210220', // Staff Riset & Teknologi (larger NIM)
      '1101210300', // Kadiv Praktikum
      '1101210310', // Staff Praktikum
      '1101210400', // Staff Media & Publikasi
      '1101210010', // Onboarding Wakoor (sorted at bottom by NIM ASC!)
      '1101210112', // Onboarding Staff
    ]);

    // include_admin=true for Koordinator Lab reveals Admin at the very top
    const withAdminRes = await app.request('/api/assistants?include_admin=true', {
      headers: { Cookie: koorCookie },
    });
    expect(withAdminRes.status).toBe(200);
    const withAdminJson = (await withAdminRes.json()) as {
      assistants: Array<{ nim: string }>;
    };
    expect(withAdminJson.assistants[0]?.nim).toBe('1101210000');
  });

  it('Scenario 2: Hide Admin RBAC (master.asisten_admin) & Admin label count exclusion (exclude_from_count)', async () => {
    const app = createApp({ db, rateLimiter, mcpRateLimiter });
    await seedHierarchyUsers();

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const kadivCookie = await loginCookie(app, '1101210105', 'Password123!');

    // Kepala Divisi has master.asisten_admin = DENIED -> include_admin=true is ignored
    const deniedRes = await app.request('/api/assistants?include_admin=true', {
      headers: { Cookie: kadivCookie },
    });
    expect(deniedRes.status).toBe(200);
    const deniedJson = (await deniedRes.json()) as {
      assistants: Array<{ nim: string }>;
    };
    expect(deniedJson.assistants.some((a) => a.nim === '1101210000')).toBe(false);

    // Grant master.asisten_admin = ALLOWED to Kepala Divisi
    const kadivId = jabatanMap.get('Kepala Divisi')!;
    const grantRes = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        jabatan_id: kadivId,
        rule_key: 'master.asisten_admin',
        access_level: 'ALLOWED',
      }),
    });
    expect(grantRes.status).toBe(200);

    // Now Kepala Divisi can reveal Admin with include_admin=true, while default still hides Admin
    const nowDefault = await app.request('/api/assistants', {
      headers: { Cookie: kadivCookie },
    });
    const nowDefaultJson = (await nowDefault.json()) as {
      assistants: Array<{ nim: string }>;
    };
    expect(nowDefaultJson.assistants.some((a) => a.nim === '1101210000')).toBe(false);

    const nowAllowed = await app.request('/api/assistants?include_admin=true', {
      headers: { Cookie: kadivCookie },
    });
    const nowAllowedJson = (await nowAllowed.json()) as {
      assistants: Array<{ nim: string }>;
    };
    expect(nowAllowedJson.assistants[0]?.nim).toBe('1101210000');

    // Create a custom Admin-labeled jabatan (exclude_from_count: true) and import 1 onboarding account
    const createCustomAdminRes = await app.request('/api/settings/jabatan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'System Operator',
        category: 'INTI',
        exclude_from_count: true,
      }),
    });
    expect(createCustomAdminRes.status).toBe(201);
    const customJabJson = (await createCustomAdminRes.json()) as {
      jabatan: { id: string; exclude_from_count: boolean };
    };
    expect(customJabJson.jabatan.exclude_from_count).toBe(true);

    await app.request('/api/assistants/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        nims: ['1101219999'],
        jabatan_id: customJabJson.jabatan.id,
      }),
    });

    // Dashboard excludes both Admin (1101210000) and System Operator (1101219999)
    // Total seeded+extra non-excluded active = 12 total non-admin: 10 completed + 2 onboarding
    const dashRes = await app.request('/api/dashboard', {
      headers: { Cookie: koorCookie },
    });
    expect(dashRes.status).toBe(200);
    const dashJson = (await dashRes.json()) as {
      kpis: {
        active_assistants_count: number;
        onboarding_assistants_count: number;
      };
    };
    expect(dashJson.kpis.active_assistants_count).toBe(12);
    expect(dashJson.kpis.onboarding_assistants_count).toBe(2);
  });

  it('Scenario 3: Dynamic reorder Jabatan & Divisi via Settings API + RBAC & validation', async () => {
    const app = createApp({ db, rateLimiter, mcpRateLimiter });
    await seedHierarchyUsers();

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    const adminId = jabatanMap.get('Admin')!;
    const koorId = jabatanMap.get('Koordinator Lab')!;
    const wakoorId = jabatanMap.get('Wakil Koordinator')!;
    const sekreId = jabatanMap.get('Sekretaris Lab')!;
    const bendaharaId = jabatanMap.get('Bendahara Lab')!;
    const kadivId = jabatanMap.get('Kepala Divisi')!;
    const staffId = jabatanMap.get('Staff Divisi')!;

    // Unauthorized role -> 403
    const forbiddenReorder = await app.request('/api/settings/jabatan/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({ ordered_ids: [koorId, wakoorId] }),
    });
    expect(forbiddenReorder.status).toBe(403);

    // Duplicate IDs -> 400
    const duplicateReorder = await app.request('/api/settings/jabatan/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ ordered_ids: [koorId, koorId] }),
    });
    expect(duplicateReorder.status).toBe(400);

    // Move Bendahara above Sekretaris, and move Admin to the bottom after Staff Divisi
    const reorderJabatanRes = await app.request('/api/settings/jabatan/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        ordered_ids: [
          koorId,
          wakoorId,
          bendaharaId,
          sekreId,
          kadivId,
          staffId,
          adminId,
        ],
      }),
    });
    expect(reorderJabatanRes.status).toBe(200);

    // Move Praktikum first, then Media & Publikasi, then Riset & Teknologi
    const risetId = divisionMap.get('Riset & Teknologi')!;
    const praktikumId = divisionMap.get('Praktikum')!;
    const mediaId = divisionMap.get('Media & Publikasi')!;
    const reorderDivRes = await app.request('/api/settings/divisions/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        ordered_ids: [praktikumId, mediaId, risetId],
      }),
    });
    expect(reorderDivRes.status).toBe(200);

    const assistantsRes = await app.request(
      '/api/assistants?include_admin=true',
      { headers: { Cookie: koorCookie } }
    );
    expect(assistantsRes.status).toBe(200);
    const assistantsJson = (await assistantsRes.json()) as {
      assistants: Array<{ nim: string }>;
    };
    expect(assistantsJson.assistants.map((a) => a.nim)).toEqual([
      '1101210001', // Koordinator Lab
      '1101210050', // Wakil Koordinator
      '1101210088', // Bendahara Lab (moved above Sekretaris)
      '1101210060', // Sekretaris Lab
      '1101210300', // Kadiv Praktikum (Praktikum moved first)
      '1101210310', // Staff Praktikum
      '1101210400', // Staff Media & Publikasi (Media second)
      '1101210105', // Kadiv Riset & Teknologi (Riset third)
      '1101210210', // Staff Riset & Teknologi
      '1101210220', // Staff Riset & Teknologi
      '1101210000', // Admin (moved to bottom of logged-in block)
      '1101210010', // Onboarding
      '1101210112', // Onboarding
    ]);
  });

  it('Scenario 4: MCP synchronization (22 tools preserved, dashboard counts exclude Admin, list_assistants/jabatan/divisions follow sort_order & RBAC)', async () => {
    const app = createApp({ db, rateLimiter, mcpRateLimiter });
    await seedHierarchyUsers();

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const kadivCookie = await loginCookie(app, '1101210105', 'Password123!');
    const koorToken = await createPersonalMcpToken(app, koorCookie, 'Koor M8');
    const kadivToken = await createPersonalMcpToken(app, kadivCookie, 'Kadiv M8');

    // Exact 22 tools preserved
    const toolsListRes = await mcpRpc(app, koorToken, 'tools/list');
    expect(toolsListRes.status).toBe(200);
    const toolsJson = (await toolsListRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(toolsJson.result.tools).toHaveLength(22);

    // get_dashboard_summary excludes Admin
    const dashTool = await callMcpTool<{
      kpis: {
        active_assistants_count: number;
        onboarding_assistants_count: number;
      };
    }>(app, koorToken, 'get_dashboard_summary');
    expect(dashTool.isError).toBe(false);
    expect(dashTool.data.kpis.active_assistants_count).toBe(12);
    expect(dashTool.data.kpis.onboarding_assistants_count).toBe(2);

    // list_assistants hides Admin by default and enforces master.asisten_admin for Kadiv
    const kadivList = await callMcpTool<{
      assistants: Array<{ nim: string }>;
    }>(app, kadivToken, 'list_assistants', { include_admin: true });
    expect(kadivList.data.assistants.some((a) => a.nim === '1101210000')).toBe(
      false
    );

    const koorDefaultList = await callMcpTool<{
      assistants: Array<{ nim: string }>;
    }>(app, koorToken, 'list_assistants');
    expect(
      koorDefaultList.data.assistants.some((a) => a.nim === '1101210000')
    ).toBe(false);

    // Reorder divisions (Media first) & verify list_lab_divisions, list_jabatan, and list_assistants
    const risetId = divisionMap.get('Riset & Teknologi')!;
    const praktikumId = divisionMap.get('Praktikum')!;
    const mediaId = divisionMap.get('Media & Publikasi')!;
    await app.request('/api/settings/divisions/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ ordered_ids: [mediaId, praktikumId, risetId] }),
    });

    const divsTool = await callMcpTool<{
      divisions: Array<{ id: string; name: string; sort_order: number }>;
    }>(app, koorToken, 'list_lab_divisions');
    expect(divsTool.data.divisions.map((d) => d.name)).toEqual([
      'Media & Publikasi',
      'Praktikum',
      'Riset & Teknologi',
    ]);

    const jabatansTool = await callMcpTool<{
      jabatans: Array<{ name: string; sort_order: number }>;
    }>(app, koorToken, 'list_jabatan');
    expect(jabatansTool.data.jabatans.map((j) => j.name)).toEqual([
      'Admin',
      'Koordinator Lab',
      'Wakil Koordinator',
      'Sekretaris Lab',
      'Bendahara Lab',
      'Kepala Divisi',
      'Staff Divisi',
    ]);

    const koorWithAdmin = await callMcpTool<{
      assistants: Array<{ nim: string }>;
    }>(app, koorToken, 'list_assistants', { include_admin: true });
    expect(koorWithAdmin.data.assistants.map((a) => a.nim)).toEqual([
      '1101210000',
      '1101210001',
      '1101210050',
      '1101210060',
      '1101210088',
      '1101210400', // Media first
      '1101210300', // Praktikum second
      '1101210310',
      '1101210105', // Riset third
      '1101210210',
      '1101210220',
      '1101210010', // Onboarding
      '1101210112', // Onboarding
    ]);
  });
});
