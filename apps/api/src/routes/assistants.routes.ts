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
  labDivisions,
  sessions,
} from '../db/schema.js';
import {
  grantsPrivilegesAboveActor,
  isProtectedAdminJabatan,
} from '../lib/jabatan-security.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { sortAssistantsByHierarchy } from '../services/assistant-sort.js';
import { AuditLogService } from '../services/audit.service.js';
import type { NotificationService } from '../services/notification.service.js';
import { omitAssistantSensitiveFields } from './profile.routes.js';

export function createAssistantsRoutes(
  db: AppDatabase,
  notificationService?: NotificationService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get(
    '/',
    requireJabatanPermission('master.asisten', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const auth = c.get('auth');
      const search = (c.req.query('search') ?? '').trim().toLowerCase();
      const jabatanId = (c.req.query('jabatan_id') ?? '').trim();
      const divisionId = (c.req.query('division_id') ?? '').trim();
      const statusFilter = (c.req.query('status') ?? '').trim();
      const canViewAdmin = auth.permissions['master.asisten_admin'] === 'ALLOWED';
      const includeAdmin =
        (c.req.query('include_admin') ?? '').trim().toLowerCase() === 'true';
      const showAdmin = canViewAdmin && includeAdmin;

      const rows = await db
        .select({
          assistant: assistants,
          jabatan: jabatanPositions,
          division: labDivisions,
        })
        .from(assistants)
        .innerJoin(
          jabatanPositions,
          eq(assistants.jabatan_id, jabatanPositions.id)
        )
        .leftJoin(labDivisions, eq(assistants.division_id, labDivisions.id))
        .orderBy(asc(assistants.nim));

      const filtered = rows
        .map(({ assistant, jabatan, division }) => ({
          id: assistant.id,
          nim: assistant.nim,
          full_name: assistant.full_name,
          nickname: assistant.nickname,
          assistant_code: assistant.assistant_code,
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
            category: jabatan.category,
            sort_order: jabatan.sort_order,
            exclude_from_count: jabatan.exclude_from_count,
          },
          division_id: division?.id ?? null,
          division: division
            ? {
                id: division.id,
                name: division.name,
                sort_order: division.sort_order,
              }
            : null,
          created_at: assistant.created_at,
        }))
        .filter((item) => {
          if (!showAdmin && item.jabatan.exclude_from_count) {
            return false;
          }
          if (jabatanId && jabatanId !== 'ALL' && item.jabatan_id !== jabatanId) {
            return false;
          }
          if (divisionId && divisionId !== 'ALL') {
            if (divisionId === 'NONE') {
              if (item.division_id !== null) return false;
            } else if (item.division_id !== divisionId) {
              return false;
            }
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
              item.assistant_code ?? '',
              item.prodi ?? '',
              item.jabatan.name,
              item.division?.name ?? '',
            ]
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(search)) {
              return false;
            }
          }
          return true;
        });

      const sorted = sortAssistantsByHierarchy(filtered);

      return c.json({ assistants: sorted }, 200);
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

      const jabatanRow = jabatanRows[0];
      if (!jabatanRow) {
        return c.json(
          {
            error: 'INVALID_JABATAN',
            message: 'Jabatan default tidak ditemukan',
          },
          400
        );
      }

      if (
        !isProtectedAdminJabatan(auth.jabatan) &&
        (isProtectedAdminJabatan(jabatanRow) ||
          (await grantsPrivilegesAboveActor(db, jabatanRow.id, auth.permissions)))
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Tidak diizinkan mengimport akun dengan jabatan Admin atau hak akses lebih tinggi',
          },
          403
        );
      }

      let resolvedDivisionId: string | null = null;
      if (jabatanRow.category !== 'INTI' && parsed.data.division_id) {
        const divisionRows = await db
          .select()
          .from(labDivisions)
          .where(eq(labDivisions.id, parsed.data.division_id));
        if (!divisionRows[0]) {
          return c.json(
            {
              error: 'INVALID_DIVISION',
              message: 'Divisi default tidak ditemukan',
            },
            400
          );
        }
        resolvedDivisionId = divisionRows[0].id;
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

      const imported: Array<{
        id: string;
        nim: string;
        jabatan_id: string;
        division_id: string | null;
      }> = [];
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
            division_id: resolvedDivisionId,
            status: 'Aktif',
            profile_completed: false,
          })
          .returning();

        if (created) {
          imported.push({
            id: created.id,
            nim: created.nim,
            jabatan_id: created.jabatan_id,
            division_id: created.division_id ?? null,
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
          division_id: resolvedDivisionId,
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
    requireUuidParam('id'),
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

      const targetJabatan = jabatanRow[0];
      if (!targetJabatan) {
        return c.json(
          { error: 'INVALID_JABATAN', message: 'Jabatan tidak ditemukan' },
          400
        );
      }

      const [currentTargetJabatan] = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, existing[0].jabatan_id));

      if (
        !isProtectedAdminJabatan(auth.jabatan) &&
        (isProtectedAdminJabatan(currentTargetJabatan) ||
          isProtectedAdminJabatan(targetJabatan) ||
          (targetId === auth.assistant.id &&
            parsed.data.jabatan_id !== existing[0].jabatan_id) ||
          (await grantsPrivilegesAboveActor(db, targetJabatan.id, auth.permissions)))
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Tidak diizinkan mengubah jabatan sendiri atau menetapkan jabatan dengan hak akses lebih tinggi',
          },
          403
        );
      }

      let resolvedDivisionId: string | null = null;
      if (targetJabatan.category !== 'INTI') {
        if (!parsed.data.division_id) {
          return c.json(
            {
              error: 'DIVISION_REQUIRED',
              message:
                'Divisi wajib dipilih untuk jabatan Kepala Divisi atau Staff Divisi',
            },
            400
          );
        }
        const divisionRows = await db
          .select()
          .from(labDivisions)
          .where(eq(labDivisions.id, parsed.data.division_id));
        if (!divisionRows[0]) {
          return c.json(
            { error: 'INVALID_DIVISION', message: 'Divisi tidak ditemukan' },
            400
          );
        }
        resolvedDivisionId = divisionRows[0].id;
      }

      const [updated] = await db
        .update(assistants)
        .set({
          jabatan_id: parsed.data.jabatan_id,
          division_id: resolvedDivisionId,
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
          division_id: resolvedDivisionId,
          status: parsed.data.status,
        },
      });

      if (
        notificationService &&
        updated &&
        updated.status === 'Aktif' &&
        (existing[0].jabatan_id !== parsed.data.jabatan_id ||
          existing[0].division_id !== resolvedDivisionId)
      ) {
        await notificationService.dispatchToAssistantIds({
          eventKey: 'account.jabatan_changed',
          assistantIds: [targetId],
          title: 'Perubahan Jabatan / Divisi Akun',
          body: `Kepengurusan akun Anda diperbarui menjadi ${targetJabatan.name}.`,
          actionUrl: '/profil',
          entityType: 'assistant',
          entityId: targetId,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json(
        { assistant: updated ? omitAssistantSensitiveFields(updated) : null },
        200
      );
    }
  );

  router.delete(
    '/:id',
    requireUuidParam('id'),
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

      const [targetJabatan] = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, existing[0].jabatan_id));

      if (
        isProtectedAdminJabatan(targetJabatan) &&
        !isProtectedAdminJabatan(auth.jabatan)
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Hanya Admin sistem yang dapat menghapus akun Admin',
          },
          403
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
