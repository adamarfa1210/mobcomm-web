import { serve } from '@hono/node-server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { and, eq, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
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
  calendarEvents,
  financeTransactions,
  jabatanPermissions,
  jabatanPositions,
  newsArticles,
  oauthAuthorizationCodes,
  oauthClients,
  prokerDivisions,
  prokerMembers,
  prokers,
  prokerTasks,
  taskStatusRequests,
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

describe('M6 — Official MCP Server & Per-Account Bearer Token E2E (Real PostgreSQL)', () => {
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

  it('M6a: Schema agent_tokens, default mcp.access = ALLOWED untuk semua jabatan, dan backfill migrasi', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    // 1. Verifikasi seluruh jabatan bawaan memiliki mcp.access = ALLOWED
    const positions = await db.select().from(jabatanPositions);
    expect(positions.length).toBeGreaterThanOrEqual(7);

    const mcpPerms = await db
      .select()
      .from(jabatanPermissions)
      .where(eq(jabatanPermissions.rule_key, 'mcp.access'));

    expect(mcpPerms).toHaveLength(positions.length);
    for (const perm of mcpPerms) {
      expect(perm.access_level).toBe('ALLOWED');
    }

    // 2. Buat jabatan baru via API -> otomatis mendapat mcp.access = ALLOWED
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const createJabRes = await app.request('/api/settings/jabatan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        name: 'Asisten Riset Khusus',
        category: 'STAFF_DIVISI',
      }),
    });
    expect(createJabRes.status).toBe(201);
    const createdJabJson = (await createJabRes.json()) as {
      jabatan: { id: string };
    };

    const newJabMcpPerm = await db
      .select()
      .from(jabatanPermissions)
      .where(
        and(
          eq(jabatanPermissions.jabatan_id, createdJabJson.jabatan.id),
          eq(jabatanPermissions.rule_key, 'mcp.access')
        )
      );
    expect(newJabMcpPerm[0]?.access_level).toBe('ALLOWED');

    // 3. Simulasi jabatan lama yang belum punya baris mcp.access -> applySchemaMigrations mem-backfill ALLOWED
    await db
      .delete(jabatanPermissions)
      .where(
        and(
          eq(jabatanPermissions.jabatan_id, createdJabJson.jabatan.id),
          eq(jabatanPermissions.rule_key, 'mcp.access')
        )
      );
    await applySchemaMigrations(db);

    const backfilled = await db
      .select()
      .from(jabatanPermissions)
      .where(
        and(
          eq(jabatanPermissions.jabatan_id, createdJabJson.jabatan.id),
          eq(jabatanPermissions.rule_key, 'mcp.access')
        )
      );
    expect(backfilled[0]?.access_level).toBe('ALLOWED');

    // 4. Verifikasi tabel agent_tokens terikat ke assistants.id (FK cascade)
    const [koor] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));
    expect(koor).toBeDefined();

    const [insertedToken] = await db
      .insert(agentTokens)
      .values({
        assistant_id: koor!.id,
        name: 'gemini-personal',
        token_hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        token_prefix: 'mcp_test',
      })
      .returning();
    expect(insertedToken?.assistant_id).toBe(koor!.id);
    expect(insertedToken?.is_active).toBe(true);
  });

  it('M6b: API manajemen token pribadi (/api/profile/mcp-tokens) & monitoring admin (/api/settings/mcp-tokens), RBAC, dan isolasi lintas akun', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const onbCookie = await loginCookie(app, '1101210112', '1101210112');

    // 1. User onboarding (profile_completed = false) tidak bisa membuat token -> 403 ONBOARDING_REQUIRED
    const onbRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: onbCookie },
      body: JSON.stringify({ name: 'onboarding-client' }),
    });
    expect(onbRes.status).toBe(403);

    // 2. Validasi payload label token < 2 karakter -> 400
    const badRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({ name: 'a' }),
    });
    expect(badRes.status).toBe(400);

    // 3. Dimas (Kepala Divisi, mcp.access = ALLOWED) membuat token pribadi -> 201 + raw_token sekali tampil
    const createDimasRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({ name: 'gemini-dimas' }),
    });
    expect(createDimasRes.status).toBe(201);
    const createdDimas = (await createDimasRes.json()) as {
      token: {
        id: string;
        assistant_id: string;
        name: string;
        token_prefix: string;
        is_active: boolean;
        token_hash?: string;
      };
      raw_token: string;
    };
    expect(createdDimas.raw_token.startsWith('mobcomm_mcp_')).toBe(true);
    expect(createdDimas.token.token_hash).toBeUndefined();
    expect(createdDimas.token.is_active).toBe(true);

    // 4. Koordinator membuat token miliknya sendiri
    const createKoorRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ name: 'claude-koor' }),
    });
    expect(createKoorRes.status).toBe(201);
    const createdKoor = (await createKoorRes.json()) as {
      token: { id: string };
    };

    // 5. GET /api/profile/mcp-tokens hanya mengembalikan token milik akun login masing-masing
    const listDimasRes = await app.request('/api/profile/mcp-tokens', {
      headers: { Cookie: dimasCookie },
    });
    expect(listDimasRes.status).toBe(200);
    const listDimasJson = (await listDimasRes.json()) as {
      tokens: Array<{ id: string }>;
    };
    expect(listDimasJson.tokens).toHaveLength(1);
    expect(listDimasJson.tokens[0]?.id).toBe(createdDimas.token.id);

    // 6. Isolasi lintas akun: Koordinator tidak boleh revoke lewat /api/profile/mcp-tokens/:dimasTokenId -> 403
    const crossRevokeRes = await app.request(
      `/api/profile/mcp-tokens/${createdDimas.token.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(crossRevokeRes.status).toBe(403);

    // 7. Non-admin (Dimas, settings.integrasi = DENIED) dilarang mengakses monitoring /api/settings/mcp-tokens -> 403
    const dimasAdminListRes = await app.request('/api/settings/mcp-tokens', {
      headers: { Cookie: dimasCookie },
    });
    expect(dimasAdminListRes.status).toBe(403);

    // 8. Admin (Koordinator, settings.integrasi = ALLOWED) melihat semua token & paksa revoke token Dimas
    const koorAdminListRes = await app.request('/api/settings/mcp-tokens', {
      headers: { Cookie: koorCookie },
    });
    expect(koorAdminListRes.status).toBe(200);
    const koorAdminListJson = (await koorAdminListRes.json()) as {
      tokens: Array<{ id: string; assistant: { nim: string } }>;
    };
    expect(koorAdminListJson.tokens).toHaveLength(2);
    expect(
      koorAdminListJson.tokens.some(
        (t) => t.id === createdDimas.token.id && t.assistant.nim === '1101210105'
      )
    ).toBe(true);

    const adminRevokeRes = await app.request(
      `/api/settings/mcp-tokens/${createdDimas.token.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(adminRevokeRes.status).toBe(200);

    // Revoke ulang -> 409 ALREADY_REVOKED
    const doubleRevokeRes = await app.request(
      `/api/settings/mcp-tokens/${createdDimas.token.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(doubleRevokeRes.status).toBe(409);

    // Koordinator mencabut token miliknya sendiri lewat /api/profile/mcp-tokens/:id
    const selfRevokeRes = await app.request(
      `/api/profile/mcp-tokens/${createdKoor.token.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(selfRevokeRes.status).toBe(200);

    // 9. Admin membatasi mcp.access Kepala Divisi menjadi DENIED -> Dimas ditolak 403 di /api/profile/mcp-tokens
    const [kadivJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Kepala Divisi'));
    expect(kadivJabatan).toBeDefined();

    const denyRes = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        jabatan_id: kadivJabatan!.id,
        rule_key: 'mcp.access',
        access_level: 'DENIED',
      }),
    });
    expect(denyRes.status).toBe(200);

    const blockedDimasRes = await app.request('/api/profile/mcp-tokens', {
      headers: { Cookie: dimasCookie },
    });
    expect(blockedDimasRes.status).toBe(403);

    // 10. Verifikasi audit_logs mencatat pembuatan & pencabutan token
    const tokenAudits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entity_type, 'agent_token'));
    expect(tokenAudits.some((a) => a.action === 'CREATE_MCP_TOKEN')).toBe(true);
    expect(tokenAudits.some((a) => a.action === 'ADMIN_REVOKE_MCP_TOKEN')).toBe(true);
    expect(tokenAudits.some((a) => a.action === 'REVOKE_MY_MCP_TOKEN')).toBe(true);
  });

  it('M6d: Fondasi /mcp Streamable HTTP, auth Bearer real-time (401/403/revoked/non-aktif) & rate limiting', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(10, 60_000),
    });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const dimasToken = await createPersonalMcpToken(
      app,
      dimasCookie,
      'gemini-dimas'
    );

    // 1. Tanpa token atau token palsu -> 401
    const noAuthRes = await mcpRpc(app, null, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    expect(noAuthRes.status).toBe(401);

    const badAuthRes = await mcpRpc(app, 'mobcomm_mcp_invalid', 'tools/list');
    expect(badAuthRes.status).toBe(401);

    // 2. Token valid -> initialize, tools/list, tools/call get_my_mcp_context sukses
    const initRes = await mcpRpc(app, dimasToken.rawToken, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      result?: { serverInfo?: { name: string } };
    };
    expect(initJson.result?.serverInfo?.name).toBe('erp-mobcomm-mcp');

    const callRes = await mcpRpc(app, dimasToken.rawToken, 'tools/call', {
      name: 'get_my_mcp_context',
      arguments: {},
    });
    expect(callRes.status).toBe(200);
    const callJson = (await callRes.json()) as {
      result?: { content: Array<{ text: string }> };
    };
    const parsedCtx = JSON.parse(callJson.result!.content[0]!.text) as {
      assistant: { nim: string; jabatan: { name: string } };
    };
    expect(parsedCtx.assistant.nim).toBe('1101210105');
    expect(parsedCtx.assistant.jabatan.name).toBe('Kepala Divisi');

    const [tokenRowAfterUse] = await db
      .select()
      .from(agentTokens)
      .where(eq(agentTokens.id, dimasToken.id));
    expect(tokenRowAfterUse?.last_used_at).not.toBeNull();

    // 3. Jika Admin ubah mcp.access Kepala Divisi jadi DENIED -> real-time ditolak 403
    const [kadivJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Kepala Divisi'));
    await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        jabatan_id: kadivJabatan!.id,
        rule_key: 'mcp.access',
        access_level: 'DENIED',
      }),
    });
    const deniedRes = await mcpRpc(app, dimasToken.rawToken, 'tools/list');
    expect(deniedRes.status).toBe(403);

    // Kembalikan mcp.access -> ALLOWED, tapi set status Dimas -> Non-Aktif -> 403
    await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        jabatan_id: kadivJabatan!.id,
        rule_key: 'mcp.access',
        access_level: 'ALLOWED',
      }),
    });
    await db
      .update(assistants)
      .set({ status: 'Non-Aktif' })
      .where(eq(assistants.nim, '1101210105'));
    const inactiveRes = await mcpRpc(app, dimasToken.rawToken, 'tools/list');
    expect(inactiveRes.status).toBe(403);

    await db
      .update(assistants)
      .set({ status: 'Aktif' })
      .where(eq(assistants.nim, '1101210105'));

    // 4. Token di-revoke -> langsung 401
    await app.request(`/api/profile/mcp-tokens/${dimasToken.id}`, {
      method: 'DELETE',
      headers: { Cookie: dimasCookie },
    });
    const revokedRes = await mcpRpc(app, dimasToken.rawToken, 'tools/list');
    expect(revokedRes.status).toBe(401);

    // 5. Rate limiter per token -> 429
    const tightApp = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(2, 60_000),
    });
    const koorToken = await createPersonalMcpToken(
      tightApp,
      koorCookie,
      'tight-client'
    );
    expect((await mcpRpc(tightApp, koorToken.rawToken, 'tools/list')).status).toBe(200);
    expect((await mcpRpc(tightApp, koorToken.rawToken, 'tools/list')).status).toBe(200);
    expect((await mcpRpc(tightApp, koorToken.rawToken, 'tools/list')).status).toBe(429);
  });

  it('M6e: 9 MCP Read Tools & isolasi RBAC antar jabatan (Koordinator/Bendahara vs Staff Divisi)', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    // Buat 1 akun Staff Divisi aktif yang sudah onboarding
    await app.request('/api/assistants/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        nims: ['1101250091'],
        jabatan_id: (
          await db
            .select()
            .from(jabatanPositions)
            .where(eq(jabatanPositions.name, 'Staff Divisi'))
        )[0]!.id,
      }),
    });
    const staffInitCookie = await loginCookie(app, '1101250091', '1101250091');
    await app.request('/api/auth/complete-onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffInitCookie },
      body: JSON.stringify({
        full_name: 'Staff MCP Uji',
        nickname: 'StafUji',
        assistant_code: 'mc1',
        prodi: 'S1 Informatika',
        angkatan: '2024',
        birth_date: '2005-02-10',
        whatsapp_number: '081234567890',
        instagram: '@stafuji',
        new_password: 'Password123!',
        confirm_password: 'Password123!',
      }),
    });
    const staffCookie = await loginCookie(app, '1101250091', 'Password123!');

    const [koorRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));

    // Seed 1 proker BERJALAN & 1 proker PAUSED, 1 transaksi Approved, 1 berita draft
    const [runningProker] = await db
      .insert(prokers)
      .values({
        name: 'Proker Aktif MCP',
        status: 'BERJALAN',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();
    const [pausedProker] = await db
      .insert(prokers)
      .values({
        name: 'Proker Paused Rahasia',
        status: 'PAUSED',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();
    const [divRow] = await db
      .insert(prokerDivisions)
      .values({
        proker_id: runningProker!.id,
        name: 'Acara',
        color: '#2563EB',
      })
      .returning();
    await db.insert(prokerTasks).values({
      proker_id: runningProker!.id,
      title: 'Siapkan Rundown',
      target_division_id: divRow!.id,
      status: 'Pending',
      created_by: koorRow!.id,
    });
    await db.insert(financeTransactions).values({
      transaction_date: '2026-11-30',
      type: 'IN',
      category: 'Kas Asisten',
      source_or_target: 'Iuran Lab',
      amount: 250000,
      status: 'Approved',
      requested_by: koorRow!.id,
      approved_by: koorRow!.id,
    });
    await db.insert(newsArticles).values({
      title: 'Draft Berita Internal',
      slug: 'draft-berita-internal-test',
      category: 'Pengumuman',
      content: 'Konten draft belum rilis',
      target_audience: 'INTERNAL',
      is_published: false,
      created_by: koorRow!.id,
    });

    const koorToken = await createPersonalMcpToken(app, koorCookie, 'koor-read');
    const bendaharaToken = await createPersonalMcpToken(
      app,
      bendaharaCookie,
      'bendahara-read'
    );
    const staffToken = await createPersonalMcpToken(app, staffCookie, 'staff-read');

    // 1. tools/list berisi 9 Read tools
    const toolsListRes = await mcpRpc(app, staffToken.rawToken, 'tools/list');
    const toolsListJson = (await toolsListRes.json()) as {
      result?: { tools: Array<{ name: string }> };
    };
    const toolNames = toolsListJson.result!.tools.map((t) => t.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        'get_dashboard_summary',
        'list_assistants',
        'list_lab_divisions',
        'list_prokers',
        'get_proker_tasks',
        'list_finance_summary',
        'list_finance_transactions',
        'list_calendar_events',
        'list_news',
      ])
    );

    // 2. Staff Divisi (kas.asisten = HIDDEN, master.asisten = HIDDEN) ditolak 403 saat akses kas & master asisten
    for (const restrictedTool of [
      'list_finance_summary',
      'list_finance_transactions',
      'list_assistants',
    ]) {
      const res = await mcpRpc(app, staffToken.rawToken, 'tools/call', {
        name: restrictedTool,
        arguments: {},
      });
      const json = (await res.json()) as {
        result?: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(json.result?.isError).toBe(true);
      const errPayload = JSON.parse(json.result!.content[0]!.text) as {
        error: string;
        status: number;
      };
      expect(errPayload.error).toBe('FORBIDDEN');
      expect(errPayload.status).toBe(403);
    }

    // 3. Staff Divisi membaca get_dashboard_summary -> saldo kas disamarkan null, proker PAUSED tidak muncul
    const staffDashRes = await mcpRpc(app, staffToken.rawToken, 'tools/call', {
      name: 'get_dashboard_summary',
      arguments: {},
    });
    const staffDashJson = (await staffDashRes.json()) as {
      result?: { content: Array<{ text: string }> };
    };
    const staffDash = JSON.parse(staffDashJson.result!.content[0]!.text) as {
      kpis: { approved_cash_balance: number | null };
      active_prokers: Array<{ id: string }>;
    };
    expect(staffDash.kpis.approved_cash_balance).toBeNull();
    expect(
      staffDash.active_prokers.some((p) => p.id === pausedProker!.id)
    ).toBe(false);
    expect(
      staffDash.active_prokers.some((p) => p.id === runningProker!.id)
    ).toBe(true);

    // 4. Staff Divisi membaca list_news -> draft tidak bocor; Koordinator melihat draft
    const staffNewsRes = await mcpRpc(app, staffToken.rawToken, 'tools/call', {
      name: 'list_news',
      arguments: {},
    });
    const staffNews = JSON.parse(
      ((await staffNewsRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { articles: Array<{ title: string }> };
    expect(staffNews.articles.some((a) => a.title === 'Draft Berita Internal')).toBe(
      false
    );

    const koorNewsRes = await mcpRpc(app, koorToken.rawToken, 'tools/call', {
      name: 'list_news',
      arguments: {},
    });
    const koorNews = JSON.parse(
      ((await koorNewsRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { articles: Array<{ title: string }> };
    expect(koorNews.articles.some((a) => a.title === 'Draft Berita Internal')).toBe(
      true
    );

    // 5. Bendahara Lab (kas.asisten = CRUD) berhasil membaca saldo 250000 & daftar transaksi
    const finSummaryRes = await mcpRpc(
      app,
      bendaharaToken.rawToken,
      'tools/call',
      { name: 'list_finance_summary', arguments: {} }
    );
    const finSummary = JSON.parse(
      ((await finSummaryRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { summary: { total_balance: number } };
    expect(finSummary.summary.total_balance).toBe(250000);

    // 6. Koordinator membaca list_assistants -> mencakup category & division (ADR-018) serta list_lab_divisions
    const asstRes = await mcpRpc(app, koorToken.rawToken, 'tools/call', {
      name: 'list_assistants',
      arguments: {},
    });
    const asstJson = JSON.parse(
      ((await asstRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as {
      assistants: Array<{
        nim: string;
        jabatan: { category: string };
        division: { name: string } | null;
      }>;
    };
    const dimasRow = asstJson.assistants.find((a) => a.nim === '1101210105');
    expect(dimasRow?.jabatan.category).toBe('KEPALA_DIVISI');
    expect(dimasRow?.division?.name).toBe('Riset & Teknologi');

    const divRes = await mcpRpc(app, staffToken.rawToken, 'tools/call', {
      name: 'list_lab_divisions',
      arguments: {},
    });
    const divJson = JSON.parse(
      ((await divRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { divisions: Array<{ name: string }> };
    expect(divJson.divisions.length).toBeGreaterThanOrEqual(3);
  });

  it('M6f: 5 MCP Create Tools, aktor DB, guard proker PAUSED/DIBATALKAN, RBAC 403, audit_logs & RealtimeEventBus', async () => {
    const realtimeBus = new RealtimeEventBus();
    const publishedEvents: RealtimeEventPayload[] = [];
    const unsubscribe = realtimeBus.subscribe((ev) => {
      publishedEvents.push(ev);
    });

    const app = createApp({
      db,
      realtimeBus,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    // Buat akun Staff Divisi aktif
    const [staffJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Staff Divisi'));
    await app.request('/api/assistants/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        nims: ['1101250092'],
        jabatan_id: staffJabatan!.id,
      }),
    });
    const staffInitCookie = await loginCookie(app, '1101250092', '1101250092');
    await app.request('/api/auth/complete-onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffInitCookie },
      body: JSON.stringify({
        full_name: 'Staff Create Uji',
        nickname: 'StafCreate',
        assistant_code: 'mc2',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2024',
        birth_date: '2005-03-15',
        whatsapp_number: '081234567891',
        instagram: '@stafcreate',
        new_password: 'Password123!',
        confirm_password: 'Password123!',
      }),
    });
    const staffCookie = await loginCookie(app, '1101250092', 'Password123!');

    const [koorRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));
    const [staffRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101250092'));

    const [runningProker] = await db
      .insert(prokers)
      .values({
        name: 'Proker Create MCP',
        status: 'BERJALAN',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();
    const [pausedProker] = await db
      .insert(prokers)
      .values({
        name: 'Proker Paused Guard',
        status: 'PAUSED',
        lead_assistant_id: koorRow!.id,
        created_by: koorRow!.id,
      })
      .returning();
    const [divRow] = await db
      .insert(prokerDivisions)
      .values({
        proker_id: runningProker!.id,
        name: 'Logistik',
        color: '#16A34A',
      })
      .returning();
    const [pausedDivRow] = await db
      .insert(prokerDivisions)
      .values({
        proker_id: pausedProker!.id,
        name: 'Humas',
        color: '#D97706',
      })
      .returning();

    await db.insert(prokerMembers).values({
      proker_id: runningProker!.id,
      assistant_id: staffRow!.id,
      proker_role: 'Staff Divisi',
      proker_division_id: divRow!.id,
    });

    const koorToken = await createPersonalMcpToken(app, koorCookie, 'koor-write');
    const staffToken = await createPersonalMcpToken(
      app,
      staffCookie,
      'staff-write'
    );

    // 1. Verifikasi tidak ada tool ACC/Approve/Delete pada daftar tools
    const toolsRes = await mcpRpc(app, koorToken.rawToken, 'tools/list');
    const toolNames = (
      (await toolsRes.json()) as { result: { tools: Array<{ name: string }> } }
    ).result.tools.map((t) => t.name);
    expect(
      toolNames.some((n) => /delete|remove|approve|reject/i.test(n))
    ).toBe(false);

    // 2. Koordinator membuat task Kanban via create_proker_task
    const createTaskRes = await mcpRpc(
      app,
      koorToken.rawToken,
      'tools/call',
      {
        name: 'create_proker_task',
        arguments: {
          proker_id: runningProker!.id,
          title: 'Sewa Proyektor Lab',
          target_division_id: divRow!.id,
          due_date: '2026-12-20',
        },
      }
    );
    const createdTaskPayload = JSON.parse(
      ((await createTaskRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { task: { id: string; created_by: string; target_division_id: string } };
    expect(createdTaskPayload.task.created_by).toBe(koorRow!.id);
    expect(createdTaskPayload.task.target_division_id).toBe(divRow!.id);

    // 3. Staff Divisi mengajukan progres task via submit_task_progress
    const submitProgRes = await mcpRpc(
      app,
      staffToken.rawToken,
      'tools/call',
      {
        name: 'submit_task_progress',
        arguments: {
          proker_id: runningProker!.id,
          task_id: createdTaskPayload.task.id,
          target_status: 'Done',
          progress_description: 'Proyektor sudah dibooking dan siap diambil',
        },
      }
    );
    const submitProgJson = (await submitProgRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(submitProgJson.result.isError).toBeUndefined();
    const progPayload = JSON.parse(submitProgJson.result.content[0]!.text) as {
      progress_request: {
        id: string;
        requested_by: string;
        approval_status: string;
      };
    };
    expect(progPayload.progress_request.requested_by).toBe(staffRow!.id);
    expect(progPayload.progress_request.approval_status).toBe('PENDING');

    const [reqInDb] = await db
      .select()
      .from(taskStatusRequests)
      .where(eq(taskStatusRequests.id, progPayload.progress_request.id));
    expect(reqInDb?.approval_status).toBe('PENDING');

    // 4. Staff Divisi membuat pengajuan kas (Pending)
    const finReqRes = await mcpRpc(app, staffToken.rawToken, 'tools/call', {
      name: 'create_finance_request',
      arguments: {
        category: 'Pengeluaran Proker',
        proker_id: runningProker!.id,
        source_or_target: 'Vendor Proyektor',
        amount: 150000,
        description: 'Sewa 1 hari',
      },
    });
    const finReqPayload = JSON.parse(
      ((await finReqRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { transaction: { status: string; requested_by: string } };
    expect(finReqPayload.transaction.status).toBe('Pending');
    expect(finReqPayload.transaction.requested_by).toBe(staffRow!.id);

    // 5. Koordinator membuat agenda kalender & draft berita (is_published = false)
    const calRes = await mcpRpc(app, koorToken.rawToken, 'tools/call', {
      name: 'create_calendar_event',
      arguments: {
        title: 'Briefing MCP Server',
        start_date: '2026-12-12',
        end_date: '2026-12-12',
      },
    });
    const calPayload = JSON.parse(
      ((await calRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { event: { id: string; title: string } };
    const [calInDb] = await db
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.id, calPayload.event.id));
    expect(calInDb?.title).toBe('Briefing MCP Server');

    const newsRes = await mcpRpc(app, koorToken.rawToken, 'tools/call', {
      name: 'create_news_draft',
      arguments: {
        title: 'Rilis Integrasi AI ERP Mobcomm',
        category: 'Teknologi',
        content: 'Integrasi konektor MCP resmi untuk asisten laboratorium.',
      },
    });
    const newsPayload = JSON.parse(
      ((await newsRes.json()) as { result: { content: Array<{ text: string }> } })
        .result.content[0]!.text
    ) as { article: { id: string; is_published: boolean; created_by: string } };
    expect(newsPayload.article.is_published).toBe(false);
    expect(newsPayload.article.created_by).toBe(koorRow!.id);

    // 6. Negative RBAC (403): Staff Divisi tidak boleh create_proker_task, create_calendar_event, create_news_draft
    for (const [toolName, args] of [
      [
        'create_proker_task',
        {
          proker_id: runningProker!.id,
          title: 'Task Ilegal',
          target_division_id: divRow!.id,
        },
      ],
      [
        'create_calendar_event',
        {
          title: 'Agenda Ilegal',
          start_date: '2026-12-15',
          end_date: '2026-12-15',
        },
      ],
      [
        'create_news_draft',
        {
          title: 'Draft Ilegal',
          category: 'Info',
          content: 'Konten berita ilegal dari non-editor',
        },
      ],
    ] as const) {
      const res = await mcpRpc(app, staffToken.rawToken, 'tools/call', {
        name: toolName,
        arguments: args,
      });
      const json = (await res.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(json.result.isError).toBe(true);
      const err = JSON.parse(json.result.content[0]!.text) as {
        error: string;
        status: number;
      };
      expect(err.error).toBe('FORBIDDEN');
      expect(err.status).toBe(403);
    }

    // 7. Guard proker PAUSED -> 409 PROKER_LOCKED
    const pausedTaskRes = await mcpRpc(app, koorToken.rawToken, 'tools/call', {
      name: 'create_proker_task',
      arguments: {
        proker_id: pausedProker!.id,
        title: 'Task Paused',
        target_division_id: pausedDivRow!.id,
      },
    });
    const pausedJson = (await pausedTaskRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(pausedJson.result.isError).toBe(true);
    const pausedErr = JSON.parse(pausedJson.result.content[0]!.text) as {
      error: string;
      status: number;
    };
    expect(pausedErr.error).toBe('PROKER_LOCKED');
    expect(pausedErr.status).toBe(409);

    // 8. Verifikasi audit_logs ("mcp:<nim>:<token_name>") & RealtimeEventBus
    const mcpAudits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.performed_by, 'mcp:1101210001:koor-write'));
    expect(mcpAudits.some((a) => a.action === 'CREATE_PROKER_TASK')).toBe(true);
    expect(mcpAudits.some((a) => a.action === 'CREATE_CALENDAR_EVENT')).toBe(true);
    expect(mcpAudits.some((a) => a.action === 'CREATE_NEWS_DRAFT')).toBe(true);

    const staffAudits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.performed_by, 'mcp:1101250092:staff-write'));
    expect(staffAudits.some((a) => a.action === 'SUBMIT_TASK_PROGRESS')).toBe(true);
    expect(staffAudits.some((a) => a.action === 'CREATE_FINANCE_REQUEST')).toBe(true);

    expect(
      publishedEvents.some((e) => e.path === '/mcp' && e.topics.includes('prokers'))
    ).toBe(true);
    expect(
      publishedEvents.some((e) => e.path === '/mcp' && e.topics.includes('finance'))
    ).toBe(true);
    expect(
      publishedEvents.some((e) => e.path === '/mcp' && e.topics.includes('calendar'))
    ).toBe(true);
    expect(
      publishedEvents.some((e) => e.path === '/mcp' && e.topics.includes('news'))
    ).toBe(true);

    unsubscribe();
  });

  it('M6g: Uji koneksi nyata MCP Client (StreamableHTTPClientTransport & StdioClientTransport apps/mcp)', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const koorToken = await createPersonalMcpToken(app, koorCookie, 'sdk-client');

    const server = serve({
      fetch: app.fetch,
      port: 0,
      hostname: '127.0.0.1',
    });

    await new Promise<void>((resolve) => {
      server.once('listening', () => resolve());
    });

    const address = server.address() as AddressInfo;
    const mcpUrl = `http://127.0.0.1:${address.port}/mcp`;

    try {
      // 1. Uji koneksi StreamableHTTPClientTransport resmi
      const httpClient = new Client({
        name: 'e2e-http-client',
        version: '1.0.0',
      });
      const httpTransport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
        requestInit: {
          headers: {
            Authorization: `Bearer ${koorToken.rawToken}`,
          },
        },
      });
      await httpClient.connect(httpTransport);
      const httpTools = await httpClient.listTools();
      expect(httpTools.tools.length).toBeGreaterThanOrEqual(15);

      const ctxResult = await httpClient.callTool({
        name: 'get_my_mcp_context',
        arguments: {},
      });
      const ctxText = (ctxResult.content as Array<{ text: string }>)[0]!.text;
      const ctxJson = JSON.parse(ctxText) as {
        assistant: { nim: string };
      };
      expect(ctxJson.assistant.nim).toBe('1101210001');
      await httpClient.close();

      // 2. Uji koneksi nyata via wrapper stdio (apps/mcp/dist/index.js)
      const stdioClient = new Client({
        name: 'e2e-stdio-client',
        version: '1.0.0',
      });
      const stdioTransport = new StdioClientTransport({
        command: process.execPath,
        args: [path.resolve(process.cwd(), 'apps/mcp/dist/index.js')],
        env: {
          ...process.env,
          MOBCOMM_MCP_URL: mcpUrl,
          MOBCOMM_MCP_TOKEN: koorToken.rawToken,
        } as Record<string, string>,
      });
      await stdioClient.connect(stdioTransport);
      const stdioTools = await stdioClient.listTools();
      expect(stdioTools.tools.length).toBeGreaterThanOrEqual(15);

      const divResult = await stdioClient.callTool({
        name: 'list_lab_divisions',
        arguments: {},
      });
      const divText = (divResult.content as Array<{ text: string }>)[0]!.text;
      const divJson = JSON.parse(divText) as {
        divisions: Array<{ name: string }>;
      };
      expect(divJson.divisions.length).toBeGreaterThanOrEqual(3);
      await stdioClient.close();
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('M6h: OAuth 2.1 Discovery Metadata, header WWW-Authenticate di 401 /mcp & Dynamic Client Registration', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    // 1. 401 /mcp menyertakan header WWW-Authenticate dengan origin dinamis
    const unauthRes = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-Forwarded-Proto': 'https',
        Host: 'erp.mobcomm.test',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(unauthRes.status).toBe(401);
    const wwwAuth = unauthRes.headers.get('www-authenticate');
    expect(wwwAuth).toContain(
      'resource_metadata="https://erp.mobcomm.test/.well-known/oauth-protected-resource"'
    );

    // 2. Discovery metadata (Protected Resource & Authorization Server)
    const prRes = await app.request('/.well-known/oauth-protected-resource', {
      headers: {
        'X-Forwarded-Proto': 'https',
        Host: 'erp.mobcomm.test',
      },
    });
    expect(prRes.status).toBe(200);
    const prJson = (await prRes.json()) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(prJson.resource).toBe('https://erp.mobcomm.test/mcp');
    expect(prJson.authorization_servers).toEqual(['https://erp.mobcomm.test']);

    const prMcpRes = await app.request(
      '/.well-known/oauth-protected-resource/mcp',
      {
        headers: {
          'X-Forwarded-Proto': 'https',
          Host: 'erp.mobcomm.test',
        },
      }
    );
    expect(prMcpRes.status).toBe(200);

    const asRes = await app.request('/.well-known/oauth-authorization-server', {
      headers: {
        'X-Forwarded-Proto': 'https',
        Host: 'erp.mobcomm.test',
      },
    });
    expect(asRes.status).toBe(200);
    const asJson = (await asRes.json()) as {
      issuer: string;
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint: string;
      code_challenge_methods_supported: string[];
    };
    expect(asJson.issuer).toBe('https://erp.mobcomm.test');
    expect(asJson.authorization_endpoint).toBe(
      'https://erp.mobcomm.test/oauth/authorize'
    );
    expect(asJson.token_endpoint).toBe('https://erp.mobcomm.test/oauth/token');
    expect(asJson.registration_endpoint).toBe(
      'https://erp.mobcomm.test/oauth/register'
    );
    expect(asJson.code_challenge_methods_supported).toContain('S256');

    // 3. Dynamic Client Registration (RFC 7591)
    const badRegRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Bad Client',
        redirect_uris: ['http://evil.example.com/callback'],
      }),
    });
    expect(badRegRes.status).toBe(400);

    const regRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Gemini Connector',
        redirect_uris: ['https://gemini.google.com/oauth/callback'],
      }),
    });
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      client_id: string;
      client_name: string;
      redirect_uris: string[];
      token_endpoint_auth_method: string;
    };
    expect(regJson.client_id.startsWith('mcp_client_')).toBe(true);
    expect(regJson.client_name).toBe('Gemini Connector');
    expect(regJson.token_endpoint_auth_method).toBe('none');

    const [savedClient] = await db
      .select()
      .from(oauthClients)
      .where(eq(oauthClients.client_id, regJson.client_id));
    expect(savedClient?.redirect_uris).toEqual([
      'https://gemini.google.com/oauth/callback',
    ]);

    // Pastikan tabel oauth_authorization_codes dapat di-query
    const codes = await db.select().from(oauthAuthorizationCodes);
    expect(codes).toHaveLength(0);
  });

  it('M6i: OAuth 2.1 Consent UI (/oauth/authorize), PKCE S256, Token/Refresh Rotation, Revoke & RBAC', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    // 1. Register Gemini client
    const regRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Gemini Web E2E',
        redirect_uris: ['https://gemini.google.com/oauth/callback'],
      }),
    });
    expect(regRes.status).toBe(201);
    const { client_id: clientId } = (await regRes.json()) as {
      client_id: string;
    };

    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk-test';
    const challenge = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64url');
    const redirectUri = 'https://gemini.google.com/oauth/callback';

    // 2. GET /oauth/authorize -> merender halaman consent & mengatur CSRF cookie
    const authGetRes = await app.request(
      `/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&state=xyz123`
    );
    expect(authGetRes.status).toBe(200);
    const html = await authGetRes.text();
    expect(html).toContain('Gemini Web E2E');
    const csrfCookieMatch = authGetRes.headers
      .get('set-cookie')
      ?.match(/mobcomm_oauth_csrf=([^;]+)/);
    const csrfTokenMatch = html.match(/name="csrf_token" value="([^"]+)"/);
    expect(csrfCookieMatch?.[1]).toBeDefined();
    expect(csrfTokenMatch?.[1]).toBeDefined();

    const csrfCookie = `mobcomm_oauth_csrf=${csrfCookieMatch![1]}`;
    const csrfToken = csrfTokenMatch![1]!;

    // 3. POST /oauth/authorize dengan NIM + Password Dimas (Kepala Divisi) -> 302 redirect dengan code
    const authPostRes = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: csrfCookie,
      },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:tools',
        state: 'xyz123',
        action: 'approve',
        nim: '1101210105',
        password: 'Password123!',
      }).toString(),
    });
    expect(authPostRes.status).toBe(302);
    const loc = new URL(authPostRes.headers.get('location')!);
    expect(loc.origin + loc.pathname).toBe(redirectUri);
    expect(loc.searchParams.get('state')).toBe('xyz123');
    const authCode = loc.searchParams.get('code')!;
    expect(authCode.startsWith('mcp_code_')).toBe(true);

    // 4. Verifier PKCE salah -> 400 invalid_grant (dan code hangus karena single-use)
    const badTokenRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: authCode,
        redirect_uri: redirectUri,
        code_verifier: 'wrong-verifier',
      }).toString(),
    });
    expect(badTokenRes.status).toBe(400);

    // Replay code yang sama dengan verifier benar -> tetap ditolak 400
    const replayRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: authCode,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }).toString(),
    });
    expect(replayRes.status).toBe(400);

    // 5. Authorize ulang memakai session cookie Dimas -> tukar dengan verifier valid -> 200 access + refresh token
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const authPostCookieRes = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `${csrfCookie}; ${dimasCookie}`,
      },
      body: new URLSearchParams({
        csrf_token: csrfToken,
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:tools',
        state: 'ok2',
        action: 'approve',
      }).toString(),
    });
    expect(authPostCookieRes.status).toBe(302);
    const validCode = new URL(
      authPostCookieRes.headers.get('location')!
    ).searchParams.get('code')!;

    const tokenRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: validCode,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokenJson = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
      expires_in: number;
    };
    expect(tokenJson.token_type).toBe('Bearer');
    expect(tokenJson.expires_in).toBe(3600);
    expect(tokenJson.access_token.startsWith('mobcomm_mcp_')).toBe(true);
    expect(tokenJson.refresh_token.startsWith('mobcomm_ref_')).toBe(true);

    // 6. Access token OAuth muncul di /api/profile/mcp-tokens dengan auth_type = 'oauth' & bisa dipakai ke /mcp
    const profileTokensRes = await app.request('/api/profile/mcp-tokens', {
      headers: { Cookie: dimasCookie },
    });
    const profileTokens = (await profileTokensRes.json()) as {
      tokens: Array<{ auth_type: string; name: string }>;
    };
    expect(
      profileTokens.tokens.some(
        (t) => t.auth_type === 'oauth' && t.name === 'Gemini Web E2E'
      )
    ).toBe(true);

    const mcpCtxRes = await mcpRpc(
      app,
      tokenJson.access_token,
      'tools/call',
      { name: 'get_my_mcp_context', arguments: {} }
    );
    expect(mcpCtxRes.status).toBe(200);
    const ctxText = (
      (await mcpCtxRes.json()) as {
        result: { content: Array<{ text: string }> };
      }
    ).result.content[0]!.text;
    expect(JSON.parse(ctxText).assistant.nim).toBe('1101210105');

    // 7. Refresh token rotation -> access token lama hangus, access token baru aktif
    const refreshRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: tokenJson.refresh_token,
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const refreshed = (await refreshRes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(refreshed.access_token).not.toBe(tokenJson.access_token);
    expect((await mcpRpc(app, tokenJson.access_token, 'tools/list')).status).toBe(
      401
    );
    expect((await mcpRpc(app, refreshed.access_token, 'tools/list')).status).toBe(
      200
    );

    // 8. Revoke via POST /oauth/revoke -> langsung 401 di /mcp
    const revokeRes = await app.request('/oauth/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshed.access_token }).toString(),
    });
    expect(revokeRes.status).toBe(200);
    expect((await mcpRpc(app, refreshed.access_token, 'tools/list')).status).toBe(
      401
    );
  });
});
