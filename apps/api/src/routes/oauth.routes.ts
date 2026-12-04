import bcrypt from 'bcryptjs';
import { and, eq, isNull, or } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';
import {
  agentTokens,
  assistants,
  jabatanPermissions,
  jabatanPositions,
  oauthAuthorizationCodes,
  oauthClients,
} from '../db/schema.js';
import {
  extractSessionToken,
  hashSessionToken,
  resolveAuthenticatedUser,
} from '../middleware/auth.js';
import { AuditLogService } from '../services/audit.service.js';
import type { RealtimeEventBus } from '../services/realtime.service.js';
import { shouldUseSecureCookie } from './auth.routes.js';

const OAUTH_CSRF_COOKIE = 'mobcomm_oauth_csrf';
const OAUTH_ACCESS_TTL_SECONDS = 3600;
const OAUTH_CODE_TTL_MS = 60_000;

export function resolvePublicOrigin(c: Context): string {
  const forwardedProto = c.req
    .header('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  const forwardedHost = c.req
    .header('x-forwarded-host')
    ?.split(',')[0]
    ?.trim();
  const parsedUrl = new URL(c.req.url);
  const headerHost = forwardedHost || c.req.header('host')?.trim();
  if (!headerHost && process.env.PUBLIC_APP_URL?.trim()) {
    try {
      return new URL(process.env.PUBLIC_APP_URL.trim()).origin;
    } catch {
      // fall back to request URL
    }
  }
  const host = headerHost || parsedUrl.host;
  const fallbackProto =
    parsedUrl.protocol.replace(':', '') ||
    (host.startsWith('127.0.0.1') || host.startsWith('localhost')
      ? 'http'
      : 'https');
  const proto = forwardedProto || fallbackProto;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function isAllowedRedirectUri(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderOAuthPage(params: {
  title: string;
  bodyHtml: string;
}): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(params.title)} — ERP Mobcomm</title>
  <link rel="icon" type="image/png" href="/assets/logo-mobcomm.png" />
  <style>
    * { box-sizing: border-box; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; min-height: 100vh; background: #ECEEF2; color: #111827; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .card { width: 100%; max-width: 440px; background: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(17,24,39,0.06); }
    .head { background: linear-gradient(180deg, #E6E9F8 0%, #FFFFFF 100%); padding: 22px 24px 16px; border-bottom: 1px solid #EAECF0; }
    .badge { display: inline-block; background: #EFF6FF; color: #2563EB; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 999px; margin-bottom: 8px; }
    .title { margin: 0; font-size: 18px; font-weight: 700; color: #111827; }
    .sub { margin: 6px 0 0; font-size: 13px; color: #4B5563; line-height: 1.5; }
    .body { padding: 20px 24px 24px; }
    .info { background: #F8F9FA; border: 1px solid #EAECF0; border-radius: 10px; padding: 12px 14px; font-size: 12px; color: #374151; margin-bottom: 16px; line-height: 1.55; }
    .err { background: #FEF2F2; border: 1px solid #FECACA; color: #B91C1C; border-radius: 10px; padding: 10px 12px; font-size: 12px; font-weight: 500; margin-bottom: 14px; }
    label { display: block; font-size: 12px; font-weight: 600; color: #111827; margin-bottom: 6px; }
    input[type="text"], input[type="password"] { width: 100%; height: 40px; border: 1px solid #D1D5DB; border-radius: 10px; padding: 0 12px; font-size: 13px; margin-bottom: 14px; outline: none; }
    input[type="text"]:focus, input[type="password"]:focus { border-color: #2563EB; }
    .actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 8px; }
    .btn { height: 40px; border-radius: 10px; padding: 0 16px; font-size: 13px; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
    .btn-secondary { background: #FFFFFF; border-color: #D1D5DB; color: #374151; }
    .btn-primary { background: #1E242B; color: #FFFFFF; }
    .btn-primary:hover { background: #111827; }
  </style>
</head>
<body>
  <div class="card">
    ${params.bodyHtml}
  </div>
</body>
</html>`;
}

function computePkceS256(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

async function parseFormOrJsonBody(
  c: Context
): Promise<Record<string, string>> {
  const ct = (c.req.header('content-type') ?? '').toLowerCase();
  if (ct.includes('application/json')) {
    const json = (await c.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!json || typeof json !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  }
  const text = await c.req.text().catch(() => '');
  const params = new URLSearchParams(text);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    out[k] = v;
  }
  return out;
}

function extractClientCredentials(
  c: Context,
  body: Record<string, string>
): { clientId: string | null; clientSecret: string | null } {
  const authHeader = c.req.header('authorization');
  if (authHeader?.startsWith('Basic ')) {
    const decoded = Buffer.from(
      authHeader.slice('Basic '.length).trim(),
      'base64'
    ).toString('utf8');
    const idx = decoded.indexOf(':');
    if (idx !== -1) {
      return {
        clientId: decodeURIComponent(decoded.slice(0, idx)),
        clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
      };
    }
  }
  return {
    clientId: body.client_id?.trim() || null,
    clientSecret: body.client_secret?.trim() || null,
  };
}

const RegisterOAuthClientSchema = z.object({
  client_name: z.string().trim().min(1).max(120).optional(),
  redirect_uris: z
    .array(z.string().trim().min(1))
    .min(1, 'redirect_uris wajib diisi minimal 1 URI'),
  grant_types: z.array(z.string().trim().min(1)).optional(),
  response_types: z.array(z.string().trim().min(1)).optional(),
  token_endpoint_auth_method: z
    .enum(['none', 'client_secret_post', 'client_secret_basic'])
    .optional(),
});

export function createWellKnownOAuthRoutes(): Hono {
  const router = new Hono();

  const handleProtectedResource = (c: Context) => {
    const origin = resolvePublicOrigin(c);
    return c.json(
      {
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        bearer_methods_supported: ['header'],
        scopes_supported: ['mcp:tools'],
      },
      200
    );
  };

  router.get('/oauth-protected-resource', handleProtectedResource);
  router.get('/oauth-protected-resource/mcp', handleProtectedResource);

  router.get('/oauth-authorization-server', (c) => {
    const origin = resolvePublicOrigin(c);
    return c.json(
      {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        revocation_endpoint: `${origin}/oauth/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: [
          'none',
          'client_secret_post',
          'client_secret_basic',
        ],
        code_challenge_methods_supported: ['S256'],
        scopes_supported: ['mcp:tools'],
      },
      200
    );
  });

  return router;
}

export function createOAuthRoutes(
  db: AppDatabase,
  realtimeBus?: RealtimeEventBus
): Hono {
  const router = new Hono();
  const auditService = new AuditLogService(db);

  // RFC 7591 Dynamic Client Registration
  router.post('/register', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = RegisterOAuthClientSchema.safeParse(body);

    if (!parsed.success) {
      return c.json(
        {
          error: 'invalid_client_metadata',
          error_description:
            parsed.error.issues[0]?.message ?? 'Metadata OAuth client tidak valid',
        },
        400
      );
    }

    for (const uri of parsed.data.redirect_uris) {
      if (!isAllowedRedirectUri(uri)) {
        return c.json(
          {
            error: 'invalid_redirect_uri',
            error_description: `Redirect URI tidak diizinkan: ${uri}`,
          },
          400
        );
      }
    }

    const authMethod = parsed.data.token_endpoint_auth_method ?? 'none';
    const clientId = `mcp_client_${crypto.randomBytes(12).toString('hex')}`;
    const clientName = parsed.data.client_name ?? 'MCP Web Connector';
    const grantTypes = parsed.data.grant_types?.length
      ? parsed.data.grant_types
      : ['authorization_code', 'refresh_token'];

    let rawSecret: string | null = null;
    let secretHash: string | null = null;
    if (authMethod !== 'none') {
      rawSecret = `mcp_secret_${crypto.randomBytes(24).toString('hex')}`;
      secretHash = hashSessionToken(rawSecret);
    }

    const [created] = await db
      .insert(oauthClients)
      .values({
        client_id: clientId,
        client_secret_hash: secretHash,
        client_name: clientName,
        redirect_uris: parsed.data.redirect_uris,
        grant_types: grantTypes,
        token_endpoint_auth_method: authMethod,
      })
      .returning();

    const checkRow =
      created ??
      (
        await db
          .select()
          .from(oauthClients)
          .where(eq(oauthClients.client_id, clientId))
      )[0];

    const responsePayload: Record<string, unknown> = {
      client_id: checkRow!.client_id,
      client_name: checkRow!.client_name,
      redirect_uris: checkRow!.redirect_uris,
      grant_types: checkRow!.grant_types,
      response_types: ['code'],
      token_endpoint_auth_method: checkRow!.token_endpoint_auth_method,
      client_id_issued_at: Math.floor(checkRow!.created_at.getTime() / 1000),
    };

    if (rawSecret) {
      responsePayload.client_secret = rawSecret;
      responsePayload.client_secret_expires_at = 0;
    }

    return c.json(responsePayload, 201);
  });

  // OAuth 2.1 Authorization & Consent Screen
  router.get('/authorize', async (c) => {
    const clientId = c.req.query('client_id')?.trim() ?? '';
    const redirectUri = c.req.query('redirect_uri')?.trim() ?? '';
    const responseType = c.req.query('response_type')?.trim() ?? '';
    const codeChallenge = c.req.query('code_challenge')?.trim() ?? '';
    const codeChallengeMethod =
      c.req.query('code_challenge_method')?.trim() ?? '';
    const scope = c.req.query('scope')?.trim() || 'mcp:tools';
    const state = c.req.query('state')?.trim() ?? '';

    const [client] = clientId
      ? await db
          .select()
          .from(oauthClients)
          .where(eq(oauthClients.client_id, clientId))
      : [];

    if (!client || !client.redirect_uris.includes(redirectUri)) {
      return c.html(
        renderOAuthPage({
          title: 'Permintaan OAuth Tidak Valid',
          bodyHtml: `<div class="head"><span class="badge">OAuth 2.1</span><h1 class="title">Permintaan Tidak Valid</h1></div><div class="body"><div class="err">Client ID atau Redirect URI tidak terdaftar pada server ERP Mobcomm.</div></div>`,
        }),
        400
      );
    }

    if (
      responseType !== 'code' ||
      !codeChallenge ||
      codeChallengeMethod !== 'S256'
    ) {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'invalid_request');
      target.searchParams.set(
        'error_description',
        'response_type=code dan PKCE code_challenge_method=S256 wajib digunakan'
      );
      if (state) target.searchParams.set('state', state);
      return c.redirect(target.toString(), 302);
    }

    const sessionAuth = await resolveAuthenticatedUser(
      db,
      extractSessionToken(c)
    );
    const csrfToken = crypto.randomBytes(24).toString('hex');
    setCookie(c, OAUTH_CSRF_COOKIE, csrfToken, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: shouldUseSecureCookie(c),
      path: '/oauth',
      maxAge: 600,
    });

    const hiddenInputs = `
      <input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}" />
      <input type="hidden" name="client_id" value="${escapeHtml(client.client_id)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
      <input type="hidden" name="response_type" value="${escapeHtml(responseType)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}" />
      <input type="hidden" name="scope" value="${escapeHtml(scope)}" />
      <input type="hidden" name="state" value="${escapeHtml(state)}" />
    `;

    const accountFields =
      sessionAuth && !sessionAuth.onboardingRequired
        ? `<div class="info">Masuk sebagai <strong>${escapeHtml(
            sessionAuth.assistant.full_name ?? sessionAuth.assistant.nim
          )}</strong> (${escapeHtml(sessionAuth.assistant.nim)} · ${escapeHtml(
            sessionAuth.jabatan.name
          )})</div>`
        : `<label for="nim">NIM Mahasiswa *</label>
           <input id="nim" name="nim" type="text" required placeholder="Contoh: 1101210001" />
           <label for="password">Password Akun ERP *</label>
           <input id="password" name="password" type="password" required placeholder="Masukkan password ERP Anda" />`;

    return c.html(
      renderOAuthPage({
        title: 'Otorisasi Koneksi AI',
        bodyHtml: `
          <div class="head">
            <span class="badge">ERP Mobcomm · MCP OAuth 2.1</span>
            <h1 class="title">Hubungkan ${escapeHtml(client.client_name)}</h1>
            <p class="sub">Aplikasi AI meminta izin mengakses data ERP Mobcomm sesuai hak akses jabatan dan kepanitiaan proker akun Anda.</p>
          </div>
          <div class="body">
            <div class="info">
              <strong>Ruang Lingkup Aman:</strong> Membaca data ERP sesuai RBAC serta membuat draft/pengajuan baru (tanpa hapus permanen atau ACC). Koneksi dapat dicabut kapan saja melalui menu <strong>Profil Saya</strong>.
            </div>
            <form method="POST" action="/oauth/authorize">
              ${hiddenInputs}
              ${accountFields}
              <div class="actions">
                <button type="submit" name="action" value="deny" class="btn btn-secondary">Tolak</button>
                <button type="submit" name="action" value="approve" class="btn btn-primary">Izinkan &amp; Hubungkan</button>
              </div>
            </form>
          </div>
        `,
      }),
      200
    );
  });

  router.post('/authorize', async (c) => {
    const body = await parseFormOrJsonBody(c);
    const clientId = body.client_id?.trim() ?? '';
    const redirectUri = body.redirect_uri?.trim() ?? '';
    const responseType = body.response_type?.trim() ?? '';
    const codeChallenge = body.code_challenge?.trim() ?? '';
    const codeChallengeMethod = body.code_challenge_method?.trim() ?? '';
    const scope = body.scope?.trim() || 'mcp:tools';
    const state = body.state?.trim() ?? '';
    const action = body.action?.trim() || 'approve';

    const [client] = clientId
      ? await db
          .select()
          .from(oauthClients)
          .where(eq(oauthClients.client_id, clientId))
      : [];

    if (!client || !client.redirect_uris.includes(redirectUri)) {
      return c.json(
        { error: 'invalid_client', error_description: 'Client atau redirect_uri tidak valid' },
        400
      );
    }

    const csrfCookie = getCookie(c, OAUTH_CSRF_COOKIE);
    const csrfInput = body.csrf_token?.trim();
    if (!csrfCookie || !csrfInput || !timingSafeStringEqual(csrfCookie, csrfInput)) {
      return c.html(
        renderOAuthPage({
          title: 'Sesi Otorisasi Kedaluwarsa',
          bodyHtml: `<div class="head"><h1 class="title">Sesi Form Tidak Valid</h1></div><div class="body"><div class="err">Token keamanan form tidak valid. Silakan ulangi proses koneksi dari aplikasi AI Anda.</div></div>`,
        }),
        403
      );
    }

    if (action === 'deny') {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      if (state) target.searchParams.set('state', state);
      return c.redirect(target.toString(), 302);
    }

    if (
      responseType !== 'code' ||
      !codeChallenge ||
      codeChallengeMethod !== 'S256'
    ) {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'invalid_request');
      if (state) target.searchParams.set('state', state);
      return c.redirect(target.toString(), 302);
    }

    // Resolve user from cookie session OR NIM+Password form credentials
    let assistantId: string | null = null;
    let assistantNim = '';
    let jabatanId: string | null = null;
    let mcpAllowed = false;

    const sessionAuth = await resolveAuthenticatedUser(
      db,
      extractSessionToken(c)
    );

    if (sessionAuth && !sessionAuth.onboardingRequired) {
      assistantId = sessionAuth.assistant.id;
      assistantNim = sessionAuth.assistant.nim;
      jabatanId = sessionAuth.jabatan.id;
      mcpAllowed = sessionAuth.permissions['mcp.access'] === 'ALLOWED';
    } else {
      const nim = body.nim?.trim() ?? '';
      const password = body.password ?? '';
      if (!nim || !password) {
        return c.html(
          renderOAuthPage({
            title: 'Login Diperlukan',
            bodyHtml: `<div class="head"><h1 class="title">Login Gagal</h1></div><div class="body"><div class="err">NIM dan Password wajib diisi. Silakan kembali dan coba lagi.</div></div>`,
          }),
          401
        );
      }

      const rows = await db
        .select({ assistant: assistants, jabatan: jabatanPositions })
        .from(assistants)
        .innerJoin(jabatanPositions, eq(assistants.jabatan_id, jabatanPositions.id))
        .where(eq(assistants.nim, nim));
      const match = rows[0];
      const passwordOk =
        match && (await bcrypt.compare(password, match.assistant.password_hash));

      if (!match || !passwordOk) {
        return c.html(
          renderOAuthPage({
            title: 'Login Gagal',
            bodyHtml: `<div class="head"><h1 class="title">Kredensial Salah</h1></div><div class="body"><div class="err">NIM atau password ERP tidak sesuai.</div></div>`,
          }),
          401
        );
      }

      if (
        match.assistant.status !== 'Aktif' ||
        !match.assistant.profile_completed ||
        match.assistant.must_change_password
      ) {
        return c.html(
          renderOAuthPage({
            title: 'Akun Belum Siap',
            bodyHtml: `<div class="head"><h1 class="title">Akses Ditolak</h1></div><div class="body"><div class="err">Akun tidak aktif atau belum menyelesaikan onboarding di portal ERP.</div></div>`,
          }),
          403
        );
      }

      const permRows = await db
        .select()
        .from(jabatanPermissions)
        .where(
          and(
            eq(jabatanPermissions.jabatan_id, match.jabatan.id),
            eq(jabatanPermissions.rule_key, 'mcp.access')
          )
        );
      assistantId = match.assistant.id;
      assistantNim = match.assistant.nim;
      jabatanId = match.jabatan.id;
      mcpAllowed = permRows[0]?.access_level === 'ALLOWED';
    }

    if (!assistantId || !jabatanId || !mcpAllowed) {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      target.searchParams.set(
        'error_description',
        'Jabatan Anda tidak memiliki izin akses MCP (mcp.access)'
      );
      if (state) target.searchParams.set('state', state);
      return c.redirect(target.toString(), 302);
    }

    const rawCode = `mcp_code_${crypto.randomBytes(24).toString('hex')}`;
    const codeHash = hashSessionToken(rawCode);
    await db.insert(oauthAuthorizationCodes).values({
      code_hash: codeHash,
      client_id: client.client_id,
      assistant_id: assistantId,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod,
      scope,
      expires_at: new Date(Date.now() + OAUTH_CODE_TTL_MS),
    });

    await auditService.record({
      entity_type: 'oauth_authorization',
      entity_id: client.client_id,
      action: 'OAUTH_AUTHORIZE_GRANTED',
      performed_by: assistantNim,
      details: { client_name: client.client_name, scope },
    });

    const target = new URL(redirectUri);
    target.searchParams.set('code', rawCode);
    if (state) target.searchParams.set('state', state);
    return c.redirect(target.toString(), 302);
  });

  // OAuth 2.1 Token Exchange & Refresh Rotation
  router.post('/token', async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Pragma', 'no-cache');

    const body = await parseFormOrJsonBody(c);
    const grantType = body.grant_type?.trim() ?? '';
    const { clientId, clientSecret } = extractClientCredentials(c, body);

    if (!clientId) {
      return c.json(
        { error: 'invalid_client', error_description: 'client_id wajib diisi' },
        401
      );
    }

    const [client] = await db
      .select()
      .from(oauthClients)
      .where(eq(oauthClients.client_id, clientId));

    if (!client) {
      return c.json(
        { error: 'invalid_client', error_description: 'OAuth client tidak ditemukan' },
        401
      );
    }

    if (client.token_endpoint_auth_method !== 'none') {
      if (
        !clientSecret ||
        !client.client_secret_hash ||
        !timingSafeStringEqual(
          hashSessionToken(clientSecret),
          client.client_secret_hash
        )
      ) {
        return c.json(
          { error: 'invalid_client', error_description: 'client_secret tidak valid' },
          401
        );
      }
    }

    if (grantType === 'authorization_code') {
      const rawCode = body.code?.trim() ?? '';
      const redirectUri = body.redirect_uri?.trim() ?? '';
      const codeVerifier = body.code_verifier?.trim() ?? '';

      if (!rawCode || !redirectUri || !codeVerifier) {
        return c.json(
          {
            error: 'invalid_request',
            error_description: 'code, redirect_uri, dan code_verifier wajib diisi',
          },
          400
        );
      }

      const codeHash = hashSessionToken(rawCode);
      const [consumed] = await db
        .update(oauthAuthorizationCodes)
        .set({ used_at: new Date() })
        .where(
          and(
            eq(oauthAuthorizationCodes.code_hash, codeHash),
            isNull(oauthAuthorizationCodes.used_at)
          )
        )
        .returning();

      if (
        !consumed ||
        consumed.client_id !== client.client_id ||
        consumed.redirect_uri !== redirectUri ||
        consumed.expires_at <= new Date()
      ) {
        return c.json(
          { error: 'invalid_grant', error_description: 'Authorization code tidak valid atau sudah kedaluwarsa' },
          400
        );
      }

      const expectedChallenge = computePkceS256(codeVerifier);
      if (
        consumed.code_challenge_method !== 'S256' ||
        !timingSafeStringEqual(expectedChallenge, consumed.code_challenge)
      ) {
        return c.json(
          { error: 'invalid_grant', error_description: 'PKCE code_verifier tidak cocok' },
          400
        );
      }

      const [assistantRow] = await db
        .select()
        .from(assistants)
        .where(eq(assistants.id, consumed.assistant_id));
      if (
        !assistantRow ||
        assistantRow.status !== 'Aktif' ||
        !assistantRow.profile_completed ||
        assistantRow.must_change_password
      ) {
        return c.json(
          { error: 'invalid_grant', error_description: 'Akun asisten tidak aktif' },
          403
        );
      }

      const [mcpPerm] = await db
        .select()
        .from(jabatanPermissions)
        .where(
          and(
            eq(jabatanPermissions.jabatan_id, assistantRow.jabatan_id),
            eq(jabatanPermissions.rule_key, 'mcp.access')
          )
        );
      if (mcpPerm?.access_level !== 'ALLOWED') {
        return c.json(
          { error: 'invalid_grant', error_description: 'Izin mcp.access tidak diizinkan' },
          403
        );
      }

      const accessToken = `mobcomm_mcp_${crypto.randomBytes(24).toString('hex')}`;
      const refreshToken = `mobcomm_ref_${crypto.randomBytes(24).toString('hex')}`;
      const expiresAt = new Date(Date.now() + OAUTH_ACCESS_TTL_SECONDS * 1000);

      const [createdToken] = await db
        .insert(agentTokens)
        .values({
          assistant_id: assistantRow.id,
          name: client.client_name,
          auth_type: 'oauth',
          oauth_client_id: client.client_id,
          token_hash: hashSessionToken(accessToken),
          refresh_token_hash: hashSessionToken(refreshToken),
          token_prefix: accessToken.slice(0, 18),
          is_active: true,
          expires_at: expiresAt,
        })
        .returning();

      await auditService.record({
        entity_type: 'agent_token',
        entity_id: createdToken?.id ?? client.client_id,
        action: 'OAUTH_ISSUE_MCP_TOKEN',
        performed_by: assistantRow.nim,
        details: { client_name: client.client_name, oauth_client_id: client.client_id },
      });

      realtimeBus?.publish({
        topics: ['profile', 'settings'],
        path: '/oauth/token',
        method: 'POST',
        ts: Date.now(),
      });

      return c.json(
        {
          access_token: accessToken,
          token_type: 'Bearer',
          expires_in: OAUTH_ACCESS_TTL_SECONDS,
          refresh_token: refreshToken,
          scope: consumed.scope,
        },
        200
      );
    }

    if (grantType === 'refresh_token') {
      const rawRefresh = body.refresh_token?.trim() ?? '';
      if (!rawRefresh) {
        return c.json(
          { error: 'invalid_request', error_description: 'refresh_token wajib diisi' },
          400
        );
      }

      const refreshHash = hashSessionToken(rawRefresh);
      const rows = await db
        .select({ token: agentTokens, assistant: assistants })
        .from(agentTokens)
        .innerJoin(assistants, eq(agentTokens.assistant_id, assistants.id))
        .where(eq(agentTokens.refresh_token_hash, refreshHash));
      const match = rows[0];

      if (
        !match ||
        !match.token.is_active ||
        match.token.revoked_at !== null ||
        match.token.oauth_client_id !== client.client_id
      ) {
        return c.json(
          { error: 'invalid_grant', error_description: 'Refresh token tidak valid atau sudah dicabut' },
          400
        );
      }

      if (
        match.assistant.status !== 'Aktif' ||
        !match.assistant.profile_completed ||
        match.assistant.must_change_password
      ) {
        return c.json(
          { error: 'invalid_grant', error_description: 'Akun asisten tidak aktif' },
          403
        );
      }

      const [mcpPerm] = await db
        .select()
        .from(jabatanPermissions)
        .where(
          and(
            eq(jabatanPermissions.jabatan_id, match.assistant.jabatan_id),
            eq(jabatanPermissions.rule_key, 'mcp.access')
          )
        );
      if (mcpPerm?.access_level !== 'ALLOWED') {
        return c.json(
          { error: 'invalid_grant', error_description: 'Izin mcp.access dibatasi' },
          403
        );
      }

      const newAccessToken = `mobcomm_mcp_${crypto.randomBytes(24).toString('hex')}`;
      const newRefreshToken = `mobcomm_ref_${crypto.randomBytes(24).toString('hex')}`;
      const newExpiresAt = new Date(Date.now() + OAUTH_ACCESS_TTL_SECONDS * 1000);

      await db
        .update(agentTokens)
        .set({
          token_hash: hashSessionToken(newAccessToken),
          refresh_token_hash: hashSessionToken(newRefreshToken),
          token_prefix: newAccessToken.slice(0, 18),
          expires_at: newExpiresAt,
        })
        .where(eq(agentTokens.id, match.token.id));

      await auditService.record({
        entity_type: 'agent_token',
        entity_id: match.token.id,
        action: 'OAUTH_REFRESH_MCP_TOKEN',
        performed_by: match.assistant.nim,
        details: { oauth_client_id: client.client_id },
      });

      return c.json(
        {
          access_token: newAccessToken,
          token_type: 'Bearer',
          expires_in: OAUTH_ACCESS_TTL_SECONDS,
          refresh_token: newRefreshToken,
          scope: 'mcp:tools',
        },
        200
      );
    }

    return c.json(
      {
        error: 'unsupported_grant_type',
        error_description: `grant_type tidak didukung: ${grantType}`,
      },
      400
    );
  });

  // RFC 7009 Token Revocation
  router.post('/revoke', async (c) => {
    const body = await parseFormOrJsonBody(c);
    const rawToken = body.token?.trim() ?? '';
    if (rawToken) {
      const tokenHash = hashSessionToken(rawToken);
      const [revoked] = await db
        .update(agentTokens)
        .set({ is_active: false, revoked_at: new Date() })
        .where(
          and(
            eq(agentTokens.is_active, true),
            or(
              eq(agentTokens.token_hash, tokenHash),
              eq(agentTokens.refresh_token_hash, tokenHash)
            )
          )
        )
        .returning();

      if (revoked) {
        await auditService.record({
          entity_type: 'agent_token',
          entity_id: revoked.id,
          action: 'OAUTH_REVOKE_MCP_TOKEN',
          performed_by: revoked.oauth_client_id ?? 'oauth',
          details: { name: revoked.name },
        });
        realtimeBus?.publish({
          topics: ['profile', 'settings'],
          path: '/oauth/revoke',
          method: 'POST',
          ts: Date.now(),
        });
      }
    }
    return c.json({}, 200);
  });

  return router;
}
