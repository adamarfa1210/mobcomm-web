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
  auditLogs,
  passwordResetRequests,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import {
  LocalDiskStorageAdapter,
  MediaStorageService,
} from '../../apps/api/src/services/storage.service.js';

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

describe('M15 — Temporary Reset Password Modal, Table Status & Regenerate E2E (Real PostgreSQL)', () => {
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
      path.join(os.tmpdir(), 'mobcomm-m15-uploads-')
    );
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
    rateLimiter = new SlidingWindowRateLimiter(20, 60_000);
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
  ): Promise<string> {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim, password }),
    });
    if (res.status !== 200) {
      throw new Error(`Expected 200 login for ${nim}, got ${res.status}`);
    }
    return extractCookie(res.headers.get('set-cookie'));
  }

  it('Scenario 1: Approve -> Regenerate -> Login -> Complete Onboarding -> Lock Regenerate', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    const forgotRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210088',
        reason: 'Lupa password saat ganti perangkat',
      }),
    });
    expect(forgotRes.status).toBe(201);
    const reqId = ((await forgotRes.json()) as { request: { id: string } })
      .request.id;

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    const approveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(approveRes.status).toBe(200);
    const tempPw1 = (
      (await approveRes.json()) as { temporary_password: string }
    ).temporary_password;
    expect(tempPw1.startsWith('Mob-')).toBe(true);

    const listBeforeRes = await app.request('/api/reset-password?status=ALL', {
      headers: { Cookie: koorCookie },
    });
    expect(listBeforeRes.status).toBe(200);
    const listBeforeJson = (await listBeforeRes.json()) as {
      requests: Array<{
        id: string;
        can_regenerate: boolean;
        assistant_profile_completed: boolean;
        assistant_must_change_password: boolean;
        assistant_status: string;
      }>;
    };
    const rowBefore = listBeforeJson.requests.find((r) => r.id === reqId);
    expect(rowBefore).toBeDefined();
    expect(rowBefore?.can_regenerate).toBe(true);
    expect(rowBefore?.assistant_profile_completed).toBe(true);
    expect(rowBefore?.assistant_must_change_password).toBe(true);
    expect(rowBefore?.assistant_status).toBe('Aktif');

    const regenRes = await app.request(
      `/api/reset-password/${reqId}/regenerate`,
      {
        method: 'POST',
        headers: { Cookie: koorCookie },
      }
    );
    expect(regenRes.status).toBe(200);
    const tempPw2 = ((await regenRes.json()) as { temporary_password: string })
      .temporary_password;
    expect(tempPw2.startsWith('Mob-')).toBe(true);
    expect(tempPw2).not.toBe(tempPw1);
    expect(tempPw2).not.toBe('1101210088');

    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entity_id, reqId));
    const regenLog = logs.find(
      (l) => l.action === 'REGENERATE_TEMPORARY_PASSWORD'
    );
    expect(regenLog).toBeDefined();
    expect(JSON.stringify(regenLog?.details ?? {})).not.toContain(tempPw2);

    const nimFail = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim: '1101210088', password: '1101210088' }),
    });
    expect(nimFail.status).toBe(401);

    const oldTempFail = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim: '1101210088', password: tempPw1 }),
    });
    expect(oldTempFail.status).toBe(401);

    const loginTemp2Res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim: '1101210088', password: tempPw2 }),
    });
    expect(loginTemp2Res.status).toBe(200);
    const loginTemp2Json = (await loginTemp2Res.json()) as {
      onboarding_required: boolean;
      password_change_only: boolean;
    };
    expect(loginTemp2Json.onboarding_required).toBe(true);
    expect(loginTemp2Json.password_change_only).toBe(true);
    const userCookie = extractCookie(loginTemp2Res.headers.get('set-cookie'));

    const completeRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: userCookie,
      },
      body: JSON.stringify({
        new_password: 'FinalStrongPassword1!',
        confirm_password: 'FinalStrongPassword1!',
      }),
    });
    expect(completeRes.status).toBe(200);

    const listAfterRes = await app.request('/api/reset-password?status=ALL', {
      headers: { Cookie: koorCookie },
    });
    expect(listAfterRes.status).toBe(200);
    const listAfterJson = (await listAfterRes.json()) as {
      requests: Array<{
        id: string;
        can_regenerate: boolean;
        assistant_profile_completed: boolean;
        assistant_must_change_password: boolean;
      }>;
    };
    const rowAfter = listAfterJson.requests.find((r) => r.id === reqId);
    expect(rowAfter?.assistant_profile_completed).toBe(true);
    expect(rowAfter?.assistant_must_change_password).toBe(false);
    expect(rowAfter?.can_regenerate).toBe(false);

    const regenLockedRes = await app.request(
      `/api/reset-password/${reqId}/regenerate`,
      {
        method: 'POST',
        headers: { Cookie: koorCookie },
      }
    );
    expect(regenLockedRes.status).toBe(409);
    const regenLockedJson = (await regenLockedRes.json()) as { error: string };
    expect(regenLockedJson.error).toBe('ALREADY_COMPLETED');
  });

  it('Scenario 2: Multiple APPROVED history exposes regenerate only on latest & revokes active onboarding sessions', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    const forgot1 = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210105',
        reason: 'Reset pertama',
      }),
    });
    expect(forgot1.status).toBe(201);
    const req1Id = ((await forgot1.json()) as { request: { id: string } }).request
      .id;

    const app1 = await app.request(`/api/reset-password/${req1Id}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(app1.status).toBe(200);

    // Ensure req1 has an earlier timestamp than req2
    await db
      .update(passwordResetRequests)
      .set({ created_at: new Date(Date.now() - 60_000) })
      .where(eq(passwordResetRequests.id, req1Id));

    const forgot2 = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210105',
        reason: 'Reset kedua karena belum sempat login',
      }),
    });
    expect(forgot2.status).toBe(201);
    const req2Id = ((await forgot2.json()) as { request: { id: string } }).request
      .id;

    const app2 = await app.request(`/api/reset-password/${req2Id}/approve`, {
      method: 'POST',
      headers: { Cookie: koorCookie },
    });
    expect(app2.status).toBe(200);
    const tempPw2 = ((await app2.json()) as { temporary_password: string })
      .temporary_password;

    // Assistant logs in with tempPw2 (active session, still profile_completed = false)
    const activeSessionCookie = await loginCookie(app, '1101210105', tempPw2);

    const listRes = await app.request('/api/reset-password?status=APPROVED', {
      headers: { Cookie: koorCookie },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      requests: Array<{ id: string; can_regenerate: boolean }>;
    };
    expect(listJson.requests.find((r) => r.id === req2Id)?.can_regenerate).toBe(
      true
    );
    expect(listJson.requests.find((r) => r.id === req1Id)?.can_regenerate).toBe(
      false
    );

    const regenRes = await app.request(
      `/api/reset-password/${req2Id}/regenerate`,
      {
        method: 'POST',
        headers: { Cookie: koorCookie },
      }
    );
    expect(regenRes.status).toBe(200);
    const tempPw3 = ((await regenRes.json()) as { temporary_password: string })
      .temporary_password;

    // Old active onboarding session must be revoked
    const meOldRes = await app.request('/api/auth/me', {
      headers: { Cookie: activeSessionCookie },
    });
    expect(meOldRes.status).toBe(401);

    await loginCookie(app, '1101210105', tempPw3);
  });

  it('Scenario 3: RBAC (401/403) & Admin hierarchy guard on approve and regenerate', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    const adminJabId = jabatanMap.get('Admin')!;
    const pwHash = await bcrypt.hash('Password123!', 10);

    await db.insert(assistants).values([
      {
        nim: '101010',
        password_hash: pwHash,
        full_name: 'Admin Utama',
        nickname: 'Admin1',
        jabatan_id: adminJabId,
        division_id: null,
        status: 'Aktif',
        profile_completed: true,
      },
      {
        nim: '101011',
        password_hash: pwHash,
        full_name: 'Admin Kedua',
        nickname: 'Admin2',
        jabatan_id: adminJabId,
        division_id: null,
        status: 'Aktif',
        profile_completed: true,
      },
    ]);

    const adminForgot = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '101011',
        reason: 'Reset password admin kedua',
      }),
    });
    expect(adminForgot.status).toBe(201);
    const adminReqId = (
      (await adminForgot.json()) as { request: { id: string } }
    ).request.id;

    // 401 unauthenticated
    const unauthRes = await app.request(
      `/api/reset-password/${adminReqId}/regenerate`,
      { method: 'POST' }
    );
    expect(unauthRes.status).toBe(401);

    // 403 user without reset_pw.acc
    const staffCookie = await loginCookie(app, '1101210105', 'Password123!');
    const staffRes = await app.request(
      `/api/reset-password/${adminReqId}/regenerate`,
      { method: 'POST', headers: { Cookie: staffCookie } }
    );
    expect(staffRes.status).toBe(403);

    // 403 non-Admin (Koordinator Lab) cannot approve Admin reset request
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const koorApproveAdmin = await app.request(
      `/api/reset-password/${adminReqId}/approve`,
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(koorApproveAdmin.status).toBe(403);

    // Admin approves Admin2 reset request -> 200
    const adminCookie = await loginCookie(app, '101010', 'Password123!');
    const adminApprove = await app.request(
      `/api/reset-password/${adminReqId}/approve`,
      { method: 'POST', headers: { Cookie: adminCookie } }
    );
    expect(adminApprove.status).toBe(200);

    // Koordinator sees can_regenerate = false for Admin row & gets 403 on regenerate
    const koorListRes = await app.request('/api/reset-password?status=ALL', {
      headers: { Cookie: koorCookie },
    });
    const koorListJson = (await koorListRes.json()) as {
      requests: Array<{ id: string; can_regenerate: boolean }>;
    };
    expect(
      koorListJson.requests.find((r) => r.id === adminReqId)?.can_regenerate
    ).toBe(false);

    const koorRegenAdmin = await app.request(
      `/api/reset-password/${adminReqId}/regenerate`,
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(koorRegenAdmin.status).toBe(403);

    // Admin sees can_regenerate = true & can regenerate -> 200
    const adminListRes = await app.request('/api/reset-password?status=ALL', {
      headers: { Cookie: adminCookie },
    });
    const adminListJson = (await adminListRes.json()) as {
      requests: Array<{ id: string; can_regenerate: boolean }>;
    };
    expect(
      adminListJson.requests.find((r) => r.id === adminReqId)?.can_regenerate
    ).toBe(true);

    const adminRegen = await app.request(
      `/api/reset-password/${adminReqId}/regenerate`,
      { method: 'POST', headers: { Cookie: adminCookie } }
    );
    expect(adminRegen.status).toBe(200);
  });

  it('Scenario 4: Validation & conflict errors (400 invalid UUID, 404 not found, 409 PENDING/REJECTED/Non-Aktif)', async () => {
    const app = createApp({ db, rateLimiter, mediaService });
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    const badUuid = await app.request(
      '/api/reset-password/not-a-uuid/regenerate',
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(badUuid.status).toBe(400);

    const missingId = await app.request(
      '/api/reset-password/00000000-0000-4000-8000-000000000000/regenerate',
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(missingId.status).toBe(404);

    // PENDING -> 409 INVALID_STATUS
    const pendingRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim: '1101210088', reason: 'Pending check' }),
    });
    const pendingId = (
      (await pendingRes.json()) as { request: { id: string } }
    ).request.id;

    const regenPending = await app.request(
      `/api/reset-password/${pendingId}/regenerate`,
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(regenPending.status).toBe(409);
    expect(((await regenPending.json()) as { error: string }).error).toBe(
      'INVALID_STATUS'
    );

    // REJECTED -> 409 INVALID_STATUS
    const rejectRes = await app.request(
      `/api/reset-password/${pendingId}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: koorCookie,
        },
        body: JSON.stringify({ rejection_note: 'Verifikasi gagal' }),
      }
    );
    expect(rejectRes.status).toBe(200);

    const regenRejected = await app.request(
      `/api/reset-password/${pendingId}/regenerate`,
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(regenRejected.status).toBe(409);
    expect(((await regenRejected.json()) as { error: string }).error).toBe(
      'INVALID_STATUS'
    );

    // APPROVED but assistant becomes Non-Aktif -> 409 ACCOUNT_INACTIVE & can_regenerate = false
    const forgotActive = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim: '1101210105', reason: 'Before inactive' }),
    });
    const activeReqId = (
      (await forgotActive.json()) as { request: { id: string } }
    ).request.id;

    const appActive = await app.request(
      `/api/reset-password/${activeReqId}/approve`,
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(appActive.status).toBe(200);

    await db
      .update(assistants)
      .set({ status: 'Non-Aktif' })
      .where(eq(assistants.nim, '1101210105'));

    const listInactive = await app.request('/api/reset-password?status=ALL', {
      headers: { Cookie: koorCookie },
    });
    const listInactiveJson = (await listInactive.json()) as {
      requests: Array<{
        id: string;
        can_regenerate: boolean;
        assistant_status: string;
      }>;
    };
    const inactiveRow = listInactiveJson.requests.find(
      (r) => r.id === activeReqId
    );
    expect(inactiveRow?.assistant_status).toBe('Non-Aktif');
    expect(inactiveRow?.can_regenerate).toBe(false);

    const regenInactive = await app.request(
      `/api/reset-password/${activeReqId}/regenerate`,
      { method: 'POST', headers: { Cookie: koorCookie } }
    );
    expect(regenInactive.status).toBe(409);
    expect(((await regenInactive.json()) as { error: string }).error).toBe(
      'ACCOUNT_INACTIVE'
    );
  });
});
