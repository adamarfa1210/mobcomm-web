import { RejectPasswordResetInputSchema } from '@mobcomm/shared';
import bcrypt from 'bcryptjs';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { Hono } from 'hono';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPositions,
  passwordResetRequests,
  sessions,
} from '../db/schema.js';
import { isProtectedAdminJabatan } from '../lib/jabatan-security.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';

function generateTemporaryPassword(): string {
  return `Mob-${crypto.randomBytes(6).toString('base64url')}`;
}

export function createResetPasswordRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));
  router.use('*', requireJabatanPermission('reset_pw.acc', ['ALLOWED']));

  router.get('/', async (c) => {
    const auth = c.get('auth');
    const actorIsAdmin = isProtectedAdminJabatan(auth.jabatan);
    const statusFilter = (c.req.query('status') ?? '').trim().toUpperCase();

    const rows = await db
      .select({
        request: passwordResetRequests,
        assistant: assistants,
        jabatan: jabatanPositions,
      })
      .from(passwordResetRequests)
      .innerJoin(
        assistants,
        eq(passwordResetRequests.assistant_id, assistants.id)
      )
      .innerJoin(
        jabatanPositions,
        eq(assistants.jabatan_id, jabatanPositions.id)
      )
      .orderBy(desc(passwordResetRequests.created_at));

    // Track the latest APPROVED request per assistant before status filtering so
    // can_regenerate stays consistent across tabs/filters.
    const seenApprovedAssistantIds = new Set<string>();
    const mapped = rows.map(({ request, assistant, jabatan }) => {
      let canRegenerate = false;
      if (request.status === 'APPROVED') {
        const isLatestApprovedForAssistant = !seenApprovedAssistantIds.has(
          assistant.id
        );
        seenApprovedAssistantIds.add(assistant.id);
        const pendingPasswordChange =
          assistant.must_change_password || !assistant.profile_completed;
        canRegenerate =
          isLatestApprovedForAssistant &&
          pendingPasswordChange &&
          assistant.status === 'Aktif' &&
          (actorIsAdmin || !isProtectedAdminJabatan(jabatan));
      }

      return {
        id: request.id,
        assistant_id: assistant.id,
        nim: assistant.nim,
        full_name: assistant.full_name ?? '— (Belum diisi)',
        jabatan: {
          id: jabatan.id,
          name: jabatan.name,
        },
        reason: request.reason,
        rejection_note: request.rejection_note,
        status: request.status,
        reviewed_by: request.reviewed_by,
        created_at: request.created_at,
        assistant_profile_completed: assistant.profile_completed,
        assistant_must_change_password: assistant.must_change_password,
        assistant_status: assistant.status,
        can_regenerate: canRegenerate,
      };
    });

    const requests = mapped.filter((r) => {
      if (statusFilter && statusFilter !== 'ALL' && r.status !== statusFilter) {
        return false;
      }
      return true;
    });

    return c.json({ requests }, 200);
  });

  router.post('/:id/approve', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const requestId = c.req.param('id');

    const rows = await db
      .select({
        request: passwordResetRequests,
        assistant: assistants,
        jabatan: jabatanPositions,
      })
      .from(passwordResetRequests)
      .innerJoin(
        assistants,
        eq(passwordResetRequests.assistant_id, assistants.id)
      )
      .innerJoin(
        jabatanPositions,
        eq(assistants.jabatan_id, jabatanPositions.id)
      )
      .where(eq(passwordResetRequests.id, requestId));

    const found = rows[0];
    if (!found) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Pengajuan reset password tidak ditemukan' },
        404
      );
    }

    if (
      !isProtectedAdminJabatan(auth.jabatan) &&
      isProtectedAdminJabatan(found.jabatan)
    ) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Hanya Admin yang dapat menyetujui reset password akun Admin',
        },
        403
      );
    }

    if (found.request.status !== 'PENDING') {
      return c.json(
        {
          error: 'ALREADY_PROCESSED',
          message: 'Pengajuan reset password ini sudah diproses sebelumnya',
        },
        409
      );
    }

    const temporaryPassword = generateTemporaryPassword();
    const resetPasswordHash = await bcrypt.hash(temporaryPassword, 10);

    const updatedRequest = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(passwordResetRequests)
        .set({
          status: 'APPROVED',
          reviewed_by: auth.assistant.id,
        })
        .where(
          and(
            eq(passwordResetRequests.id, requestId),
            eq(passwordResetRequests.status, 'PENDING')
          )
        )
        .returning();

      if (!claimed) {
        return null;
      }

      await tx
        .update(assistants)
        .set({
          password_hash: resetPasswordHash,
          must_change_password: true,
          updated_at: new Date(),
        })
        .where(eq(assistants.id, found.assistant.id));

      await tx
        .update(sessions)
        .set({ revoked_at: new Date() })
        .where(
          and(
            eq(sessions.assistant_id, found.assistant.id),
            isNull(sessions.revoked_at)
          )
        );

      return claimed;
    });

    if (!updatedRequest) {
      return c.json(
        {
          error: 'ALREADY_PROCESSED',
          message: 'Pengajuan reset password ini sudah diproses sebelumnya',
        },
        409
      );
    }

    await auditService.record({
      entity_type: 'password_reset_request',
      entity_id: requestId,
      action: 'APPROVE_PASSWORD_RESET',
      performed_by: auth.assistant.nim,
      details: { target_nim: found.assistant.nim },
    });

    return c.json(
      {
        request: updatedRequest,
        temporary_password: temporaryPassword,
      },
      200
    );
  });

  router.post('/:id/regenerate', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const requestId = c.req.param('id');

    const rows = await db
      .select({
        request: passwordResetRequests,
        assistant: assistants,
        jabatan: jabatanPositions,
      })
      .from(passwordResetRequests)
      .innerJoin(
        assistants,
        eq(passwordResetRequests.assistant_id, assistants.id)
      )
      .innerJoin(
        jabatanPositions,
        eq(assistants.jabatan_id, jabatanPositions.id)
      )
      .where(eq(passwordResetRequests.id, requestId));

    const found = rows[0];
    if (!found) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Pengajuan reset password tidak ditemukan' },
        404
      );
    }

    if (
      !isProtectedAdminJabatan(auth.jabatan) &&
      isProtectedAdminJabatan(found.jabatan)
    ) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message:
            'Hanya Admin yang dapat membuat ulang password sementara akun Admin',
        },
        403
      );
    }

    if (found.request.status !== 'APPROVED') {
      return c.json(
        {
          error: 'INVALID_STATUS',
          message:
            'Hanya pengajuan berstatus APPROVED yang dapat digenerate ulang password sementaranya',
        },
        409
      );
    }

    if (found.assistant.status !== 'Aktif') {
      return c.json(
        {
          error: 'ACCOUNT_INACTIVE',
          message:
            'Akun tidak aktif tidak dapat dibuatkan password sementara',
        },
        409
      );
    }

    if (
      found.assistant.profile_completed &&
      !found.assistant.must_change_password
    ) {
      return c.json(
        {
          error: 'ALREADY_COMPLETED',
          message:
            'Asisten sudah login dan mengganti password. Minta asisten mengajukan reset password baru bila lupa password lagi.',
        },
        409
      );
    }

    const temporaryPassword = generateTemporaryPassword();
    const resetPasswordHash = await bcrypt.hash(temporaryPassword, 10);

    const updatedAssistant = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(assistants)
        .set({
          password_hash: resetPasswordHash,
          must_change_password: true,
          updated_at: new Date(),
        })
        .where(
          and(
            eq(assistants.id, found.assistant.id),
            or(
              eq(assistants.must_change_password, true),
              eq(assistants.profile_completed, false)
            ),
            eq(assistants.status, 'Aktif')
          )
        )
        .returning({ id: assistants.id });

      if (!updated) {
        return null;
      }

      await tx
        .update(sessions)
        .set({ revoked_at: new Date() })
        .where(
          and(
            eq(sessions.assistant_id, found.assistant.id),
            isNull(sessions.revoked_at)
          )
        );

      return updated;
    });

    if (!updatedAssistant) {
      return c.json(
        {
          error: 'ALREADY_COMPLETED',
          message:
            'Asisten sudah menyelesaikan onboarding atau status akun berubah',
        },
        409
      );
    }

    await auditService.record({
      entity_type: 'password_reset_request',
      entity_id: requestId,
      action: 'REGENERATE_TEMPORARY_PASSWORD',
      performed_by: auth.assistant.nim,
      details: { target_nim: found.assistant.nim },
    });

    return c.json(
      {
        request: found.request,
        temporary_password: temporaryPassword,
      },
      200
    );
  });

  router.post('/:id/reject', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const requestId = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = RejectPasswordResetInputSchema.safeParse(body);

    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Catatan penolakan wajib diisi',
        },
        400
      );
    }

    const existing = await db
      .select()
      .from(passwordResetRequests)
      .where(eq(passwordResetRequests.id, requestId));

    const found = existing[0];
    if (!found) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Pengajuan reset password tidak ditemukan' },
        404
      );
    }

    if (found.status !== 'PENDING') {
      return c.json(
        {
          error: 'ALREADY_PROCESSED',
          message: 'Pengajuan reset password ini sudah diproses sebelumnya',
        },
        409
      );
    }

    const [updatedRequest] = await db
      .update(passwordResetRequests)
      .set({
        status: 'REJECTED',
        rejection_note: parsed.data.rejection_note,
        reviewed_by: auth.assistant.id,
      })
      .where(
        and(
          eq(passwordResetRequests.id, requestId),
          eq(passwordResetRequests.status, 'PENDING')
        )
      )
      .returning();

    if (!updatedRequest) {
      return c.json(
        {
          error: 'ALREADY_PROCESSED',
          message: 'Pengajuan reset password ini sudah diproses sebelumnya',
        },
        409
      );
    }

    await auditService.record({
      entity_type: 'password_reset_request',
      entity_id: requestId,
      action: 'REJECT_PASSWORD_RESET',
      performed_by: auth.assistant.nim,
      details: { rejection_note: parsed.data.rejection_note },
    });

    return c.json({ request: updatedRequest }, 200);
  });

  return router;
}
