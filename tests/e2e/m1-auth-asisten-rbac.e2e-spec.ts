import { eq, sql } from 'drizzle-orm';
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
import { assistants } from '../../apps/api/src/db/schema.js';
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
        lab_divisions,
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

    // Attempting to complete onboarding with invalid assistant_code (spaces or != 3 chars) returns 400
    for (const invalidCode of ['f j', 'fj ', 'fj', 'fjrr']) {
      const badCodeRes = await app.request('/api/auth/complete-onboarding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: newCookie,
        },
        body: JSON.stringify({
          full_name: 'Fajar Nugraha',
          nickname: 'Fajar',
          assistant_code: invalidCode,
          prodi: 'S1 Teknik Telekomunikasi',
          angkatan: '2024',
          birth_date: '2005-03-10',
          whatsapp_number: '081234567890',
          instagram: '@fajarnug',
          new_password: 'NewSecurePassword99!',
          confirm_password: 'NewSecurePassword99!',
        }),
      });
      expect(badCodeRes.status).toBe(400);
    }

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
        assistant_code: 'fjr',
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

    // Completing onboarding with lowercase assistant_code converts to uppercase & succeeds
    const completeRes = await app.request('/api/auth/complete-onboarding', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: newCookie,
      },
      body: JSON.stringify({
        full_name: 'Fajar Nugraha',
        nickname: 'Fajar',
        assistant_code: 'fjr',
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
    const completeJson = (await completeRes.json()) as {
      user: { assistant_code: string | null };
    };
    expect(completeJson.user.assistant_code).toBe('FJR');

    // View-only on profile: PATCH /api/profile/biodata ignores assistant_code changes
    const tamperProfileRes = await app.request('/api/profile/biodata', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: newCookie,
      },
      body: JSON.stringify({
        full_name: 'Fajar Nugraha',
        nickname: 'Fajar',
        assistant_code: 'XYZ',
        birth_date: '2005-03-10',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2024',
        whatsapp_number: '081234567890',
        instagram: '@fajarnug',
      }),
    });
    expect(tamperProfileRes.status).toBe(200);
    const tamperJson = (await tamperProfileRes.json()) as {
      user: { assistant_code: string | null };
    };
    expect(tamperJson.user.assistant_code).toBe('FJR');

    // Now /api/assistants is unlocked & searchable by assistant_code
    const unlockedRes = await app.request('/api/assistants?search=fjr', {
      headers: { Cookie: newCookie },
    });
    expect(unlockedRes.status).toBe(200);
    const unlockedJson = (await unlockedRes.json()) as {
      assistants: Array<{ nim: string; assistant_code: string | null }>;
    };
    expect(unlockedJson.assistants.some((a) => a.nim === '1101240099' && a.assistant_code === 'FJR')).toBe(true);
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

    // Approve reset password -> generates random temporary_password and profile_completed = false
    const approveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(approveRes.status).toBe(200);
    const approveBody = (await approveRes.json()) as {
      temporary_password?: string;
    };
    const temporaryPassword = approveBody.temporary_password as string;
    expect(typeof temporaryPassword).toBe('string');
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(8);
    expect(temporaryPassword).not.toBe('1101210088');

    // Re-approving an already approved request returns 409
    const reApproveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(reApproveRes.status).toBe(409);

    // NIM is no longer valid as reset password (PT-AUTH-03 hardening)
    const oldNimLogin = await loginAs(app, '1101210088', '1101210088');
    expect(oldNimLogin.status).toBe(401);

    // Nabila logs in with temporary_password -> enters onboarding mode
    const resetLogin = await loginAs(app, '1101210088', temporaryPassword);
    expect(resetLogin.status).toBe(200);
    const resetLoginJson = (await resetLogin.json()) as { onboarding_required: boolean };
    expect(resetLoginJson.onboarding_required).toBe(true);

    // BUG-015: Inactive assistant cannot submit forgot-password request (returns 404 same as unknown NIM)
    const dimasId = (
      (await db.select().from(assistants).where(eq(assistants.nim, '1101210105')))[0]
    )!.id;
    await db
      .update(assistants)
      .set({ status: 'Non-Aktif' })
      .where(eq(assistants.id, dimasId));

    const inactiveForgot = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210105',
        reason: 'Akun non-aktif mencoba reset password',
      }),
    });
    expect(inactiveForgot.status).toBe(404);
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
    // BUG-008: DENIED menus must also be included in hidden_menus (Kepala Divisi has reset_pw.acc, cms.manage, settings.integrasi = DENIED)
    expect(dimasMe.hidden_menus).toContain('reset_pw.acc');
    expect(dimasMe.hidden_menus).toContain('cms.manage');
    expect(dimasMe.hidden_menus).toContain('settings.integrasi');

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
        jabatan_id: jabatanMap.get('Staff Divisi'),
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
        jabatan_id: jabatanMap.get('Staff Divisi'),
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

    // BUG-005 regression: PATCH /api/profile/avatar updates ONLY avatar_url without touching biodata
    const avatarOnlyRes = await app.request('/api/profile/avatar', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        avatar_url: '/uploads/avatars/avatar-only-check.webp',
      }),
    });
    expect(avatarOnlyRes.status).toBe(200);
    const avatarOnlyJson = (await avatarOnlyRes.json()) as {
      user: {
        full_name: string;
        nickname: string;
        instagram: string;
        avatar_url: string;
      };
    };
    expect(avatarOnlyJson.user.avatar_url).toBe(
      '/uploads/avatars/avatar-only-check.webp'
    );
    expect(avatarOnlyJson.user.full_name).toBe('Adam Arfa Sidqi');
    expect(avatarOnlyJson.user.nickname).toBe('Adam');
    expect(avatarOnlyJson.user.instagram).toBe('@adamarfa');

    const badAvatarRes = await app.request('/api/profile/avatar', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({ avatar_url: '' }),
    });
    expect(badAvatarRes.status).toBe(400);

    // BUG-006: HTTPS forwarded proto emits Secure cookie flag
    const httpsLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ nim: '1101210001', password: 'Password123!' }),
    });
    expect(httpsLogin.status).toBe(200);
    expect(httpsLogin.headers.get('set-cookie')).toMatch(/;\s*Secure\b/i);

    // BUG-007: Reject disallowed upload folder (400) & oversized base64 >5MB (413)
    const badFolderRes = await app.request('/api/media/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        dataBase64: sampleAvatar.toString('base64'),
        folder: '../evil-dir',
      }),
    });
    expect(badFolderRes.status).toBe(400);

    const oversizedBase64 = 'A'.repeat(7_000_000);
    const oversizedRes = await app.request('/api/media/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        dataBase64: oversizedBase64,
        folder: 'avatars',
      }),
    });
    expect(oversizedRes.status).toBe(413);
  });

  it('Scenario 6: Master Divisi CRUD (403, 409) & Assistant Division Assignment Rules (Import optional vs Kelola required for Kepala/Staff Divisi, null for Inti)', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    const koorLogin = await loginAs(app, '1101210001', 'Password123!');
    const koorCookie = `mobcomm_session=${extractCookieToken(koorLogin.headers.get('set-cookie'))}`;

    const dimasLogin = await loginAs(app, '1101210105', 'Password123!');
    const dimasCookie = `mobcomm_session=${extractCookieToken(dimasLogin.headers.get('set-cookie'))}`;

    // Verify 3 default divisions seeded
    const listDivRes = await app.request('/api/settings/divisions', {
      headers: { Cookie: koorCookie },
    });
    expect(listDivRes.status).toBe(200);
    const listDivJson = (await listDivRes.json()) as {
      divisions: Array<{ id: string; name: string }>;
    };
    const divNames = listDivJson.divisions.map((d) => d.name);
    expect(divNames).toContain('Riset & Teknologi');
    expect(divNames).toContain('Praktikum');
    expect(divNames).toContain('Media & Publikasi');

    // Non-CRUD jabatan (Kepala Divisi) cannot create division -> 403
    const forbiddenCreateDiv = await app.request('/api/settings/divisions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({ name: 'Divisi Hardware' }),
    });
    expect(forbiddenCreateDiv.status).toBe(403);

    // Create new division -> 201
    const createDivRes = await app.request('/api/settings/divisions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        name: 'Divisi Hardware',
        description: 'Pengelolaan perangkat keras dan SDR',
      }),
    });
    expect(createDivRes.status).toBe(201);
    const createdDiv = (
      (await createDivRes.json()) as { division: { id: string; name: string } }
    ).division;

    // Duplicate division name -> 409
    const dupDivRes = await app.request('/api/settings/divisions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({ name: 'Divisi Hardware' }),
    });
    expect(dupDivRes.status).toBe(409);

    // Update division name -> 200
    const updateDivRes = await app.request(
      `/api/settings/divisions/${createdDiv.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: koorCookie,
        },
        body: JSON.stringify({
          name: 'Hardware & SDR',
          description: 'Updated',
        }),
      }
    );
    expect(updateDivRes.status).toBe(200);

    // Bulk import Staff Divisi without division_id -> 201 (optional on import)
    const staffJabatanId = jabatanMap.get('Staff Divisi')!;
    const kadivJabatanId = jabatanMap.get('Kepala Divisi')!;
    const bendaharaJabatanId = jabatanMap.get('Bendahara Lab')!;

    const importStaffRes = await app.request('/api/assistants/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        nims: ['1101250099'],
        jabatan_id: staffJabatanId,
      }),
    });
    expect(importStaffRes.status).toBe(201);
    const importStaffJson = (await importStaffRes.json()) as {
      imported: Array<{ id: string; division_id: string | null }>;
    };
    const newAssistantId = importStaffJson.imported[0]!.id;
    expect(importStaffJson.imported[0]!.division_id).toBeNull();

    // Kelola Asisten assigning Kepala Divisi / Staff Divisi without division_id -> 400 DIVISION_REQUIRED
    const missingDivRes = await app.request(
      `/api/assistants/${newAssistantId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: koorCookie,
        },
        body: JSON.stringify({
          jabatan_id: kadivJabatanId,
          status: 'Aktif',
        }),
      }
    );
    expect(missingDivRes.status).toBe(400);

    // Assign Staff Divisi with Hardware & SDR division -> 200
    const assignDivRes = await app.request(
      `/api/assistants/${newAssistantId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: koorCookie,
        },
        body: JSON.stringify({
          jabatan_id: staffJabatanId,
          division_id: createdDiv.id,
          status: 'Aktif',
        }),
      }
    );
    expect(assignDivRes.status).toBe(200);

    // Filter assistants by division_id -> returns the assistant with division.name
    const filterRes = await app.request(
      `/api/assistants?division_id=${createdDiv.id}`,
      {
        headers: { Cookie: koorCookie },
      }
    );
    expect(filterRes.status).toBe(200);
    const filterJson = (await filterRes.json()) as {
      assistants: Array<{
        id: string;
        division: { id: string; name: string } | null;
      }>;
    };
    expect(filterJson.assistants).toHaveLength(1);
    expect(filterJson.assistants[0]!.division?.name).toBe('Hardware & SDR');

    // Deleting division while in use -> 409 DIVISION_IN_USE
    const deleteInUseRes = await app.request(
      `/api/settings/divisions/${createdDiv.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(deleteInUseRes.status).toBe(409);

    // Moving assistant to INTI jabatan clears division_id to null -> 200
    const moveIntiRes = await app.request(
      `/api/assistants/${newAssistantId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: koorCookie,
        },
        body: JSON.stringify({
          jabatan_id: bendaharaJabatanId,
          division_id: createdDiv.id,
          status: 'Aktif',
        }),
      }
    );
    expect(moveIntiRes.status).toBe(200);
    const moveIntiJson = (await moveIntiRes.json()) as {
      assistant: { division_id: string | null };
    };
    expect(moveIntiJson.assistant.division_id).toBeNull();

    // Now unused division can be deleted -> 200
    const deleteDivOk = await app.request(
      `/api/settings/divisions/${createdDiv.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(deleteDivOk.status).toBe(200);
  });
});
