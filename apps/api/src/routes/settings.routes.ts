import {
  CreateDivisionInputSchema,
  CreateJabatanInputSchema,
  JABATAN_RULE_ALLOWED_LEVELS,
  JABATAN_RULE_KEYS,
  MEETING_RULE_ALLOWED_LEVELS,
  NOTIFICATION_EVENT_CATALOG,
  PROKER_ROLES,
  PROKER_RULE_ALLOWED_LEVELS,
  ReorderItemsInputSchema,
  UpdateDivisionInputSchema,
  UpdateJabatanInputSchema,
  UpdateJabatanPermissionInputSchema,
  UpdateMeetingRolePermissionInputSchema,
  UpdateNotificationRolePoliciesInputSchema,
  UpdateProkerRolePermissionInputSchema,
} from '@mobcomm/shared';
import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  seedDefaultNotificationPoliciesForJabatan,
  type AppDatabase,
} from '../db/index.js';
import {
  agentTokens,
  assistants,
  jabatanPermissions,
  jabatanPositions,
  labDivisions,
  meetingRolePermissions,
  notificationRolePolicies,
  prokerRolePermissions,
} from '../db/schema.js';
import { isProtectedAdminJabatan } from '../lib/jabatan-security.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';
import { McpTokenService } from '../services/mcp-token.service.js';
import type { NotificationService } from '../services/notification.service.js';

function resolveFullOrderedIds(
  requestedIds: readonly string[],
  existingRows: ReadonlyArray<{ id: string }>
): { ok: true; orderedIds: string[] } | { ok: false; message: string } {
  const uniqueRequested = new Set(requestedIds);
  if (uniqueRequested.size !== requestedIds.length) {
    return { ok: false, message: 'Daftar urutan mengandung ID duplikat' };
  }
  const existingSet = new Set(existingRows.map((row) => row.id));
  for (const id of requestedIds) {
    if (!existingSet.has(id)) {
      return {
        ok: false,
        message: 'Terdapat ID yang tidak ditemukan pada daftar urutan',
      };
    }
  }
  const remaining = existingRows
    .map((row) => row.id)
    .filter((id) => !uniqueRequested.has(id));
  return { ok: true, orderedIds: [...requestedIds, ...remaining] };
}

export function createSettingsRoutes(
  db: AppDatabase,
  notificationService?: NotificationService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);
  const mcpTokenService = new McpTokenService(db);

  router.use('*', requireAuth(db));

  function canReadSettingsLookup(permissions: Record<string, string>): boolean {
    return (
      permissions['settings.access'] === 'ALLOWED' ||
      permissions['master.jabatan'] === 'CRUD' ||
      permissions['master.jabatan'] === 'VIEW_ONLY' ||
      permissions['master.asisten'] === 'CRUD' ||
      permissions['master.asisten'] === 'VIEW_ONLY' ||
      permissions['proker.manager'] === 'ALLOWED'
    );
  }

  router.get('/jabatan', async (c) => {
    const auth = c.get('auth');
    if (!canReadSettingsLookup(auth.permissions)) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin melihat daftar jabatan',
        },
        403
      );
    }

    const canSeeAdmin =
      isProtectedAdminJabatan(auth.jabatan) ||
      auth.permissions['master.asisten_admin'] === 'ALLOWED';
    const canSeeCounts =
      auth.permissions['settings.access'] === 'ALLOWED' ||
      auth.permissions['master.jabatan'] === 'CRUD' ||
      auth.permissions['master.jabatan'] === 'VIEW_ONLY';

    const positions = await db
      .select()
      .from(jabatanPositions)
      .orderBy(asc(jabatanPositions.sort_order), asc(jabatanPositions.created_at));

    const visiblePositions = canSeeAdmin
      ? positions
      : positions.filter((pos) => !isProtectedAdminJabatan(pos));

    const countMap = new Map<string, number>();
    if (canSeeCounts) {
      const allAssistants = await db.select().from(assistants);
      for (const a of allAssistants) {
        countMap.set(a.jabatan_id, (countMap.get(a.jabatan_id) ?? 0) + 1);
      }
    }

    return c.json(
      {
        jabatan: visiblePositions.map((pos) => ({
          ...pos,
          ...(canSeeCounts ? { assistant_count: countMap.get(pos.id) ?? 0 } : {}),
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

      const allPositions = await db
        .select()
        .from(jabatanPositions)
        .orderBy(asc(jabatanPositions.sort_order), asc(jabatanPositions.created_at));
      const nextSortOrder =
        allPositions.reduce((max, row) => Math.max(max, row.sort_order), 0) + 1;

      const [created] = await db
        .insert(jabatanPositions)
        .values({
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          category: parsed.data.category ?? 'INTI',
          sort_order: nextSortOrder,
          exclude_from_count: parsed.data.exclude_from_count ?? false,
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
          ruleKey === 'kas.pengajuan' ||
          ruleKey === 'mcp.access' ||
          ruleKey === 'absensi.scan' ||
          ruleKey === 'notifikasi.manage_self'
            ? 'ALLOWED'
            : ruleKey === 'draft.access'
              ? 'SCOPED'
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

      await seedDefaultNotificationPoliciesForJabatan(db, created.id);

      await auditService.record({
        entity_type: 'jabatan_position',
        entity_id: created.id,
        action: 'CREATE_JABATAN',
        performed_by: auth.assistant.nim,
        details: { name: created.name, category: created.category },
      });

      return c.json({ jabatan: { ...created, assistant_count: 0 } }, 201);
    }
  );

  router.put(
    '/jabatan/reorder',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = ReorderItemsInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Urutan jabatan tidak valid',
          },
          400
        );
      }

      const existingRows = await db
        .select()
        .from(jabatanPositions)
        .orderBy(asc(jabatanPositions.sort_order), asc(jabatanPositions.created_at));

      const resolved = resolveFullOrderedIds(
        parsed.data.ordered_ids,
        existingRows
      );
      if (!resolved.ok) {
        return c.json(
          { error: 'VALIDATION_ERROR', message: resolved.message },
          400
        );
      }

      await db.transaction(async (tx) => {
        for (let idx = 0; idx < resolved.orderedIds.length; idx++) {
          const id = resolved.orderedIds[idx]!;
          await tx
            .update(jabatanPositions)
            .set({ sort_order: idx + 1 })
            .where(eq(jabatanPositions.id, id));
        }
      });

      await auditService.record({
        entity_type: 'jabatan_position',
        entity_id: 'reorder',
        action: 'REORDER_JABATAN',
        performed_by: auth.assistant.nim,
        details: { ordered_ids: resolved.orderedIds },
      });

      const updated = await db
        .select()
        .from(jabatanPositions)
        .orderBy(asc(jabatanPositions.sort_order), asc(jabatanPositions.created_at));

      return c.json({ jabatan: updated }, 200);
    }
  );

  router.patch(
    '/jabatan/:id',
    requireUuidParam('id'),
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

      if (
        isProtectedAdminJabatan(existing[0]) &&
        !isProtectedAdminJabatan(auth.jabatan)
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Hanya Admin sistem yang dapat mengubah jabatan Admin',
          },
          403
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
          category: parsed.data.category ?? existing[0].category,
          exclude_from_count:
            parsed.data.exclude_from_count ?? existing[0].exclude_from_count,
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
    requireUuidParam('id'),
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

      if (
        isProtectedAdminJabatan(existing[0]) &&
        !isProtectedAdminJabatan(auth.jabatan)
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Hanya Admin sistem yang dapat mengubah jabatan Admin',
          },
          403
        );
      }

      if (existing[0].is_system) {
        return c.json(
          {
            error: 'SYSTEM_JABATAN_PROTECTED',
            message: 'Jabatan sistem tidak dapat dihapus',
          },
          409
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

  router.get('/divisions', async (c) => {
    const auth = c.get('auth');
    if (!canReadSettingsLookup(auth.permissions)) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin melihat daftar divisi',
        },
        403
      );
    }

    const canSeeCounts =
      auth.permissions['settings.access'] === 'ALLOWED' ||
      auth.permissions['master.jabatan'] === 'CRUD' ||
      auth.permissions['master.jabatan'] === 'VIEW_ONLY';

    const divisions = await db
      .select()
      .from(labDivisions)
      .orderBy(asc(labDivisions.sort_order), asc(labDivisions.created_at));

    const countMap = new Map<string, number>();
    if (canSeeCounts) {
      const allAssistants = await db.select().from(assistants);
      for (const a of allAssistants) {
        if (a.division_id) {
          countMap.set(a.division_id, (countMap.get(a.division_id) ?? 0) + 1);
        }
      }
    }

    return c.json(
      {
        divisions: divisions.map((div) => ({
          ...div,
          ...(canSeeCounts ? { assistant_count: countMap.get(div.id) ?? 0 } : {}),
        })),
      },
      200
    );
  });

  router.post(
    '/divisions',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateDivisionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Nama divisi tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(labDivisions)
        .where(eq(labDivisions.name, parsed.data.name));

      if (existing[0]) {
        return c.json(
          {
            error: 'DUPLICATE_DIVISION',
            message: 'Nama divisi sudah terdaftar',
          },
          409
        );
      }

      const allDivisions = await db
        .select()
        .from(labDivisions)
        .orderBy(asc(labDivisions.sort_order), asc(labDivisions.created_at));
      const nextSortOrder =
        allDivisions.reduce((max, row) => Math.max(max, row.sort_order), 0) + 1;

      const [created] = await db
        .insert(labDivisions)
        .values({
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          sort_order: nextSortOrder,
        })
        .returning();

      if (!created) {
        return c.json(
          { error: 'INTERNAL_ERROR', message: 'Gagal membuat divisi' },
          500
        );
      }

      await auditService.record({
        entity_type: 'lab_division',
        entity_id: created.id,
        action: 'CREATE_DIVISION',
        performed_by: auth.assistant.nim,
        details: { name: created.name },
      });

      return c.json({ division: { ...created, assistant_count: 0 } }, 201);
    }
  );

  router.put(
    '/divisions/reorder',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = ReorderItemsInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Urutan divisi tidak valid',
          },
          400
        );
      }

      const existingRows = await db
        .select()
        .from(labDivisions)
        .orderBy(asc(labDivisions.sort_order), asc(labDivisions.created_at));

      const resolved = resolveFullOrderedIds(
        parsed.data.ordered_ids,
        existingRows
      );
      if (!resolved.ok) {
        return c.json(
          { error: 'VALIDATION_ERROR', message: resolved.message },
          400
        );
      }

      await db.transaction(async (tx) => {
        for (let idx = 0; idx < resolved.orderedIds.length; idx++) {
          const id = resolved.orderedIds[idx]!;
          await tx
            .update(labDivisions)
            .set({ sort_order: idx + 1 })
            .where(eq(labDivisions.id, id));
        }
      });

      await auditService.record({
        entity_type: 'lab_division',
        entity_id: 'reorder',
        action: 'REORDER_DIVISIONS',
        performed_by: auth.assistant.nim,
        details: { ordered_ids: resolved.orderedIds },
      });

      const updated = await db
        .select()
        .from(labDivisions)
        .orderBy(asc(labDivisions.sort_order), asc(labDivisions.created_at));

      return c.json({ divisions: updated }, 200);
    }
  );

  router.patch(
    '/divisions/:id',
    requireUuidParam('id'),
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const divisionId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateDivisionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Nama divisi tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(labDivisions)
        .where(eq(labDivisions.id, divisionId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Divisi tidak ditemukan' },
          404
        );
      }

      const dupCheck = await db
        .select()
        .from(labDivisions)
        .where(eq(labDivisions.name, parsed.data.name));

      if (dupCheck[0] && dupCheck[0].id !== divisionId) {
        return c.json(
          {
            error: 'DUPLICATE_DIVISION',
            message: 'Nama divisi sudah digunakan',
          },
          409
        );
      }

      const [updated] = await db
        .update(labDivisions)
        .set({
          name: parsed.data.name,
          description: parsed.data.description ?? null,
        })
        .where(eq(labDivisions.id, divisionId))
        .returning();

      await auditService.record({
        entity_type: 'lab_division',
        entity_id: divisionId,
        action: 'UPDATE_DIVISION',
        performed_by: auth.assistant.nim,
        details: { name: parsed.data.name },
      });

      return c.json({ division: updated }, 200);
    }
  );

  router.delete(
    '/divisions/:id',
    requireUuidParam('id'),
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const divisionId = c.req.param('id');

      const existing = await db
        .select()
        .from(labDivisions)
        .where(eq(labDivisions.id, divisionId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Divisi tidak ditemukan' },
          404
        );
      }

      const usedByAssistants = await db
        .select()
        .from(assistants)
        .where(eq(assistants.division_id, divisionId));

      if (usedByAssistants.length > 0) {
        return c.json(
          {
            error: 'DIVISION_IN_USE',
            message: `Divisi sedang digunakan oleh ${usedByAssistants.length} asisten. Pindahkan divisi asisten terlebih dahulu sebelum menghapus.`,
          },
          409
        );
      }

      await db.delete(labDivisions).where(eq(labDivisions.id, divisionId));

      await auditService.record({
        entity_type: 'lab_division',
        entity_id: divisionId,
        action: 'DELETE_DIVISION',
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
        .orderBy(asc(jabatanPositions.sort_order), asc(jabatanPositions.created_at));
      const divisions = await db
        .select()
        .from(labDivisions)
        .orderBy(asc(labDivisions.sort_order), asc(labDivisions.created_at));
      const jabatanPerms = await db.select().from(jabatanPermissions);
      const prokerPerms = await db.select().from(prokerRolePermissions);
      const meetingPerms = await db.select().from(meetingRolePermissions);

      const allAssistants = await db.select().from(assistants);
      const countMap = new Map<string, number>();
      const divCountMap = new Map<string, number>();
      for (const a of allAssistants) {
        countMap.set(a.jabatan_id, (countMap.get(a.jabatan_id) ?? 0) + 1);
        if (a.division_id) {
          divCountMap.set(a.division_id, (divCountMap.get(a.division_id) ?? 0) + 1);
        }
      }

      return c.json(
        {
          jabatan_positions: positions.map((pos) => ({
            ...pos,
            assistant_count: countMap.get(pos.id) ?? 0,
          })),
          lab_divisions: divisions.map((div) => ({
            ...div,
            assistant_count: divCountMap.get(div.id) ?? 0,
          })),
          jabatan_permissions: jabatanPerms,
          proker_role_permissions: prokerPerms,
          meeting_role_permissions: meetingPerms,
        },
        200
      );
    }
  );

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

      const restrictedAllowedLevels =
        JABATAN_RULE_ALLOWED_LEVELS[parsed.data.rule_key];
      if (
        restrictedAllowedLevels &&
        !restrictedAllowedLevels.includes(parsed.data.access_level)
      ) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message: `Level akses ${parsed.data.access_level} tidak valid untuk aturan ${parsed.data.rule_key}`,
          },
          400
        );
      }

      const [targetJabatan] = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, parsed.data.jabatan_id));

      if (!targetJabatan) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Jabatan tidak ditemukan' },
          404
        );
      }

      if (
        isProtectedAdminJabatan(targetJabatan) &&
        !isProtectedAdminJabatan(auth.jabatan)
      ) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Hanya Admin sistem yang dapat mengubah izin jabatan Admin',
          },
          403
        );
      }

      if (
        isProtectedAdminJabatan(targetJabatan) &&
        ((parsed.data.rule_key === 'settings.access' &&
          parsed.data.access_level !== 'ALLOWED') ||
          (parsed.data.rule_key === 'notifikasi.settings' &&
            parsed.data.access_level !== 'ALLOWED') ||
          (parsed.data.rule_key === 'master.jabatan' &&
            parsed.data.access_level !== 'CRUD'))
      ) {
        return c.json(
          {
            error: 'ADMIN_LOCKOUT_PREVENTED',
            message: 'Tidak diizinkan mencabut akses inti jabatan Admin',
          },
          409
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

      const allowedLevels = PROKER_RULE_ALLOWED_LEVELS[parsed.data.rule_key];
      if (!allowedLevels.includes(parsed.data.access_level)) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message: `Level akses ${parsed.data.access_level} tidak valid untuk aturan ${parsed.data.rule_key}`,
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

  router.get(
    '/rbac/meeting-roles',
    requireJabatanPermission('settings.access', ['ALLOWED']),
    async (c) => {
      const permissions = await db.select().from(meetingRolePermissions);
      return c.json({ meeting_role_permissions: permissions }, 200);
    }
  );

  router.put(
    '/rbac/meeting-role',
    requireJabatanPermission('master.jabatan', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateMeetingRolePermissionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input perubahan izin peran rapat tidak valid',
          },
          400
        );
      }

      const allowedLevels = MEETING_RULE_ALLOWED_LEVELS[parsed.data.rule_key];
      if (!allowedLevels.includes(parsed.data.access_level)) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message: `Level akses ${parsed.data.access_level} tidak valid untuk aturan ${parsed.data.rule_key}`,
          },
          400
        );
      }

      const [upserted] = await db
        .insert(meetingRolePermissions)
        .values({
          meeting_role: parsed.data.meeting_role,
          rule_key: parsed.data.rule_key,
          access_level: parsed.data.access_level,
        })
        .onConflictDoUpdate({
          target: [
            meetingRolePermissions.meeting_role,
            meetingRolePermissions.rule_key,
          ],
          set: { access_level: parsed.data.access_level },
        })
        .returning();

      await auditService.record({
        entity_type: 'meeting_role_permission',
        entity_id: parsed.data.meeting_role,
        action: 'UPDATE_MEETING_ROLE_PERMISSION',
        performed_by: auth.assistant.nim,
        details: {
          rule_key: parsed.data.rule_key,
          access_level: parsed.data.access_level,
        },
      });

      return c.json({ permission: upserted }, 200);
    }
  );

  router.get(
    '/notifications/policies',
    requireJabatanPermission('notifikasi.settings', ['ALLOWED']),
    async (c) => {
      const [positions, policies] = await Promise.all([
        db
          .select()
          .from(jabatanPositions)
          .orderBy(asc(jabatanPositions.sort_order), asc(jabatanPositions.created_at)),
        db.select().from(notificationRolePolicies),
      ]);

      return c.json(
        {
          catalog: NOTIFICATION_EVENT_CATALOG,
          jabatan_positions: positions,
          proker_roles: PROKER_ROLES,
          policies,
        },
        200
      );
    }
  );

  router.put(
    '/notifications/policies',
    requireJabatanPermission('notifikasi.settings', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateNotificationRolePoliciesInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input perubahan policy notifikasi tidak valid',
          },
          400
        );
      }

      const catalogMap = new Map(
        NOTIFICATION_EVENT_CATALOG.map((item) => [item.key, item])
      );
      const positions = await db.select().from(jabatanPositions);
      const jabatanIds = new Set(positions.map((p) => p.id));
      const prokerRoleSet = new Set<string>(PROKER_ROLES);

      for (const item of parsed.data.policies) {
        const meta = catalogMap.get(item.event_key);
        if (!meta || meta.scopeType !== item.scope_type) {
          return c.json(
            {
              error: 'VALIDATION_ERROR',
              message: `Event ${item.event_key} tidak sesuai dengan scope ${item.scope_type}`,
            },
            400
          );
        }
        if (item.scope_type === 'JABATAN' && !jabatanIds.has(item.scope_key)) {
          return c.json(
            {
              error: 'NOT_FOUND',
              message: `Jabatan dengan ID ${item.scope_key} tidak ditemukan`,
            },
            404
          );
        }
        if (
          item.scope_type === 'PROKER_ROLE' &&
          !prokerRoleSet.has(item.scope_key)
        ) {
          return c.json(
            {
              error: 'VALIDATION_ERROR',
              message: `Role proker ${item.scope_key} tidak valid`,
            },
            400
          );
        }
      }

      const updatedRows = await db.transaction(async (tx) => {
        const rows = [];
        for (const item of parsed.data.policies) {
          const [upserted] = await tx
            .insert(notificationRolePolicies)
            .values({
              scope_type: item.scope_type,
              scope_key: item.scope_key,
              event_key: item.event_key,
              in_app_enabled: item.in_app_enabled,
              push_enabled: item.push_enabled,
              updated_at: new Date(),
            })
            .onConflictDoUpdate({
              target: [
                notificationRolePolicies.scope_type,
                notificationRolePolicies.scope_key,
                notificationRolePolicies.event_key,
              ],
              set: {
                in_app_enabled: item.in_app_enabled,
                push_enabled: item.push_enabled,
                updated_at: new Date(),
              },
            })
            .returning();
          if (upserted) {
            rows.push(upserted);
          }
        }
        return rows;
      });

      await auditService.record({
        entity_type: 'notification_role_policy',
        entity_id: 'bulk',
        action: 'UPDATE_NOTIFICATION_POLICIES',
        performed_by: auth.assistant.nim,
        details: { count: updatedRows.length },
      });

      return c.json({ policies: updatedRows }, 200);
    }
  );

  router.get(
    '/mcp-tokens',
    requireJabatanPermission('settings.integrasi', ['ALLOWED']),
    async (c) => {
      const tokens = await mcpTokenService.listAllForAdmin();
      return c.json({ tokens }, 200);
    }
  );

  router.delete(
    '/mcp-tokens/:id',
    requireUuidParam('id'),
    requireJabatanPermission('settings.integrasi', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const tokenId = c.req.param('id');
      const [targetToken] = await db
        .select({
          assistant_id: agentTokens.assistant_id,
          name: agentTokens.name,
        })
        .from(agentTokens)
        .where(eq(agentTokens.id, tokenId));

      const outcome = await mcpTokenService.revokeByAdmin(
        tokenId,
        auth.assistant.nim
      );

      if (outcome === 'not_found') {
        return c.json(
          { error: 'NOT_FOUND', message: 'Token MCP tidak ditemukan' },
          404
        );
      }
      if (outcome === 'already_revoked') {
        return c.json(
          { error: 'ALREADY_REVOKED', message: 'Token MCP sudah dicabut' },
          409
        );
      }

      if (notificationService && targetToken) {
        await notificationService.dispatchToAssistantIds({
          eventKey: 'account.mcp_token_revoked',
          assistantIds: [targetToken.assistant_id],
          title: 'Token MCP Dicabut Admin',
          body: `Token MCP "${targetToken.name}" telah dicabut oleh Admin.`,
          actionUrl: '/profil?tab=mcp',
          entityType: 'agent_token',
          entityId: tokenId,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json({ status: 'revoked' }, 200);
    }
  );

  return router;
}
