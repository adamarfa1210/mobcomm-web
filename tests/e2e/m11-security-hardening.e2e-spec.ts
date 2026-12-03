import bcrypt from 'bcryptjs';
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
import {
  assistants,
  financeTransactions,
  jabatanPositions,
  labDivisions,
  prokerDivisions,
  prokers,
  systemSettings,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import { GoogleCalendarService } from '../../apps/api/src/services/calendar.service.js';
import { RealtimeEventBus } from '../../apps/api/src/services/realtime.service.js';
import {
  LocalDiskStorageAdapter,
  MediaStorageService,
} from '../../apps/api/src/services/storage.service.js';

function extractCookieValue(res: Response): string {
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

describe('M11 — Security Pentesting & Hardening E2E (Real PostgreSQL)', () => {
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
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobcomm-m11-uploads-'));
    mediaService = new MediaStorageService(
      new LocalDiskStorageAdapter(tempUploadDir)
    );
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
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
        system_settings,
        audit_logs
      RESTART IDENTITY CASCADE;
    `);
    jabatanMap = await seedDefaultRbacAndUsers(db);
    await db.insert(assistants).values({
      nim: '101010',
      password_hash: await bcrypt.hash('Password123!', 10),
      full_name: 'Admin Sistem Test',
      nickname: 'Admin',
      jabatan_id: jabatanMap.get('Admin')!,
      division_id: null,
      status: 'Aktif',
      profile_completed: true,
    });
    rateLimiter = new SlidingWindowRateLimiter(5, 60_000);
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
    password: string,
    headers: Record<string, string> = {}
  ): Promise<string> {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ nim, password }),
    });
    expect(res.status).toBe(200);
    return extractCookieValue(res);
  }

  it('Scenario 1 (M11g): Rate-limit bypass defense, uniform auth errors, random reset password, and session rotation', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Create an inactive user for PT-AUTH-02
    const staffJabId = jabatanMap.get('Staff Divisi')!;
    const [divRow] = await db.select().from(labDivisions);
    const pwHash = await bcrypt.hash('Password123!', 10);
    await db.insert(assistants).values({
      nim: '1101210901',
      password_hash: pwHash,
      full_name: 'Nonaktif User',
      nickname: 'Nonaktif',
      jabatan_id: staffJabId,
      division_id: divRow?.id ?? null,
      status: 'Non-Aktif',
      profile_completed: true,
    });

    // PT-AUTH-01: Rotating leftmost X-Forwarded-For still hits per-NIM rate limit at attempt 6
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await app.request('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `203.0.113.${10 + i}`,
        },
        body: JSON.stringify({ nim: '1101210001', password: 'WrongPassword' }),
      });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);

    // PT-AUTH-02: Missing NIM, Non-Aktif NIM, and wrong password all return uniform 401 INVALID_CREDENTIALS
    const rMissing = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.1' },
      body: JSON.stringify({ nim: '9999999999', password: 'wrong' }),
    });
    const rInactive = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.2' },
      body: JSON.stringify({ nim: '1101210901', password: 'wrong' }),
    });
    expect(rMissing.status).toBe(401);
    expect(rInactive.status).toBe(401);
    expect(((await rMissing.json()) as { error: string }).error).toBe('INVALID_CREDENTIALS');
    expect(((await rInactive.json()) as { error: string }).error).toBe('INVALID_CREDENTIALS');

    // PT-AUTH-03 & PT-AUTH-04: Password change rotates session & revokes other sessions
    const bendaharaCookie1 = await loginCookie(app, '1101210088', 'Password123!', {
      'X-Forwarded-For': '198.51.100.10',
    });
    const bendaharaCookie2 = await loginCookie(app, '1101210088', 'Password123!', {
      'X-Forwarded-For': '198.51.100.11',
    });

    const changePwRes = await app.request('/api/profile/password', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: bendaharaCookie1 },
      body: JSON.stringify({
        current_password: 'Password123!',
        new_password: 'NewStrongPassword123!',
        confirm_password: 'NewStrongPassword123!',
      }),
    });
    expect(changePwRes.status).toBe(200);
    const rotatedCookie = extractCookieValue(changePwRes);
    expect(rotatedCookie).not.toBe(bendaharaCookie1);

    const oldCheck = await app.request('/api/auth/me', { headers: { Cookie: bendaharaCookie1 } });
    const otherCheck = await app.request('/api/auth/me', { headers: { Cookie: bendaharaCookie2 } });
    const newCheck = await app.request('/api/auth/me', { headers: { Cookie: rotatedCookie } });
    expect(oldCheck.status).toBe(401);
    expect(otherCheck.status).toBe(401);
    expect(newCheck.status).toBe(200);

    // Approve password reset returns random non-NIM temporary_password
    const forgotRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.20' },
      body: JSON.stringify({ nim: '1101210105', reason: 'Perlu reset darurat' }),
    });
    expect(forgotRes.status).toBe(201);
    const reqId = ((await forgotRes.json()) as { request: { id: string } }).request.id;

    const adminCookie = await loginCookie(app, '101010', 'Password123!', {
      'X-Forwarded-For': '198.51.100.21',
    });
    const accRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    expect(accRes.status).toBe(200);
    const tempPw = ((await accRes.json()) as { temporary_password: string }).temporary_password;
    expect(tempPw).toBeTruthy();
    expect(tempPw).not.toBe('1101210105');

    const nimLoginFail = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.22' },
      body: JSON.stringify({ nim: '1101210105', password: '1101210105' }),
    });
    expect(nimLoginFail.status).toBe(401);
    await loginCookie(app, '1101210105', tempPw, { 'X-Forwarded-For': '198.51.100.23' });
  });

  it('Scenario 2 (M11h): No password_hash leak, privilege escalation guard, non-member proker block, finance self-approval block, and SSE filtering', async () => {
    const realtimeBus = new RealtimeEventBus();
    const app = createApp({ db, rateLimiter, mediaService, realtimeBus });

    const staffJabId = jabatanMap.get('Staff Divisi')!;
    const adminJabId = jabatanMap.get('Admin')!;
    const [divRow] = await db.select().from(labDivisions);
    const pwHash = await bcrypt.hash('Password123!', 10);
    const [staffRow] = await db
      .insert(assistants)
      .values({
        nim: '1101210902',
        password_hash: pwHash,
        full_name: 'Staff Hardening',
        nickname: 'StaffH',
        jabatan_id: staffJabId,
        division_id: divRow?.id ?? null,
        status: 'Aktif',
        profile_completed: true,
      })
      .returning();

    const [onboardRow] = await db
      .insert(assistants)
      .values({
        nim: '1101210903',
        password_hash: await bcrypt.hash('1101210903', 10),
        full_name: null,
        nickname: null,
        jabatan_id: staffJabId,
        division_id: divRow?.id ?? null,
        status: 'Aktif',
        profile_completed: false,
      })
      .returning();
    expect(onboardRow?.id).toBeTruthy();

    const adminCookie = await loginCookie(app, '101010', 'Password123!');
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const staffCookie = await loginCookie(app, '1101210902', 'Password123!');
    const onboardCookie = await loginCookie(app, '1101210903', '1101210903');

    // PT-AUTHZ-01: password_hash never leaked
    const bioRes = await app.request('/api/profile/biodata', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        full_name: 'Staff Hardening',
        nickname: 'StaffH',
        birth_date: '2004-01-01',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2023',
        whatsapp_number: '081234567890',
        instagram: '@staffh',
      }),
    });
    expect(bioRes.status).toBe(200);
    const bioJson = (await bioRes.json()) as { user: Record<string, unknown> };
    expect(bioJson.user.password_hash).toBeUndefined();

    // PT-AUTHZ-02: Staff gets 403 on /api/settings/jabatan and /divisions
    expect((await app.request('/api/settings/jabatan', { headers: { Cookie: staffCookie } })).status).toBe(403);
    expect((await app.request('/api/settings/divisions', { headers: { Cookie: staffCookie } })).status).toBe(403);

    // PT-AUTHZ-03: Koordinator Lab cannot self-escalate to Admin or edit/delete Admin
    const [koorUser] = await db.select().from(assistants).where(eq(assistants.nim, '1101210001'));
    const [adminUser] = await db.select().from(assistants).where(eq(assistants.nim, '101010'));

    const escalateRes = await app.request(`/api/assistants/${koorUser!.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({ jabatan_id: adminJabId, division_id: null, status: 'Aktif' }),
    });
    expect(escalateRes.status).toBe(403);

    const modifyAdminRes = await app.request(`/api/assistants/${adminUser!.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        jabatan_id: staffJabId,
        division_id: divRow?.id ?? null,
        status: 'Aktif',
      }),
    });
    expect(modifyAdminRes.status).toBe(403);

    const lockoutRes = await app.request('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        jabatan_id: adminJabId,
        rule_key: 'settings.access',
        access_level: 'HIDDEN',
      }),
    });
    expect(lockoutRes.status).toBe(409);

    // PT-AUTHZ-04: Non-member gets 403 on GET /api/prokers/:id & SELESAI proker rejects task creation (409)
    const [selesaiProker] = await db
      .insert(prokers)
      .values({
        name: 'Archived Proker',
        status: 'SELESAI',
        lead_assistant_id: koorUser!.id,
        created_by: koorUser!.id,
      })
      .returning();
    const [prokerDiv] = await db
      .insert(prokerDivisions)
      .values({ proker_id: selesaiProker!.id, name: 'Teknis', color: '#2563EB' })
      .returning();

    const nonMemberGet = await app.request(`/api/prokers/${selesaiProker!.id}`, {
      headers: { Cookie: staffCookie },
    });
    expect(nonMemberGet.status).toBe(403);

    const mutateSelesai = await app.request(`/api/prokers/${selesaiProker!.id}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Task on archived proker',
        target_division_id: prokerDiv!.id,
      }),
    });
    expect(mutateSelesai.status).toBe(409);

    // PT-INP-04: Finance self-approval forbidden (403)
    const [pendingTx] = await db
      .insert(financeTransactions)
      .values({
        type: 'OUT',
        category: 'Pengeluaran Lab',
        source_or_target: 'Self Approve Guard',
        amount: 50_000,
        transaction_date: '2026-12-03',
        status: 'Pending',
        requested_by: koorUser!.id,
      })
      .returning();

    const selfAppRes = await app.request(`/api/finance/transactions/${pendingTx!.id}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(selfAppRes.status).toBe(403);

    // PT-AUTHZ-05: Onboarding user blocked on SSE (403)
    const sseOnboard = await app.request('/api/events', {
      headers: { Cookie: onboardCookie },
    });
    expect(sseOnboard.status).toBe(403);

    // PT-MED-04: SSE caps active connections per user at 5 (6th returns 429)
    const sseCtrls: AbortController[] = [];
    try {
      for (let i = 0; i < 5; i++) {
        const ctrl = new AbortController();
        sseCtrls.push(ctrl);
        const okStream = await app.request('/api/events', {
          headers: { Cookie: staffCookie },
          signal: ctrl.signal,
        });
        expect(okStream.status).toBe(200);
      }
      const sixthStream = await app.request('/api/events', {
        headers: { Cookie: staffCookie },
      });
      expect(sixthStream.status).toBe(429);
    } finally {
      for (const ctrl of sseCtrls) ctrl.abort();
    }

    expect(staffRow?.id).toBeTruthy();
    await db.select().from(jabatanPositions);
  });

  it('Scenario 3 (M11i & M11j): CORS/CSRF protection, safe URL scheme, batch cap, private uploads, pixel limit, and HKDF crypto', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSecret = process.env.SESSION_SECRET;
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = 'm11_production_strong_secret_key_over_32_bytes';

    try {
      const app = createApp({ db, rateLimiter, mediaService });
      const adminCookie = await loginCookie(app, '101010', 'Password123!');

      // PT-INP-01: CORS does not reflect X-Forwarded-Host and rejects localhost in production
      const evilCors = await app.request('/health', {
        headers: { Origin: 'https://evil.example', 'X-Forwarded-Host': 'evil.example' },
      });
      expect(evilCors.headers.get('access-control-allow-origin')).toBeNull();

      const localhostCors = await app.request('/health', {
        headers: { Origin: 'http://localhost:3000' },
      });
      expect(localhostCors.headers.get('access-control-allow-origin')).toBeNull();

      // PT-INP-02: CSRF Origin check on mutation
      const csrfRes = await app.request('/api/profile/biodata', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://attacker.example',
        },
        body: JSON.stringify({ full_name: 'X' }),
      });
      expect(csrfRes.status).toBe(403);

      // PT-INP-03 & PT-INP-05: Unsafe URLs rejected & 101-NIM batch capped
      const jsAvatar = await app.request('/api/profile/avatar', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ avatar_url: 'javascript:alert(1)' }),
      });
      expect(jsAvatar.status).toBe(400);

      const batch101 = Array.from({ length: 101 }, (_, i) => `110199${String(i).padStart(4, '0')}`);
      const importOverCap = await app.request('/api/assistants/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ nims: batch101, jabatan_id: jabatanMap.get('Staff Divisi') }),
      });
      expect(importOverCap.status).toBe(400);

      // PT-MED-01: Private folder requires auth (401 anon -> 200 authed), avatar stays public (200)
      const tinyPng = await sharp({
        create: { width: 10, height: 10, channels: 3, background: { r: 20, g: 30, b: 40 } },
      })
        .png()
        .toBuffer();

      const privUpload = await app.request('/api/media/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ dataBase64: tinyPng.toString('base64'), folder: 'finance-proofs' }),
      });
      expect(privUpload.status).toBe(201);
      const privUrl = ((await privUpload.json()) as { media: { publicUrl: string } }).media.publicUrl;

      const anonPrivGet = await app.request(privUrl);
      expect(anonPrivGet.status).toBe(401);

      const authedPrivGet = await app.request(privUrl, { headers: { Cookie: adminCookie } });
      expect(authedPrivGet.status).toBe(200);
      expect(authedPrivGet.headers.get('cache-control')).toBe('private, no-store');

      // PT-MED-02: Image pixel limit blocks decompression bomb
      const hugePng = await sharp({
        create: { width: 12000, height: 12000, channels: 3, background: { r: 255, g: 255, b: 255 } },
      })
        .png({ compressionLevel: 9 })
        .toBuffer();
      const bombUpload = await app.request('/api/media/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ dataBase64: hugePng.toString('base64'), folder: 'general' }),
      });
      expect(bombUpload.status).toBe(400);

      // PT-MED-03: Calendar HKDF v2 encryption & production fail-fast on weak secret
      const calRes = await app.request('/api/calendar/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({
          calendar_id: 'sec-test@telkomuniversity.ac.id',
          account_email: 'sec@telkomuniversity.ac.id',
          api_token: 'secret-token-value',
        }),
      });
      expect(calRes.status).toBe(200);
      const settingRows = await db.select().from(systemSettings);
      expect(settingRows[0]?.encrypted_value).toMatch(/^v2:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/);

      process.env.SESSION_SECRET = 'short-weak';
      expect(() => new GoogleCalendarService(db)).toThrow();
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevSecret === undefined) {
        delete process.env.SESSION_SECRET;
      } else {
        process.env.SESSION_SECRET = prevSecret;
      }
    }
  });
});
