import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { checkDatabaseConnection, getDb, type AppDatabase } from './db/index.js';
import {
  auditLogs,
  meetingAttendanceRecords,
  meetingAttendanceSessions,
} from './db/schema.js';
import { isProtectedAdminJabatan } from './lib/jabatan-security.js';
import {
  extractSessionToken,
  resolveAuthenticatedUser,
} from './middleware/auth.js';
import { SlidingWindowRateLimiter } from './middleware/rate-limit.js';
import { createAssistantsRoutes } from './routes/assistants.routes.js';
import { createAttendanceRoutes } from './routes/attendance.routes.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createCalendarRoutes } from './routes/calendar.routes.js';
import { createCmsRoutes } from './routes/cms.routes.js';
import { createDashboardRoutes } from './routes/dashboard.routes.js';
import { createDraftRoutes } from './routes/draft.routes.js';
import { createEventsRoutes } from './routes/events.routes.js';
import { createFinanceRoutes } from './routes/finance.routes.js';
import { createMcpRoutes } from './routes/mcp.routes.js';
import { createMediaRoutes } from './routes/media.routes.js';
import { createNewsRoutes } from './routes/news.routes.js';
import { createNotificationsRoutes } from './routes/notifications.routes.js';
import {
  createOAuthRoutes,
  createWellKnownOAuthRoutes,
} from './routes/oauth.routes.js';
import { createProfileRoutes } from './routes/profile.routes.js';
import { createProkersRoutes } from './routes/prokers.routes.js';
import { createPublicRoutes } from './routes/public.routes.js';
import { createResetPasswordRoutes } from './routes/reset-password.routes.js';
import { createSettingsRoutes } from './routes/settings.routes.js';
import { GoogleCalendarService } from './services/calendar.service.js';
import { NotificationSchedulerService } from './services/notification-scheduler.service.js';
import { NotificationService } from './services/notification.service.js';
import {
  RealtimeEventBus,
  resolveTopicsForPath,
} from './services/realtime.service.js';
import { MediaStorageService } from './services/storage.service.js';
import { WebPushService } from './services/web-push.service.js';

export interface CreateAppOptions {
  db?: AppDatabase;
  rateLimiter?: SlidingWindowRateLimiter;
  mcpRateLimiter?: SlidingWindowRateLimiter;
  mediaService?: MediaStorageService;
  calendarService?: GoogleCalendarService;
  realtimeBus?: RealtimeEventBus;
  webPushService?: WebPushService;
  notificationService?: NotificationService;
  startNotificationScheduler?: boolean;
}

const MUTATION_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const PRIVATE_MEDIA_FOLDERS = new Set([
  'finance-proofs',
  'proker-tasks',
  'general',
  'attendance-selfies',
]);

function buildAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>();
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.CORS_ALLOW_LOCALHOST === 'true'
  ) {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }
  const rawList = [
    process.env.CORS_ALLOWED_ORIGINS,
    process.env.PUBLIC_APP_URL,
  ]
    .filter(Boolean)
    .join(',');
  for (const item of rawList.split(',')) {
    const trimmed = item.trim().replace(/\/+$/, '');
    if (trimmed) {
      origins.add(trimmed);
    }
  }
  return origins;
}

function isAllowedBrowserOrigin(
  origin: string,
  allowedOrigins: ReadonlySet<string>,
  hostHeader?: string
): boolean {
  const normalized = origin.trim().replace(/\/+$/, '');
  if (allowedOrigins.has(normalized)) return true;
  // Allow same-host dynamic origins only outside production (never trust X-Forwarded-Host).
  if (process.env.NODE_ENV !== 'production' && hostHeader) {
    try {
      return new URL(normalized).host === hostHeader.split(',')[0]?.trim();
    } catch {
      return false;
    }
  }
  return false;
}

export function createApp(options: CreateAppOptions = {}): Hono {
  const app = new Hono();
  const dbInstance = options.db ?? getDb();
  const rateLimiter = options.rateLimiter ?? new SlidingWindowRateLimiter(5, 60_000);
  const mcpRateLimiter =
    options.mcpRateLimiter ?? new SlidingWindowRateLimiter(120, 60_000);
  const mediaService = options.mediaService ?? new MediaStorageService();
  const calendarService =
    options.calendarService ?? new GoogleCalendarService(dbInstance);
  const realtimeBus = options.realtimeBus ?? new RealtimeEventBus();
  const webPushService =
    options.webPushService ?? new WebPushService(dbInstance);
  const notificationService =
    options.notificationService ??
    new NotificationService(dbInstance, realtimeBus, webPushService);
  if (options.startNotificationScheduler) {
    const scheduler = new NotificationSchedulerService(
      dbInstance,
      notificationService
    );
    scheduler.start();
  }
  const allowedOrigins = buildAllowedCorsOrigins();

  app.onError((err, c) => {
    console.error('[API Unhandled Error]', err);
    return c.json(
      {
        error: 'INTERNAL_SERVER_ERROR',
        message: 'Terjadi kesalahan internal server',
      },
      500
    );
  });

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });

  app.use(
    '*',
    cors({
      origin: (origin, c) => {
        if (!origin) return null;
        return isAllowedBrowserOrigin(
          origin,
          allowedOrigins,
          c.req.header('host')
        )
          ? origin
          : null;
      },
      credentials: true,
    })
  );

  // CSRF Origin/Fetch-Metadata defense for browser cookie-authenticated mutations.
  app.use('/api/*', async (c, next) => {
    if (MUTATION_METHODS.has(c.req.method)) {
      const fetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase();
      if (fetchSite === 'cross-site') {
        return c.json(
          {
            error: 'FORBIDDEN_CSRF',
            message: 'Permintaan lintas situs tidak diizinkan',
          },
          403
        );
      }

      const origin = c.req.header('origin');
      if (
        origin &&
        !isAllowedBrowserOrigin(origin, allowedOrigins, c.req.header('host'))
      ) {
        return c.json(
          {
            error: 'FORBIDDEN_CSRF',
            message: 'Origin permintaan tidak diizinkan',
          },
          403
        );
      }

      if (!origin) {
        const referer = c.req.header('referer');
        if (referer) {
          try {
            const refOrigin = new URL(referer).origin;
            if (
              !isAllowedBrowserOrigin(
                refOrigin,
                allowedOrigins,
                c.req.header('host')
              )
            ) {
              return c.json(
                {
                  error: 'FORBIDDEN_CSRF',
                  message: 'Referer permintaan tidak diizinkan',
                },
                403
              );
            }
          } catch {
            return c.json(
              {
                error: 'FORBIDDEN_CSRF',
                message: 'Referer permintaan tidak valid',
              },
              403
            );
          }
        }
      }
    }
    await next();
  });

  app.use('/api/*', async (c, next) => {
    await next();
    if (
      MUTATION_METHODS.has(c.req.method) &&
      c.res.status >= 200 &&
      c.res.status < 300
    ) {
      const topics = resolveTopicsForPath(c.req.path);
      if (topics.length > 0) {
        realtimeBus.publish({
          topics,
          path: c.req.path,
          method: c.req.method,
          ts: Date.now(),
        });
      }
    }
  });

  app.get('/uploads/*', async (c) => {
    const relativePath = c.req.path.replace(/^\/uploads\//, '');
    const folder = relativePath.split('/')[0] ?? '';
    const isPrivateFolder = PRIVATE_MEDIA_FOLDERS.has(folder);

    if (isPrivateFolder) {
      const auth = await resolveAuthenticatedUser(
        dbInstance,
        extractSessionToken(c)
      );
      if (!auth) {
        return c.json(
          { error: 'UNAUTHORIZED', message: 'Autentikasi diperlukan untuk mengakses berkas ini' },
          401
        );
      }
      if (auth.onboardingRequired) {
        return c.json(
          { error: 'ONBOARDING_REQUIRED', message: 'Wajib menyelesaikan onboarding akun terlebih dahulu' },
          403
        );
      }

      if (folder === 'attendance-selfies') {
        const hasGlobalView =
          isProtectedAdminJabatan(auth.jabatan) ||
          auth.permissions['draft.access'] === 'ALL';

        if (!hasGlobalView) {
          const uploadUrl = `/uploads/${relativePath}`;
          const linkedRecords = await dbInstance
            .select({
              assistantId: meetingAttendanceRecords.assistant_id,
              sessionCreatorId: meetingAttendanceSessions.created_by,
            })
            .from(meetingAttendanceRecords)
            .innerJoin(
              meetingAttendanceSessions,
              eq(meetingAttendanceRecords.session_id, meetingAttendanceSessions.id)
            )
            .where(eq(meetingAttendanceRecords.selfie_url, uploadUrl));

          const canViewLinked = linkedRecords.some(
            (r) =>
              r.assistantId === auth.assistant.id ||
              r.sessionCreatorId === auth.assistant.id
          );

          if (!canViewLinked) {
            const [uploadedBySelf] = await dbInstance
              .select({ id: auditLogs.id })
              .from(auditLogs)
              .where(
                and(
                  eq(auditLogs.entity_type, 'attendance_selfie'),
                  eq(auditLogs.entity_id, uploadUrl),
                  eq(auditLogs.performed_by, auth.assistant.id)
                )
              )
              .limit(1);

            if (!uploadedBySelf) {
              return c.json(
                {
                  error: 'FORBIDDEN',
                  message: 'Tidak memiliki izin mengakses foto selfie ini',
                },
                403
              );
            }
          }
        }
      }
    }

    const buffer = await mediaService.readStoredWebp(relativePath);
    if (!buffer) {
      return c.json({ error: 'NOT_FOUND', message: 'Media tidak ditemukan' }, 404);
    }
    return c.body(new Uint8Array(buffer), 200, {
      'Content-Type': 'image/webp',
      'Cache-Control': isPrivateFolder
        ? 'private, no-store'
        : 'public, max-age=604800',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  app.get('/health', async (c) => {
    const isConnected = await checkDatabaseConnection(dbInstance);
    if (!isConnected) {
      return c.json({ status: 'error', db: 'disconnected' }, 503);
    }
    return c.json({ status: 'ok', db: 'connected' }, 200);
  });

  app.route(
    '/api/auth',
    createAuthRoutes(dbInstance, rateLimiter, notificationService)
  );
  app.route('/api/events', createEventsRoutes(dbInstance, realtimeBus));
  app.route('/api/media', createMediaRoutes(dbInstance, mediaService));
  app.route(
    '/api/assistants',
    createAssistantsRoutes(dbInstance, notificationService)
  );
  app.route('/api/reset-password', createResetPasswordRoutes(dbInstance));
  app.route('/api/profile', createProfileRoutes(dbInstance));
  app.route(
    '/api/settings',
    createSettingsRoutes(dbInstance, notificationService)
  );
  app.route(
    '/api/notifications',
    createNotificationsRoutes(
      dbInstance,
      notificationService,
      webPushService,
      realtimeBus
    )
  );
  app.route('/api/finance', createFinanceRoutes(dbInstance, notificationService));
  app.route('/api/prokers', createProkersRoutes(dbInstance, notificationService));
  app.route(
    '/api/calendar',
    createCalendarRoutes(dbInstance, calendarService, notificationService)
  );
  app.route('/api/attendance', createAttendanceRoutes(dbInstance, mediaService));
  app.route('/api/drafts', createDraftRoutes(dbInstance));
  app.route('/api/news', createNewsRoutes(dbInstance, notificationService));
  app.route('/api/cms', createCmsRoutes(dbInstance));
  app.route('/api/public', createPublicRoutes(dbInstance));
  app.route('/api/dashboard', createDashboardRoutes(dbInstance, calendarService));
  app.route('/.well-known', createWellKnownOAuthRoutes());
  app.route('/oauth', createOAuthRoutes(dbInstance, realtimeBus));
  app.route(
    '/mcp',
    createMcpRoutes(dbInstance, {
      calendarService,
      realtimeBus,
      rateLimiter: mcpRateLimiter,
      notificationService,
    })
  );

  return app;
}
