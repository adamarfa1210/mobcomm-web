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
import { assistants } from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import {
  GoogleCalendarService,
  HybridGoogleCalendarAdapter,
} from '../../apps/api/src/services/calendar.service.js';

function extractCookieToken(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error('Missing Set-Cookie header');
  }
  const match = setCookieHeader.match(/mobcomm_session=([^;]+)/);
  if (!match?.[1]) {
    throw new Error(`Invalid Set-Cookie header: ${setCookieHeader}`);
  }
  return match[1];
}

describe('M5 — Dashboard Utama & Final Integration E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let rateLimiter: SlidingWindowRateLimiter;
  let calendarService: GoogleCalendarService;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        calendar_events,
        cms_items,
        cms_sections,
        news_articles,
        system_settings,
        task_status_requests,
        proker_tasks,
        proker_members,
        proker_divisions,
        prokers,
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
    await seedDefaultRbacAndUsers(db);
    rateLimiter = new SlidingWindowRateLimiter(15, 60_000);
    calendarService = new GoogleCalendarService(
      db,
      new HybridGoogleCalendarAdapter()
    );
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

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
    expect(res.status).toBe(200);
    return `mobcomm_session=${extractCookieToken(res.headers.get('set-cookie'))}`;
  }

  it('Scenario 1: GET /api/dashboard enforces auth (401) and onboarding lock (403)', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    const unauthRes = await app.request('/api/dashboard');
    expect(unauthRes.status).toBe(401);

    // Onboarding user (1101210112, Password == NIM) gets 403 ONBOARDING_REQUIRED
    const onbCookie = await loginCookie(app, '1101210112', '1101210112');
    const onbRes = await app.request('/api/dashboard', {
      headers: { Cookie: onbCookie },
    });
    expect(onbRes.status).toBe(403);
  });

  it('Scenario 2: GET /api/dashboard aggregates Approved cash balance, pending queues (Kas | Reset PW | Proker), and hides PAUSED Prokers (ADR-010)', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    const dimasRows = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));
    const dimasId = dimasRows[0]!.id;

    // 1. Record 1 Approved Cash IN (Rp 1.000.000) and 1 Pending Cash Request (Rp 400.000)
    await app.request('/api/finance/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        type: 'IN',
        category: 'Kas Asisten',
        source_or_target: 'Kas Awal Periode',
        amount: 1000000,
        status: 'Approved',
      }),
    });

    await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        category: 'Pengeluaran Lab',
        source_or_target: 'Beli Konektor BNC',
        amount: 400000,
      }),
    });

    // 2. Create 2 Prokers: Proker A (BERJALAN) and Proker B (BERJALAN -> then PAUSED)
    const slotARes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker Aktif A — Riset OpenRAN',
        lead_assistant_id: dimasId,
      }),
    });
    const prokerAId = (
      (await slotARes.json()) as { proker: { id: string } }
    ).proker.id;

    const setupARes = await app.request(`/api/prokers/${prokerAId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        name: 'Proker Aktif A — Riset OpenRAN',
        start_date: '2026-11-01',
        end_date: '2026-12-30',
        divisions: [{ name: 'Divisi Teknis', color: '#15803D' }],
        member_assistant_ids: [],
      }),
    });
    const divAId = (
      (await setupARes.json()) as { divisions: Array<{ id: string }> }
    ).divisions[0]!.id;

    await app.request(`/api/prokers/${prokerAId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Task Proker A1',
        target_division_id: divAId,
        status: 'Done',
      }),
    });

    const slotBRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker B — Akan Di-Pause',
        lead_assistant_id: dimasId,
      }),
    });
    const prokerBId = (
      (await slotBRes.json()) as { proker: { id: string } }
    ).proker.id;

    const setupBRes = await app.request(`/api/prokers/${prokerBId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        name: 'Proker B — Akan Di-Pause',
        start_date: '2026-11-01',
        end_date: '2026-12-30',
        divisions: [{ name: 'Divisi Acara', color: '#2563EB' }],
        member_assistant_ids: [],
      }),
    });
    const divBId = (
      (await setupBRes.json()) as { divisions: Array<{ id: string }> }
    ).divisions[0]!.id;

    await app.request(`/api/prokers/${prokerBId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Task Proker B1',
        target_division_id: divBId,
        status: 'Pending',
      }),
    });

    // While both Proker A and Proker B are BERJALAN, Dashboard shows 2 active prokers
    const dashBeforeRes = await app.request('/api/dashboard?range=SEMESTER', {
      headers: { Cookie: koorCookie },
    });
    expect(dashBeforeRes.status).toBe(200);
    const dashBefore = (await dashBeforeRes.json()) as {
      kpis: {
        active_assistants_count: number;
        approved_cash_balance: number;
        active_prokers_count: number;
        pending_queues: {
          finance_pending_count: number;
          total_pending_count: number;
        };
      };
      active_prokers: Array<{ id: string; name: string; percentage: number }>;
      upcoming_events: unknown[];
    };
    expect(dashBefore.kpis.approved_cash_balance).toBe(1000000);
    expect(dashBefore.kpis.pending_queues.finance_pending_count).toBe(1);
    expect(dashBefore.kpis.active_prokers_count).toBe(2);
    expect(dashBefore.active_prokers).toHaveLength(2);
    expect(dashBefore.upcoming_events.length).toBeGreaterThan(0);

    // BUG-011: Dimas (kas.asisten = HIDDEN, reset_pw.acc = DENIED) must NOT see finance metrics or reset pending count on dashboard
    const dimasDashRes = await app.request('/api/dashboard?range=SEMESTER', {
      headers: { Cookie: dimasCookie },
    });
    expect(dimasDashRes.status).toBe(200);
    const dimasDash = (await dimasDashRes.json()) as {
      kpis: {
        approved_cash_balance: number;
        approved_kas_asisten: number;
        surplus_amount: number;
        pending_queues: {
          finance_pending_count: number;
          reset_password_pending_count: number;
        };
      };
      monthly_cashflow: unknown[];
    };
    expect(dimasDash.kpis.approved_cash_balance).toBe(0);
    expect(dimasDash.kpis.approved_kas_asisten).toBe(0);
    expect(dimasDash.kpis.surplus_amount).toBe(0);
    expect(dimasDash.kpis.pending_queues.finance_pending_count).toBe(0);
    expect(dimasDash.kpis.pending_queues.reset_password_pending_count).toBe(0);
    expect(dimasDash.monthly_cashflow).toHaveLength(0);

    // Pause Proker B -> must immediately disappear from Dashboard Utama (/)!
    const pauseBRes = await app.request(
      `/api/prokers/${prokerBId}/settings/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({ status: 'PAUSED' }),
      }
    );
    expect(pauseBRes.status).toBe(200);

    const dashAfterRes = await app.request('/api/dashboard', {
      headers: { Cookie: koorCookie },
    });
    expect(dashAfterRes.status).toBe(200);
    const dashAfter = (await dashAfterRes.json()) as {
      kpis: { active_prokers_count: number };
      active_prokers: Array<{ id: string; name: string; percentage: number }>;
    };
    expect(dashAfter.kpis.active_prokers_count).toBe(1);
    expect(dashAfter.active_prokers).toHaveLength(1);
    expect(dashAfter.active_prokers[0]?.id).toBe(prokerAId);
    expect(dashAfter.active_prokers[0]?.percentage).toBe(100);
  });

  it('Scenario 3: GET /api/events enforces auth (401) and streams real-time invalidation events on DB mutations', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    const unauthSse = await app.request('/api/events');
    expect(unauthSse.status).toBe(401);

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const abortController = new AbortController();

    const sseRes = await app.request('/api/events', {
      headers: { Cookie: koorCookie },
      signal: abortController.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    async function readUntil(substring: string): Promise<string> {
      const deadline = Date.now() + 4000;
      while (!buffer.includes(substring)) {
        if (Date.now() > deadline) {
          throw new Error(
            `Timed out waiting for SSE chunk containing "${substring}". Received: ${buffer}`
          );
        }
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
      }
      return buffer;
    }

    try {
      await readUntil('event: connected');

      const createNewsRes = await app.request('/api/news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({
          title: 'Realtime SSE Verification Article',
          category: 'Pengumuman',
          content: 'Verifikasi push invalidasi SSE setelah mutasi PostgreSQL.',
          target_audience: 'INTERNAL',
          is_featured: false,
          is_published: true,
        }),
      });
      expect(createNewsRes.status).toBe(201);
      const createdNews = (await createNewsRes.json()) as {
        article: { id: string };
      };

      const fullStream = await readUntil('event: invalidate');
      expect(fullStream).toContain('"news"');
      expect(fullStream).toContain('"dashboard"');

      const delRes = await app.request(`/api/news/${createdNews.article.id}`, {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      });
      expect(delRes.status).toBe(200);
    } finally {
      abortController.abort();
      await reader.cancel().catch(() => null);
    }
  });
});
