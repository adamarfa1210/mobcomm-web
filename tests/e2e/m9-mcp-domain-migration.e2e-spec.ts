// E2E Gate for m9-mcp-domain-migration
// Run against a real PostgreSQL database (no mocked DB).

import { and, eq, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  applySchemaMigrations,
  createDatabaseClient,
  seedDefaultRbacAndUsers,
  type AppDatabase,
} from '../../apps/api/src/db/index.js';
import {
  assistants,
  jabatanPermissions,
} from '../../apps/api/src/db/schema.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';

const PROD_DOMAIN = 'erp.mobcommlab.my.id';
const PROD_ORIGIN = `https://${PROD_DOMAIN}`;

const PROXY_HEADERS = {
  Host: PROD_DOMAIN,
  'X-Forwarded-Proto': 'https',
} as const;

async function mcpRpc(
  app: ReturnType<typeof createApp>,
  bearerToken: string | null,
  method: string,
  params?: Record<string, unknown>,
  extraHeaders: Record<string, string> = PROXY_HEADERS,
  id = 1
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...extraHeaders,
  };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  return app.request('/mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      params: params ?? {},
    }),
  });
}

describe('m9-mcp-domain-migration (e2e)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        oauth_authorization_codes,
        oauth_clients,
        agent_tokens,
        task_status_requests,
        proker_tasks,
        proker_members,
        proker_divisions,
        prokers,
        finance_transactions,
        news_articles,
        calendar_events,
        password_reset_requests,
        sessions,
        assistants,
        jabatan_permissions,
        proker_role_permissions,
        jabatan_positions,
        lab_divisions,
        system_settings,
        audit_logs
      RESTART IDENTITY CASCADE;
    `);
    await seedDefaultRbacAndUsers(db);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('M9a/M9c: discovery metadata, 401 WWW-Authenticate, and PUBLIC_APP_URL fallback resolve canonical https://erp.mobcommlab.my.id', async () => {
    const prevPublicUrl = process.env.PUBLIC_APP_URL;
    try {
      const app = createApp({
        db,
        rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
        mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
      });

      const unauthRes = await mcpRpc(app, null, 'initialize');
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.headers.get('www-authenticate')).toBe(
        `Bearer resource_metadata="${PROD_ORIGIN}/.well-known/oauth-protected-resource"`
      );

      const prRes = await app.request('/.well-known/oauth-protected-resource', {
        headers: PROXY_HEADERS,
      });
      expect(prRes.status).toBe(200);
      const prJson = (await prRes.json()) as {
        resource: string;
        authorization_servers: string[];
      };
      expect(prJson.resource).toBe(`${PROD_ORIGIN}/mcp`);
      expect(prJson.authorization_servers).toEqual([PROD_ORIGIN]);

      const prMcpRes = await app.request(
        '/.well-known/oauth-protected-resource/mcp',
        { headers: PROXY_HEADERS }
      );
      expect(prMcpRes.status).toBe(200);

      const asRes = await app.request(
        '/.well-known/oauth-authorization-server',
        { headers: PROXY_HEADERS }
      );
      expect(asRes.status).toBe(200);
      const asJson = (await asRes.json()) as {
        issuer: string;
        authorization_endpoint: string;
        token_endpoint: string;
        registration_endpoint: string;
        revocation_endpoint: string;
      };
      expect(asJson.issuer).toBe(PROD_ORIGIN);
      expect(asJson.authorization_endpoint).toBe(`${PROD_ORIGIN}/oauth/authorize`);
      expect(asJson.token_endpoint).toBe(`${PROD_ORIGIN}/oauth/token`);
      expect(asJson.registration_endpoint).toBe(`${PROD_ORIGIN}/oauth/register`);
      expect(asJson.revocation_endpoint).toBe(`${PROD_ORIGIN}/oauth/revoke`);

      // Fallback ke PUBLIC_APP_URL saat header Host / X-Forwarded-Host tidak ada
      process.env.PUBLIC_APP_URL = `${PROD_ORIGIN}/`;
      const fallbackRes = await app.request(
        '/.well-known/oauth-authorization-server'
      );
      expect(fallbackRes.status).toBe(200);
      const fallbackJson = (await fallbackRes.json()) as {
        issuer: string;
        authorization_endpoint: string;
      };
      expect(fallbackJson.issuer).toBe(PROD_ORIGIN);
      expect(fallbackJson.authorization_endpoint).toBe(
        `${PROD_ORIGIN}/oauth/authorize`
      );
    } finally {
      if (prevPublicUrl === undefined) {
        delete process.env.PUBLIC_APP_URL;
      } else {
        process.env.PUBLIC_APP_URL = prevPublicUrl;
      }
    }
  });

  it('M9a/M9c: GET /oauth/authorize sets Secure flag on OAUTH_CSRF_COOKIE under HTTPS proxy and omits it on local HTTP', async () => {
    const prevCookieSecure = process.env.COOKIE_SECURE;
    try {
      delete process.env.COOKIE_SECURE;
      const app = createApp({
        db,
        rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
        mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
      });

      const redirectUri =
        'https://oauth-redirect.googleusercontent.com/r/mobcomm-csrf-test';
      const regRes = await app.request('/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'CSRF Cookie Check',
          redirect_uris: [redirectUri],
        }),
      });
      expect(regRes.status).toBe(201);
      const { client_id: clientId } = (await regRes.json()) as {
        client_id: string;
      };

      const challenge = crypto
        .createHash('sha256')
        .update('test-verifier-m9')
        .digest('base64url');
      const authQuery = `/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&state=s1`;

      const httpsRes = await app.request(authQuery, {
        headers: PROXY_HEADERS,
      });
      expect(httpsRes.status).toBe(200);
      const httpsCookie = httpsRes.headers.get('set-cookie') ?? '';
      expect(httpsCookie).toContain('mobcomm_oauth_csrf=');
      expect(httpsCookie).toMatch(/;\s*Secure\b/i);

      const httpRes = await app.request(authQuery, {
        headers: { Host: 'localhost:4000' },
      });
      expect(httpRes.status).toBe(200);
      const httpCookie = httpRes.headers.get('set-cookie') ?? '';
      expect(httpCookie).toContain('mobcomm_oauth_csrf=');
      expect(httpCookie).not.toMatch(/;\s*Secure\b/i);
    } finally {
      if (prevCookieSecure === undefined) {
        delete process.env.COOKIE_SECURE;
      } else {
        process.env.COOKIE_SECURE = prevCookieSecure;
      }
    }
  });

  it('M9a/M9c: CORS allowlist permits PUBLIC_APP_URL=https://erp.mobcommlab.my.id/ and rejects unknown origins', async () => {
    const prevPublicUrl = process.env.PUBLIC_APP_URL;
    const prevCors = process.env.CORS_ALLOWED_ORIGINS;
    try {
      process.env.PUBLIC_APP_URL = `${PROD_ORIGIN}/`;
      delete process.env.CORS_ALLOWED_ORIGINS;

      const app = createApp({
        db,
        rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      });

      const okRes = await app.request('/.well-known/oauth-protected-resource', {
        headers: {
          Origin: PROD_ORIGIN,
          Host: 'api:4000',
        },
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get('access-control-allow-origin')).toBe(
        PROD_ORIGIN
      );
      expect(okRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(okRes.headers.get('x-frame-options')).toBe('DENY');

      const evilRes = await app.request('/health', {
        headers: {
          Origin: 'https://evil.example',
          Host: 'api:4000',
        },
      });
      expect(evilRes.status).toBe(200);
      expect(evilRes.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      if (prevPublicUrl === undefined) {
        delete process.env.PUBLIC_APP_URL;
      } else {
        process.env.PUBLIC_APP_URL = prevPublicUrl;
      }
      if (prevCors === undefined) {
        delete process.env.CORS_ALLOWED_ORIGINS;
      } else {
        process.env.CORS_ALLOWED_ORIGINS = prevCors;
      }
    }
  });

  it('M9c: full OAuth 2.1 PKCE S256 flow and 22-tool POST /mcp call succeed under erp.mobcommlab.my.id origin', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    const redirectUri =
      'https://oauth-redirect.googleusercontent.com/r/mobcomm-test';
    const regRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...PROXY_HEADERS },
      body: JSON.stringify({
        client_name: 'Gemini Production E2E',
        redirect_uris: [redirectUri],
      }),
    });
    expect(regRes.status).toBe(201);
    const { client_id: clientId } = (await regRes.json()) as {
      client_id: string;
    };

    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk-m9';
    const challenge = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64url');

    const authGetRes = await app.request(
      `/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&state=prod-state`,
      { headers: PROXY_HEADERS }
    );
    expect(authGetRes.status).toBe(200);
    const html = await authGetRes.text();
    const csrfCookieMatch = authGetRes.headers
      .get('set-cookie')
      ?.match(/mobcomm_oauth_csrf=([^;]+)/);
    const csrfTokenMatch = html.match(/name="csrf_token" value="([^"]+)"/);
    expect(csrfCookieMatch?.[1]).toBeDefined();
    expect(csrfTokenMatch?.[1]).toBeDefined();

    const authPostRes = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `mobcomm_oauth_csrf=${csrfCookieMatch![1]}`,
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        csrf_token: csrfTokenMatch![1]!,
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:tools',
        state: 'prod-state',
        action: 'approve',
        nim: '1101210105',
        password: 'Password123!',
      }).toString(),
    });
    expect(authPostRes.status).toBe(302);
    const authCode = new URL(
      authPostRes.headers.get('location')!
    ).searchParams.get('code')!;
    expect(authCode.startsWith('mcp_code_')).toBe(true);

    const tokenRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: authCode,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokenJson = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
    };

    const listRes = await mcpRpc(
      app,
      tokenJson.access_token,
      'tools/list',
      {},
      PROXY_HEADERS,
      1
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(listJson.result.tools).toHaveLength(22);

    const ctxRes = await mcpRpc(
      app,
      tokenJson.access_token,
      'tools/call',
      { name: 'get_my_mcp_context', arguments: {} },
      PROXY_HEADERS,
      2
    );
    expect(ctxRes.status).toBe(200);
    const ctxJson = (await ctxRes.json()) as {
      result: { content: Array<{ text: string }> };
    };
    expect(JSON.parse(ctxJson.result.content[0]!.text).assistant.nim).toBe(
      '1101210105'
    );

    const refreshRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: tokenJson.refresh_token,
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const refreshed = (await refreshRes.json()) as { access_token: string };

    const revokeRes = await app.request('/oauth/revoke', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({ token: refreshed.access_token }).toString(),
    });
    expect(revokeRes.status).toBe(200);

    const revokedMcpRes = await mcpRpc(
      app,
      refreshed.access_token,
      'tools/list',
      {},
      PROXY_HEADERS,
      3
    );
    expect(revokedMcpRes.status).toBe(401);
    expect(revokedMcpRes.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${PROD_ORIGIN}/.well-known/oauth-protected-resource"`
    );
  });

  it('M9c: RBAC (401/403) and validation (400) negative checks hold without regression', async () => {
    const app = createApp({
      db,
      rateLimiter: new SlidingWindowRateLimiter(30, 60_000),
      mcpRateLimiter: new SlidingWindowRateLimiter(50, 60_000),
    });

    // 1. Invalid redirect_uri -> 400
    const badRegRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...PROXY_HEADERS },
      body: JSON.stringify({
        client_name: 'Bad Client',
        redirect_uris: ['http://evil.example/cb'],
      }),
    });
    expect(badRegRes.status).toBe(400);

    // 2. Register valid client & authorize
    const redirectUri = 'https://gemini.google.com/oauth/callback';
    const regRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...PROXY_HEADERS },
      body: JSON.stringify({
        client_name: 'Negative Case Client',
        redirect_uris: [redirectUri],
      }),
    });
    expect(regRes.status).toBe(201);
    const { client_id: clientId } = (await regRes.json()) as {
      client_id: string;
    };

    const verifier = 'negative-test-verifier-m9-00112233445566';
    const challenge = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64url');

    const getAuth = async () => {
      const res = await app.request(
        `/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&state=neg`,
        { headers: PROXY_HEADERS }
      );
      const html = await res.text();
      return {
        csrfCookie: res.headers
          .get('set-cookie')!
          .match(/mobcomm_oauth_csrf=([^;]+)/)![1]!,
        csrfToken: html.match(/name="csrf_token" value="([^"]+)"/)![1]!,
      };
    };

    const first = await getAuth();
    const authRes1 = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `mobcomm_oauth_csrf=${first.csrfCookie}`,
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        csrf_token: first.csrfToken,
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:tools',
        state: 'neg',
        action: 'approve',
        nim: '1101210105',
        password: 'Password123!',
      }).toString(),
    });
    expect(authRes1.status).toBe(302);
    const code1 = new URL(authRes1.headers.get('location')!).searchParams.get(
      'code'
    )!;

    // 3. Wrong PKCE code_verifier -> 400
    const badVerifierRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: code1,
        redirect_uri: redirectUri,
        code_verifier: 'wrong-verifier',
      }).toString(),
    });
    expect(badVerifierRes.status).toBe(400);

    // 4. Issue valid token via fresh authorization code
    const second = await getAuth();
    const authRes2 = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `mobcomm_oauth_csrf=${second.csrfCookie}`,
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        csrf_token: second.csrfToken,
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:tools',
        state: 'neg2',
        action: 'approve',
        nim: '1101210105',
        password: 'Password123!',
      }).toString(),
    });
    const code2 = new URL(authRes2.headers.get('location')!).searchParams.get(
      'code'
    )!;

    const validTokenRes = await app.request('/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: code2,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }).toString(),
    });
    expect(validTokenRes.status).toBe(200);
    const { access_token: accessToken } = (await validTokenRes.json()) as {
      access_token: string;
    };

    // 5. Set mcp.access = DENIED untuk jabatan Dimas -> OAuth authorize ditolak & /mcp -> 403
    const [dimas] = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, '1101210105'));
    expect(dimas).toBeDefined();

    await db
      .update(jabatanPermissions)
      .set({ access_level: 'DENIED' })
      .where(
        and(
          eq(jabatanPermissions.jabatan_id, dimas!.jabatan_id),
          eq(jabatanPermissions.rule_key, 'mcp.access')
        )
      );

    const third = await getAuth();
    const deniedAuthRes = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: `mobcomm_oauth_csrf=${third.csrfCookie}`,
        ...PROXY_HEADERS,
      },
      body: new URLSearchParams({
        csrf_token: third.csrfToken,
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'mcp:tools',
        state: 'neg3',
        action: 'approve',
        nim: '1101210105',
        password: 'Password123!',
      }).toString(),
    });
    expect(deniedAuthRes.status).toBe(302);
    expect(
      new URL(deniedAuthRes.headers.get('location')!).searchParams.get('error')
    ).toBe('access_denied');

    const forbiddenMcpRes = await mcpRpc(
      app,
      accessToken,
      'tools/list',
      {},
      PROXY_HEADERS,
      4
    );
    expect(forbiddenMcpRes.status).toBe(403);
  });
});
