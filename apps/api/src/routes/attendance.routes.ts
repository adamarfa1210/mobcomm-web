import {
  CheckInAttendanceInputSchema,
  CreateAttendanceLocationInputSchema,
  ReorderItemsInputSchema,
  UpdateAttendanceLocationInputSchema,
  UpdateQrSessionStateInputSchema,
  VerifyQrScanInputSchema,
} from '@mobcomm/shared';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  attendanceLocations,
  calendarEvents,
  jabatanPositions,
  labDivisions,
  meetingAttendanceRecords,
  meetingAttendanceSessions,
  prokers,
} from '../db/schema.js';
import {
  calculateHaversineDistanceMeters,
  resolveAttendanceCheckInStatus,
  resolveQrExpiresAt,
} from '../lib/attendance-geo.js';
import { isProtectedAdminJabatan } from '../lib/jabatan-security.js';
import { getMeetingRolePermissionsMap } from '../lib/meeting-permissions.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';
import { MediaStorageService } from '../services/storage.service.js';

function resolveFullOrderedIds(
  requestedIds: readonly string[],
  existingRows: ReadonlyArray<{ id: string }>
): { ok: true; orderedIds: string[] } | { ok: false; message: string } {
  const uniqueRequested = new Set(requestedIds);
  if (uniqueRequested.size !== requestedIds.length) {
    return { ok: false, message: 'Daftar urutan mengandung ID duplikat' };
  }
  const existingSet = new Set(existingRows.map((row) => row.id));
  for (const id of requestedIds) {
    if (!existingSet.has(id)) {
      return {
        ok: false,
        message: 'Terdapat ID yang tidak ditemukan pada daftar urutan lokasi',
      };
    }
  }
  const remaining = existingRows
    .map((row) => row.id)
    .filter((id) => !uniqueRequested.has(id));
  return { ok: true, orderedIds: [...requestedIds, ...remaining] };
}

type QrValidationResult =
  | {
      ok: true;
      session: typeof meetingAttendanceSessions.$inferSelect;
      eventTitle: string;
      existingRecord: typeof meetingAttendanceRecords.$inferSelect | null;
      distanceMeters: number | null;
      predictedStatus: 'HADIR' | 'TELAT';
      participationTag: 'WAJIB' | 'TAMBAHAN';
    }
  | {
      ok: false;
      status: 400 | 404 | 409;
      code: string;
      message: string;
      details?: Record<string, unknown>;
    };

async function validateQrScanForAssistant(
  db: AppDatabase,
  qrToken: string,
  assistantId: string,
  lat?: number | null,
  lng?: number | null
): Promise<QrValidationResult> {
  const [joined] = await db
    .select({
      session: meetingAttendanceSessions,
      eventTitle: calendarEvents.title,
    })
    .from(meetingAttendanceSessions)
    .innerJoin(
      calendarEvents,
      eq(meetingAttendanceSessions.calendar_event_id, calendarEvents.id)
    )
    .where(eq(meetingAttendanceSessions.qr_token, qrToken));

  if (!joined) {
    return {
      ok: false,
      status: 404,
      code: 'INVALID_QR',
      message: 'QR Code absensi tidak ditemukan atau tidak valid',
    };
  }

  const { session, eventTitle } = joined;

  if (!session.qr_is_open) {
    return {
      ok: false,
      status: 409,
      code: 'QR_CLOSED',
      message: 'Absensi QR untuk rapat ini sedang ditutup oleh pembuat rapat',
    };
  }

  const [existingRecord] = await db
    .select()
    .from(meetingAttendanceRecords)
    .where(
      and(
        eq(meetingAttendanceRecords.session_id, session.id),
        eq(meetingAttendanceRecords.assistant_id, assistantId)
      )
    );

  if (
    existingRecord &&
    (existingRecord.status === 'HADIR' || existingRecord.status === 'TELAT')
  ) {
    return {
      ok: false,
      status: 409,
      code: 'ALREADY_CHECKED_IN',
      message: 'Anda sudah tercatat melakukan absensi pada rapat ini',
    };
  }

  let distanceMeters: number | null = null;
  if (session.geofence_enabled) {
    if (
      typeof lat !== 'number' ||
      !Number.isFinite(lat) ||
      typeof lng !== 'number' ||
      !Number.isFinite(lng)
    ) {
      return {
        ok: false,
        status: 400,
        code: 'LOCATION_REQUIRED',
        message: 'Akses lokasi GPS wajib diaktifkan untuk absensi rapat ini',
      };
    }

    if (
      session.target_lat === null ||
      session.target_lng === null ||
      session.radius_meters === null
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_SESSION_GEOFENCE',
        message: 'Konfigurasi lokasi geofencing sesi tidak lengkap',
      };
    }

    distanceMeters = calculateHaversineDistanceMeters(
      lat,
      lng,
      session.target_lat,
      session.target_lng
    );

    if (distanceMeters > session.radius_meters) {
      return {
        ok: false,
        status: 400,
        code: 'OUTSIDE_GEOFENCE',
        message: `Anda berada ${distanceMeters}m dari ${session.location_name ?? 'lokasi rapat'}, maksimal ${session.radius_meters}m`,
        details: {
          distance_meters: distanceMeters,
          max_radius_meters: session.radius_meters,
          location_name: session.location_name,
        },
      };
    }
  }

  const predictedStatus = resolveAttendanceCheckInStatus(
    new Date(),
    session.qr_expires_at
  );
  const participationTag = existingRecord ? 'WAJIB' : 'TAMBAHAN';

  return {
    ok: true,
    session,
    eventTitle,
    existingRecord: existingRecord ?? null,
    distanceMeters,
    predictedStatus,
    participationTag,
  };
}

export function createAttendanceRoutes(
  db: AppDatabase,
  mediaService: MediaStorageService = new MediaStorageService()
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get(
    '/participant-options',
    requireJabatanPermission('kalender.qr', ['ALLOWED']),
    async (c) => {
      const [prokerRows, divisionRows, assistantRows] = await Promise.all([
        db
          .select({
            id: prokers.id,
            name: prokers.name,
            status: prokers.status,
          })
          .from(prokers)
          .orderBy(desc(prokers.created_at)),
        db
          .select({
            id: labDivisions.id,
            name: labDivisions.name,
          })
          .from(labDivisions)
          .orderBy(asc(labDivisions.sort_order), asc(labDivisions.created_at)),
        db
          .select({
            id: assistants.id,
            nim: assistants.nim,
            full_name: assistants.full_name,
            nickname: assistants.nickname,
            jabatan_name: jabatanPositions.name,
            division_name: labDivisions.name,
          })
          .from(assistants)
          .innerJoin(
            jabatanPositions,
            eq(assistants.jabatan_id, jabatanPositions.id)
          )
          .leftJoin(labDivisions, eq(assistants.division_id, labDivisions.id))
          .where(
            and(
              eq(assistants.status, 'Aktif'),
              eq(assistants.profile_completed, true)
            )
          )
          .orderBy(asc(assistants.nim)),
      ]);

      return c.json(
        {
          prokers: prokerRows,
          divisions: divisionRows,
          assistants: assistantRows,
        },
        200
      );
    }
  );

  // Master Lokasi Geofencing
  router.get('/locations', async (c) => {
    const auth = c.get('auth');
    const canRead =
      auth.permissions['absensi.lokasi'] === 'ALLOWED' ||
      auth.permissions['kalender.qr'] === 'ALLOWED' ||
      auth.permissions['kalender.lab'] === 'CRUD' ||
      auth.permissions['settings.access'] === 'ALLOWED';

    if (!canRead) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin melihat daftar lokasi geofencing',
        },
        403
      );
    }

    const activeOnly = c.req.query('activeOnly') === 'true';
    const rows = activeOnly
      ? await db
          .select()
          .from(attendanceLocations)
          .where(eq(attendanceLocations.is_active, true))
          .orderBy(
            asc(attendanceLocations.sort_order),
            asc(attendanceLocations.created_at)
          )
      : await db
          .select()
          .from(attendanceLocations)
          .orderBy(
            asc(attendanceLocations.sort_order),
            asc(attendanceLocations.created_at)
          );

    return c.json({ locations: rows }, 200);
  });

  router.post(
    '/locations',
    requireJabatanPermission('absensi.lokasi', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateAttendanceLocationInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Data lokasi tidak valid',
          },
          400
        );
      }

      const [duplicate] = await db
        .select({ id: attendanceLocations.id })
        .from(attendanceLocations)
        .where(
          sql`lower(${attendanceLocations.name}) = lower(${parsed.data.name})`
        );

      if (duplicate) {
        return c.json(
          {
            error: 'DUPLICATE_LOCATION',
            message: 'Nama lokasi sudah terdaftar',
          },
          409
        );
      }

      const existingRows = await db
        .select({ sort_order: attendanceLocations.sort_order })
        .from(attendanceLocations);
      const nextOrder =
        existingRows.reduce((max, row) => Math.max(max, row.sort_order), 0) + 1;

      const [created] = await db
        .insert(attendanceLocations)
        .values({
          name: parsed.data.name,
          latitude: parsed.data.latitude,
          longitude: parsed.data.longitude,
          radius_meters: parsed.data.radius_meters,
          is_active: parsed.data.is_active ?? true,
          sort_order: nextOrder,
        })
        .returning();

      await auditService.record({
        entity_type: 'attendance_location',
        entity_id: created!.id,
        action: 'CREATE_ATTENDANCE_LOCATION',
        performed_by: auth.assistant.nim,
        details: {
          name: created!.name,
          radius_meters: created!.radius_meters,
        },
      });

      return c.json({ location: created }, 201);
    }
  );

  router.put(
    '/locations/reorder',
    requireJabatanPermission('absensi.lokasi', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = ReorderItemsInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Urutan lokasi tidak valid',
          },
          400
        );
      }

      const existingRows = await db
        .select({ id: attendanceLocations.id })
        .from(attendanceLocations)
        .orderBy(
          asc(attendanceLocations.sort_order),
          asc(attendanceLocations.created_at)
        );

      const resolved = resolveFullOrderedIds(
        parsed.data.ordered_ids,
        existingRows
      );
      if (!resolved.ok) {
        return c.json(
          { error: 'VALIDATION_ERROR', message: resolved.message },
          400
        );
      }

      await db.transaction(async (tx) => {
        for (let idx = 0; idx < resolved.orderedIds.length; idx++) {
          const id = resolved.orderedIds[idx]!;
          await tx
            .update(attendanceLocations)
            .set({ sort_order: idx + 1, updated_at: new Date() })
            .where(eq(attendanceLocations.id, id));
        }
      });

      const locations = await db
        .select()
        .from(attendanceLocations)
        .orderBy(
          asc(attendanceLocations.sort_order),
          asc(attendanceLocations.created_at)
        );

      await auditService.record({
        entity_type: 'attendance_location',
        entity_id: 'reorder',
        action: 'REORDER_ATTENDANCE_LOCATIONS',
        performed_by: auth.assistant.nim,
        details: { ordered_ids: resolved.orderedIds },
      });

      return c.json({ locations }, 200);
    }
  );

  router.patch(
    '/locations/:id',
    requireUuidParam('id'),
    requireJabatanPermission('absensi.lokasi', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const locationId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateAttendanceLocationInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Data lokasi tidak valid',
          },
          400
        );
      }

      const [existing] = await db
        .select()
        .from(attendanceLocations)
        .where(eq(attendanceLocations.id, locationId));

      if (!existing) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Lokasi tidak ditemukan' },
          404
        );
      }

      if (parsed.data.name !== undefined) {
        const [duplicate] = await db
          .select({ id: attendanceLocations.id })
          .from(attendanceLocations)
          .where(
            sql`lower(${attendanceLocations.name}) = lower(${parsed.data.name}) AND ${attendanceLocations.id} <> ${locationId}`
          );

        if (duplicate) {
          return c.json(
            {
              error: 'DUPLICATE_LOCATION',
              message: 'Nama lokasi sudah digunakan',
            },
            409
          );
        }
      }

      const [updated] = await db
        .update(attendanceLocations)
        .set({
          name: parsed.data.name ?? existing.name,
          latitude: parsed.data.latitude ?? existing.latitude,
          longitude: parsed.data.longitude ?? existing.longitude,
          radius_meters: parsed.data.radius_meters ?? existing.radius_meters,
          is_active: parsed.data.is_active ?? existing.is_active,
          updated_at: new Date(),
        })
        .where(eq(attendanceLocations.id, locationId))
        .returning();

      await auditService.record({
        entity_type: 'attendance_location',
        entity_id: locationId,
        action: 'UPDATE_ATTENDANCE_LOCATION',
        performed_by: auth.assistant.nim,
        details: {
          name: updated!.name,
          is_active: updated!.is_active,
          radius_meters: updated!.radius_meters,
        },
      });

      return c.json({ location: updated }, 200);
    }
  );

  router.delete(
    '/locations/:id',
    requireUuidParam('id'),
    requireJabatanPermission('absensi.lokasi', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const locationId = c.req.param('id');

      const [existing] = await db
        .select()
        .from(attendanceLocations)
        .where(eq(attendanceLocations.id, locationId));

      if (!existing) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Lokasi tidak ditemukan' },
          404
        );
      }

      await db
        .delete(attendanceLocations)
        .where(eq(attendanceLocations.id, locationId));

      await auditService.record({
        entity_type: 'attendance_location',
        entity_id: locationId,
        action: 'DELETE_ATTENDANCE_LOCATION',
        performed_by: auth.assistant.nim,
        details: { deleted_name: existing.name },
      });

      return c.json({ status: 'deleted' }, 200);
    }
  );

  // Kontrol QR Sesi Rapat
  router.get(
    '/sessions/:sessionId/qr',
    requireUuidParam('sessionId'),
    async (c) => {
      const auth = c.get('auth');
      const sessionId = c.req.param('sessionId');

      const [row] = await db
        .select({
          session: meetingAttendanceSessions,
          event: calendarEvents,
        })
        .from(meetingAttendanceSessions)
        .innerJoin(
          calendarEvents,
          eq(meetingAttendanceSessions.calendar_event_id, calendarEvents.id)
        )
        .where(eq(meetingAttendanceSessions.id, sessionId));

      if (!row) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Sesi absensi QR tidak ditemukan' },
          404
        );
      }

      const meetingPerms = await getMeetingRolePermissionsMap(db);
      const isAdmin = isProtectedAdminJabatan(auth.jabatan);
      const hasGlobalDraft = auth.permissions['draft.access'] === 'ALL';
      const isCreator = row.session.created_by === auth.assistant.id;
      const creatorCanControl =
        meetingPerms['PEMBUAT_RAPAT']?.['meeting.qr_control'] !== 'DENIED';

      if (!isAdmin && !hasGlobalDraft && !(isCreator && creatorCanControl)) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Tidak memiliki izin melihat QR absensi rapat ini',
          },
          403
        );
      }

      const records = await db
        .select({
          status: meetingAttendanceRecords.status,
          participation_tag: meetingAttendanceRecords.participation_tag,
        })
        .from(meetingAttendanceRecords)
        .where(eq(meetingAttendanceRecords.session_id, sessionId));

      const summary = {
        total_wajib: records.filter((r) => r.participation_tag === 'WAJIB').length,
        total_tambahan: records.filter((r) => r.participation_tag === 'TAMBAHAN')
          .length,
        hadir: records.filter((r) => r.status === 'HADIR').length,
        telat: records.filter((r) => r.status === 'TELAT').length,
        tidak_hadir: records.filter((r) => r.status === 'TIDAK_HADIR').length,
      };

      return c.json(
        {
          session: {
            id: row.session.id,
            calendar_event_id: row.session.calendar_event_id,
            title: row.event.title,
            start_date: row.event.start_date,
            end_date: row.event.end_date,
            qr_token: row.session.qr_token,
            qr_is_open: row.session.qr_is_open,
            qr_expires_at: row.session.qr_expires_at.toISOString(),
            geofence_enabled: row.session.geofence_enabled,
            location_name: row.session.location_name,
            radius_meters: row.session.radius_meters,
            can_control_qr: isAdmin || (isCreator && creatorCanControl),
          },
          summary,
        },
        200
      );
    }
  );

  router.patch(
    '/sessions/:sessionId/qr-state',
    requireUuidParam('sessionId'),
    async (c) => {
      const auth = c.get('auth');
      const sessionId = c.req.param('sessionId');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateQrSessionStateInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Perubahan status QR tidak valid',
          },
          400
        );
      }

      const [row] = await db
        .select({
          session: meetingAttendanceSessions,
          event: calendarEvents,
        })
        .from(meetingAttendanceSessions)
        .innerJoin(
          calendarEvents,
          eq(meetingAttendanceSessions.calendar_event_id, calendarEvents.id)
        )
        .where(eq(meetingAttendanceSessions.id, sessionId));

      if (!row) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Sesi absensi QR tidak ditemukan' },
          404
        );
      }

      const meetingPerms = await getMeetingRolePermissionsMap(db);
      const isAdmin = isProtectedAdminJabatan(auth.jabatan);
      const isCreator = row.session.created_by === auth.assistant.id;
      const creatorCanControl =
        meetingPerms['PEMBUAT_RAPAT']?.['meeting.qr_control'] === 'ALLOWED';

      if (!isAdmin && !(isCreator && creatorCanControl)) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Hanya pembuat rapat atau Admin yang dapat membuka/menutup QR',
          },
          403
        );
      }

      let nextExpiresAt = row.session.qr_expires_at;
      if (
        parsed.data.close_time !== undefined ||
        parsed.data.qr_expires_at !== undefined
      ) {
        const resolved = resolveQrExpiresAt(
          row.event.start_date,
          parsed.data.close_time,
          parsed.data.qr_expires_at
        );
        if (!resolved) {
          return c.json(
            {
              error: 'VALIDATION_ERROR',
              message: 'Format jam & menit tutup QR tidak valid',
            },
            400
          );
        }
        nextExpiresAt = resolved;
      }

      const nextIsOpen = parsed.data.qr_is_open ?? row.session.qr_is_open;
      const [updated] = await db
        .update(meetingAttendanceSessions)
        .set({
          qr_is_open: nextIsOpen,
          qr_expires_at: nextExpiresAt,
          updated_at: new Date(),
        })
        .where(eq(meetingAttendanceSessions.id, sessionId))
        .returning();

      await auditService.record({
        entity_type: 'meeting_attendance_session',
        entity_id: sessionId,
        action: 'UPDATE_QR_SESSION_STATE',
        performed_by: auth.assistant.nim,
        details: {
          qr_is_open: updated!.qr_is_open,
          qr_expires_at: updated!.qr_expires_at.toISOString(),
        },
      });

      return c.json(
        {
          session: {
            id: updated!.id,
            qr_is_open: updated!.qr_is_open,
            qr_expires_at: updated!.qr_expires_at.toISOString(),
          },
        },
        200
      );
    }
  );

  // Scan QR (Verify -> Selfie -> Check-In)
  router.post(
    '/scan/verify',
    requireJabatanPermission('absensi.scan', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = VerifyQrScanInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Payload scan QR tidak valid',
          },
          400
        );
      }

      const check = await validateQrScanForAssistant(
        db,
        parsed.data.qr_token,
        auth.assistant.id,
        parsed.data.lat,
        parsed.data.lng
      );

      if (!check.ok) {
        return c.json(
          {
            error: check.code,
            message: check.message,
            ...(check.details ?? {}),
          },
          check.status
        );
      }

      return c.json(
        {
          verified: true,
          session: {
            id: check.session.id,
            title: check.eventTitle,
            geofence_enabled: check.session.geofence_enabled,
            location_name: check.session.location_name,
            qr_expires_at: check.session.qr_expires_at.toISOString(),
          },
          predicted_status: check.predictedStatus,
          participation_tag: check.participationTag,
          distance_meters: check.distanceMeters,
        },
        200
      );
    }
  );

  router.post(
    '/check-in',
    requireJabatanPermission('absensi.scan', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CheckInAttendanceInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Data check-in tidak valid',
          },
          400
        );
      }

      const selfieUrl = parsed.data.selfie_url.trim();
      if (!selfieUrl.startsWith('/uploads/attendance-selfies/')) {
        return c.json(
          {
            error: 'INVALID_SELFIE',
            message: 'Selfie harus diunggah ke folder attendance-selfies',
          },
          400
        );
      }
      const relativePath = selfieUrl.replace(/^\/uploads\//, '');
      const storedSelfie = await mediaService.readStoredWebp(relativePath);
      if (!storedSelfie) {
        return c.json(
          {
            error: 'INVALID_SELFIE',
            message: 'Berkas foto selfie tidak ditemukan di penyimpanan',
          },
          400
        );
      }

      const check = await validateQrScanForAssistant(
        db,
        parsed.data.qr_token,
        auth.assistant.id,
        parsed.data.lat,
        parsed.data.lng
      );

      if (!check.ok) {
        return c.json(
          {
            error: check.code,
            message: check.message,
            ...(check.details ?? {}),
          },
          check.status
        );
      }

      const now = new Date();
      const finalStatus = resolveAttendanceCheckInStatus(
        now,
        check.session.qr_expires_at
      );

      const outcome = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(meetingAttendanceRecords)
          .where(
            and(
              eq(meetingAttendanceRecords.session_id, check.session.id),
              eq(meetingAttendanceRecords.assistant_id, auth.assistant.id)
            )
          );

        if (
          current &&
          (current.status === 'HADIR' || current.status === 'TELAT')
        ) {
          return { conflict: true as const };
        }

        if (current) {
          const [updated] = await tx
            .update(meetingAttendanceRecords)
            .set({
              status: finalStatus,
              checked_in_at: now,
              selfie_url: selfieUrl,
              checkin_lat: parsed.data.lat ?? null,
              checkin_lng: parsed.data.lng ?? null,
              distance_meters: check.distanceMeters,
              is_manual_override: false,
              override_by: null,
              override_note: null,
              updated_at: now,
            })
            .where(eq(meetingAttendanceRecords.id, current.id))
            .returning();
          return { conflict: false as const, record: updated! };
        }

        const [inserted] = await tx
          .insert(meetingAttendanceRecords)
          .values({
            session_id: check.session.id,
            assistant_id: auth.assistant.id,
            participation_tag: 'TAMBAHAN',
            status: finalStatus,
            checked_in_at: now,
            selfie_url: selfieUrl,
            checkin_lat: parsed.data.lat ?? null,
            checkin_lng: parsed.data.lng ?? null,
            distance_meters: check.distanceMeters,
          })
          .returning();

        return { conflict: false as const, record: inserted! };
      });

      if (outcome.conflict) {
        return c.json(
          {
            error: 'ALREADY_CHECKED_IN',
            message: 'Anda sudah tercatat melakukan absensi pada rapat ini',
          },
          409
        );
      }

      await auditService.record({
        entity_type: 'meeting_attendance_record',
        entity_id: outcome.record.id,
        action: 'CHECKIN_ATTENDANCE',
        performed_by: auth.assistant.nim,
        details: {
          session_id: check.session.id,
          status: outcome.record.status,
          participation_tag: outcome.record.participation_tag,
          distance_meters: outcome.record.distance_meters,
        },
      });

      return c.json(
        {
          record: outcome.record,
          session_title: check.eventTitle,
        },
        201
      );
    }
  );

  return router;
}
