import {
  BulkUpdateAssistantDuesInputSchema,
  CreateDirectCashTransactionInputSchema,
  CreateFinanceRequestInputSchema,
  RejectFinanceTransactionInputSchema,
  ToggleAssistantDuesInputSchema,
  UpdateDuesPeriodInputSchema,
} from '@mobcomm/shared';
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  financeDuesPeriods,
  financeTransactions,
  jabatanPositions,
} from '../db/schema.js';
import {
  allocateDuesOnApproval,
  applyDuesUpdates,
  DuesDomainError,
  getAssistantDuesStatus,
  getDuesMatrixData,
  getTodayJakartaDate,
  resolveDuesPeriod,
  validateKasAsistenRequest,
} from '../lib/finance-dues.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';
import type { NotificationService } from '../services/notification.service.js';

export function createFinanceRoutes(
  db: AppDatabase,
  notificationService?: NotificationService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  async function enrichTransactions() {
    const rows = await db
      .select()
      .from(financeTransactions)
      .orderBy(
        asc(financeTransactions.transaction_date),
        asc(financeTransactions.created_at)
      );

    const assistantRows = await db
      .select({
        assistant: assistants,
        jabatan: jabatanPositions,
      })
      .from(assistants)
      .innerJoin(
        jabatanPositions,
        eq(assistants.jabatan_id, jabatanPositions.id)
      );

    const assistantMap = new Map(
      assistantRows.map(({ assistant, jabatan }) => [
        assistant.id,
        {
          id: assistant.id,
          nim: assistant.nim,
          full_name: assistant.full_name ?? assistant.nim,
          jabatan_name: jabatan.name,
        },
      ])
    );

    let running = 0;
    const withBalance = rows.map((tx) => {
      let runningBalance: number | null = null;
      if (tx.status === 'Approved') {
        running += tx.type === 'IN' ? tx.amount : -tx.amount;
        runningBalance = running;
      }
      return {
        ...tx,
        running_balance: runningBalance,
        requester: assistantMap.get(tx.requested_by) ?? {
          id: tx.requested_by,
          nim: 'Unknown',
          full_name: 'Unknown',
          jabatan_name: '—',
        },
        approver: tx.approved_by
          ? (assistantMap.get(tx.approved_by) ?? null)
          : null,
      };
    });

    return withBalance.reverse();
  }

  router.get(
    '/summary',
    requireJabatanPermission('kas.asisten', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const [allTx, duesMatrix] = await Promise.all([
        db.select().from(financeTransactions),
        getDuesMatrixData(db),
      ]);

      let totalIncome = 0;
      let totalExpense = 0;
      let kasAsistenCollected = 0;
      let pendingCount = 0;

      const monthlyMap = new Map<
        string,
        { month: string; income: number; expense: number }
      >();

      for (const tx of allTx) {
        if (tx.status === 'Pending') {
          pendingCount += 1;
        }
        if (tx.status !== 'Approved') {
          continue;
        }

        const monthKey = tx.transaction_date.slice(0, 7);
        const bucket = monthlyMap.get(monthKey) ?? {
          month: monthKey,
          income: 0,
          expense: 0,
        };

        if (tx.type === 'IN') {
          totalIncome += tx.amount;
          bucket.income += tx.amount;
          if (tx.category === 'Kas Asisten') {
            kasAsistenCollected += tx.amount;
          }
        } else {
          totalExpense += tx.amount;
          bucket.expense += tx.amount;
        }

        monthlyMap.set(monthKey, bucket);
      }

      const totalBalance = totalIncome - totalExpense;
      const cashflowSeries = Array.from(monthlyMap.values()).sort((a, b) =>
        a.month.localeCompare(b.month)
      );

      return c.json(
        {
          summary: {
            total_balance: totalBalance,
            total_income: totalIncome,
            total_expense: totalExpense,
            kas_asisten_collected: kasAsistenCollected,
            net_profit: totalBalance,
            pending_count: pendingCount,
          },
          dues_summary: duesMatrix
            ? {
                period_key: duesMatrix.summary.period_key,
                assistant_count: duesMatrix.summary.assistant_count,
                paid_slots: duesMatrix.summary.paid_slots,
                total_slots: duesMatrix.summary.total_slots,
                dues_target: duesMatrix.summary.total_target,
                dues_collected: duesMatrix.summary.total_collected,
                dues_remaining: duesMatrix.summary.total_remaining,
              }
            : null,
          cashflow_series: cashflowSeries,
        },
        200
      );
    }
  );

  router.get(
    '/transactions',
    requireJabatanPermission('kas.asisten', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const statusFilter = (c.req.query('status') ?? '').trim();
      const categoryFilter = (c.req.query('category') ?? '').trim();
      const typeFilter = (c.req.query('type') ?? '').trim();
      const monthFilter = (c.req.query('month') ?? '').trim();

      const enriched = await enrichTransactions();
      const filtered = enriched.filter((tx) => {
        if (statusFilter && statusFilter !== 'ALL' && tx.status !== statusFilter) {
          return false;
        }
        if (
          categoryFilter &&
          categoryFilter !== 'ALL' &&
          tx.category !== categoryFilter
        ) {
          return false;
        }
        if (typeFilter && typeFilter !== 'ALL' && tx.type !== typeFilter) {
          return false;
        }
        if (
          monthFilter &&
          monthFilter !== 'ALL' &&
          !tx.transaction_date.startsWith(monthFilter)
        ) {
          return false;
        }
        return true;
      });

      return c.json({ transactions: filtered }, 200);
    }
  );

  router.post(
    '/transactions',
    requireJabatanPermission('kas.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateDirectCashTransactionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input transaksi kas tidak valid',
          },
          400
        );
      }

      const initialStatus = parsed.data.status ?? 'Approved';
      const now = new Date();

      const [created] = await db
        .insert(financeTransactions)
        .values({
          type: parsed.data.type,
          category: parsed.data.category,
          proker_id: parsed.data.proker_id ?? null,
          source_or_target: parsed.data.source_or_target,
          amount: parsed.data.amount,
          transaction_date: parsed.data.transaction_date ?? getTodayJakartaDate(),
          description: parsed.data.description ?? null,
          proof_url: parsed.data.proof_url ?? null,
          status: initialStatus,
          requested_by: auth.assistant.id,
          approved_by:
            initialStatus === 'Approved' ? auth.assistant.id : null,
          approved_at: initialStatus === 'Approved' ? now : null,
        })
        .returning();

      await auditService.record({
        entity_type: 'finance_transaction',
        entity_id: created?.id ?? 'direct',
        action: 'CREATE_DIRECT_CASH',
        performed_by: auth.assistant.nim,
        details: {
          type: parsed.data.type,
          category: parsed.data.category,
          amount: parsed.data.amount,
          status: initialStatus,
        },
      });

      return c.json({ transaction: created }, 201);
    }
  );

  router.get(
    '/requests',
    requireJabatanPermission('kas.pengajuan', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const statusFilter = (c.req.query('status') ?? '').trim();
      const enriched = await enrichTransactions();

      const filtered = enriched.filter((tx) => {
        if (tx.requested_by !== auth.assistant.id) {
          return false;
        }
        if (statusFilter && statusFilter !== 'ALL' && tx.status !== statusFilter) {
          return false;
        }
        return true;
      });

      return c.json({ requests: filtered }, 200);
    }
  );

  router.post(
    '/requests',
    requireJabatanPermission('kas.pengajuan', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateFinanceRequestInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input pengajuan keuangan tidak valid',
          },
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
            assistantId: auth.assistant.id,
            amount: parsed.data.amount,
          });
        } catch (err) {
          if (err instanceof DuesDomainError) {
            return c.json(
              { error: err.code, message: err.message },
              err.status
            );
          }
          throw err;
        }
      }

      const [created] = await db
        .insert(financeTransactions)
        .values({
          type: inferredType,
          category: parsed.data.category,
          proker_id: parsed.data.proker_id ?? null,
          source_or_target: parsed.data.source_or_target,
          amount: parsed.data.amount,
          transaction_date: parsed.data.transaction_date ?? getTodayJakartaDate(),
          description: parsed.data.description ?? null,
          proof_url: parsed.data.proof_url ?? null,
          status: 'Pending',
          requested_by: auth.assistant.id,
        })
        .returning();

      await auditService.record({
        entity_type: 'finance_transaction',
        entity_id: created?.id ?? 'request',
        action: 'CREATE_FINANCE_REQUEST',
        performed_by: auth.assistant.nim,
        details: {
          type: inferredType,
          category: parsed.data.category,
          amount: parsed.data.amount,
          status: 'Pending',
        },
      });

      if (notificationService && created) {
        const requesterName =
          auth.assistant.nickname ?? auth.assistant.full_name ?? auth.assistant.nim;
        await notificationService.dispatchByJabatanRule({
          eventKey: 'finance.request_created',
          ruleKey: 'kas.asisten',
          allowedLevels: ['CRUD'],
          title: 'Pengajuan Keuangan Baru',
          body: `${requesterName} mengajukan ${created.category} sebesar Rp${created.amount.toLocaleString('id-ID')}.`,
          actionUrl: '/keuangan',
          entityType: 'finance_transaction',
          entityId: created.id,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json({ transaction: created }, 201);
    }
  );

  router.patch(
    '/requests/:id/resubmit',
    requireUuidParam('id'),
    requireJabatanPermission('kas.pengajuan', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const txId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = CreateFinanceRequestInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input ajukan ulang tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, txId));

      const found = existing[0];
      if (!found) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Transaksi tidak ditemukan' },
          404
        );
      }

      if (found.requested_by !== auth.assistant.id) {
        return c.json(
          {
            error: 'FORBIDDEN',
            message: 'Anda hanya dapat mengajukan ulang pengajuan milik Anda sendiri',
          },
          403
        );
      }

      if (found.status !== 'Rejected') {
        return c.json(
          {
            error: 'INVALID_STATE',
            message: 'Hanya pengajuan berstatus Rejected yang dapat diajukan ulang',
          },
          409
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
            assistantId: auth.assistant.id,
            amount: parsed.data.amount,
            excludePendingTxId: txId,
          });
        } catch (err) {
          if (err instanceof DuesDomainError) {
            return c.json(
              { error: err.code, message: err.message },
              err.status
            );
          }
          throw err;
        }
      }

      const [updated] = await db
        .update(financeTransactions)
        .set({
          type: inferredType,
          category: parsed.data.category,
          proker_id: parsed.data.proker_id ?? null,
          source_or_target: parsed.data.source_or_target,
          amount: parsed.data.amount,
          transaction_date:
            parsed.data.transaction_date ?? found.transaction_date,
          description: parsed.data.description ?? null,
          proof_url:
            parsed.data.proof_url !== undefined
              ? parsed.data.proof_url
              : found.proof_url,
          status: 'Pending',
          rejection_note: null,
          approved_by: null,
          approved_at: null,
        })
        .where(eq(financeTransactions.id, txId))
        .returning();

      await auditService.record({
        entity_type: 'finance_transaction',
        entity_id: txId,
        action: 'RESUBMIT_FINANCE_REQUEST',
        performed_by: auth.assistant.nim,
      });

      if (notificationService && updated) {
        const requesterName =
          auth.assistant.nickname ?? auth.assistant.full_name ?? auth.assistant.nim;
        await notificationService.dispatchByJabatanRule({
          eventKey: 'finance.request_created',
          ruleKey: 'kas.asisten',
          allowedLevels: ['CRUD'],
          title: 'Pengajuan Ulang Keuangan',
          body: `${requesterName} mengajukan ulang ${updated.category} sebesar Rp${updated.amount.toLocaleString('id-ID')}.`,
          actionUrl: '/keuangan',
          entityType: 'finance_transaction',
          entityId: updated.id,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json({ transaction: updated }, 200);
    }
  );

  router.post(
    '/transactions/:id/approve',
    requireUuidParam('id'),
    requireJabatanPermission('kas.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const txId = c.req.param('id');

      const existing = await db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, txId));

      const found = existing[0];
      if (!found) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Transaksi tidak ditemukan' },
          404
        );
      }

      if (found.status !== 'Pending') {
        return c.json(
          {
            error: 'ALREADY_FINALIZED',
            message: `Transaksi sudah berstatus final (${found.status}) dan tidak dapat diproses ulang`,
          },
          409
        );
      }

      if (found.requested_by === auth.assistant.id) {
        return c.json(
          {
            error: 'SELF_APPROVAL_FORBIDDEN',
            message: 'Pengaju transaksi tidak dapat menyetujui pengajuannya sendiri',
          },
          403
        );
      }

      const now = new Date();
      let updated: typeof financeTransactions.$inferSelect | undefined;
      let markedDuesMonths: string[] = [];

      try {
        await db.transaction(async (tx) => {
          const [row] = await tx
            .update(financeTransactions)
            .set({
              status: 'Approved',
              rejection_note: null,
              approved_by: auth.assistant.id,
              approved_at: now,
            })
            .where(
              and(
                eq(financeTransactions.id, txId),
                eq(financeTransactions.status, 'Pending')
              )
            )
            .returning();

          if (!row) {
            throw new DuesDomainError(
              409,
              'ALREADY_FINALIZED',
              'Transaksi sudah diproses oleh approver lain'
            );
          }

          updated = row;

          if (row.category === 'Kas Asisten' && row.type === 'IN') {
            const allocation = await allocateDuesOnApproval(tx, {
              transactionId: row.id,
              requesterId: row.requested_by,
              amount: row.amount,
              approverId: auth.assistant.id,
              approvedAt: now,
            });
            markedDuesMonths = allocation.marked_months;
          }
        });
      } catch (err) {
        if (err instanceof DuesDomainError) {
          return c.json({ error: err.code, message: err.message }, err.status);
        }
        throw err;
      }

      await auditService.record({
        entity_type: 'finance_transaction',
        entity_id: txId,
        action: 'APPROVE_FINANCE_TRANSACTION',
        performed_by: auth.assistant.nim,
        details: {
          amount: found.amount,
          category: found.category,
          marked_dues_months: markedDuesMonths,
        },
      });

      if (notificationService && updated) {
        await notificationService.dispatchToAssistantIds({
          eventKey: 'finance.request_approved',
          assistantIds: [found.requested_by],
          title: 'Pengajuan Kas Disetujui',
          body: `Pengajuan ${found.category} sebesar Rp${found.amount.toLocaleString('id-ID')} telah disetujui.`,
          actionUrl: '/keuangan/pengajuan',
          entityType: 'finance_transaction',
          entityId: txId,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json(
        { transaction: updated, marked_dues_months: markedDuesMonths },
        200
      );
    }
  );

  router.post(
    '/transactions/:id/reject',
    requireUuidParam('id'),
    requireJabatanPermission('kas.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const txId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = RejectFinanceTransactionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Catatan penolakan wajib diisi',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, txId));

      const found = existing[0];
      if (!found) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Transaksi tidak ditemukan' },
          404
        );
      }

      if (found.status !== 'Pending') {
        return c.json(
          {
            error: 'ALREADY_FINALIZED',
            message: `Transaksi sudah berstatus final (${found.status}) dan tidak dapat diproses ulang`,
          },
          409
        );
      }

      if (found.requested_by === auth.assistant.id) {
        return c.json(
          {
            error: 'SELF_APPROVAL_FORBIDDEN',
            message: 'Pengaju transaksi tidak dapat memproses penolakan pengajuannya sendiri',
          },
          403
        );
      }

      const [updated] = await db
        .update(financeTransactions)
        .set({
          status: 'Rejected',
          rejection_note: parsed.data.rejection_note,
          approved_by: auth.assistant.id,
          approved_at: new Date(),
        })
        .where(
          and(
            eq(financeTransactions.id, txId),
            eq(financeTransactions.status, 'Pending')
          )
        )
        .returning();

      if (!updated) {
        return c.json(
          {
            error: 'ALREADY_FINALIZED',
            message: 'Transaksi sudah diproses oleh approver lain',
          },
          409
        );
      }

      await auditService.record({
        entity_type: 'finance_transaction',
        entity_id: txId,
        action: 'REJECT_FINANCE_TRANSACTION',
        performed_by: auth.assistant.nim,
        details: { rejection_note: parsed.data.rejection_note },
      });

      if (notificationService && updated) {
        await notificationService.dispatchToAssistantIds({
          eventKey: 'finance.request_rejected',
          assistantIds: [found.requested_by],
          title: 'Pengajuan Kas Ditolak',
          body: `Pengajuan ${found.category} sebesar Rp${found.amount.toLocaleString('id-ID')} ditolak: ${parsed.data.rejection_note}`,
          actionUrl: '/keuangan/pengajuan',
          entityType: 'finance_transaction',
          entityId: txId,
          actorAssistantId: auth.assistant.id,
        });
      }

      return c.json({ transaction: updated }, 200);
    }
  );

  router.get(
    '/dues',
    requireJabatanPermission('kas.asisten', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const periodKey = c.req.query('period')?.trim() || undefined;
      const search = c.req.query('search')?.trim() || undefined;
      const rawPaymentStatus = (
        c.req.query('payment_status') ?? 'ALL'
      ).trim();
      const paymentStatus =
        rawPaymentStatus === 'LUNAS' || rawPaymentStatus === 'BELUM_LUNAS'
          ? rawPaymentStatus
          : 'ALL';

      const data = await getDuesMatrixData(db, {
        periodKey,
        search,
        paymentStatus,
      });

      if (!data) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Periode iuran kas tidak ditemukan' },
          404
        );
      }

      return c.json(data, 200);
    }
  );

  router.put(
    '/dues/toggle',
    requireJabatanPermission('kas.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = ToggleAssistantDuesInputSchema.safeParse(body);
      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input iuran kas tidak valid',
          },
          400
        );
      }

      try {
        const result = await applyDuesUpdates(db, {
          periodKey: parsed.data.period_key,
          updates: [
            {
              assistant_id: parsed.data.assistant_id,
              month_key: parsed.data.month_key,
              is_paid: parsed.data.is_paid,
            },
          ],
          actorId: auth.assistant.id,
        });

        await auditService.record({
          entity_type: 'assistant_dues',
          entity_id: `${parsed.data.assistant_id}:${parsed.data.month_key}`,
          action: 'TOGGLE_ASSISTANT_DUES',
          performed_by: auth.assistant.nim,
          details: {
            period_key: result.period_key,
            month_key: parsed.data.month_key,
            is_paid: parsed.data.is_paid,
            created_transactions: result.created_transactions,
            reversed_transactions: result.reversed_transactions,
          },
        });

        if (notificationService && parsed.data.is_paid) {
          await notificationService.dispatchToAssistantIds({
            eventKey: 'finance.dues_checked',
            assistantIds: [parsed.data.assistant_id],
            title: 'Iuran Uang Kas Dicentang Lunas',
            body: `Pembayaran uang kas bulan ${parsed.data.month_key} telah ditandai lunas.`,
            actionUrl: '/keuangan/pengajuan',
            entityType: 'assistant_dues',
            entityId: `${parsed.data.assistant_id}:${parsed.data.month_key}`,
            actorAssistantId: auth.assistant.id,
          });
        }

        return c.json(result, 200);
      } catch (err) {
        if (err instanceof DuesDomainError) {
          return c.json(
            { error: err.code, message: err.message },
            err.status
          );
        }
        throw err;
      }
    }
  );

  router.put(
    '/dues/bulk',
    requireJabatanPermission('kas.asisten', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = BulkUpdateAssistantDuesInputSchema.safeParse(body);
      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Input pembaruan massal iuran kas tidak valid',
          },
          400
        );
      }

      try {
        const result = await applyDuesUpdates(db, {
          periodKey: parsed.data.period_key,
          updates: parsed.data.updates,
          actorId: auth.assistant.id,
        });

        await auditService.record({
          entity_type: 'assistant_dues',
          entity_id: result.period_key,
          action: 'BULK_UPDATE_ASSISTANT_DUES',
          performed_by: auth.assistant.nim,
          details: {
            period_key: result.period_key,
            updated_count: result.updated_count,
            created_transactions: result.created_transactions,
            reversed_transactions: result.reversed_transactions,
          },
        });

        if (notificationService) {
          const paidAssistantIds = Array.from(
            new Set(
              parsed.data.updates
                .filter((u) => u.is_paid)
                .map((u) => u.assistant_id)
            )
          );
          if (paidAssistantIds.length > 0) {
            await notificationService.dispatchToAssistantIds({
              eventKey: 'finance.dues_checked',
              assistantIds: paidAssistantIds,
              title: 'Iuran Uang Kas Dicentang Lunas',
              body: `Status pembayaran uang kas Anda pada periode ${result.period_key} telah diperbarui menjadi lunas.`,
              actionUrl: '/keuangan/pengajuan',
              entityType: 'assistant_dues',
              entityId: result.period_key,
              actorAssistantId: auth.assistant.id,
            });
          }
        }

        return c.json(result, 200);
      } catch (err) {
        if (err instanceof DuesDomainError) {
          return c.json(
            { error: err.code, message: err.message },
            err.status
          );
        }
        throw err;
      }
    }
  );

  router.get(
    '/dues/my-status',
    requireJabatanPermission('kas.pengajuan', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const periodKey = c.req.query('period')?.trim() || undefined;
      try {
        const status = await getAssistantDuesStatus(db, auth.assistant.id, {
          periodKey,
        });
        return c.json(status, 200);
      } catch (err) {
        if (err instanceof DuesDomainError) {
          return c.json({ error: err.code, message: err.message }, err.status);
        }
        throw err;
      }
    }
  );

  router.get(
    '/dues/period',
    requireJabatanPermission('settings.access', ['ALLOWED']),
    async (c) => {
      const periodKey = c.req.query('period')?.trim() || undefined;
      const period = await resolveDuesPeriod(db, periodKey);
      if (!period) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Periode iuran kas tidak ditemukan' },
          404
        );
      }
      return c.json({ period }, 200);
    }
  );

  router.patch(
    '/dues/period',
    requireJabatanPermission('settings.access', ['ALLOWED']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpdateDuesPeriodInputSchema.safeParse(body);
      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ??
              'Konfigurasi periode iuran kas tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(financeDuesPeriods)
        .where(eq(financeDuesPeriods.period_key, parsed.data.period_key));

      const now = new Date();
      let saved;
      if (existing[0]) {
        const [updated] = await db
          .update(financeDuesPeriods)
          .set({
            label: parsed.data.label ?? existing[0].label,
            start_month: parsed.data.start_month ?? existing[0].start_month,
            months_count: parsed.data.months_count ?? existing[0].months_count,
            monthly_amount:
              parsed.data.monthly_amount ?? existing[0].monthly_amount,
            is_active: parsed.data.is_active ?? existing[0].is_active,
            updated_at: now,
          })
          .where(eq(financeDuesPeriods.period_key, parsed.data.period_key))
          .returning();
        saved = updated;
      } else {
        const [created] = await db
          .insert(financeDuesPeriods)
          .values({
            period_key: parsed.data.period_key,
            label:
              parsed.data.label ??
              `Uang Kas Mobcomm ${parsed.data.period_key}`,
            start_month:
              parsed.data.start_month ??
              `${parsed.data.period_key.slice(0, 4)}-06`,
            months_count: parsed.data.months_count ?? 12,
            monthly_amount: parsed.data.monthly_amount ?? 15000,
            is_active: parsed.data.is_active ?? false,
          })
          .returning();
        saved = created;
      }

      await auditService.record({
        entity_type: 'finance_dues_period',
        entity_id: parsed.data.period_key,
        action: 'UPSERT_FINANCE_DUES_PERIOD',
        performed_by: auth.assistant.nim,
      });

      return c.json({ period: saved }, 200);
    }
  );

  return router;
}
