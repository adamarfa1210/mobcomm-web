import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AppDatabase } from '../db/index.js';
import { requireAuth, type AuthenticatedContext } from '../middleware/auth.js';
import type { RealtimeEventBus } from '../services/realtime.service.js';

export function createEventsRoutes(
  db: AppDatabase,
  realtimeBus: RealtimeEventBus
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();

  router.use('*', requireAuth(db, { allowOnboarding: true }));

  router.get('/', (c) => {
    c.header('Cache-Control', 'no-cache, no-transform');
    c.header('X-Accel-Buffering', 'no');

    return streamSSE(c, async (stream) => {
      let closed = false;
      let eventId = 0;
      let unsubscribe = () => {};
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

      await stream.writeSSE({
        id: String(++eventId),
        event: 'connected',
        data: JSON.stringify({ ok: true, ts: Date.now() }),
      });

      await new Promise<void>((resolve) => {
        const cleanup = () => {
          if (closed) return;
          closed = true;
          unsubscribe();
          if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
          }
          resolve();
        };

        unsubscribe = realtimeBus.subscribe((payload) => {
          if (closed) return;
          void stream
            .writeSSE({
              id: String(++eventId),
              event: 'invalidate',
              data: JSON.stringify(payload),
            })
            .catch(() => cleanup());
        });

        heartbeatTimer = setInterval(() => {
          if (closed) return;
          void stream
            .writeSSE({
              event: 'ping',
              data: String(Date.now()),
            })
            .catch(() => cleanup());
        }, 25_000);

        stream.onAbort(cleanup);
      });
    });
  });

  return router;
}
