import {
  CompleteOnboardingInputSchema,
  CompletePasswordResetInputSchema,
  ForgotPasswordInputSchema,
  LoginInputSchema,
} from '@mobcomm/shared';
import bcrypt from 'bcryptjs';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPermissions,
  jabatanPositions,
  passwordResetRequests,
  sessions,
} from '../db/schema.js';
import {
  hashSessionToken,
  requireAuth,
  SESSION_COOKIE_NAME,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import {
  extractClientKey,
  SlidingWindowRateLimiter,
} from '../middleware/rate-limit.js';
import { AuditLogService } from '../services/audit.service.js';
import type { NotificationService } from '../services/notification.service.js';

// Precomputed dummy bcrypt hash to keep login timing uniform on unknown/inactive NIMs.
const DUMMY_PASSWORD_HASH =
  '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

export function shouldUseSecureCookie(c: Context): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  if (process.env.NODE_ENV === 'production') return true;
  const forwardedProto = c.req
    .header('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  return forwardedProto === 'https' || c.req.url.startsWith('https://');
}

export function createAuthRoutes(
  db: AppDatabase,
  rateLimiter: SlidingWindowRateLimiter,
  notificationService?: NotificationService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);
  // Global per-NIM limiter prevents bypassing IP limits via distributed/spoofed headers.
  const nimRateLimiter = new SlidingWindowRateLimiter(5, 60_000);

  router.post('/login', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = LoginInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Input login tidak valid',
        },
        400
      );
    }

    const rateKey = extractClientKey(c, `login:${parsed.data.nim}`);
    const rateResult = rateLimiter.consume(rateKey);
    const nimRateResult = nimRateLimiter.consume(`login-nim:${parsed.data.nim}`);
    if (!rateResult.allowed || !nimRateResult.allowed) {
      const retryAfter = !rateResult.allowed
        ? rateResult.retryAfterSeconds
        : nimRateResult.retryAfterSeconds;
      return c.json(
        {
          error: 'RATE_LIMITED',
          message: `Terlalu banyak percobaan login. Coba lagi dalam ${retryAfter} detik.`,
        },
        429
      );
    }

    const rows = await db
      .select({
        assistant: assistants,
        jabatan: jabatanPositions,
      })
      .from(assistants)
      .innerJoin(jabatanPositions, eq(assistants.jabatan_id, jabatanPositions.id))
      .where(eq(assistants.nim, parsed.data.nim));

    const found = rows[0];
    const hashToCompare = found ? found.assistant.password_hash : DUMMY_PASSWORD_HASH;
    const passwordMatches = await bcrypt.compare(parsed.data.password, hashToCompare);

    if (!found || found.assistant.status !== 'Aktif' || !passwordMatches) {
      return c.json(
        { error: 'INVALID_CREDENTIALS', message: 'NIM atau password salah' },
        401
      );
    }

    const isPasswordEqualNim = parsed.data.password === found.assistant.nim;
    let profileCompleted = found.assistant.profile_completed;
    if (isPasswordEqualNim && profileCompleted) {
      await db
        .update(assistants)
        .set({ profile_completed: false, updated_at: new Date() })
        .where(eq(assistants.id, found.assistant.id));
      profileCompleted = false;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await db.insert(sessions).values({
      assistant_id: found.assistant.id,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });

    setCookie(c, SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      path: '/',
      sameSite: 'Lax',
      secure: shouldUseSecureCookie(c),
      maxAge: 7 * 24 * 60 * 60,
    });

    const permRows = await db
      .select()
      .from(jabatanPermissions)
      .where(eq(jabatanPermissions.jabatan_id, found.jabatan.id));

    const permissions: Record<string, string> = {};
    const hiddenMenus: string[] = [];
    for (const row of permRows) {
      permissions[row.rule_key] = row.access_level;
      if (row.access_level === 'HIDDEN' || row.access_level === 'DENIED') {
        hiddenMenus.push(row.rule_key);
      }
    }

    const mustChangePassword = found.assistant.must_change_password;
    const onboardingRequired = !profileCompleted || mustChangePassword;
    const passwordChangeOnly = profileCompleted && mustChangePassword;

    await auditService.record({
      entity_type: 'auth',
      entity_id: found.assistant.id,
      action: 'LOGIN',
      performed_by: found.assistant.nim,
      details: {
        onboarding_required: onboardingRequired,
        password_change_only: passwordChangeOnly,
      },
    });

    return c.json(
      {
        user: {
          id: found.assistant.id,
          nim: found.assistant.nim,
          full_name: found.assistant.full_name,
          nickname: found.assistant.nickname,
          assistant_code: found.assistant.assistant_code,
          birth_date: found.assistant.birth_date,
          avatar_url: found.assistant.avatar_url,
          prodi: found.assistant.prodi,
          angkatan: found.assistant.angkatan,
          whatsapp_number: found.assistant.whatsapp_number,
          instagram: found.assistant.instagram,
          status: found.assistant.status,
          profile_completed: profileCompleted,
          must_change_password: mustChangePassword,
          jabatan: {
            id: found.jabatan.id,
            name: found.jabatan.name,
          },
        },
        permissions,
        hidden_menus: hiddenMenus,
        onboarding_required: onboardingRequired,
        password_change_only: passwordChangeOnly,
      },
      200
    );
  });

  router.post('/logout', requireAuth(db, { allowOnboarding: true }), async (c) => {
    const auth = c.get('auth');
    await db
      .update(sessions)
      .set({ revoked_at: new Date() })
      .where(eq(sessions.id, auth.session.id));

    deleteCookie(c, SESSION_COOKIE_NAME, {
      path: '/',
      secure: shouldUseSecureCookie(c),
      sameSite: 'Lax',
    });

    await auditService.record({
      entity_type: 'auth',
      entity_id: auth.assistant.id,
      action: 'LOGOUT',
      performed_by: auth.assistant.nim,
    });

    return c.json({ status: 'ok' }, 200);
  });

  router.get('/me', requireAuth(db, { allowOnboarding: true }), async (c) => {
    const auth = c.get('auth');

    let pendingResetCount = 0;
    if (auth.permissions['reset_pw.acc'] === 'ALLOWED') {
      const pendingRows = await db
        .select()
        .from(passwordResetRequests)
        .where(eq(passwordResetRequests.status, 'PENDING'));
      pendingResetCount = pendingRows.length;
    }

    return c.json(
      {
        user: {
          id: auth.assistant.id,
          nim: auth.assistant.nim,
          full_name: auth.assistant.full_name,
          nickname: auth.assistant.nickname,
          assistant_code: auth.assistant.assistant_code,
          birth_date: auth.assistant.birth_date,
          avatar_url: auth.assistant.avatar_url,
          prodi: auth.assistant.prodi,
          angkatan: auth.assistant.angkatan,
          whatsapp_number: auth.assistant.whatsapp_number,
          instagram: auth.assistant.instagram,
          status: auth.assistant.status,
          profile_completed: auth.assistant.profile_completed,
          must_change_password: auth.assistant.must_change_password,
          jabatan: {
            id: auth.jabatan.id,
            name: auth.jabatan.name,
          },
        },
        permissions: auth.permissions,
        hidden_menus: auth.hiddenMenus,
        onboarding_required: auth.onboardingRequired,
        password_change_only: auth.passwordChangeOnly,
        pending_reset_count: pendingResetCount,
      },
      200
    );
  });

  router.post(
    '/complete-onboarding',
    requireAuth(db, { allowOnboarding: true }),
    async (c) => {
      const auth = c.get('auth');
      if (auth.assistant.profile_completed) {
        return c.json(
          {
            error: 'ONBOARDING_ALREADY_COMPLETED',
            message:
              'Profil akun sudah lengkap. Gunakan menu ganti password untuk memperbarui password Anda.',
          },
          409
        );
      }

      const body = await c.req.json().catch(() => null);
      const parsed = CompleteOnboardingInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Data onboarding tidak lengkap',
          },
          400
        );
      }

      if (parsed.data.new_password === auth.assistant.nim) {
        return c.json(
          {
            error: 'PASSWORD_SAME_AS_NIM',
            message: 'Password baru tidak boleh sama dengan NIM',
          },
          400
        );
      }

      const newPasswordHash = await bcrypt.hash(parsed.data.new_password, 10);
      const [updated] = await db
        .update(assistants)
        .set({
          full_name: parsed.data.full_name,
          nickname: parsed.data.nickname,
          assistant_code: parsed.data.assistant_code,
          prodi: parsed.data.prodi,
          angkatan: parsed.data.angkatan,
          birth_date: parsed.data.birth_date,
          whatsapp_number: parsed.data.whatsapp_number,
          instagram: parsed.data.instagram,
          password_hash: newPasswordHash,
          profile_completed: true,
          must_change_password: false,
          updated_at: new Date(),
        })
        .where(eq(assistants.id, auth.assistant.id))
        .returning();

      await db
        .update(sessions)
        .set({ revoked_at: new Date() })
        .where(
          and(
            eq(sessions.assistant_id, auth.assistant.id),
            ne(sessions.id, auth.session.id),
            isNull(sessions.revoked_at)
          )
        );

      await auditService.record({
        entity_type: 'assistant',
        entity_id: auth.assistant.id,
        action: 'COMPLETE_ONBOARDING',
        performed_by: auth.assistant.nim,
      });

      return c.json(
        {
          user: {
            id: updated?.id ?? auth.assistant.id,
            nim: auth.assistant.nim,
            full_name: updated?.full_name ?? parsed.data.full_name,
            nickname: updated?.nickname ?? parsed.data.nickname,
            assistant_code: updated?.assistant_code ?? parsed.data.assistant_code,
            birth_date: updated?.birth_date ?? parsed.data.birth_date,
            prodi: updated?.prodi ?? parsed.data.prodi,
            angkatan: updated?.angkatan ?? parsed.data.angkatan,
            whatsapp_number:
              updated?.whatsapp_number ?? parsed.data.whatsapp_number,
            instagram: updated?.instagram ?? parsed.data.instagram,
            profile_completed: true,
            must_change_password: false,
            jabatan: {
              id: auth.jabatan.id,
              name: auth.jabatan.name,
            },
          },
          onboarding_required: false,
          password_change_only: false,
        },
        200
      );
    }
  );

  router.post(
    '/complete-password-reset',
    requireAuth(db, { allowOnboarding: true }),
    async (c) => {
      const auth = c.get('auth');
      if (!auth.assistant.profile_completed) {
        return c.json(
          {
            error: 'ONBOARDING_REQUIRED',
            message:
              'Akun belum menyelesaikan onboarding biodata awal. Lengkapi data diri terlebih dahulu.',
          },
          403
        );
      }

      if (!auth.assistant.must_change_password) {
        return c.json(
          {
            error: 'PASSWORD_RESET_NOT_REQUIRED',
            message:
              'Akun tidak sedang dalam status wajib ganti password sementara.',
          },
          409
        );
      }

      const body = await c.req.json().catch(() => null);
      const parsed = CompletePasswordResetInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input password baru tidak valid',
          },
          400
        );
      }

      if (parsed.data.new_password === auth.assistant.nim) {
        return c.json(
          {
            error: 'PASSWORD_SAME_AS_NIM',
            message: 'Password baru tidak boleh sama dengan NIM',
          },
          400
        );
      }

      const sameAsTemp = await bcrypt.compare(
        parsed.data.new_password,
        auth.assistant.password_hash
      );
      if (sameAsTemp) {
        return c.json(
          {
            error: 'PASSWORD_SAME_AS_TEMPORARY',
            message: 'Password baru tidak boleh sama dengan password sementara',
          },
          400
        );
      }

      const newPasswordHash = await bcrypt.hash(parsed.data.new_password, 10);
      const [updated] = await db
        .update(assistants)
        .set({
          password_hash: newPasswordHash,
          must_change_password: false,
          updated_at: new Date(),
        })
        .where(eq(assistants.id, auth.assistant.id))
        .returning();

      await db
        .update(sessions)
        .set({ revoked_at: new Date() })
        .where(
          and(
            eq(sessions.assistant_id, auth.assistant.id),
            ne(sessions.id, auth.session.id),
            isNull(sessions.revoked_at)
          )
        );

      await auditService.record({
        entity_type: 'assistant',
        entity_id: auth.assistant.id,
        action: 'COMPLETE_PASSWORD_RESET',
        performed_by: auth.assistant.nim,
      });

      return c.json(
        {
          user: {
            id: updated?.id ?? auth.assistant.id,
            nim: auth.assistant.nim,
            full_name: updated?.full_name ?? auth.assistant.full_name,
            nickname: updated?.nickname ?? auth.assistant.nickname,
            assistant_code:
              updated?.assistant_code ?? auth.assistant.assistant_code,
            birth_date: updated?.birth_date ?? auth.assistant.birth_date,
            avatar_url: updated?.avatar_url ?? auth.assistant.avatar_url,
            prodi: updated?.prodi ?? auth.assistant.prodi,
            angkatan: updated?.angkatan ?? auth.assistant.angkatan,
            whatsapp_number:
              updated?.whatsapp_number ?? auth.assistant.whatsapp_number,
            instagram: updated?.instagram ?? auth.assistant.instagram,
            status: updated?.status ?? auth.assistant.status,
            profile_completed: true,
            must_change_password: false,
            jabatan: {
              id: auth.jabatan.id,
              name: auth.jabatan.name,
            },
          },
          onboarding_required: false,
          password_change_only: false,
        },
        200
      );
    }
  );

  router.post('/forgot-password', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = ForgotPasswordInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ??
            'Alasan reset password wajib diisi',
        },
        400
      );
    }

    const rateKey = extractClientKey(c, `forgot:${parsed.data.nim}`);
    const rateResult = rateLimiter.consume(rateKey);
    const nimRateResult = nimRateLimiter.consume(`forgot-nim:${parsed.data.nim}`);
    if (!rateResult.allowed || !nimRateResult.allowed) {
      const retryAfter = !rateResult.allowed
        ? rateResult.retryAfterSeconds
        : nimRateResult.retryAfterSeconds;
      return c.json(
        {
          error: 'RATE_LIMITED',
          message: `Terlalu banyak pengajuan reset password. Coba lagi dalam ${retryAfter} detik.`,
        },
        429
      );
    }

    const foundRows = await db
      .select()
      .from(assistants)
      .where(eq(assistants.nim, parsed.data.nim));
    const assistant = foundRows[0];

    if (!assistant || assistant.status !== 'Aktif') {
      return c.json(
        {
          error: 'NOT_FOUND',
          message: 'NIM tidak terdaftar atau akun tidak aktif',
        },
        404
      );
    }

    const existingPending = await db
      .select()
      .from(passwordResetRequests)
      .where(
        and(
          eq(passwordResetRequests.assistant_id, assistant.id),
          eq(passwordResetRequests.status, 'PENDING')
        )
      );

    if (existingPending[0]) {
      return c.json(
        {
          error: 'ALREADY_PENDING',
          message: 'Pengajuan reset password untuk NIM ini masih menunggu persetujuan',
        },
        409
      );
    }

    const [created] = await db
      .insert(passwordResetRequests)
      .values({
        assistant_id: assistant.id,
        reason: parsed.data.reason,
        status: 'PENDING',
      })
      .returning();

    await auditService.record({
      entity_type: 'password_reset_request',
      entity_id: created?.id ?? assistant.id,
      action: 'CREATE_RESET_REQUEST',
      performed_by: assistant.nim,
      details: { reason: parsed.data.reason },
    });

    if (notificationService && created) {
      await notificationService.dispatchByJabatanRule({
        eventKey: 'reset_pw.request_created',
        ruleKey: 'reset_pw.acc',
        allowedLevels: ['ALLOWED'],
        title: 'Permintaan Reset Password Baru',
        body: `${assistant.full_name ?? assistant.nim} (${assistant.nim}) mengajukan reset password.`,
        actionUrl: '/reset-password',
        entityType: 'password_reset_request',
        entityId: created.id,
        actorAssistantId: assistant.id,
      });
    }

    return c.json({ request: created }, 201);
  });

  return router;
}
