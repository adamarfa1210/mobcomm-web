import {
  CreateMcpTokenInputSchema,
  UpdateMyPasswordInputSchema,
  UpdateMyProfileBiodataInputSchema,
} from '@mobcomm/shared';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';
import { assistants } from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';
import { McpTokenService } from '../services/mcp-token.service.js';

export function createProfileRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);
  const mcpTokenService = new McpTokenService(db);

  router.use('*', requireAuth(db));

  router.get('/', (c) => {
    const auth = c.get('auth');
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
          jabatan: {
            id: auth.jabatan.id,
            name: auth.jabatan.name,
          },
        },
      },
      200
    );
  });

  router.patch('/biodata', async (c) => {
    const auth = c.get('auth');
    const body = await c.req.json().catch(() => null);
    const parsed = UpdateMyProfileBiodataInputSchema.safeParse(body);

    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Biodata profil tidak valid',
        },
        400
      );
    }

    const [updated] = await db
      .update(assistants)
      .set({
        full_name: parsed.data.full_name,
        nickname: parsed.data.nickname,
        birth_date: parsed.data.birth_date,
        prodi: parsed.data.prodi,
        angkatan: parsed.data.angkatan,
        whatsapp_number: parsed.data.whatsapp_number,
        instagram: parsed.data.instagram,
        avatar_url:
          parsed.data.avatar_url !== undefined
            ? parsed.data.avatar_url
            : auth.assistant.avatar_url,
        updated_at: new Date(),
      })
      .where(eq(assistants.id, auth.assistant.id))
      .returning();

    await auditService.record({
      entity_type: 'assistant',
      entity_id: auth.assistant.id,
      action: 'UPDATE_MY_PROFILE',
      performed_by: auth.assistant.nim,
    });

    return c.json(
      {
        user: {
          ...updated,
          jabatan: {
            id: auth.jabatan.id,
            name: auth.jabatan.name,
          },
        },
      },
      200
    );
  });

  const UpdateMyAvatarInputSchema = z.object({
    avatar_url: z.string().trim().min(1).nullable(),
  });

  router.patch('/avatar', async (c) => {
    const auth = c.get('auth');
    const body = await c.req.json().catch(() => null);
    const parsed = UpdateMyAvatarInputSchema.safeParse(body);

    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'URL avatar tidak valid',
        },
        400
      );
    }

    const [updated] = await db
      .update(assistants)
      .set({
        avatar_url: parsed.data.avatar_url,
        updated_at: new Date(),
      })
      .where(eq(assistants.id, auth.assistant.id))
      .returning();

    await auditService.record({
      entity_type: 'assistant',
      entity_id: auth.assistant.id,
      action: 'UPDATE_MY_AVATAR',
      performed_by: auth.assistant.nim,
    });

    return c.json(
      {
        user: {
          ...updated,
          jabatan: {
            id: auth.jabatan.id,
            name: auth.jabatan.name,
          },
        },
      },
      200
    );
  });

  router.patch('/password', async (c) => {
    const auth = c.get('auth');
    const body = await c.req.json().catch(() => null);
    const parsed = UpdateMyPasswordInputSchema.safeParse(body);

    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Input ubah password tidak valid',
        },
        400
      );
    }

    const currentMatches = await bcrypt.compare(
      parsed.data.current_password,
      auth.assistant.password_hash
    );

    if (!currentMatches) {
      return c.json(
        {
          error: 'INVALID_CURRENT_PASSWORD',
          message: 'Password lama tidak sesuai',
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

    const newHash = await bcrypt.hash(parsed.data.new_password, 10);
    await db
      .update(assistants)
      .set({
        password_hash: newHash,
        updated_at: new Date(),
      })
      .where(eq(assistants.id, auth.assistant.id));

    await auditService.record({
      entity_type: 'assistant',
      entity_id: auth.assistant.id,
      action: 'UPDATE_MY_PASSWORD',
      performed_by: auth.assistant.nim,
    });

    return c.json({ status: 'ok' }, 200);
  });

  router.get(
    '/mcp-tokens',
    requireJabatanPermission('mcp.access', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const tokens = await mcpTokenService.listForAssistant(auth.assistant.id);
      return c.json({ tokens }, 200);
    }
  );

  router.post(
    '/mcp-tokens',
    requireJabatanPermission('mcp.access', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateMcpTokenInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Nama label token tidak valid',
          },
          400
        );
      }

      const result = await mcpTokenService.createForAssistant(
        auth.assistant.id,
        auth.assistant.nim,
        parsed.data.name
      );
      return c.json(result, 201);
    }
  );

  router.delete(
    '/mcp-tokens/:id',
    requireUuidParam('id'),
    requireJabatanPermission('mcp.access', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const tokenId = c.req.param('id');
      const outcome = await mcpTokenService.revokeForAssistant(
        tokenId,
        auth.assistant.id,
        auth.assistant.nim
      );

      if (outcome === 'not_found') {
        return c.json(
          { error: 'NOT_FOUND', message: 'Token MCP tidak ditemukan' },
          404
        );
      }
      if (outcome === 'forbidden') {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Anda tidak berhak mencabut token milik asisten lain',
          },
          403
        );
      }
      if (outcome === 'already_revoked') {
        return c.json(
          { error: 'ALREADY_REVOKED', message: 'Token MCP sudah dicabut' },
          409
        );
      }

      return c.json({ status: 'revoked' }, 200);
    }
  );

  return router;
}
