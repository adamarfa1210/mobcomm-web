import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  assistantDuesPayments,
  assistants,
  financeDuesPeriods,
  financeTransactions,
  jabatanPositions,
  labDivisions,
  type FinanceDuesPeriodRow,
} from '../db/schema.js';

export type DbOrTx = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'delete'>;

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

const MONTH_FULL_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function getTodayJakartaDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
}

export interface DuesMonthColumn {
  month_key: string;
  label: string;
  full_label: string;
}

export function generatePeriodMonths(
  startMonth: string,
  monthsCount: number
): DuesMonthColumn[] {
  const [yearStr, monthStr] = startMonth.split('-');
  const startYear = Number(yearStr);
  const startMon = Number(monthStr);
  if (!startYear || !startMon) return [];

  const result: DuesMonthColumn[] = [];
  for (let i = 0; i < monthsCount; i++) {
    const totalMonths = startYear * 12 + (startMon - 1) + i;
    const year = Math.floor(totalMonths / 12);
    const monthIndex = totalMonths % 12; // 0-based
    const monthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    result.push({
      month_key: monthKey,
      label: MONTH_SHORT_ID[monthIndex] ?? monthKey,
      full_label: `${MONTH_FULL_ID[monthIndex] ?? monthKey} ${year}`,
    });
  }
  return result;
}

export interface DuesPaymentCell {
  is_paid: boolean;
  amount: number;
  paid_at: string | null;
  transaction_id: string | null;
}

export interface AssistantDuesRowDto {
  assistant_id: string;
  nim: string;
  full_name: string | null;
  display_name: string;
  profile_completed: boolean;
  jabatan_name: string;
  division_name: string | null;
  payments: Record<string, DuesPaymentCell>;
  paid_months_count: number;
  paid_amount: number;
  remaining_amount: number;
}

export interface DuesMatrixResponse {
  period: FinanceDuesPeriodRow;
  months: DuesMonthColumn[];
  summary: {
    period_key: string;
    assistant_count: number;
    paid_slots: number;
    total_slots: number;
    total_target: number;
    total_collected: number;
    total_remaining: number;
  };
  rows: AssistantDuesRowDto[];
}

export async function resolveDuesPeriod(
  db: DbOrTx,
  periodKey?: string
): Promise<FinanceDuesPeriodRow | null> {
  if (periodKey) {
    const rows = await db
      .select()
      .from(financeDuesPeriods)
      .where(eq(financeDuesPeriods.period_key, periodKey));
    return rows[0] ?? null;
  }
  const activeRows = await db
    .select()
    .from(financeDuesPeriods)
    .where(eq(financeDuesPeriods.is_active, true));
  if (activeRows[0]) return activeRows[0];
  const allRows = await db.select().from(financeDuesPeriods);
  return allRows[0] ?? null;
}

export async function getDuesMatrixData(
  db: AppDatabase,
  options: {
    periodKey?: string;
    search?: string;
    paymentStatus?: 'ALL' | 'LUNAS' | 'BELUM_LUNAS';
  } = {}
): Promise<DuesMatrixResponse | null> {
  const period = await resolveDuesPeriod(db, options.periodKey);
  if (!period) return null;

  const months = generatePeriodMonths(period.start_month, period.months_count);

  const [assistantRows, paymentRows] = await Promise.all([
    db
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
      .where(
        and(
          eq(assistants.status, 'Aktif'),
          eq(jabatanPositions.exclude_from_count, false)
        )
      ),
    db
      .select()
      .from(assistantDuesPayments)
      .where(eq(assistantDuesPayments.period_key, period.period_key)),
  ]);

  const paymentMap = new Map<string, typeof paymentRows[number]>();
  for (const p of paymentRows) {
    paymentMap.set(`${p.assistant_id}:${p.month_key}`, p);
  }

  const allRows: AssistantDuesRowDto[] = assistantRows
    .map(({ assistant, jabatan, division }) => {
      const payments: Record<string, DuesPaymentCell> = {};
      let paidMonthsCount = 0;
      let paidAmount = 0;

      for (const m of months) {
        const rec = paymentMap.get(`${assistant.id}:${m.month_key}`);
        const isPaid = Boolean(rec?.is_paid);
        const amount = isPaid ? (rec?.amount ?? period.monthly_amount) : period.monthly_amount;
        if (isPaid) {
          paidMonthsCount += 1;
          paidAmount += amount;
        }
        payments[m.month_key] = {
          is_paid: isPaid,
          amount,
          paid_at: rec?.paid_at ? rec.paid_at.toISOString() : null,
          transaction_id: rec?.transaction_id ?? null,
        };
      }

      const unpaidMonthsCount = Math.max(0, months.length - paidMonthsCount);
      const remainingAmount = unpaidMonthsCount * period.monthly_amount;
      const displayName = assistant.full_name?.trim() || assistant.nim;

      return {
        assistant_id: assistant.id,
        nim: assistant.nim,
        full_name: assistant.full_name,
        display_name: displayName,
        profile_completed: assistant.profile_completed,
        jabatan_name: jabatan.name,
        division_name: division?.name ?? null,
        payments,
        paid_months_count: paidMonthsCount,
        paid_amount: paidAmount,
        remaining_amount: remainingAmount,
      };
    })
    .sort((a, b) => {
      const byName = a.display_name.localeCompare(b.display_name, 'id');
      return byName !== 0 ? byName : a.nim.localeCompare(b.nim);
    });

  let totalPaidSlots = 0;
  let totalCollected = 0;
  let totalRemaining = 0;
  for (const row of allRows) {
    totalPaidSlots += row.paid_months_count;
    totalCollected += row.paid_amount;
    totalRemaining += row.remaining_amount;
  }

  const totalTarget = totalCollected + totalRemaining;
  const searchLower = (options.search ?? '').trim().toLowerCase();
  const statusFilter = options.paymentStatus ?? 'ALL';

  const filteredRows = allRows.filter((row) => {
    if (statusFilter === 'LUNAS' && row.remaining_amount !== 0) return false;
    if (statusFilter === 'BELUM_LUNAS' && row.remaining_amount === 0) {
      return false;
    }
    if (searchLower) {
      const hay = `${row.display_name} ${row.nim} ${row.division_name ?? ''}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  return {
    period,
    months,
    summary: {
      period_key: period.period_key,
      assistant_count: allRows.length,
      paid_slots: totalPaidSlots,
      total_slots: allRows.length * months.length,
      total_target: totalTarget,
      total_collected: totalCollected,
      total_remaining: totalRemaining,
    },
    rows: filteredRows,
  };
}

export class DuesDomainError extends Error {
  constructor(
    public readonly status: 400 | 404 | 409,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export async function applyDuesUpdates(
  db: AppDatabase,
  params: {
    periodKey?: string;
    updates: Array<{
      assistant_id: string;
      month_key: string;
      is_paid: boolean;
    }>;
    actorId: string;
  }
): Promise<{
  period_key: string;
  updated_count: number;
  created_transactions: number;
  reversed_transactions: number;
}> {
  return db.transaction(async (tx) => {
    const period = params.periodKey
      ? (
          await tx
            .select()
            .from(financeDuesPeriods)
            .where(eq(financeDuesPeriods.period_key, params.periodKey))
        )[0]
      : (
          await tx
            .select()
            .from(financeDuesPeriods)
            .where(eq(financeDuesPeriods.is_active, true))
        )[0];

    if (!period) {
      throw new DuesDomainError(
        404,
        'PERIOD_NOT_FOUND',
        'Periode iuran kas tidak ditemukan'
      );
    }

    const months = generatePeriodMonths(period.start_month, period.months_count);
    const monthLabelMap = new Map(months.map((m) => [m.month_key, m.full_label]));

    for (const u of params.updates) {
      if (!monthLabelMap.has(u.month_key)) {
        throw new DuesDomainError(
          400,
          'INVALID_DUES_MONTH',
          `Bulan ${u.month_key} tidak termasuk dalam periode ${period.period_key}`
        );
      }
    }

    const validAssistants = await tx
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
      validAssistants.map(({ assistant, jabatan }) => [
        assistant.id,
        { assistant, jabatan },
      ])
    );

    const existingPayments = await tx
      .select()
      .from(assistantDuesPayments)
      .where(eq(assistantDuesPayments.period_key, period.period_key));

    const existingMap = new Map(
      existingPayments.map((p) => [`${p.assistant_id}:${p.month_key}`, p])
    );

    const todayStr = getTodayJakartaDate();
    const now = new Date();
    let updatedCount = 0;
    let createdTransactions = 0;
    let reversedTransactions = 0;

    for (const u of params.updates) {
      const target = assistantMap.get(u.assistant_id);
      if (!target) {
        throw new DuesDomainError(
          404,
          'ASSISTANT_NOT_FOUND',
          'Asisten tidak ditemukan'
        );
      }
      if (
        target.assistant.status !== 'Aktif' ||
        target.jabatan.exclude_from_count
      ) {
        throw new DuesDomainError(
          400,
          'INVALID_ASSISTANT',
          'Hanya asisten aktif non-Admin yang dapat dicatat iuran kasnya'
        );
      }

      const key = `${u.assistant_id}:${u.month_key}`;
      const prev = existingMap.get(key);
      const assistantLabel =
        target.assistant.full_name?.trim() || target.assistant.nim;
      const monthLabel = monthLabelMap.get(u.month_key) ?? u.month_key;

      let nextTxId: string | null = prev?.transaction_id ?? null;

      if (u.is_paid) {
        if (!prev?.is_paid) {
          const [createdTx] = await tx
            .insert(financeTransactions)
            .values({
              type: 'IN',
              category: 'Kas Asisten',
              source_or_target: `Iuran Kas ${assistantLabel} (${monthLabel})`,
              amount: period.monthly_amount,
              transaction_date: todayStr,
              description: `Pembayaran iuran kas periode ${period.period_key} bulan ${u.month_key} (${target.assistant.nim})`,
              status: 'Approved',
              requested_by: params.actorId,
              approved_by: params.actorId,
              approved_at: now,
            })
            .returning();
          nextTxId = createdTx?.id ?? null;
          createdTransactions += 1;
        }

        const nextAmount = prev?.is_paid
          ? (prev.amount ?? period.monthly_amount)
          : period.monthly_amount;

        const [upserted] = await tx
          .insert(assistantDuesPayments)
          .values({
            assistant_id: u.assistant_id,
            period_key: period.period_key,
            month_key: u.month_key,
            is_paid: true,
            amount: nextAmount,
            paid_at: prev?.paid_at ?? now,
            transaction_id: nextTxId,
            updated_by: params.actorId,
            updated_at: now,
          })
          .onConflictDoUpdate({
            target: [
              assistantDuesPayments.assistant_id,
              assistantDuesPayments.period_key,
              assistantDuesPayments.month_key,
            ],
            set: {
              is_paid: true,
              amount: nextAmount,
              paid_at: prev?.paid_at ?? now,
              transaction_id: nextTxId,
              updated_by: params.actorId,
              updated_at: now,
            },
          })
          .returning();

        if (upserted) existingMap.set(key, upserted);
        updatedCount += 1;
      } else {
        if (prev?.is_paid && prev?.transaction_id) {
          const otherLinkedPaid = Array.from(existingMap.values()).filter(
            (p) =>
              p.is_paid &&
              p.transaction_id === prev.transaction_id &&
              `${p.assistant_id}:${p.month_key}` !== key
          );

          if (otherLinkedPaid.length > 0) {
            const [linkedTx] = await tx
              .select()
              .from(financeTransactions)
              .where(eq(financeTransactions.id, prev.transaction_id));
            if (linkedTx) {
              const reducedAmount =
                linkedTx.amount - (prev.amount ?? period.monthly_amount);
              if (reducedAmount > 0) {
                await tx
                  .update(financeTransactions)
                  .set({ amount: reducedAmount })
                  .where(eq(financeTransactions.id, prev.transaction_id));
              } else {
                await tx
                  .delete(financeTransactions)
                  .where(eq(financeTransactions.id, prev.transaction_id));
              }
            }
          } else {
            await tx
              .delete(financeTransactions)
              .where(eq(financeTransactions.id, prev.transaction_id));
          }
          reversedTransactions += 1;
        }

        const [upserted] = await tx
          .insert(assistantDuesPayments)
          .values({
            assistant_id: u.assistant_id,
            period_key: period.period_key,
            month_key: u.month_key,
            is_paid: false,
            amount: period.monthly_amount,
            paid_at: null,
            transaction_id: null,
            updated_by: params.actorId,
            updated_at: now,
          })
          .onConflictDoUpdate({
            target: [
              assistantDuesPayments.assistant_id,
              assistantDuesPayments.period_key,
              assistantDuesPayments.month_key,
            ],
            set: {
              is_paid: false,
              amount: period.monthly_amount,
              paid_at: null,
              transaction_id: null,
              updated_by: params.actorId,
              updated_at: now,
            },
          })
          .returning();

        if (upserted) existingMap.set(key, upserted);
        updatedCount += 1;
      }
    }

    return {
      period_key: period.period_key,
      updated_count: updatedCount,
      created_transactions: createdTransactions,
      reversed_transactions: reversedTransactions,
    };
  });
}

export interface AssistantDuesStatusResponse {
  eligible: boolean;
  ineligible_reason: string | null;
  period: FinanceDuesPeriodRow;
  months: DuesMonthColumn[];
  paid_months_count: number;
  unpaid_months: DuesMonthColumn[];
  pending_months_count: number;
  available_months: DuesMonthColumn[];
  max_request_months: number;
  max_request_amount: number;
}

export async function getAssistantDuesStatus(
  db: DbOrTx,
  assistantId: string,
  options: { periodKey?: string; excludePendingTxId?: string } = {}
): Promise<AssistantDuesStatusResponse> {
  const period = await resolveDuesPeriod(db, options.periodKey);
  if (!period) {
    throw new DuesDomainError(
      404,
      'PERIOD_NOT_FOUND',
      'Periode iuran kas aktif tidak ditemukan'
    );
  }

  const [assistantRow] = await db
    .select({
      assistant: assistants,
      jabatan: jabatanPositions,
    })
    .from(assistants)
    .innerJoin(
      jabatanPositions,
      eq(assistants.jabatan_id, jabatanPositions.id)
    )
    .where(eq(assistants.id, assistantId));

  if (!assistantRow) {
    throw new DuesDomainError(
      404,
      'ASSISTANT_NOT_FOUND',
      'Data asisten tidak ditemukan'
    );
  }

  let eligible = true;
  let ineligibleReason: string | null = null;
  if (assistantRow.assistant.status !== 'Aktif') {
    eligible = false;
    ineligibleReason =
      'Hanya akun asisten berstatus Aktif yang dapat mengajukan iuran uang kas.';
  } else if (assistantRow.jabatan.exclude_from_count) {
    eligible = false;
    ineligibleReason = `Jabatan ${assistantRow.jabatan.name} dikecualikan dari daftar iuran uang kas.`;
  }

  const months = generatePeriodMonths(period.start_month, period.months_count);

  const [paymentRows, pendingTxRows] = await Promise.all([
    db
      .select()
      .from(assistantDuesPayments)
      .where(
        and(
          eq(assistantDuesPayments.assistant_id, assistantId),
          eq(assistantDuesPayments.period_key, period.period_key),
          eq(assistantDuesPayments.is_paid, true)
        )
      ),
    db
      .select()
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.requested_by, assistantId),
          eq(financeTransactions.category, 'Kas Asisten'),
          eq(financeTransactions.type, 'IN'),
          eq(financeTransactions.status, 'Pending')
        )
      ),
  ]);

  const paidMonthKeys = new Set(paymentRows.map((p) => p.month_key));
  const unpaidMonths = months.filter((m) => !paidMonthKeys.has(m.month_key));

  const pendingMonthsCount = pendingTxRows
    .filter((tx) => tx.id !== options.excludePendingTxId)
    .reduce(
      (sum, tx) =>
        sum + Math.max(1, Math.ceil(tx.amount / period.monthly_amount)),
      0
    );

  const availableMonths = eligible
    ? unpaidMonths.slice(pendingMonthsCount)
    : [];
  const maxRequestMonths = availableMonths.length;
  const maxRequestAmount = maxRequestMonths * period.monthly_amount;

  return {
    eligible,
    ineligible_reason: ineligibleReason,
    period,
    months,
    paid_months_count: paidMonthKeys.size,
    unpaid_months: unpaidMonths,
    pending_months_count: pendingMonthsCount,
    available_months: availableMonths,
    max_request_months: maxRequestMonths,
    max_request_amount: maxRequestAmount,
  };
}

export async function validateKasAsistenRequest(
  db: DbOrTx,
  params: {
    assistantId: string;
    amount: number;
    excludePendingTxId?: string;
  }
): Promise<{
  period: FinanceDuesPeriodRow;
  requested_months: number;
  target_months: DuesMonthColumn[];
}> {
  const status = await getAssistantDuesStatus(db, params.assistantId, {
    excludePendingTxId: params.excludePendingTxId,
  });

  if (!status.eligible) {
    throw new DuesDomainError(
      400,
      'INELIGIBLE_DUES_REQUESTER',
      status.ineligible_reason ??
        'Akun Anda tidak termasuk dalam daftar iuran uang kas'
    );
  }

  if (status.max_request_months <= 0) {
    throw new DuesDomainError(
      400,
      'DUES_FULLY_COVERED',
      'Seluruh bulan iuran uang kas periode ini sudah lunas atau sedang menunggu persetujuan Bendahara'
    );
  }

  const tariff = status.period.monthly_amount;
  if (params.amount < tariff || params.amount % tariff !== 0) {
    throw new DuesDomainError(
      400,
      'INVALID_DUES_AMOUNT',
      `Nominal pengajuan Kas Asisten harus Rp ${tariff.toLocaleString('id-ID')} atau kelipatannya`
    );
  }

  const requestedMonths = params.amount / tariff;
  if (requestedMonths > status.max_request_months) {
    throw new DuesDomainError(
      400,
      'DUES_QUOTA_EXCEEDED',
      `Jumlah pengajuan (${requestedMonths} bulan) melebihi sisa kuota yang dapat dibayar (${status.max_request_months} bulan · maks Rp ${status.max_request_amount.toLocaleString('id-ID')})`
    );
  }

  return {
    period: status.period,
    requested_months: requestedMonths,
    target_months: status.available_months.slice(0, requestedMonths),
  };
}

export async function allocateDuesOnApproval(
  tx: DbOrTx,
  params: {
    transactionId: string;
    requesterId: string;
    amount: number;
    approverId: string;
    approvedAt: Date;
  }
): Promise<{
  period_key: string;
  marked_months: string[];
}> {
  const period = await resolveDuesPeriod(tx);
  if (!period) {
    throw new DuesDomainError(
      409,
      'PERIOD_NOT_FOUND',
      'Periode iuran kas aktif tidak ditemukan'
    );
  }

  const [requesterRow] = await tx
    .select({
      assistant: assistants,
      jabatan: jabatanPositions,
    })
    .from(assistants)
    .innerJoin(
      jabatanPositions,
      eq(assistants.jabatan_id, jabatanPositions.id)
    )
    .where(eq(assistants.id, params.requesterId));

  if (
    !requesterRow ||
    requesterRow.assistant.status !== 'Aktif' ||
    requesterRow.jabatan.exclude_from_count
  ) {
    throw new DuesDomainError(
      409,
      'INELIGIBLE_DUES_REQUESTER',
      'Pengaju bukan asisten aktif non-Admin yang tercatat di iuran uang kas'
    );
  }

  const tariff = period.monthly_amount;
  if (params.amount < tariff || params.amount % tariff !== 0) {
    throw new DuesDomainError(
      409,
      'TARIFF_MISMATCH',
      `Nominal pengajuan (Rp ${params.amount.toLocaleString('id-ID')}) tidak sesuai tarif uang kas aktif (Rp ${tariff.toLocaleString('id-ID')}/bulan). Silakan tolak pengajuan agar pengaju mengajukan ulang.`
    );
  }

  const slotsNeeded = params.amount / tariff;
  const months = generatePeriodMonths(period.start_month, period.months_count);

  const paidRows = await tx
    .select()
    .from(assistantDuesPayments)
    .where(
      and(
        eq(assistantDuesPayments.assistant_id, params.requesterId),
        eq(assistantDuesPayments.period_key, period.period_key),
        eq(assistantDuesPayments.is_paid, true)
      )
    );

  const paidSet = new Set(paidRows.map((p) => p.month_key));
  const unpaidMonths = months.filter((m) => !paidSet.has(m.month_key));

  if (unpaidMonths.length < slotsNeeded) {
    throw new DuesDomainError(
      409,
      'DUES_QUOTA_EXCEEDED',
      `Sisa bulan belum lunas milik pengaju tinggal ${unpaidMonths.length} bulan, tidak mencukupi untuk ${slotsNeeded} bulan.`
    );
  }

  const targetMonths = unpaidMonths.slice(0, slotsNeeded);
  for (const month of targetMonths) {
    await tx
      .insert(assistantDuesPayments)
      .values({
        assistant_id: params.requesterId,
        period_key: period.period_key,
        month_key: month.month_key,
        is_paid: true,
        amount: tariff,
        paid_at: params.approvedAt,
        transaction_id: params.transactionId,
        updated_by: params.approverId,
        updated_at: params.approvedAt,
      })
      .onConflictDoUpdate({
        target: [
          assistantDuesPayments.assistant_id,
          assistantDuesPayments.period_key,
          assistantDuesPayments.month_key,
        ],
        set: {
          is_paid: true,
          amount: tariff,
          paid_at: params.approvedAt,
          transaction_id: params.transactionId,
          updated_by: params.approverId,
          updated_at: params.approvedAt,
        },
      });
  }

  return {
    period_key: period.period_key,
    marked_months: targetMonths.map((m) => m.month_key),
  };
}
