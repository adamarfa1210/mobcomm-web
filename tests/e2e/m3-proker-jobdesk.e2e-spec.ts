import { sql } from 'drizzle-orm';
import { eq } from 'drizzle-orm';
import type pg from 'pg';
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

describe('M3 — Proker & Jobdesk Management (Jira-Style) E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let rateLimiter: SlidingWindowRateLimiter;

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

  async function getAssistantIdByNim(nim: string): Promise<string> {
    const rows = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, nim));
    if (!rows[0]) {
      throw new Error(`Assistant ${nim} not found`);
    }
    return rows[0].id;
  }

  it('Scenario 1: Manager -> Ketua Pelaksana (15Q -> 15C-A/B) slot & setup workflow with RBAC enforcement', async () => {
    const app = createApp({ db, rateLimiter });

    // 1101210001 (Koordinator Lab) has proker.manager = ALLOWED
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    // 1101210088 (Bendahara Lab) has proker.manager = DENIED
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');
    // 1101210105 (Kepala Divisi, Dimas) will be appointed as Ketua Pelaksana
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    const dimasId = await getAssistantIdByNim('1101210105');
    const nabilaId = await getAssistantIdByNim('1101210088');

    // Non-Manager (Bendahara) attempts POST /api/prokers/slots -> 403 Forbidden
    const nonManagerSlotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: bendaharaCookie,
      },
      body: JSON.stringify({
        name: 'Proker Tanpa Izin Manager',
        lead_assistant_id: dimasId,
      }),
    });
    expect(nonManagerSlotRes.status).toBe(403);

    // Manager (Koordinator) creates slot & appoints Dimas as Ketua Pelaksana -> status PERLU_DILENGKAPI
    const createSlotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        name: 'Simposium Nasional 6G & IoT 2026',
        lead_assistant_id: dimasId,
      }),
    });
    expect(createSlotRes.status).toBe(201);
    const createdProker = (
      (await createSlotRes.json()) as {
        proker: { id: string; status: string; lead_assistant_id: string };
      }
    ).proker;
    expect(createdProker.status).toBe('PERLU_DILENGKAPI');
    expect(createdProker.lead_assistant_id).toBe(dimasId);

    // Another assistant (Nabila) attempts PATCH /api/prokers/:id/setup -> 403 Forbidden
    const unauthorizedSetupRes = await app.request(
      `/api/prokers/${createdProker.id}/setup`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: bendaharaCookie,
        },
        body: JSON.stringify({
          name: 'Simposium Nasional 6G & IoT 2026',
          start_date: '2026-11-10',
          end_date: '2026-12-15',
          divisions: [{ name: 'Divisi Acara', color: '#2563EB' }],
          member_assistant_ids: [nabilaId],
        }),
      }
    );
    expect(unauthorizedSetupRes.status).toBe(403);

    // Appointed Ketua Pelaksana (Dimas) completes setup (15C-A/B) -> status becomes BERJALAN
    const setupRes = await app.request(
      `/api/prokers/${createdProker.id}/setup`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: dimasCookie,
        },
        body: JSON.stringify({
          name: 'Simposium Nasional 6G & IoT 2026',
          description: 'Simposium tahunan riset jaringan seluler generasi ke-6',
          cover_image_url: '/uploads/proker-covers/simposium.webp',
          start_date: '2026-11-10',
          end_date: '2026-12-15',
          divisions: [
            { name: 'Divisi Acara', color: '#2563EB' },
            { name: 'Divisi Teknis', color: '#15803D' },
          ],
          member_assistant_ids: [nabilaId],
        }),
      }
    );
    expect(setupRes.status).toBe(200);
    const setupJson = (await setupRes.json()) as {
      proker: { status: string };
      divisions: Array<{ id: string; name: string }>;
    };
    expect(setupJson.proker.status).toBe('BERJALAN');
    expect(setupJson.divisions).toHaveLength(2);
  });

  it('Scenario 2: Panitia Role Proker & Division validation (400 if Staff Divisi has no division) and Division-only Task assignment', async () => {
    const app = createApp({ db, rateLimiter });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    const dimasId = await getAssistantIdByNim('1101210105');
    const nabilaId = await getAssistantIdByNim('1101210088');
    const adamId = await getAssistantIdByNim('1101210001');

    // Create and setup proker
    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Bootcamp Embedded IoT',
        lead_assistant_id: dimasId,
      }),
    });
    const prokerId = (
      (await slotRes.json()) as { proker: { id: string } }
    ).proker.id;

    const setupRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        name: 'Bootcamp Embedded IoT',
        start_date: '2026-11-01',
        end_date: '2026-11-30',
        divisions: [
          { name: 'Divisi Materi', color: '#2563EB' },
          { name: 'Divisi Logistik', color: '#B45309' },
        ],
        member_assistant_ids: [nabilaId, adamId],
      }),
    });
    const divisions = (
      (await setupRes.json()) as {
        divisions: Array<{ id: string; name: string }>;
      }
    ).divisions;
    const divMateriId = divisions[0]!.id;

    // Assigning Staff Divisi WITHOUT proker_division_id -> 400 Bad Request
    const invalidStaffRes = await app.request(
      `/api/prokers/${prokerId}/members`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({
          assistant_id: nabilaId,
          proker_role: 'Staff Divisi',
          proker_division_id: null,
        }),
      }
    );
    expect(invalidStaffRes.status).toBe(400);

    // Assigning Inti WITHOUT proker_division_id -> 200 OK (Inti has no division)
    const validIntiRes = await app.request(
      `/api/prokers/${prokerId}/members`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({
          assistant_id: adamId,
          proker_role: 'Inti',
          proker_division_id: null,
        }),
      }
    );
    expect(validIntiRes.status).toBe(200);

    // Assigning Staff Divisi WITH proker_division_id -> 200 OK
    const validStaffRes = await app.request(
      `/api/prokers/${prokerId}/members`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({
          assistant_id: nabilaId,
          proker_role: 'Staff Divisi',
          proker_division_id: divMateriId,
        }),
      }
    );
    expect(validStaffRes.status).toBe(200);

    // Creating a task without target_division_id -> 400 Bad Request
    const invalidTaskRes = await app.request(
      `/api/prokers/${prokerId}/tasks`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({
          title: 'Task Tanpa Divisi',
        }),
      }
    );
    expect(invalidTaskRes.status).toBe(400);

    // Creating a task pointing to valid target_division_id -> 201 Created
    const validTaskRes = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Susun Modul ESP32 & MQTT',
        target_division_id: divMateriId,
        description: 'Modul hands-on praktikum hari pertama',
        due_date: '2026-11-20',
      }),
    });
    expect(validTaskRes.status).toBe(201);
  });

  it('Scenario 3: Division visibility filtering, is_hidden, Staff progress request (15B-A/B) -> ACC to Done, and Paused mode (409)', async () => {
    const app = createApp({ db, rateLimiter });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const nabilaCookie = await loginCookie(app, '1101210088', 'Password123!');

    const dimasId = await getAssistantIdByNim('1101210105');
    const nabilaId = await getAssistantIdByNim('1101210088');

    // Create & setup proker
    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Kompetisi Antena & RF Nasional',
        lead_assistant_id: dimasId,
      }),
    });
    const prokerId = (
      (await slotRes.json()) as { proker: { id: string } }
    ).proker.id;

    const setupRes = await app.request(`/api/prokers/${prokerId}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        name: 'Kompetisi Antena & RF Nasional',
        start_date: '2026-11-01',
        end_date: '2026-12-30',
        divisions: [
          { name: 'Divisi Acara', color: '#2563EB' },
          { name: 'Divisi Sponsor', color: '#15803D' },
        ],
        member_assistant_ids: [nabilaId],
      }),
    });
    const divisions = (
      (await setupRes.json()) as {
        divisions: Array<{ id: string; name: string }>;
      }
    ).divisions;
    const divAcaraId = divisions[0]!.id;
    const divSponsorId = divisions[1]!.id;

    // Assign Nabila as Staff Divisi of Divisi Acara
    const nabilaMemberRes = await app.request(`/api/prokers/${prokerId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        assistant_id: nabilaId,
        proker_role: 'Staff Divisi',
        proker_division_id: divAcaraId,
      }),
    });
    const nabilaMemberId = (
      (await nabilaMemberRes.json()) as { member: { id: string } }
    ).member.id;

    // Dimas (Penanggung Jawab) creates 2 tasks in Divisi Acara and 1 task in Divisi Sponsor
    const t1Res = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Task Acara 1 (Public)',
        target_division_id: divAcaraId,
      }),
    });
    const taskAcara1Id = (
      (await t1Res.json()) as { task: { id: string } }
    ).task.id;

    const t2Res = await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Task Acara 2 (Will Be Hidden)',
        target_division_id: divAcaraId,
      }),
    });
    const taskAcara2Id = (
      (await t2Res.json()) as { task: { id: string } }
    ).task.id;

    await app.request(`/api/prokers/${prokerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Task Sponsor 1',
        target_division_id: divSponsorId,
      }),
    });

    // Hide Task Acara 2
    const hideRes = await app.request(
      `/api/prokers/${prokerId}/tasks/${taskAcara2Id}/hide`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({ is_hidden: true }),
      }
    );
    expect(hideRes.status).toBe(200);

    // Nabila (Staff Divisi Acara) fetches GET /api/prokers/:id -> only sees Task Acara 1 (not Sponsor task, not hidden task!)
    const nabilaViewRes = await app.request(`/api/prokers/${prokerId}`, {
      headers: { Cookie: nabilaCookie },
    });
    expect(nabilaViewRes.status).toBe(200);
    const nabilaView = (await nabilaViewRes.json()) as {
      tasks: Array<{ id: string; title: string }>;
      progress_by_division: Array<{
        division: { id: string };
        tasks: Array<{ id: string }>;
      }>;
    };
    expect(nabilaView.tasks).toHaveLength(1);
    expect(nabilaView.tasks[0]?.id).toBe(taskAcara1Id);
    // M12: With proker.progress.visibility = OWN_DIVISION, other divisions are completely omitted from progress_by_division
    const sponsorProg = nabilaView.progress_by_division.find(
      (p) => p.division.id === divSponsorId
    );
    expect(sponsorProg).toBeUndefined();

    // Nabila tries direct status update -> 403 Forbidden (must submit progress approval)
    const directDenied = await app.request(
      `/api/prokers/${prokerId}/tasks/${taskAcara1Id}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: nabilaCookie },
        body: JSON.stringify({ status: 'Done' }),
      }
    );
    expect(directDenied.status).toBe(403);

    // Nabila submits progress request (15B-A/B) -> 201 Created (PENDING)
    const submitProgRes = await app.request(
      `/api/prokers/${prokerId}/tasks/${taskAcara1Id}/progress-requests`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: nabilaCookie },
        body: JSON.stringify({
          target_status: 'Done',
          progress_description: 'Rundown acara dan TOR pemateri sudah selesai disetujui',
          image_urls: ['/uploads/proker-tasks/tor-bukti.webp'],
          external_links: ['https://docs.google.com/document/d/tor-5g'],
        }),
      }
    );
    expect(submitProgRes.status).toBe(201);
    const requestId = (
      (await submitProgRes.json()) as { status_request: { id: string } }
    ).status_request.id;

    // Dimas (Penanggung Jawab) approves progress request -> task becomes Done
    const approveProgRes = await app.request(
      `/api/prokers/${prokerId}/progress-requests/${requestId}/approve`,
      {
        method: 'POST',
        headers: { Cookie: dimasCookie },
      }
    );
    expect(approveProgRes.status).toBe(200);
    const approveJson = (await approveProgRes.json()) as {
      task: { status: string };
    };
    expect(approveJson.task.status).toBe('Done');

    // Dimas sets Proker status to PAUSED (10F-B)
    const pauseRes = await app.request(
      `/api/prokers/${prokerId}/settings/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({ status: 'PAUSED' }),
      }
    );
    expect(pauseRes.status).toBe(200);

    // While PAUSED, any task mutation is rejected with 409 Conflict
    const pausedMutationRes = await app.request(
      `/api/prokers/${prokerId}/tasks`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({
          title: 'Task Baru Saat Paused',
          target_division_id: divAcaraId,
        }),
      }
    );
    expect(pausedMutationRes.status).toBe(409);

    // BUG-013: Removing committee member while PAUSED is also rejected with 409 Conflict
    const pausedMemberDeleteRes = await app.request(
      `/api/prokers/${prokerId}/members/${nabilaMemberId}`,
      {
        method: 'DELETE',
        headers: { Cookie: dimasCookie },
      }
    );
    expect(pausedMemberDeleteRes.status).toBe(409);

    // BUG-012: Invalid UUID param returns 400 INVALID_ID (never 500)
    const invalidUuidRes = await app.request('/api/prokers/not-a-uuid', {
      headers: { Cookie: dimasCookie },
    });
    expect(invalidUuidRes.status).toBe(400);
  });

  it('Scenario 4: Regression BUG-001 (cross-division & cross-proker IDOR) and BUG-003 (re-setup guard 409)', async () => {
    const app = createApp({ db, rateLimiter });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const nabilaCookie = await loginCookie(app, '1101210088', 'Password123!');

    const koorId = await getAssistantIdByNim('1101210001');
    const dimasId = await getAssistantIdByNim('1101210105');
    const nabilaId = await getAssistantIdByNim('1101210088');

    // Create & setup Proker 1 (Lead: Dimas) with Divisi A & Divisi B
    const slot1Res = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker 1 Isolasi Divisi',
        lead_assistant_id: dimasId,
      }),
    });
    const proker1Id = (
      (await slot1Res.json()) as { proker: { id: string } }
    ).proker.id;

    const setup1Res = await app.request(`/api/prokers/${proker1Id}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        name: 'Proker 1 Isolasi Divisi',
        start_date: '2026-11-01',
        end_date: '2026-12-30',
        divisions: [
          { name: 'Divisi A', color: '#2563EB' },
          { name: 'Divisi B', color: '#15803D' },
        ],
        member_assistant_ids: [nabilaId, koorId],
      }),
    });
    expect(setup1Res.status).toBe(200);
    const divs1 = (
      (await setup1Res.json()) as {
        divisions: Array<{ id: string; name: string }>;
      }
    ).divisions;
    const divAId = divs1[0]!.id;
    const divBId = divs1[1]!.id;

    // Assign Nabila as Kepala Divisi of Divisi A, Koor as Staff Divisi of Divisi B
    await app.request(`/api/prokers/${proker1Id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        assistant_id: nabilaId,
        proker_role: 'Kepala Divisi',
        proker_division_id: divAId,
      }),
    });
    await app.request(`/api/prokers/${proker1Id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        assistant_id: koorId,
        proker_role: 'Staff Divisi',
        proker_division_id: divBId,
      }),
    });

    // Create task in Divisi B and submit progress request from Koor (Staff Divisi B)
    const taskBRes = await app.request(`/api/prokers/${proker1Id}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        title: 'Task Rahasia Divisi B',
        target_division_id: divBId,
      }),
    });
    expect(taskBRes.status).toBe(201);
    const taskBId = (
      (await taskBRes.json()) as { task: { id: string } }
    ).task.id;

    const progBRes = await app.request(
      `/api/prokers/${proker1Id}/tasks/${taskBId}/progress-requests`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
        body: JSON.stringify({
          target_status: 'Done',
          progress_description: 'Progress tugas Divisi B selesai',
        }),
      }
    );
    expect(progBRes.status).toBe(201);
    const progBReqId = (
      (await progBRes.json()) as { status_request: { id: string } }
    ).status_request.id;

    // BUG-003: Re-calling setup on BERJALAN proker must return 409 INVALID_STATE and keep tasks intact
    const reSetupRes = await app.request(`/api/prokers/${proker1Id}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
      body: JSON.stringify({
        name: 'Overwrite Proker',
        start_date: '2026-11-01',
        end_date: '2026-12-30',
        divisions: [{ name: 'Divisi Baru', color: '#DC2626' }],
        member_assistant_ids: [],
      }),
    });
    expect(reSetupRes.status).toBe(409);

    // BUG-001 (Cross-division): Nabila (Kepala Divisi A) cannot mutate/hide/delete/approve Divisi B task
    const crossStatusRes = await app.request(
      `/api/prokers/${proker1Id}/tasks/${taskBId}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: nabilaCookie },
        body: JSON.stringify({ status: 'Done' }),
      }
    );
    expect(crossStatusRes.status).toBe(403);

    const crossHideRes = await app.request(
      `/api/prokers/${proker1Id}/tasks/${taskBId}/hide`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: nabilaCookie },
        body: JSON.stringify({ is_hidden: true }),
      }
    );
    expect(crossHideRes.status).toBe(403);

    const crossDeleteRes = await app.request(
      `/api/prokers/${proker1Id}/tasks/${taskBId}`,
      {
        method: 'DELETE',
        headers: { Cookie: nabilaCookie },
      }
    );
    expect(crossDeleteRes.status).toBe(403);

    const crossApproveDivRes = await app.request(
      `/api/prokers/${proker1Id}/progress-requests/${progBReqId}/approve`,
      {
        method: 'POST',
        headers: { Cookie: nabilaCookie },
      }
    );
    expect(crossApproveDivRes.status).toBe(403);

    // Create Proker 2 (Lead: Koor) with a progress request
    const slot2Res = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker 2 Terpisah',
        lead_assistant_id: koorId,
      }),
    });
    const proker2Id = (
      (await slot2Res.json()) as { proker: { id: string } }
    ).proker.id;

    const setup2Res = await app.request(`/api/prokers/${proker2Id}/setup`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker 2 Terpisah',
        start_date: '2026-11-01',
        end_date: '2026-12-30',
        divisions: [{ name: 'Divisi X', color: '#2563EB' }],
        member_assistant_ids: [dimasId],
      }),
    });
    const divXId = (
      (await setup2Res.json()) as { divisions: Array<{ id: string }> }
    ).divisions[0]!.id;

    await app.request(`/api/prokers/${proker2Id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        assistant_id: dimasId,
        proker_role: 'Staff Divisi',
        proker_division_id: divXId,
      }),
    });

    const task2Res = await app.request(`/api/prokers/${proker2Id}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        title: 'Task Proker 2',
        target_division_id: divXId,
      }),
    });
    const task2Id = (
      (await task2Res.json()) as { task: { id: string } }
    ).task.id;

    const prog2Res = await app.request(
      `/api/prokers/${proker2Id}/tasks/${task2Id}/progress-requests`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: dimasCookie },
        body: JSON.stringify({
          target_status: 'Done',
          progress_description: 'Progress task proker 2 selesai',
        }),
      }
    );
    const prog2ReqId = (
      (await prog2Res.json()) as { status_request: { id: string } }
    ).status_request.id;

    // BUG-001 (Cross-proker): Approve requestId from Proker 2 under Proker 1 URL must return 404
    const crossProkerApprove = await app.request(
      `/api/prokers/${proker1Id}/progress-requests/${prog2ReqId}/approve`,
      {
        method: 'POST',
        headers: { Cookie: dimasCookie },
      }
    );
    expect(crossProkerApprove.status).toBe(404);
  });

  it('Scenario 5: Regression BUG-010 (Staff Divisi appointed Ketua Pelaksana loads /api/prokers/candidates while /api/assistants stays 403)', async () => {
    const app = createApp({ db, rateLimiter });
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');

    // Lookup Staff Divisi jabatan ID via /api/settings/jabatan
    const jabRes = await app.request('/api/settings/jabatan', {
      headers: { Cookie: koorCookie },
    });
    expect(jabRes.status).toBe(200);
    const jabJson = (await jabRes.json()) as {
      jabatan: Array<{ id: string; name: string }>;
    };
    const staffJabId = jabJson.jabatan.find((j) => j.name === 'Staff Divisi')?.id;
    expect(staffJabId).toBeDefined();

    // Import 2 Staff Divisi assistants & complete their onboarding
    const importRes = await app.request('/api/assistants/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        nims: ['1101250081', '1101250082'],
        jabatan_id: staffJabId,
      }),
    });
    expect(importRes.status).toBe(201);
    const imported = (
      (await importRes.json()) as { imported: Array<{ id: string; nim: string }> }
    ).imported;
    const leadStaffId = imported[0]!.id;

    for (const nim of ['1101250081', '1101250082']) {
      const firstLogin = await loginCookie(app, nim, nim);
      const onboardRes = await app.request('/api/auth/complete-onboarding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: firstLogin,
        },
        body: JSON.stringify({
          full_name: `Asisten ${nim}`,
          nickname: `Nick${nim.slice(-2)}`,
          assistant_code: `A${nim.slice(-2)}`,
          prodi: 'S1 Teknik Telekomunikasi',
          angkatan: '2025',
          birth_date: '2005-05-05',
          whatsapp_number: '08123450000',
          instagram: `@ig${nim.slice(-2)}`,
          new_password: 'Password123!',
          confirm_password: 'Password123!',
        }),
      });
      expect(onboardRes.status).toBe(200);
    }

    const leadStaffCookie = await loginCookie(app, '1101250081', 'Password123!');
    const otherStaffCookie = await loginCookie(app, '1101250082', 'Password123!');

    // Other Staff Divisi without proker lead/manager role cannot call /api/prokers/candidates -> 403
    const otherDenied = await app.request('/api/prokers/candidates', {
      headers: { Cookie: otherStaffCookie },
    });
    expect(otherDenied.status).toBe(403);

    // Koor creates slot appointing Staff Divisi 1101250081 as Ketua Pelaksana
    const slotRes = await app.request('/api/prokers/slots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: koorCookie },
      body: JSON.stringify({
        name: 'Proker Ketua Staff Divisi',
        lead_assistant_id: leadStaffId,
      }),
    });
    expect(slotRes.status).toBe(201);

    // Master Asisten stays 403 for Staff Divisi
    const masterDenied = await app.request('/api/assistants', {
      headers: { Cookie: leadStaffCookie },
    });
    expect(masterDenied.status).toBe(403);

    // /api/prokers/candidates returns 200 with minimal non-sensitive fields only
    const candidatesRes = await app.request('/api/prokers/candidates', {
      headers: { Cookie: leadStaffCookie },
    });
    expect(candidatesRes.status).toBe(200);
    const candidatesJson = (await candidatesRes.json()) as {
      assistants: Array<Record<string, unknown>>;
    };
    expect(candidatesJson.assistants.length).toBeGreaterThanOrEqual(4);
    expect(candidatesJson.assistants[0]).not.toHaveProperty('password_hash');
    expect(candidatesJson.assistants[0]).not.toHaveProperty('whatsapp_number');
    expect(candidatesJson.assistants[0]).not.toHaveProperty('birth_date');
  });
});
