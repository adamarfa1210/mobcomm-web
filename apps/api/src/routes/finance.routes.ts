import {
  CreateDirectCashTransactionInputSchema,
  CreateFinanceRequestInputSchema,
  RejectFinanceTransactionInputSchema,
} from '@mobcomm/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  financeTransactions,
  jabatanPositions,
} from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';

export function createFinanceRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  async function enrichTransactions() {
    const rows = await db
      .select()
      .from(financeTransactions)
      .orderBy(desc(financeTransactions.created_at));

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

    return rows.map((tx) => ({
      ...tx,
      requester: assistantMap.get(tx.requested_by) ?? {
        id: tx.requested_by,
        nim: 'Unknown',
        full_name: 'Unknown',
        jabatan_name: '—',
      },
      approver: tx.approved_by
        ? (assistantMap.get(tx.approved_by) ?? null)
        : null,
    }));
  }

  router.get(
    '/summary',
    requireJabatanPermission('kas.asisten', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const allTx = await db.select().from(financeTransactions);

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

        const dateObj =
          tx.created_at instanceof Date
            ? tx.created_at
            : new Date(tx.created_at);
        const monthKey = `${dateObj.getUTCFullYear()}-${String(
          dateObj.getUTCMonth() + 1
        ).padStart(2, '0')}`;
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

      const [created] = await db
        .insert(financeTransactions)
        .values({
          type: inferredType,
          category: parsed.data.category,
          proker_id: parsed.data.proker_id ?? null,
          source_or_target: parsed.data.source_or_target,
          amount: parsed.data.amount,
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

      const [updated] = await db
        .update(financeTransactions)
        .set({
          type: inferredType,
          category: parsed.data.category,
          proker_id: parsed.data.proker_id ?? null,
          source_or_target: parsed.data.source_or_target,
          amount: parsed.data.amount,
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

      const [updated] = await db
        .update(financeTransactions)
        .set({
          status: 'Approved',
          rejection_note: null,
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
        action: 'APPROVE_FINANCE_TRANSACTION',
        performed_by: auth.assistant.nim,
        details: { amount: found.amount, category: found.category },
      });

      return c.json({ transaction: updated }, 200);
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

      return c.json({ transaction: updated }, 200);
    }
  );

  return router;
}
