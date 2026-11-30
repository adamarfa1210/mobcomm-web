import { sql } from 'drizzle-orm';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type pg from 'pg';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  applySchemaMigrations,
  createDatabaseClient,
  seedDefaultRbacAndUsers,
  type AppDatabase,
} from '../../apps/api/src/db/index.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import {
  LocalDiskStorageAdapter,
  MediaStorageService,
} from '../../apps/api/src/services/storage.service.js';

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

describe('M1 — Auth Opsi 2, Master Asisten, Master Jabatan & Settings RBAC E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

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
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobcomm-m1-uploads-'));
    mediaService = new MediaStorageService(
      new LocalDiskStorageAdapter(tempUploadDir)
    );
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        password_reset_requests,
        sessions,
        assistants,
        jabatan_permissions,
        proker_role_permissions,
        jabatan_positions,
        audit_logs
      RESTART IDENTITY CASCADE;
    `);
    jabatanMap = await seedDefaultRbacAndUsers(db);
    rateLimiter = new SlidingWindowRateLimiter(3, 60_000);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true });
    }
  });

  async function loginAs(app: ReturnType<typeof createApp>, nim: string, password: string) {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim, password }),
    });
    return res;
  }

  it('Scenario 1: Login valid/invalid, rate limiting (429), HttpOnly cookie session, and logout revocation (401)', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Unauthenticated call to /api/auth/me returns 401
    const unauthRes = await app.request('/api/auth/me');
    expect(unauthRes.status).toBe(401);

    // Invalid password attempts up to rate limit (3 attempts configured)
    for (let i = 0; i < 3; i++) {
      const badRes = await loginAs(app, '1101210001', 'WrongPass');
      expect(badRes.status).toBe(401);
    }

    // 4th attempt hits rate limit -> 429
    const limitedRes = await loginAs(app, '1101210001', 'Password123!');
    expect(limitedRes.status).toBe(429);

    rateLimiter.reset();

    // Valid login sets HttpOnly cookie and returns user + permissions
    const loginRes = await loginAs(app, '1101210001', 'Password123!');
    expect(loginRes.status).toBe(200);
    const setCookieHeader = loginRes.headers.get('set-cookie');
    expect(setCookieHeader).toContain('mobcomm_session=');
    expect(setCookieHeader).toContain('HttpOnly');

    const cookieToken = extractCookieToken(setCookieHeader);
    const cookieHeader = `mobcomm_session=${cookieToken}`;

    const meRes = await app.request('/api/auth/me', {
      headers: { Cookie: cookieHeader },
    });
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as {
      user: { nim: string; jabatan: { name: string } };
      onboarding_required: boolean;
    };
    expect(meJson.user.nim).toBe('1101210001');
    expect(meJson.user.jabatan.name).toBe('Koordinator Lab');
    expect(meJson.onboarding_required).toBe(false);

    // Logout revokes DB session
    const logoutRes = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: cookieHeader },
    });
    expect(logoutRes.status).toBe(200);

    // Subsequent call with the revoked session token returns 401
    const afterLogoutRes = await app.request('/api/auth/me', {
      headers: { Cookie: cookieHeader },
    });
    expect(afterLogoutRes.status).toBe(401);
  });

  it('Scenario 2: Bulk import NIM + default Jabatan -> login enters onboarding lock (403) until /complete-onboarding succeeds', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    const koorLogin = await loginAs(app, '1101210001', 'Password123!');
    const koorCookie = `mobcomm_session=${extractCookieToken(koorLogin.headers.get('set-cookie'))}`;

    const kadivId = jabatanMap.get('Kepala Divisi');
    expect(kadivId).toBeDefined();

    // Bulk import NIMs
    const importRes = await app.request('/api/assistants/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        nims: ['1101240099', '1101240100', '1101210001'],
        jabatan_id: kadivId,
      }),
    });
    expect(importRes.status).toBe(201);
    const importJson = (await importRes.json()) as {
      imported_count: number;
      skipped_nims: string[];
    };
    expect(importJson.imported_count).toBe(2);
    expect(importJson.skipped_nims).toContain('1101210001');

    // Newly imported user logs in with Password == NIM
    const newLogin = await loginAs(app, '1101240099', '1101240099');
    expect(newLogin.status).toBe(200);
    const newLoginJson = (await newLogin.json()) as {
      onboarding_required: boolean;
    };
    expect(newLoginJson.onboarding_required).toBe(true);
    const newCookie = `mobcomm_session=${extractCookieToken(newLogin.headers.get('set-cookie'))}`;

    // Accessing other modules while onboarding_required == true returns 403 ONBOARDING_REQUIRED
    const blockedRes = await app.request('/api/assistants', {
      headers: { Cookie: newCookie },
    });
    expect(blockedRes.status).toBe(403);
    const blockedJson = (await blockedRes.json()) as { error: string; redirectTo: string };
    expect(blockedJson.error).toBe('ONBOARDING_REQUIRED');
    expect(blockedJson.redirectTo).toBe('/lengkapi-akun');

    // Attempting to complete onboarding with new_password == NIM returns 400
    const samePassRes = await app.request('/api/auth/complete-onboarding', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: newCookie,
      },
      body: JSON.stringify({
        full_name: 'Fajar Nugraha',
        nickname: 'Fajar',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2024',
        birth_date: '2005-03-10',
        whatsapp_number: '081234567890',
        instagram: '@fajarnug',
        new_password: '1101240099',
        confirm_password: '1101240099',
      }),
    });
    expect(samePassRes.status).toBe(400);

    // Completing onboarding with new_password !== NIM succeeds
    const completeRes = await app.request('/api/auth/complete-onboarding', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: newCookie,
      },
      body: JSON.stringify({
        full_name: 'Fajar Nugraha',
        nickname: 'Fajar',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2024',
        birth_date: '2005-03-10',
        whatsapp_number: '081234567890',
        instagram: '@fajarnug',
        new_password: 'NewSecurePassword99!',
        confirm_password: 'NewSecurePassword99!',
      }),
    });
    expect(completeRes.status).toBe(200);

    // Now /api/assistants is unlocked (Kepala Divisi has VIEW_ONLY on master.asisten)
    const unlockedRes = await app.request('/api/assistants', {
      headers: { Cookie: newCookie },
    });
    expect(unlockedRes.status).toBe(200);
  });

  it('Scenario 3: Forgot password (15A) -> listed in /reset-password -> ACC resets password to NIM and triggers onboarding; Reject requires note', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Submit forgot password request for 1101210088 (Nabila Safitri)
    const forgotRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210088',
        reason: 'Lupa password setelah ganti perangkat laptop baru',
      }),
    });
    expect(forgotRes.status).toBe(201);

    // Duplicate pending request returns 409 Conflict
    const dupRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210088',
        reason: 'Ajukan ulang saat masih pending',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Login as Koordinator Lab to review /api/reset-password
    const koorLogin = await loginAs(app, '1101210001', 'Password123!');
    const koorCookie = `mobcomm_session=${extractCookieToken(koorLogin.headers.get('set-cookie'))}`;

    const listRes = await app.request('/api/reset-password?status=PENDING', {
      headers: { Cookie: koorCookie },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      requests: Array<{ id: string; nim: string; jabatan: { name: string } }>;
    };
    expect(listJson.requests).toHaveLength(1);
    expect(listJson.requests[0]?.nim).toBe('1101210088');
    expect(listJson.requests[0]?.jabatan.name).toBe('Bendahara Lab');

    const reqId = listJson.requests[0]!.id;

    // Approve reset password -> password becomes NIM (1101210088) and profile_completed = false
    const approveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(approveRes.status).toBe(200);

    // Re-approving an already approved request returns 409
    const reApproveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(reApproveRes.status).toBe(409);

    // Nabila logs in with NIM as password -> enters onboarding mode
    const resetLogin = await loginAs(app, '1101210088', '1101210088');
    expect(resetLogin.status).toBe(200);
    const resetLoginJson = (await resetLogin.json()) as { onboarding_required: boolean };
    expect(resetLoginJson.onboarding_required).toBe(true);
  });

  it('Scenario 4: Dynamic Settings RBAC enforcement (403 & HIDDEN menu) and live permission update via /api/settings/rbac/jabatan', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Admin jabatan is seeded with full permissions including settings.access = ALLOWED
    expect(jabatanMap.get('Admin')).toBeDefined();

    // Dimas (1101210105, Kepala Divisi) has VIEW_ONLY on master.asisten and HIDDEN on master.jabatan, kas.asisten & settings.access
    const dimasLogin = await loginAs(app, '1101210105', 'Password123!');
    expect(dimasLogin.status).toBe(200);
    const dimasCookie = `mobcomm_session=${extractCookieToken(dimasLogin.headers.get('set-cookie'))}`;

    const dimasMeRes = await app.request('/api/auth/me', {
      headers: { Cookie: dimasCookie },
    });
    const dimasMe = (await dimasMeRes.json()) as { hidden_menus: string[] };
    expect(dimasMe.hidden_menus).toContain('kas.asisten');
    expect(dimasMe.hidden_menus).toContain('master.jabatan');
    expect(dimasMe.hidden_menus).toContain('settings.access');

    // Dimas cannot access /api/settings/rbac while settings.access is HIDDEN -> 403
    const forbiddenRbacRes = await app.request('/api/settings/rbac', {
      headers: { Cookie: dimasCookie },
    });
    expect(forbiddenRbacRes.status).toBe(403);

    // Dimas tries to import NIM (requires master.asisten = CRUD) -> 403 Forbidden
    const forbiddenImport = await app.request('/api/assistants/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        nims: ['1101250001'],
        jabatan_id: jabatanMap.get('Asisten Divisi'),
      }),
    });
    expect(forbiddenImport.status).toBe(403);

    // Koordinator updates Kepala Divisi permission for master.asisten -> CRUD and kas.asisten -> VIEW_ONLY
    const koorLogin = await loginAs(app, '1101210001', 'Password123!');
    const koorCookie = `mobcomm_session=${extractCookieToken(koorLogin.headers.get('set-cookie'))}`;
    const kadivId = jabatanMap.get('Kepala Divisi')!;

    const updatePerm1 = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        jabatan_id: kadivId,
        rule_key: 'master.asisten',
        access_level: 'CRUD',
      }),
    });
    expect(updatePerm1.status).toBe(200);

    const updatePerm2 = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        jabatan_id: kadivId,
        rule_key: 'kas.asisten',
        access_level: 'VIEW_ONLY',
      }),
    });
    expect(updatePerm2.status).toBe(200);

    const updatePerm3 = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        jabatan_id: kadivId,
        rule_key: 'settings.access',
        access_level: 'ALLOWED',
      }),
    });
    expect(updatePerm3.status).toBe(200);

    // Now Dimas can import NIM (201) and kas.asisten + settings.access are no longer in hidden_menus!
    const allowedImport = await app.request('/api/assistants/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        nims: ['1101250001'],
        jabatan_id: jabatanMap.get('Asisten Divisi'),
      }),
    });
    expect(allowedImport.status).toBe(201);

    const dimasMeAfterRes = await app.request('/api/auth/me', {
      headers: { Cookie: dimasCookie },
    });
    const dimasMeAfter = (await dimasMeAfterRes.json()) as { hidden_menus: string[] };
    expect(dimasMeAfter.hidden_menus).not.toContain('kas.asisten');
    expect(dimasMeAfter.hidden_menus).not.toContain('settings.access');

    const allowedRbacRes = await app.request('/api/settings/rbac', {
      headers: { Cookie: dimasCookie },
    });
    expect(allowedRbacRes.status).toBe(200);
  });

  it('Scenario 5: CRUD Master Jabatan (rejects 409 when Jabatan is used by assistant), Profile update, and WebP upload', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    const koorLogin = await loginAs(app, '1101210001', 'Password123!');
    const koorCookie = `mobcomm_session=${extractCookieToken(koorLogin.headers.get('set-cookie'))}`;

    // Create new Jabatan
    const createJabRes = await app.request('/api/settings/jabatan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        name: 'Koordinator Riset 5G',
        description: 'Koordinator khusus kelompok riset 5G',
      }),
    });
    expect(createJabRes.status).toBe(201);
    const createdJab = (
      (await createJabRes.json()) as { jabatan: { id: string; name: string } }
    ).jabatan;

    // Attempting to delete Kepala Divisi (which is currently assigned to Dimas 1101210105) -> 409 Conflict
    const kadivId = jabatanMap.get('Kepala Divisi')!;
    const deleteInUseRes = await app.request(`/api/settings/jabatan/${kadivId}`, {
      method: 'DELETE',
      headers: { Cookie: koorCookie },
    });
    expect(deleteInUseRes.status).toBe(409);

    // Delete the newly created unused Jabatan -> 200 OK
    const deleteUnusedRes = await app.request(
      `/api/settings/jabatan/${createdJab.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(deleteUnusedRes.status).toBe(200);

    // Upload avatar via /api/media/upload and update profile biodata
    const sampleAvatar = await sharp({
      create: {
        width: 200,
        height: 200,
        channels: 3,
        background: { r: 30, g: 36, b: 43 },
      },
    })
      .png()
      .toBuffer();

    const uploadRes = await app.request('/api/media/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        dataBase64: sampleAvatar.toString('base64'),
        folder: 'avatars',
      }),
    });
    expect(uploadRes.status).toBe(201);
    const uploadJson = (await uploadRes.json()) as {
      media: { publicUrl: string; mimeType: string };
    };
    expect(uploadJson.media.mimeType).toBe('image/webp');

    const profileRes = await app.request('/api/profile/biodata', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        full_name: 'Adam Arfa Sidqi',
        nickname: 'Adam',
        birth_date: '2003-05-14',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2022',
        whatsapp_number: '081288990011',
        instagram: '@adamarfa',
        avatar_url: uploadJson.media.publicUrl,
      }),
    });
    expect(profileRes.status).toBe(200);
  });
});
