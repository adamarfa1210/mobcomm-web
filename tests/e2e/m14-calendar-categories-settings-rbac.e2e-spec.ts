import { asc, eq, sql } from 'drizzle-orm';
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
  calendarCategories,
  calendarEvents,
  jabatanPositions,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import { GoogleCalendarService } from '../../apps/api/src/services/calendar.service.js';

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

describe('M14 — Calendar Categories in Settings, Per-Category Color & RBAC kalender.kategori (Real PostgreSQL)', () => {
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
        calendar_categories,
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
    rateLimiter = new SlidingWindowRateLimiter(30, 60_000);
    calendarService = new GoogleCalendarService(db);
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

  it('Scenario 1: Default 4 seeded categories, GET /api/calendar payload, 401/403 RBAC enforcement, and dynamic kalender.kategori grant', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const kadivCookie = await loginCookie(app, '1101210105', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    // Unauthenticated requests -> 401
    expect((await app.request('/api/calendar/categories')).status).toBe(401);
    expect(
      (
        await app.request('/api/calendar/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Test', color: 'blue' }),
        })
      ).status
    ).toBe(401);

    // Seeded categories returned in GET /api/calendar & GET /api/calendar/categories
    const calRes = await app.request('/api/calendar', {
      headers: { Cookie: kadivCookie },
    });
    expect(calRes.status).toBe(200);
    const calJson = (await calRes.json()) as {
      categories: Array<{ id: string; name: string; color: string; sort_order: number }>;
    };
    expect(calJson.categories.map((c) => c.name)).toEqual([
      'Rapat Internal',
      'Tech Talk',
      'Training',
      'Maintenance',
    ]);
    expect(calJson.categories.map((c) => c.color)).toEqual([
      'blue',
      'amber',
      'purple',
      'green',
    ]);

    const firstCategory = calJson.categories[0]!;
    const allIds = calJson.categories.map((c) => c.id);

    // Bendahara & Kepala Divisi default kalender.kategori = DENIED -> 403 on mutations
    for (const deniedCookie of [bendaharaCookie, kadivCookie]) {
      expect(
        (
          await app.request('/api/calendar/categories', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: deniedCookie },
            body: JSON.stringify({ name: 'Rapat Divisi', color: 'teal' }),
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request(`/api/calendar/categories/${firstCategory.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: deniedCookie },
            body: JSON.stringify({ name: 'Renamed', color: 'red' }),
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request('/api/calendar/categories/reorder', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: deniedCookie },
            body: JSON.stringify({ ordered_ids: [...allIds].reverse() }),
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request(`/api/calendar/categories/${firstCategory.id}`, {
            method: 'DELETE',
            headers: { Cookie: deniedCookie },
          })
        ).status
      ).toBe(403);
    }

    // Dynamic RBAC: Koordinator Lab grants kalender.kategori = ALLOWED to Kepala Divisi
    const [kadivJabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, 'Kepala Divisi'));
    expect(kadivJabatan).toBeTruthy();

    const grantRes = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        jabatan_id: kadivJabatan!.id,
        rule_key: 'kalender.kategori',
        access_level: 'ALLOWED',
      }),
    });
    expect(grantRes.status).toBe(200);

    // Now Kepala Divisi can create a category
    const kadivCreateRes = await app.request('/api/calendar/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: kadivCookie },
      body: JSON.stringify({ name: 'Riset Rutin', color: 'teal' }),
    });
    expect(kadivCreateRes.status).toBe(201);
    const createdJson = (await kadivCreateRes.json()) as {
      category: { id: string; name: string; color: string; sort_order: number };
    };
    expect(createdJson.category.name).toBe('Riset Rutin');
    expect(createdJson.category.color).toBe('teal');
    expect(createdJson.category.sort_order).toBe(5);
  });

  it('Scenario 2: Validation (400), case-insensitive duplicate conflict (409), and missing ID (404)', async () => {
    const app = createApp({ db, rateLimiter, calendarService });
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    // Invalid name / invalid color -> 400
    expect(
      (
        await app.request('/api/calendar/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
          body: JSON.stringify({ name: 'A', color: 'blue' }),
        })
      ).status
    ).toBe(400);

    expect(
      (
        await app.request('/api/calendar/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
          body: JSON.stringify({ name: 'Valid Name', color: 'neon' }),
        })
      ).status
    ).toBe(400);

    // Duplicate name (case-insensitive) -> 409
    expect(
      (
        await app.request('/api/calendar/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
          body: JSON.stringify({ name: '  tech talk ', color: 'blue' }),
        })
      ).status
    ).toBe(409);

    // Invalid UUID -> 400
    expect(
      (
        await app.request('/api/calendar/categories/not-a-uuid', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
          body: JSON.stringify({ name: 'Baru', color: 'blue' }),
        })
      ).status
    ).toBe(400);

    // Not found -> 404
    const missingId = '00000000-0000-0000-0000-000000000000';
    expect(
      (
        await app.request(`/api/calendar/categories/${missingId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
          body: JSON.stringify({ name: 'Baru', color: 'blue' }),
        })
      ).status
    ).toBe(404);
    expect(
      (
        await app.request(`/api/calendar/categories/${missingId}`, {
          method: 'DELETE',
          headers: { Cookie: koorCookie },
        })
      ).status
    ).toBe(404);

    // Reorder duplicate or unknown ID -> 400
    expect(
      (
        await app.request('/api/calendar/categories/reorder', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
          body: JSON.stringify({ ordered_ids: [missingId] }),
        })
      ).status
    ).toBe(400);
  });

  it('Scenario 3: Rename syncs existing events, reorder persists, Opsi A delete keeps historical events intact, and migration stays idempotent', async () => {
    const app = createApp({ db, rateLimiter, calendarService });
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    // Create custom category
    const createCatRes = await app.request('/api/calendar/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ name: 'Oprec Asisten', color: 'pink' }),
    });
    expect(createCatRes.status).toBe(201);
    const oprecCat = (
      (await createCatRes.json()) as {
        category: { id: string; name: string; color: string };
      }
    ).category;

    // Create event using this category
    const createEvtRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Seleksi Tahap 1 Oprec',
        category: 'Oprec Asisten',
        start_date: '2026-12-20',
        end_date: '2026-12-20',
        location: 'Lab Mobcomm TULT 0604',
      }),
    });
    expect(createEvtRes.status).toBe(201);
    const createdEvt = (
      (await createEvtRes.json()) as {
        event: { id: string; category: string };
      }
    ).event;

    // Rename category & change color -> existing event's category is updated to match
    const patchCatRes = await app.request(
      `/api/calendar/categories/${oprecCat.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({ name: 'Open Recruitment', color: 'red' }),
      }
    );
    expect(patchCatRes.status).toBe(200);

    const [evtAfterRename] = await db
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.id, createdEvt.id));
    expect(evtAfterRename?.category).toBe('Open Recruitment');

    // Reorder categories so Open Recruitment is first
    const allCats = await db
      .select()
      .from(calendarCategories)
      .orderBy(asc(calendarCategories.sort_order));
    const reorderedIds = [
      oprecCat.id,
      ...allCats.filter((c) => c.id !== oprecCat.id).map((c) => c.id),
    ];

    const reorderRes = await app.request('/api/calendar/categories/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ ordered_ids: reorderedIds }),
    });
    expect(reorderRes.status).toBe(200);
    const reorderJson = (await reorderRes.json()) as {
      categories: Array<{ id: string; name: string; sort_order: number }>;
    };
    expect(reorderJson.categories[0]?.id).toBe(oprecCat.id);
    expect(reorderJson.categories[0]?.sort_order).toBe(1);

    // Delete category (Opsi A): allowed even though event uses it; historical event remains intact and editable
    const deleteCatRes = await app.request(
      `/api/calendar/categories/${oprecCat.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(deleteCatRes.status).toBe(200);

    const afterDeleteCalRes = await app.request('/api/calendar', {
      headers: { Cookie: koorCookie },
    });
    expect(afterDeleteCalRes.status).toBe(200);
    const afterDeleteJson = (await afterDeleteCalRes.json()) as {
      categories: Array<{ id: string; name: string }>;
      events: Array<{ id: string; title: string; category: string }>;
    };
    expect(
      afterDeleteJson.categories.some((c) => c.id === oprecCat.id)
    ).toBe(false);
    const historicalEvt = afterDeleteJson.events.find(
      (e) => e.id === createdEvt.id
    );
    expect(historicalEvt?.category).toBe('Open Recruitment');

    // Editing the historical event still works without error
    const editHistoricalEvtRes = await app.request(
      `/api/calendar/${createdEvt.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({
          title: 'Seleksi Tahap 1 Oprec (Updated)',
          category: 'Open Recruitment',
          start_date: '2026-12-21',
          end_date: '2026-12-21',
        }),
      }
    );
    expect(editHistoricalEvtRes.status).toBe(200);

    // Delete one of the default categories and confirm re-running applySchemaMigrations does NOT resurrect it
    const techTalk = afterDeleteJson.categories.find(
      (c) => c.name === 'Tech Talk'
    );
    expect(techTalk).toBeTruthy();
    const deleteTechTalkRes = await app.request(
      `/api/calendar/categories/${techTalk!.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(deleteTechTalkRes.status).toBe(200);

    await applySchemaMigrations(db);
    const catsAfterMigrate = await db
      .select()
      .from(calendarCategories)
      .orderBy(asc(calendarCategories.sort_order));
    expect(catsAfterMigrate.some((c) => c.name === 'Tech Talk')).toBe(false);
    expect(catsAfterMigrate).toHaveLength(3);
  });
});
