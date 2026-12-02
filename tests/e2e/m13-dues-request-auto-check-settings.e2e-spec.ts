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
  assistantDuesPayments,
  assistants,
  financeTransactions,
} from '../../apps/api/src/db/schema.js';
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

describe('M13 — Mekanisme Pengajuan Uang Kas Fixed/Kelipatan, Auto-Checklist ACC & Settings Nominal E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let jabatanMap: Map<string, string>;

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
    await applySchemaMigrations(db);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  async function seedAdminUser(): Promise<string> {
    const hash = await bcrypt.hash('Password123!', 10);
    const adminId = jabatanMap.get('Admin')!;
    const [inserted] = await db
      .insert(assistants)
      .values({
        nim: '1101210000',
        password_hash: hash,
        full_name: 'Super Admin',
        jabatan_id: adminId,
        division_id: null,
        status: 'Aktif',
        profile_completed: true,
      })
      .returning();
    return inserted!.id;
  }

  it('Scenario 1: Pre-checked gap months (Jun & Agt) + 2-month Kas Asisten request -> Pending keeps matrix unchanged -> Approve atomically checks Jul & Sep', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    const [dimasRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));

    // Pre-mark 2026-06 and 2026-08 via bulk dues toggle
    const preToggleRes = await app.request('/api/finance/dues/bulk', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        updates: [
          { assistant_id: dimasRow!.id, month_key: '2026-06', is_paid: true },
          { assistant_id: dimasRow!.id, month_key: '2026-08', is_paid: true },
        ],
      }),
    });
    expect(preToggleRes.status).toBe(200);

    // Check Dimas's status before submitting request
    const myStatusBeforeRes = await app.request('/api/finance/dues/my-status', {
      headers: { Cookie: dimasCookie },
    });
    expect(myStatusBeforeRes.status).toBe(200);
    const myStatusBefore = (await myStatusBeforeRes.json()) as {
      eligible: boolean;
      paid_months_count: number;
      max_request_months: number;
      max_request_amount: number;
      available_months: Array<{ month_key: string }>;
    };
    expect(myStatusBefore.eligible).toBe(true);
    expect(myStatusBefore.paid_months_count).toBe(2);
    expect(myStatusBefore.max_request_months).toBe(10);
    expect(myStatusBefore.max_request_amount).toBe(150000);
    expect(myStatusBefore.available_months[0]?.month_key).toBe('2026-07');
    expect(myStatusBefore.available_months[1]?.month_key).toBe('2026-09');

    // Submit 2-month Kas Asisten request (Rp 30.000)
    const reqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Bayar Kas 2 Bulan',
        amount: 30000,
      }),
    });
    expect(reqRes.status).toBe(201);
    const { transaction: createdTx } = (await reqRes.json()) as {
      transaction: { id: string; status: string };
    };
    expect(createdTx.status).toBe('Pending');

    // While Pending, matrix must still show only 2 paid months for Dimas
    const duesPendingRes = await app.request('/api/finance/dues', {
      headers: { Cookie: bendaharaCookie },
    });
    const duesPending = (await duesPendingRes.json()) as {
      rows: Array<{ nim: string; paid_months_count: number }>;
    };
    expect(
      duesPending.rows.find((r) => r.nim === '1101210105')?.paid_months_count
    ).toBe(2);

    // Bendahara approves -> must atomically check 2026-07 and 2026-09 linked to createdTx.id
    const approveRes = await app.request(
      `/api/finance/transactions/${createdTx.id}/approve`,
      {
        method: 'POST',
        headers: { Cookie: bendaharaCookie },
      }
    );
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as {
      marked_dues_months: string[];
    };
    expect(approveJson.marked_dues_months).toEqual(['2026-07', '2026-09']);

    const duesAfterRes = await app.request('/api/finance/dues', {
      headers: { Cookie: bendaharaCookie },
    });
    const duesAfter = (await duesAfterRes.json()) as {
      rows: Array<{
        nim: string;
        paid_months_count: number;
        paid_amount: number;
        remaining_amount: number;
        payments: Record<
          string,
          { is_paid: boolean; transaction_id: string | null }
        >;
      }>;
    };
    const dimasDues = duesAfter.rows.find((r) => r.nim === '1101210105')!;
    expect(dimasDues.paid_months_count).toBe(4);
    expect(dimasDues.paid_amount).toBe(60000);
    expect(dimasDues.remaining_amount).toBe(120000);
    expect(dimasDues.payments['2026-07']?.is_paid).toBe(true);
    expect(dimasDues.payments['2026-07']?.transaction_id).toBe(createdTx.id);
    expect(dimasDues.payments['2026-09']?.is_paid).toBe(true);
    expect(dimasDues.payments['2026-09']?.transaction_id).toBe(createdTx.id);
    expect(dimasDues.payments['2026-10']?.is_paid).toBe(false);
  });

  it('Scenario 2: Unchecking 1 month from a multi-month approved request decrements linked transaction instead of wiping sibling month', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    const [dimasRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));

    // Submit & approve 2 months (Rp 30.000 -> 2026-06 & 2026-07)
    const reqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Bayar Kas Jun-Jul',
        amount: 30000,
      }),
    });
    const { transaction: createdTx } = (await reqRes.json()) as {
      transaction: { id: string };
    };
    const approveRes = await app.request(
      `/api/finance/transactions/${createdTx.id}/approve`,
      { method: 'POST', headers: { Cookie: bendaharaCookie } }
    );
    expect(approveRes.status).toBe(200);

    // Uncheck 2026-06 -> linked transaction must remain with amount = 15.000, while 2026-07 stays paid
    const uncheck1Res = await app.request('/api/finance/dues/toggle', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        assistant_id: dimasRow!.id,
        month_key: '2026-06',
        is_paid: false,
      }),
    });
    expect(uncheck1Res.status).toBe(200);

    const [txAfterOneUncheck] = await db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, createdTx.id));
    expect(txAfterOneUncheck?.amount).toBe(15000);

    // Uncheck 2026-07 -> linked transaction now becomes 0 -> deleted cleanly
    const uncheck2Res = await app.request('/api/finance/dues/toggle', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        assistant_id: dimasRow!.id,
        month_key: '2026-07',
        is_paid: false,
      }),
    });
    expect(uncheck2Res.status).toBe(200);

    const txAfterBothUnchecks = await db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, createdTx.id));
    expect(txAfterBothUnchecks).toHaveLength(0);
  });

  it('Scenario 3: Rejects non-multiples (400), exceeds remaining/pending hold (400), Admin Kas Asisten (400), stale over-quota ACC (409), & MCP invalid amount', async () => {
    await seedAdminUser();
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const adminCookie = await loginCookie(app, '1101210000', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    // Non-multiple amount -> 400 INVALID_DUES_AMOUNT
    const badMultiple = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Nominal Tidak Kelipatan',
        amount: 20000,
      }),
    });
    expect(badMultiple.status).toBe(400);

    // Exceeds 12 months (13 months = 195.000) -> 400 DUES_QUOTA_EXCEEDED
    const exceedTotal = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Lebih Dari Bulan Terakhir',
        amount: 195000,
      }),
    });
    expect(exceedTotal.status).toBe(400);

    // Admin submitting Kas Asisten -> 400 INELIGIBLE_DUES_REQUESTER
    const adminStatusRes = await app.request('/api/finance/dues/my-status', {
      headers: { Cookie: adminCookie },
    });
    expect(adminStatusRes.status).toBe(200);
    const adminStatus = (await adminStatusRes.json()) as {
      eligible: boolean;
      max_request_months: number;
    };
    expect(adminStatus.eligible).toBe(false);
    expect(adminStatus.max_request_months).toBe(0);

    const adminKasReq = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Admin Coba Bayar Kas',
        amount: 15000,
      }),
    });
    expect(adminKasReq.status).toBe(400);

    // Pending quota hold: Dimas submits 10 months (150.000) -> remaining quota is 2 months
    const pending1Res = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Bayar Kas 10 Bulan',
        amount: 150000,
      }),
    });
    expect(pending1Res.status).toBe(201);
    const pending1Id = ((await pending1Res.json()) as { transaction: { id: string } })
      .transaction.id;

    // 3 months (45.000) exceeds remaining 2-month quota -> 400
    const pendingOver = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Melebihi Pending Hold',
        amount: 45000,
      }),
    });
    expect(pendingOver.status).toBe(400);

    // 2 months (30.000) fits exact remaining 2-month quota -> 201
    const pending2Res = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Sisa 2 Bulan',
        amount: 30000,
      }),
    });
    expect(pending2Res.status).toBe(201);

    // Approve 10 months, then manually mark 2027-04 so only 1 unpaid month remains -> approving 2-month pending2 returns 409
    const approve1 = await app.request(
      `/api/finance/transactions/${pending1Id}/approve`,
      { method: 'POST', headers: { Cookie: bendaharaCookie } }
    );
    expect(approve1.status).toBe(200);

    const [dimasRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));

    const markOneMore = await app.request('/api/finance/dues/toggle', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        assistant_id: dimasRow!.id,
        month_key: '2027-04',
        is_paid: true,
      }),
    });
    expect(markOneMore.status).toBe(200);

    const pending2Id = ((await pending2Res.json()) as { transaction: { id: string } })
      .transaction.id;
    const conflictApprove = await app.request(
      `/api/finance/transactions/${pending2Id}/approve`,
      { method: 'POST', headers: { Cookie: bendaharaCookie } }
    );
    expect(conflictApprove.status).toBe(409);

    // MCP create_finance_request rejects non-multiple Kas Asisten amount (using Koor with 12 unpaid months)
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const tokenRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ name: 'M13 MCP Test' }),
    });
    const { raw_token: koorToken } = (await tokenRes.json()) as {
      raw_token: string;
    };
    const mcpBadRes = await mcpRpc(app, koorToken, 'tools/call', {
      name: 'create_finance_request',
      arguments: {
        category: 'Kas Asisten',
        source_or_target: 'MCP Nominal Salah',
        amount: 17000,
      },
    });
    const mcpBadJson = (await mcpBadRes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(mcpBadJson.result.isError).toBe(true);
    expect(mcpBadJson.result.content[0]?.text).toContain('INVALID_DUES_AMOUNT');
  });

  it('Scenario 4: Settings tariff RBAC (settings.access ALLOWED vs Bendahara 403) and prospective mid-period tariff math', async () => {
    await seedAdminUser();
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
    });

    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');
    const adminCookie = await loginCookie(app, '1101210000', 'Password123!');
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    // Bendahara without settings.access -> 403 on GET & PATCH /api/finance/dues/period
    const benGet = await app.request('/api/finance/dues/period', {
      headers: { Cookie: bendaharaCookie },
    });
    expect(benGet.status).toBe(403);

    const benPatch = await app.request('/api/finance/dues/period', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({ period_key: '2026/2027', monthly_amount: 20000 }),
    });
    expect(benPatch.status).toBe(403);

    // Koor pays full 12 months at Rp 15.000; Dimas pays 1 month at Rp 15.000; Dimas also leaves 1 Pending @ 15.000
    const [koorRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));
    const [dimasRow] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));

    const allMonths = [
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
    ];
    await app.request('/api/finance/dues/bulk', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        updates: [
          ...allMonths.map((month_key) => ({
            assistant_id: koorRow!.id,
            month_key,
            is_paid: true,
          })),
          { assistant_id: dimasRow!.id, month_key: '2026-06', is_paid: true },
        ],
      }),
    });

    const staleReqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Tarif Lama 15rb',
        amount: 15000,
      }),
    });
    expect(staleReqRes.status).toBe(201);
    const staleTxId = ((await staleReqRes.json()) as { transaction: { id: string } })
      .transaction.id;

    // Admin updates tariff to Rp 20.000/month via /api/finance/dues/period
    const adminGet = await app.request('/api/finance/dues/period', {
      headers: { Cookie: adminCookie },
    });
    expect(adminGet.status).toBe(200);

    const updateTariffRes = await app.request('/api/finance/dues/period', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ period_key: '2026/2027', monthly_amount: 20000 }),
    });
    expect(updateTariffRes.status).toBe(200);

    // Check dues matrix math after mid-period increase:
    // - Koor (12/12 @ 15rb) remains paid_amount = 180.000 & remaining_amount = 0
    // - Dimas (1/12 @ 15rb, 11 unpaid @ 20rb) has paid_amount = 15.000 & remaining_amount = 220.000
    const matrixRes = await app.request('/api/finance/dues', {
      headers: { Cookie: bendaharaCookie },
    });
    const matrixJson = (await matrixRes.json()) as {
      rows: Array<{ nim: string; paid_amount: number; remaining_amount: number }>;
    };
    const koorDues = matrixJson.rows.find((r) => r.nim === '1101210001')!;
    const dimasDues = matrixJson.rows.find((r) => r.nim === '1101210105')!;
    expect(koorDues.paid_amount).toBe(180000);
    expect(koorDues.remaining_amount).toBe(0);
    expect(dimasDues.paid_amount).toBe(15000);
    expect(dimasDues.remaining_amount).toBe(220000);

    // Approving stale Pending 15rb request must return 409 TARIFF_MISMATCH
    const staleApproveRes = await app.request(
      `/api/finance/transactions/${staleTxId}/approve`,
      { method: 'POST', headers: { Cookie: bendaharaCookie } }
    );
    expect(staleApproveRes.status).toBe(409);

    // Reject stale request, resubmit with new tariff 20.000, and approve -> marks 2026-07 with amount = 20.000
    await app.request(`/api/finance/transactions/${staleTxId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({ rejection_note: 'Tarif iuran berubah menjadi Rp 20.000' }),
    });

    const resubmitRes = await app.request(
      `/api/finance/requests/${staleTxId}/resubmit`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({
          category: 'Kas Asisten',
          source_or_target: 'Tarif Baru 20rb',
          amount: 20000,
        }),
      }
    );
    expect(resubmitRes.status).toBe(200);

    const reApproveRes = await app.request(
      `/api/finance/transactions/${staleTxId}/approve`,
      { method: 'POST', headers: { Cookie: bendaharaCookie } }
    );
    expect(reApproveRes.status).toBe(200);
    const reApproveJson = (await reApproveRes.json()) as {
      marked_dues_months: string[];
    };
    expect(reApproveJson.marked_dues_months).toEqual(['2026-07']);

    const [julPayment] = await db
      .select()
      .from(assistantDuesPayments)
      .where(eq(assistantDuesPayments.transaction_id, staleTxId));
    expect(julPayment?.amount).toBe(20000);
  });
});
