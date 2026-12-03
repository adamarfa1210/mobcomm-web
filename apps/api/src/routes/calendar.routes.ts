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
import { asc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import { calendarCategories, calendarEvents } from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';
import { GoogleCalendarService } from '../services/calendar.service.js';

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
  calendarService: GoogleCalendarService = new GoogleCalendarService(db)
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get(
    '/',
    requireJabatanPermission('kalender.lab', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const [{ config, events }, categories] = await Promise.all([
        calendarService.listEvents(),
        listOrderedCategories(db),
      ]);
      return c.json(
        {
          calendar_config: {
            calendar_id: config.calendar_id,
            account_email: config.account_email,
          },
          events,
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

  // 15U: Tambah Agenda Lab (Google Calendar API)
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

      const event = await calendarService.createEvent(parsed.data);

      await auditService.record({
        entity_type: 'calendar_event',
        entity_id: event.id,
        action: 'CREATE_CALENDAR_EVENT',
        performed_by: auth.assistant.nim,
        details: { title: event.title, start_date: event.start_date },
      });

      return c.json({ event }, 201);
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

      const updated = await calendarService.updateEvent(eventId, parsed.data);
      if (!updated) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Agenda tidak ditemukan' },
          404
        );
      }

      await auditService.record({
        entity_type: 'calendar_event',
        entity_id: eventId,
        action: 'UPDATE_CALENDAR_EVENT',
        performed_by: auth.assistant.nim,
        details: { title: updated.title },
      });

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

      const deleted = await calendarService.deleteEvent(eventId);
      if (!deleted) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Agenda tidak ditemukan' },
          404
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
