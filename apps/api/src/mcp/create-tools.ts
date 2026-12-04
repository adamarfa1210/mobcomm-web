import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  BulkImportNimInputSchema,
  CreateFinanceRequestInputSchema,
  CreateProkerTaskInputSchema,
  ProkerDivisionInputSchema,
  SubmitTaskProgressInputSchema,
  UpsertCalendarEventInputSchema,
  UpsertProkerMemberInputSchema,
} from '@mobcomm/shared';
import bcrypt from 'bcryptjs';
import { and, desc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  assistants,
  financeTransactions,
  jabatanPositions,
  labDivisions,
  newsArticles,
  prokerDivisions,
  prokerMembers,
  prokers,
  prokerTasks,
  taskStatusRequests,
} from '../db/schema.js';
import {
  DuesDomainError,
  validateKasAsistenRequest,
} from '../lib/finance-dues.js';
import {
  hasJabatanAccess,
  mcpToolError,
  mcpToolSuccess,
  recordMcpMutation,
  resolveProkerActorAccess,
  type McpActorContext,
} from './context.js';
import type { McpServerDeps } from './server.js';

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return `${base || 'berita'}-${crypto.randomUUID().slice(0, 6)}`;
}

export function registerMcpCreateTools(
  server: McpServer,
  actor: McpActorContext,
  deps: McpServerDeps
): void {
  const { db, calendarService, realtimeBus, notificationService } = deps;

  server.registerTool(
    'create_proker_task',
    {
      description:
        'Membuat task Kanban baru pada Program Kerja yang sedang BERJALAN (penugasan wajib ke target_division_id di proker_divisions). Memerlukan izin Role Proker buat task.',
      inputSchema: {
        proker_id: z.string().uuid(),
        title: z.string().trim().min(2),
        target_division_id: z.string().uuid(),
        description: z.string().trim().optional(),
        due_date: z.string().trim().optional(),
        external_links: z.array(z.string().url()).optional(),
      },
    },
    async ({
      proker_id,
      title,
      target_division_id,
      description,
      due_date,
      external_links,
    }) => {
      const [proker] = await db
        .select()
        .from(prokers)
        .where(eq(prokers.id, proker_id));

      if (!proker) {
        return mcpToolError('NOT_FOUND', 'Program kerja tidak ditemukan', 404);
      }

      if (
        proker.status === 'PAUSED' ||
        proker.status === 'DIBATALKAN' ||
        proker.status === 'PERLU_DILENGKAPI'
      ) {
        return mcpToolError(
          'PROKER_LOCKED',
          `Proker berstatus ${proker.status}; penambahan task tidak diizinkan`,
          409
        );
      }

      const access = await resolveProkerActorAccess(
        db,
        proker_id,
        proker.lead_assistant_id,
        actor
      );
      if (!access.canCreateTask) {
        return mcpToolError(
          'FORBIDDEN',
          'Role Proker Anda tidak memiliki izin menambah task baru',
          403
        );
      }

      const parsed = CreateProkerTaskInputSchema.safeParse({
        title,
        target_division_id,
        description,
        due_date,
        external_links,
        status: 'Pending',
      });
      if (!parsed.success) {
        return mcpToolError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Input task Kanban tidak valid',
          400
        );
      }

      const [division] = await db
        .select()
        .from(prokerDivisions)
        .where(
          and(
            eq(prokerDivisions.id, target_division_id),
            eq(prokerDivisions.proker_id, proker_id)
          )
        );
      if (!division) {
        return mcpToolError(
          'INVALID_DIVISION',
          'Divisi tujuan tugas tidak terdaftar pada proker ini',
          400
        );
      }

      if (
        access.kanbanAccess === 'MANAGE_DIVISION_TASKS' &&
        access.member?.proker_division_id !== target_division_id
      ) {
        return mcpToolError(
          'FORBIDDEN_DIVISION',
          'Kepala Divisi hanya dapat menambah task untuk divisinya sendiri',
          403
        );
      }

      const [created] = await db
        .insert(prokerTasks)
        .values({
          proker_id,
          title: parsed.data.title,
          target_division_id: division.id,
          is_all_divisions: false,
          description: parsed.data.description ?? null,
          image_urls: [],
          external_links: parsed.data.external_links ?? [],
          due_date: parsed.data.due_date ?? null,
          status: 'Pending',
          is_hidden: false,
          created_by: actor.assistant.id,
        })
        .returning();

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'proker_task',
        entityId: created?.id ?? proker_id,
        action: 'CREATE_PROKER_TASK',
        topics: ['prokers', 'dashboard'],
        details: {
          proker_id,
          title: parsed.data.title,
          target_division_id,
        },
      });

      if (notificationService && created) {
        await notificationService.dispatchForProker({
          eventKey: 'proker.task_created',
          prokerId: proker_id,
          targetDivisionId: division.id,
          isAllDivisions: false,
          requireKanbanVisible: true,
          title: `Task Baru · ${proker.name}`,
          body: `Tugas "${created.title}" ditambahkan.`,
          actionUrl: `/proker/${proker_id}`,
          entityType: 'proker_task',
          entityId: created.id,
          actorAssistantId: actor.assistant.id,
        });
      }

      return mcpToolSuccess({ task: created });
    }
  );

  server.registerTool(
    'submit_task_progress',
    {
      description:
        'Mengajukan permintaan perubahan status task Kanban (Pending Approval) sebagai panitia proker.',
      inputSchema: {
        proker_id: z.string().uuid(),
        task_id: z.string().uuid(),
        target_status: z.enum(['On Progress', 'Done']),
        progress_description: z.string().trim().min(3),
        external_links: z.array(z.string().url()).optional(),
      },
    },
    async ({
      proker_id,
      task_id,
      target_status,
      progress_description,
      external_links,
    }) => {
      const [proker] = await db
        .select()
        .from(prokers)
        .where(eq(prokers.id, proker_id));

      if (!proker) {
        return mcpToolError('NOT_FOUND', 'Program kerja tidak ditemukan', 404);
      }
      if (
        proker.status === 'PAUSED' ||
        proker.status === 'DIBATALKAN' ||
        proker.status === 'PERLU_DILENGKAPI'
      ) {
        return mcpToolError(
          'PROKER_LOCKED',
          `Proker berstatus ${proker.status}; pengajuan progres tidak dapat dikirim`,
          409
        );
      }

      const access = await resolveProkerActorAccess(
        db,
        proker_id,
        proker.lead_assistant_id,
        actor
      );
      if (!access.effectiveDisplayRole) {
        return mcpToolError(
          'FORBIDDEN',
          'Hanya panitia aktif proker yang dapat mengajukan progres task',
          403
        );
      }

      const [task] = await db
        .select()
        .from(prokerTasks)
        .where(
          and(eq(prokerTasks.id, task_id), eq(prokerTasks.proker_id, proker_id))
        );
      if (!task) {
        return mcpToolError('NOT_FOUND', 'Task tidak ditemukan', 404);
      }

      if (task.is_all_divisions) {
        if (!access.canSubmitAllDivisionsTask) {
          return mcpToolError(
            'FORBIDDEN',
            'Jobdesk Semua Divisi bersifat View Only (Reminder) untuk Role Proker Anda',
            403
          );
        }
      } else {
        if (!access.canSubmitProgress) {
          return mcpToolError(
            'FORBIDDEN',
            'Role Proker Anda hanya memiliki akses Lihat Saja (View Only) pada Kanban',
            403
          );
        }
        if (
          !access.canViewAllDivisions &&
          access.member?.proker_division_id !== task.target_division_id
        ) {
          return mcpToolError(
            'FORBIDDEN_DIVISION',
            'Anda hanya dapat mengajukan progres untuk task divisi Anda sendiri',
            403
          );
        }
      }

      const parsed = SubmitTaskProgressInputSchema.safeParse({
        target_status,
        progress_description,
        external_links,
      });
      if (!parsed.success) {
        return mcpToolError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Deskripsi progres wajib diisi',
          400
        );
      }

      const [createdReq] = await db
        .insert(taskStatusRequests)
        .values({
          task_id,
          requested_by: actor.assistant.id,
          target_status: parsed.data.target_status,
          progress_description: parsed.data.progress_description,
          image_urls: [],
          external_links: parsed.data.external_links ?? [],
          approval_status: 'PENDING',
        })
        .returning();

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'task_status_request',
        entityId: createdReq?.id ?? task_id,
        action: 'SUBMIT_TASK_PROGRESS',
        topics: ['prokers', 'dashboard'],
        details: {
          proker_id,
          task_id,
          target_status: parsed.data.target_status,
        },
      });

      if (notificationService && createdReq) {
        await notificationService.dispatchForProker({
          eventKey: 'proker.progress_submitted',
          prokerId: proker_id,
          targetDivisionId: task.target_division_id,
          isAllDivisions: task.is_all_divisions,
          requireApproveProgressPermission: true,
          title: `Pengajuan ACC Progres · ${proker.name}`,
          body: `Task "${task.title}" diajukan ke status ${parsed.data.target_status}.`,
          actionUrl: `/proker/${proker_id}`,
          entityType: 'task_status_request',
          entityId: createdReq.id,
          actorAssistantId: actor.assistant.id,
        });
      }

      return mcpToolSuccess({ progress_request: createdReq });
    }
  );

  server.registerTool(
    'create_finance_request',
    {
      description:
        'Membuat pengajuan kas/keuangan baru dengan status awal Pending (membutuhkan ACC Bendahara/Admin di web ERP). Memerlukan izin kas.pengajuan = ALLOWED.',
      inputSchema: {
        category: z.enum([
          'Kas Asisten',
          'Pemasukan',
          'Pengeluaran Lab',
          'Pengeluaran Proker',
        ]),
        source_or_target: z.string().trim().min(2),
        amount: z.number().int().positive(),
        type: z.enum(['IN', 'OUT']).optional(),
        proker_id: z.string().uuid().optional(),
        description: z.string().trim().optional(),
      },
    },
    async ({
      category,
      source_or_target,
      amount,
      type,
      proker_id,
      description,
    }) => {
      if (!hasJabatanAccess(actor, 'kas.pengajuan', ['ALLOWED'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin membuat pengajuan keuangan`,
          403
        );
      }

      const parsed = CreateFinanceRequestInputSchema.safeParse({
        category,
        source_or_target,
        amount,
        type,
        proker_id,
        description,
      });
      if (!parsed.success) {
        return mcpToolError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ??
            'Input pengajuan keuangan tidak valid',
          400
        );
      }

      const inferredType =
        parsed.data.type ??
        (parsed.data.category === 'Kas Asisten' ||
        parsed.data.category === 'Pemasukan'
          ? 'IN'
          : 'OUT');

      if (parsed.data.category === 'Kas Asisten' && inferredType === 'IN') {
        try {
          await validateKasAsistenRequest(db, {
            assistantId: actor.assistant.id,
            amount: parsed.data.amount,
          });
        } catch (err) {
          if (err instanceof DuesDomainError) {
            return mcpToolError(err.code, err.message, err.status);
          }
          throw err;
        }
      }

      const todayDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
      }).format(new Date());

      const [created] = await db
        .insert(financeTransactions)
        .values({
          type: inferredType,
          category: parsed.data.category,
          proker_id: parsed.data.proker_id ?? null,
          source_or_target: parsed.data.source_or_target,
          amount: parsed.data.amount,
          transaction_date: parsed.data.transaction_date ?? todayDate,
          description: parsed.data.description ?? null,
          proof_url: null,
          status: 'Pending',
          requested_by: actor.assistant.id,
        })
        .returning();

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'finance_transaction',
        entityId: created?.id ?? 'request',
        action: 'CREATE_FINANCE_REQUEST',
        topics: ['finance', 'dashboard'],
        details: {
          type: inferredType,
          category: parsed.data.category,
          amount: parsed.data.amount,
          status: 'Pending',
        },
      });

      if (notificationService && created) {
        const requesterName =
          actor.assistant.nickname ??
          actor.assistant.full_name ??
          actor.assistant.nim;
        await notificationService.dispatchByJabatanRule({
          eventKey: 'finance.request_created',
          ruleKey: 'kas.asisten',
          allowedLevels: ['CRUD'],
          title: 'Pengajuan Keuangan Baru',
          body: `${requesterName} mengajukan ${created.category} sebesar Rp${created.amount.toLocaleString('id-ID')}.`,
          actionUrl: '/keuangan',
          entityType: 'finance_transaction',
          entityId: created.id,
          actorAssistantId: actor.assistant.id,
        });
      }

      return mcpToolSuccess({ transaction: created });
    }
  );

  server.registerTool(
    'create_calendar_event',
    {
      description:
        'Menambahkan agenda baru ke Kalender Lab. Memerlukan izin kalender.lab = CRUD.',
      inputSchema: {
        title: z.string().trim().min(2),
        start_date: z.string().trim().min(4),
        end_date: z.string().trim().min(4),
        description: z.string().trim().optional(),
        location: z.string().trim().optional(),
        category: z.string().trim().optional(),
      },
    },
    async ({ title, start_date, end_date, description, location, category }) => {
      if (!hasJabatanAccess(actor, 'kalender.lab', ['CRUD'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin menambah agenda Kalender Lab`,
          403
        );
      }

      const parsed = UpsertCalendarEventInputSchema.safeParse({
        title,
        start_date,
        end_date,
        description,
        location,
        category: category ?? 'Agenda Lab',
      });
      if (!parsed.success) {
        return mcpToolError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Input agenda tidak valid',
          400
        );
      }

      const event = await calendarService.createEvent(parsed.data);

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'calendar_event',
        entityId: event.id,
        action: 'CREATE_CALENDAR_EVENT',
        topics: ['calendar', 'dashboard'],
        details: { title: event.title, start_date: event.start_date },
      });

      if (notificationService) {
        await notificationService.dispatchToAllActiveAssistants({
          eventKey: 'calendar.event_changed',
          excludeHiddenRuleKey: 'kalender.lab',
          title: 'Agenda Kalender Lab Baru',
          body: `${event.title} (${event.start_date})`,
          actionUrl: '/kalender',
          entityType: 'calendar_event',
          entityId: event.id,
          actorAssistantId: actor.assistant.id,
        });
      }

      return mcpToolSuccess({ event });
    }
  );

  server.registerTool(
    'create_news_draft',
    {
      description:
        'Membuat draft artikel berita baru (is_published selalu false; publikasi dilakukan di web ERP). Memerlukan izin berita.kelola = CRUD.',
      inputSchema: {
        title: z.string().trim().min(3),
        category: z.string().trim().min(2),
        content: z.string().trim().min(10),
        target_audience: z.enum(['INTERNAL', 'PUBLIC', 'BOTH']).optional(),
        is_featured: z.boolean().optional(),
      },
    },
    async ({ title, category, content, target_audience, is_featured }) => {
      if (!hasJabatanAccess(actor, 'berita.kelola', ['CRUD'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin membuat draft berita`,
          403
        );
      }

      const existing = await db
        .select()
        .from(newsArticles)
        .orderBy(desc(newsArticles.sort_order));
      const nextSortOrder = (existing[0]?.sort_order ?? 0) + 1;

      const [created] = await db
        .insert(newsArticles)
        .values({
          title,
          slug: slugifyTitle(title),
          category,
          content,
          cover_url: null,
          target_audience: target_audience ?? 'INTERNAL',
          is_featured: is_featured ?? false,
          is_published: false,
          sort_order: nextSortOrder,
          created_by: actor.assistant.id,
        })
        .returning();

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'news_article',
        entityId: created?.id ?? 'draft',
        action: 'CREATE_NEWS_DRAFT',
        topics: ['news', 'dashboard'],
        details: {
          title,
          target_audience: target_audience ?? 'INTERNAL',
          is_published: false,
        },
      });

      return mcpToolSuccess({ article: created });
    }
  );

  server.registerTool(
    'import_assistant_nims',
    {
      description:
        'Mengimport satu atau beberapa NIM asisten baru ke Master Asisten (status awal Aktif, password awal = NIM, profile_completed = false). Memerlukan izin master.asisten = CRUD.',
      inputSchema: {
        nims: z.array(z.string().trim().min(4)).min(1).max(100),
        jabatan_id: z.string().uuid(),
        division_id: z.string().uuid().optional().nullable(),
      },
    },
    async ({ nims, jabatan_id, division_id }) => {
      if (!hasJabatanAccess(actor, 'master.asisten', ['CRUD'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin mengimport data Master Asisten`,
          403
        );
      }

      const parsed = BulkImportNimInputSchema.safeParse({
        nims,
        jabatan_id,
        division_id,
      });
      if (!parsed.success) {
        return mcpToolError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Input import NIM tidak valid',
          400
        );
      }

      const [jabatanRow] = await db
        .select()
        .from(jabatanPositions)
        .where(eq(jabatanPositions.id, parsed.data.jabatan_id));
      if (!jabatanRow) {
        return mcpToolError(
          'INVALID_JABATAN',
          'Jabatan default tidak ditemukan',
          400
        );
      }

      let resolvedDivisionId: string | null = null;
      if (jabatanRow.category !== 'INTI' && parsed.data.division_id) {
        const [divisionRow] = await db
          .select()
          .from(labDivisions)
          .where(eq(labDivisions.id, parsed.data.division_id));
        if (!divisionRow) {
          return mcpToolError(
            'INVALID_DIVISION',
            'Divisi default tidak ditemukan',
            400
          );
        }
        resolvedDivisionId = divisionRow.id;
      }

      const uniqueNims = Array.from(
        new Set(
          parsed.data.nims
            .map((n) => n.trim())
            .filter((n) => n.length >= 4 && /^\d+$/.test(n))
        )
      );
      if (uniqueNims.length === 0) {
        return mcpToolError(
          'VALIDATION_ERROR',
          'Tidak ada NIM numerik valid untuk diimport',
          400
        );
      }

      const existingRows = await db
        .select({ nim: assistants.nim })
        .from(assistants);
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

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'assistant',
        entityId: 'bulk-import',
        action: 'IMPORT_NIM_BULK',
        topics: imported.length > 0 ? ['assistants', 'dashboard'] : [],
        details: {
          jabatan_id: parsed.data.jabatan_id,
          division_id: resolvedDivisionId,
          imported_count: imported.length,
          skipped_count: skippedNims.length,
        },
      });

      return mcpToolSuccess({
        imported_count: imported.length,
        skipped_nims: skippedNims,
        imported,
      });
    }
  );

  server.registerTool(
    'create_proker_division',
    {
      description:
        'Menambahkan satu atau beberapa divisi baru sekaligus pada Program Kerja (gunakan name untuk 1 divisi atau divisions[] untuk batch, tidak untuk proker PAUSED, DIBATALKAN, atau SELESAI). Memerlukan izin Role Proker proker.panitia = CRUD.',
      inputSchema: {
        proker_id: z.string().uuid(),
        name: z.string().trim().min(2).optional(),
        color: z.string().trim().min(4).optional(),
        divisions: z
          .array(
            z.object({
              name: z.string().trim().min(2),
              color: z.string().trim().min(4).optional(),
            })
          )
          .min(1)
          .max(50)
          .optional(),
      },
    },
    async ({ proker_id, name, color, divisions }) => {
      const [proker] = await db
        .select()
        .from(prokers)
        .where(eq(prokers.id, proker_id));

      if (!proker) {
        return mcpToolError('NOT_FOUND', 'Program kerja tidak ditemukan', 404);
      }

      if (
        proker.status === 'PAUSED' ||
        proker.status === 'DIBATALKAN' ||
        proker.status === 'SELESAI'
      ) {
        return mcpToolError(
          'PROKER_LOCKED',
          `Proker berstatus ${proker.status}; penambahan divisi tidak diizinkan`,
          409
        );
      }

      const access = await resolveProkerActorAccess(
        db,
        proker_id,
        proker.lead_assistant_id,
        actor
      );
      if (!access.canManagePanitia) {
        return mcpToolError(
          'FORBIDDEN',
          'Role Proker Anda tidak memiliki izin mengelola divisi dan kepanitiaan proker',
          403
        );
      }

      const isBatch = Array.isArray(divisions);
      const rawItems = isBatch
        ? divisions
        : name !== undefined
          ? [{ name, color }]
          : [];

      if (rawItems.length === 0) {
        return mcpToolError(
          'VALIDATION_ERROR',
          'Isi name untuk satu divisi atau divisions[] untuk batch divisi',
          400
        );
      }

      const validatedItems: Array<{ name: string; color: string }> = [];
      for (const item of rawItems) {
        const parsed = ProkerDivisionInputSchema.safeParse({
          name: item.name,
          color: item.color ?? '#2563EB',
        });
        if (!parsed.success) {
          return mcpToolError(
            'VALIDATION_ERROR',
            parsed.error.issues[0]?.message ?? 'Input divisi proker tidak valid',
            400
          );
        }
        validatedItems.push(parsed.data);
      }

      const existingDivisions = await db
        .select()
        .from(prokerDivisions)
        .where(eq(prokerDivisions.proker_id, proker_id));
      const existingNames = new Set(
        existingDivisions.map((d) => d.name.trim().toLowerCase())
      );

      if (!isBatch) {
        const single = validatedItems[0]!;
        if (existingNames.has(single.name.trim().toLowerCase())) {
          return mcpToolError(
            'DUPLICATE_DIVISION',
            'Divisi dengan nama tersebut sudah terdaftar pada proker ini',
            409
          );
        }
        const [created] = await db
          .insert(prokerDivisions)
          .values({
            proker_id,
            name: single.name,
            color: single.color,
          })
          .returning();

        await recordMcpMutation(db, realtimeBus, actor, {
          entityType: 'proker_division',
          entityId: created?.id ?? proker_id,
          action: 'CREATE_PROKER_DIVISION',
          topics: ['prokers', 'dashboard'],
          details: {
            proker_id,
            name: single.name,
            color: single.color,
          },
        });

        return mcpToolSuccess({ division: created });
      }

      const toInsert: Array<{ name: string; color: string }> = [];
      const skippedDivisions: string[] = [];
      for (const item of validatedItems) {
        const key = item.name.trim().toLowerCase();
        if (existingNames.has(key)) {
          skippedDivisions.push(item.name);
          continue;
        }
        existingNames.add(key);
        toInsert.push(item);
      }

      const createdDivisions =
        toInsert.length > 0
          ? await db.transaction(async (tx) => {
              const inserted = [];
              for (const item of toInsert) {
                const [row] = await tx
                  .insert(prokerDivisions)
                  .values({
                    proker_id,
                    name: item.name,
                    color: item.color,
                  })
                  .returning();
                if (row) inserted.push(row);
              }
              return inserted;
            })
          : [];

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'proker_division',
        entityId: proker_id,
        action: 'CREATE_PROKER_DIVISION',
        topics: createdDivisions.length > 0 ? ['prokers', 'dashboard'] : [],
        details: {
          proker_id,
          created_count: createdDivisions.length,
          skipped_count: skippedDivisions.length,
          names: createdDivisions.map((d) => d.name),
        },
      });

      return mcpToolSuccess({
        created_count: createdDivisions.length,
        skipped_divisions: skippedDivisions,
        created: createdDivisions,
      });
    }
  );

  const memberItemSchema = z.object({
    assistant_id: z.string().uuid().optional(),
    nim: z.string().trim().min(4).optional(),
    proker_role: z
      .enum(['Penanggung Jawab', 'Inti', 'Kepala Divisi', 'Staff Divisi'])
      .nullable(),
    proker_division_id: z.string().uuid().nullable().optional(),
  });

  server.registerTool(
    'upsert_proker_member',
    {
      description:
        'Menambahkan atau memperbarui Role Proker dan Divisi Proker secara idempoten untuk 1 panitia atau batch hingga 100 panitia sekaligus (gunakan members[] untuk batch agar hemat roundtrip di chat). Mendukung assistant_id atau nim. Memerlukan izin Role Proker proker.panitia = CRUD.',
      inputSchema: {
        proker_id: z.string().uuid(),
        assistant_id: z.string().uuid().optional(),
        nim: z.string().trim().min(4).optional(),
        proker_role: z
          .enum(['Penanggung Jawab', 'Inti', 'Kepala Divisi', 'Staff Divisi'])
          .nullable()
          .optional(),
        proker_division_id: z.string().uuid().nullable().optional(),
        members: z.array(memberItemSchema).min(1).max(100).optional(),
      },
    },
    async ({
      proker_id,
      assistant_id,
      nim,
      proker_role,
      proker_division_id,
      members,
    }) => {
      const [proker] = await db
        .select()
        .from(prokers)
        .where(eq(prokers.id, proker_id));

      if (!proker) {
        return mcpToolError('NOT_FOUND', 'Program kerja tidak ditemukan', 404);
      }

      if (
        proker.status === 'PAUSED' ||
        proker.status === 'DIBATALKAN' ||
        proker.status === 'SELESAI'
      ) {
        return mcpToolError(
          'PROKER_LOCKED',
          `Proker berstatus ${proker.status}; kepanitiaan tidak dapat diubah`,
          409
        );
      }

      const access = await resolveProkerActorAccess(
        db,
        proker_id,
        proker.lead_assistant_id,
        actor
      );
      if (!access.canManagePanitia) {
        return mcpToolError(
          'FORBIDDEN',
          'Role Proker Anda tidak memiliki izin mengelola kepanitiaan proker',
          403
        );
      }

      const isBatch = Array.isArray(members);
      const rawItems = isBatch
        ? members
        : proker_role !== undefined
          ? [{ assistant_id, nim, proker_role, proker_division_id }]
          : [];

      if (rawItems.length === 0) {
        return mcpToolError(
          'VALIDATION_ERROR',
          'Isi (assistant_id/nim + proker_role) untuk 1 panitia atau members[] untuk batch panitia',
          400
        );
      }

      const [allAssistants, prokerDivs] = await Promise.all([
        db.select({ id: assistants.id, nim: assistants.nim }).from(assistants),
        db
          .select({ id: prokerDivisions.id })
          .from(prokerDivisions)
          .where(eq(prokerDivisions.proker_id, proker_id)),
      ]);
      const assistantById = new Map(allAssistants.map((a) => [a.id, a]));
      const assistantByNim = new Map(allAssistants.map((a) => [a.nim, a]));
      const validDivisionIds = new Set(prokerDivs.map((d) => d.id));

      const resolvedOps: Array<{
        assistant_id: string;
        proker_role:
          | 'Penanggung Jawab'
          | 'Inti'
          | 'Kepala Divisi'
          | 'Staff Divisi'
          | null;
        proker_division_id: string | null;
      }> = [];

      for (const item of rawItems) {
        let resolvedAssistantId = item.assistant_id;
        if (!resolvedAssistantId && item.nim) {
          resolvedAssistantId = assistantByNim.get(item.nim.trim())?.id;
        }
        if (!resolvedAssistantId || !assistantById.has(resolvedAssistantId)) {
          return mcpToolError(
            'NOT_FOUND',
            `Asisten tidak ditemukan (${item.nim ?? item.assistant_id ?? 'kosong'})`,
            404
          );
        }

        const parsed = UpsertProkerMemberInputSchema.safeParse({
          assistant_id: resolvedAssistantId,
          proker_role: item.proker_role,
          proker_division_id: item.proker_division_id,
        });
        if (!parsed.success) {
          return mcpToolError(
            'VALIDATION_ERROR',
            parsed.error.issues[0]?.message ??
              'Input kepanitiaan proker tidak valid',
            400
          );
        }

        if (
          parsed.data.assistant_id === proker.lead_assistant_id &&
          parsed.data.proker_role !== 'Penanggung Jawab'
        ) {
          return mcpToolError(
            'CANNOT_MODIFY_LEAD',
            'Role Ketua Pelaksana tidak dapat diubah menjadi selain Penanggung Jawab',
            409
          );
        }

        const normalizedDivisionId =
          parsed.data.proker_role === 'Kepala Divisi' ||
          parsed.data.proker_role === 'Staff Divisi'
            ? (parsed.data.proker_division_id ?? null)
            : null;

        if (normalizedDivisionId && !validDivisionIds.has(normalizedDivisionId)) {
          return mcpToolError(
            'INVALID_DIVISION',
            'Divisi proker tidak ditemukan pada proker ini',
            400
          );
        }

        resolvedOps.push({
          assistant_id: parsed.data.assistant_id,
          proker_role: parsed.data.proker_role,
          proker_division_id: normalizedDivisionId,
        });
      }

      const upsertedRows = await db.transaction(async (tx) => {
        const rows = [];
        for (const op of resolvedOps) {
          const [upserted] = await tx
            .insert(prokerMembers)
            .values({
              proker_id,
              assistant_id: op.assistant_id,
              proker_role: op.proker_role,
              proker_division_id: op.proker_division_id,
            })
            .onConflictDoUpdate({
              target: [prokerMembers.proker_id, prokerMembers.assistant_id],
              set: {
                proker_role: op.proker_role,
                proker_division_id: op.proker_division_id,
              },
            })
            .returning();
          if (upserted) rows.push(upserted);
        }
        return rows;
      });

      await recordMcpMutation(db, realtimeBus, actor, {
        entityType: 'proker_member',
        entityId: isBatch ? proker_id : (upsertedRows[0]?.id ?? proker_id),
        action: 'UPSERT_PROKER_MEMBER',
        topics: ['prokers', 'dashboard'],
        details: isBatch
          ? { proker_id, upserted_count: upsertedRows.length }
          : {
              proker_id,
              assistant_id: resolvedOps[0]!.assistant_id,
              proker_role: resolvedOps[0]!.proker_role,
              proker_division_id: resolvedOps[0]!.proker_division_id,
            },
      });

      if (notificationService && upsertedRows.length > 0) {
        await notificationService.dispatchForProker({
          eventKey: 'proker.member_assigned',
          prokerId: proker_id,
          targetAssistantIdsOnly: upsertedRows.map((r) => r.assistant_id),
          title: `Kepanitiaan Proker · ${proker.name}`,
          body: `Data kepanitiaan Anda pada proker "${proker.name}" telah diperbarui.`,
          actionUrl: `/proker/${proker_id}/panitia`,
          entityType: 'proker_member',
          entityId: proker_id,
          actorAssistantId: actor.assistant.id,
        });
      }

      return mcpToolSuccess(
        isBatch
          ? { upserted_count: upsertedRows.length, members: upsertedRows }
          : { member: upsertedRows[0] }
      );
    }
  );
}
