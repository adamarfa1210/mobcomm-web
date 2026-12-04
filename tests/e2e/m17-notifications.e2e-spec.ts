import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import fs from 'node:fs/promises';
import os from 'node:os';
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
  assistants,
  calendarEvents,
  notifications,
  pushSubscriptions,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import { NotificationSchedulerService } from '../../apps/api/src/services/notification-scheduler.service.js';
import { NotificationService } from '../../apps/api/src/services/notification.service.js';
import {
  RealtimeEventBus,
  type RealtimeEventPayload,
} from '../../apps/api/src/services/realtime.service.js';
import {
  LocalDiskStorageAdapter,
  MediaStorageService,
} from '../../apps/api/src/services/storage.service.js';
import { WebPushService } from '../../apps/api/src/services/web-push.service.js';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error('Missing Set-Cookie header');
  }
  const match = setCookieHeader.match(/mobcomm_session=([^;]+)/);
  if (!match?.[1]) {
    throw new Error(`Invalid Set-Cookie header: ${setCookieHeader}`);
  }
  return `mobcomm_session=${match[1]}`;
}

function getJakartaTomorrowDate(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(tomorrow);
}

describe('M17 — Multi-Channel Notifications, Role Policies, User Preferences & Web Push (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let tempUploadDir: string;
  let rateLimiter: SlidingWindowRateLimiter;
  let mediaService: MediaStorageService;
  let jabatanMap: Map<string, string>;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
    tempUploadDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'mobcomm-m17-uploads-')
    );
    mediaService = new MediaStorageService(
      new LocalDiskStorageAdapter(tempUploadDir)
    );
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        push_subscriptions,
        notification_user_preferences,
        notification_role_policies,
        notifications,
        task_status_requests,
        proker_tasks,
        proker_members,
        proker_divisions,
        prokers,
        assistant_dues_payments,
        finance_transactions,
        news_articles,
        calendar_events,
        password_reset_requests,
        agent_tokens,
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
    rateLimiter = new SlidingWindowRateLimiter(30, 60_000);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true });
    }
  });

  async function loginCookie(
    app: ReturnType<typeof createApp>,
    nim: string,
    password: string
  ): Promise<{ cookie: string; userId: string }> {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim, password }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { user: { id: string } };
    return {
      cookie: extractCookie(res.headers.get('set-cookie')),
      userId: json.user.id,
    };
  }

  async function createCompletedAssistant(params: {
    nim: string;
    name: string;
    jabatanName: string;
  }): Promise<string> {
    const jabatanId = jabatanMap.get(params.jabatanName);
    if (!jabatanId) {
      throw new Error(`Missing jabatan ${params.jabatanName}`);
    }
    const passwordHash = await bcrypt.hash('Password123!', 10);
    const [inserted] = await db
      .insert(assistants)
      .values({
        nim: params.nim,
        password_hash: passwordHash,
        full_name: params.name,
        nickname: params.name.split(' ')[0] ?? params.name,
        assistant_code: params.nim.slice(-3).toUpperCase(),
        birth_date: '2003-01-01',
        jabatan_id: jabatanId,
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2023',
        whatsapp_number: '081200001111',
        instagram: `@${params.nim}`,
        status: 'Aktif',
        profile_completed: true,
      })
      .returning({ id: assistants.id });
    return inserted!.id;
  }

  it('Scenario 1: Happy path In-App notifications, targeted SSE, ownership guard & 401 anonymous', async () => {
    const realtimeBus = new RealtimeEventBus();
    const publishedEvents: RealtimeEventPayload[] = [];
    realtimeBus.subscribe((payload) => publishedEvents.push(payload));

    const app = createApp({ db, rateLimiter, mediaService, realtimeBus });

    const anonRes = await app.request('/api/notifications');
    expect(anonRes.status).toBe(401);

    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const bendahara = await loginCookie(app, '1101210088', 'Password123!');
    const kadiv = await loginCookie(app, '1101210105', 'Password123!');

    const reqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: kadiv.cookie,
      },
      body: JSON.stringify({
        category: 'Pengeluaran Lab',
        source_or_target: 'Beli Kabel SMA',
        amount: 75000,
        type: 'OUT',
        description: 'Kebutuhan lab',
      }),
    });
    expect(reqRes.status).toBe(201);

    const notifEvent = publishedEvents.find((e) =>
      e.topics.includes('notifications')
    );
    expect(notifEvent).toBeDefined();
    expect(notifEvent?.targetAssistantIds).toContain(bendahara.userId);
    expect(notifEvent?.targetAssistantIds).toContain(koor.userId);
    expect(notifEvent?.targetAssistantIds).not.toContain(kadiv.userId);

    const bendaharaNotifsRes = await app.request('/api/notifications', {
      headers: { Cookie: bendahara.cookie },
    });
    expect(bendaharaNotifsRes.status).toBe(200);
    const bendaharaNotifs = (await bendaharaNotifsRes.json()) as {
      items: Array<{ id: string; event_key: string; is_read: boolean }>;
      unread_count: number;
    };
    expect(bendaharaNotifs.unread_count).toBe(1);
    expect(bendaharaNotifs.items[0]?.event_key).toBe('finance.request_created');

    const kadivNotifsRes = await app.request('/api/notifications', {
      headers: { Cookie: kadiv.cookie },
    });
    const kadivNotifs = (await kadivNotifsRes.json()) as {
      unread_count: number;
    };
    expect(kadivNotifs.unread_count).toBe(0);

    const targetId = bendaharaNotifs.items[0]!.id;
    const forbiddenReadRes = await app.request(
      `/api/notifications/${targetId}/read`,
      {
        method: 'PATCH',
        headers: { Cookie: kadiv.cookie },
      }
    );
    expect(forbiddenReadRes.status).toBe(403);

    const readRes = await app.request(`/api/notifications/${targetId}/read`, {
      method: 'PATCH',
      headers: { Cookie: bendahara.cookie },
    });
    expect(readRes.status).toBe(200);

    const countAfter = await app.request('/api/notifications/unread-count', {
      headers: { Cookie: bendahara.cookie },
    });
    expect(((await countAfter.json()) as { unread_count: number }).unread_count).toBe(0);
  });

  it('Scenario 2: Differentiates notifications per Master Jabatan via /settings policy', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const bendahara = await loginCookie(app, '1101210088', 'Password123!');
    const kadiv = await loginCookie(app, '1101210105', 'Password123!');

    const bendaharaJabatanId = jabatanMap.get('Bendahara Lab')!;

    const putPolicyRes = await app.request(
      '/api/settings/notifications/policies',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: koor.cookie,
        },
        body: JSON.stringify({
          policies: [
            {
              scope_type: 'JABATAN',
              scope_key: bendaharaJabatanId,
              event_key: 'finance.request_created',
              in_app_enabled: false,
              push_enabled: false,
            },
          ],
        }),
      }
    );
    expect(putPolicyRes.status).toBe(200);

    await app.request('/api/finance/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: kadiv.cookie },
      body: JSON.stringify({
        category: 'Pengeluaran Lab',
        source_or_target: 'Adapter RF',
        amount: 50000,
        type: 'OUT',
      }),
    });

    const bendaharaCount = await app.request('/api/notifications/unread-count', {
      headers: { Cookie: bendahara.cookie },
    });
    const koorCount = await app.request('/api/notifications/unread-count', {
      headers: { Cookie: koor.cookie },
    });
    expect(((await bendaharaCount.json()) as { unread_count: number }).unread_count).toBe(0);
    expect(((await koorCount.json()) as { unread_count: number }).unread_count).toBe(1);
  });

  it('Scenario 3: Differentiates notifications per ProkerRole & respects division isolation', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    const staffId = await createCompletedAssistant({
      nim: '1101210991',
      name: 'Budi Staff',
      jabatanName: 'Staff Divisi',
    });

    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const kadiv = await loginCookie(app, '1101210105', 'Password123!');
    const staff = await loginCookie(app, '1101210991', 'Password123!');

    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        name: 'Workshop 5G M17',
        lead_assistant_id: koor.userId,
      }),
    });
    expect(slotRes.status).toBe(201);
    const prokerId = ((await slotRes.json()) as { proker: { id: string } }).proker.id;

    const setupRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        name: 'Workshop 5G M17',
        description: 'Testing M17 proker notifications',
        start_date: '2026-12-05',
        end_date: '2026-12-20',
        divisions: [
          { name: 'RnD IoT', color: '#2563EB' },
          { name: 'Logistik', color: '#15803D' },
        ],
        member_assistant_ids: [kadiv.userId, staffId],
      }),
    });
    expect(setupRes.status).toBe(200);
    const setupJson = (await setupRes.json()) as {
      divisions: Array<{ id: string; name: string }>;
    };
    const rndDivId = setupJson.divisions.find((d) => d.name === 'RnD IoT')!.id;
    const logDivId = setupJson.divisions.find((d) => d.name === 'Logistik')!.id;

    await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        assistant_id: kadiv.userId,
        proker_role: 'Kepala Divisi',
        proker_division_id: rndDivId,
      }),
    });
    await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        assistant_id: staffId,
        proker_role: 'Staff Divisi',
        proker_division_id: logDivId,
      }),
    });

    await app.request('/api/notifications/read-all', {
      method: 'PATCH',
      headers: { Cookie: kadiv.cookie },
    });
    await app.request('/api/notifications/read-all', {
      method: 'PATCH',
      headers: { Cookie: staff.cookie },
    });

    const taskRes = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        title: 'Siapkan Node 5G',
        target_division_id: rndDivId,
      }),
    });
    expect(taskRes.status).toBe(201);
    const taskId = ((await taskRes.json()) as { task: { id: string } }).task.id;

    const kadivList = (await (
      await app.request('/api/notifications?unread_only=true', {
        headers: { Cookie: kadiv.cookie },
      })
    ).json()) as { items: Array<{ event_key: string }> };
    const staffList = (await (
      await app.request('/api/notifications?unread_only=true', {
        headers: { Cookie: staff.cookie },
      })
    ).json()) as { items: Array<{ event_key: string }> };

    expect(kadivList.items.some((i) => i.event_key === 'proker.task_created')).toBe(true);
    expect(staffList.items.some((i) => i.event_key === 'proker.task_created')).toBe(false);

    await app.request('/api/settings/notifications/policies', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        policies: [
          {
            scope_type: 'PROKER_ROLE',
            scope_key: 'KEPALA_DIVISI',
            event_key: 'proker.progress_submitted',
            in_app_enabled: false,
            push_enabled: false,
          },
        ],
      }),
    });

    const rndStaffId = await createCompletedAssistant({
      nim: '1101210992',
      name: 'Rina Staff',
      jabatanName: 'Staff Divisi',
    });
    await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        assistant_id: rndStaffId,
        proker_role: 'Staff Divisi',
        proker_division_id: rndDivId,
      }),
    });
    const rndStaff = await loginCookie(app, '1101210992', 'Password123!');

    await app.request('/api/notifications/read-all', {
      method: 'PATCH',
      headers: { Cookie: koor.cookie },
    });
    await app.request('/api/notifications/read-all', {
      method: 'PATCH',
      headers: { Cookie: kadiv.cookie },
    });

    const progRes = await app.request(
      `/api/prokers/${prokerId}/tasks/${taskId}/progress-requests`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: rndStaff.cookie },
        body: JSON.stringify({
          target_status: 'Done',
          progress_description: 'Sudah selesai dipasang dan diuji',
        }),
      }
    );
    expect(progRes.status).toBe(201);

    const koorProgNotifs = (await (
      await app.request('/api/notifications?unread_only=true', {
        headers: { Cookie: koor.cookie },
      })
    ).json()) as { items: Array<{ event_key: string }> };
    const kadivProgNotifs = (await (
      await app.request('/api/notifications?unread_only=true', {
        headers: { Cookie: kadiv.cookie },
      })
    ).json()) as { items: Array<{ event_key: string }> };

    expect(
      koorProgNotifs.items.some((i) => i.event_key === 'proker.progress_submitted')
    ).toBe(true);
    expect(
      kadivProgNotifs.items.some((i) => i.event_key === 'proker.progress_submitted')
    ).toBe(false);
  });

  it('Scenario 4: Enforces per-account preferences and notifikasi.manage_self RBAC lock', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    await createCompletedAssistant({
      nim: '1101210993',
      name: 'Siti Staff',
      jabatanName: 'Staff Divisi',
    });

    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const staff = await loginCookie(app, '1101210993', 'Password123!');
    const staffJabatanId = jabatanMap.get('Staff Divisi')!;

    const forbiddenEventRes = await app.request('/api/notifications/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: staff.cookie },
      body: JSON.stringify({
        preferences: [
          {
            event_key: 'finance.request_created',
            in_app_enabled: false,
            push_enabled: false,
          },
        ],
      }),
    });
    expect(forbiddenEventRes.status).toBe(403);

    const prefOk = await app.request('/api/notifications/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: staff.cookie },
      body: JSON.stringify({
        preferences: [
          {
            event_key: 'news.internal_published',
            in_app_enabled: false,
            push_enabled: false,
          },
        ],
      }),
    });
    expect(prefOk.status).toBe(200);

    const bendahara = await loginCookie(app, '1101210088', 'Password123!');
    const newsRes = await app.request('/api/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        title: 'Pengumuman Jadwal Lab Baru',
        category: 'Pengumuman',
        content: 'Jadwal piket dan riset lab minggu ini telah dirilis.',
        target_audience: 'INTERNAL',
        is_featured: true,
        is_published: true,
      }),
    });
    expect(newsRes.status).toBe(201);

    const staffUnread = (await (
      await app.request('/api/notifications/unread-count', {
        headers: { Cookie: staff.cookie },
      })
    ).json()) as { unread_count: number };
    const bendaharaUnread = (await (
      await app.request('/api/notifications/unread-count', {
        headers: { Cookie: bendahara.cookie },
      })
    ).json()) as { unread_count: number };
    expect(staffUnread.unread_count).toBe(0);
    expect(bendaharaUnread.unread_count).toBe(1);

    const lockRes = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        jabatan_id: staffJabatanId,
        rule_key: 'notifikasi.manage_self',
        access_level: 'DENIED',
      }),
    });
    expect(lockRes.status).toBe(200);

    const lockedAttempt = await app.request('/api/notifications/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: staff.cookie },
      body: JSON.stringify({
        preferences: [
          {
            event_key: 'news.internal_published',
            in_app_enabled: true,
            push_enabled: true,
          },
        ],
      }),
    });
    expect(lockedAttempt.status).toBe(403);
  });

  it('Scenario 5: Enforces notifikasi.settings RBAC and validation on /settings/notifications/policies', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const bendahara = await loginCookie(app, '1101210088', 'Password123!');

    const forbiddenGet = await app.request('/api/settings/notifications/policies', {
      headers: { Cookie: bendahara.cookie },
    });
    expect(forbiddenGet.status).toBe(403);

    const forbiddenPut = await app.request('/api/settings/notifications/policies', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendahara.cookie },
      body: JSON.stringify({
        policies: [
          {
            scope_type: 'PROKER_ROLE',
            scope_key: 'INTI',
            event_key: 'proker.task_created',
            in_app_enabled: false,
            push_enabled: false,
          },
        ],
      }),
    });
    expect(forbiddenPut.status).toBe(403);

    const badScope = await app.request('/api/settings/notifications/policies', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        policies: [
          {
            scope_type: 'JABATAN',
            scope_key: jabatanMap.get('Koordinator Lab')!,
            event_key: 'proker.task_created',
            in_app_enabled: false,
            push_enabled: false,
          },
        ],
      }),
    });
    expect(badScope.status).toBe(400);
  });

  it('Scenario 6: Password reset notifications never leak temporary password (ADR-024)', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const bendahara = await loginCookie(app, '1101210088', 'Password123!');

    const forgotRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210105',
        reason: 'Lupa password saat ganti perangkat',
      }),
    });
    expect(forgotRes.status).toBe(201);
    const reqId = ((await forgotRes.json()) as { request: { id: string } }).request.id;

    const koorNotifs = (await (
      await app.request('/api/notifications?unread_only=true', {
        headers: { Cookie: koor.cookie },
      })
    ).json()) as { items: Array<{ event_key: string }> };
    const bendaharaNotifs = (await (
      await app.request('/api/notifications?unread_only=true', {
        headers: { Cookie: bendahara.cookie },
      })
    ).json()) as { items: Array<{ event_key: string }> };

    expect(
      koorNotifs.items.some((i) => i.event_key === 'reset_pw.request_created')
    ).toBe(true);
    expect(
      bendaharaNotifs.items.some(
        (i) => i.event_key === 'reset_pw.request_created'
      )
    ).toBe(false);

    const approveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koor.cookie },
    });
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as {
      temporary_password: string;
    };
    expect(approveJson.temporary_password).toMatch(/^Mob-/);

    const allNotifRows = await db.select().from(notifications);
    for (const row of allNotifRows) {
      expect(row.title).not.toContain(approveJson.temporary_password);
      expect(row.body).not.toContain(approveJson.temporary_password);
      expect(JSON.stringify(row.metadata)).not.toContain(
        approveJson.temporary_password
      );
    }
  });

  it('Scenario 7: Scheduler reminders (1.7 task deadline & 4.2 calendar event) are idempotent via dedupe_key', async () => {
    const realtimeBus = new RealtimeEventBus();
    const notificationService = new NotificationService(db, realtimeBus);
    const scheduler = new NotificationSchedulerService(db, notificationService);
    const app = createApp({
      db,
      rateLimiter,
      mediaService,
      realtimeBus,
      notificationService,
    });

    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const tomorrow = getJakartaTomorrowDate();

    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        name: 'Proker Reminder M17',
        lead_assistant_id: koor.userId,
      }),
    });
    const prokerId = ((await slotRes.json()) as { proker: { id: string } }).proker.id;
    const setupRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        name: 'Proker Reminder M17',
        description: 'Reminder test',
        start_date: tomorrow,
        end_date: tomorrow,
        divisions: [{ name: 'Acara', color: '#2563EB' }],
        member_assistant_ids: [],
      }),
    });
    const acaraDivId = (
      (await setupRes.json()) as { divisions: Array<{ id: string }> }
    ).divisions[0]!.id;

    await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        title: 'Finalisasi Rundown',
        target_division_id: acaraDivId,
        due_date: tomorrow,
      }),
    });

    await db.insert(calendarEvents).values({
      id: 'm17-cal-tomorrow',
      calendar_id: 'mobcomm-test@telkomuniversity.ac.id',
      title: 'Rapat Evaluasi Besok',
      start_date: tomorrow,
      end_date: tomorrow,
      category: 'Rapat Internal',
    });

    const firstRun = await scheduler.runDueReminders();
    expect(firstRun.taskRemindersDispatched).toBeGreaterThanOrEqual(1);
    expect(firstRun.calendarRemindersDispatched).toBeGreaterThanOrEqual(1);

    const secondRun = await scheduler.runDueReminders();
    expect(secondRun.taskRemindersDispatched).toBe(0);
    expect(secondRun.calendarRemindersDispatched).toBe(0);
  });

  it('Scenario 8: Push subscription ownership, validation 400, and 410 Gone auto-cleanup', async () => {
    const mockPushService = new WebPushService(db, async () => {
      const err = new Error('Subscription expired') as Error & {
        statusCode?: number;
      };
      err.statusCode = 410;
      throw err;
    });
    const app = createApp({
      db,
      rateLimiter,
      mediaService,
      webPushService: mockPushService,
    });

    const koor = await loginCookie(app, '1101210001', 'Password123!');
    const bendahara = await loginCookie(app, '1101210088', 'Password123!');

    const invalidSub = await app.request('/api/notifications/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        endpoint: 'ftp://invalid-endpoint',
        keys: { p256dh: 'short', auth: 'x' },
      }),
    });
    expect(invalidSub.status).toBe(400);

    const endpoint = 'https://fcm.googleapis.com/fcm/send/test-m17-sub-1';
    const okSub = await app.request('/api/notifications/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koor.cookie },
      body: JSON.stringify({
        endpoint,
        keys: {
          p256dh:
            'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
          auth: 'tBHItJI5svbpez7KI4CCXg',
        },
      }),
    });
    expect(okSub.status).toBe(201);

    const forbiddenDel = await app.request('/api/notifications/push/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Cookie: bendahara.cookie },
      body: JSON.stringify({ endpoint }),
    });
    expect(forbiddenDel.status).toBe(403);

    const testPushRes = await app.request('/api/notifications/push/test', {
      method: 'POST',
      headers: { Cookie: koor.cookie },
    });
    expect(testPushRes.status).toBe(200);
    const testPushJson = (await testPushRes.json()) as {
      sent: number;
      removed: number;
    };
    expect(testPushJson.removed).toBe(1);

    const remainingSubs = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));
    expect(remainingSubs.length).toBe(0);
  });
});
