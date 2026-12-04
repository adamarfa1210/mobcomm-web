import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AppDatabase } from '../db/index.js';
import { requireAuth, type AuthenticatedContext } from '../middleware/auth.js';
import type { RealtimeEventBus, RealtimeTopic } from '../services/realtime.service.js';

const MAX_SSE_CONNECTIONS_PER_USER = 5;

function filterTopicsForUser(
  topics: readonly RealtimeTopic[],
  permissions: Record<string, string>
): RealtimeTopic[] {
  return topics.filter((topic) => {
    switch (topic) {
      case 'finance':
        return (
          permissions['kas.asisten'] === 'CRUD' ||
          permissions['kas.asisten'] === 'VIEW_ONLY' ||
          permissions['kas.pengajuan'] === 'ALLOWED'
        );
      case 'reset-password':
        return permissions['reset_pw.acc'] === 'ALLOWED';
      case 'assistants':
        return (
          permissions['master.asisten'] === 'CRUD' ||
          permissions['master.asisten'] === 'VIEW_ONLY'
        );
      case 'settings':
        return permissions['settings.access'] === 'ALLOWED';
      case 'calendar':
        return (
          permissions['kalender.lab'] === 'CRUD' ||
          permissions['kalender.lab'] === 'VIEW_ONLY' ||
          permissions['kalender.kategori'] === 'ALLOWED' ||
          permissions['kalender.qr'] === 'ALLOWED'
        );
      case 'attendance':
        return (
          permissions['absensi.scan'] === 'ALLOWED' ||
          permissions['kalender.qr'] === 'ALLOWED' ||
          permissions['absensi.lokasi'] === 'ALLOWED' ||
          permissions['draft.access'] === 'ALL' ||
          permissions['draft.access'] === 'SCOPED'
        );
      case 'draft':
        return (
          permissions['draft.access'] === 'ALL' ||
          permissions['draft.access'] === 'SCOPED'
        );
      default:
        return true;
    }
  });
}

export function createEventsRoutes(
  db: AppDatabase,
  realtimeBus: RealtimeEventBus
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const activeConnectionsByUser = new Map<string, number>();

  // Require completed onboarding before subscribing to internal realtime streams.
  router.use('*', requireAuth(db));

  router.get('/', (c) => {
    const auth = c.get('auth');
    const currentCount = activeConnectionsByUser.get(auth.assistant.id) ?? 0;
    if (currentCount >= MAX_SSE_CONNECTIONS_PER_USER) {
      return c.json(
        {
          error: 'TOO_MANY_CONNECTIONS',
          message: 'Batas koneksi realtime maksimum per akun tercapai',
        },
        429
      );
    }

    activeConnectionsByUser.set(auth.assistant.id, currentCount + 1);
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
          const active = activeConnectionsByUser.get(auth.assistant.id) ?? 1;
          if (active <= 1) {
            activeConnectionsByUser.delete(auth.assistant.id);
          } else {
            activeConnectionsByUser.set(auth.assistant.id, active - 1);
          }
          unsubscribe();
          if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
          }
          resolve();
        };

        unsubscribe = realtimeBus.subscribe((payload) => {
          if (closed) return;
          let candidateTopics = payload.topics;
          if (payload.targetAssistantIds) {
            if (!payload.targetAssistantIds.includes(auth.assistant.id)) {
              candidateTopics = candidateTopics.filter(
                (topic) => topic !== 'notifications'
              );
            }
          }
          const allowedTopics = filterTopicsForUser(
            candidateTopics,
            auth.permissions
          );
          if (allowedTopics.length === 0) return;
          void stream
            .writeSSE({
              id: String(++eventId),
              event: 'invalidate',
              // Omit raw request path so restricted modules/UUIDs never leak cross-permission.
              data: JSON.stringify({
                topics: allowedTopics,
                method: payload.method,
                ts: payload.ts,
              }),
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
