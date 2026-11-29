import {
  BulkImportNimInputSchema,
  UpdateAssistantManagementInputSchema,
} from '@mobcomm/shared';
import bcrypt from 'bcryptjs';
import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPositions,
  sessions,
} from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { AuditLogService } from '../services/audit.service.js';

export function createAssistantsRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get(
    '/',
    requireJabatanPermission('master.asisten', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const search = (c.req.query('search') ?? '').trim().toLowerCase();
      const jabatanId = (c.req.query('jabatan_id') ?? '').trim();
      const statusFilter = (c.req.query('status') ?? '').trim();

      const rows = await db
        .select({
          assistant: assistants,
          jabatan: jabatanPositions,
        })
        .from(assistants)
        .innerJoin(
          jabatanPositions,
          eq(assistants.jabatan_id, jabatanPositions.id)
        )
        .orderBy(asc(assistants.nim));

      const filtered = rows
        .map(({ assistant, jabatan }) => ({
          id: assistant.id,
          nim: assistant.nim,
          full_name: assistant.full_name,
          nickname: assistant.nickname,
          birth_date: assistant.birth_date,
          avatar_url: assistant.avatar_url,
          prodi: assistant.prodi,
          angkatan: assistant.angkatan,
          whatsapp_number: assistant.whatsapp_number,
          instagram: assistant.instagram,
          status: assistant.status,
          profile_completed: assistant.profile_completed,
          display_status: assistant.profile_completed
            ? assistant.status
            : 'Onboarding',
          jabatan_id: jabatan.id,
          jabatan: {
            id: jabatan.id,
            name: jabatan.name,
          },
          created_at: assistant.created_at,
        }))
        .filter((item) => {
          if (jabatanId && jabatanId !== 'ALL' && item.jabatan_id !== jabatanId) {
            return false;
          }
          if (statusFilter && statusFilter !== 'ALL') {
            if (statusFilter === 'Onboarding') {
              if (item.profile_completed) return false;
            } else if (item.status !== statusFilter) {
              return false;
            }
          }
          if (search) {
            const haystack = [
              item.nim,
              item.full_name ?? '',
              item.prodi ?? '',
              item.jabatan.name,
            ]
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(search)) {
              return false;
            }
          }
          return true;
        });

      return c.json({ assistants: filtered }, 200);
    }
  );

  router.get(
    '/template',
    requireJabatanPermission('master.asisten', ['CRUD']),
    (c) => {
      const csv = 'NIM\n1101220001\n1101220002\n1101220003\n';
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition':
          'attachment; filename="template-import-nim-mobcomm.csv"',
      });
    }
  );

  router.post(
    '/import',
    requireJabatanPermission('master.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = BulkImportNimInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input import NIM tidak valid',
          },
          400
        );
      }

      const jabatanRows = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, parsed.data.jabatan_id));

      if (!jabatanRows[0]) {
        return c.json(
          {
            error: 'INVALID_JABATAN',
            message: 'Jabatan default tidak ditemukan',
          },
          400
        );
      }

      const uniqueNims = Array.from(
        new Set(
          parsed.data.nims
            .map((n) => n.trim())
            .filter((n) => n.length >= 4 && /^\d+$/.test(n))
        )
      );

      if (uniqueNims.length === 0) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message: 'Tidak ada NIM numerik valid untuk diimport',
          },
          400
        );
      }

      const existingRows = await db.select().from(assistants);
      const existingNimSet = new Set(existingRows.map((r) => r.nim));

      const imported: Array<{ id: string; nim: string; jabatan_id: string }> = [];
      const skippedNims: string[] = [];

      for (const nim of uniqueNims) {
        if (existingNimSet.has(nim)) {
          skippedNims.push(nim);
          continue;
        }

        const passwordHash = await bcrypt.hash(nim, 10);
        const [created] = await db
          .insert(assistants)
          .values({
            nim,
            password_hash: passwordHash,
            jabatan_id: parsed.data.jabatan_id,
            status: 'Aktif',
            profile_completed: false,
          })
          .returning();

        if (created) {
          imported.push({
            id: created.id,
            nim: created.nim,
            jabatan_id: created.jabatan_id,
          });
        }
      }

      await auditService.record({
        entity_type: 'assistant',
        entity_id: 'bulk-import',
        action: 'IMPORT_NIM_BULK',
        performed_by: auth.assistant.nim,
        details: {
          jabatan_id: parsed.data.jabatan_id,
          imported_count: imported.length,
          skipped_count: skippedNims.length,
        },
      });

      return c.json(
        {
          imported_count: imported.length,
          skipped_nims: skippedNims,
          imported,
        },
        201
      );
    }
  );

  router.patch(
    '/:id',
    requireJabatanPermission('master.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const targetId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateAssistantManagementInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input kelola asisten tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(assistants)
        .where(eq(assistants.id, targetId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Akun asisten tidak ditemukan' },
          404
        );
      }

      const jabatanRow = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, parsed.data.jabatan_id));

      if (!jabatanRow[0]) {
        return c.json(
          { error: 'INVALID_JABATAN', message: 'Jabatan tidak ditemukan' },
          400
        );
      }

      const [updated] = await db
        .update(assistants)
        .set({
          jabatan_id: parsed.data.jabatan_id,
          status: parsed.data.status,
          updated_at: new Date(),
        })
        .where(eq(assistants.id, targetId))
        .returning();

      if (parsed.data.status !== 'Aktif') {
        await db
          .update(sessions)
          .set({ revoked_at: new Date() })
          .where(eq(sessions.assistant_id, targetId));
      }

      await auditService.record({
        entity_type: 'assistant',
        entity_id: targetId,
        action: 'UPDATE_ASSISTANT_MANAGEMENT',
        performed_by: auth.assistant.nim,
        details: {
          jabatan_id: parsed.data.jabatan_id,
          status: parsed.data.status,
        },
      });

      return c.json({ assistant: updated }, 200);
    }
  );

  router.delete(
    '/:id',
    requireJabatanPermission('master.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const targetId = c.req.param('id');

      if (targetId === auth.assistant.id) {
        return c.json(
          {
            error: 'CANNOT_DELETE_SELF',
            message: 'Tidak dapat menghapus akun sendiri yang sedang aktif',
          },
          409
        );
      }

      const existing = await db
        .select()
        .from(assistants)
        .where(eq(assistants.id, targetId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Akun asisten tidak ditemukan' },
          404
        );
      }

      await db.delete(assistants).where(eq(assistants.id, targetId));

      await auditService.record({
        entity_type: 'assistant',
        entity_id: targetId,
        action: 'DELETE_ASSISTANT',
        performed_by: auth.assistant.nim,
        details: { deleted_nim: existing[0].nim },
      });

      return c.json({ status: 'deleted' }, 200);
    }
  );

  return router;
}
