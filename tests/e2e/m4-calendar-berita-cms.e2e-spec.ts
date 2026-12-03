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
import { newsArticles, systemSettings } from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import {
  GoogleCalendarService,
  GOOGLE_CALENDAR_SETTING_KEY,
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

describe('M4 — Google Calendar, Berita & Profile CMS E2E (Real PostgreSQL)', () => {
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

  it('Scenario 1 (M4a): Google Calendar API adapter CRUD + RBAC (403 for VIEW_ONLY) + encrypted system_settings calendar ID swap', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    // Koordinator Lab (1101210001) has kalender.lab = CRUD and settings.integrasi = ALLOWED
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    // Kepala Divisi (1101210105, Dimas) has kalender.lab = VIEW_ONLY and settings.integrasi = DENIED
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    // Both can read GET /api/calendar
    const listRes = await app.request('/api/calendar', {
      headers: { Cookie: dimasCookie },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      events: Array<{ id: string; title: string }>;
      calendar_config: { calendar_id: string };
    };
    expect(listJson.events.length).toBeGreaterThanOrEqual(3);

    // VIEW_ONLY user (Dimas) attempting POST /api/calendar -> 403 Forbidden
    const createForbidden = await app.request('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Agenda Tanpa Izin',
        start_date: '2026-12-22',
        end_date: '2026-12-22',
      }),
    });
    expect(createForbidden.status).toBe(403);

    // CRUD user (Koordinator) creates, updates, and deletes calendar event via GoogleCalendarService
    const createRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Demo Prototype Antena Mimo 5G',
        description: 'Presentasi hasil riset ke dosen pembina lab',
        location: 'Lab Mobcomm TULT',
        start_date: '2026-12-24',
        end_date: '2026-12-24',
        category: 'Riset & Praktikum',
      }),
    });
    expect(createRes.status).toBe(201);
    const createdEvent = (
      (await createRes.json()) as { event: { id: string; title: string } }
    ).event;

    const patchRes = await app.request(`/api/calendar/${createdEvent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Demo Prototype Antena Mimo 5G (Revisi Jadwal)',
        start_date: '2026-12-25',
        end_date: '2026-12-25',
      }),
    });
    expect(patchRes.status).toBe(200);

    const deleteRes = await app.request(`/api/calendar/${createdEvent.id}`, {
      method: 'DELETE',
      headers: { Cookie: koorCookie },
    });
    expect(deleteRes.status).toBe(200);

    // Non-integrasi user (Dimas) tries PUT /api/calendar/config -> 403 Forbidden
    const configForbidden = await app.request('/api/calendar/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        calendar_id: 'periode-2027@telkomuniversity.ac.id',
        account_email: 'mobcomm2027@telkomuniversity.ac.id',
      }),
    });
    expect(configForbidden.status).toBe(403);

    // Integrasi user (Koordinator) swaps Google Calendar ID for new period -> stored encrypted in system_settings
    const configUpdateRes = await app.request('/api/calendar/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        calendar_id: 'periode-2027@telkomuniversity.ac.id',
        account_email: 'mobcomm2027@telkomuniversity.ac.id',
        api_token: 'secret-google-oauth-refresh-token',
      }),
    });
    expect(configUpdateRes.status).toBe(200);

    // Verify system_settings row in PostgreSQL is actually encrypted (not plaintext)
    const rawSettingRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, GOOGLE_CALENDAR_SETTING_KEY));
    expect(rawSettingRows).toHaveLength(1);
    expect(rawSettingRows[0]?.encrypted_value).not.toContain(
      'secret-google-oauth-refresh-token'
    );
    expect(rawSettingRows[0]?.encrypted_value).toMatch(
      /^v2:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/
    );
  });

  it('Scenario 2 (M4b): News CRUD, target_audience filtering (INTERNAL vs PUBLIC vs BOTH), priority reorder (UP/DOWN), and /api/public/news', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    // Dimas (VIEW_ONLY on berita.kelola) tries POST /api/news -> 403 Forbidden
    const createForbidden = await app.request('/api/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Berita Tanpa Izin CRUD',
        category: 'Pengumuman',
        content: 'Isi berita minimal sepuluh karakter untuk validasi',
      }),
    });
    expect(createForbidden.status).toBe(403);

    // Koordinator creates 2 articles: 1 INTERNAL and 1 PUBLIC
    const art1Res = await app.request('/api/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'SOP Internal Kalibrasi Alat Lab',
        category: 'Pengumuman',
        content: 'Panduan lengkap kalibrasi perangkat internal asisten laboratorium.',
        target_audience: 'INTERNAL',
        is_featured: true,
        is_published: true,
      }),
    });
    expect(art1Res.status).toBe(201);
    const art1 = ((await art1Res.json()) as { article: { id: string } }).article;

    const art2Res = await app.request('/api/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Pameran Inovasi Telekomunikasi Publik 2026',
        category: 'Kegiatan Lab',
        content: 'Undangan terbuka pameran hasil riset mahasiswa dan asisten lab.',
        target_audience: 'PUBLIC',
        is_featured: false,
        is_published: true,
      }),
    });
    expect(art2Res.status).toBe(201);
    const art2 = ((await art2Res.json()) as { article: { id: string } }).article;

    // Reorder art2 UP so it takes top priority (sort_order swap)
    const reorderRes = await app.request(`/api/news/${art2.id}/reorder`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ direction: 'UP' }),
    });
    expect(reorderRes.status).toBe(200);
    const reorderedList = (
      (await reorderRes.json()) as { articles: Array<{ id: string }> }
    ).articles;
    expect(reorderedList[0]?.id).toBe(art2.id);
    expect(reorderedList[1]?.id).toBe(art1.id);

    // Public endpoint GET /api/public/news only returns PUBLIC / BOTH articles (excludes INTERNAL art1!)
    const publicNewsRes = await app.request('/api/public/news');
    expect(publicNewsRes.status).toBe(200);
    const publicArticles = (
      (await publicNewsRes.json()) as {
        articles: Array<{ id: string; target_audience: string }>;
      }
    ).articles;
    expect(publicArticles).toHaveLength(1);
    expect(publicArticles[0]?.id).toBe(art2.id);
  });

  it('Scenario 3 (M4c): Profile CMS sections & items CRUD, 16:9 WebP banner, /api/public/cms, and webhook revalidation', async () => {
    const app = createApp({ db, rateLimiter, calendarService });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    // Bendahara (cms.manage = DENIED) tries PUT /api/cms/sections/hero -> 403 Forbidden
    const cmsForbidden = await app.request('/api/cms/sections/hero', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie },
      body: JSON.stringify({
        title: 'Hero Baru Tanpa Izin',
      }),
    });
    expect(cmsForbidden.status).toBe(403);

    // Koordinator updates hero section with 16:9 .webp banner
    const upsertHeroRes = await app.request('/api/cms/sections/hero', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Mobile Communication Laboratory',
        subtitle: 'Next-Gen Wireless & 6G Research Center',
        banner_url: '/uploads/cms-banners/hero-16x9.webp',
      }),
    });
    expect(upsertHeroRes.status).toBe(200);

    // Add item under hero section
    const addItemRes = await app.request('/api/cms/sections/hero/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'OpenRAN Testbed',
        description: 'Laboratorium uji jaringan 5G standalone',
        sort_order: 1,
      }),
    });
    expect(addItemRes.status).toBe(201);

    // Trigger revalidation webhook
    const revalRes = await app.request('/api/cms/revalidate', {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(revalRes.status).toBe(200);

    // Public read-only endpoint GET /api/public/cms returns sections + items without auth
    const pubCmsRes = await app.request('/api/public/cms');
    expect(pubCmsRes.status).toBe(200);
    const pubCmsJson = (await pubCmsRes.json()) as {
      sections: Array<{
        section_key: string;
        banner_url: string;
        items: Array<{ title: string }>;
      }>;
    };
    expect(pubCmsJson.sections).toHaveLength(1);
    expect(pubCmsJson.sections[0]?.section_key).toBe('hero');
    expect(pubCmsJson.sections[0]?.banner_url).toBe(
      '/uploads/cms-banners/hero-16x9.webp'
    );
    expect(pubCmsJson.sections[0]?.items).toHaveLength(1);
  });

  it('Scenario 4: Regression BUG-004 (Calendar PostgreSQL persistence), BUG-011 (Draft news hidden), BUG-012 (UUID 400 & CMS 404), BUG-013 (Cover & Reorder)', async () => {
    const persistentService = new GoogleCalendarService(db);
    const app = createApp({ db, rateLimiter, calendarService: persistentService });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    // BUG-004: Event created with default PostgreSQL-backed GoogleCalendarService survives fresh service instance
    const createCalRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Workshop Persistensi Postgres',
        start_date: '2026-12-27',
        end_date: '2026-12-27',
      }),
    });
    expect(createCalRes.status).toBe(201);

    const restartedService = new GoogleCalendarService(db);
    const afterRestart = await restartedService.listEvents();
    expect(
      afterRestart.events.some((e) => e.title === 'Workshop Persistensi Postgres')
    ).toBe(true);

    // BUG-011: Draft article (is_published = false) visible to CRUD editor, hidden from VIEW_ONLY reader
    const draftRes = await app.request('/api/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Artikel Draft Rahasia',
        category: 'Pengumuman',
        content: 'Konten draft ini belum boleh dibaca asisten non-editor.',
        cover_url: '/uploads/news-covers/keep-cover.webp',
        target_audience: 'INTERNAL',
        is_featured: false,
        is_published: false,
      }),
    });
    expect(draftRes.status).toBe(201);
    const draftArt = (
      (await draftRes.json()) as { article: { id: string; cover_url: string } }
    ).article;

    const koorNewsRes = await app.request('/api/news', {
      headers: { Cookie: koorCookie },
    });
    const koorNews = (
      (await koorNewsRes.json()) as { articles: Array<{ id: string }> }
    ).articles;
    expect(koorNews.some((a) => a.id === draftArt.id)).toBe(true);

    const dimasNewsRes = await app.request('/api/news', {
      headers: { Cookie: dimasCookie },
    });
    const dimasNews = (
      (await dimasNewsRes.json()) as { articles: Array<{ id: string }> }
    ).articles;
    expect(dimasNews.some((a) => a.id === draftArt.id)).toBe(false);

    // BUG-013: PATCH without cover_url preserves existing cover_url
    const patchNoCoverRes = await app.request(`/api/news/${draftArt.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Artikel Draft Rahasia Updated',
        category: 'Pengumuman',
        content: 'Konten draft diperbarui tanpa menghapus cover.',
        target_audience: 'INTERNAL',
        is_featured: false,
        is_published: true,
      }),
    });
    expect(patchNoCoverRes.status).toBe(200);
    const patchedArt = (
      (await patchNoCoverRes.json()) as { article: { cover_url: string | null } }
    ).article;
    expect(patchedArt.cover_url).toBe('/uploads/news-covers/keep-cover.webp');

    // BUG-013: Reorder works even when two articles share equal sort_order
    const secondRes = await app.request('/api/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Artikel Kedua Untuk Reorder',
        category: 'Pengumuman',
        content: 'Artikel kedua menguji pertukaran urutan saat sort_order sama.',
        target_audience: 'INTERNAL',
        is_featured: false,
        is_published: true,
      }),
    });
    const secondArt = (
      (await secondRes.json()) as { article: { id: string } }
    ).article;
    await db.update(newsArticles).set({ sort_order: 1 });

    const listBeforeReorderRes = await app.request('/api/news', {
      headers: { Cookie: koorCookie },
    });
    const listBeforeReorder = (
      (await listBeforeReorderRes.json()) as { articles: Array<{ id: string }> }
    ).articles;
    const secondIdAtBottom = listBeforeReorder[1]!.id;

    const reorderEqualRes = await app.request(
      `/api/news/${secondIdAtBottom}/reorder`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({ direction: 'UP' }),
      }
    );
    expect(reorderEqualRes.status).toBe(200);
    const listAfterReorder = (
      (await reorderEqualRes.json()) as { articles: Array<{ id: string }> }
    ).articles;
    expect(listAfterReorder[0]?.id).toBe(secondIdAtBottom);
    expect(secondArt.id).toBeTruthy();

    // BUG-012: Unvalidated UUID returns 400 (not 500) & nonexistent CMS item delete returns 404
    const badUuidRes = await app.request('/api/news/not-a-valid-uuid', {
      method: 'DELETE',
      headers: { Cookie: koorCookie },
    });
    expect(badUuidRes.status).toBe(400);

    const missingCmsRes = await app.request(
      '/api/cms/items/00000000-0000-0000-0000-000000000000',
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(missingCmsRes.status).toBe(404);
  });
});
