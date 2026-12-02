import bcrypt from 'bcryptjs';
import { and, eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALL_DIVISIONS_SENTINEL, PROKER_RULE_KEYS } from '@mobcomm/shared';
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
  prokerTasks,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';

function extractCookieHeader(res: Response): string {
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
    throw new Error(`Login failed for ${nim}: ${res.status}`);
  }
  return extractCookieHeader(res);
}

describe('M12 — Hardening RBAC Proker Granular & Built-In Semua Divisi E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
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
        task_status_requests,
        proker_tasks,
        proker_members,
        proker_divisions,
        prokers,
        agent_tokens,
        sessions,
        password_reset_requests,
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
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  async function seedUser(params: {
    nim: string;
    fullName: string;
    jabatanName: string;
    divisionId?: string | null;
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
        division_id: params.divisionId ?? null,
        status: 'Aktif',
        profile_completed: true,
      })
      .returning();
    return inserted!.id;
  }

  async function setupProkerFixture(app: ReturnType<typeof createApp>) {
    const adminId = await seedUser({
      nim: '101010',
      fullName: 'Admin Lab QA',
      jabatanName: 'Admin',
    });
    const kadivId = await seedUser({
      nim: '101012400227',
      fullName: 'Kadiv QA',
      jabatanName: 'Kepala Divisi',
    });
    const staffId = await seedUser({
      nim: '101012430032',
      fullName: 'Staff QA',
      jabatanName: 'Staff Divisi',
    });
    const intiId = await seedUser({
      nim: '101012400063',
      fullName: 'Inti QA',
      jabatanName: 'Sekretaris Lab',
    });
    const spareAssistantId = await seedUser({
      nim: '1101210199',
      fullName: 'Asisten Cadangan',
      jabatanName: 'Staff Divisi',
    });

    const [koorUser] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));
    const koorId = koorUser!.id;

    const adminCookie = await loginCookie(app, '101010', 'Password123!');
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');
    const kadivCookie = await loginCookie(app, '101012400227', 'Password123!');
    const staffCookie = await loginCookie(app, '101012430032', 'Password123!');
    const intiCookie = await loginCookie(app, '101012400063', 'Password123!');

    // Create Proker slot with Koor Lab as Penanggung Jawab
    const createRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Open Recruitment M12 QA',
        lead_assistant_id: koorId,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdProker = (await createRes.json()) as {
      proker: { id: string };
    };
    const prokerId = createdProker.proker.id;

    // Complete setup with 2 divisions and committee members
    const setupRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Open Recruitment M12 QA',
        description: 'Fixture M12 E2E',
        start_date: '2026-11-01',
        end_date: '2026-12-31',
        divisions: [
          { name: 'Acara', color: '#2563EB' },
          { name: 'Sponsor', color: '#D97706' },
        ],
        member_assistant_ids: [intiId, kadivId, staffId],
      }),
    });
    expect(setupRes.status).toBe(200);

    const divs = await db
      .select()
      .from(prokerDivisions)
      .where(eq(prokerDivisions.proker_id, prokerId));
    const divAcara = divs.find((d) => d.name === 'Acara')!;
    const divSponsor = divs.find((d) => d.name === 'Sponsor')!;

    // Assign roles: Inti -> INTI, Kadiv -> Kepala Divisi Acara, Staff -> Staff Divisi Acara
    const assignInti = await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        assistant_id: intiId,
        proker_role: 'Inti',
        proker_division_id: null,
      }),
    });
    expect(assignInti.status).toBe(200);

    const assignKadiv = await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        assistant_id: kadivId,
        proker_role: 'Kepala Divisi',
        proker_division_id: divAcara.id,
      }),
    });
    expect(assignKadiv.status).toBe(200);

    const assignStaff = await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        assistant_id: staffId,
        proker_role: 'Staff Divisi',
        proker_division_id: divAcara.id,
      }),
    });
    expect(assignStaff.status).toBe(200);

    // Seed 1 task in Acara & 1 task in Sponsor
    const acaraTaskRes = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Rundown Opening',
        target_division_id: divAcara.id,
        due_date: '2026-12-10',
      }),
    });
    expect(acaraTaskRes.status).toBe(201);
    const acaraTaskPayload = (await acaraTaskRes.json()) as {
      task: { id: string };
    };

    const sponsorTaskRes = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Proposal Sponsorship',
        target_division_id: divSponsor.id,
        due_date: '2026-12-12',
      }),
    });
    expect(sponsorTaskRes.status).toBe(201);
    const sponsorTaskPayload = (await sponsorTaskRes.json()) as {
      task: { id: string };
    };

    return {
      prokerId,
      divAcara,
      divSponsor,
      acaraTaskId: acaraTaskPayload.task.id,
      sponsorTaskId: sponsorTaskPayload.task.id,
      ids: { adminId, koorId, intiId, kadivId, staffId, spareAssistantId },
      cookies: {
        adminCookie,
        koorCookie,
        bendaharaCookie,
        intiCookie,
        kadivCookie,
        staffCookie,
      },
    };
  }

  it('Scenario 1: /settings RBAC matrix exposes all 10 PROKER_RULE_KEYS and enforces per-rule allowed levels', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(100, 60_000),
    });
    const adminId = await seedUser({
      nim: '101010',
      fullName: 'Admin QA',
      jabatanName: 'Admin',
    });
    expect(adminId).toBeTruthy();
    const adminCookie = await loginCookie(app, '101010', 'Password123!');

    const rbacRes = await app.request('/api/settings/rbac', {
      headers: { Cookie: adminCookie },
    });
    expect(rbacRes.status).toBe(200);
    const rbacData = (await rbacRes.json()) as {
      proker_role_permissions: Array<{
        proker_role: string;
        rule_key: string;
        access_level: string;
      }>;
    };

    // 4 roles x 10 rules = 40 entries
    expect(rbacData.proker_role_permissions).toHaveLength(
      4 * PROKER_RULE_KEYS.length
    );
    for (const ruleKey of PROKER_RULE_KEYS) {
      const matches = rbacData.proker_role_permissions.filter(
        (r) => r.rule_key === ruleKey
      );
      expect(matches).toHaveLength(4);
    }

    // Invalid rule_key / access_level combination returns 400
    const badLevelRes = await app.request('/api/settings/rbac/proker-role', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        proker_role: 'KEPALA_DIVISI',
        rule_key: 'proker.panitia.add',
        access_level: 'CRUD',
      }),
    });
    expect(badLevelRes.status).toBe(400);

    const badVisibilityRes = await app.request(
      '/api/settings/rbac/proker-role',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({
          proker_role: 'STAFF_DIVISI',
          rule_key: 'proker.kanban.visibility',
          access_level: 'ALLOWED',
        }),
      }
    );
    expect(badVisibilityRes.status).toBe(400);

    // Valid rule update succeeds & persists
    const okRes = await app.request('/api/settings/rbac/proker-role', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        proker_role: 'KEPALA_DIVISI',
        rule_key: 'proker.panitia.add',
        access_level: 'ALLOWED',
      }),
    });
    expect(okRes.status).toBe(200);

    const verifyRes = await app.request('/api/settings/rbac', {
      headers: { Cookie: adminCookie },
    });
    const verifyData = (await verifyRes.json()) as {
      proker_role_permissions: Array<{
        proker_role: string;
        rule_key: string;
        access_level: string;
      }>;
    };
    const updated = verifyData.proker_role_permissions.find(
      (r) =>
        r.proker_role === 'KEPALA_DIVISI' &&
        r.rule_key === 'proker.panitia.add'
    );
    expect(updated?.access_level).toBe('ALLOWED');
  });

  it('Scenario 2: proker.manager = ALLOWED on Kepala Divisi does not leak cross-division visibility or Proker Settings edit/delete', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(100, 60_000),
    });
    const fx = await setupProkerFixture(app);

    // Force-grant proker.manager = ALLOWED on Kepala Divisi's Jabatan
    const kadivJabatanId = jabatanMap.get('Kepala Divisi')!;
    await db
      .update(jabatanPermissions)
      .set({ access_level: 'ALLOWED' })
      .where(
        and(
          eq(jabatanPermissions.jabatan_id, kadivJabatanId),
          eq(jabatanPermissions.rule_key, 'proker.manager')
        )
      );

    // Kadiv is an actual committee member (Kepala Divisi Acara) -> proker_role rules govern!
    const detailRes = await app.request(`/api/prokers/${fx.prokerId}`, {
      headers: { Cookie: fx.cookies.kadivCookie },
    });
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      current_member_access: {
        can_view_all_divisions_kanban: boolean;
        can_view_all_divisions_progress: boolean;
        can_view_all_divisions_calendar: boolean;
        can_view_settings: boolean;
        can_manage_settings: boolean;
      };
      tasks: Array<{ id: string }>;
      calendar_tasks: Array<{ id: string }>;
      progress_by_division: Array<{ division: { id: string } }>;
    };

    expect(detail.current_member_access.can_view_all_divisions_kanban).toBe(false);
    expect(detail.current_member_access.can_view_all_divisions_progress).toBe(false);
    expect(detail.current_member_access.can_view_all_divisions_calendar).toBe(false);
    expect(detail.current_member_access.can_view_settings).toBe(false);
    expect(detail.current_member_access.can_manage_settings).toBe(false);

    // Only Acara task visible; Sponsor task completely absent
    expect(detail.tasks.map((t) => t.id)).toEqual([fx.acaraTaskId]);
    expect(detail.calendar_tasks.map((t) => t.id)).toEqual([fx.acaraTaskId]);
    expect(
      detail.progress_by_division.some((p) => p.division.id === fx.divSponsor.id)
    ).toBe(false);

    // Kadiv cannot create task in Sponsor division
    const createSponsorTaskRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.kadivCookie,
        },
        body: JSON.stringify({
          title: 'Illegal Cross Div Task',
          target_division_id: fx.divSponsor.id,
        }),
      }
    );
    expect(createSponsorTaskRes.status).toBe(403);

    // Kadiv cannot update Proker Settings info, status, or delete
    const infoRes = await app.request(
      `/api/prokers/${fx.prokerId}/settings/info`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.kadivCookie,
        },
        body: JSON.stringify({ name: 'Hijacked Name' }),
      }
    );
    expect(infoRes.status).toBe(403);

    const statusRes = await app.request(
      `/api/prokers/${fx.prokerId}/settings/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.kadivCookie,
        },
        body: JSON.stringify({ status: 'PAUSED' }),
      }
    );
    expect(statusRes.status).toBe(403);

    const delRes = await app.request(`/api/prokers/${fx.prokerId}`, {
      method: 'DELETE',
      headers: { Cookie: fx.cookies.kadivCookie },
    });
    expect(delRes.status).toBe(403);

    // Meanwhile, non-member Wakil Koordinator (proker.manager = ALLOWED) retains read-only oversight
    await seedUser({
      nim: '1101210200',
      fullName: 'Wakil Koor Oversight',
      jabatanName: 'Wakil Koordinator',
    });
    const wakilCookie = await loginCookie(app, '1101210200', 'Password123!');
    const nonMemberRes = await app.request(`/api/prokers/${fx.prokerId}`, {
      headers: { Cookie: wakilCookie },
    });
    expect(nonMemberRes.status).toBe(200);
    const nonMemberDetail = (await nonMemberRes.json()) as {
      current_member_access: {
        can_view_all_divisions_kanban: boolean;
        can_view_settings: boolean;
        can_manage_settings: boolean;
      };
      tasks: Array<{ id: string }>;
    };
    expect(nonMemberDetail.current_member_access.can_view_all_divisions_kanban).toBe(true);
    expect(nonMemberDetail.current_member_access.can_view_settings).toBe(true);
    expect(nonMemberDetail.current_member_access.can_manage_settings).toBe(false);
    expect(nonMemberDetail.tasks).toHaveLength(2);
  });

  it('Scenario 3: Splits proker.panitia.add (new members) from proker.panitia (edit/remove)', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(100, 60_000),
    });
    const fx = await setupProkerFixture(app);

    // Default: KEPALA_DIVISI has panitia=VIEW_ONLY & panitia.add=DENIED
    const deniedAddRes = await app.request(
      `/api/prokers/${fx.prokerId}/members`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.kadivCookie,
        },
        body: JSON.stringify({
          assistant_id: fx.ids.spareAssistantId,
          proker_role: 'Staff Divisi',
          proker_division_id: fx.divAcara.id,
        }),
      }
    );
    expect(deniedAddRes.status).toBe(403);

    // Enable proker.panitia.add = ALLOWED while keeping proker.panitia = VIEW_ONLY
    const toggleRes = await app.request('/api/settings/rbac/proker-role', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: fx.cookies.adminCookie,
      },
      body: JSON.stringify({
        proker_role: 'KEPALA_DIVISI',
        rule_key: 'proker.panitia.add',
        access_level: 'ALLOWED',
      }),
    });
    expect(toggleRes.status).toBe(200);

    const detailRes = await app.request(`/api/prokers/${fx.prokerId}`, {
      headers: { Cookie: fx.cookies.kadivCookie },
    });
    const detail = (await detailRes.json()) as {
      current_member_access: {
        can_add_panitia: boolean;
        can_manage_panitia: boolean;
      };
      members: Array<{ id: string; assistant_id: string }>;
    };
    expect(detail.current_member_access.can_add_panitia).toBe(true);
    expect(detail.current_member_access.can_manage_panitia).toBe(false);

    // Kadiv can fetch candidates & add NEW member
    const candRes = await app.request(
      `/api/prokers/candidates?proker_id=${fx.prokerId}`,
      { headers: { Cookie: fx.cookies.kadivCookie } }
    );
    expect(candRes.status).toBe(200);

    const addNewRes = await app.request(
      `/api/prokers/${fx.prokerId}/members`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.kadivCookie,
        },
        body: JSON.stringify({
          assistant_id: fx.ids.spareAssistantId,
          proker_role: 'Staff Divisi',
          proker_division_id: fx.divAcara.id,
        }),
      }
    );
    expect(addNewRes.status).toBe(200);

    // Kadiv still CANNOT edit existing member's role or remove them
    const editExistingRes = await app.request(
      `/api/prokers/${fx.prokerId}/members`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.kadivCookie,
        },
        body: JSON.stringify({
          assistant_id: fx.ids.staffId,
          proker_role: 'Kepala Divisi',
          proker_division_id: fx.divSponsor.id,
        }),
      }
    );
    expect(editExistingRes.status).toBe(403);

    const staffMember = detail.members.find(
      (m) => m.assistant_id === fx.ids.staffId
    )!;
    const delMemberRes = await app.request(
      `/api/prokers/${fx.prokerId}/members/${staffMember.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: fx.cookies.kadivCookie },
      }
    );
    expect(delMemberRes.status).toBe(403);
  });

  it('Scenario 4: Enforces VIEW_ONLY block on progress-requests & 2-layer Progress/Calendar permissions + due-date editing', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(100, 60_000),
    });
    const fx = await setupProkerFixture(app);

    // Set STAFF_DIVISI proker.kanban = VIEW_ONLY (cannot submit progress requests!)
    const setViewOnly = await app.request('/api/settings/rbac/proker-role', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: fx.cookies.adminCookie,
      },
      body: JSON.stringify({
        proker_role: 'STAFF_DIVISI',
        rule_key: 'proker.kanban',
        access_level: 'VIEW_ONLY',
      }),
    });
    expect(setViewOnly.status).toBe(200);

    // Staff blocked from submitting progress request (403) and from editing due-date (403)
    const blockedReqRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks/${fx.acaraTaskId}/progress-requests`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.staffCookie,
        },
        body: JSON.stringify({
          target_status: 'In Progress',
          progress_description: 'Mencoba ajukan saat View Only',
        }),
      }
    );
    expect(blockedReqRes.status).toBe(403);

    const blockedDueRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks/${fx.acaraTaskId}/due-date`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.staffCookie,
        },
        body: JSON.stringify({ due_date: '2026-12-20' }),
      }
    );
    expect(blockedDueRes.status).toBe(403);

    // Re-enable SUBMIT_PROGRESS for Staff and submit a progress request on Acara task
    await app.request('/api/settings/rbac/proker-role', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: fx.cookies.adminCookie,
      },
      body: JSON.stringify({
        proker_role: 'STAFF_DIVISI',
        rule_key: 'proker.kanban',
        access_level: 'SUBMIT_PROGRESS',
      }),
    });
    const staffReqRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks/${fx.acaraTaskId}/progress-requests`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.staffCookie,
        },
        body: JSON.stringify({
          target_status: 'Done',
          progress_description: 'Rundown sudah rampung 100%',
        }),
      }
    );
    expect(staffReqRes.status).toBe(201);
    const createdReq = (await staffReqRes.json()) as {
      status_request: { id: string };
    };

    // Upgrade KEPALA_DIVISI Progress & Calendar to ALL_DIVISIONS + MANAGE while keeping Kanban OWN_DIVISION
    for (const [rule_key, access_level] of [
      ['proker.progress.visibility', 'ALL_DIVISIONS'],
      ['proker.progress.manage', 'MANAGE'],
      ['proker.calendar.visibility', 'ALL_DIVISIONS'],
      ['proker.calendar.manage', 'MANAGE'],
    ] as const) {
      const r = await app.request('/api/settings/rbac/proker-role', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.adminCookie,
        },
        body: JSON.stringify({
          proker_role: 'KEPALA_DIVISI',
          rule_key,
          access_level,
        }),
      });
      expect(r.status).toBe(200);
    }

    const kadivViewRes = await app.request(`/api/prokers/${fx.prokerId}`, {
      headers: { Cookie: fx.cookies.kadivCookie },
    });
    const kadivView = (await kadivViewRes.json()) as {
      current_member_access: {
        can_view_all_divisions_kanban: boolean;
        can_view_all_divisions_progress: boolean;
        can_manage_progress: boolean;
        can_view_all_divisions_calendar: boolean;
        can_manage_calendar: boolean;
      };
      tasks: Array<{ id: string }>;
      calendar_tasks: Array<{ id: string }>;
      progress_by_division: Array<{ division: { id: string } }>;
    };

    // Kanban stays OWN_DIVISION, Progress & Calendar show BOTH divisions!
    expect(kadivView.current_member_access.can_view_all_divisions_kanban).toBe(false);
    expect(kadivView.tasks.map((t) => t.id)).toEqual([fx.acaraTaskId]);
    expect(kadivView.current_member_access.can_view_all_divisions_progress).toBe(true);
    expect(kadivView.current_member_access.can_manage_progress).toBe(true);
    expect(kadivView.progress_by_division).toHaveLength(2);
    expect(kadivView.current_member_access.can_view_all_divisions_calendar).toBe(true);
    expect(kadivView.current_member_access.can_manage_calendar).toBe(true);
    expect(kadivView.calendar_tasks).toHaveLength(2);

    // Kadiv can edit due date via PATCH .../due-date & approve progress request
    const dueUpdateRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks/${fx.acaraTaskId}/due-date`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.kadivCookie,
        },
        body: JSON.stringify({ due_date: '2026-12-22' }),
      }
    );
    expect(dueUpdateRes.status).toBe(200);
    const updatedTaskPayload = (await dueUpdateRes.json()) as {
      task: { due_date: string };
    };
    expect(updatedTaskPayload.task.due_date).toBe('2026-12-22');

    const approveRes = await app.request(
      `/api/prokers/${fx.prokerId}/progress-requests/${createdReq.status_request.id}/approve`,
      {
        method: 'POST',
        headers: { Cookie: fx.cookies.kadivCookie },
      }
    );
    expect(approveRes.status).toBe(200);
  });

  it('Scenario 5: Built-in Semua Divisi (ALL_DIVISIONS) task needs no fake proker_divisions row and enforces View Only vs Submit Progress + badge retention', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(100, 60_000),
    });
    const fx = await setupProkerFixture(app);

    // Penanggung Jawab creates native Semua Divisi task
    const createAllDivRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.koorCookie,
        },
        body: JSON.stringify({
          title: 'Rapat Koordinasi Seluruh Panitia',
          target_division_id: ALL_DIVISIONS_SENTINEL,
          due_date: '2026-12-15',
        }),
      }
    );
    expect(createAllDivRes.status).toBe(201);
    const createAllDivPayload = (await createAllDivRes.json()) as {
      task: {
        id: string;
        is_all_divisions: boolean;
        target_division_id: string | null;
      };
    };
    const allDivTask = createAllDivPayload.task;
    expect(allDivTask.is_all_divisions).toBe(true);
    expect(allDivTask.target_division_id).toBeNull();

    // No fake "Semua Divisi" row exists in proker_divisions table
    const divRows = await db
      .select()
      .from(prokerDivisions)
      .where(eq(prokerDivisions.proker_id, fx.prokerId));
    expect(divRows.some((d) => d.name.toLowerCase().includes('semua'))).toBe(false);

    // Staff under OWN_DIVISION still sees the built-in Semua Divisi task
    // Default STAFF_DIVISI proker.kanban.all_divisions_task = VIEW_ONLY (Reminder)
    const staffBeforeRes = await app.request(`/api/prokers/${fx.prokerId}`, {
      headers: { Cookie: fx.cookies.staffCookie },
    });
    const staffBefore = (await staffBeforeRes.json()) as {
      current_member_access: { can_submit_all_divisions_task: boolean };
      tasks: Array<{ id: string; is_all_divisions: boolean; division: { name: string } }>;
      progress_by_division: Array<{ division: { id: string; name: string } }>;
    };
    expect(staffBefore.current_member_access.can_submit_all_divisions_task).toBe(false);
    const staffAllDivCard = staffBefore.tasks.find((t) => t.id === allDivTask.id);
    expect(staffAllDivCard?.division.name).toBe('Semua Divisi');
    expect(
      staffBefore.progress_by_division.some(
        (p) => p.division.id === ALL_DIVISIONS_SENTINEL
      )
    ).toBe(true);

    // Staff cannot submit progress on Semua Divisi task while VIEW_ONLY -> 403
    const blockedSubmitRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks/${allDivTask.id}/progress-requests`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.staffCookie,
        },
        body: JSON.stringify({
          target_status: 'Done',
          progress_description: 'Mencoba ACC reminder',
        }),
      }
    );
    expect(blockedSubmitRes.status).toBe(403);

    // Admin allows STAFF_DIVISI to SUBMIT_PROGRESS on Semua Divisi tasks
    const allowAllDivSubmit = await app.request(
      '/api/settings/rbac/proker-role',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.adminCookie,
        },
        body: JSON.stringify({
          proker_role: 'STAFF_DIVISI',
          rule_key: 'proker.kanban.all_divisions_task',
          access_level: 'SUBMIT_PROGRESS',
        }),
      }
    );
    expect(allowAllDivSubmit.status).toBe(200);

    // Staff submits progress request -> 201
    const okSubmitRes = await app.request(
      `/api/prokers/${fx.prokerId}/tasks/${allDivTask.id}/progress-requests`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: fx.cookies.staffCookie,
        },
        body: JSON.stringify({
          target_status: 'Done',
          progress_description: 'Notulensi rapat sudah diunggah',
        }),
      }
    );
    expect(okSubmitRes.status).toBe(201);
    const reqPayload = (await okSubmitRes.json()) as {
      status_request: { id: string };
    };

    // Verify division badge "Semua Divisi" remains intact alongside pending ACC state
    const staffPendingRes = await app.request(`/api/prokers/${fx.prokerId}`, {
      headers: { Cookie: fx.cookies.staffCookie },
    });
    const staffPending = (await staffPendingRes.json()) as {
      tasks: Array<{
        id: string;
        is_all_divisions: boolean;
        division: { name: string };
        status_requests: Array<{ id: string; approval_status: string }>;
      }>;
    };
    const pendingCard = staffPending.tasks.find((t) => t.id === allDivTask.id)!;
    expect(pendingCard.is_all_divisions).toBe(true);
    expect(pendingCard.division.name).toBe('Semua Divisi');
    expect(
      pendingCard.status_requests.some(
        (r) =>
          r.id === reqPayload.status_request.id &&
          r.approval_status === 'PENDING'
      )
    ).toBe(true);

    // Penanggung Jawab approves -> status becomes Done, division stays Semua Divisi
    const approveRes = await app.request(
      `/api/prokers/${fx.prokerId}/progress-requests/${reqPayload.status_request.id}/approve`,
      {
        method: 'POST',
        headers: { Cookie: fx.cookies.koorCookie },
      }
    );
    expect(approveRes.status).toBe(200);

    const [dbTask] = await db
      .select()
      .from(prokerTasks)
      .where(eq(prokerTasks.id, allDivTask.id));
    expect(dbTask?.status).toBe('Done');
    expect(dbTask?.is_all_divisions).toBe(true);
    expect(dbTask?.target_division_id).toBeNull();
  });
});
