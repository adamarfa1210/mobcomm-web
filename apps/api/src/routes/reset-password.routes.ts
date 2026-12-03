import { RejectPasswordResetInputSchema } from '@mobcomm/shared';
import bcrypt from 'bcryptjs';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPositions,
  passwordResetRequests,
  sessions,
} from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';

export function createResetPasswordRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));
  router.use('*', requireJabatanPermission('reset_pw.acc', ['ALLOWED']));

  router.get('/', async (c) => {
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

    const requests = rows
      .filter((r) => {
        if (
          statusFilter &&
          statusFilter !== 'ALL' &&
          r.request.status !== statusFilter
        ) {
          return false;
        }
        return true;
      })
      .map(({ request, assistant, jabatan }) => ({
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
      }));

    return c.json({ requests }, 200);
  });

  router.post('/:id/approve', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const requestId = c.req.param('id');

    const rows = await db
      .select({
        request: passwordResetRequests,
        assistant: assistants,
      })
      .from(passwordResetRequests)
      .innerJoin(
        assistants,
        eq(passwordResetRequests.assistant_id, assistants.id)
      )
      .where(eq(passwordResetRequests.id, requestId));

    const found = rows[0];
    if (!found) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Pengajuan reset password tidak ditemukan' },
        404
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

    const temporaryPassword = `Mob-${crypto.randomBytes(6).toString('base64url')}`;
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
          profile_completed: false,
          updated_at: new Date(),
        })
        .where(eq(assistants.id, found.assistant.id));

      await tx
        .update(sessions)
        .set({ revoked_at: new Date() })
        .where(eq(sessions.assistant_id, found.assistant.id));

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
