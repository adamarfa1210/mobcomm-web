import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  BENDAHARA_DUES_ROWS,
  importBendahara2026Data,
} from '../../apps/api/src/db/import-bendahara-2026.js';
import {
  applySchemaMigrations,
  createDatabaseClient,
  seedDefaultRbacAndUsers,
  type AppDatabase,
} from '../../apps/api/src/db/index.js';
import {
  assistantDuesPayments,
  assistants,
  financeTransactions,
  jabatanPositions,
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

describe('M10 — Sinkronisasi Keuangan Bendahara (MASTER & Matriks UANG KAS) E2E (Real PostgreSQL)', () => {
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
        assistant_dues_payments,
        finance_dues_periods,
        agent_tokens,
        finance_transactions,
        sessions,
        assistants,
        jabatan_permissions,
        proker_role_permissions,
        jabatan_positions,
        lab_divisions,
        audit_logs
      RESTART IDENTITY CASCADE;
    `);
    await seedDefaultRbacAndUsers(db);
    await applySchemaMigrations(db);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('Scenario 1 (M10a/M10b): transaction_date groups cashflow_series by actual month, computes Approved-only running_balance, and preserves external Drive proof_url', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');
    const driveProof =
      'https://drive.google.com/file/d/1lXFkih9SuUUIE4yV7gtcSNwYHHFarV6D/view?usp=sharing';

    // Create IN in 2026-06, OUT in 2026-09, and Pending IN in 2026-11
    const tx1 = await app.request('/api/finance/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        type: 'IN',
        category: 'Pemasukan',
        source_or_target: 'Sertijab Bendahara Lama',
        amount: 500000,
        transaction_date: '2026-06-10',
        proof_url: driveProof,
        status: 'Approved',
      }),
    });
    expect(tx1.status).toBe(201);

    const tx2 = await app.request('/api/finance/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        type: 'OUT',
        category: 'Pengeluaran Lab',
        source_or_target: 'Dispenser Air',
        amount: 150000,
        transaction_date: '2026-09-21',
        status: 'Approved',
      }),
    });
    expect(tx2.status).toBe(201);

    const tx3 = await app.request('/api/finance/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        type: 'IN',
        category: 'Kas Asisten',
        source_or_target: 'Setoran Pending Nov',
        amount: 90000,
        transaction_date: '2026-11-26',
        status: 'Pending',
      }),
    });
    expect(tx3.status).toBe(201);

    const sumRes = await app.request('/api/finance/summary', {
      headers: { Cookie: bendaharaCookie },
    });
    expect(sumRes.status).toBe(200);
    const sumJson = (await sumRes.json()) as {
      summary: { total_balance: number; pending_count: number };
      cashflow_series: Array<{ month: string; income: number; expense: number }>;
    };
    expect(sumJson.summary.total_balance).toBe(350000);
    expect(sumJson.summary.pending_count).toBe(1);
    expect(sumJson.cashflow_series).toEqual([
      { month: '2026-06', income: 500000, expense: 0 },
      { month: '2026-09', income: 0, expense: 150000 },
    ]);

    const listRes = await app.request('/api/finance/transactions', {
      headers: { Cookie: bendaharaCookie },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      transactions: Array<{
        source_or_target: string;
        transaction_date: string;
        running_balance: number | null;
        proof_url: string | null;
      }>;
    };
    expect(listJson.transactions[0]?.source_or_target).toBe('Setoran Pending Nov');
    expect(listJson.transactions[0]?.running_balance).toBeNull();
    expect(listJson.transactions[1]?.source_or_target).toBe('Dispenser Air');
    expect(listJson.transactions[1]?.running_balance).toBe(350000);
    expect(listJson.transactions[2]?.source_or_target).toBe(
      'Sertijab Bendahara Lama'
    );
    expect(listJson.transactions[2]?.running_balance).toBe(500000);
    expect(listJson.transactions[2]?.proof_url).toBe(driveProof);
  });

  it('Scenario 2 (M10b): GET /api/finance/dues excludes Admin, toggle true creates Kas Asisten IN transaction, and uncheck reverses it', async () => {
    const realtimeBus = new RealtimeEventBus();
    const published: RealtimeEventPayload[] = [];
    realtimeBus.subscribe((ev) => published.push(ev));

    const app = createApp({
      db,
      realtimeBus,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    const duesRes = await app.request('/api/finance/dues', {
      headers: { Cookie: bendaharaCookie },
    });
    expect(duesRes.status).toBe(200);
    const duesJson = (await duesRes.json()) as {
      period: { period_key: string; monthly_amount: number };
      months: Array<{ month_key: string }>;
      summary: { assistant_count: number; total_collected: number };
      rows: Array<{ assistant_id: string; nim: string; jabatan_name: string }>;
    };
    expect(duesJson.period.period_key).toBe('2026/2027');
    expect(duesJson.months).toHaveLength(12);
    expect(duesJson.rows.some((r) => r.jabatan_name === 'Admin')).toBe(false);

    const targetRow = duesJson.rows.find((r) => r.nim === '1101210105')!;
    expect(targetRow).toBeDefined();

    // Toggle 2026-06 -> true (OQ-M10-2: auto creates Kas Asisten IN transaction)
    const toggleOnRes = await app.request('/api/finance/dues/toggle', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        assistant_id: targetRow.assistant_id,
        period_key: '2026/2027',
        month_key: '2026-06',
        is_paid: true,
      }),
    });
    expect(toggleOnRes.status).toBe(200);
    const toggleOnJson = (await toggleOnRes.json()) as {
      created_transactions: number;
    };
    expect(toggleOnJson.created_transactions).toBe(1);
    expect(published.some((e) => e.topics.includes('finance'))).toBe(true);

    const txAfterOn = await db.select().from(financeTransactions);
    expect(txAfterOn).toHaveLength(1);
    expect(txAfterOn[0]?.type).toBe('IN');
    expect(txAfterOn[0]?.category).toBe('Kas Asisten');
    expect(txAfterOn[0]?.amount).toBe(15000);
    expect(txAfterOn[0]?.status).toBe('Approved');

    // Toggle 2026-06 -> false (reverses linked transaction)
    const toggleOffRes = await app.request('/api/finance/dues/toggle', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        assistant_id: targetRow.assistant_id,
        period_key: '2026/2027',
        month_key: '2026-06',
        is_paid: false,
      }),
    });
    expect(toggleOffRes.status).toBe(200);
    const toggleOffJson = (await toggleOffRes.json()) as {
      reversed_transactions: number;
    };
    expect(toggleOffJson.reversed_transactions).toBe(1);

    const txAfterOff = await db.select().from(financeTransactions);
    expect(txAfterOff).toHaveLength(0);
  });

  it('Scenario 3 & 4 (M10b): RBAC (401/403) and validation (400/404) checks on dues endpoints', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    // 401 unauthenticated
    const unauth = await app.request('/api/finance/dues');
    expect(unauth.status).toBe(401);

    // Staff Divisi (kas.asisten = HIDDEN) -> 403
    const staffCookie = await loginCookie(app, '1101210105', 'Password123!');
    const staffDues = await app.request('/api/finance/dues', {
      headers: { Cookie: staffCookie },
    });
    expect(staffDues.status).toBe(403);

    // Wakil Koordinator (kas.asisten = VIEW_ONLY) -> GET 200, PUT toggle 403
    const [wakilJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Wakil Koordinator'));
    const wakilPasswordHash = await bcrypt.hash('Password123!', 10);
    await db.insert(assistants).values({
      nim: '1101210999',
      password_hash: wakilPasswordHash,
      full_name: 'Wakil Uji RBAC',
      nickname: 'Wakil',
      jabatan_id: wakilJabatan!.id,
      status: 'Aktif',
      profile_completed: true,
    });
    const wakilCookie = await loginCookie(app, '1101210999', 'Password123!');
    const wakilGet = await app.request('/api/finance/dues', {
      headers: { Cookie: wakilCookie },
    });
    expect(wakilGet.status).toBe(200);

    const [staffRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));

    const wakilPut = await app.request('/api/finance/dues/toggle', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: wakilCookie },
      body: JSON.stringify({
        assistant_id: staffRow!.id,
        month_key: '2026-06',
        is_paid: true,
      }),
    });
    expect(wakilPut.status).toBe(403);

    // Validation 400: invalid transaction_date & out-of-range month_key
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');
    const badDateRes = await app.request('/api/finance/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        type: 'IN',
        category: 'Pemasukan',
        source_or_target: 'Invalid Date Test',
        amount: 10000,
        transaction_date: '31-12-2026',
      }),
    });
    expect(badDateRes.status).toBe(400);

    const badMonthRes = await app.request('/api/finance/dues/toggle', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        assistant_id: staffRow!.id,
        period_key: '2026/2027',
        month_key: '2025-01',
        is_paid: true,
      }),
    });
    expect(badMonthRes.status).toBe(400);
  });

  it('Scenario 5 (M10e): Bendahara 2026 import script is 100% idempotent across 2 runs, reconciles MASTER+Cadangan (Rp2.169.436) & 202 dues slots, and skips Rafif', async () => {
    const [staffJab] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Staff Divisi'));
    const [bendaharaJab] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Bendahara Lab'));
    expect(staffJab).toBeDefined();
    expect(bendaharaJab).toBeDefined();

    // Seed the 28 active NIMs from BENDAHARA_DUES_ROWS (keeping 17 as Onboarding with full_name = null)
    const passwordHash = await bcrypt.hash('Password123!', 4);
    for (const row of BENDAHARA_DUES_ROWS) {
      const isBendahara = row.nim === '101012400041';
      const isCompleted = isBendahara || row.nim === '101012400063';
      await db.insert(assistants).values({
        nim: row.nim,
        password_hash: passwordHash,
        full_name: isCompleted ? row.name : null,
        jabatan_id: isBendahara ? bendaharaJab!.id : staffJab!.id,
        status: 'Aktif',
        profile_completed: isCompleted,
      });
    }

    const dry = await importBendahara2026Data(db, { apply: false });
    expect(dry.dry_run).toBe(true);
    expect(dry.master_rows_total).toBe(55);
    expect(dry.dues_rows_total).toBe(336);
    expect(dry.reconciliation.balance).toBe(2169436);
    expect(dry.reconciliation.paid_slots).toBe(202);

    const run1 = await importBendahara2026Data(db, { apply: true });
    expect(run1.master_inserted).toBe(55);
    expect(run1.dues_inserted).toBe(336);
    expect(run1.names_prefilled).toBe(26);
    expect(run1.reconciliation.total_in).toBe(7613034);
    expect(run1.reconciliation.total_out).toBe(5443598);
    expect(run1.reconciliation.balance).toBe(2169436);
    expect(run1.reconciliation.paid_slots).toBe(202);
    expect(run1.reconciliation.dues_collected).toBe(3030000);
    expect(run1.reconciliation.dues_remaining).toBe(2010000);

    // Run 2 -> 0 duplicates inserted, exact same reconciliation
    const run2 = await importBendahara2026Data(db, { apply: true });
    expect(run2.master_inserted).toBe(0);
    expect(run2.dues_inserted).toBe(0);
    expect(run2.names_prefilled).toBe(0);
    expect(run2.reconciliation.balance).toBe(2169436);

    const rafif = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '101012300291'));
    expect(rafif).toHaveLength(0);

    // Pre-filled onboarding accounts still have profile_completed = false
    const [onboardingSample] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '101012330149'));
    expect(onboardingSample?.full_name).toBe('Alifia Anjelita');
    expect(onboardingSample?.profile_completed).toBe(false);

    const duesDbCount = await db.select().from(assistantDuesPayments);
    expect(duesDbCount).toHaveLength(336);
  });

  it('Scenario 6 (M10d): MCP exposes 23 tools including list_assistant_dues with kas.asisten RBAC and zero Delete/ACC', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');
    const staffCookie = await loginCookie(app, '1101210105', 'Password123!');

    const bendaharaTokenRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({ name: 'Bendahara MCP' }),
    });
    const { raw_token: bendaharaToken } = (await bendaharaTokenRes.json()) as {
      raw_token: string;
    };

    const staffTokenRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ name: 'Staff MCP' }),
    });
    const { raw_token: staffToken } = (await staffTokenRes.json()) as {
      raw_token: string;
    };

    const listRes = await mcpRpc(app, bendaharaToken, 'tools/list');
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    const names = listJson.result.tools.map((t) => t.name);
    expect(names).toHaveLength(23);
    expect(names).toContain('list_assistant_dues');

    const duesCallRes = await mcpRpc(
      app,
      bendaharaToken,
      'tools/call',
      { name: 'list_assistant_dues', arguments: {} },
      2
    );
    expect(duesCallRes.status).toBe(200);
    const duesCallJson = (await duesCallRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(duesCallJson.result.isError).toBeFalsy();
    const parsedDues = JSON.parse(duesCallJson.result.content[0]!.text) as {
      period_key: string;
    };
    expect(parsedDues.period_key).toBe('2026/2027');

    // Staff Divisi (kas.asisten = HIDDEN) is rejected
    const staffCallRes = await mcpRpc(
      app,
      staffToken,
      'tools/call',
      { name: 'list_assistant_dues', arguments: {} },
      3
    );
    const staffCallJson = (await staffCallRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(staffCallJson.result.isError).toBe(true);
    expect(staffCallJson.result.content[0]!.text).toContain('FORBIDDEN');
  });
});
