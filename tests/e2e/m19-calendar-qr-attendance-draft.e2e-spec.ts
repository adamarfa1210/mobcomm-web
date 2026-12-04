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
  attendanceLocations,
  auditLogs,
  jabatanPositions,
  labDivisions,
  meetingAttendanceRecords,
  meetingAttendanceSessions,
  prokerMembers,
  prokers,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import { GoogleCalendarService } from '../../apps/api/src/services/calendar.service.js';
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

describe('M19 — Calendar QR Attendance, Dynamic Geofencing, Camera Scanner & Flexible Draft (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let rateLimiter: SlidingWindowRateLimiter;
  let calendarService: GoogleCalendarService;
  let mediaService: MediaStorageService;
  let tempUploadDir: string;
  let samplePngBase64: string;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
    tempUploadDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'mobcomm-m19-uploads-')
    );
    mediaService = new MediaStorageService(
      new LocalDiskStorageAdapter(tempUploadDir)
    );
    const pngBuf = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 3,
        background: { r: 30, g: 100, b: 200 },
      },
    })
      .png()
      .toBuffer();
    samplePngBase64 = `data:image/png;base64,${pngBuf.toString('base64')}`;
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        draft_items,
        meeting_attendance_records,
        meeting_attendance_sessions,
        attendance_locations,
        meeting_role_permissions,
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
        assistant_dues_payments,
        finance_dues_periods,
        finance_transactions,
        password_reset_requests,
        oauth_authorization_codes,
        oauth_clients,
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
    await seedDefaultRbacAndUsers(db);
    rateLimiter = new SlidingWindowRateLimiter(50, 60_000);
    calendarService = new GoogleCalendarService(db);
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
    expect(res.status).toBe(200);
    return `mobcomm_session=${extractCookieToken(res.headers.get('set-cookie'))}`;
  }

  async function createCompletedAssistant(params: {
    nim: string;
    fullName: string;
    jabatanName: string;
    divisionName?: string | null;
    status?: 'Aktif' | 'Non-Aktif' | 'Alumni';
    profileCompleted?: boolean;
  }) {
    const [jabatan] = await db
      .select()
      .from(jabatanPositions)
      .where(eq(jabatanPositions.name, params.jabatanName));
    if (!jabatan) {
      throw new Error(`Jabatan not found: ${params.jabatanName}`);
    }

    let divisionId: string | null = null;
    if (params.divisionName) {
      const [div] = await db
        .select()
        .from(labDivisions)
        .where(eq(labDivisions.name, params.divisionName));
      if (!div) {
        throw new Error(`Division not found: ${params.divisionName}`);
      }
      divisionId = div.id;
    }

    const passwordHash = await bcrypt.hash('Password123!', 10);
    const [created] = await db
      .insert(assistants)
      .values({
        nim: params.nim,
        password_hash: passwordHash,
        full_name: params.fullName,
        nickname: params.fullName.split(' ')[0] ?? params.fullName,
        assistant_code: params.nim.slice(-3).toUpperCase(),
        birth_date: '2003-01-10',
        jabatan_id: jabatan.id,
        division_id: divisionId,
        prodi: 'S1 Teknik Telekomunikasi',
        angkatan: '2023',
        whatsapp_number: '081234567890',
        instagram: `@user${params.nim.slice(-4)}`,
        status: params.status ?? 'Aktif',
        profile_completed: params.profileCompleted ?? true,
      })
      .returning();

    return created!;
  }

  async function uploadSelfie(
    app: ReturnType<typeof createApp>,
    cookie: string
  ): Promise<string> {
    const res = await app.request('/api/media/upload', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        folder: 'attendance-selfies',
        dataBase64: samplePngBase64,
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { media: { publicUrl: string } };
    return body.media.publicUrl;
  }

  it('Scenario 1: Master Lokasi Geofencing CRUD/reorder, 401/403/400/409 enforcement & Settings RBAC meeting_role_permissions', async () => {
    const app = createApp({ db, rateLimiter, calendarService, mediaService });
    const staff = await createCompletedAssistant({
      nim: '1101210201',
      fullName: 'Raka Pratama',
      jabatanName: 'Staff Divisi',
      divisionName: 'Praktikum',
    });

    const anonRes = await app.request('/api/attendance/locations');
    expect(anonRes.status).toBe(401);

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const staffCookie = await loginCookie(app, staff.nim, 'Password123!');

    // Staff cannot read or create locations
    const staffListRes = await app.request('/api/attendance/locations', {
      headers: { Cookie: staffCookie },
    });
    expect(staffListRes.status).toBe(403);

    const staffCreateRes = await app.request('/api/attendance/locations', {
      method: 'POST',
      headers: { Cookie: staffCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lab Baru',
        latitude: -6.97,
        longitude: 107.63,
        radius_meters: 100,
      }),
    });
    expect(staffCreateRes.status).toBe(403);

    // Seeded 2 default locations
    const listRes = await app.request('/api/attendance/locations', {
      headers: { Cookie: koorCookie },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      locations: Array<{ id: string; name: string }>;
    };
    expect(listBody.locations.length).toBe(2);

    // Create invalid (400) & duplicate case-insensitive (409)
    const badRes = await app.request('/api/attendance/locations', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'X',
        latitude: 120,
        longitude: 107.63,
        radius_meters: 5,
      }),
    });
    expect(badRes.status).toBe(400);

    const dupRes = await app.request('/api/attendance/locations', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'telkom university landmark tower (tult)',
        latitude: -6.969,
        longitude: 107.628,
        radius_meters: 100,
      }),
    });
    expect(dupRes.status).toBe(409);

    // Create, update, reorder, delete
    const createRes = await app.request('/api/attendance/locations', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Aula Gedung C',
        latitude: -6.971,
        longitude: 107.629,
        radius_meters: 150,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdLoc = (
      (await createRes.json()) as { location: { id: string; name: string } }
    ).location;

    const patchRes = await app.request(
      `/api/attendance/locations/${createdLoc.id}`,
      {
        method: 'PATCH',
        headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ radius_meters: 200, is_active: false }),
      }
    );
    expect(patchRes.status).toBe(200);

    const reorderRes = await app.request('/api/attendance/locations/reorder', {
      method: 'PUT',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ordered_ids: [
          createdLoc.id,
          listBody.locations[1]!.id,
          listBody.locations[0]!.id,
        ],
      }),
    });
    expect(reorderRes.status).toBe(200);

    // Settings RBAC meeting_role_permissions
    const rbacRes = await app.request('/api/settings/rbac', {
      headers: { Cookie: koorCookie },
    });
    expect(rbacRes.status).toBe(200);
    const rbacBody = (await rbacRes.json()) as {
      meeting_role_permissions: Array<{
        meeting_role: string;
        rule_key: string;
        access_level: string;
      }>;
    };
    expect(rbacBody.meeting_role_permissions.length).toBe(8);

    const invalidMeetingPerm = await app.request(
      '/api/settings/rbac/meeting-role',
      {
        method: 'PUT',
        headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meeting_role: 'PESERTA_RAPAT',
          rule_key: 'meeting.draft_view',
          access_level: 'ALLOWED',
        }),
      }
    );
    expect(invalidMeetingPerm.status).toBe(400);

    const delRes = await app.request(
      `/api/attendance/locations/${createdLoc.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(delRes.status).toBe(200);
  });

  it('Scenario 2: 4 participant modes when creating QR calendar event & non-participant visibility without qr_token leak', async () => {
    const app = createApp({ db, rateLimiter, calendarService, mediaService });

    const adminUser = await createCompletedAssistant({
      nim: '1101210999',
      fullName: 'Super Admin',
      jabatanName: 'Admin',
    });
    const inactiveUser = await createCompletedAssistant({
      nim: '1101210202',
      fullName: 'Alumni Satu',
      jabatanName: 'Staff Divisi',
      divisionName: 'Praktikum',
      status: 'Alumni',
    });
    const mediaStaff = await createCompletedAssistant({
      nim: '1101210203',
      fullName: 'Siti Media',
      jabatanName: 'Staff Divisi',
      divisionName: 'Media & Publikasi',
    });
    const praktikumStaff = await createCompletedAssistant({
      nim: '1101210204',
      fullName: 'Budi Praktikum',
      jabatanName: 'Staff Divisi',
      divisionName: 'Praktikum',
    });

    const [koor] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210001'));
    const [dimas] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));

    // Create 2 prokers for multi-select PROKER_MEMBERS
    const [prokerA] = await db
      .insert(prokers)
      .values({
        name: 'Proker A',
        status: 'BERJALAN',
        lead_assistant_id: koor!.id,
        created_by: koor!.id,
      })
      .returning();
    const [prokerB] = await db
      .insert(prokers)
      .values({
        name: 'Proker B',
        status: 'BERJALAN',
        lead_assistant_id: dimas!.id,
        created_by: koor!.id,
      })
      .returning();
    await db.insert(prokerMembers).values([
      { proker_id: prokerA!.id, assistant_id: mediaStaff.id, proker_role: 'INTI' },
      { proker_id: prokerB!.id, assistant_id: mediaStaff.id, proker_role: 'STAFF_DIVISI' },
      { proker_id: prokerB!.id, assistant_id: praktikumStaff.id, proker_role: 'STAFF_DIVISI' },
      { proker_id: prokerA!.id, assistant_id: inactiveUser.id, proker_role: 'STAFF_DIVISI' },
    ]);

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const praktikumCookie = await loginCookie(
      app,
      praktikumStaff.nim,
      'Password123!'
    );

    const futureIso = new Date(Date.now() + 3_600_000).toISOString();

    // Mode 1: ALL_ACTIVE (excludes Admin, Alumni/Non-Aktif, and Onboarding 1101210112)
    const allActiveRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Rapat Pleno Semua Asisten',
        start_date: '2026-12-05',
        end_date: '2026-12-05',
        category: 'Rapat Internal',
        qr_attendance: {
          enabled: true,
          qr_expires_at: futureIso,
          geofence_enabled: false,
          participant_mode: 'ALL_ACTIVE',
        },
      }),
    });
    expect(allActiveRes.status).toBe(201);
    const allActiveBody = (await allActiveRes.json()) as {
      attendance_session: { id: string; participant_count: number };
    };
    const allRecs = await db
      .select()
      .from(meetingAttendanceRecords)
      .where(
        eq(meetingAttendanceRecords.session_id, allActiveBody.attendance_session.id)
      );
    const allIds = allRecs.map((r) => r.assistant_id);
    expect(allIds).not.toContain(adminUser.id);
    expect(allIds).not.toContain(inactiveUser.id);
    expect(allIds).toContain(mediaStaff.id);
    expect(allIds).toContain(praktikumStaff.id);

    // Mode 2: PROKER_MEMBERS (multi-select deduplicated union, excludes inactive)
    const prokerModeRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Rapat Gabungan Proker A & B',
        start_date: '2026-12-06',
        end_date: '2026-12-06',
        qr_attendance: {
          enabled: true,
          qr_expires_at: futureIso,
          geofence_enabled: false,
          participant_mode: 'PROKER_MEMBERS',
          proker_ids: [prokerA!.id, prokerB!.id],
        },
      }),
    });
    expect(prokerModeRes.status).toBe(201);
    const prokerModeBody = (await prokerModeRes.json()) as {
      attendance_session: { participant_count: number };
    };
    expect(prokerModeBody.attendance_session.participant_count).toBe(2);

    // Mode 3: LAB_DIVISIONS (multi-select)
    const [divRiset] = await db
      .select()
      .from(labDivisions)
      .where(eq(labDivisions.name, 'Riset & Teknologi'));
    const [divMedia] = await db
      .select()
      .from(labDivisions)
      .where(eq(labDivisions.name, 'Media & Publikasi'));

    const divModeRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Rapat Divisi Riset & Media',
        start_date: '2026-12-07',
        end_date: '2026-12-07',
        qr_attendance: {
          enabled: true,
          qr_expires_at: futureIso,
          geofence_enabled: false,
          participant_mode: 'LAB_DIVISIONS',
          division_ids: [divRiset!.id, divMedia!.id],
        },
      }),
    });
    expect(divModeRes.status).toBe(201);
    const divModeBody = (await divModeRes.json()) as {
      attendance_session: { id: string; participant_count: number };
    };
    expect(divModeBody.attendance_session.participant_count).toBe(2); // Dimas + Siti Media

    // Non-participant (praktikumStaff) still sees the event in GET /api/calendar without qr_token
    const calRes = await app.request('/api/calendar', {
      headers: { Cookie: praktikumCookie },
    });
    expect(calRes.status).toBe(200);
    const calText = await calRes.text();
    expect(calText).toContain('Rapat Divisi Riset & Media');
    const calBody = JSON.parse(calText) as {
      events: Array<{
        title: string;
        attendance_qr?: { can_manage_qr: boolean; qr_token?: string } | null;
      }>;
    };
    const divEvent = calBody.events.find(
      (e) => e.title === 'Rapat Divisi Riset & Media'
    );
    expect(divEvent?.attendance_qr?.can_manage_qr).toBe(false);
    expect(divEvent?.attendance_qr?.qr_token).toBeUndefined();

    // Mode 4: CUSTOM_LIST
    const customModeRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Rapat Khusus Tertentu',
        start_date: '2026-12-08',
        end_date: '2026-12-08',
        qr_attendance: {
          enabled: true,
          qr_expires_at: futureIso,
          geofence_enabled: false,
          participant_mode: 'CUSTOM_LIST',
          assistant_ids: [mediaStaff.id],
        },
      }),
    });
    expect(customModeRes.status).toBe(201);
    const customBody = (await customModeRes.json()) as {
      attendance_session: { participant_count: number };
    };
    expect(customBody.attendance_session.participant_count).toBe(1);
  });

  it('Scenarios 3, 4, 5 & 6: Geofencing pass/fail, Online mode, QR close/reopen TELAT, duplicate 409 & TAMBAHAN non-target', async () => {
    const app = createApp({ db, rateLimiter, calendarService, mediaService });
    const wajibStaff = await createCompletedAssistant({
      nim: '1101210301',
      fullName: 'Wajib Satu',
      jabatanName: 'Staff Divisi',
      divisionName: 'Praktikum',
    });
    const extraStaff = await createCompletedAssistant({
      nim: '1101210302',
      fullName: 'Tambahan Dua',
      jabatanName: 'Staff Divisi',
      divisionName: 'Media & Publikasi',
    });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const wajibCookie = await loginCookie(app, wajibStaff.nim, 'Password123!');
    const extraCookie = await loginCookie(app, extraStaff.nim, 'Password123!');

    const [tultLoc] = await db
      .select()
      .from(attendanceLocations)
      .where(
        eq(attendanceLocations.name, 'Telkom University Landmark Tower (TULT)')
      );

    // 1. Geofenced session at TULT (100m radius)
    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const createGeoRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Rapat Geofence TULT',
        start_date: '2026-12-09',
        end_date: '2026-12-09',
        qr_attendance: {
          enabled: true,
          qr_expires_at: futureIso,
          geofence_enabled: true,
          location_id: tultLoc!.id,
          participant_mode: 'CUSTOM_LIST',
          assistant_ids: [wajibStaff.id],
        },
      }),
    });
    expect(createGeoRes.status).toBe(201);
    const geoSession = (
      (await createGeoRes.json()) as {
        attendance_session: { id: string; qr_token: string };
      }
    ).attendance_session;

    // Outside radius -> 400 OUTSIDE_GEOFENCE
    const outsideRes = await app.request('/api/attendance/scan/verify', {
      method: 'POST',
      headers: { Cookie: wajibCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: geoSession.qr_token,
        lat: -6.9734163,
        lng: 107.630406,
      }),
    });
    expect(outsideRes.status).toBe(400);
    expect(((await outsideRes.json()) as { error: string }).error).toBe(
      'OUTSIDE_GEOFENCE'
    );

    // Inside radius -> 200 verified HADIR -> upload selfie -> check-in 201
    const insideVerifyRes = await app.request('/api/attendance/scan/verify', {
      method: 'POST',
      headers: { Cookie: wajibCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: geoSession.qr_token,
        lat: -6.969282,
        lng: 107.628157,
      }),
    });
    expect(insideVerifyRes.status).toBe(200);
    expect(
      ((await insideVerifyRes.json()) as { predicted_status: string })
        .predicted_status
    ).toBe('HADIR');

    const selfieUrl = await uploadSelfie(app, wajibCookie);
    const checkInRes = await app.request('/api/attendance/check-in', {
      method: 'POST',
      headers: { Cookie: wajibCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: geoSession.qr_token,
        lat: -6.969282,
        lng: 107.628157,
        selfie_url: selfieUrl,
      }),
    });
    expect(checkInRes.status).toBe(201);
    const checkInBody = (await checkInRes.json()) as {
      record: { status: string; participation_tag: string };
    };
    expect(checkInBody.record.status).toBe('HADIR');
    expect(checkInBody.record.participation_tag).toBe('WAJIB');

    // Duplicate check-in -> 409 ALREADY_CHECKED_IN
    const dupCheckIn = await app.request('/api/attendance/check-in', {
      method: 'POST',
      headers: { Cookie: wajibCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: geoSession.qr_token,
        lat: -6.969282,
        lng: 107.628157,
        selfie_url: selfieUrl,
      }),
    });
    expect(dupCheckIn.status).toBe(409);

    // 2. Close QR -> 409 QR_CLOSED; then reopen after qr_expires_at -> TELAT + TAMBAHAN
    const closeRes = await app.request(
      `/api/attendance/sessions/${geoSession.id}/qr-state`,
      {
        method: 'PATCH',
        headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ qr_is_open: false }),
      }
    );
    expect(closeRes.status).toBe(200);

    const closedScan = await app.request('/api/attendance/scan/verify', {
      method: 'POST',
      headers: { Cookie: extraCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: geoSession.qr_token,
        lat: -6.969282,
        lng: 107.628157,
      }),
    });
    expect(closedScan.status).toBe(409);
    expect(((await closedScan.json()) as { error: string }).error).toBe(
      'QR_CLOSED'
    );

    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const reopenRes = await app.request(
      `/api/attendance/sessions/${geoSession.id}/qr-state`,
      {
        method: 'PATCH',
        headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ qr_is_open: true, qr_expires_at: pastIso }),
      }
    );
    expect(reopenRes.status).toBe(200);

    const extraSelfie = await uploadSelfie(app, extraCookie);
    const lateExtraRes = await app.request('/api/attendance/check-in', {
      method: 'POST',
      headers: { Cookie: extraCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: geoSession.qr_token,
        lat: -6.969282,
        lng: 107.628157,
        selfie_url: extraSelfie,
      }),
    });
    expect(lateExtraRes.status).toBe(201);
    const lateExtraBody = (await lateExtraRes.json()) as {
      record: { status: string; participation_tag: string };
    };
    expect(lateExtraBody.record.status).toBe('TELAT');
    expect(lateExtraBody.record.participation_tag).toBe('TAMBAHAN');

    // 3. Online mode (geofence_enabled = false) succeeds without coordinates
    const onlineRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Rapat Online Zoom',
        start_date: '2026-12-10',
        end_date: '2026-12-10',
        qr_attendance: {
          enabled: true,
          qr_expires_at: futureIso,
          geofence_enabled: false,
          participant_mode: 'CUSTOM_LIST',
          assistant_ids: [wajibStaff.id],
        },
      }),
    });
    expect(onlineRes.status).toBe(201);
    const onlineToken = (
      (await onlineRes.json()) as { attendance_session: { qr_token: string } }
    ).attendance_session.qr_token;

    const onlineCheckIn = await app.request('/api/attendance/check-in', {
      method: 'POST',
      headers: { Cookie: wajibCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: onlineToken,
        selfie_url: selfieUrl,
      }),
    });
    expect(onlineCheckIn.status).toBe(201);
  });

  it('Scenarios 7, 8, 9 & 10: Creator+Admin edit/delete guard, Draft SELF_ONLY isolation, manual override, CSV export & private selfie guard', async () => {
    const app = createApp({ db, rateLimiter, calendarService, mediaService });

    const adminUser = await createCompletedAssistant({
      nim: '1101210998',
      fullName: 'Admin Sistem',
      jabatanName: 'Admin',
    });
    const sekreCreator = await createCompletedAssistant({
      nim: '1101210401',
      fullName: 'Sekre Pembuat',
      jabatanName: 'Sekretaris Lab',
    });
    const pesertaSatu = await createCompletedAssistant({
      nim: '1101210402',
      fullName: 'Peserta Satu',
      jabatanName: 'Staff Divisi',
      divisionName: 'Praktikum',
    });
    const pesertaDua = await createCompletedAssistant({
      nim: '1101210403',
      fullName: 'Peserta Dua',
      jabatanName: 'Staff Divisi',
      divisionName: 'Praktikum',
    });
    const nonPeserta = await createCompletedAssistant({
      nim: '1101210404',
      fullName: 'Bukan Peserta',
      jabatanName: 'Staff Divisi',
      divisionName: 'Media & Publikasi',
    });

    const sekreCookie = await loginCookie(app, sekreCreator.nim, 'Password123!');
    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const adminCookie = await loginCookie(app, adminUser.nim, 'Password123!');
    const peserta1Cookie = await loginCookie(app, pesertaSatu.nim, 'Password123!');
    const peserta2Cookie = await loginCookie(app, pesertaDua.nim, 'Password123!');
    const nonPesertaCookie = await loginCookie(app, nonPeserta.nim, 'Password123!');

    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const createRes = await app.request('/api/calendar', {
      method: 'POST',
      headers: { Cookie: sekreCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Rapat Evaluasi Praktikum',
        start_date: '2026-12-11',
        end_date: '2026-12-11',
        qr_attendance: {
          enabled: true,
          qr_expires_at: futureIso,
          geofence_enabled: false,
          participant_mode: 'CUSTOM_LIST',
          assistant_ids: [pesertaSatu.id, pesertaDua.id],
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      event: { id: string };
      attendance_session: { id: string; qr_token: string };
      draft_id: string;
    };

    // Peserta 1 uploads selfie and checks in
    const selfie1Url = await uploadSelfie(app, peserta1Cookie);
    const checkIn1 = await app.request('/api/attendance/check-in', {
      method: 'POST',
      headers: { Cookie: peserta1Cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qr_token: createdBody.attendance_session.qr_token,
        selfie_url: selfie1Url,
      }),
    });
    expect(checkIn1.status).toBe(201);

    // Scenario 10: Private selfie guard (401 anon, 403 peserta2, 200 owner / creator / Admin)
    expect((await app.request(selfie1Url)).status).toBe(401);
    expect(
      (await app.request(selfie1Url, { headers: { Cookie: peserta2Cookie } }))
        .status
    ).toBe(403);
    expect(
      (await app.request(selfie1Url, { headers: { Cookie: peserta1Cookie } }))
        .status
    ).toBe(200);
    expect(
      (await app.request(selfie1Url, { headers: { Cookie: sekreCookie } }))
        .status
    ).toBe(200);
    expect(
      (await app.request(selfie1Url, { headers: { Cookie: adminCookie } }))
        .status
    ).toBe(200);

    // Scenario 8: Draft SELF_ONLY isolation
    const p1DraftRes = await app.request(`/api/drafts/${createdBody.draft_id}`, {
      headers: { Cookie: peserta1Cookie },
    });
    expect(p1DraftRes.status).toBe(200);
    const p1DraftBody = (await p1DraftRes.json()) as {
      view_mode: string;
      summary: unknown;
      records: Array<{ assistant_id: string }>;
    };
    expect(p1DraftBody.view_mode).toBe('SELF_ONLY');
    expect(p1DraftBody.summary).toBeNull();
    expect(p1DraftBody.records).toHaveLength(1);
    expect(p1DraftBody.records[0]!.assistant_id).toBe(pesertaSatu.id);

    const nonPesertaDraftRes = await app.request(
      `/api/drafts/${createdBody.draft_id}`,
      { headers: { Cookie: nonPesertaCookie } }
    );
    expect(nonPesertaDraftRes.status).toBe(403);

    const creatorDraftRes = await app.request(
      `/api/drafts/${createdBody.draft_id}`,
      { headers: { Cookie: sekreCookie } }
    );
    expect(creatorDraftRes.status).toBe(200);
    const creatorDraftBody = (await creatorDraftRes.json()) as {
      view_mode: string;
      records: Array<{ id: string; assistant_id: string; status: string }>;
    };
    expect(creatorDraftBody.view_mode).toBe('FULL');
    expect(creatorDraftBody.records).toHaveLength(2);

    // Scenario 9: Manual override + CSV export
    const p2Record = creatorDraftBody.records.find(
      (r) => r.assistant_id === pesertaDua.id
    )!;
    expect(p2Record.status).toBe('TIDAK_HADIR');

    const p1OverrideAttempt = await app.request(
      `/api/drafts/${createdBody.draft_id}/attendance/${p2Record.id}`,
      {
        method: 'PATCH',
        headers: { Cookie: peserta1Cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'HADIR' }),
      }
    );
    expect(p1OverrideAttempt.status).toBe(403);

    const overrideRes = await app.request(
      `/api/drafts/${createdBody.draft_id}/attendance/${p2Record.id}`,
      {
        method: 'PATCH',
        headers: { Cookie: sekreCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'HADIR', note: 'Kamera HP rusak' }),
      }
    );
    expect(overrideRes.status).toBe(200);

    const [overrideAudit] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'MANUAL_OVERRIDE_ATTENDANCE'));
    expect(overrideAudit).toBeDefined();

    const exportRes = await app.request(
      `/api/drafts/${createdBody.draft_id}/export`,
      { headers: { Cookie: sekreCookie } }
    );
    expect(exportRes.status).toBe(200);
    const csvText = await exportRes.text();
    expect(csvText).toContain('Peserta Dua');
    expect(csvText).toContain('Kamera HP rusak');

    // Scenario 7: Creator + Admin guard on PATCH/DELETE QR-linked calendar event
    // Koor has kalender.lab = CRUD, but is neither creator nor Admin -> 403
    const koorEditAttempt = await app.request(
      `/api/calendar/${createdBody.event.id}`,
      {
        method: 'PATCH',
        headers: { Cookie: koorCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Diubah Orang Lain',
          start_date: '2026-12-11',
          end_date: '2026-12-11',
        }),
      }
    );
    expect(koorEditAttempt.status).toBe(403);

    const koorDeleteAttempt = await app.request(
      `/api/calendar/${createdBody.event.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: koorCookie },
      }
    );
    expect(koorDeleteAttempt.status).toBe(403);

    // Creator can edit & syncs draft title
    const creatorEditRes = await app.request(
      `/api/calendar/${createdBody.event.id}`,
      {
        method: 'PATCH',
        headers: { Cookie: sekreCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Rapat Evaluasi Praktikum (Revisi)',
          start_date: '2026-12-11',
          end_date: '2026-12-11',
        }),
      }
    );
    expect(creatorEditRes.status).toBe(200);

    // Admin can delete QR-linked event and cascades session + removes draft
    const adminDeleteRes = await app.request(
      `/api/calendar/${createdBody.event.id}`,
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie },
      }
    );
    expect(adminDeleteRes.status).toBe(200);

    const remainingSessions = await db
      .select()
      .from(meetingAttendanceSessions)
      .where(eq(meetingAttendanceSessions.id, createdBody.attendance_session.id));
    expect(remainingSessions).toHaveLength(0);
    const deletedDraftCheck = await app.request(
      `/api/drafts/${createdBody.draft_id}`,
      { headers: { Cookie: adminCookie } }
    );
    expect(deletedDraftCheck.status).toBe(404);
  });
});
