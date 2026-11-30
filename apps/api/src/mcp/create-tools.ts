import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CreateFinanceRequestInputSchema,
  CreateProkerTaskInputSchema,
  SubmitTaskProgressInputSchema,
  UpsertCalendarEventInputSchema,
} from '@mobcomm/shared';
import { and, desc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  financeTransactions,
  newsArticles,
  prokerDivisions,
  prokers,
  prokerTasks,
  taskStatusRequests,
} from '../db/schema.js';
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
  const { db, calendarService, realtimeBus } = deps;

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
          target_division_id: parsed.data.target_division_id,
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

      const [created] = await db
        .insert(financeTransactions)
        .values({
          type: inferredType,
          category: parsed.data.category,
          proker_id: parsed.data.proker_id ?? null,
          source_or_target: parsed.data.source_or_target,
          amount: parsed.data.amount,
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
}
