import {
  ALL_DIVISIONS_SENTINEL,
  CreateProkerSlotInputSchema,
  CreateProkerTaskInputSchema,
  DirectUpdateTaskStatusInputSchema,
  ProkerDivisionInputSchema,
  SetupProkerInputSchema,
  SubmitTaskProgressInputSchema,
  UpdateProkerInfoInputSchema,
  UpdateProkerStatusInputSchema,
  UpdateTaskDueDateInputSchema,
  UpsertProkerMemberInputSchema,
} from '@mobcomm/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPositions,
  labDivisions,
  prokerDivisions,
  prokerMembers,
  prokers,
  prokerTasks,
  taskStatusRequests,
} from '../db/schema.js';
import {
  ALL_DIVISIONS_BADGE,
  resolveProkerMemberAccess,
  type ProkerMemberAccess,
} from '../lib/proker-access.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';
import type { NotificationService } from '../services/notification.service.js';

export function createProkersRoutes(
  db: AppDatabase,
  notificationService?: NotificationService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  async function resolveMemberAccess(
    prokerId: string,
    leadAssistantId: string,
    auth: AuthenticatedContext,
    divisions?: ReadonlyArray<{ id: string }>
  ): Promise<ProkerMemberAccess> {
    const divs =
      divisions ??
      (await db
        .select({ id: prokerDivisions.id })
        .from(prokerDivisions)
        .where(eq(prokerDivisions.proker_id, prokerId)));
    return resolveProkerMemberAccess({
      db,
      prokerId,
      leadAssistantId,
      assistantId: auth.assistant.id,
      jabatanPermissions: auth.permissions,
      divisions: divs,
    });
  }

  function assertProkerMutable(c: { json: (body: unknown, status: 409) => Response }, status: string): Response | null {
    if (status === 'PAUSED') {
      return c.json(
        {
          error: 'PROKER_PAUSED',
          message: 'Proker sedang Paused (read-only)',
        },
        409
      );
    }
    if (status === 'SELESAI' || status === 'DIBATALKAN') {
      return c.json(
        {
          error: 'PROKER_READ_ONLY',
          message: `Proker berstatus ${status} bersifat arsip (read-only)`,
        },
        409
      );
    }
    return null;
  }

  function isDivisionRestrictedOutOfScope(
    access: ProkerMemberAccess,
    targetDivisionId: string | null
  ): boolean {
    return (
      access.kanbanAccess === 'MANAGE_DIVISION_TASKS' &&
      (!targetDivisionId ||
        access.member?.proker_division_id !== targetDivisionId)
    );
  }

  router.get('/', async (c) => {
    const statusFilter = (c.req.query('status') ?? '').trim().toUpperCase();

    const allProkers = await db
      .select()
      .from(prokers)
      .orderBy(desc(prokers.created_at));
    const allAssistants = await db.select().from(assistants);
    const allDivisions = await db.select().from(prokerDivisions);
    const allMembers = await db.select().from(prokerMembers);
    const allTasks = await db.select().from(prokerTasks);

    const assistantMap = new Map(
      allAssistants.map((a) => [
        a.id,
        { id: a.id, nim: a.nim, full_name: a.full_name ?? a.nim },
      ])
    );

    const list = allProkers
      .filter((p) => {
        if (statusFilter && statusFilter !== 'ALL' && p.status !== statusFilter) {
          return false;
        }
        return true;
      })
      .map((p) => {
        const divs = allDivisions.filter((d) => d.proker_id === p.id);
        const mems = allMembers.filter((m) => m.proker_id === p.id);
        const tasks = allTasks.filter(
          (t) => t.proker_id === p.id && !t.is_hidden
        );
        const doneCount = tasks.filter((t) => t.status === 'Done').length;

        return {
          ...p,
          lead_assistant: assistantMap.get(p.lead_assistant_id) ?? {
            id: p.lead_assistant_id,
            nim: '—',
            full_name: '—',
          },
          divisions: divs,
          member_count: mems.length,
          member_previews: mems.slice(0, 3).map((m) => {
            const info = assistantMap.get(m.assistant_id);
            return {
              id: m.assistant_id,
              full_name: info?.full_name ?? 'Asisten',
            };
          }),
          task_summary: {
            total: tasks.length,
            done: doneCount,
          },
        };
      });

    return c.json({ prokers: list }, 200);
  });

  // 15Q: Manager provides Proker slot & appoints Ketua Pelaksana
  router.post(
    '/slots',
    requireJabatanPermission('proker.manager', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateProkerSlotInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input penyediaan proker tidak valid',
          },
          400
        );
      }

      const leadRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.id, parsed.data.lead_assistant_id));

      if (!leadRows[0]) {
        return c.json(
          {
            error: 'INVALID_LEAD',
            message: 'Asisten Ketua Pelaksana tidak ditemukan',
          },
          400
        );
      }

      const [created] = await db
        .insert(prokers)
        .values({
          name: parsed.data.name,
          status: 'PERLU_DILENGKAPI',
          lead_assistant_id: parsed.data.lead_assistant_id,
          created_by: auth.assistant.id,
        })
        .returning();

      if (!created) {
        return c.json(
          { error: 'INTERNAL_ERROR', message: 'Gagal membuat slot proker' },
          500
        );
      }

      await db.insert(prokerMembers).values({
        proker_id: created.id,
        assistant_id: parsed.data.lead_assistant_id,
        proker_role: 'Penanggung Jawab',
        proker_division_id: null,
      });

      await auditService.record({
        entity_type: 'proker',
        entity_id: created.id,
        action: 'CREATE_PROKER_SLOT',
        performed_by: auth.assistant.nim,
        details: {
          name: created.name,
          lead_assistant_id: created.lead_assistant_id,
        },
      });

      if (notificationService) {
        await notificationService.dispatchToAssistantIds({
          eventKey: 'proker.lead_assigned',
          assistantIds: [created.lead_assistant_id],
          title: 'Ditunjuk Sebagai Ketua Pelaksana',
          body: `Anda ditunjuk sebagai Ketua Pelaksana untuk proker "${created.name}". Silakan lengkapi detail dan panitia.`,
          actionUrl: '/proker',
          entityType: 'proker',
          entityId: created.id,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json({ proker: created }, 201);
    }
  );

  // 15C-A / 15C-B: Ketua Pelaksana completes setup
  router.patch('/:id/setup', async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    if (proker.lead_assistant_id !== auth.assistant.id) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message:
            'Hanya Ketua Pelaksana yang ditunjuk yang dapat melengkapi setup awal proker ini',
        },
        403
      );
    }

    if (proker.status !== 'PERLU_DILENGKAPI') {
      return c.json(
        {
          error: 'INVALID_STATE',
          message:
            'Setup awal proker hanya dapat dilakukan saat status PERLU_DILENGKAPI',
        },
        409
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = SetupProkerInputSchema.safeParse(body);

    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ??
            'Data kelengkapan proker tidak valid',
        },
        400
      );
    }

    const { updatedProker, insertedDivisions } = await db.transaction(
      async (tx) => {
        const [updated] = await tx
          .update(prokers)
          .set({
            name: parsed.data.name,
            description: parsed.data.description ?? null,
            cover_image_url: parsed.data.cover_image_url ?? null,
            start_date: parsed.data.start_date,
            end_date: parsed.data.end_date,
            status: 'BERJALAN',
          })
          .where(eq(prokers.id, prokerId))
          .returning();

        await tx
          .delete(prokerDivisions)
          .where(eq(prokerDivisions.proker_id, prokerId));

        const divs = [];
        for (const div of parsed.data.divisions) {
          const [createdDiv] = await tx
            .insert(prokerDivisions)
            .values({
              proker_id: prokerId,
              name: div.name,
              color: div.color,
            })
            .returning();
          if (createdDiv) {
            divs.push(createdDiv);
          }
        }

        // Ensure lead assistant is Penanggung Jawab without division
        await tx
          .insert(prokerMembers)
          .values({
            proker_id: prokerId,
            assistant_id: proker.lead_assistant_id,
            proker_role: 'Penanggung Jawab',
            proker_division_id: null,
          })
          .onConflictDoUpdate({
            target: [prokerMembers.proker_id, prokerMembers.assistant_id],
            set: {
              proker_role: 'Penanggung Jawab',
              proker_division_id: null,
            },
          });

        // Add selected committee members by name only with initial status Belum Diatur (null role)
        for (const memberAssistantId of parsed.data.member_assistant_ids) {
          if (memberAssistantId === proker.lead_assistant_id) {
            continue;
          }
          await tx
            .insert(prokerMembers)
            .values({
              proker_id: prokerId,
              assistant_id: memberAssistantId,
              proker_role: null,
              proker_division_id: null,
            })
            .onConflictDoNothing({
              target: [prokerMembers.proker_id, prokerMembers.assistant_id],
            });
        }

        return { updatedProker: updated, insertedDivisions: divs };
      }
    );

    await auditService.record({
      entity_type: 'proker',
      entity_id: prokerId,
      action: 'SETUP_PROKER',
      performed_by: auth.assistant.nim,
      details: {
        divisions_count: insertedDivisions.length,
        members_count: parsed.data.member_assistant_ids.length + 1,
      },
    });

    if (notificationService && parsed.data.member_assistant_ids.length > 0) {
      await notificationService.dispatchForProker({
        eventKey: 'proker.member_assigned',
        prokerId,
        targetAssistantIdsOnly: parsed.data.member_assistant_ids,
        title: `Ditambahkan ke Panitia · ${updatedProker?.name ?? proker.name}`,
        body: `Anda terdaftar sebagai panitia pada proker "${updatedProker?.name ?? proker.name}".`,
        actionUrl: `/proker/${prokerId}/panitia`,
        entityType: 'proker',
        entityId: prokerId,
        actorAssistantId: auth.assistant.id,
      });
    }

    return c.json(
      {
        proker: updatedProker,
        divisions: insertedDivisions,
      },
      200
    );
  });

  // Least-privilege assistant directory for Proker Manager & Panitia management (BUG-010, M12)
  router.get('/candidates', async (c) => {
    const auth = c.get('auth');
    const masterAsistenLevel = auth.permissions['master.asisten'];
    const canViaJabatan =
      auth.permissions['proker.manager'] === 'ALLOWED' ||
      masterAsistenLevel === 'CRUD';

    let allowed = canViaJabatan;
    if (!allowed) {
      const leadMatch = await db
        .select({ id: prokers.id })
        .from(prokers)
        .where(eq(prokers.lead_assistant_id, auth.assistant.id));
      if (leadMatch.length > 0) {
        allowed = true;
      }
    }

    if (!allowed) {
      const memberRows = await db
        .select({
          proker_id: prokerMembers.proker_id,
          lead_assistant_id: prokers.lead_assistant_id,
        })
        .from(prokerMembers)
        .innerJoin(prokers, eq(prokerMembers.proker_id, prokers.id))
        .where(eq(prokerMembers.assistant_id, auth.assistant.id));

      for (const m of memberRows) {
        const access = await resolveMemberAccess(
          m.proker_id,
          m.lead_assistant_id,
          auth,
          []
        );
        if (access.canAddPanitia || access.canManagePanitia) {
          allowed = true;
          break;
        }
      }
    }

    if (!allowed) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message:
            'Tidak memiliki izin melihat daftar kandidat panitia program kerja',
        },
        403
      );
    }

    const rows = await db
      .select({
        id: assistants.id,
        nim: assistants.nim,
        full_name: assistants.full_name,
        jabatan_id: jabatanPositions.id,
        jabatan_name: jabatanPositions.name,
        division_id: labDivisions.id,
        division_name: labDivisions.name,
      })
      .from(assistants)
      .innerJoin(
        jabatanPositions,
        eq(assistants.jabatan_id, jabatanPositions.id)
      )
      .leftJoin(labDivisions, eq(assistants.division_id, labDivisions.id))
      .where(eq(assistants.status, 'Aktif'))
      .orderBy(asc(assistants.nim));

    return c.json(
      {
        assistants: rows.map((r) => ({
          id: r.id,
          nim: r.nim,
          full_name: r.full_name,
          jabatan: {
            id: r.jabatan_id,
            name: r.jabatan_name,
          },
          division: r.division_id
            ? { id: r.division_id, name: r.division_name ?? '' }
            : null,
        })),
      },
      200
    );
  });

  // Get Proker full detail (Kanban, Panitia, Progress per Divisi, Calendar tasks, Settings)
  router.use('/:id/*', requireUuidParam('id'));

  router.get('/:id', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const divisions = await db
      .select()
      .from(prokerDivisions)
      .where(eq(prokerDivisions.proker_id, prokerId))
      .orderBy(asc(prokerDivisions.name));

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth,
      divisions
    );

    if (
      !access.member &&
      !access.isOversightNonMember &&
      proker.lead_assistant_id !== auth.assistant.id
    ) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Anda bukan anggota panitia atau pengawas program kerja ini',
        },
        403
      );
    }

    const divisionMap = new Map(divisions.map((d) => [d.id, d]));

    const allAssistants = await db.select().from(assistants);
    const assistantMap = new Map(
      allAssistants.map((a) => [
        a.id,
        {
          id: a.id,
          nim: a.nim,
          full_name: a.full_name ?? a.nim,
          whatsapp_number: a.whatsapp_number ?? null,
        },
      ])
    );

    const rawMembers = access.canViewPanitia
      ? await db
          .select()
          .from(prokerMembers)
          .where(eq(prokerMembers.proker_id, prokerId))
      : [];

    const members = rawMembers.map((m) => ({
      id: m.id,
      proker_id: m.proker_id,
      assistant_id: m.assistant_id,
      full_name: assistantMap.get(m.assistant_id)?.full_name ?? 'Unknown',
      whatsapp_number: assistantMap.get(m.assistant_id)?.whatsapp_number ?? null,
      proker_role: m.proker_role,
      display_role: m.proker_role ?? 'Belum Diatur',
      proker_division_id: m.proker_division_id,
      division: m.proker_division_id
        ? (divisionMap.get(m.proker_division_id) ?? null)
        : null,
    }));

    const rawTasks = await db
      .select()
      .from(prokerTasks)
      .where(eq(prokerTasks.proker_id, prokerId))
      .orderBy(asc(prokerTasks.created_at));

    const rawRequests = await db
      .select()
      .from(taskStatusRequests)
      .orderBy(desc(taskStatusRequests.created_at));

    const canSeeHiddenTask = (task: typeof rawTasks[number]): boolean => {
      if (!task.is_hidden) return true;
      if (task.is_all_divisions) return access.canManageAllDivisionsTask;
      return (
        access.canHideOrDeleteTask &&
        (access.canViewAllDivisionsKanban ||
          task.target_division_id === access.member?.proker_division_id)
      );
    };

    const mapTaskDto = (task: typeof rawTasks[number]) => {
      const taskReqs = rawRequests
        .filter((r) => r.task_id === task.id)
        .map((r) => ({
          ...r,
          requester_name:
            assistantMap.get(r.requested_by)?.full_name ?? 'Asisten',
          reviewer_name: r.reviewed_by
            ? (assistantMap.get(r.reviewed_by)?.full_name ?? null)
            : null,
        }));

      return {
        ...task,
        division: task.is_all_divisions
          ? ALL_DIVISIONS_BADGE
          : task.target_division_id
            ? (divisionMap.get(task.target_division_id) ?? null)
            : null,
        creator_name:
          assistantMap.get(task.created_by)?.full_name ?? 'Asisten',
        status_requests: taskReqs,
      };
    };

    const userDivisionId = access.member?.proker_division_id ?? null;

    const visibleTasks = !access.canViewKanban
      ? []
      : rawTasks
          .filter((task) => {
            if (!canSeeHiddenTask(task)) return false;
            if (!access.canViewAllDivisionsKanban) {
              if (task.is_all_divisions) return true;
              if (!userDivisionId || task.target_division_id !== userDivisionId) {
                return false;
              }
            }
            return true;
          })
          .map(mapTaskDto);

    const calendarTasks = !access.canViewCalendar
      ? []
      : rawTasks
          .filter((task) => {
            if (task.is_hidden) return false;
            if (!access.canViewAllDivisionsCalendar) {
              if (task.is_all_divisions) return true;
              if (!userDivisionId || task.target_division_id !== userDivisionId) {
                return false;
              }
            }
            return true;
          })
          .map(mapTaskDto);

    const pendingTaskIdSet = new Set(
      rawRequests
        .filter((r) => r.approval_status === 'PENDING')
        .map((r) => r.task_id)
    );

    const visibleProgressDivisions = !access.canViewProgress
      ? []
      : access.canViewAllDivisionsProgress
        ? divisions
        : divisions.filter((div) => div.id === userDivisionId);

    const progressByDivision = visibleProgressDivisions.map((div) => {
      const divTasks = rawTasks.filter(
        (t) => !t.is_all_divisions && t.target_division_id === div.id && !t.is_hidden
      );
      const doneTasks = divTasks.filter((t) => t.status === 'Done');
      const divMembers = members.filter(
        (m) => m.proker_division_id === div.id
      );
      const divLead =
        divMembers.find((m) => m.proker_role === 'Kepala Divisi') ??
        divMembers[0] ??
        null;
      const pendingProgressCount = divTasks.filter((t) =>
        pendingTaskIdSet.has(t.id)
      ).length;

      return {
        division: div,
        is_all_divisions: false,
        total_tasks: divTasks.length,
        done_tasks: doneTasks.length,
        percentage:
          divTasks.length > 0
            ? Math.round((doneTasks.length / divTasks.length) * 100)
            : 0,
        member_count: divMembers.length,
        lead_name: divLead?.full_name ?? null,
        pending_progress_count: pendingProgressCount,
        tasks: divTasks.map((t) => ({
          ...t,
          division: div,
          creator_name:
            assistantMap.get(t.created_by)?.full_name ?? 'Asisten',
          status_requests: rawRequests
            .filter((r) => r.task_id === t.id)
            .map((r) => ({
              ...r,
              requester_name:
                assistantMap.get(r.requested_by)?.full_name ?? 'Asisten',
              reviewer_name: r.reviewed_by
                ? (assistantMap.get(r.reviewed_by)?.full_name ?? null)
                : null,
            })),
        })),
      };
    });

    if (access.canViewProgress) {
      const allDivTasks = rawTasks.filter(
        (t) => t.is_all_divisions && !t.is_hidden
      );
      if (allDivTasks.length > 0) {
        const doneAllDiv = allDivTasks.filter((t) => t.status === 'Done');
        const pendingAllDivCount = allDivTasks.filter((t) =>
          pendingTaskIdSet.has(t.id)
        ).length;
        progressByDivision.unshift({
          division: { ...ALL_DIVISIONS_BADGE, proker_id: prokerId },
          is_all_divisions: true,
          total_tasks: allDivTasks.length,
          done_tasks: doneAllDiv.length,
          percentage: Math.round((doneAllDiv.length / allDivTasks.length) * 100),
          member_count: members.length,
          lead_name: 'Lintas Divisi (Semua Panitia)',
          pending_progress_count: pendingAllDivCount,
          tasks: allDivTasks.map((t) => ({
            ...t,
            division: { ...ALL_DIVISIONS_BADGE, proker_id: prokerId },
            creator_name:
              assistantMap.get(t.created_by)?.full_name ?? 'Asisten',
            status_requests: rawRequests
              .filter((r) => r.task_id === t.id)
              .map((r) => ({
                ...r,
                requester_name:
                  assistantMap.get(r.requested_by)?.full_name ?? 'Asisten',
                reviewer_name: r.reviewed_by
                  ? (assistantMap.get(r.reviewed_by)?.full_name ?? null)
                  : null,
              })),
          })),
        });
      }
    }

    return c.json(
      {
        proker: {
          ...proker,
          lead_assistant: assistantMap.get(proker.lead_assistant_id) ?? {
            id: proker.lead_assistant_id,
            nim: '—',
            full_name: '—',
          },
        },
        divisions,
        members,
        tasks: visibleTasks,
        calendar_tasks: calendarTasks,
        progress_by_division: progressByDivision,
        current_member_access: {
          proker_role: access.effectiveDisplayRole,
          proker_division_id: access.member?.proker_division_id ?? null,
          can_view_panitia: access.canViewPanitia,
          can_manage_panitia: access.canManagePanitia,
          can_add_panitia: access.canAddPanitia,
          can_view_kanban: access.canViewKanban,
          can_view_all_divisions_kanban: access.canViewAllDivisionsKanban,
          can_view_all_divisions: access.canViewAllDivisionsKanban,
          can_create_task: access.canCreateTask,
          allowed_task_division_ids: access.allowedTaskDivisionIds,
          can_direct_change_status: access.canDirectChangeStatus,
          can_approve_progress: access.canApproveProgress,
          can_hide_or_delete_task: access.canHideOrDeleteTask,
          can_submit_progress: access.canSubmitProgress,
          can_create_all_divisions_task: access.canCreateAllDivisionsTask,
          can_manage_all_divisions_task: access.canManageAllDivisionsTask,
          can_submit_all_divisions_task: access.canSubmitAllDivisionsTask,
          can_view_progress: access.canViewProgress,
          can_view_all_divisions_progress: access.canViewAllDivisionsProgress,
          can_manage_progress: access.canManageProgress,
          can_view_calendar: access.canViewCalendar,
          can_view_all_divisions_calendar: access.canViewAllDivisionsCalendar,
          can_manage_calendar: access.canManageCalendar,
          can_view_settings: access.canViewSettings,
          can_manage_settings: access.canManageSettings,
        },
      },
      200
    );
  });

  // 15P: Add division with badge color
  router.post('/:id/divisions', async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.canManagePanitia && !access.canManageSettings) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengelola divisi proker',
        },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = ProkerDivisionInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Input divisi tidak valid',
        },
        400
      );
    }

    const [created] = await db
      .insert(prokerDivisions)
      .values({
        proker_id: prokerId,
        name: parsed.data.name,
        color: parsed.data.color,
      })
      .returning();

    return c.json({ division: created }, 201);
  });

  // 10C / 15M: Add or update committee member Role Proker & Division
  router.post('/:id/members', async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );

    const body = await c.req.json().catch(() => null);
    const parsed = UpsertProkerMemberInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ??
            'Input kepanitiaan proker tidak valid',
        },
        400
      );
    }

    const existingMemberRows = await db
      .select({ id: prokerMembers.id })
      .from(prokerMembers)
      .where(
        and(
          eq(prokerMembers.proker_id, prokerId),
          eq(prokerMembers.assistant_id, parsed.data.assistant_id)
        )
      );
    const isExistingMember = Boolean(existingMemberRows[0]);

    if (isExistingMember && !access.canManagePanitia) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengubah role atau divisi panitia proker',
        },
        403
      );
    }
    if (!isExistingMember && !access.canAddPanitia) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Role Proker Anda tidak memiliki izin menambah panitia baru',
        },
        403
      );
    }

    const normalizedDivisionId =
      parsed.data.proker_role === 'Kepala Divisi' ||
      parsed.data.proker_role === 'Staff Divisi'
        ? (parsed.data.proker_division_id ?? null)
        : null;

    if (normalizedDivisionId) {
      const divRows = await db
        .select()
        .from(prokerDivisions)
        .where(
          and(
            eq(prokerDivisions.id, normalizedDivisionId),
            eq(prokerDivisions.proker_id, prokerId)
          )
        );
      if (!divRows[0]) {
        return c.json(
          {
            error: 'INVALID_DIVISION',
            message: 'Divisi proker tidak ditemukan',
          },
          400
        );
      }
    }

    const [upserted] = await db
      .insert(prokerMembers)
      .values({
        proker_id: prokerId,
        assistant_id: parsed.data.assistant_id,
        proker_role: parsed.data.proker_role,
        proker_division_id: normalizedDivisionId,
      })
      .onConflictDoUpdate({
        target: [prokerMembers.proker_id, prokerMembers.assistant_id],
        set: {
          proker_role: parsed.data.proker_role,
          proker_division_id: normalizedDivisionId,
        },
      })
      .returning();

    await auditService.record({
      entity_type: 'proker_member',
      entity_id: upserted?.id ?? prokerId,
      action: 'UPSERT_PROKER_MEMBER',
      performed_by: auth.assistant.nim,
      details: {
        proker_id: prokerId,
        assistant_id: parsed.data.assistant_id,
        proker_role: parsed.data.proker_role,
        proker_division_id: normalizedDivisionId,
      },
    });

    if (notificationService) {
      await notificationService.dispatchForProker({
        eventKey: 'proker.member_assigned',
        prokerId,
        targetAssistantIdsOnly: [parsed.data.assistant_id],
        title: `Kepanitiaan Proker · ${proker.name}`,
        body: parsed.data.proker_role
          ? `Role Anda di "${proker.name}" diatur menjadi ${parsed.data.proker_role}.`
          : `Anda ditambahkan ke kepanitiaan "${proker.name}".`,
        actionUrl: `/proker/${prokerId}/panitia`,
        entityType: 'proker_member',
        entityId: upserted?.id ?? prokerId,
        actorAssistantId: auth.assistant.id,
      });
    }

    return c.json({ member: upserted }, 200);
  });

  // 15N: Remove committee member
  router.delete('/:id/members/:memberId', requireUuidParam('memberId'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');
    const memberId = c.req.param('memberId');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.canManagePanitia) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengeluarkan panitia proker',
        },
        403
      );
    }

    const memberRows = await db
      .select()
      .from(prokerMembers)
      .where(
        and(
          eq(prokerMembers.id, memberId),
          eq(prokerMembers.proker_id, prokerId)
        )
      );
    const targetMember = memberRows[0];

    if (!targetMember) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Anggota panitia tidak ditemukan' },
        404
      );
    }

    if (targetMember.assistant_id === proker.lead_assistant_id) {
      return c.json(
        {
          error: 'CANNOT_REMOVE_LEAD',
          message: 'Ketua Pelaksana (Penanggung Jawab) tidak dapat dikeluarkan',
        },
        409
      );
    }

    await db.delete(prokerMembers).where(eq(prokerMembers.id, memberId));

    await auditService.record({
      entity_type: 'proker_member',
      entity_id: memberId,
      action: 'REMOVE_PROKER_MEMBER',
      performed_by: auth.assistant.nim,
      details: {
        proker_id: prokerId,
        removed_assistant_id: targetMember.assistant_id,
      },
    });

    return c.json({ status: 'removed' }, 200);
  });

  // 15K: Create Kanban Task (strictly assigned to Division)
  router.post('/:id/tasks', async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.canCreateTask) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Role Proker Anda tidak memiliki izin menambah task baru',
        },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = CreateProkerTaskInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Input task Kanban tidak valid',
        },
        400
      );
    }

    const isAllDivisions =
      parsed.data.is_all_divisions === true ||
      parsed.data.target_division_id === ALL_DIVISIONS_SENTINEL;

    let resolvedTargetDivisionId: string | null = null;

    if (isAllDivisions) {
      if (!access.canCreateAllDivisionsTask) {
        return c.json(
          {
            error: 'FORBIDDEN_DIVISION',
            message:
              'Role Proker Anda tidak memiliki izin membuat jobdesk Semua Divisi',
          },
          403
        );
      }
    } else {
      const targetDivId = parsed.data.target_division_id;
      if (!targetDivId || targetDivId === ALL_DIVISIONS_SENTINEL) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message: 'Divisi tujuan tugas wajib dipilih',
          },
          400
        );
      }

      const divRows = await db
        .select()
        .from(prokerDivisions)
        .where(
          and(
            eq(prokerDivisions.id, targetDivId),
            eq(prokerDivisions.proker_id, prokerId)
          )
        );

      if (!divRows[0]) {
        return c.json(
          {
            error: 'INVALID_DIVISION',
            message: 'Divisi tujuan tugas tidak terdaftar pada proker ini',
          },
          400
        );
      }

      if (isDivisionRestrictedOutOfScope(access, targetDivId)) {
        return c.json(
          {
            error: 'FORBIDDEN_DIVISION',
            message:
              'Kepala Divisi hanya dapat menambah task untuk divisinya sendiri',
          },
          403
        );
      }
      resolvedTargetDivisionId = targetDivId;
    }

    const [created] = await db
      .insert(prokerTasks)
      .values({
        proker_id: prokerId,
        title: parsed.data.title,
        target_division_id: resolvedTargetDivisionId,
        is_all_divisions: isAllDivisions,
        description: parsed.data.description ?? null,
        image_urls: parsed.data.image_urls ?? [],
        external_links: parsed.data.external_links ?? [],
        due_date: parsed.data.due_date ?? null,
        status: parsed.data.status ?? 'Pending',
        is_hidden: false,
        created_by: auth.assistant.id,
      })
      .returning();

    await auditService.record({
      entity_type: 'proker_task',
      entity_id: created?.id ?? prokerId,
      action: 'CREATE_PROKER_TASK',
      performed_by: auth.assistant.nim,
      details: {
        proker_id: prokerId,
        title: parsed.data.title,
        is_all_divisions: isAllDivisions,
        target_division_id: resolvedTargetDivisionId,
      },
    });

    if (notificationService && created) {
      await notificationService.dispatchForProker({
        eventKey: 'proker.task_created',
        prokerId,
        targetDivisionId: resolvedTargetDivisionId,
        isAllDivisions,
        requireKanbanVisible: true,
        title: `Task Baru · ${proker.name}`,
        body: `Tugas "${created.title}" ditambahkan.`,
        actionUrl: `/proker/${prokerId}`,
        entityType: 'proker_task',
        entityId: created.id,
        actorAssistantId: auth.assistant.id,
      });
    }

    return c.json({ task: created }, 201);
  });

  // Direct status update (only for roles with direct status change permission)
  router.patch('/:id/tasks/:taskId/status', requireUuidParam('taskId'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');
    const taskId = c.req.param('taskId');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );

    const body = await c.req.json().catch(() => null);
    const parsed = DirectUpdateTaskStatusInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'Status task tidak valid',
        },
        400
      );
    }

    const existingRows = await db
      .select()
      .from(prokerTasks)
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      );
    const existingTask = existingRows[0];

    if (!existingTask) {
      return c.json({ error: 'NOT_FOUND', message: 'Task tidak ditemukan' }, 404);
    }

    if (existingTask.is_all_divisions) {
      if (!access.canManageAllDivisionsTask) {
        return c.json(
          {
            error: 'APPROVAL_REQUIRED',
            message:
              'Role Proker Anda tidak memiliki izin mengubah status task Semua Divisi secara langsung',
          },
          403
        );
      }
    } else {
      const canDirectOrProgressAcc =
        access.canDirectChangeStatus ||
        (access.canManageProgress && parsed.data.status === 'Done');
      if (!canDirectOrProgressAcc) {
        return c.json(
          {
            error: 'APPROVAL_REQUIRED',
            message:
              'Role Proker Anda wajib mengajukan perubahan status melalui formulir progres approval',
          },
          403
        );
      }
      if (
        isDivisionRestrictedOutOfScope(access, existingTask.target_division_id) ||
        (!access.canDirectChangeStatus &&
          !access.canViewAllDivisionsProgress &&
          access.member?.proker_division_id !== existingTask.target_division_id)
      ) {
        return c.json(
          {
            error: 'FORBIDDEN_DIVISION',
            message:
              'Kepala Divisi hanya dapat mengubah status task divisinya sendiri',
          },
          403
        );
      }
    }

    const [updated] = await db
      .update(prokerTasks)
      .set({
        status: parsed.data.status,
        updated_at: new Date(),
      })
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      )
      .returning();

    await auditService.record({
      entity_type: 'proker_task',
      entity_id: taskId,
      action: 'DIRECT_UPDATE_TASK_STATUS',
      performed_by: auth.assistant.nim,
      details: { status: parsed.data.status },
    });

    return c.json({ task: updated }, 200);
  });

  // 15B-A / 15B-B: Submit Task Progress Request (2-tab modal: Deskripsi Progres & Lampiran)
  router.post('/:id/tasks/:taskId/progress-requests', requireUuidParam('taskId'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');
    const taskId = c.req.param('taskId');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.effectiveDisplayRole) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Hanya panitia aktif proker yang dapat mengajukan progres task',
        },
        403
      );
    }

    const taskRows = await db
      .select()
      .from(prokerTasks)
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      );
    const task = taskRows[0];

    if (!task) {
      return c.json({ error: 'NOT_FOUND', message: 'Task tidak ditemukan' }, 404);
    }

    if (task.is_all_divisions) {
      if (!access.canSubmitAllDivisionsTask) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Jobdesk Semua Divisi bersifat View Only (Reminder) untuk Role Proker Anda',
          },
          403
        );
      }
    } else {
      if (!access.canSubmitProgress) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Role Proker Anda hanya memiliki akses Lihat Saja (View Only) pada Kanban',
          },
          403
        );
      }
      if (
        !access.canViewAllDivisionsKanban &&
        access.member?.proker_division_id !== task.target_division_id
      ) {
        return c.json(
          {
            error: 'FORBIDDEN_DIVISION',
            message:
              'Anda hanya dapat mengajukan progres untuk task divisi Anda sendiri',
          },
          403
        );
      }
    }

    const body = await c.req.json().catch(() => null);
    const parsed = SubmitTaskProgressInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ??
            'Deskripsi progres wajib diisi',
        },
        400
      );
    }

    const [createdReq] = await db
      .insert(taskStatusRequests)
      .values({
        task_id: taskId,
        requested_by: auth.assistant.id,
        target_status: parsed.data.target_status,
        progress_description: parsed.data.progress_description,
        image_urls: parsed.data.image_urls ?? [],
        external_links: parsed.data.external_links ?? [],
        approval_status: 'PENDING',
      })
      .returning();

    await auditService.record({
      entity_type: 'task_status_request',
      entity_id: createdReq?.id ?? taskId,
      action: 'SUBMIT_TASK_PROGRESS',
      performed_by: auth.assistant.nim,
      details: {
        task_id: taskId,
        target_status: parsed.data.target_status,
      },
    });

    if (notificationService && createdReq) {
      await notificationService.dispatchForProker({
        eventKey: 'proker.progress_submitted',
        prokerId,
        targetDivisionId: task.target_division_id,
        isAllDivisions: task.is_all_divisions,
        requireApproveProgressPermission: true,
        title: `Pengajuan ACC Progres · ${proker.name}`,
        body: `Task "${task.title}" diajukan ke status ${parsed.data.target_status}.`,
        actionUrl: `/proker/${prokerId}`,
        entityType: 'task_status_request',
        entityId: createdReq.id,
        actorAssistantId: auth.assistant.id,
      });
    }

    return c.json({ status_request: createdReq }, 201);
  });

  // Approve progress request (ACC ke Done / target_status)
  router.post('/:id/progress-requests/:requestId/approve', requireUuidParam('requestId'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');
    const requestId = c.req.param('requestId');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );

    const reqRows = await db
      .select({
        statusReq: taskStatusRequests,
        task: prokerTasks,
      })
      .from(taskStatusRequests)
      .innerJoin(prokerTasks, eq(taskStatusRequests.task_id, prokerTasks.id))
      .where(
        and(
          eq(taskStatusRequests.id, requestId),
          eq(prokerTasks.proker_id, prokerId)
        )
      );
    const matched = reqRows[0];

    if (!matched) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Pengajuan progres tidak ditemukan' },
        404
      );
    }

    const { statusReq, task: foundTask } = matched;

    if (foundTask.is_all_divisions) {
      if (!access.canManageAllDivisionsTask) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Role Proker Anda tidak memiliki izin memberikan ACC pada task Semua Divisi',
          },
          403
        );
      }
    } else {
      if (!access.canApproveProgress && !access.canManageProgress) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Role Proker Anda tidak memiliki izin memberikan ACC progres task',
          },
          403
        );
      }
      if (isDivisionRestrictedOutOfScope(access, foundTask.target_division_id)) {
        return c.json(
          {
            error: 'FORBIDDEN_DIVISION',
            message:
              'Kepala Divisi hanya dapat menyetujui progres task divisinya sendiri',
          },
          403
        );
      }
    }

    if (statusReq.approval_status !== 'PENDING') {
      return c.json(
        {
          error: 'ALREADY_PROCESSED',
          message: 'Pengajuan progres ini sudah diproses sebelumnya',
        },
        409
      );
    }

    const result = await db.transaction(async (tx) => {
      const [claimedReq] = await tx
        .update(taskStatusRequests)
        .set({
          approval_status: 'APPROVED',
          reviewed_by: auth.assistant.id,
          reviewed_at: new Date(),
        })
        .where(
          and(
            eq(taskStatusRequests.id, requestId),
            eq(taskStatusRequests.approval_status, 'PENDING')
          )
        )
        .returning();

      if (!claimedReq) {
        return null;
      }

      const [claimedTask] = await tx
        .update(prokerTasks)
        .set({
          status: statusReq.target_status,
          updated_at: new Date(),
        })
        .where(
          and(
            eq(prokerTasks.id, statusReq.task_id),
            eq(prokerTasks.proker_id, prokerId)
          )
        )
        .returning();

      return { updatedReq: claimedReq, updatedTask: claimedTask };
    });

    if (!result) {
      return c.json(
        {
          error: 'ALREADY_PROCESSED',
          message: 'Pengajuan progres ini sudah diproses oleh approver lain',
        },
        409
      );
    }

    const { updatedReq, updatedTask } = result;

    await auditService.record({
      entity_type: 'task_status_request',
      entity_id: requestId,
      action: 'APPROVE_TASK_PROGRESS',
      performed_by: auth.assistant.nim,
      details: {
        task_id: statusReq.task_id,
        new_status: statusReq.target_status,
      },
    });

    if (notificationService && updatedTask) {
      await notificationService.dispatchForProker({
        eventKey: 'proker.progress_reviewed',
        prokerId,
        targetDivisionId: foundTask.target_division_id,
        isAllDivisions: foundTask.is_all_divisions,
        requireKanbanVisible: true,
        title: `Progres Task Di-ACC · ${proker.name}`,
        body: `Task "${foundTask.title}" disetujui menjadi ${statusReq.target_status}.`,
        actionUrl: `/proker/${prokerId}`,
        entityType: 'task_status_request',
        entityId: requestId,
        actorAssistantId: auth.assistant.id,
      });
    }

    return c.json(
      {
        status_request: updatedReq,
        task: updatedTask,
      },
      200
    );
  });

  // Hide / Unhide task (15G)
  router.patch('/:id/tasks/:taskId/hide', requireUuidParam('taskId'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');
    const taskId = c.req.param('taskId');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );

    const existing = await db
      .select()
      .from(prokerTasks)
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      );

    if (!existing[0]) {
      return c.json({ error: 'NOT_FOUND', message: 'Task tidak ditemukan' }, 404);
    }

    if (existing[0].is_all_divisions) {
      if (!access.canManageAllDivisionsTask) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Tidak memiliki izin menyembunyikan task Semua Divisi',
          },
          403
        );
      }
    } else {
      if (!access.canHideOrDeleteTask) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Tidak memiliki izin menyembunyikan task',
          },
          403
        );
      }
      if (isDivisionRestrictedOutOfScope(access, existing[0].target_division_id)) {
        return c.json(
          {
            error: 'FORBIDDEN_DIVISION',
            message:
              'Kepala Divisi hanya dapat menyembunyikan task divisinya sendiri',
          },
          403
        );
      }
    }

    const body = (await c.req.json().catch(() => null)) as {
      is_hidden?: boolean;
    } | null;
    const nextHidden =
      typeof body?.is_hidden === 'boolean'
        ? body.is_hidden
        : !existing[0].is_hidden;

    const [updated] = await db
      .update(prokerTasks)
      .set({
        is_hidden: nextHidden,
        updated_at: new Date(),
      })
      .where(eq(prokerTasks.id, taskId))
      .returning();

    return c.json({ task: updated }, 200);
  });

  // 15L: Delete Kanban Task
  router.delete('/:id/tasks/:taskId', requireUuidParam('taskId'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');
    const taskId = c.req.param('taskId');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );

    const existing = await db
      .select()
      .from(prokerTasks)
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      );

    if (!existing[0]) {
      return c.json({ error: 'NOT_FOUND', message: 'Task tidak ditemukan' }, 404);
    }

    if (existing[0].is_all_divisions) {
      if (!access.canManageAllDivisionsTask) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Tidak memiliki izin menghapus task Semua Divisi',
          },
          403
        );
      }
    } else {
      if (!access.canHideOrDeleteTask) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Tidak memiliki izin menghapus task',
          },
          403
        );
      }
      if (isDivisionRestrictedOutOfScope(access, existing[0].target_division_id)) {
        return c.json(
          {
            error: 'FORBIDDEN_DIVISION',
            message:
              'Kepala Divisi hanya dapat menghapus task divisinya sendiri',
          },
          403
        );
      }
    }

    await db
      .delete(prokerTasks)
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      );

    await auditService.record({
      entity_type: 'proker_task',
      entity_id: taskId,
      action: 'DELETE_PROKER_TASK',
      performed_by: auth.assistant.nim,
      details: {
        proker_id: prokerId,
        title: existing[0].title,
      },
    });

    return c.json({ status: 'deleted' }, 200);
  });

  // 10E: Calendar Proker — Update task due date (requires proker.calendar.manage = MANAGE)
  router.patch('/:id/tasks/:taskId/due-date', requireUuidParam('taskId'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');
    const taskId = c.req.param('taskId');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const lockResp = assertProkerMutable(c, proker.status);
    if (lockResp) return lockResp;

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.canManageCalendar) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message:
            'Role Proker Anda tidak memiliki izin mengelola jadwal tenggat pada Calendar Proker',
        },
        403
      );
    }

    const existing = await db
      .select()
      .from(prokerTasks)
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      );
    if (!existing[0]) {
      return c.json({ error: 'NOT_FOUND', message: 'Task tidak ditemukan' }, 404);
    }

    if (existing[0].is_all_divisions) {
      if (!access.canManageAllDivisionsTask) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message:
              'Tidak memiliki izin mengubah tenggat task Semua Divisi',
          },
          403
        );
      }
    } else if (
      !access.canViewAllDivisionsCalendar &&
      access.member?.proker_division_id !== existing[0].target_division_id
    ) {
      return c.json(
        {
          error: 'FORBIDDEN_DIVISION',
          message:
            'Anda hanya dapat mengubah jadwal task divisi Anda sendiri',
        },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = UpdateTaskDueDateInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Format tanggal tenggat tidak valid',
        },
        400
      );
    }

    const [updated] = await db
      .update(prokerTasks)
      .set({
        due_date: parsed.data.due_date,
        updated_at: new Date(),
      })
      .where(
        and(eq(prokerTasks.id, taskId), eq(prokerTasks.proker_id, prokerId))
      )
      .returning();

    await auditService.record({
      entity_type: 'proker_task',
      entity_id: taskId,
      action: 'UPDATE_PROKER_TASK_DUE_DATE',
      performed_by: auth.assistant.nim,
      details: {
        proker_id: prokerId,
        due_date: parsed.data.due_date,
      },
    });

    return c.json({ task: updated }, 200);
  });

  // 10F-A: Settings — Update Proker Info
  router.patch('/:id/settings/info', async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.canManageSettings) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengubah pengaturan proker',
        },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = UpdateProkerInfoInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message:
            parsed.error.issues[0]?.message ?? 'Informasi proker tidak valid',
        },
        400
      );
    }

    const [updated] = await db
      .update(prokers)
      .set({
        name: parsed.data.name,
        description: parsed.data.description ?? proker.description,
        cover_image_url:
          parsed.data.cover_image_url !== undefined
            ? parsed.data.cover_image_url
            : proker.cover_image_url,
        start_date: parsed.data.start_date ?? proker.start_date,
        end_date: parsed.data.end_date ?? proker.end_date,
      })
      .where(eq(prokers.id, prokerId))
      .returning();

    return c.json({ proker: updated }, 200);
  });

  // 10F-B: Settings — Update Proker Status (BERJALAN | PAUSED | SELESAI | DIBATALKAN)
  router.patch('/:id/settings/status', async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.canManageSettings) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin mengubah status proker',
        },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = UpdateProkerStatusInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'Status proker tidak valid',
        },
        400
      );
    }

    const [updated] = await db
      .update(prokers)
      .set({
        status: parsed.data.status,
        paused_at: parsed.data.status === 'PAUSED' ? new Date() : null,
      })
      .where(eq(prokers.id, prokerId))
      .returning();

    await auditService.record({
      entity_type: 'proker',
      entity_id: prokerId,
      action: 'UPDATE_PROKER_STATUS',
      performed_by: auth.assistant.nim,
      details: { status: parsed.data.status },
    });

    if (notificationService && updated) {
      await notificationService.dispatchForProker({
        eventKey: 'proker.status_changed',
        prokerId,
        title: `Status Proker Berubah · ${updated.name}`,
        body: `Status proker "${updated.name}" diubah menjadi ${parsed.data.status}.`,
        actionUrl: `/proker/${prokerId}`,
        entityType: 'proker',
        entityId: prokerId,
        actorAssistantId: auth.assistant.id,
      });
    }

    return c.json({ proker: updated }, 200);
  });

  // 15O: Delete Proker Permanen
  router.delete('/:id', requireUuidParam('id'), async (c) => {
    const auth = c.get('auth');
    const prokerId = c.req.param('id');

    const prokerRows = await db
      .select()
      .from(prokers)
      .where(eq(prokers.id, prokerId));
    const proker = prokerRows[0];

    if (!proker) {
      return c.json(
        { error: 'NOT_FOUND', message: 'Program kerja tidak ditemukan' },
        404
      );
    }

    const access = await resolveMemberAccess(
      prokerId,
      proker.lead_assistant_id,
      auth
    );
    if (!access.canManageSettings) {
      return c.json(
        {
          error: 'FORBIDDEN',
          message: 'Tidak memiliki izin menghapus program kerja',
        },
        403
      );
    }

    await db.delete(prokers).where(eq(prokers.id, prokerId));

    await auditService.record({
      entity_type: 'proker',
      entity_id: prokerId,
      action: 'DELETE_PROKER',
      performed_by: auth.assistant.nim,
      details: { deleted_name: proker.name },
    });

    return c.json({ status: 'deleted' }, 200);
  });

  return router;
}
