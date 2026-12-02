import { describe, expect, it } from 'vitest';
import {
  getMonthBlockMeta,
  getWeekBlockMeta,
  groupTransactionsByPeriod,
  type GroupableTransaction,
} from '../../apps/erp/src/lib/finance-grouping.js';

describe('finance-grouping helpers', () => {
  it('computes 7-day monthly blocks (1-7, 8-14, 15-21, 22-28, 29-end) with date range labels', () => {
    expect(getWeekBlockMeta('2026-11-01')).toEqual({
      key: '2026-11-W1',
      title: '1–7 Nov 2026',
      subtitle: 'Minggu 1',
    });
    expect(getWeekBlockMeta('2026-11-07').key).toBe('2026-11-W1');
    expect(getWeekBlockMeta('2026-11-08')).toEqual({
      key: '2026-11-W2',
      title: '8–14 Nov 2026',
      subtitle: 'Minggu 2',
    });
    expect(getWeekBlockMeta('2026-11-15')).toEqual({
      key: '2026-11-W3',
      title: '15–21 Nov 2026',
      subtitle: 'Minggu 3',
    });
    expect(getWeekBlockMeta('2026-11-28')).toEqual({
      key: '2026-11-W4',
      title: '22–28 Nov 2026',
      subtitle: 'Minggu 4',
    });
    expect(getWeekBlockMeta('2026-11-30')).toEqual({
      key: '2026-11-W5',
      title: '29–30 Nov 2026',
      subtitle: 'Minggu 5',
    });
    expect(getWeekBlockMeta('2026-10-31')).toEqual({
      key: '2026-10-W5',
      title: '29–31 Okt 2026',
      subtitle: 'Minggu 5',
    });
    expect(getWeekBlockMeta('2028-02-29')).toEqual({
      key: '2028-02-W5',
      title: '29 Feb 2028',
      subtitle: 'Minggu 5',
    });
  });

  it('computes Indonesian month labels', () => {
    expect(getMonthBlockMeta('2026-06-04')).toEqual({
      key: '2026-06',
      title: 'Juni 2026',
    });
    expect(getMonthBlockMeta('2026-11-28')).toEqual({
      key: '2026-11',
      title: 'November 2026',
    });
  });

  it('groups weekly/monthly in desc and asc order and computes subtotals accurately', () => {
    const sample: GroupableTransaction[] = [
      {
        id: '1',
        type: 'IN',
        amount: 100000,
        transaction_date: '2026-11-02',
        created_at: '2026-11-02T10:00:00Z',
        status: 'Approved',
      },
      {
        id: '2',
        type: 'OUT',
        amount: 40000,
        transaction_date: '2026-11-05',
        created_at: '2026-11-05T10:00:00Z',
        status: 'Approved',
      },
      {
        id: '3',
        type: 'IN',
        amount: 250000,
        transaction_date: '2026-11-23',
        created_at: '2026-11-23T10:00:00Z',
        status: 'Approved',
      },
      {
        id: '4',
        type: 'OUT',
        amount: 50000,
        transaction_date: '2026-11-24',
        created_at: '2026-11-24T10:00:00Z',
        status: 'Pending',
      },
    ];

    const weeklyDesc = groupTransactionsByPeriod(sample, 'weekly', 'desc', 'ALL');
    expect(weeklyDesc.map((g) => g.key)).toEqual(['2026-11-W4', '2026-11-W1']);
    expect(weeklyDesc[0]!.title).toBe('22–28 Nov 2026');
    expect(weeklyDesc[0]!.totalIn).toBe(250000);
    expect(weeklyDesc[0]!.totalOut).toBe(0);
    expect(weeklyDesc[0]!.pendingCount).toBe(1);
    expect(weeklyDesc[0]!.items.map((x) => x.id)).toEqual(['4', '3']);

    const weeklyAsc = groupTransactionsByPeriod(sample, 'weekly', 'asc', 'ALL');
    expect(weeklyAsc.map((g) => g.key)).toEqual(['2026-11-W1', '2026-11-W4']);
    expect(weeklyAsc[0]!.items.map((x) => x.id)).toEqual(['1', '2']);

    const dailyAsc = groupTransactionsByPeriod(sample, 'daily', 'asc', 'ALL');
    expect(dailyAsc).toHaveLength(1);
    expect(dailyAsc[0]!.items.map((x) => x.id)).toEqual(['1', '2', '3', '4']);

    const monthlyApproved = groupTransactionsByPeriod(
      sample,
      'monthly',
      'desc',
      'ALL'
    );
    expect(monthlyApproved).toHaveLength(1);
    expect(monthlyApproved[0]!.title).toBe('November 2026');
    expect(monthlyApproved[0]!.totalIn).toBe(350000);
    expect(monthlyApproved[0]!.totalOut).toBe(40000);
    expect(monthlyApproved[0]!.pendingCount).toBe(1);

    const monthlyPendingOnly = groupTransactionsByPeriod(
      sample.filter((x) => x.status === 'Pending'),
      'monthly',
      'desc',
      'Pending'
    );
    expect(monthlyPendingOnly[0]!.totalIn).toBe(0);
    expect(monthlyPendingOnly[0]!.totalOut).toBe(50000);
  });
});
