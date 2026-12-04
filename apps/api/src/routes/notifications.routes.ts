import {
  PushSubscriptionInputSchema,
  UnsubscribePushInputSchema,
  UpdateNotificationPreferencesInputSchema,
} from '@mobcomm/shared';
import { and, count, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  notifications,
  notificationUserPreferences,
  pushSubscriptions,
} from '../db/schema.js';
import { requireAuth, type AuthenticatedContext } from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import type { NotificationService } from '../services/notification.service.js';
import type { RealtimeEventBus } from '../services/realtime.service.js';
import type { WebPushService } from '../services/web-push.service.js';

export function createNotificationsRoutes(
  db: AppDatabase,
  notificationService: NotificationService,
  webPushService: WebPushService,
  realtimeBus: RealtimeEventBus
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();

  router.use('*', requireAuth(db));

  router.get('/', async (c) => {
    const auth = c.get('auth');
    const rawLimit = Number(c.req.query('limit') ?? 20);
    const rawOffset = Number(c.req.query('offset') ?? 0);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100)
      : 20;
    const offset = Number.isFinite(rawOffset)
      ? Math.max(Math.trunc(rawOffset), 0)
      : 0;
    const unreadOnly = c.req.query('unread_only') === 'true';

    const whereClause = unreadOnly
      ? and(
          eq(notifications.assistant_id, auth.assistant.id),
          eq(notifications.is_read, false)
        )
      : eq(notifications.assistant_id, auth.assistant.id);

    const [items, unreadRows, totalRows] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(whereClause)
        .orderBy(desc(notifications.created_at))
        .limit(limit)
        .offset(offset),
      db
        .select({ value: count() })
        .from(notifications)
        .where(
          and(
            eq(notifications.assistant_id, auth.assistant.id),
            eq(notifications.is_read, false)
          )
        ),
      db
        .select({ value: count() })
        .from(notifications)
        .where(whereClause),
    ]);

    return c.json(
      {
        items,
        unread_count: Number(unreadRows[0]?.value ?? 0),
        total: Number(totalRows[0]?.value ?? 0),
      },
      200
    );
  });

  router.get('/unread-count', async (c) => {
    const auth = c.get('auth');
    const [row] = await db
      .select({ value: count() })
      .from(notifications)
      .where(
        and(
          eq(notifications.assistant_id, auth.assistant.id),
          eq(notifications.is_read, false)
        )
      );
    return c.json({ unread_count: Number(row?.value ?? 0) }, 200);
  });

  router.patch('/read-all', async (c) => {
    const auth = c.get('auth');
    await db
      .update(notifications)
      .set({ is_read: true, read_at: new Date() })
      .where(
        and(
          eq(notifications.assistant_id, auth.assistant.id),
          eq(notifications.is_read, false)
        )
      );

    realtimeBus.publish({
      topics: ['notifications'],
      path: '/api/notifications/read-all',
      method: 'PATCH',
      ts: Date.now(),
      targetAssistantIds: [auth.assistant.id],
    });

    return c.json({ ok: true, unread_count: 0 }, 200);
  });

  router.patch('/:id/read', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const notifId = c.req.param('id');

    const [existing] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notifId));

    if (!existing) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Notifikasi tidak ditemukan' },
        404
      );
    }
    if (existing.assistant_id !== auth.assistant.id) {
      return c.json(
        { error: 'FORBIDDEN', message: 'Tidak berhak mengakses notifikasi ini' },
        403
      );
    }

    const [updated] = existing.is_read
      ? [existing]
      : await db
          .update(notifications)
          .set({ is_read: true, read_at: new Date() })
          .where(eq(notifications.id, notifId))
          .returning();

    realtimeBus.publish({
      topics: ['notifications'],
      path: `/api/notifications/${notifId}/read`,
      method: 'PATCH',
      ts: Date.now(),
      targetAssistantIds: [auth.assistant.id],
    });

    return c.json({ notification: updated }, 200);
  });

  router.get('/preferences', async (c) => {
    const auth = c.get('auth');
    const result = await notificationService.getUserRelevantPreferences({
      assistantId: auth.assistant.id,
      jabatanId: auth.jabatan.id,
      permissions: auth.permissions,
    });

    const deviceSubs = await db
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        user_agent: pushSubscriptions.user_agent,
        last_used_at: pushSubscriptions.last_used_at,
        created_at: pushSubscriptions.created_at,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.assistant_id, auth.assistant.id));

    return c.json(
      {
        can_manage_self: result.canManageSelf,
        proker_roles: result.prokerRoles,
        items: result.items,
        subscriptions: deviceSubs,
      },
      200
    );
  });

  router.put('/preferences', async (c) => {
    const auth = c.get('auth');
    if (auth.permissions['notifikasi.manage_self'] !== 'ALLOWED') {
      return c.json(
        {
          error: 'FORBIDDEN',
          message:
            'Jabatan Anda tidak memiliki izin untuk mengubah preferensi notifikasi akun ini',
        },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = UpdateNotificationPreferencesInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ??
            'Data preferensi notifikasi tidak valid',
        },
        400
      );
    }

    const relevant = await notificationService.getUserRelevantPreferences({
      assistantId: auth.assistant.id,
      jabatanId: auth.jabatan.id,
      permissions: auth.permissions,
    });
    const relevantByKey = new Map(relevant.items.map((item) => [item.event_key, item]));

    for (const pref of parsed.data.preferences) {
      const allowedItem = relevantByKey.get(pref.event_key);
      if (!allowedItem) {
        return c.json(
          {
            error: 'FORBIDDEN_EVENT_PREFERENCE',
            message: `Event ${pref.event_key} tidak tersedia untuk role/jabatan Anda`,
          },
          403
        );
      }

      const clampedInApp = allowedItem.policy_in_app_allowed
        ? pref.in_app_enabled
        : false;
      const clampedPush = allowedItem.policy_push_allowed
        ? pref.push_enabled
        : false;

      await db
        .insert(notificationUserPreferences)
        .values({
          assistant_id: auth.assistant.id,
          event_key: pref.event_key,
          in_app_enabled: clampedInApp,
          push_enabled: clampedPush,
          updated_at: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            notificationUserPreferences.assistant_id,
            notificationUserPreferences.event_key,
          ],
          set: {
            in_app_enabled: clampedInApp,
            push_enabled: clampedPush,
            updated_at: new Date(),
          },
        });
    }

    realtimeBus.publish({
      topics: ['notifications'],
      path: '/api/notifications/preferences',
      method: 'PUT',
      ts: Date.now(),
      targetAssistantIds: [auth.assistant.id],
    });

    const updated = await notificationService.getUserRelevantPreferences({
      assistantId: auth.assistant.id,
      jabatanId: auth.jabatan.id,
      permissions: auth.permissions,
    });

    return c.json(
      {
        can_manage_self: updated.canManageSelf,
        proker_roles: updated.prokerRoles,
        items: updated.items,
      },
      200
    );
  });

  router.get('/push/vapid-key', async (c) => {
    const publicKey = await webPushService.getPublicKey();
    return c.json({ public_key: publicKey }, 200);
  });

  router.post('/push/subscribe', async (c) => {
    const auth = c.get('auth');
    const body = await c.req.json().catch(() => null);
    const parsed = PushSubscriptionInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ??
            'Data langganan Web Push tidak valid',
        },
        400
      );
    }

    const ua =
      parsed.data.user_agent ??
      c.req.header('user-agent')?.slice(0, 300) ??
      null;

    const [sub] = await db
      .insert(pushSubscriptions)
      .values({
        assistant_id: auth.assistant.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        user_agent: ua,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          assistant_id: auth.assistant.id,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          user_agent: ua,
        },
      })
      .returning({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        user_agent: pushSubscriptions.user_agent,
        created_at: pushSubscriptions.created_at,
      });

    return c.json({ subscription: sub }, 201);
  });

  router.delete('/push/subscribe', async (c) => {
    const auth = c.get('auth');
    const body = await c.req.json().catch(() => null);
    const parsed = UnsubscribePushInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Endpoint Web Push tidak valid',
        },
        400
      );
    }

    const [existing] = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, parsed.data.endpoint));

    if (!existing) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Subscription Web Push tidak ditemukan' },
        404
      );
    }
    if (existing.assistant_id !== auth.assistant.id) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak berhak menghapus subscription milik akun lain',
        },
        403
      );
    }

    await db
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.id, existing.id));

    return c.json({ status: 'unsubscribed' }, 200);
  });

  router.post('/push/test', async (c) => {
    const auth = c.get('auth');
    const subs = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.assistant_id, auth.assistant.id));

    if (subs.length === 0) {
      return c.json(
        {
          error: 'NO_PUSH_SUBSCRIPTION',
          message:
            'Belum ada perangkat terdaftar. Aktifkan notifikasi browser terlebih dahulu.',
        },
        400
      );
    }

    const result = await webPushService.sendToAssistants([auth.assistant.id], {
      title: 'Tes Notifikasi Web Push · ERP Mobcomm',
      body: `Halo ${auth.assistant.nickname ?? auth.assistant.full_name ?? auth.assistant.nim}, Web Push aktif di perangkat ini.`,
      url: '/profil?tab=notifikasi',
      eventKey: 'system.push_test',
      tag: 'erp-mobcomm-push-test',
    });

    return c.json(
      {
        ...result,
        subscription_count: subs.length,
      },
      200
    );
  });

  return router;
}
