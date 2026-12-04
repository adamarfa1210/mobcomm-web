import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import type { SlidingWindowRateLimiter } from '../middleware/rate-limit.js';
import type { GoogleCalendarService } from '../services/calendar.service.js';
import type { NotificationService } from '../services/notification.service.js';
import type { RealtimeEventBus } from '../services/realtime.service.js';
import { resolveMcpActor } from '../mcp/context.js';
import { createMcpServerForActor } from '../mcp/server.js';
import { resolvePublicOrigin } from './oauth.routes.js';

export interface CreateMcpRoutesOptions {
  calendarService: GoogleCalendarService;
  realtimeBus: RealtimeEventBus;
  rateLimiter: SlidingWindowRateLimiter;
  notificationService?: NotificationService;
}

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function createMcpRoutes(
  db: AppDatabase,
  options: CreateMcpRoutesOptions
): Hono {
  const router = new Hono();

  router.all('/', async (c) => {
    const rawToken = extractBearerToken(c.req.header('authorization'));
    const isPost = c.req.method === 'POST';
    const resolved = await resolveMcpActor(db, rawToken, {
      recordUsage: isPost,
    });

    if (!resolved.ok) {
      if (resolved.status === 401) {
        const origin = resolvePublicOrigin(c);
        c.header(
          'WWW-Authenticate',
          `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`
        );
      }
      return c.json(
        { error: resolved.error, message: resolved.message },
        resolved.status
      );
    }

    if (!isPost) {
      c.header('Allow', 'POST');
      if (c.req.method === 'HEAD') {
        return c.body(null, 405);
      }
      return c.json(
        {
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message:
              'Method not allowed: stateless MCP endpoint only supports POST',
          },
          id: null,
        },
        405
      );
    }

    const rate = options.rateLimiter.consume(resolved.actor.token.id);
    if (!rate.allowed) {
      return c.json(
        {
          error: 'RATE_LIMITED',
          message: 'Terlalu banyak request MCP, coba lagi beberapa detik.',
        },
        429
      );
    }

    const server = createMcpServerForActor(resolved.actor, {
      db,
      calendarService: options.calendarService,
      realtimeBus: options.realtimeBus,
      notificationService: options.notificationService,
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      await server.close().catch(() => {});
    }
  });

  return router;
}
