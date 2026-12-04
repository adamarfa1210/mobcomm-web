import type { JabatanAccessLevel, JabatanRuleKey } from '@mobcomm/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPermissions,
  jabatanPositions,
  sessions,
  type AssistantRow,
  type JabatanPositionRow,
  type SessionRow,
} from '../db/schema.js';

export const SESSION_COOKIE_NAME = 'mobcomm_session';

export interface AuthenticatedContext {
  session: SessionRow;
  assistant: AssistantRow;
  jabatan: JabatanPositionRow;
  permissions: Record<string, string>;
  hiddenMenus: string[];
  onboardingRequired: boolean;
  passwordChangeOnly: boolean;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function extractSessionToken(c: Context): string | null {
  const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return cookieToken;
  }
  const authHeader = c.req.header('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  return null;
}

export async function resolveAuthenticatedUser(
  db: AppDatabase,
  rawToken: string | null
): Promise<AuthenticatedContext | null> {
  if (!rawToken) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      session: sessions,
      assistant: assistants,
      jabatan: jabatanPositions,
    })
    .from(sessions)
    .innerJoin(assistants, eq(sessions.assistant_id, assistants.id))
    .innerJoin(jabatanPositions, eq(assistants.jabatan_id, jabatanPositions.id))
    .where(
      and(
        eq(sessions.token_hash, tokenHash),
        isNull(sessions.revoked_at),
        gt(sessions.expires_at, now)
      )
    );

  const match = rows[0];
  if (!match) {
    return null;
  }

  if (match.assistant.status !== 'Aktif') {
    return null;
  }

  const permRows = await db
    .select()
    .from(jabatanPermissions)
    .where(eq(jabatanPermissions.jabatan_id, match.jabatan.id));

  const permissions: Record<string, string> = {};
  const hiddenMenus: string[] = [];

  for (const row of permRows) {
    permissions[row.rule_key] = row.access_level;
    if (row.access_level === 'HIDDEN' || row.access_level === 'DENIED') {
      hiddenMenus.push(row.rule_key);
    }
  }

  return {
    session: match.session,
    assistant: match.assistant,
    jabatan: match.jabatan,
    permissions,
    hiddenMenus,
    onboardingRequired:
      !match.assistant.profile_completed || match.assistant.must_change_password,
    passwordChangeOnly:
      match.assistant.profile_completed && match.assistant.must_change_password,
  };
}

export function requireAuth(
  db: AppDatabase,
  options: { allowOnboarding?: boolean } = {}
): MiddlewareHandler<{ Variables: { auth: AuthenticatedContext } }> {
  return async (c, next) => {
    const rawToken = extractSessionToken(c);
    const auth = await resolveAuthenticatedUser(db, rawToken);

    if (!auth) {
      return c.json({ error: 'UNAUTHORIZED', message: 'Sesi tidak valid atau telah berakhir' }, 401);
    }

    if (auth.onboardingRequired && !options.allowOnboarding) {
      return c.json(
        {
          error: 'ONBOARDING_REQUIRED',
          message: 'Wajib melengkapi akun dan mengganti password awal terlebih dahulu',
          redirectTo: '/lengkapi-akun',
        },
        403
      );
    }

    c.set('auth', auth);
    await next();
  };
}

export function requireJabatanPermission(
  ruleKey: JabatanRuleKey,
  allowedLevels: readonly JabatanAccessLevel[]
): MiddlewareHandler<{ Variables: { auth: AuthenticatedContext } }> {
  return async (c, next) => {
    const auth = c.get('auth');
    const level = auth?.permissions[ruleKey] as JabatanAccessLevel | undefined;

    if (!level || !allowedLevels.includes(level)) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: `Jabatan (${auth?.jabatan.name ?? 'Unknown'}) tidak memiliki izin untuk aksi ini (${ruleKey})`,
        },
        403
      );
    }

    await next();
  };
}
