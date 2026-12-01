import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { checkDatabaseConnection, getDb, type AppDatabase } from './db/index.js';
import { SlidingWindowRateLimiter } from './middleware/rate-limit.js';
import { createAssistantsRoutes } from './routes/assistants.routes.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createCalendarRoutes } from './routes/calendar.routes.js';
import { createCmsRoutes } from './routes/cms.routes.js';
import { createDashboardRoutes } from './routes/dashboard.routes.js';
import { createEventsRoutes } from './routes/events.routes.js';
import { createFinanceRoutes } from './routes/finance.routes.js';
import { createMcpRoutes } from './routes/mcp.routes.js';
import { createMediaRoutes } from './routes/media.routes.js';
import { createNewsRoutes } from './routes/news.routes.js';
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
import {
  RealtimeEventBus,
  resolveTopicsForPath,
} from './services/realtime.service.js';
import { MediaStorageService } from './services/storage.service.js';

export interface CreateAppOptions {
  db?: AppDatabase;
  rateLimiter?: SlidingWindowRateLimiter;
  mcpRateLimiter?: SlidingWindowRateLimiter;
  mediaService?: MediaStorageService;
  calendarService?: GoogleCalendarService;
  realtimeBus?: RealtimeEventBus;
}

const MUTATION_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function buildAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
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
  const allowedOrigins = buildAllowedCorsOrigins();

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
        if (allowedOrigins.has(origin)) return origin;
        const requestHost = (
          c.req.header('x-forwarded-host') || c.req.header('host')
        )
          ?.split(',')[0]
          ?.trim();
        if (requestHost) {
          try {
            if (new URL(origin).host === requestHost) {
              return origin;
            }
          } catch {
            return null;
          }
        }
        return null;
      },
      credentials: true,
    })
  );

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
    const buffer = await mediaService.readStoredWebp(relativePath);
    if (!buffer) {
      return c.json({ error: 'NOT_FOUND', message: 'Media tidak ditemukan' }, 404);
    }
    return c.body(new Uint8Array(buffer), 200, {
      'Content-Type': 'image/webp',
      'Cache-Control': 'public, max-age=604800',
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

  app.route('/api/auth', createAuthRoutes(dbInstance, rateLimiter));
  app.route('/api/events', createEventsRoutes(dbInstance, realtimeBus));
  app.route('/api/media', createMediaRoutes(dbInstance, mediaService));
  app.route('/api/assistants', createAssistantsRoutes(dbInstance));
  app.route('/api/reset-password', createResetPasswordRoutes(dbInstance));
  app.route('/api/profile', createProfileRoutes(dbInstance));
  app.route('/api/settings', createSettingsRoutes(dbInstance));
  app.route('/api/finance', createFinanceRoutes(dbInstance));
  app.route('/api/prokers', createProkersRoutes(dbInstance));
  app.route('/api/calendar', createCalendarRoutes(dbInstance, calendarService));
  app.route('/api/news', createNewsRoutes(dbInstance));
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
    })
  );

  return app;
}
