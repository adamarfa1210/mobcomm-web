import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  applySchemaMigrations,
  createDatabaseClient,
  seedDefaultRbacAndUsers,
  type AppDatabase,
} from '../../apps/api/src/db/index.js';
import {
  agentTokens,
  assistants,
  auditLogs,
  jabatanPositions,
  labDivisions,
  prokerDivisions,
  prokerMembers,
  prokers,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import {
  RealtimeEventBus,
  type RealtimeEventPayload,
} from '../../apps/api/src/services/realtime.service.js';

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
): Promise<{ id: string; rawToken: string }> {
  const res = await app.request('/api/profile/mcp-tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name }),
  });
  if (res.status !== 201) {
    throw new Error(`Failed to create MCP token: ${res.status}`);
  }
  const json = (await res.json()) as {
    token: { id: string };
    raw_token: string;
  };
  return { id: json.token.id, rawToken: json.raw_token };
}

async function mcpRpc(
  app: ReturnType<typeof createApp>,
  bearerToken: string | null,
  method: string,
  params?: Record<string, unknown>,
  id = 1
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  return app.request('/mcp', {
    method: 'POST',
    headers,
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
  const text = payload.result.content[0]?.text ?? '{}';
  return {
    isError: Boolean(payload.result.isError),
    data: JSON.parse(text) as T,
  };
}

describe('M7 — Atomic MCP Tools (Import NIM, Divisi & Panitia Proker) & Transport Stability E2E', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        oauth_authorization_codes,
        oauth_clients,
        agent_tokens,
        task_status_requests,
        proker_tasks,
        proker_members,
        proker_divisions,
        prokers,
        finance_transactions,
        news_articles,
        calendar_events,
        password_reset_requests,
        sessions,
        assistants,
        jabatan_permissions,
        proker_role_permissions,
        jabatan_positions,
        lab_divisions,
        system_settings,
        audit_logs
      RESTART IDENTITY CASCADE;
    `);
    await seedDefaultRbacAndUsers(db);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  async function seedStaffAssistant(nim = '1101250092', fullName = 'Raka Pratama') {
    const [staffJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Staff Divisi'));
    const [praktikumDiv] = await db
      .select()
      .from(labDivisions)
      .where(eq(labDivisions.name, 'Praktikum'));

    const passwordHash = await bcrypt.hash('Password123!', 10);
    const [created] = await db
      .insert(assistants)
      .values({
        nim,
        password_hash: passwordHash,
        full_name: fullName,
        nickname: fullName.split(' ')[0],
        jabatan_id: staffJabatan!.id,
        division_id: praktikumDiv!.id,
        status: 'Aktif',
        profile_completed: true,
      })
      .returning();
    return created!;
  }

  it('M7a: Transport hardening — GET/HEAD /mcp kembalikan 405 Allow: POST tanpa membakar last_used_at, unauth tetap 401 WWW-Authenticate, POST tetap 200', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const unauthGet = await app.request('/mcp', { method: 'GET' });
    expect(unauthGet.status).toBe(401);
    expect(unauthGet.headers.get('www-authenticate')).toContain(
      'resource_metadata='
    );

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const koorToken = await createPersonalMcpToken(app, koorCookie, 'm7a-test');

    const authGet = await app.request('/mcp', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${koorToken.rawToken}`,
        Accept: 'text/event-stream',
      },
    });
    expect(authGet.status).toBe(405);
    expect(authGet.headers.get('allow')).toBe('POST');

    const authHead = await app.request('/mcp', {
      method: 'HEAD',
      headers: {
        Authorization: `Bearer ${koorToken.rawToken}`,
      },
    });
    expect(authHead.status).toBe(405);
    expect(authHead.headers.get('allow')).toBe('POST');

    const [tokenAfterProbes] = await db
      .select()
      .from(agentTokens)
      .where(eq(agentTokens.id, koorToken.id));
    expect(tokenAfterProbes?.last_used_at).toBeNull();

    const postRes = await mcpRpc(app, koorToken.rawToken, 'tools/list');
    expect(postRes.status).toBe(200);
    const [tokenAfterPost] = await db
      .select()
      .from(agentTokens)
      .where(eq(agentTokens.id, koorToken.id));
    expect(tokenAfterPost?.last_used_at).not.toBeNull();
  });

  it('M7b: Atomic Read Tools (list_jabatan, list_proker_candidates, list_proker_divisions, list_proker_members) & RBAC', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const staff = await seedStaffAssistant();
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const koorToken = await createPersonalMcpToken(app, koorCookie, 'koor-read');
    const staffCookie = await loginCookie(app, staff.nim, 'Password123!');
    const staffToken = await createPersonalMcpToken(app, staffCookie, 'staff-read');

    const [koorRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));
    const [dimasRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));

    const [proker] = await db
      .insert(prokers)
      .values({
        name: 'Open Recruitment 2026',
        status: 'BERJALAN',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();

    const [acaraDiv] = await db
      .insert(prokerDivisions)
      .values({
        proker_id: proker!.id,
        name: 'Acara',
        color: '#2563EB',
      })
      .returning();

    await db.insert(prokerMembers).values([
      {
        proker_id: proker!.id,
        assistant_id: koorRow!.id,
        proker_role: 'Penanggung Jawab',
        proker_division_id: null,
      },
      {
        proker_id: proker!.id,
        assistant_id: dimasRow!.id,
        proker_role: 'Kepala Divisi',
        proker_division_id: acaraDiv!.id,
      },
      {
        proker_id: proker!.id,
        assistant_id: staff.id,
        proker_role: null,
        proker_division_id: null,
      },
    ]);

    // 1. list_jabatan with category filter
    const jabRes = await callMcpTool<{
      jabatans: Array<{ id: string; name: string; category: string }>;
    }>(app, staffToken.rawToken, 'list_jabatan', { category: 'STAFF_DIVISI' });
    expect(jabRes.isError).toBe(false);
    expect(jabRes.data.jabatans.some((j) => j.name === 'Staff Divisi')).toBe(true);
    expect(jabRes.data.jabatans.every((j) => j.category === 'STAFF_DIVISI')).toBe(
      true
    );

    // 2. list_proker_candidates -> Staff Divisi without proker.manager/master.asisten/PJ/Inti is 403
    const candDenied = await callMcpTool<{ error: string; status: number }>(
      app,
      staffToken.rawToken,
      'list_proker_candidates'
    );
    expect(candDenied.isError).toBe(true);
    expect(candDenied.data.status).toBe(403);

    // Koor can search candidates
    const candAllowed = await callMcpTool<{
      candidates: Array<{ nim: string; full_name: string | null }>;
    }>(app, koorToken.rawToken, 'list_proker_candidates', { search: 'Dimas' });
    expect(candAllowed.isError).toBe(false);
    expect(candAllowed.data.candidates.map((c) => c.nim)).toEqual(['1101210105']);

    // 3. list_proker_divisions -> returns divisions + 404 for missing proker
    const divRes = await callMcpTool<{
      divisions: Array<{ id: string; name: string }>;
    }>(app, staffToken.rawToken, 'list_proker_divisions', {
      proker_id: proker!.id,
    });
    expect(divRes.isError).toBe(false);
    expect(divRes.data.divisions).toHaveLength(1);
    expect(divRes.data.divisions[0]?.name).toBe('Acara');

    const missingDivRes = await callMcpTool<{ status: number }>(
      app,
      koorToken.rawToken,
      'list_proker_divisions',
      { proker_id: '00000000-0000-0000-0000-000000000000' }
    );
    expect(missingDivRes.isError).toBe(true);
    expect(missingDivRes.data.status).toBe(404);

    // 4. list_proker_members -> filter by BELUM_DIATUR & inspect current_member_access
    const membersBelum = await callMcpTool<{
      current_member_access: {
        proker_role: string | null;
        can_manage_panitia: boolean;
      };
      members: Array<{ nim: string; display_role: string }>;
    }>(app, staffToken.rawToken, 'list_proker_members', {
      proker_id: proker!.id,
      role: 'BELUM_DIATUR',
    });
    expect(membersBelum.isError).toBe(false);
    expect(membersBelum.data.current_member_access.can_manage_panitia).toBe(false);
    expect(membersBelum.data.members.map((m) => m.nim)).toEqual([staff.nim]);
    expect(membersBelum.data.members[0]?.display_role).toBe('Belum Diatur');

    const membersKoor = await callMcpTool<{
      current_member_access: {
        proker_role: string | null;
        can_manage_panitia: boolean;
      };
      members: Array<{ nim: string }>;
    }>(app, koorToken.rawToken, 'list_proker_members', {
      proker_id: proker!.id,
    });
    expect(membersKoor.isError).toBe(false);
    expect(membersKoor.data.current_member_access.proker_role).toBe(
      'Penanggung Jawab'
    );
    expect(membersKoor.data.current_member_access.can_manage_panitia).toBe(true);
    expect(membersKoor.data.members).toHaveLength(3);
  });

  it('M7c: Atomic Write Tool import_assistant_nims (CRUD allowed, idempoten, INTI division_id=null, 403 VIEW_ONLY/HIDDEN, 400 validation, audit + SSE)', async () => {
    const publishedEvents: RealtimeEventPayload[] = [];
    const realtimeBus = new RealtimeEventBus();
    const unsubscribe = realtimeBus.subscribe((ev) => publishedEvents.push(ev));

    const app = createApp({
      db,
      realtimeBus,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const staff = await seedStaffAssistant();
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const koorToken = await createPersonalMcpToken(app, koorCookie, 'koor-import');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');
    const bendaharaToken = await createPersonalMcpToken(
      app,
      bendaharaCookie,
      'bendahara-viewonly'
    );
    const staffCookie = await loginCookie(app, staff.nim, 'Password123!');
    const staffToken = await createPersonalMcpToken(app, staffCookie, 'staff-denied');

    const [staffJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Staff Divisi'));
    const [sekretarisJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Sekretaris Lab'));
    const [risetDiv] = await db
      .select()
      .from(labDivisions)
      .where(eq(labDivisions.name, 'Riset & Teknologi'));

    // 1. Bendahara (VIEW_ONLY) & Staff (HIDDEN) -> 403
    const bendaharaDenied = await callMcpTool<{ status: number }>(
      app,
      bendaharaToken.rawToken,
      'import_assistant_nims',
      { nims: ['1101260001'], jabatan_id: staffJabatan!.id }
    );
    expect(bendaharaDenied.isError).toBe(true);
    expect(bendaharaDenied.data.status).toBe(403);

    const staffDenied = await callMcpTool<{ status: number }>(
      app,
      staffToken.rawToken,
      'import_assistant_nims',
      { nims: ['1101260001'], jabatan_id: staffJabatan!.id }
    );
    expect(staffDenied.isError).toBe(true);
    expect(staffDenied.data.status).toBe(403);

    // 2. Validation errors (invalid jabatan_id, invalid division_id, non-numeric NIM)
    const badJabatan = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'import_assistant_nims',
      {
        nims: ['1101260001'],
        jabatan_id: '00000000-0000-0000-0000-000000000000',
      }
    );
    expect(badJabatan.isError).toBe(true);
    expect(badJabatan.data.error).toBe('INVALID_JABATAN');

    const badDiv = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'import_assistant_nims',
      {
        nims: ['1101260001'],
        jabatan_id: staffJabatan!.id,
        division_id: '00000000-0000-0000-0000-000000000000',
      }
    );
    expect(badDiv.isError).toBe(true);
    expect(badDiv.data.error).toBe('INVALID_DIVISION');

    const badNim = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'import_assistant_nims',
      {
        nims: ['ABCD1234'],
        jabatan_id: staffJabatan!.id,
      }
    );
    expect(badNim.isError).toBe(true);
    expect(badNim.data.status).toBe(400);

    // 3. Happy path: non-INTI import + duplicate skip
    const importRes = await callMcpTool<{
      imported_count: number;
      skipped_nims: string[];
      imported: Array<{
        id: string;
        nim: string;
        jabatan_id: string;
        division_id: string | null;
      }>;
    }>(app, koorToken.rawToken, 'import_assistant_nims', {
      nims: ['1101260001', '1101260002', '1101210001', '1101260001'],
      jabatan_id: staffJabatan!.id,
      division_id: risetDiv!.id,
    });
    expect(importRes.isError).toBe(false);
    expect(importRes.data.imported_count).toBe(2);
    expect(importRes.data.skipped_nims).toEqual(['1101210001']);
    expect(importRes.data.imported.map((i) => i.nim)).toEqual([
      '1101260001',
      '1101260002',
    ]);
    expect(importRes.data.imported[0]?.division_id).toBe(risetDiv!.id);

    // 4. INTI jabatan ignores division_id -> null
    const intiImportRes = await callMcpTool<{
      imported_count: number;
      imported: Array<{ division_id: string | null }>;
    }>(app, koorToken.rawToken, 'import_assistant_nims', {
      nims: ['1101260003'],
      jabatan_id: sekretarisJabatan!.id,
      division_id: risetDiv!.id,
    });
    expect(intiImportRes.isError).toBe(false);
    expect(intiImportRes.data.imported_count).toBe(1);
    expect(intiImportRes.data.imported[0]?.division_id).toBeNull();

    // 5. Verify DB state (password=NIM, profile_completed=false), audit_logs & RealtimeEventBus
    const [newUser] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101260001'));
    expect(newUser?.profile_completed).toBe(false);
    expect(newUser?.status).toBe('Aktif');
    expect(await bcrypt.compare('1101260001', newUser!.password_hash)).toBe(true);

    const audits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.performed_by, 'mcp:1101210001:koor-import'));
    expect(audits.some((a) => a.action === 'IMPORT_NIM_BULK')).toBe(true);

    expect(
      publishedEvents.some(
        (e) => e.path === '/mcp' && e.topics.includes('assistants')
      )
    ).toBe(true);

    unsubscribe();
  });

  it('M7d: Atomic Write Tools create_proker_division & upsert_proker_member + komposisi multi-tool & zero Delete/ACC', async () => {
    const publishedEvents: RealtimeEventPayload[] = [];
    const realtimeBus = new RealtimeEventBus();
    const unsubscribe = realtimeBus.subscribe((ev) => publishedEvents.push(ev));

    const app = createApp({
      db,
      realtimeBus,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const staff = await seedStaffAssistant();
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const koorToken = await createPersonalMcpToken(app, koorCookie, 'koor-panitia');
    const staffCookie = await loginCookie(app, staff.nim, 'Password123!');
    const staffToken = await createPersonalMcpToken(app, staffCookie, 'staff-panitia');

    const [koorRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));

    const [activeProker] = await db
      .insert(prokers)
      .values({
        name: 'Open Recruitment 2026',
        status: 'BERJALAN',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();

    const [pausedProker] = await db
      .insert(prokers)
      .values({
        name: 'Proker Paused',
        status: 'PAUSED',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();

    await db.insert(prokerMembers).values([
      {
        proker_id: activeProker!.id,
        assistant_id: koorRow!.id,
        proker_role: 'Penanggung Jawab',
        proker_division_id: null,
      },
      {
        proker_id: activeProker!.id,
        assistant_id: staff.id,
        proker_role: 'Staff Divisi',
        proker_division_id: null,
      },
    ]);

    // 1. Verify tools/list returns 22 tools and zero Delete/ACC
    const listRes = await mcpRpc(app, koorToken.rawToken, 'tools/list');
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    const toolNames = listJson.result.tools.map((t) => t.name);
    expect(toolNames).toHaveLength(22);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        'list_jabatan',
        'list_proker_candidates',
        'list_proker_divisions',
        'list_proker_members',
        'import_assistant_nims',
        'create_proker_division',
        'upsert_proker_member',
      ])
    );
    expect(
      toolNames.some(
        (n) =>
          n.includes('delete') ||
          n.includes('remove') ||
          n.includes('approve') ||
          n.includes('reject')
      )
    ).toBe(false);

    // 2. Staff Divisi (proker.panitia = VIEW_ONLY) cannot create division or upsert member (403)
    const staffDivErr = await callMcpTool<{ status: number }>(
      app,
      staffToken.rawToken,
      'create_proker_division',
      { proker_id: activeProker!.id, name: 'Humas' }
    );
    expect(staffDivErr.isError).toBe(true);
    expect(staffDivErr.data.status).toBe(403);

    const staffMemErr = await callMcpTool<{ status: number }>(
      app,
      staffToken.rawToken,
      'upsert_proker_member',
      {
        proker_id: activeProker!.id,
        assistant_id: staff.id,
        proker_role: 'Inti',
      }
    );
    expect(staffMemErr.isError).toBe(true);
    expect(staffMemErr.data.status).toBe(403);

    // 3. PAUSED proker locked -> 409 PROKER_LOCKED
    const pausedErr = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'create_proker_division',
      { proker_id: pausedProker!.id, name: 'Acara' }
    );
    expect(pausedErr.isError).toBe(true);
    expect(pausedErr.data.error).toBe('PROKER_LOCKED');
    expect(pausedErr.data.status).toBe(409);

    // 4. End-to-end composition flow: list_prokers -> create_proker_division -> list_jabatan -> import_assistant_nims -> upsert_proker_member
    const prokersRes = await callMcpTool<{
      prokers: Array<{ id: string; name: string }>;
    }>(app, koorToken.rawToken, 'list_prokers', { status: 'BERJALAN' });
    const targetProker = prokersRes.data.prokers.find(
      (p) => p.name === 'Open Recruitment 2026'
    );
    expect(targetProker).toBeDefined();

    const createdDivRes = await callMcpTool<{
      division: { id: string; name: string; color: string };
    }>(app, koorToken.rawToken, 'create_proker_division', {
      proker_id: targetProker!.id,
      name: 'Pubdok',
    });
    expect(createdDivRes.isError).toBe(false);
    expect(createdDivRes.data.division.name).toBe('Pubdok');
    expect(createdDivRes.data.division.color).toBe('#2563EB');

    // Duplicate division (case-insensitive) -> 409 DUPLICATE_DIVISION
    const dupDivRes = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'create_proker_division',
      { proker_id: targetProker!.id, name: '  pubdok ' }
    );
    expect(dupDivRes.isError).toBe(true);
    expect(dupDivRes.data.error).toBe('DUPLICATE_DIVISION');
    expect(dupDivRes.data.status).toBe(409);

    // Lookup jabatan & import 1 new NIM
    const jabList = await callMcpTool<{
      jabatans: Array<{ id: string; name: string }>;
    }>(app, koorToken.rawToken, 'list_jabatan', { category: 'STAFF_DIVISI' });
    const staffJabId = jabList.data.jabatans[0]!.id;

    const importedRes = await callMcpTool<{
      imported: Array<{ id: string; nim: string }>;
    }>(app, koorToken.rawToken, 'import_assistant_nims', {
      nims: ['1101260099'],
      jabatan_id: staffJabId,
    });
    const newAssistantId = importedRes.data.imported[0]!.id;

    // Missing proker_division_id for Kepala Divisi / Staff Divisi -> 400
    const missingDivMem = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'upsert_proker_member',
      {
        proker_id: targetProker!.id,
        assistant_id: newAssistantId,
        proker_role: 'Kepala Divisi',
      }
    );
    expect(missingDivMem.isError).toBe(true);
    expect(missingDivMem.data.status).toBe(400);

    // Cannot downgrade lead_assistant_id -> 409 CANNOT_MODIFY_LEAD
    const leadGuardErr = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'upsert_proker_member',
      {
        proker_id: targetProker!.id,
        assistant_id: koorRow!.id,
        proker_role: 'Inti',
      }
    );
    expect(leadGuardErr.isError).toBe(true);
    expect(leadGuardErr.data.error).toBe('CANNOT_MODIFY_LEAD');
    expect(leadGuardErr.data.status).toBe(409);

    // Assign new assistant as Kepala Divisi Pubdok
    const assignKadiv = await callMcpTool<{
      member: { proker_role: string; proker_division_id: string | null };
    }>(app, koorToken.rawToken, 'upsert_proker_member', {
      proker_id: targetProker!.id,
      assistant_id: newAssistantId,
      proker_role: 'Kepala Divisi',
      proker_division_id: createdDivRes.data.division.id,
    });
    expect(assignKadiv.isError).toBe(false);
    expect(assignKadiv.data.member.proker_role).toBe('Kepala Divisi');
    expect(assignKadiv.data.member.proker_division_id).toBe(
      createdDivRes.data.division.id
    );

    // Update same member to Inti -> division normalized to null (idempotent upsert)
    const promoteInti = await callMcpTool<{
      member: { proker_role: string; proker_division_id: string | null };
    }>(app, koorToken.rawToken, 'upsert_proker_member', {
      proker_id: targetProker!.id,
      assistant_id: newAssistantId,
      proker_role: 'Inti',
      proker_division_id: createdDivRes.data.division.id,
    });
    expect(promoteInti.isError).toBe(false);
    expect(promoteInti.data.member.proker_role).toBe('Inti');
    expect(promoteInti.data.member.proker_division_id).toBeNull();

    // Verify list_proker_members reflects final state
    const finalMembers = await callMcpTool<{
      members: Array<{
        nim: string;
        proker_role: string | null;
        proker_division_id: string | null;
      }>;
    }>(app, koorToken.rawToken, 'list_proker_members', {
      proker_id: targetProker!.id,
    });
    const newMemberEntry = finalMembers.data.members.find(
      (m) => m.nim === '1101260099'
    );
    expect(newMemberEntry?.proker_role).toBe('Inti');
    expect(newMemberEntry?.proker_division_id).toBeNull();

    // Verify audit_logs & RealtimeEventBus
    const audits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.performed_by, 'mcp:1101210001:koor-panitia'));
    expect(audits.some((a) => a.action === 'CREATE_PROKER_DIVISION')).toBe(true);
    expect(audits.some((a) => a.action === 'UPSERT_PROKER_MEMBER')).toBe(true);

    expect(
      publishedEvents.some(
        (e) => e.path === '/mcp' && e.topics.includes('prokers')
      )
    ).toBe(true);

    unsubscribe();
  });

  it('M7f: Optimasi batch untuk Gemini Chat — list_proker_candidates(nims[]), create_proker_division(divisions[]), & upsert_proker_member(members[] + nim)', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const staff = await seedStaffAssistant('1101250092', 'Raka Pratama');
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const koorToken = await createPersonalMcpToken(app, koorCookie, 'koor-batch');

    const [koorRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));

    const [proker] = await db
      .insert(prokers)
      .values({
        name: 'Proker Batch QA',
        status: 'BERJALAN',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();

    await db.insert(prokerMembers).values({
      proker_id: proker!.id,
      assistant_id: koorRow!.id,
      proker_role: 'Penanggung Jawab',
      proker_division_id: null,
    });

    // 1. list_proker_candidates with nims[] detects existing & missing NIMs in 1 call
    const candBatch = await callMcpTool<{
      candidates: Array<{ nim: string }>;
      missing_nims: string[];
    }>(app, koorToken.rawToken, 'list_proker_candidates', {
      nims: ['1101210105', staff.nim, '1101269991', '1101269992'],
    });
    expect(candBatch.isError).toBe(false);
    expect(candBatch.data.candidates.map((c) => c.nim)).toEqual([
      '1101210105',
      staff.nim,
    ]);
    expect(candBatch.data.missing_nims).toEqual(['1101269991', '1101269992']);

    // 2. Import missing NIMs
    const jabList = await callMcpTool<{
      jabatans: Array<{ id: string }>;
    }>(app, koorToken.rawToken, 'list_jabatan', { category: 'STAFF_DIVISI' });
    const imp = await callMcpTool<{
      imported: Array<{ id: string; nim: string }>;
    }>(app, koorToken.rawToken, 'import_assistant_nims', {
      nims: candBatch.data.missing_nims,
      jabatan_id: jabList.data.jabatans[0]!.id,
    });
    expect(imp.data.imported).toHaveLength(2);

    // 3. Batch create_proker_division (divisions[])
    const divBatch = await callMcpTool<{
      created_count: number;
      skipped_divisions: string[];
      created: Array<{ id: string; name: string }>;
    }>(app, koorToken.rawToken, 'create_proker_division', {
      proker_id: proker!.id,
      divisions: [
        { name: 'Acara', color: '#2563EB' },
        { name: 'Logistik', color: '#B45309' },
        { name: 'acara', color: '#000000' },
      ],
    });
    expect(divBatch.isError).toBe(false);
    expect(divBatch.data.created_count).toBe(2);
    expect(divBatch.data.skipped_divisions).toEqual(['acara']);
    const acaraId = divBatch.data.created.find((d) => d.name === 'Acara')!.id;
    const logistikId = divBatch.data.created.find((d) => d.name === 'Logistik')!.id;

    // 4. Transactional atomicity: 1 invalid member rejects entire batch cleanly
    const badBatch = await callMcpTool<{ error: string; status: number }>(
      app,
      koorToken.rawToken,
      'upsert_proker_member',
      {
        proker_id: proker!.id,
        members: [
          { nim: '1101210105', proker_role: 'Inti' },
          {
            nim: staff.nim,
            proker_role: 'Staff Divisi',
            proker_division_id: '00000000-0000-0000-0000-000000000000',
          },
        ],
      }
    );
    expect(badBatch.isError).toBe(true);
    expect(badBatch.data.error).toBe('INVALID_DIVISION');

    const membersAfterFail = await db
      .select()
      .from(prokerMembers)
      .where(eq(prokerMembers.proker_id, proker!.id));
    expect(membersAfterFail).toHaveLength(1);

    // 5. Valid batch upsert_proker_member mixing nim and assistant_id in 1 call
    const memBatch = await callMcpTool<{
      upserted_count: number;
      members: Array<{ assistant_id: string; proker_role: string | null }>;
    }>(app, koorToken.rawToken, 'upsert_proker_member', {
      proker_id: proker!.id,
      members: [
        { nim: '1101210105', proker_role: 'Inti' },
        {
          assistant_id: staff.id,
          proker_role: 'Kepala Divisi',
          proker_division_id: acaraId,
        },
        {
          nim: '1101269991',
          proker_role: 'Staff Divisi',
          proker_division_id: acaraId,
        },
        {
          nim: '1101269992',
          proker_role: 'Staff Divisi',
          proker_division_id: logistikId,
        },
      ],
    });
    expect(memBatch.isError).toBe(false);
    expect(memBatch.data.upserted_count).toBe(4);

    const finalRows = await db
      .select()
      .from(prokerMembers)
      .where(eq(prokerMembers.proker_id, proker!.id));
    expect(finalRows).toHaveLength(5);
  });
});
