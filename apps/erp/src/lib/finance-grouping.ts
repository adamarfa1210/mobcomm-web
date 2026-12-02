import type { FinanceType } from '@mobcomm/shared';

export type TransactionPeriodMode = 'daily' | 'weekly' | 'monthly';
export type TransactionSortOrder = 'desc' | 'asc';

export interface GroupableTransaction {
  id: string;
  type: FinanceType;
  amount: number;
  transaction_date: string;
  created_at: string;
  status: 'Pending' | 'Approved' | 'Rejected';
}

export interface TransactionGroup<T extends GroupableTransaction> {
  key: string;
  title: string;
  subtitle?: string;
  items: T[];
  totalIn: number;
  totalOut: number;
  pendingCount: number;
}

const MONTH_SHORT_NAMES = [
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

const MONTH_LONG_NAMES = [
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

function parseIsoDateParts(dateStr: string): {
  year: number;
  month: number;
  day: number;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function getWeekBlockMeta(dateStr: string): {
  key: string;
  title: string;
  subtitle: string;
} {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) {
    return {
      key: `unknown-${dateStr}`,
      title: dateStr,
      subtitle: 'Tanggal tidak standar',
    };
  }

  const { year, month, day } = parts;
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const blockIndex = Math.floor((day - 1) / 7); // 0: 1-7, 1: 8-14, 2: 15-21, 3: 22-28, 4: 29-end
  const startDay = blockIndex * 7 + 1;
  const endDay = Math.min(startDay + 6, lastDayOfMonth);
  const monthShort = MONTH_SHORT_NAMES[month - 1] ?? String(month);
  const monthPadded = String(month).padStart(2, '0');

  const rangeText =
    startDay === endDay
      ? `${startDay} ${monthShort} ${year}`
      : `${startDay}–${endDay} ${monthShort} ${year}`;

  return {
    key: `${year}-${monthPadded}-W${blockIndex + 1}`,
    title: rangeText,
    subtitle: `Minggu ${blockIndex + 1}`,
  };
}

export function getMonthBlockMeta(dateStr: string): {
  key: string;
  title: string;
  subtitle?: string;
} {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) {
    return {
      key: `unknown-${dateStr}`,
      title: dateStr,
    };
  }

  const { year, month } = parts;
  const monthLong = MONTH_LONG_NAMES[month - 1] ?? String(month);
  const monthPadded = String(month).padStart(2, '0');

  return {
    key: `${year}-${monthPadded}`,
    title: `${monthLong} ${year}`,
  };
}

export function sortTransactionsByDate<T extends GroupableTransaction>(
  items: readonly T[],
  sortOrder: TransactionSortOrder
): T[] {
  const direction = sortOrder === 'desc' ? -1 : 1;
  return [...items].sort((a, b) => {
    const dateCmp = a.transaction_date.localeCompare(b.transaction_date);
    if (dateCmp !== 0) return dateCmp * direction;
    const createdCmp = a.created_at.localeCompare(b.created_at);
    if (createdCmp !== 0) return createdCmp * direction;
    return a.id.localeCompare(b.id) * direction;
  });
}

export function groupTransactionsByPeriod<T extends GroupableTransaction>(
  items: readonly T[],
  mode: TransactionPeriodMode,
  sortOrder: TransactionSortOrder,
  statusFilter: string
): TransactionGroup<T>[] {
  const sorted = sortTransactionsByDate(items, sortOrder);

  if (mode === 'daily') {
    return [
      {
        key: 'all',
        title: 'Semua Transaksi',
        items: sorted,
        totalIn: 0,
        totalOut: 0,
        pendingCount: 0,
      },
    ];
  }

  const groups = new Map<string, TransactionGroup<T>>();

  for (const tx of sorted) {
    const meta =
      mode === 'weekly'
        ? getWeekBlockMeta(tx.transaction_date)
        : getMonthBlockMeta(tx.transaction_date);

    let group = groups.get(meta.key);
    if (!group) {
      group = {
        key: meta.key,
        title: meta.title,
        subtitle: meta.subtitle,
        items: [],
        totalIn: 0,
        totalOut: 0,
        pendingCount: 0,
      };
      groups.set(meta.key, group);
    }

    group.items.push(tx);
    if (tx.status === 'Pending') {
      group.pendingCount += 1;
    }

    // In 'ALL' status view, sum Approved rows so group subtotals match Saldo Kas;
    // in explicit status filter (Pending / Rejected / Approved), sum matching rows directly.
    const includeInSubtotal =
      statusFilter !== 'ALL' || tx.status === 'Approved';
    if (includeInSubtotal) {
      if (tx.type === 'IN') group.totalIn += tx.amount;
      else group.totalOut += tx.amount;
    }
  }

  return Array.from(groups.values());
}
