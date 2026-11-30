import { asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  financeTransactions,
  jabatanPositions,
  newsArticles,
  passwordResetRequests,
  prokerDivisions,
  prokers,
  prokerTasks,
  taskStatusRequests,
} from '../db/schema.js';
import { requireAuth, type AuthenticatedContext } from '../middleware/auth.js';
import { GoogleCalendarService } from '../services/calendar.service.js';

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agt',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  const monthIdx = Number(parts[1]) - 1;
  return MONTH_SHORT_ID[monthIdx] ?? monthKey;
}

export function createDashboardRoutes(
  db: AppDatabase,
  calendarService: GoogleCalendarService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();

  router.use('*', requireAuth(db));

  router.get('/', async (c) => {
    const auth = c.get('auth');
    const canViewFinance =
      auth.permissions['kas.asisten'] === 'CRUD' ||
      auth.permissions['kas.asisten'] === 'VIEW_ONLY';
    const canViewResetPw = auth.permissions['reset_pw.acc'] === 'ALLOWED';
    const range = (c.req.query('range') ?? 'ALL').trim().toUpperCase();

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

    const activeAssistantsCount = allAssistants.filter(
      (a) => a.status === 'Aktif'
    ).length;
    const onboardingAssistantsCount = allAssistants.filter(
      (a) => !a.profile_completed
    ).length;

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

    const monthlyMap = new Map<
      string,
      { month: string; label: string; income: number; expense: number }
    >();

    for (const tx of allFinance) {
      if (tx.status === 'Pending') {
        financePendingCount += 1;
      }
      if (tx.status !== 'Approved') {
        continue;
      }

      const txDate =
        tx.created_at instanceof Date ? tx.created_at : new Date(tx.created_at);
      const inRange = range === 'ALL' || txDate >= cutoffDate;

      if (tx.type === 'IN') {
        approvedCashBalance += tx.amount;
        if (tx.category === 'Kas Asisten') {
          approvedKasAsisten += tx.amount;
        }
        if (inRange) totalIncomeInRange += tx.amount;
      } else {
        approvedCashBalance -= tx.amount;
        if (inRange) totalExpenseInRange += tx.amount;
      }

      if (inRange) {
        const monthKey = `${txDate.getUTCFullYear()}-${String(
          txDate.getUTCMonth() + 1
        ).padStart(2, '0')}`;
        const bucket = monthlyMap.get(monthKey) ?? {
          month: monthKey,
          label: formatMonthLabel(monthKey),
          income: 0,
          expense: 0,
        };
        if (tx.type === 'IN') {
          bucket.income += tx.amount;
        } else {
          bucket.expense += tx.amount;
        }
        monthlyMap.set(monthKey, bucket);
      }
    }

    const monthlyCashflow = Array.from(monthlyMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6);

    const resetPasswordPendingCount = allResetRequests.filter(
      (r) => r.status === 'PENDING'
    ).length;

    // ADR-010 §3: Proker with status PAUSED must be completely hidden from Dashboard Utama (/)
    const runningProkers = allProkers.filter((p) => p.status === 'BERJALAN');
    const runningProkerIds = new Set(runningProkers.map((p) => p.id));

    const runningTaskIds = new Set(
      allTasks
        .filter((t) => runningProkerIds.has(t.proker_id) && !t.is_hidden)
        .map((t) => t.id)
    );

    const pendingTaskIds = new Set(
      allTaskRequests
        .filter(
          (r) =>
            r.approval_status === 'PENDING' && runningTaskIds.has(r.task_id)
        )
        .map((r) => r.task_id)
    );

    const prokerProgressPendingCount = allTaskRequests.filter(
      (r) => r.approval_status === 'PENDING' && runningTaskIds.has(r.task_id)
    ).length;

    const activeProkerSummaries = runningProkers.map((p) => {
      const pTasks = allTasks.filter(
        (t) => t.proker_id === p.id && !t.is_hidden
      );
      const doneCount = pTasks.filter((t) => t.status === 'Done').length;
      const percentage =
        pTasks.length > 0 ? Math.round((doneCount / pTasks.length) * 100) : 0;
      const pendingProgressForProker = pTasks.filter((t) =>
        pendingTaskIds.has(t.id)
      ).length;
      const divNames = allDivisions
        .filter((d) => d.proker_id === p.id)
        .map((d) => d.name);

      return {
        id: p.id,
        name: p.name,
        status: p.status,
        lead_name: assistantNameMap.get(p.lead_assistant_id) ?? '—',
        start_date: p.start_date,
        end_date: p.end_date,
        total_tasks: pTasks.length,
        done_tasks: doneCount,
        percentage,
        pending_progress_count: pendingProgressForProker,
        division_names: divNames,
      };
    });

    const recentNews = allNews.slice(0, 4).map((art) => ({
      id: art.id,
      title: art.title,
      category: art.category,
      target_audience: art.target_audience,
      is_featured: art.is_featured,
      author_name: assistantNameMap.get(art.created_by) ?? 'Redaksi Mobcomm',
      created_at: art.created_at,
    }));

    const scopedFinanceBalance = canViewFinance ? approvedCashBalance : 0;
    const scopedKasAsisten = canViewFinance ? approvedKasAsisten : 0;
    const scopedSurplus = canViewFinance
      ? totalIncomeInRange - totalExpenseInRange
      : 0;
    const scopedMonthlyCashflow = canViewFinance ? monthlyCashflow : [];
    const scopedFinancePendingCount = canViewFinance ? financePendingCount : 0;
    const scopedResetPendingCount = canViewResetPw
      ? resetPasswordPendingCount
      : 0;

    return c.json(
      {
        range,
        kpis: {
          active_assistants_count: activeAssistantsCount,
          onboarding_assistants_count: onboardingAssistantsCount,
          jabatan_count: allJabatan.length,
          approved_cash_balance: scopedFinanceBalance,
          approved_kas_asisten: scopedKasAsisten,
          surplus_amount: scopedSurplus,
          active_prokers_count: runningProkers.length,
          pending_queues: {
            finance_pending_count: scopedFinancePendingCount,
            reset_password_pending_count: scopedResetPendingCount,
            proker_progress_pending_count: prokerProgressPendingCount,
            total_pending_count:
              scopedFinancePendingCount +
              scopedResetPendingCount +
              prokerProgressPendingCount,
          },
        },
        monthly_cashflow: scopedMonthlyCashflow,
        active_prokers: activeProkerSummaries,
        upcoming_events: calendarData.events.slice(0, 5),
        recent_news: recentNews,
      },
      200
    );
  });

  return router;
}
