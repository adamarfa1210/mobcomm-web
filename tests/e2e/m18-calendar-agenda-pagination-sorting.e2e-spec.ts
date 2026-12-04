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
  assistants,
  jabatanPermissions,
  prokerDivisions,
  prokerRolePermissions,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import { GoogleCalendarService } from '../../apps/api/src/services/calendar.service.js';
import {
  formatLocalDateKey,
  getMondayToSundayRange,
  isEventInDateRange,
  paginateItems,
  sortCalendarEventsFromToday,
  sortProkerTasksFromToday,
} from '../../apps/erp/src/lib/calendar-agenda.js';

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

function addDaysToDate(base: Date, deltaDays: number): string {
  const shifted = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + deltaDays
  );
  return formatLocalDateKey(shifted);
}

describe('M18 — Calendar & Proker Agenda Pagination, Sorting From Today & Weekly Filter E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let rateLimiter: SlidingWindowRateLimiter;
  let calendarService: GoogleCalendarService;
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
    jabatanMap = await seedDefaultRbacAndUsers(db);
    await applySchemaMigrations(db);
    rateLimiter = new SlidingWindowRateLimiter(50, 60_000);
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

  async function seedUser(params: {
    nim: string;
    fullName: string;
    jabatanName: string;
  }): Promise<string> {
    const hash = await bcrypt.hash('Password123!', 10);
    const jabatanId = jabatanMap.get(params.jabatanName);
    if (!jabatanId) {
      throw new Error(`Unknown jabatan: ${params.jabatanName}`);
    }
    const [inserted] = await db
      .insert(assistants)
      .values({
        nim: params.nim,
        password_hash: hash,
        full_name: params.fullName,
        jabatan_id: jabatanId,
        status: 'Aktif',
        profile_completed: true,
      })
      .returning();
    return inserted!.id;
  }

  it('Scenario 1: Kalender Lab (> 6 events across past/today/multi-day/this-week/far-future) sorts from today, keeps past as draft below, filters Mon-Sun, and paginates by 6', async () => {
    const app = createApp({ db, rateLimiter, calendarService });
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    const refDate = new Date(2026, 11, 4); // Jumat, 4 Des 2026 -> Senin 30 Nov s/d Minggu 6 Des
    const todayKey = formatLocalDateKey(refDate);
    const weekRange = getMondayToSundayRange(refDate);
    expect(weekRange).toEqual({
      startDateKey: '2026-11-30',
      endDateKey: '2026-12-06',
    });

    const payloads = [
      {
        title: 'M18 Past Awal Bulan',
        start_date: '2026-12-01',
        end_date: '2026-12-01',
      },
      {
        title: 'M18 Past Minggu Sebelumnya',
        start_date: '2026-11-25',
        end_date: '2026-11-25',
      },
      {
        title: 'M18 Multi-Hari Berlangsung',
        start_date: '2026-12-03',
        end_date: '2026-12-05',
      },
      {
        title: 'M18 Agenda Hari Ini',
        start_date: todayKey,
        end_date: todayKey,
      },
      {
        title: 'M18 Agenda Sabtu Minggu Ini',
        start_date: '2026-12-05',
        end_date: '2026-12-05',
      },
      {
        title: 'M18 Agenda Minggu Ini Akhir',
        start_date: '2026-12-06',
        end_date: '2026-12-06',
      },
      {
        title: 'M18 Agenda Minggu Depan',
        start_date: '2026-12-08',
        end_date: '2026-12-08',
      },
      {
        title: 'M18 Agenda Masa Depan Jauh',
        start_date: '2027-01-15',
        end_date: '2027-01-15',
      },
    ];

    for (const body of payloads) {
      const res = await app.request('/api/calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({
          ...body,
          category: 'Rapat Internal',
          location: 'Lab Mobcomm TULT 0604',
        }),
      });
      expect(res.status).toBe(201);
    }

    const listRes = await app.request('/api/calendar', {
      headers: { Cookie: koorCookie },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      events: Array<{
        id: string;
        title: string;
        start_date: string;
        end_date: string;
      }>;
    };

    const m18Events = listJson.events.filter((e) =>
      e.title.startsWith('M18 ')
    );
    expect(m18Events).toHaveLength(8);

    // Sorting semua agenda: mulai hari ini di atas, lampau sebagai draft di bawah
    const sortedAll = sortCalendarEventsFromToday(m18Events, todayKey);
    expect(sortedAll.slice(0, 6).map((x) => x.item.title)).toEqual([
      'M18 Multi-Hari Berlangsung',
      'M18 Agenda Hari Ini',
      'M18 Agenda Sabtu Minggu Ini',
      'M18 Agenda Minggu Ini Akhir',
      'M18 Agenda Minggu Depan',
      'M18 Agenda Masa Depan Jauh',
    ]);
    expect(sortedAll.slice(6).map((x) => [x.item.title, x.isPast])).toEqual([
      ['M18 Past Awal Bulan', true],
      ['M18 Past Minggu Sebelumnya', true],
    ]);

    // Pagination 6 per halaman
    const page1 = paginateItems(sortedAll, 1, 6);
    const page2 = paginateItems(sortedAll, 2, 6);
    expect(page1.totalPages).toBe(2);
    expect(page1.items).toHaveLength(6);
    expect(page2.items).toHaveLength(2);
    expect(page2.items.every((x) => x.isPast)).toBe(true);

    // Filter Minggu Ini (Senin 30 Nov s/d Minggu 6 Des) mengecualikan 25 Nov, 8 Des, 15 Jan
    const weeklyEvents = sortCalendarEventsFromToday(
      m18Events.filter((ev) =>
        isEventInDateRange(ev, weekRange.startDateKey, weekRange.endDateKey)
      ),
      todayKey
    );
    expect(weeklyEvents.map((x) => [x.item.title, x.isPast])).toEqual([
      ['M18 Multi-Hari Berlangsung', false],
      ['M18 Agenda Hari Ini', false],
      ['M18 Agenda Sabtu Minggu Ini', false],
      ['M18 Agenda Minggu Ini Akhir', false],
      ['M18 Past Awal Bulan', true],
    ]);
  });

  it('Scenario 2: Calendar Proker (> 4 tasks across past/today/future + division filter) sorts from today, keeps past as draft below, and paginates by 4', async () => {
    const app = createApp({ db, rateLimiter, calendarService });
    const adminId = await seedUser({
      nim: '1010180001',
      fullName: 'Admin M18',
      jabatanName: 'Admin',
    });
    const staffId = await seedUser({
      nim: '1010180002',
      fullName: 'Staff M18',
      jabatanName: 'Staff Divisi',
    });
    const [koorUser] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));
    const koorId = koorUser!.id;
    expect(adminId).toBeTruthy();

    const adminCookie = await loginCookie(app, '1010180001', 'Password123!');
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Oprec M18 Calendar',
        lead_assistant_id: koorId,
      }),
    });
    expect(slotRes.status).toBe(201);
    const prokerId = ((await slotRes.json()) as { proker: { id: string } }).proker
      .id;

    const setupRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Oprec M18 Calendar',
        description: 'Uji pagination 4 dan sorting proker',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        divisions: [
          { name: 'PDD', color: '#2563EB' },
          { name: 'Acara', color: '#D97706' },
        ],
        member_assistant_ids: [staffId],
      }),
    });
    expect(setupRes.status).toBe(200);

    const divs = await db
      .select()
      .from(prokerDivisions)
      .where(eq(prokerDivisions.proker_id, prokerId));
    const divPdd = divs.find((d) => d.name === 'PDD')!;
    const divAcara = divs.find((d) => d.name === 'Acara')!;

    await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        assistant_id: staffId,
        proker_role: 'Staff Divisi',
        proker_division_id: divPdd.id,
      }),
    });

    const todayDate = new Date(2026, 11, 4);
    const todayKey = formatLocalDateKey(todayDate);

    const taskSpecs = [
      { title: 'Task Past 1 Des', due_date: '2026-12-01', divId: divAcara.id },
      { title: 'Task Past 3 Des', due_date: '2026-12-03', divId: divPdd.id },
      { title: 'Task Hari Ini 4 Des', due_date: todayKey, divId: divPdd.id },
      {
        title: 'Task Besok 5 Des',
        due_date: addDaysToDate(todayDate, 1),
        divId: divAcara.id,
      },
      {
        title: 'Task Semua Divisi 7 Des',
        due_date: addDaysToDate(todayDate, 3),
        divId: 'ALL_DIVISIONS',
      },
      {
        title: 'Task Minggu Depan 12 Des',
        due_date: '2026-12-12',
        divId: divPdd.id,
      },
    ];

    for (const spec of taskSpecs) {
      const taskRes = await app.request(`/api/prokers/${prokerId}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({
          title: spec.title,
          target_division_id: spec.divId,
          due_date: spec.due_date,
        }),
      });
      expect(taskRes.status).toBe(201);
    }

    const detailRes = await app.request(`/api/prokers/${prokerId}`, {
      headers: { Cookie: koorCookie },
    });
    expect(detailRes.status).toBe(200);
    const detailJson = (await detailRes.json()) as {
      calendar_tasks: Array<{
        id: string;
        title: string;
        due_date: string | null;
        status: string;
        target_division_id: string | null;
        is_all_divisions?: boolean;
      }>;
    };

    expect(detailJson.calendar_tasks).toHaveLength(6);

    const sortedTasks = sortProkerTasksFromToday(
      detailJson.calendar_tasks,
      todayKey
    );
    expect(sortedTasks.map((t) => [t.item.title, t.isPast])).toEqual([
      ['Task Hari Ini 4 Des', false],
      ['Task Besok 5 Des', false],
      ['Task Semua Divisi 7 Des', false],
      ['Task Minggu Depan 12 Des', false],
      ['Task Past 3 Des', true],
      ['Task Past 1 Des', true],
    ]);

    // Pagination 4 task per halaman
    const page1 = paginateItems(sortedTasks, 1, 4);
    const page2 = paginateItems(sortedTasks, 2, 4);
    expect(page1.totalPages).toBe(2);
    expect(page1.items.map((x) => x.item.title)).toEqual([
      'Task Hari Ini 4 Des',
      'Task Besok 5 Des',
      'Task Semua Divisi 7 Des',
      'Task Minggu Depan 12 Des',
    ]);
    expect(page2.items.map((x) => [x.item.title, x.isPast])).toEqual([
      ['Task Past 3 Des', true],
      ['Task Past 1 Des', true],
    ]);
  });

  it('Scenario 3: RBAC (401 unauthenticated, 403 HIDDEN kalender.lab, proker.calendar.visibility & proker.calendar.manage)', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    // 401 unauthenticated
    expect((await app.request('/api/calendar')).status).toBe(401);

    const staffId = await seedUser({
      nim: '1010180003',
      fullName: 'Staff Hidden Calendar',
      jabatanName: 'Staff Divisi',
    });
    const staffCookie = await loginCookie(app, '1010180003', 'Password123!');
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    // Ubah kalender.lab Staff Divisi menjadi HIDDEN -> 403 Forbidden
    const staffJabatanId = jabatanMap.get('Staff Divisi')!;
    await db
      .update(jabatanPermissions)
      .set({ access_level: 'HIDDEN' })
      .where(
        sql`${jabatanPermissions.jabatan_id} = ${staffJabatanId} AND ${jabatanPermissions.rule_key} = 'kalender.lab'`
      );

    const hiddenCalRes = await app.request('/api/calendar', {
      headers: { Cookie: staffCookie },
    });
    expect(hiddenCalRes.status).toBe(403);

    // Setup proker untuk uji RBAC Proker Calendar
    const adminId = await seedUser({
      nim: '1010180004',
      fullName: 'Admin M18 RBAC',
      jabatanName: 'Admin',
    });
    expect(adminId).toBeTruthy();
    const adminCookie = await loginCookie(app, '1010180004', 'Password123!');
    const [koorUser] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));

    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Proker RBAC Calendar M18',
        lead_assistant_id: koorUser!.id,
      }),
    });
    const prokerId = ((await slotRes.json()) as { proker: { id: string } }).proker
      .id;

    const setupRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker RBAC Calendar M18',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        divisions: [
          { name: 'Div A', color: '#2563EB' },
          { name: 'Div B', color: '#16A34A' },
        ],
        member_assistant_ids: [staffId],
      }),
    });
    expect(setupRes.status).toBe(200);

    const divs = await db
      .select()
      .from(prokerDivisions)
      .where(eq(prokerDivisions.proker_id, prokerId));
    const divA = divs.find((d) => d.name === 'Div A')!;
    const divB = divs.find((d) => d.name === 'Div B')!;

    await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        assistant_id: staffId,
        proker_role: 'Staff Divisi',
        proker_division_id: divA.id,
      }),
    });

    const tARes = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Task Div A',
        target_division_id: divA.id,
        due_date: '2026-12-09',
      }),
    });
    const taskAId = ((await tARes.json()) as { task: { id: string } }).task.id;

    await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Task Div B',
        target_division_id: divB.id,
        due_date: '2026-12-10',
      }),
    });

    // Staff Divisi mencoba mengubah due-date -> 403 Forbidden
    const patchDueForbidden = await app.request(
      `/api/prokers/${prokerId}/tasks/${taskAId}/due-date`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
        body: JSON.stringify({ due_date: '2026-12-11' }),
      }
    );
    expect(patchDueForbidden.status).toBe(403);

    // Ubah proker.calendar.visibility untuk STAFF_DIVISI menjadi HIDDEN
    await db
      .update(prokerRolePermissions)
      .set({ access_level: 'HIDDEN' })
      .where(
        sql`${prokerRolePermissions.proker_role} = 'STAFF_DIVISI' AND ${prokerRolePermissions.rule_key} = 'proker.calendar.visibility'`
      );

    const staffProkerRes = await app.request(`/api/prokers/${prokerId}`, {
      headers: { Cookie: staffCookie },
    });
    expect(staffProkerRes.status).toBe(200);
    const staffProkerJson = (await staffProkerRes.json()) as {
      calendar_tasks: unknown[];
      current_member_access: { can_view_calendar: boolean };
    };
    expect(staffProkerJson.current_member_access.can_view_calendar).toBe(false);
    expect(staffProkerJson.calendar_tasks).toHaveLength(0);
  });

  it('Scenario 4: Validation errors (400) for invalid calendar dates/title and invalid task due_date', async () => {
    const app = createApp({ db, rateLimiter, calendarService });
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    const badTitleRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'AB',
        start_date: '2026-12-10',
        end_date: '2026-12-10',
      }),
    });
    expect(badTitleRes.status).toBe(400);

    const badDateRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Agenda Tanggal Kosong',
        start_date: '2026-12-12',
        end_date: '',
      }),
    });
    expect(badDateRes.status).toBe(400);

    // Create proker + task, lalu uji PATCH due-date invalid format -> 400
    const adminId = await seedUser({
      nim: '1010180005',
      fullName: 'Admin M18 Validation',
      jabatanName: 'Admin',
    });
    expect(adminId).toBeTruthy();
    const adminCookie = await loginCookie(app, '1010180005', 'Password123!');
    const [koorUser] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));

    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Proker Validasi M18',
        lead_assistant_id: koorUser!.id,
      }),
    });
    expect(slotRes.status).toBe(201);
    const prokerId = ((await slotRes.json()) as { proker: { id: string } }).proker
      .id;

    const setupValRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker Validasi M18',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        divisions: [{ name: 'Acara', color: '#2563EB' }],
      }),
    });
    expect(setupValRes.status).toBe(200);
    const divs = await db
      .select()
      .from(prokerDivisions)
      .where(eq(prokerDivisions.proker_id, prokerId));
    const taskRes = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Task Validasi Tanggal',
        target_division_id: divs[0]!.id,
        due_date: '2026-12-10',
      }),
    });
    const taskId = ((await taskRes.json()) as { task: { id: string } }).task.id;

    const badDueDateRes = await app.request(
      `/api/prokers/${prokerId}/tasks/${taskId}/due-date`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({ due_date: 'not-a-date' }),
      }
    );
    expect(badDueDateRes.status).toBe(400);
  });
});
