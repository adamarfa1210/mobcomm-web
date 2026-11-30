import {
  CreateJabatanInputSchema,
  JABATAN_RULE_KEYS,
  UpdateJabatanInputSchema,
  UpdateJabatanPermissionInputSchema,
  UpdateProkerRolePermissionInputSchema,
} from '@mobcomm/shared';
import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPermissions,
  jabatanPositions,
  prokerRolePermissions,
} from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { AuditLogService } from '../services/audit.service.js';

export function createSettingsRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get('/jabatan', async (c) => {
    const positions = await db
      .select()
      .from(jabatanPositions)
      .orderBy(asc(jabatanPositions.created_at));

    const allAssistants = await db.select().from(assistants);
    const countMap = new Map<string, number>();
    for (const a of allAssistants) {
      countMap.set(a.jabatan_id, (countMap.get(a.jabatan_id) ?? 0) + 1);
    }

    return c.json(
      {
        jabatan: positions.map((pos) => ({
          ...pos,
          assistant_count: countMap.get(pos.id) ?? 0,
        })),
      },
      200
    );
  });

  router.post(
    '/jabatan',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateJabatanInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Nama jabatan tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.name, parsed.data.name));

      if (existing[0]) {
        return c.json(
          {
            error: 'DUPLICATE_JABATAN',
            message: 'Nama jabatan sudah terdaftar',
          },
          409
        );
      }

      const [created] = await db
        .insert(jabatanPositions)
        .values({
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          is_system: false,
        })
        .returning();

      if (!created) {
        return c.json(
          { error: 'INTERNAL_ERROR', message: 'Gagal membuat jabatan' },
          500
        );
      }

      for (const ruleKey of JABATAN_RULE_KEYS) {
        const defaultAccess =
          ruleKey === 'kas.pengajuan'
            ? 'ALLOWED'
            : ruleKey === 'kalender.lab'
              ? 'VIEW_ONLY'
              : ruleKey === 'master.asisten' ||
                  ruleKey === 'master.jabatan' ||
                  ruleKey === 'kas.asisten' ||
                  ruleKey === 'settings.access'
                ? 'HIDDEN'
                : 'DENIED';

        await db.insert(jabatanPermissions).values({
          jabatan_id: created.id,
          rule_key: ruleKey,
          access_level: defaultAccess,
        });
      }

      await auditService.record({
        entity_type: 'jabatan_position',
        entity_id: created.id,
        action: 'CREATE_JABATAN',
        performed_by: auth.assistant.nim,
        details: { name: created.name },
      });

      return c.json({ jabatan: { ...created, assistant_count: 0 } }, 201);
    }
  );

  router.patch(
    '/jabatan/:id',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const jabatanId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateJabatanInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input jabatan tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, jabatanId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Jabatan tidak ditemukan' },
          404
        );
      }

      const duplicate = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.name, parsed.data.name));

      if (duplicate[0] && duplicate[0].id !== jabatanId) {
        return c.json(
          {
            error: 'DUPLICATE_JABATAN',
            message: 'Nama jabatan sudah digunakan oleh jabatan lain',
          },
          409
        );
      }

      const [updated] = await db
        .update(jabatanPositions)
        .set({
          name: parsed.data.name,
          description: parsed.data.description ?? null,
        })
        .where(eq(jabatanPositions.id, jabatanId))
        .returning();

      await auditService.record({
        entity_type: 'jabatan_position',
        entity_id: jabatanId,
        action: 'UPDATE_JABATAN',
        performed_by: auth.assistant.nim,
        details: { name: parsed.data.name },
      });

      return c.json({ jabatan: updated }, 200);
    }
  );

  router.delete(
    '/jabatan/:id',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const jabatanId = c.req.param('id');

      const existing = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, jabatanId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Jabatan tidak ditemukan' },
          404
        );
      }

      const usedByAssistants = await db
        .select()
        .from(assistants)
        .where(eq(assistants.jabatan_id, jabatanId));

      if (usedByAssistants.length > 0) {
        return c.json(
          {
            error: 'JABATAN_IN_USE',
            message: `Jabatan sedang digunakan oleh ${usedByAssistants.length} asisten. Pindahkan jabatan asisten terlebih dahulu sebelum menghapus.`,
          },
          409
        );
      }

      await db
        .delete(jabatanPositions)
        .where(eq(jabatanPositions.id, jabatanId));

      await auditService.record({
        entity_type: 'jabatan_position',
        entity_id: jabatanId,
        action: 'DELETE_JABATAN',
        performed_by: auth.assistant.nim,
        details: { deleted_name: existing[0].name },
      });

      return c.json({ status: 'deleted' }, 200);
    }
  );

  router.get(
    '/rbac',
    requireJabatanPermission('settings.access', ['ALLOWED']),
    async (c) => {
    const positions = await db
      .select()
      .from(jabatanPositions)
      .orderBy(asc(jabatanPositions.created_at));
    const jabatanPerms = await db.select().from(jabatanPermissions);
    const prokerPerms = await db.select().from(prokerRolePermissions);

    const allAssistants = await db.select().from(assistants);
    const countMap = new Map<string, number>();
    for (const a of allAssistants) {
      countMap.set(a.jabatan_id, (countMap.get(a.jabatan_id) ?? 0) + 1);
    }

    return c.json(
      {
        jabatan_positions: positions.map((pos) => ({
          ...pos,
          assistant_count: countMap.get(pos.id) ?? 0,
        })),
        jabatan_permissions: jabatanPerms,
        proker_role_permissions: prokerPerms,
      },
      200
    );
  });

  router.put(
    '/rbac/jabatan',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateJabatanPermissionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input perubahan izin jabatan tidak valid',
          },
          400
        );
      }

      const [upserted] = await db
        .insert(jabatanPermissions)
        .values({
          jabatan_id: parsed.data.jabatan_id,
          rule_key: parsed.data.rule_key,
          access_level: parsed.data.access_level,
        })
        .onConflictDoUpdate({
          target: [
            jabatanPermissions.jabatan_id,
            jabatanPermissions.rule_key,
          ],
          set: { access_level: parsed.data.access_level },
        })
        .returning();

      await auditService.record({
        entity_type: 'jabatan_permission',
        entity_id: parsed.data.jabatan_id,
        action: 'UPDATE_JABATAN_PERMISSION',
        performed_by: auth.assistant.nim,
        details: {
          rule_key: parsed.data.rule_key,
          access_level: parsed.data.access_level,
        },
      });

      return c.json({ permission: upserted }, 200);
    }
  );

  router.put(
    '/rbac/proker-role',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateProkerRolePermissionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input perubahan izin role proker tidak valid',
          },
          400
        );
      }

      const [upserted] = await db
        .insert(prokerRolePermissions)
        .values({
          proker_role: parsed.data.proker_role,
          rule_key: parsed.data.rule_key,
          access_level: parsed.data.access_level,
        })
        .onConflictDoUpdate({
          target: [
            prokerRolePermissions.proker_role,
            prokerRolePermissions.rule_key,
          ],
          set: { access_level: parsed.data.access_level },
        })
        .returning();

      await auditService.record({
        entity_type: 'proker_role_permission',
        entity_id: parsed.data.proker_role,
        action: 'UPDATE_PROKER_ROLE_PERMISSION',
        performed_by: auth.assistant.nim,
        details: {
          rule_key: parsed.data.rule_key,
          access_level: parsed.data.access_level,
        },
      });

      return c.json({ permission: upserted }, 200);
    }
  );

  return router;
}
