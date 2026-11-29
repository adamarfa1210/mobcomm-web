import {
  UpdateGoogleCalendarConfigInputSchema,
  UpsertCalendarEventInputSchema,
} from '@mobcomm/shared';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { AuditLogService } from '../services/audit.service.js';
import { GoogleCalendarService } from '../services/calendar.service.js';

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
      const { config, events } = await calendarService.listEvents();
      return c.json(
        {
          calendar_config: {
            calendar_id: config.calendar_id,
            account_email: config.account_email,
          },
          events,
        },
        200
      );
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
