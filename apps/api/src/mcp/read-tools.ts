import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  assistants,
  financeTransactions,
  jabatanPositions,
  labDivisions,
  newsArticles,
  passwordResetRequests,
  prokerDivisions,
  prokerMembers,
  prokers,
  prokerTasks,
  taskStatusRequests,
} from '../db/schema.js';
import { getDuesMatrixData } from '../lib/finance-dues.js';
import {
  countAssistantsExcludingAdmin,
  sortAssistantsByHierarchy,
} from '../services/assistant-sort.js';
import {
  hasJabatanAccess,
  mcpToolError,
  mcpToolSuccess,
  resolveProkerActorAccess,
  type McpActorContext,
} from './context.js';
import type { McpServerDeps } from './server.js';

export function registerMcpReadTools(
  server: McpServer,
  actor: McpActorContext,
  deps: McpServerDeps
): void {
  const { db, calendarService } = deps;

  server.registerTool(
    'get_dashboard_summary',
    {
      description:
        'Mengembalikan ringkasan dashboard ERP (KPI asisten, proker berjalan non-paused, agenda kalender, berita terbaru, dan ringkasan kas bila jabatan memiliki izin kas.asisten).',
      inputSchema: {
        range: z.enum(['ALL', 'MONTH', 'SEMESTER']).optional(),
      },
    },
    async ({ range: rawRange }) => {
      const range = rawRange ?? 'ALL';
      const canViewFinance = hasJabatanAccess(actor, 'kas.asisten', [
        'CRUD',
        'VIEW_ONLY',
      ]);
      const canViewResetPw = hasJabatanAccess(actor, 'reset_pw.acc', [
        'ALLOWED',
      ]);

      const [
        allAssistants,
        allJabatan,
        allFinance,
        allResetRequests,
        allProkers,
        allDivisions,
        allTasks,
        allTaskRequests,
        allNews,
        calendarData,
      ] = await Promise.all([
        db.select().from(assistants),
        db.select().from(jabatanPositions),
        db.select().from(financeTransactions),
        db.select().from(passwordResetRequests),
        db.select().from(prokers).orderBy(desc(prokers.created_at)),
        db.select().from(prokerDivisions),
        db.select().from(prokerTasks),
        db.select().from(taskStatusRequests),
        db
          .select()
          .from(newsArticles)
          .where(eq(newsArticles.is_published, true))
          .orderBy(asc(newsArticles.sort_order), desc(newsArticles.created_at)),
        calendarService.listEvents(),
      ]);

      const assistantNameMap = new Map(
        allAssistants.map((a) => [a.id, a.full_name ?? a.nim])
      );

      const now = new Date();
      const cutoffDate = new Date(now);
      if (range === 'MONTH') {
        cutoffDate.setUTCDate(cutoffDate.getUTCDate() - 31);
      } else if (range === 'SEMESTER') {
        cutoffDate.setUTCDate(cutoffDate.getUTCDate() - 183);
      }

      let approvedCashBalance = 0;
      let approvedKasAsisten = 0;
      let totalIncomeInRange = 0;
      let totalExpenseInRange = 0;
      let financePendingCount = 0;

      for (const tx of allFinance) {
        if (tx.status === 'Pending') financePendingCount += 1;
        if (tx.status !== 'Approved') continue;
        const txDate =
          tx.created_at instanceof Date ? tx.created_at : new Date(tx.created_at);
        const inRange = range === 'ALL' || txDate >= cutoffDate;
        if (tx.type === 'IN') {
          approvedCashBalance += tx.amount;
          if (tx.category === 'Kas Asisten') approvedKasAsisten += tx.amount;
          if (inRange) totalIncomeInRange += tx.amount;
        } else {
          approvedCashBalance -= tx.amount;
          if (inRange) totalExpenseInRange += tx.amount;
        }
      }

      const runningProkers = allProkers.filter((p) => p.status === 'BERJALAN');
      const runningProkerIds = new Set(runningProkers.map((p) => p.id));
      const runningTaskIds = new Set(
        allTasks
          .filter((t) => runningProkerIds.has(t.proker_id) && !t.is_hidden)
          .map((t) => t.id)
      );
      const prokerProgressPendingCount = allTaskRequests.filter(
        (r) => r.approval_status === 'PENDING' && runningTaskIds.has(r.task_id)
      ).length;

      const {
        activeAssistantsCount,
        onboardingAssistantsCount,
      } = countAssistantsExcludingAdmin(allAssistants, allJabatan);

      return mcpToolSuccess({
        range,
        kpis: {
          active_assistants_count: activeAssistantsCount,
          onboarding_assistants_count: onboardingAssistantsCount,
          jabatan_count: allJabatan.length,
          active_prokers_count: runningProkers.length,
          approved_cash_balance: canViewFinance ? approvedCashBalance : null,
          approved_kas_asisten: canViewFinance ? approvedKasAsisten : null,
          surplus_amount: canViewFinance
            ? totalIncomeInRange - totalExpenseInRange
            : null,
          pending_queues: {
            finance_pending_count: canViewFinance ? financePendingCount : null,
            reset_password_pending_count: canViewResetPw
              ? allResetRequests.filter((r) => r.status === 'PENDING').length
              : null,
            proker_progress_pending_count: prokerProgressPendingCount,
          },
        },
        active_prokers: runningProkers.map((p) => {
          const pTasks = allTasks.filter(
            (t) => t.proker_id === p.id && !t.is_hidden
          );
          const doneCount = pTasks.filter((t) => t.status === 'Done').length;
          return {
            id: p.id,
            name: p.name,
            lead_name: assistantNameMap.get(p.lead_assistant_id) ?? '—',
            start_date: p.start_date,
            end_date: p.end_date,
            total_tasks: pTasks.length,
            done_tasks: doneCount,
            division_names: allDivisions
              .filter((d) => d.proker_id === p.id)
              .map((d) => d.name),
          };
        }),
        upcoming_events: hasJabatanAccess(actor, 'kalender.lab', [
          'CRUD',
          'VIEW_ONLY',
        ])
          ? calendarData.events.slice(0, 5)
          : [],
        recent_news: allNews.slice(0, 4).map((art) => ({
          id: art.id,
          title: art.title,
          category: art.category,
          target_audience: art.target_audience,
          created_at: art.created_at,
        })),
      });
    }
  );

  server.registerTool(
    'list_assistants',
    {
      description:
        'Mengambil daftar asisten laboratorium beserta jabatan (termasuk kategori) dan divisi kepengurusan. Memerlukan izin master.asisten (CRUD atau VIEW_ONLY).',
      inputSchema: {
        search: z.string().optional(),
        jabatan_id: z.string().uuid().optional(),
        division_id: z.string().optional(),
        status: z
          .enum(['ALL', 'Aktif', 'Non-Aktif', 'Alumni', 'Onboarding'])
          .optional(),
        include_admin: z.boolean().optional(),
      },
    },
    async ({ search, jabatan_id, division_id, status, include_admin }) => {
      if (!hasJabatanAccess(actor, 'master.asisten', ['CRUD', 'VIEW_ONLY'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin membaca data Master Asisten`,
          403
        );
      }

      const canViewAdmin = hasJabatanAccess(actor, 'master.asisten_admin', [
        'ALLOWED',
      ]);
      const showAdmin = canViewAdmin && include_admin === true;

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

      const searchLower = (search ?? '').trim().toLowerCase();
      const filtered = rows
        .map(({ assistant, jabatan, division }) => ({
          id: assistant.id,
          nim: assistant.nim,
          full_name: assistant.full_name,
          nickname: assistant.nickname,
          assistant_code: assistant.assistant_code,
          prodi: assistant.prodi,
          angkatan: assistant.angkatan,
          whatsapp_number: assistant.whatsapp_number,
          instagram: assistant.instagram,
          status: assistant.status,
          profile_completed: assistant.profile_completed,
          jabatan: {
            id: jabatan.id,
            name: jabatan.name,
            category: jabatan.category,
            sort_order: jabatan.sort_order,
            exclude_from_count: jabatan.exclude_from_count,
          },
          division: division
            ? {
                id: division.id,
                name: division.name,
                sort_order: division.sort_order,
              }
            : null,
        }))
        .filter((item) => {
          if (!showAdmin && item.jabatan.exclude_from_count) return false;
          if (jabatan_id && item.jabatan.id !== jabatan_id) return false;
          if (division_id && division_id !== 'ALL') {
            if (division_id === 'NONE') {
              if (item.division !== null) return false;
            } else if (item.division?.id !== division_id) {
              return false;
            }
          }
          if (status && status !== 'ALL') {
            if (status === 'Onboarding') {
              if (item.profile_completed) return false;
            } else if (item.status !== status) {
              return false;
            }
          }
          if (searchLower) {
            const hay = [
              item.nim,
              item.full_name ?? '',
              item.assistant_code ?? '',
              item.prodi ?? '',
              item.jabatan.name,
              item.division?.name ?? '',
            ]
              .join(' ')
              .toLowerCase();
            if (!hay.includes(searchLower)) return false;
          }
          return true;
        });

      const sorted = sortAssistantsByHierarchy(filtered);

      return mcpToolSuccess({ assistants: sorted });
    }
  );

  server.registerTool(
    'list_lab_divisions',
    {
      description:
        'Mengambil daftar Master Divisi Kepengurusan laboratorium (lab_divisions).',
    },
    async () => {
      const divisions = await db
        .select()
        .from(labDivisions)
        .orderBy(asc(labDivisions.sort_order), asc(labDivisions.created_at));
      return mcpToolSuccess({ divisions });
    }
  );

  server.registerTool(
    'list_prokers',
    {
      description:
        'Mengambil daftar Program Kerja beserta ketua pelaksana, divisi proker, dan ringkasan jumlah task.',
      inputSchema: {
        status: z
          .enum([
            'ALL',
            'PERLU_DILENGKAPI',
            'BERJALAN',
            'PAUSED',
            'SELESAI',
            'DIBATALKAN',
          ])
          .optional(),
      },
    },
    async ({ status }) => {
      const [allProkers, allAssistants, allDivisions, allMembers, allTasks] =
        await Promise.all([
          db.select().from(prokers).orderBy(desc(prokers.created_at)),
          db.select().from(assistants),
          db.select().from(prokerDivisions),
          db.select().from(prokerMembers),
          db.select().from(prokerTasks),
        ]);

      const assistantMap = new Map(
        allAssistants.map((a) => [
          a.id,
          { id: a.id, nim: a.nim, full_name: a.full_name ?? a.nim },
        ])
      );

      const list = allProkers
        .filter((p) => !status || status === 'ALL' || p.status === status)
        .map((p) => {
          const divs = allDivisions.filter((d) => d.proker_id === p.id);
          const mems = allMembers.filter((m) => m.proker_id === p.id);
          const tasks = allTasks.filter(
            (t) => t.proker_id === p.id && !t.is_hidden
          );
          return {
            id: p.id,
            name: p.name,
            description: p.description,
            status: p.status,
            start_date: p.start_date,
            end_date: p.end_date,
            lead_assistant: assistantMap.get(p.lead_assistant_id) ?? null,
            divisions: divs,
            member_count: mems.length,
            task_summary: {
              total: tasks.length,
              done: tasks.filter((t) => t.status === 'Done').length,
            },
          };
        });

      return mcpToolSuccess({ prokers: list });
    }
  );

  server.registerTool(
    'get_proker_tasks',
    {
      description:
        'Mengambil daftar divisi dan task Kanban pada sebuah Program Kerja sesuai visibilitas Role Proker akun pemegang token.',
      inputSchema: {
        proker_id: z.string().uuid(),
      },
    },
    async ({ proker_id }) => {
      const [proker] = await db
        .select()
        .from(prokers)
        .where(eq(prokers.id, proker_id));

      if (!proker) {
        return mcpToolError('NOT_FOUND', 'Program kerja tidak ditemukan', 404);
      }

      const access = await resolveProkerActorAccess(
        db,
        proker_id,
        proker.lead_assistant_id,
        actor
      );

      const [divisions, rawTasks] = await Promise.all([
        db
          .select()
          .from(prokerDivisions)
          .where(eq(prokerDivisions.proker_id, proker_id))
          .orderBy(asc(prokerDivisions.name)),
        db
          .select()
          .from(prokerTasks)
          .where(eq(prokerTasks.proker_id, proker_id))
          .orderBy(asc(prokerTasks.created_at)),
      ]);

      const divisionMap = new Map(divisions.map((d) => [d.id, d]));

      const visibleTasks = !access.canViewKanban
        ? []
        : rawTasks
            .filter((task) => {
              if (!task.is_hidden) {
                if (!access.canViewAllDivisions) {
                  if (task.is_all_divisions) return true;
                  const userDivisionId = access.member?.proker_division_id;
                  if (!userDivisionId || task.target_division_id !== userDivisionId) {
                    return false;
                  }
                }
                return true;
              }
              if (task.is_all_divisions) return access.canManageAllDivisionsTask;
              return (
                access.canHideOrDeleteTask &&
                (access.canViewAllDivisions ||
                  task.target_division_id === access.member?.proker_division_id)
              );
            })
            .map((task) => ({
              id: task.id,
              title: task.title,
              description: task.description,
              status: task.status,
              due_date: task.due_date,
              is_hidden: task.is_hidden,
              is_all_divisions: task.is_all_divisions,
              target_division_id: task.target_division_id,
              division: task.is_all_divisions
                ? { id: 'ALL_DIVISIONS', name: 'Semua Divisi', color: '#475569' }
                : task.target_division_id
                  ? (divisionMap.get(task.target_division_id) ?? null)
                  : null,
              created_at: task.created_at,
            }));

      return mcpToolSuccess({
        proker: {
          id: proker.id,
          name: proker.name,
          status: proker.status,
        },
        my_proker_role: access.effectiveDisplayRole,
        divisions,
        tasks: visibleTasks,
      });
    }
  );

  server.registerTool(
    'list_finance_summary',
    {
      description:
        'Mengambil ringkasan saldo kas lab, pemasukan, pengeluaran, dan kas asisten (hanya status Approved). Memerlukan izin kas.asisten.',
    },
    async () => {
      if (!hasJabatanAccess(actor, 'kas.asisten', ['CRUD', 'VIEW_ONLY'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin membaca Kas Asisten`,
          403
        );
      }

      const [allTx, duesMatrix] = await Promise.all([
        db.select().from(financeTransactions),
        getDuesMatrixData(db),
      ]);
      let totalIncome = 0;
      let totalExpense = 0;
      let kasAsistenCollected = 0;
      let pendingCount = 0;

      for (const tx of allTx) {
        if (tx.status === 'Pending') pendingCount += 1;
        if (tx.status !== 'Approved') continue;
        if (tx.type === 'IN') {
          totalIncome += tx.amount;
          if (tx.category === 'Kas Asisten') kasAsistenCollected += tx.amount;
        } else {
          totalExpense += tx.amount;
        }
      }

      return mcpToolSuccess({
        summary: {
          total_balance: totalIncome - totalExpense,
          total_income: totalIncome,
          total_expense: totalExpense,
          kas_asisten_collected: kasAsistenCollected,
          net_profit: totalIncome - totalExpense,
          pending_count: pendingCount,
        },
        dues_summary: duesMatrix?.summary ?? null,
      });
    }
  );

  server.registerTool(
    'list_finance_transactions',
    {
      description:
        'Mengambil daftar transaksi keuangan lab beserta tanggal transaksi, saldo berjalan (running_balance), dan status approval. Memerlukan izin kas.asisten.',
      inputSchema: {
        status: z.enum(['ALL', 'Pending', 'Approved', 'Rejected']).optional(),
        category: z
          .enum([
            'ALL',
            'Kas Asisten',
            'Pemasukan',
            'Pengeluaran Lab',
            'Pengeluaran Proker',
          ])
          .optional(),
        type: z.enum(['ALL', 'IN', 'OUT']).optional(),
      },
    },
    async ({ status, category, type }) => {
      if (!hasJabatanAccess(actor, 'kas.asisten', ['CRUD', 'VIEW_ONLY'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin membaca daftar transaksi Kas Asisten`,
          403
        );
      }

      const [rows, allAssistants] = await Promise.all([
        db
          .select()
          .from(financeTransactions)
          .orderBy(
            asc(financeTransactions.transaction_date),
            asc(financeTransactions.created_at)
          ),
        db.select().from(assistants),
      ]);

      const assistantMap = new Map(
        allAssistants.map((a) => [a.id, a.full_name ?? a.nim])
      );

      let running = 0;
      const withBalance = rows
        .map((tx) => {
          let runningBalance: number | null = null;
          if (tx.status === 'Approved') {
            running += tx.type === 'IN' ? tx.amount : -tx.amount;
            runningBalance = running;
          }
          return { tx, runningBalance };
        })
        .reverse();

      const filtered = withBalance
        .filter(({ tx }) => {
          if (status && status !== 'ALL' && tx.status !== status) return false;
          if (category && category !== 'ALL' && tx.category !== category)
            return false;
          if (type && type !== 'ALL' && tx.type !== type) return false;
          return true;
        })
        .map(({ tx, runningBalance }) => ({
          id: tx.id,
          type: tx.type,
          category: tx.category,
          proker_id: tx.proker_id,
          source_or_target: tx.source_or_target,
          amount: tx.amount,
          transaction_date: tx.transaction_date,
          running_balance: runningBalance,
          description: tx.description,
          proof_url: tx.proof_url,
          status: tx.status,
          requester_name: assistantMap.get(tx.requested_by) ?? 'Asisten',
          created_at: tx.created_at,
        }));

      return mcpToolSuccess({ transactions: filtered });
    }
  );

  server.registerTool(
    'list_assistant_dues',
    {
      description:
        'Mengambil matriks status iuran uang kas bulanan per asisten aktif (12 bulan periode aktif) beserta sisa pembayaran. Memerlukan izin kas.asisten.',
      inputSchema: {
        period_key: z.string().trim().optional(),
        search: z.string().trim().optional(),
        payment_status: z.enum(['ALL', 'LUNAS', 'BELUM_LUNAS']).optional(),
      },
    },
    async ({ period_key, search, payment_status }) => {
      if (!hasJabatanAccess(actor, 'kas.asisten', ['CRUD', 'VIEW_ONLY'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin membaca matriks Iuran Uang Kas`,
          403
        );
      }

      const matrix = await getDuesMatrixData(db, {
        periodKey: period_key,
        search,
        paymentStatus: payment_status ?? 'ALL',
      });

      if (!matrix) {
        return mcpToolError(
          'NOT_FOUND',
          'Periode iuran kas tidak ditemukan',
          404
        );
      }

      return mcpToolSuccess({
        period_key: matrix.period.period_key,
        monthly_amount: matrix.period.monthly_amount,
        summary: matrix.summary,
        assistants: matrix.rows.map((r) => ({
          assistant_id: r.assistant_id,
          nim: r.nim,
          full_name: r.display_name,
          division_name: r.division_name,
          paid_months_count: r.paid_months_count,
          paid_amount: r.paid_amount,
          remaining_amount: r.remaining_amount,
          unpaid_months: matrix.months
            .filter((m) => !r.payments[m.month_key]?.is_paid)
            .map((m) => m.month_key),
        })),
      });
    }
  );

  server.registerTool(
    'list_calendar_events',
    {
      description:
        'Mengambil daftar agenda Kalender Lab. Memerlukan izin kalender.lab (CRUD atau VIEW_ONLY).',
    },
    async () => {
      if (!hasJabatanAccess(actor, 'kalender.lab', ['CRUD', 'VIEW_ONLY'])) {
        return mcpToolError(
          'FORBIDDEN',
          `Jabatan (${actor.jabatan.name}) tidak memiliki izin membaca Kalender Lab`,
          403
        );
      }
      const { config, events } = await calendarService.listEvents();
      return mcpToolSuccess({
        calendar_id: config.calendar_id,
        events,
      });
    }
  );

  server.registerTool(
    'list_news',
    {
      description:
        'Mengambil daftar artikel Berita Internal/Publik (draft hanya tampil bila memiliki izin berita.kelola = CRUD).',
      inputSchema: {
        filter: z.enum(['ALL', 'FEATURED', 'INTERNAL', 'PUBLIC']).optional(),
      },
    },
    async ({ filter: rawFilter }) => {
      const canManageNews = hasJabatanAccess(actor, 'berita.kelola', ['CRUD']);
      const filter = rawFilter ?? 'ALL';

      const [rows, allAssistants] = await Promise.all([
        db
          .select()
          .from(newsArticles)
          .orderBy(asc(newsArticles.sort_order), desc(newsArticles.created_at)),
        db.select().from(assistants),
      ]);

      const authorMap = new Map(
        allAssistants.map((a) => [a.id, a.full_name ?? a.nim])
      );

      const filtered = rows
        .filter((art) => {
          if (!canManageNews && !art.is_published) return false;
          if (filter === 'FEATURED') return art.is_featured;
          if (filter === 'INTERNAL') {
            return (
              art.target_audience === 'INTERNAL' || art.target_audience === 'BOTH'
            );
          }
          if (filter === 'PUBLIC') {
            return (
              art.target_audience === 'PUBLIC' || art.target_audience === 'BOTH'
            );
          }
          return true;
        })
        .map((art) => ({
          id: art.id,
          title: art.title,
          slug: art.slug,
          category: art.category,
          content: art.content,
          target_audience: art.target_audience,
          is_featured: art.is_featured,
          is_published: art.is_published,
          author_name: authorMap.get(art.created_by) ?? 'Redaksi Mobcomm',
          created_at: art.created_at,
        }));

      return mcpToolSuccess({ articles: filtered });
    }
  );

  server.registerTool(
    'list_jabatan',
    {
      description:
        'Mengambil daftar Master Jabatan kepengurusan laboratorium (id, name, category, is_system).',
      inputSchema: {
        category: z.enum(['INTI', 'KEPALA_DIVISI', 'STAFF_DIVISI']).optional(),
      },
    },
    async ({ category }) => {
      const rows = await db
        .select()
        .from(jabatanPositions)
        .orderBy(asc(jabatanPositions.sort_order), asc(jabatanPositions.created_at));

      const filtered = category
        ? rows.filter((row) => row.category === category)
        : rows;

      return mcpToolSuccess({
        jabatans: filtered.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          category: row.category,
          sort_order: row.sort_order,
          exclude_from_count: row.exclude_from_count,
          is_system: row.is_system,
        })),
      });
    }
  );

  server.registerTool(
    'list_proker_candidates',
    {
      description:
        'Mengambil daftar kandidat asisten berstatus Aktif untuk kepanitiaan Program Kerja. Mendukung filter search atau daftar nims[] untuk pengecekan cepat NIM terdaftar vs belum terdaftar. Memerlukan izin proker.manager, master.asisten, atau peran Penanggung Jawab/Inti di salah satu proker.',
      inputSchema: {
        search: z.string().trim().optional(),
        nims: z.array(z.string().trim().min(1)).max(100).optional(),
      },
    },
    async ({ search, nims }) => {
      let allowed =
        hasJabatanAccess(actor, 'proker.manager', ['ALLOWED']) ||
        hasJabatanAccess(actor, 'master.asisten', ['CRUD', 'VIEW_ONLY']);

      if (!allowed) {
        for (const membership of actor.prokerMemberships.values()) {
          if (
            membership.proker_role === 'Penanggung Jawab' ||
            membership.proker_role === 'Inti'
          ) {
            allowed = true;
            break;
          }
        }
      }

      if (!allowed) {
        const leadMatch = await db
          .select({ id: prokers.id })
          .from(prokers)
          .where(eq(prokers.lead_assistant_id, actor.assistant.id));
        allowed = leadMatch.length > 0;
      }

      if (!allowed) {
        return mcpToolError(
          'FORBIDDEN',
          'Tidak memiliki izin melihat daftar kandidat panitia program kerja',
          403
        );
      }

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
        .where(eq(assistants.status, 'Aktif'))
        .orderBy(asc(assistants.nim));

      const requestedNims = nims
        ? Array.from(new Set(nims.map((n) => n.trim()).filter(Boolean)))
        : null;
      const requestedNimSet = requestedNims ? new Set(requestedNims) : null;
      const searchLower = (search ?? '').trim().toLowerCase();

      const candidates = rows
        .map(({ assistant, jabatan, division }) => ({
          id: assistant.id,
          nim: assistant.nim,
          full_name: assistant.full_name,
          nickname: assistant.nickname,
          assistant_code: assistant.assistant_code,
          profile_completed: assistant.profile_completed,
          jabatan: {
            id: jabatan.id,
            name: jabatan.name,
            category: jabatan.category,
          },
          division: division
            ? { id: division.id, name: division.name }
            : null,
        }))
        .filter((item) => {
          if (requestedNimSet && !requestedNimSet.has(item.nim)) {
            return false;
          }
          if (!searchLower) return true;
          const hay = [
            item.nim,
            item.full_name ?? '',
            item.nickname ?? '',
            item.assistant_code ?? '',
            item.jabatan.name,
            item.division?.name ?? '',
          ]
            .join(' ')
            .toLowerCase();
          return hay.includes(searchLower);
        });

      const foundNimSet = new Set(candidates.map((c) => c.nim));
      const missingNims = requestedNims
        ? requestedNims.filter((n) => !foundNimSet.has(n))
        : undefined;

      return mcpToolSuccess({
        candidates,
        ...(missingNims !== undefined ? { missing_nims: missingNims } : {}),
      });
    }
  );

  server.registerTool(
    'list_proker_divisions',
    {
      description:
        'Mengambil daftar divisi pada sebuah Program Kerja (id, name, color) tanpa memuat seluruh task Kanban.',
      inputSchema: {
        proker_id: z.string().uuid(),
      },
    },
    async ({ proker_id }) => {
      const [proker] = await db
        .select()
        .from(prokers)
        .where(eq(prokers.id, proker_id));

      if (!proker) {
        return mcpToolError('NOT_FOUND', 'Program kerja tidak ditemukan', 404);
      }

      const divisions = await db
        .select()
        .from(prokerDivisions)
        .where(eq(prokerDivisions.proker_id, proker_id))
        .orderBy(asc(prokerDivisions.name));

      return mcpToolSuccess({
        proker: {
          id: proker.id,
          name: proker.name,
          status: proker.status,
        },
        divisions,
      });
    }
  );

  server.registerTool(
    'list_proker_members',
    {
      description:
        'Mengambil daftar panitia sebuah Program Kerja beserta Role Proker, Divisi Proker, dan hak kelola panitia akun saat ini.',
      inputSchema: {
        proker_id: z.string().uuid(),
        proker_division_id: z.string().uuid().optional(),
        role: z
          .enum([
            'Penanggung Jawab',
            'Inti',
            'Kepala Divisi',
            'Staff Divisi',
            'BELUM_DIATUR',
          ])
          .optional(),
      },
    },
    async ({ proker_id, proker_division_id, role }) => {
      const [proker] = await db
        .select()
        .from(prokers)
        .where(eq(prokers.id, proker_id));

      if (!proker) {
        return mcpToolError('NOT_FOUND', 'Program kerja tidak ditemukan', 404);
      }

      const [access, divisions, memberRows] = await Promise.all([
        resolveProkerActorAccess(
          db,
          proker_id,
          proker.lead_assistant_id,
          actor
        ),
        db
          .select()
          .from(prokerDivisions)
          .where(eq(prokerDivisions.proker_id, proker_id)),
        db
          .select({
            member: prokerMembers,
            assistant: assistants,
          })
          .from(prokerMembers)
          .innerJoin(assistants, eq(prokerMembers.assistant_id, assistants.id))
          .where(eq(prokerMembers.proker_id, proker_id))
          .orderBy(asc(assistants.nim)),
      ]);

      const divisionMap = new Map(divisions.map((d) => [d.id, d]));

      const members = memberRows
        .map(({ member, assistant }) => ({
          id: member.id,
          proker_id: member.proker_id,
          assistant_id: member.assistant_id,
          nim: assistant.nim,
          full_name: assistant.full_name ?? assistant.nim,
          proker_role: member.proker_role,
          display_role: member.proker_role ?? 'Belum Diatur',
          proker_division_id: member.proker_division_id,
          division: member.proker_division_id
            ? (divisionMap.get(member.proker_division_id) ?? null)
            : null,
        }))
        .filter((item) => {
          if (
            proker_division_id &&
            item.proker_division_id !== proker_division_id
          ) {
            return false;
          }
          if (role) {
            if (role === 'BELUM_DIATUR') {
              if (item.proker_role !== null) return false;
            } else if (item.proker_role !== role) {
              return false;
            }
          }
          return true;
        });

      return mcpToolSuccess({
        proker: {
          id: proker.id,
          name: proker.name,
          status: proker.status,
        },
        current_member_access: {
          proker_role: access.effectiveDisplayRole,
          can_manage_panitia: access.canManagePanitia,
        },
        members,
      });
    }
  );
}
