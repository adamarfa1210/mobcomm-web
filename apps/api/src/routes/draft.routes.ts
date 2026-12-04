import {
  DRAFT_TYPES,
  UpdateAttendanceRecordStatusInputSchema,
} from '@mobcomm/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  calendarEvents,
  draftItems,
  jabatanPositions,
  labDivisions,
  meetingAttendanceRecords,
  meetingAttendanceSessions,
} from '../db/schema.js';
import { isProtectedAdminJabatan } from '../lib/jabatan-security.js';
import { getMeetingRolePermissionsMap } from '../lib/meeting-permissions.js';
import { requireAuth, type AuthenticatedContext } from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';

function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildAttendanceSummary(
  records: ReadonlyArray<{ status: string; participation_tag: string }>
) {
  return {
    total_wajib: records.filter((r) => r.participation_tag === 'WAJIB').length,
    total_tambahan: records.filter((r) => r.participation_tag === 'TAMBAHAN')
      .length,
    hadir: records.filter((r) => r.status === 'HADIR').length,
    telat: records.filter((r) => r.status === 'TELAT').length,
    tidak_hadir: records.filter((r) => r.status === 'TIDAK_HADIR').length,
  };
}

export function createDraftRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get('/', async (c) => {
    const auth = c.get('auth');
    const isAdmin = isProtectedAdminJabatan(auth.jabatan);
    const draftAccess = auth.permissions['draft.access'] ?? 'HIDDEN';

    if (!isAdmin && draftAccess !== 'ALL' && draftAccess !== 'SCOPED') {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengakses menu Draft',
        },
        403
      );
    }

    const typeFilter = c.req.query('type');
    if (
      typeFilter &&
      !(DRAFT_TYPES as readonly string[]).includes(typeFilter)
    ) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: 'Tipe draft tidak valid' },
        400
      );
    }

    const items = typeFilter
      ? await db
          .select()
          .from(draftItems)
          .where(eq(draftItems.draft_type, typeFilter))
          .orderBy(desc(draftItems.created_at))
      : await db.select().from(draftItems).orderBy(desc(draftItems.created_at));

    const sessionIds = items
      .filter((item) => item.draft_type === 'MEETING_ATTENDANCE')
      .map((item) => item.reference_id);

    const sessions =
      sessionIds.length > 0
        ? await db
            .select({
              session: meetingAttendanceSessions,
              event: calendarEvents,
            })
            .from(meetingAttendanceSessions)
            .innerJoin(
              calendarEvents,
              eq(meetingAttendanceSessions.calendar_event_id, calendarEvents.id)
            )
            .where(inArray(meetingAttendanceSessions.id, sessionIds))
        : [];
    const sessionById = new Map(sessions.map((row) => [row.session.id, row]));

    const allRecords =
      sessionIds.length > 0
        ? await db
            .select({
              session_id: meetingAttendanceRecords.session_id,
              assistant_id: meetingAttendanceRecords.assistant_id,
              status: meetingAttendanceRecords.status,
              participation_tag: meetingAttendanceRecords.participation_tag,
            })
            .from(meetingAttendanceRecords)
            .where(inArray(meetingAttendanceRecords.session_id, sessionIds))
        : [];

    const recordsBySession = new Map<
      string,
      Array<{
        assistant_id: string;
        status: string;
        participation_tag: string;
      }>
    >();
    for (const rec of allRecords) {
      const list = recordsBySession.get(rec.session_id) ?? [];
      list.push(rec);
      recordsBySession.set(rec.session_id, list);
    }

    const meetingPerms = await getMeetingRolePermissionsMap(db);
    const isAllAccess = isAdmin || draftAccess === 'ALL';
    const creatorDraftView =
      meetingPerms['PEMBUAT_RAPAT']?.['meeting.draft_view'] ?? 'FULL';
    const pesertaDraftView =
      meetingPerms['PESERTA_RAPAT']?.['meeting.draft_view'] ?? 'SELF_ONLY';

    const visibleDrafts = [];
    for (const item of items) {
      const linked = sessionById.get(item.reference_id);
      if (!linked) continue;

      const sessionRecords = recordsBySession.get(linked.session.id) ?? [];
      const myRecord = sessionRecords.find(
        (r) => r.assistant_id === auth.assistant.id
      );
      const isCreator = linked.session.created_by === auth.assistant.id;

      if (isAllAccess) {
        visibleDrafts.push({
          id: item.id,
          draft_type: item.draft_type,
          title: item.title,
          reference_id: item.reference_id,
          status: item.status,
          created_at: item.created_at,
          viewer_role: isCreator ? 'PEMBUAT_RAPAT' : 'ALL',
          view_mode: 'FULL',
          meeting: {
            session_id: linked.session.id,
            calendar_event_id: linked.event.id,
            start_date: linked.event.start_date,
            end_date: linked.event.end_date,
            geofence_enabled: linked.session.geofence_enabled,
            location_name: linked.session.location_name,
            qr_is_open: linked.session.qr_is_open,
            qr_expires_at: linked.session.qr_expires_at.toISOString(),
          },
          summary: buildAttendanceSummary(sessionRecords),
          my_record: myRecord ?? null,
        });
        continue;
      }

      if (isCreator && creatorDraftView !== 'DENIED') {
        visibleDrafts.push({
          id: item.id,
          draft_type: item.draft_type,
          title: item.title,
          reference_id: item.reference_id,
          status: item.status,
          created_at: item.created_at,
          viewer_role: 'PEMBUAT_RAPAT',
          view_mode: creatorDraftView,
          meeting: {
            session_id: linked.session.id,
            calendar_event_id: linked.event.id,
            start_date: linked.event.start_date,
            end_date: linked.event.end_date,
            geofence_enabled: linked.session.geofence_enabled,
            location_name: linked.session.location_name,
            qr_is_open: linked.session.qr_is_open,
            qr_expires_at: linked.session.qr_expires_at.toISOString(),
          },
          summary:
            creatorDraftView === 'FULL'
              ? buildAttendanceSummary(sessionRecords)
              : null,
          my_record: myRecord ?? null,
        });
        continue;
      }

      if (myRecord && pesertaDraftView !== 'DENIED') {
        visibleDrafts.push({
          id: item.id,
          draft_type: item.draft_type,
          title: item.title,
          reference_id: item.reference_id,
          status: item.status,
          created_at: item.created_at,
          viewer_role: 'PESERTA_RAPAT',
          view_mode: pesertaDraftView,
          meeting: {
            session_id: linked.session.id,
            calendar_event_id: linked.event.id,
            start_date: linked.event.start_date,
            end_date: linked.event.end_date,
            geofence_enabled: linked.session.geofence_enabled,
            location_name: linked.session.location_name,
            qr_is_open: linked.session.qr_is_open,
            qr_expires_at: linked.session.qr_expires_at.toISOString(),
          },
          summary:
            pesertaDraftView === 'FULL'
              ? buildAttendanceSummary(sessionRecords)
              : null,
          my_record: myRecord,
        });
      }
    }

    return c.json({ drafts: visibleDrafts }, 200);
  });

  router.get('/:id', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const draftId = c.req.param('id');
    const isAdmin = isProtectedAdminJabatan(auth.jabatan);
    const draftAccess = auth.permissions['draft.access'] ?? 'HIDDEN';

    if (!isAdmin && draftAccess !== 'ALL' && draftAccess !== 'SCOPED') {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengakses detail Draft',
        },
        403
      );
    }

    const [draft] = await db
      .select()
      .from(draftItems)
      .where(eq(draftItems.id, draftId));

    if (!draft) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Draft tidak ditemukan' },
        404
      );
    }

    const [linked] = await db
      .select({
        session: meetingAttendanceSessions,
        event: calendarEvents,
      })
      .from(meetingAttendanceSessions)
      .innerJoin(
        calendarEvents,
        eq(meetingAttendanceSessions.calendar_event_id, calendarEvents.id)
      )
      .where(eq(meetingAttendanceSessions.id, draft.reference_id));

    if (!linked) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Data sesi rapat tidak ditemukan' },
        404
      );
    }

    const meetingPerms = await getMeetingRolePermissionsMap(db);
    const isAllAccess = isAdmin || draftAccess === 'ALL';
    const isCreator = linked.session.created_by === auth.assistant.id;
    const creatorView =
      meetingPerms['PEMBUAT_RAPAT']?.['meeting.draft_view'] ?? 'FULL';
    const pesertaView =
      meetingPerms['PESERTA_RAPAT']?.['meeting.draft_view'] ?? 'SELF_ONLY';

    const canControlQr =
      isAdmin ||
      (isCreator &&
        meetingPerms['PEMBUAT_RAPAT']?.['meeting.qr_control'] === 'ALLOWED');
    const canOverrideStatus =
      isAdmin ||
      (isCreator &&
        meetingPerms['PEMBUAT_RAPAT']?.['meeting.attendance_override'] ===
          'ALLOWED');
    const canExport =
      isAdmin ||
      isAllAccess ||
      (isCreator &&
        meetingPerms['PEMBUAT_RAPAT']?.['meeting.export'] === 'ALLOWED');

    const isFullCreator = isCreator && creatorView === 'FULL';

    const detailedRecords = await db
      .select({
        id: meetingAttendanceRecords.id,
        session_id: meetingAttendanceRecords.session_id,
        assistant_id: meetingAttendanceRecords.assistant_id,
        participation_tag: meetingAttendanceRecords.participation_tag,
        status: meetingAttendanceRecords.status,
        checked_in_at: meetingAttendanceRecords.checked_in_at,
        selfie_url: meetingAttendanceRecords.selfie_url,
        checkin_lat: meetingAttendanceRecords.checkin_lat,
        checkin_lng: meetingAttendanceRecords.checkin_lng,
        distance_meters: meetingAttendanceRecords.distance_meters,
        is_manual_override: meetingAttendanceRecords.is_manual_override,
        override_by: meetingAttendanceRecords.override_by,
        override_note: meetingAttendanceRecords.override_note,
        nim: assistants.nim,
        full_name: assistants.full_name,
        nickname: assistants.nickname,
        assistant_code: assistants.assistant_code,
        jabatan_name: jabatanPositions.name,
        division_name: labDivisions.name,
      })
      .from(meetingAttendanceRecords)
      .innerJoin(
        assistants,
        eq(meetingAttendanceRecords.assistant_id, assistants.id)
      )
      .innerJoin(
        jabatanPositions,
        eq(assistants.jabatan_id, jabatanPositions.id)
      )
      .leftJoin(labDivisions, eq(assistants.division_id, labDivisions.id))
      .where(eq(meetingAttendanceRecords.session_id, linked.session.id));

    const myDetailedRecord =
      detailedRecords.find((r) => r.assistant_id === auth.assistant.id) ?? null;

    const showFull =
      isAllAccess ||
      isFullCreator ||
      (myDetailedRecord !== null && pesertaView === 'FULL');

    if (showFull) {
      return c.json(
        {
          draft: {
            id: draft.id,
            draft_type: draft.draft_type,
            title: draft.title,
            status: draft.status,
            created_at: draft.created_at,
          },
          view_mode: 'FULL',
          meeting: {
            session_id: linked.session.id,
            calendar_event_id: linked.event.id,
            title: linked.event.title,
            description: linked.event.description,
            start_date: linked.event.start_date,
            end_date: linked.event.end_date,
            geofence_enabled: linked.session.geofence_enabled,
            location_name: linked.session.location_name,
            radius_meters: linked.session.radius_meters,
            qr_is_open: linked.session.qr_is_open,
            qr_expires_at: linked.session.qr_expires_at.toISOString(),
            participant_mode: linked.session.participant_mode,
          },
          summary: buildAttendanceSummary(detailedRecords),
          records: detailedRecords,
          my_record: myDetailedRecord,
          permissions: {
            can_control_qr: canControlQr,
            can_override_status: canOverrideStatus,
            can_export: canExport,
          },
        },
        200
      );
    }

    if (
      myDetailedRecord &&
      (pesertaView === 'SELF_ONLY' || (isCreator && creatorView === 'SELF_ONLY'))
    ) {
      return c.json(
        {
          draft: {
            id: draft.id,
            draft_type: draft.draft_type,
            title: draft.title,
            status: draft.status,
            created_at: draft.created_at,
          },
          view_mode: 'SELF_ONLY',
          meeting: {
            session_id: linked.session.id,
            calendar_event_id: linked.event.id,
            title: linked.event.title,
            description: linked.event.description,
            start_date: linked.event.start_date,
            end_date: linked.event.end_date,
            geofence_enabled: linked.session.geofence_enabled,
            location_name: linked.session.location_name,
            radius_meters: linked.session.radius_meters,
            qr_is_open: linked.session.qr_is_open,
            qr_expires_at: linked.session.qr_expires_at.toISOString(),
          },
          summary: null,
          records: [myDetailedRecord],
          my_record: myDetailedRecord,
          permissions: {
            can_control_qr: false,
            can_override_status: false,
            can_export: false,
          },
        },
        200
      );
    }

    return c.json(
      {
        error: 'FORBIDDEN',
        message: 'Tidak memiliki izin melihat rekap kehadiran rapat ini',
      },
      403
    );
  });

  router.patch(
    '/:id/attendance/:recordId',
    requireUuidParam('id'),
    requireUuidParam('recordId'),
    async (c) => {
      const auth = c.get('auth');
      const draftId = c.req.param('id');
      const recordId = c.req.param('recordId');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateAttendanceRecordStatusInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input perubahan status kehadiran tidak valid',
          },
          400
        );
      }

      const [draft] = await db
        .select()
        .from(draftItems)
        .where(eq(draftItems.id, draftId));
      if (!draft) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Draft tidak ditemukan' },
          404
        );
      }

      const [session] = await db
        .select()
        .from(meetingAttendanceSessions)
        .where(eq(meetingAttendanceSessions.id, draft.reference_id));
      if (!session) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Sesi rapat tidak ditemukan' },
          404
        );
      }

      const meetingPerms = await getMeetingRolePermissionsMap(db);
      const isAdmin = isProtectedAdminJabatan(auth.jabatan);
      const isCreator = session.created_by === auth.assistant.id;
      const creatorCanOverride =
        meetingPerms['PEMBUAT_RAPAT']?.['meeting.attendance_override'] ===
        'ALLOWED';

      if (!isAdmin && !(isCreator && creatorCanOverride)) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Hanya pembuat rapat atau Admin yang dapat mengubah status kehadiran',
          },
          403
        );
      }

      const [record] = await db
        .select()
        .from(meetingAttendanceRecords)
        .where(
          and(
            eq(meetingAttendanceRecords.id, recordId),
            eq(meetingAttendanceRecords.session_id, session.id)
          )
        );
      if (!record) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Data kehadiran tidak ditemukan' },
          404
        );
      }

      const now = new Date();
      const [updated] = await db
        .update(meetingAttendanceRecords)
        .set({
          status: parsed.data.status,
          checked_in_at:
            parsed.data.status === 'TIDAK_HADIR'
              ? null
              : record.checked_in_at ?? now,
          is_manual_override: true,
          override_by: auth.assistant.id,
          override_note: parsed.data.note ?? null,
          updated_at: now,
        })
        .where(eq(meetingAttendanceRecords.id, recordId))
        .returning();

      await auditService.record({
        entity_type: 'meeting_attendance_record',
        entity_id: recordId,
        action: 'MANUAL_OVERRIDE_ATTENDANCE',
        performed_by: auth.assistant.nim,
        details: {
          session_id: session.id,
          previous_status: record.status,
          new_status: updated!.status,
          note: updated!.override_note,
        },
      });

      return c.json({ record: updated }, 200);
    }
  );

  router.get('/:id/export', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const draftId = c.req.param('id');

    const [draft] = await db
      .select()
      .from(draftItems)
      .where(eq(draftItems.id, draftId));
    if (!draft) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Draft tidak ditemukan' },
        404
      );
    }

    const [session] = await db
      .select()
      .from(meetingAttendanceSessions)
      .where(eq(meetingAttendanceSessions.id, draft.reference_id));
    if (!session) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Sesi rapat tidak ditemukan' },
        404
      );
    }

    const meetingPerms = await getMeetingRolePermissionsMap(db);
    const isAdmin = isProtectedAdminJabatan(auth.jabatan);
    const isAllAccess = auth.permissions['draft.access'] === 'ALL';
    const isCreator = session.created_by === auth.assistant.id;
    const creatorCanExport =
      meetingPerms['PEMBUAT_RAPAT']?.['meeting.export'] === 'ALLOWED';

    if (!isAdmin && !isAllAccess && !(isCreator && creatorCanExport)) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengunduh rekap kehadiran rapat ini',
        },
        403
      );
    }

    const rows = await db
      .select({
        nim: assistants.nim,
        full_name: assistants.full_name,
        jabatan_name: jabatanPositions.name,
        division_name: labDivisions.name,
        participation_tag: meetingAttendanceRecords.participation_tag,
        status: meetingAttendanceRecords.status,
        checked_in_at: meetingAttendanceRecords.checked_in_at,
        distance_meters: meetingAttendanceRecords.distance_meters,
        is_manual_override: meetingAttendanceRecords.is_manual_override,
        override_note: meetingAttendanceRecords.override_note,
      })
      .from(meetingAttendanceRecords)
      .innerJoin(
        assistants,
        eq(meetingAttendanceRecords.assistant_id, assistants.id)
      )
      .innerJoin(
        jabatanPositions,
        eq(assistants.jabatan_id, jabatanPositions.id)
      )
      .leftJoin(labDivisions, eq(assistants.division_id, labDivisions.id))
      .where(eq(meetingAttendanceRecords.session_id, session.id));

    const header = [
      'NIM',
      'Nama Lengkap',
      'Jabatan',
      'Divisi',
      'Kategori Peserta',
      'Status Kehadiran',
      'Waktu Check-In',
      'Jarak (m)',
      'Koreksi Manual',
      'Catatan',
    ].join(',');

    const csvLines = rows.map((row) =>
      [
        sanitizeCsvCell(row.nim),
        sanitizeCsvCell(row.full_name ?? ''),
        sanitizeCsvCell(row.jabatan_name),
        sanitizeCsvCell(row.division_name ?? '-'),
        sanitizeCsvCell(row.participation_tag),
        sanitizeCsvCell(row.status),
        sanitizeCsvCell(
          row.checked_in_at ? row.checked_in_at.toISOString() : '-'
        ),
        sanitizeCsvCell(
          row.distance_meters !== null ? row.distance_meters : '-'
        ),
        sanitizeCsvCell(row.is_manual_override ? 'Ya' : 'Tidak'),
        sanitizeCsvCell(row.override_note ?? ''),
      ].join(',')
    );

    const csvBody = [header, ...csvLines].join('\n');
    return c.body(csvBody, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="absensi-${draft.id}.csv"`,
      'X-Content-Type-Options': 'nosniff',
    });
  });

  return router;
}
