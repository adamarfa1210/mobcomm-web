'use client';

export interface CashflowBarPoint {
  label: string;
  income: number;
  expense: number;
}

export interface GroupedBarChartProps {
  data: readonly CashflowBarPoint[];
  height?: number;
  showLegend?: boolean;
  incomeLabel?: string;
  expenseLabel?: string;
}

function formatAxisTick(value: number): string {
  if (value === 0) return '0';
  if (value >= 1_000_000) {
    const jt = value / 1_000_000;
    return Number.isInteger(jt) ? `${jt}jt` : `${jt.toFixed(1)}jt`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}rb`;
  }
  return String(value);
}

function formatRupiahShort(value: number): string {
  return `Rp ${value.toLocaleString('id-ID')}`;
}

export function GroupedBarChart({
  data,
  height = 170,
  showLegend = true,
  incomeLabel = 'Pemasukan (ACC)',
  expenseLabel = 'Pengeluaran (ACC)',
}: GroupedBarChartProps) {
  if (data.length === 0) {
    return (
      <div className="flex h-[170px] items-center justify-center rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8F9FA] text-[12px] text-[#6B7280]">
        Belum ada data arus kas yang disetujui.
      </div>
    );
  }

  const rawMax = Math.max(
    100_000,
    ...data.flatMap((d) => [d.income, d.expense])
  );
  const niceStep =
    rawMax <= 1_000_000
      ? 250_000
      : rawMax <= 3_000_000
        ? 1_000_000
        : rawMax <= 6_000_000
          ? 2_000_000
          : Math.ceil(rawMax / 3 / 1_000_000) * 1_000_000;
  const maxVal = niceStep * 3;
  const ticks = [maxVal, niceStep * 2, niceStep, 0];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-stretch gap-2" style={{ height }}>
        <div className="flex w-9 shrink-0 flex-col justify-between pb-5 text-right text-[11px] text-[#9CA3AF]">
          {ticks.map((tick) => (
            <span key={tick}>{formatAxisTick(tick)}</span>
          ))}
        </div>

        <div className="relative flex flex-1 flex-col">
          <div className="relative flex flex-1 items-end justify-around gap-2 border-b border-[#E5E7EB] px-2">
            {/* Horizontal grid lines */}
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              <div className="border-t border-[#F3F4F6]" />
              <div className="border-t border-[#F3F4F6]" />
              <div className="border-t border-[#F3F4F6]" />
              <div />
            </div>

            {data.map((point) => {
              const incomePct = Math.max(
                point.income > 0 ? 6 : 0,
                Math.round((point.income / maxVal) * 100)
              );
              const expensePct = Math.max(
                point.expense > 0 ? 6 : 0,
                Math.round((point.expense / maxVal) * 100)
              );

              return (
                <div
                  key={point.label}
                  className="relative z-10 flex h-full flex-1 items-end justify-center gap-1.5"
                >
                  <div
                    title={`${point.label} Pemasukan: ${formatRupiahShort(point.income)}`}
                    className="w-3 max-w-[18px] flex-1 rounded-t-md bg-[#56C288] transition-all hover:opacity-85 sm:w-4"
                    style={{ height: `${incomePct}%` }}
                  />
                  <div
                    title={`${point.label} Pengeluaran: ${formatRupiahShort(point.expense)}`}
                    className="w-3 max-w-[18px] flex-1 rounded-t-md bg-[#F4D03F] transition-all hover:opacity-85 sm:w-4"
                    style={{ height: `${expensePct}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex justify-around gap-2 px-2 pt-1.5">
            {data.map((point) => (
              <span
                key={point.label}
                className="flex-1 text-center text-[11px] font-medium text-[#6B7280]"
              >
                {point.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      {showLegend ? (
        <div className="flex flex-wrap items-center justify-center gap-5 text-[11px] text-[#4B5563]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#56C288]" />
            <span>{incomeLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#F4D03F]" />
            <span>{expenseLabel}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
