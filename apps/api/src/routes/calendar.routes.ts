import {
  CALENDAR_CATEGORY_COLORS,
  CreateCalendarCategoryInputSchema,
  ReorderItemsInputSchema,
  UpdateCalendarCategoryInputSchema,
  UpdateGoogleCalendarConfigInputSchema,
  UpsertCalendarEventInputSchema,
  type CalendarCategoryColor,
  type CalendarCategoryDto,
} from '@mobcomm/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/index.js';
import {
  attendanceLocations,
  calendarCategories,
  calendarEvents,
  draftItems,
  meetingAttendanceRecords,
  meetingAttendanceSessions,
} from '../db/schema.js';
import { resolveQrExpiresAt } from '../lib/attendance-geo.js';
import { isProtectedAdminJabatan } from '../lib/jabatan-security.js';
import { getMeetingRolePermissionsMap } from '../lib/meeting-permissions.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import {
  ParticipantResolutionError,
  resolveMeetingParticipantIds,
} from '../services/attendance-participants.service.js';
import { AuditLogService } from '../services/audit.service.js';
import { GoogleCalendarService } from '../services/calendar.service.js';
import type { NotificationService } from '../services/notification.service.js';

function normalizeCategoryColor(raw: string): CalendarCategoryColor {
  return (CALENDAR_CATEGORY_COLORS as readonly string[]).includes(raw)
    ? (raw as CalendarCategoryColor)
    : 'blue';
}

function toCategoryDto(
  row: typeof calendarCategories.$inferSelect
): CalendarCategoryDto {
  return {
    id: row.id,
    name: row.name,
    color: normalizeCategoryColor(row.color),
    sort_order: row.sort_order,
  };
}

async function listOrderedCategories(
  db: AppDatabase
): Promise<CalendarCategoryDto[]> {
  const rows = await db
    .select()
    .from(calendarCategories)
    .orderBy(
      asc(calendarCategories.sort_order),
      asc(calendarCategories.created_at)
    );
  return rows.map(toCategoryDto);
}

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
        message: 'Terdapat ID yang tidak ditemukan pada daftar urutan',
      };
    }
  }
  const remaining = existingRows
    .map((row) => row.id)
    .filter((id) => !uniqueRequested.has(id));
  return { ok: true, orderedIds: [...requestedIds, ...remaining] };
}

export function createCalendarRoutes(
  db: AppDatabase,
  calendarService: GoogleCalendarService = new GoogleCalendarService(db),
  notificationService?: NotificationService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get(
    '/',
    requireJabatanPermission('kalender.lab', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const auth = c.get('auth');
      const [{ config, events }, categories, meetingPerms] = await Promise.all([
        calendarService.listEvents(),
        listOrderedCategories(db),
        getMeetingRolePermissionsMap(db),
      ]);

      const eventIds = events.map((ev) => ev.id);
      const sessionRows =
        eventIds.length > 0
          ? await db
              .select()
              .from(meetingAttendanceSessions)
              .where(inArray(meetingAttendanceSessions.calendar_event_id, eventIds))
          : [];
      const sessionByEventId = new Map(
        sessionRows.map((row) => [row.calendar_event_id, row])
      );
      const creatorCanControlQr =
        meetingPerms['PEMBUAT_RAPAT']?.['meeting.qr_control'] !== 'DENIED';
      const isAdmin = isProtectedAdminJabatan(auth.jabatan);

      const enrichedEvents = events.map((ev) => {
        const session = sessionByEventId.get(ev.id);
        if (!session) {
          return {
            ...ev,
            created_by: ev.created_by ?? null,
            attendance_qr: null,
          };
        }
        const isCreator = session.created_by === auth.assistant.id;
        return {
          ...ev,
          created_by: ev.created_by ?? session.created_by ?? null,
          attendance_qr: {
            session_id: session.id,
            has_qr: true,
            qr_is_open: session.qr_is_open,
            qr_expires_at: session.qr_expires_at.toISOString(),
            geofence_enabled: session.geofence_enabled,
            location_name: session.location_name,
            is_creator: isCreator,
            can_manage_qr: isAdmin || (isCreator && creatorCanControlQr),
          },
        };
      });

      return c.json(
        {
          calendar_config: {
            calendar_id: config.calendar_id,
            account_email: config.account_email,
          },
          events: enrichedEvents,
          categories,
        },
        200
      );
    }
  );

  // Calendar Categories Management (must be registered BEFORE /:eventId routes)
  router.get('/categories', async (c) => {
    const auth = c.get('auth');
    const canRead =
      auth.permissions['kalender.lab'] === 'CRUD' ||
      auth.permissions['kalender.lab'] === 'VIEW_ONLY' ||
      auth.permissions['settings.access'] === 'ALLOWED' ||
      auth.permissions['kalender.kategori'] === 'ALLOWED';

    if (!canRead) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin melihat daftar kategori kalender',
        },
        403
      );
    }

    const categories = await listOrderedCategories(db);
    return c.json({ categories }, 200);
  });

  router.post(
    '/categories',
    requireJabatanPermission('kalender.kategori', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateCalendarCategoryInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input kategori agenda tidak valid',
          },
          400
        );
      }

      const normalizedName = parsed.data.name.trim().toLowerCase();
      const duplicate = await db
        .select()
        .from(calendarCategories)
        .where(
          sql`lower(trim(${calendarCategories.name})) = ${normalizedName}`
        );

      if (duplicate[0]) {
        return c.json(
          {
            error: 'DUPLICATE_CALENDAR_CATEGORY',
            message: 'Nama kategori agenda sudah terdaftar',
          },
          409
        );
      }

      const existing = await db.select().from(calendarCategories);
      const nextSortOrder =
        existing.reduce((max, row) => Math.max(max, row.sort_order), 0) + 1;

      const [created] = await db
        .insert(calendarCategories)
        .values({
          name: parsed.data.name,
          color: parsed.data.color,
          sort_order: nextSortOrder,
        })
        .returning();

      if (!created) {
        return c.json(
          { error: 'INTERNAL_ERROR', message: 'Gagal membuat kategori agenda' },
          500
        );
      }

      await auditService.record({
        entity_type: 'calendar_category',
        entity_id: created.id,
        action: 'CREATE_CALENDAR_CATEGORY',
        performed_by: auth.assistant.nim,
        details: { name: created.name, color: created.color },
      });

      return c.json({ category: toCategoryDto(created) }, 201);
    }
  );

  router.put(
    '/categories/reorder',
    requireJabatanPermission('kalender.kategori', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = ReorderItemsInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Urutan kategori tidak valid',
          },
          400
        );
      }

      const existingRows = await db
        .select()
        .from(calendarCategories)
        .orderBy(
          asc(calendarCategories.sort_order),
          asc(calendarCategories.created_at)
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
            .update(calendarCategories)
            .set({ sort_order: idx + 1, updated_at: new Date() })
            .where(eq(calendarCategories.id, id));
        }
      });

      await auditService.record({
        entity_type: 'calendar_category',
        entity_id: 'reorder',
        action: 'REORDER_CALENDAR_CATEGORIES',
        performed_by: auth.assistant.nim,
        details: { ordered_ids: resolved.orderedIds },
      });

      const categories = await listOrderedCategories(db);
      return c.json({ categories }, 200);
    }
  );

  router.patch(
    '/categories/:id',
    requireUuidParam('id'),
    requireJabatanPermission('kalender.kategori', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const categoryId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateCalendarCategoryInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input pembaruan kategori tidak valid',
          },
          400
        );
      }

      const [existing] = await db
        .select()
        .from(calendarCategories)
        .where(eq(calendarCategories.id, categoryId));

      if (!existing) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Kategori agenda tidak ditemukan' },
          404
        );
      }

      const normalizedName = parsed.data.name.trim().toLowerCase();
      const duplicates = await db
        .select()
        .from(calendarCategories)
        .where(
          sql`lower(trim(${calendarCategories.name})) = ${normalizedName}`
        );

      if (duplicates.some((row) => row.id !== categoryId)) {
        return c.json(
          {
            error: 'DUPLICATE_CALENDAR_CATEGORY',
            message: 'Nama kategori sudah digunakan oleh kategori lain',
          },
          409
        );
      }

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(calendarCategories)
          .set({
            name: parsed.data.name,
            color: parsed.data.color,
            updated_at: new Date(),
          })
          .where(eq(calendarCategories.id, categoryId))
          .returning();

        if (existing.name !== parsed.data.name) {
          await tx
            .update(calendarEvents)
            .set({ category: parsed.data.name })
            .where(eq(calendarEvents.category, existing.name));
        }

        return row;
      });

      if (!updated) {
        return c.json(
          { error: 'INTERNAL_ERROR', message: 'Gagal memperbarui kategori' },
          500
        );
      }

      await auditService.record({
        entity_type: 'calendar_category',
        entity_id: categoryId,
        action: 'UPDATE_CALENDAR_CATEGORY',
        performed_by: auth.assistant.nim,
        details: {
          old_name: existing.name,
          name: updated.name,
          color: updated.color,
        },
      });

      return c.json({ category: toCategoryDto(updated) }, 200);
    }
  );

  router.delete(
    '/categories/:id',
    requireUuidParam('id'),
    requireJabatanPermission('kalender.kategori', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const categoryId = c.req.param('id');

      const [existing] = await db
        .select()
        .from(calendarCategories)
        .where(eq(calendarCategories.id, categoryId));

      if (!existing) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Kategori agenda tidak ditemukan' },
          404
        );
      }

      // Opsi A: hanya hapus dari daftar pilihan master tanpa menyentuh agenda historis di calendar_events
      await db
        .delete(calendarCategories)
        .where(eq(calendarCategories.id, categoryId));

      await auditService.record({
        entity_type: 'calendar_category',
        entity_id: categoryId,
        action: 'DELETE_CALENDAR_CATEGORY',
        performed_by: auth.assistant.nim,
        details: { deleted_name: existing.name },
      });

      return c.json({ status: 'deleted' }, 200);
    }
  );

  // 15U: Tambah Agenda Lab (Google Calendar API + Opsional Generate QR Absensi)
  router.post(
    '/',
    requireJabatanPermission('kalender.lab', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpsertCalendarEventInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input agenda tidak valid',
          },
          400
        );
      }

      const qrCfg = parsed.data.qr_attendance;
      let qrExpiresAt: Date | null = null;
      let participantIds: string[] = [];
      let scopeIds: string[] = [];
      let locationSnapshot: {
        location_id: string | null;
        location_name: string | null;
        target_lat: number | null;
        target_lng: number | null;
        radius_meters: number | null;
      } = {
        location_id: null,
        location_name: null,
        target_lat: null,
        target_lng: null,
        radius_meters: null,
      };

      if (qrCfg?.enabled) {
        if (auth.permissions['kalender.qr'] !== 'ALLOWED') {
          return c.json(
            {
              error: 'FORBIDDEN',
              message: 'Jabatan Anda tidak diizinkan membuat QR absensi rapat',
            },
            403
          );
        }

        qrExpiresAt = resolveQrExpiresAt(
          parsed.data.start_date,
          qrCfg.close_time,
          qrCfg.qr_expires_at
        );
        if (!qrExpiresAt) {
          return c.json(
            {
              error: 'VALIDATION_ERROR',
              message:
                'Jam & menit tutup QR wajib diisi dengan format valid (HH:MM atau ISO)',
            },
            400
          );
        }

        if (qrCfg.geofence_enabled) {
          if (!qrCfg.location_id) {
            return c.json(
              {
                error: 'VALIDATION_ERROR',
                message: 'Pilih lokasi geofencing atau nonaktifkan geofencing untuk rapat Online',
              },
              400
            );
          }
          const [loc] = await db
            .select()
            .from(attendanceLocations)
            .where(eq(attendanceLocations.id, qrCfg.location_id));
          if (!loc) {
            return c.json(
              { error: 'NOT_FOUND', message: 'Lokasi geofencing tidak ditemukan' },
              404
            );
          }
          if (!loc.is_active) {
            return c.json(
              {
                error: 'LOCATION_INACTIVE',
                message: 'Lokasi geofencing yang dipilih sedang tidak aktif',
              },
              400
            );
          }
          locationSnapshot = {
            location_id: loc.id,
            location_name: loc.name,
            target_lat: loc.latitude,
            target_lng: loc.longitude,
            radius_meters: loc.radius_meters,
          };
        }

        try {
          const resolved = await resolveMeetingParticipantIds(db, qrCfg);
          participantIds = resolved.assistantIds;
          scopeIds = resolved.scopeIds;
        } catch (err) {
          if (err instanceof ParticipantResolutionError) {
            return c.json({ error: err.code, message: err.message }, err.status);
          }
          throw err;
        }
      }

      const event = await calendarService.createEvent(
        parsed.data,
        auth.assistant.id
      );

      if (!qrCfg?.enabled) {
        await auditService.record({
          entity_type: 'calendar_event',
          entity_id: event.id,
          action: 'CREATE_CALENDAR_EVENT',
          performed_by: auth.assistant.nim,
          details: { title: event.title, start_date: event.start_date },
        });
        if (notificationService) {
          await notificationService.dispatchToAllActiveAssistants({
            eventKey: 'calendar.event_changed',
            excludeHiddenRuleKey: 'kalender.lab',
            title: 'Agenda Kalender Lab Baru',
            body: `${event.title} (${event.start_date})`,
            actionUrl: '/kalender',
            entityType: 'calendar_event',
            entityId: event.id,
            actorAssistantId: auth.assistant.id,
          });
        }
        return c.json(
          {
            event: {
              ...event,
              created_by: auth.assistant.id,
              attendance_qr: null,
            },
          },
          201
        );
      }

      const qrToken = crypto.randomBytes(24).toString('base64url');
      let createdSession: typeof meetingAttendanceSessions.$inferSelect;
      let createdDraft: typeof draftItems.$inferSelect;

      try {
        const result = await db.transaction(async (tx) => {
          const [session] = await tx
            .insert(meetingAttendanceSessions)
            .values({
              calendar_event_id: event.id,
              created_by: auth.assistant.id,
              qr_token: qrToken,
              qr_is_open: true,
              qr_expires_at: qrExpiresAt!,
              geofence_enabled: qrCfg.geofence_enabled,
              location_id: locationSnapshot.location_id,
              location_name: locationSnapshot.location_name,
              target_lat: locationSnapshot.target_lat,
              target_lng: locationSnapshot.target_lng,
              radius_meters: locationSnapshot.radius_meters,
              participant_mode: qrCfg.participant_mode,
              participant_scope_ids: scopeIds,
            })
            .returning();

          if (participantIds.length > 0) {
            await tx.insert(meetingAttendanceRecords).values(
              participantIds.map((assistantId) => ({
                session_id: session!.id,
                assistant_id: assistantId,
                participation_tag: 'WAJIB',
                status: 'TIDAK_HADIR',
              }))
            );
          }

          const [draft] = await tx
            .insert(draftItems)
            .values({
              draft_type: 'MEETING_ATTENDANCE',
              title: event.title,
              reference_id: session!.id,
              owner_assistant_id: auth.assistant.id,
              status: 'ACTIVE',
              metadata_json: {
                calendar_event_id: event.id,
                start_date: event.start_date,
                end_date: event.end_date,
                geofence_enabled: qrCfg.geofence_enabled,
                location_name: locationSnapshot.location_name,
              },
            })
            .returning();

          return { session: session!, draft: draft! };
        });
        createdSession = result.session;
        createdDraft = result.draft;
      } catch (err) {
        await calendarService.deleteEvent(event.id).catch(() => {});
        throw err;
      }

      await auditService.record({
        entity_type: 'calendar_event',
        entity_id: event.id,
        action: 'CREATE_CALENDAR_EVENT_WITH_QR',
        performed_by: auth.assistant.nim,
        details: {
          title: event.title,
          start_date: event.start_date,
          session_id: createdSession.id,
          participant_mode: qrCfg.participant_mode,
          participant_count: participantIds.length,
          geofence_enabled: qrCfg.geofence_enabled,
        },
      });

      if (notificationService) {
        await notificationService.dispatchToAllActiveAssistants({
          eventKey: 'calendar.event_changed',
          excludeHiddenRuleKey: 'kalender.lab',
          title: 'Agenda Kalender Lab Baru',
          body: `${event.title} (${event.start_date})`,
          actionUrl: '/kalender',
          entityType: 'calendar_event',
          entityId: event.id,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json(
        {
          event: {
            ...event,
            created_by: auth.assistant.id,
            attendance_qr: {
              session_id: createdSession.id,
              has_qr: true,
              qr_is_open: createdSession.qr_is_open,
              qr_expires_at: createdSession.qr_expires_at.toISOString(),
              geofence_enabled: createdSession.geofence_enabled,
              location_name: createdSession.location_name,
              is_creator: true,
              can_manage_qr: true,
            },
          },
          attendance_session: {
            id: createdSession.id,
            qr_token: createdSession.qr_token,
            qr_is_open: createdSession.qr_is_open,
            qr_expires_at: createdSession.qr_expires_at.toISOString(),
            geofence_enabled: createdSession.geofence_enabled,
            location_name: createdSession.location_name,
            participant_count: participantIds.length,
          },
          draft_id: createdDraft.id,
        },
        201
      );
    }
  );

  // 15U: Edit Agenda Lab
  router.patch(
    '/:eventId',
    requireJabatanPermission('kalender.lab', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const eventId = c.req.param('eventId');
      const body = await c.req.json().catch(() => null);
      const parsed = UpsertCalendarEventInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input agenda tidak valid',
          },
          400
        );
      }

      const [linkedSession] = await db
        .select()
        .from(meetingAttendanceSessions)
        .where(eq(meetingAttendanceSessions.calendar_event_id, eventId));

      if (
        linkedSession &&
        linkedSession.created_by !== auth.assistant.id &&
        !isProtectedAdminJabatan(auth.jabatan)
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Hanya pembuat rapat atau Admin yang dapat mengubah agenda ber-QR',
          },
          403
        );
      }

      const updated = await calendarService.updateEvent(eventId, parsed.data);
      if (!updated) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Agenda tidak ditemukan' },
          404
        );
      }

      if (linkedSession) {
        await db
          .update(draftItems)
          .set({
            title: updated.title,
            metadata_json: {
              calendar_event_id: updated.id,
              start_date: updated.start_date,
              end_date: updated.end_date,
              geofence_enabled: linkedSession.geofence_enabled,
              location_name: linkedSession.location_name,
            },
            updated_at: new Date(),
          })
          .where(
            and(
              eq(draftItems.draft_type, 'MEETING_ATTENDANCE'),
              eq(draftItems.reference_id, linkedSession.id)
            )
          );
      }

      await auditService.record({
        entity_type: 'calendar_event',
        entity_id: eventId,
        action: 'UPDATE_CALENDAR_EVENT',
        performed_by: auth.assistant.nim,
        details: { title: updated.title },
      });

      if (notificationService) {
        await notificationService.dispatchToAllActiveAssistants({
          eventKey: 'calendar.event_changed',
          excludeHiddenRuleKey: 'kalender.lab',
          title: 'Agenda Kalender Lab Diperbarui',
          body: `${updated.title} (${updated.start_date})`,
          actionUrl: '/kalender',
          entityType: 'calendar_event',
          entityId: updated.id,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json({ event: updated }, 200);
    }
  );

  // 15W: Hapus Agenda Lab
  router.delete(
    '/:eventId',
    requireJabatanPermission('kalender.lab', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const eventId = c.req.param('eventId');

      const [linkedSession] = await db
        .select()
        .from(meetingAttendanceSessions)
        .where(eq(meetingAttendanceSessions.calendar_event_id, eventId));

      if (
        linkedSession &&
        linkedSession.created_by !== auth.assistant.id &&
        !isProtectedAdminJabatan(auth.jabatan)
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Hanya pembuat rapat atau Admin yang dapat menghapus agenda ber-QR',
          },
          403
        );
      }

      const deleted = await calendarService.deleteEvent(eventId);
      if (!deleted) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Agenda tidak ditemukan' },
          404
        );
      }

      if (linkedSession) {
        await db
          .delete(draftItems)
          .where(
            and(
              eq(draftItems.draft_type, 'MEETING_ATTENDANCE'),
              eq(draftItems.reference_id, linkedSession.id)
            )
          );
      }

      await auditService.record({
        entity_type: 'calendar_event',
        entity_id: eventId,
        action: 'DELETE_CALENDAR_EVENT',
        performed_by: auth.assistant.nim,
      });

      return c.json({ status: 'deleted' }, 200);
    }
  );

  // 07-F: Dynamic Google Calendar Config in system_settings (Encrypted)
  router.get(
    '/config',
    requireJabatanPermission('settings.integrasi', ['ALLOWED']),
    async (c) => {
      const config = await calendarService.getConfig();
      return c.json(
        {
          config: {
            calendar_id: config.calendar_id,
            account_email: config.account_email,
            has_token: Boolean(config.api_token),
          },
        },
        200
      );
    }
  );

  router.put(
    '/config',
    requireJabatanPermission('settings.integrasi', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateGoogleCalendarConfigInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Konfigurasi Google Calendar tidak valid',
          },
          400
        );
      }

      const { config } = await calendarService.updateConfig(
        parsed.data,
        auth.assistant.id
      );

      await auditService.record({
        entity_type: 'system_setting',
        entity_id: 'google_calendar_config',
        action: 'UPDATE_GOOGLE_CALENDAR_CONFIG',
        performed_by: auth.assistant.nim,
        details: {
          calendar_id: config.calendar_id,
          account_email: config.account_email,
        },
      });

      return c.json(
        {
          config: {
            calendar_id: config.calendar_id,
            account_email: config.account_email,
            has_token: Boolean(config.api_token),
          },
        },
        200
      );
    }
  );

  return router;
}
