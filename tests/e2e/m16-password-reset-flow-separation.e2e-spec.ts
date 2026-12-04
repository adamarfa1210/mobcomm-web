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

describe('M16 — Separate Temporary Password Reset Flow from Initial Onboarding (Real PostgreSQL)', () => {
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
      path.join(os.tmpdir(), 'mobcomm-m16-uploads-')
    );
    mediaService = new MediaStorageService(
      new LocalDiskStorageAdapter(tempUploadDir)
    );
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        agent_tokens,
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
  ): Promise<{ cookie: string; body: Record<string, unknown> }> {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim, password }),
    });
    if (res.status !== 200) {
      throw new Error(`Expected 200 login for ${nim}, got ${res.status}`);
    }
    return {
      cookie: extractCookie(res.headers.get('set-cookie')),
      body: (await res.json()) as Record<string, unknown>,
    };
  }

  it('Scenario 1: Existing assistant with assistant_code = null resets password via /complete-password-reset while keeping profile_completed = true, assistant_code = null, and locking portal/MCP until completed', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Create MCP token before password reset while account 1101210088 is active & completed
    const initialAuth = await loginCookie(app, '1101210088', 'Password123!');
    const mcpTokenRes = await app.request('/api/profile/mcp-tokens', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: initialAuth.cookie,
      },
      body: JSON.stringify({ name: 'm16-test-token' }),
    });
    expect(mcpTokenRes.status).toBe(201);
    const rawMcpToken = (
      (await mcpTokenRes.json()) as { raw_token: string }
    ).raw_token;

    // Assistant 1101210088 (assistant_code = null, profile_completed = true) submits forgot-password
    const forgotRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210088',
        reason: 'Lupa password setelah ganti laptop',
      }),
    });
    expect(forgotRes.status).toBe(201);
    const reqId = ((await forgotRes.json()) as { request: { id: string } })
      .request.id;

    // Koordinator approves -> generates Mob-... and sets must_change_password = true WITHOUT clearing profile_completed
    const koorAuth = await loginCookie(app, '1101210001', 'Password123!');
    const approveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorAuth.cookie },
    });
    expect(approveRes.status).toBe(200);
    const tempPw = (
      (await approveRes.json()) as { temporary_password: string }
    ).temporary_password;
    expect(tempPw.startsWith('Mob-')).toBe(true);

    // Master Asisten display_status remains 'Aktif' (NOT demoted to 'Onboarding')
    const assistantsRes = await app.request('/api/assistants', {
      headers: { Cookie: koorAuth.cookie },
    });
    expect(assistantsRes.status).toBe(200);
    const assistantsJson = (await assistantsRes.json()) as {
      assistants: Array<{
        nim: string;
        assistant_code: string | null;
        profile_completed: boolean;
        display_status: string;
      }>;
    };
    const nabilaRow = assistantsJson.assistants.find(
      (a) => a.nim === '1101210088'
    );
    expect(nabilaRow?.profile_completed).toBe(true);
    expect(nabilaRow?.display_status).toBe('Aktif');
    expect(nabilaRow?.assistant_code).toBeNull();

    // Old session was revoked and MCP token is blocked while must_change_password = true
    const blockedMcpRes = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${rawMcpToken}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(blockedMcpRes.status).toBe(403);

    // Login with temporary password -> onboarding_required: true AND password_change_only: true
    const tempLogin = await loginCookie(app, '1101210088', tempPw);
    expect(tempLogin.body.onboarding_required).toBe(true);
    expect(tempLogin.body.password_change_only).toBe(true);
    expect(
      (tempLogin.body.user as { must_change_password: boolean })
        .must_change_password
    ).toBe(true);

    // Portal endpoints remain blocked (403 ONBOARDING_REQUIRED) until temporary password is changed
    const blockedPortalRes = await app.request('/api/profile', {
      headers: { Cookie: tempLogin.cookie },
    });
    expect(blockedPortalRes.status).toBe(403);

    // Existing assistant cannot overwrite assistant_code via /complete-onboarding -> 409
    const bypassOnboardRes = await app.request('/api/auth/complete-onboarding', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: tempLogin.cookie,
      },
      body: JSON.stringify({
        full_name: 'Nabila Safitri',
        nickname: 'Nabila',
        assistant_code: 'HCK',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2022',
        birth_date: '2003-08-21',
        whatsapp_number: '081344556677',
        instagram: '@nabilasaf',
        new_password: 'NewValidPassword1!',
        confirm_password: 'NewValidPassword1!',
      }),
    });
    expect(bypassOnboardRes.status).toBe(409);

    // Validation failures on /complete-password-reset (same as NIM, same as tempPw, mismatch)
    const nimPassRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tempLogin.cookie },
      body: JSON.stringify({
        new_password: '1101210088',
        confirm_password: '1101210088',
      }),
    });
    expect(nimPassRes.status).toBe(400);

    const sameTempRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tempLogin.cookie },
      body: JSON.stringify({
        new_password: tempPw,
        confirm_password: tempPw,
      }),
    });
    expect(sameTempRes.status).toBe(400);

    const mismatchRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tempLogin.cookie },
      body: JSON.stringify({
        new_password: 'NewValidPassword1!',
        confirm_password: 'DifferentPassword1!',
      }),
    });
    expect(mismatchRes.status).toBe(400);

    // Also open a second onboarding session to verify session revocation upon completion
    const extraSession = await loginCookie(app, '1101210088', tempPw);

    // Complete password reset succeeds even though assistant_code is null!
    const completeResetRes = await app.request(
      '/api/auth/complete-password-reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: tempLogin.cookie },
        body: JSON.stringify({
          new_password: 'NewValidPassword1!',
          confirm_password: 'NewValidPassword1!',
        }),
      }
    );
    expect(completeResetRes.status).toBe(200);
    const completeResetJson = (await completeResetRes.json()) as {
      user: {
        assistant_code: string | null;
        profile_completed: boolean;
        must_change_password: boolean;
      };
      onboarding_required: boolean;
      password_change_only: boolean;
    };
    expect(completeResetJson.onboarding_required).toBe(false);
    expect(completeResetJson.password_change_only).toBe(false);
    expect(completeResetJson.user.profile_completed).toBe(true);
    expect(completeResetJson.user.must_change_password).toBe(false);
    expect(completeResetJson.user.assistant_code).toBeNull();

    // Other session is revoked, current session unlocks portal & MCP, and regenerate is locked
    const extraMeRes = await app.request('/api/auth/me', {
      headers: { Cookie: extraSession.cookie },
    });
    expect(extraMeRes.status).toBe(401);

    const unlockedPortalRes = await app.request('/api/profile', {
      headers: { Cookie: tempLogin.cookie },
    });
    expect(unlockedPortalRes.status).toBe(200);

    const unlockedMcpRes = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${rawMcpToken}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    expect(unlockedMcpRes.status).toBe(200);

    const regenLockedRes = await app.request(
      `/api/reset-password/${reqId}/regenerate`,
      {
        method: 'POST',
        headers: { Cookie: koorAuth.cookie },
      }
    );
    expect(regenLockedRes.status).toBe(409);
  });

  it('Scenario 2: Existing assistant with assistant_code = FJR preserves code after password reset', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    await db
      .update(assistants)
      .set({ assistant_code: 'FJR' })
      .where(eq(assistants.nim, '1101210105'));

    const forgotRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210105',
        reason: 'Lupa password setelah reinstall OS',
      }),
    });
    expect(forgotRes.status).toBe(201);
    const reqId = ((await forgotRes.json()) as { request: { id: string } })
      .request.id;

    const koorAuth = await loginCookie(app, '1101210001', 'Password123!');
    const approveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorAuth.cookie },
    });
    const tempPw = (
      (await approveRes.json()) as { temporary_password: string }
    ).temporary_password;

    const tempLogin = await loginCookie(app, '1101210105', tempPw);
    const resetRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tempLogin.cookie },
      body: JSON.stringify({
        new_password: 'DimasNewPassword9!',
        confirm_password: 'DimasNewPassword9!',
      }),
    });
    expect(resetRes.status).toBe(200);
    const resetJson = (await resetRes.json()) as {
      user: { assistant_code: string | null };
    };
    expect(resetJson.user.assistant_code).toBe('FJR');
  });

  it('Scenario 3: Brand-new assistant (profile_completed = false) cannot bypass Kode Asisten via /complete-password-reset, even after a password reset', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Seed user 1101210112 has profile_completed = false
    const firstLogin = await loginCookie(app, '1101210112', '1101210112');
    expect(firstLogin.body.onboarding_required).toBe(true);
    expect(firstLogin.body.password_change_only).toBe(false);

    // Cannot bypass onboarding via /complete-password-reset -> 403 ONBOARDING_REQUIRED
    const bypassRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: firstLogin.cookie },
      body: JSON.stringify({
        new_password: 'BypassPassword1!',
        confirm_password: 'BypassPassword1!',
      }),
    });
    expect(bypassRes.status).toBe(403);

    // Even if this un-onboarded account receives a password reset, password_change_only remains false
    const forgotRes = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nim: '1101210112',
        reason: 'Lupa password sebelum onboarding selesai',
      }),
    });
    expect(forgotRes.status).toBe(201);
    const reqId = ((await forgotRes.json()) as { request: { id: string } })
      .request.id;

    const koorAuth = await loginCookie(app, '1101210001', 'Password123!');
    const approveRes = await app.request(`/api/reset-password/${reqId}/approve`, {
      method: 'POST',
      headers: { Cookie: koorAuth.cookie },
    });
    const tempPw = (
      (await approveRes.json()) as { temporary_password: string }
    ).temporary_password;

    const tempLogin = await loginCookie(app, '1101210112', tempPw);
    expect(tempLogin.body.onboarding_required).toBe(true);
    expect(tempLogin.body.password_change_only).toBe(false);

    const stillBlockedBypass = await app.request(
      '/api/auth/complete-password-reset',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: tempLogin.cookie,
        },
        body: JSON.stringify({
          new_password: 'BypassPassword1!',
          confirm_password: 'BypassPassword1!',
        }),
      }
    );
    expect(stillBlockedBypass.status).toBe(403);

    // Completing full onboarding with 3-char assistant_code clears BOTH profile_completed & must_change_password
    const onboardRes = await app.request('/api/auth/complete-onboarding', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: tempLogin.cookie,
      },
      body: JSON.stringify({
        full_name: 'Raka Pratama',
        nickname: 'Raka',
        assistant_code: 'rkp',
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2025',
        birth_date: '2006-01-15',
        whatsapp_number: '081299001122',
        instagram: '@rakapratama',
        new_password: 'RakaPassword1!',
        confirm_password: 'RakaPassword1!',
      }),
    });
    expect(onboardRes.status).toBe(200);
    const onboardJson = (await onboardRes.json()) as {
      user: {
        assistant_code: string | null;
        profile_completed: boolean;
        must_change_password: boolean;
      };
      onboarding_required: boolean;
      password_change_only: boolean;
    };
    expect(onboardJson.user.assistant_code).toBe('RKP');
    expect(onboardJson.user.profile_completed).toBe(true);
    expect(onboardJson.user.must_change_password).toBe(false);
    expect(onboardJson.onboarding_required).toBe(false);
    expect(onboardJson.password_change_only).toBe(false);
  });

  it('Scenario 4: Idempotent migration repair backfill restores mid-reset full-biodata accounts without touching new onboarding accounts', async () => {
    const koorRow = (
      await db.select().from(assistants).where(eq(assistants.nim, '1101210001'))
    )[0]!;
    const nabilaRow = (
      await db.select().from(assistants).where(eq(assistants.nim, '1101210088'))
    )[0]!;
    const newRow = (
      await db.select().from(assistants).where(eq(assistants.nim, '1101210112'))
    )[0]!;

    // Simulate legacy M15 mid-reset state (like 101012530037 in production)
    const tempHash = await bcrypt.hash('Mob-TestLegacy1', 10);
    await db
      .update(assistants)
      .set({
        password_hash: tempHash,
        profile_completed: false,
        must_change_password: false,
        assistant_code: null,
      })
      .where(eq(assistants.id, nabilaRow.id));

    await db.insert(passwordResetRequests).values({
      assistant_id: nabilaRow.id,
      reason: 'Legacy M15 reset before M16',
      status: 'APPROVED',
      reviewed_by: koorRow.id,
    });

    // Also pre-fill only full_name on onboarding account (like M10 pre-fill) with null nickname
    await db
      .update(assistants)
      .set({ full_name: 'Calon Asisten Baru' })
      .where(eq(assistants.id, newRow.id));

    // Run idempotent migration twice
    await applySchemaMigrations(db);
    await applySchemaMigrations(db);

    const [repairedNabila] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.id, nabilaRow.id));
    const [untouchedNew] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.id, newRow.id));

    expect(repairedNabila?.profile_completed).toBe(true);
    expect(repairedNabila?.must_change_password).toBe(true);
    expect(repairedNabila?.assistant_code).toBeNull();

    expect(untouchedNew?.profile_completed).toBe(false);
    expect(untouchedNew?.must_change_password).toBe(false);
    expect(jabatanMap.size).toBeGreaterThan(0);
  });

  it('Scenario 5: Unauthenticated (401) and non-reset active account (409 PASSWORD_RESET_NOT_REQUIRED) guards on /complete-password-reset', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    const unauthRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        new_password: 'SomePassword1!',
        confirm_password: 'SomePassword1!',
      }),
    });
    expect(unauthRes.status).toBe(401);

    const normalAuth = await loginCookie(app, '1101210001', 'Password123!');
    const notReqRes = await app.request('/api/auth/complete-password-reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: normalAuth.cookie,
      },
      body: JSON.stringify({
        new_password: 'AnotherPassword1!',
        confirm_password: 'AnotherPassword1!',
      }),
    });
    expect(notReqRes.status).toBe(409);
    expect(((await notReqRes.json()) as { error: string }).error).toBe(
      'PASSWORD_RESET_NOT_REQUIRED'
    );
  });
});
