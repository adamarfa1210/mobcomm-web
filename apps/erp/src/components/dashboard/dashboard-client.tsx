'use client';

import {
  ArrowRight,
  ChevronDown,
  Clock,
  FolderKanban,
  Pencil,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  GroupedBarChart,
  type CashflowBarPoint,
} from '@/components/ui/grouped-bar-chart';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';
import {
  prefetchRouteData,
  prefetchUrl,
  useRealtimeQuery,
} from '@/lib/realtime-cache';

export interface DashboardData {
  range: string;
  kpis: {
    active_assistants_count: number;
    onboarding_assistants_count: number;
    jabatan_count?: number;
    approved_cash_balance: number;
    approved_kas_asisten: number;
    surplus_amount?: number;
    active_prokers_count: number;
    pending_queues: {
      finance_pending_count: number;
      reset_password_pending_count: number;
      proker_progress_pending_count: number;
      total_pending_count: number;
    };
  };
  monthly_cashflow?: Array<{
    month: string;
    label: string;
    income: number;
    expense: number;
  }>;
  active_prokers: Array<{
    id: string;
    name: string;
    lead_name: string;
    start_date: string | null;
    end_date: string | null;
    total_tasks: number;
    done_tasks: number;
    percentage: number;
    pending_progress_count?: number;
    division_names?: string[];
  }>;
  upcoming_events: Array<{
    id: string;
    title: string;
    location?: string | null;
    start_date: string;
    end_date?: string;
    category: string;
  }>;
  recent_news: Array<{
    id: string;
    title: string;
    category: string;
    target_audience: 'INTERNAL' | 'PUBLIC' | 'BOTH';
    author_name: string;
    is_featured: boolean;
    created_at?: string;
  }>;
}

const RANGE_TABS: readonly UnderlineTabItem[] = [
  { id: 'MONTH', label: 'Bulan Ini' },
  { id: 'SEMESTER', label: 'Semester' },
  { id: 'ALL', label: 'Semua' },
];

const DASHBOARD_TOPICS = [
  'dashboard',
  'finance',
  'prokers',
  'assistants',
  'calendar',
  'news',
  'reset-password',
] as const;

const MONTHS_SHORT_ID = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MEI',
  'JUN',
  'JUL',
  'AGT',
  'SEP',
  'OKT',
  'NOV',
  'DES',
] as const;

const DATE_TILE_TONES = [
  'bg-[#EFF6FF] text-[#2563EB]',
  'bg-[#FEF3C7] text-[#B45309]',
  'bg-[#ECFDF5] text-[#15803D]',
] as const;

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function formatCompactRupiah(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount >= 0 ? '+' : '-';
  if (abs >= 1_000_000) {
    const jt = abs / 1_000_000;
    return `${sign}Rp ${Number.isInteger(jt) ? jt : jt.toFixed(1)} Jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${Math.round(abs / 1_000)} Rb`;
  }
  return `${sign}Rp ${abs}`;
}

function parseDateBadge(dateStr: string): { day: string; month: string } {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    return { day: '--', month: 'AGD' };
  }
  return {
    day: String(d.getUTCDate()).padStart(2, '0'),
    month: MONTHS_SHORT_ID[d.getUTCMonth()] ?? 'BLN',
  };
}

function getAudienceBadgeStyle(audience: 'INTERNAL' | 'PUBLIC' | 'BOTH'): string {
  switch (audience) {
    case 'INTERNAL':
      return 'bg-[#FEF3C7] text-[#B45309]';
    case 'PUBLIC':
      return 'bg-[#ECFDF5] text-[#15803D]';
    case 'BOTH':
    default:
      return 'bg-[#EFF6FF] text-[#2563EB]';
  }
}

function getProgressBarColor(index: number, percentage: number): string {
  if (percentage >= 70) return 'bg-[#2563EB]';
  if (index % 3 === 1) return 'bg-[#22C55E]';
  if (index % 3 === 2) return 'bg-[#F59E0B]';
  return 'bg-[#2563EB]';
}

function getProgressTextColor(percentage: number): string {
  if (percentage >= 70) return 'text-[#2563EB]';
  if (percentage >= 45) return 'text-[#15803D]';
  return 'text-[#B45309]';
}

export function DashboardClient({
  initialData,
}: {
  initialData: DashboardData | null;
}) {
  const [range, setRange] = useState<string>('MONTH');

  const { data, error, isLoading, refresh } = useRealtimeQuery<DashboardData>(
    `/api/dashboard?range=${encodeURIComponent(range)}`,
    {
      topics: DASHBOARD_TOPICS,
      initialData: range === 'MONTH' ? initialData : null,
      keepPreviousData: true,
      staleTimeMs: 4000,
    }
  );

  const kpis = data?.kpis ?? {
    active_assistants_count: 0,
    onboarding_assistants_count: 0,
    jabatan_count: 0,
    approved_cash_balance: 0,
    approved_kas_asisten: 0,
    surplus_amount: 0,
    active_prokers_count: 0,
    pending_queues: {
      finance_pending_count: 0,
      reset_password_pending_count: 0,
      proker_progress_pending_count: 0,
      total_pending_count: 0,
    },
  };

  const chartSeries: CashflowBarPoint[] = (data?.monthly_cashflow ?? []).map(
    (m) => ({
      label: m.label,
      income: m.income,
      expense: m.expense,
    })
  );

  const surplusAmount = data?.kpis.surplus_amount ?? 0;

  return (
    <div className="space-y-5">
      {/* Header Row (05. Dashboard Utama) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Dashboard Utama Lab Mobcomm
        </h1>

        <Link
          href="/keuangan/pengajuan"
          onMouseEnter={() => prefetchRouteData('/keuangan/pengajuan')}
          onFocus={() => prefetchRouteData('/keuangan/pengajuan')}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 text-[13px] font-semibold text-[#111827] shadow-2xs transition-colors hover:bg-[#F8F9FA]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.8} />
          <span>Pengajuan Kas</span>
        </Link>
      </div>

      {/* Period Indicator + Range Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] pb-0">
        <div className="flex items-center gap-2.5 pb-2.5">
          <span className="text-[12px] font-medium text-[#6B7280]">
            Periode
          </span>
          <div className="inline-flex h-8 items-center gap-2 rounded-full border border-[#E5E7EB] bg-white px-3 text-[12px] font-semibold text-[#111827]">
            <span>2025 / 2026</span>
            <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
            <span className="font-medium text-[#4B5563]">Aktif</span>
            <ChevronDown
              className="h-3.5 w-3.5 text-[#9CA3AF]"
              strokeWidth={1.75}
            />
          </div>
        </div>

        <div className="-mb-px">
          <UnderlineTabs
            tabs={RANGE_TABS}
            activeTab={range}
            onTabChange={setRange}
            onTabHover={(tabId) =>
              void prefetchUrl(`/api/dashboard?range=${encodeURIComponent(tabId)}`)
            }
          />
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#DC2626]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="rounded-lg border border-[#FECACA] bg-white px-3 py-1 text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2]"
          >
            Coba Lagi
          </button>
        </div>
      ) : null}

      {isLoading && !data ? (
        <div
          aria-busy="true"
          aria-label="Memuat Dashboard"
          className="space-y-4"
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="h-[270px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
            <div className="h-[270px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
            <div className="h-[270px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="h-[220px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
            <div className="h-[220px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
          </div>
        </div>
      ) : (
        <>
          {/* Row 1: 3 Columns — Ringkasan Operasional Lab | Arus Kas Lab | Progres Proker Aktif */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Card 1: Ringkasan Operasional Lab */}
            <section className="flex min-w-0 flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="min-w-0">
                <h2 className="text-[14px] font-bold text-[#111827]">
                  Ringkasan Operasional Lab
                </h2>

                <div className="mt-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-2.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563]">
                        <Wallet className="h-4 w-4" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-semibold text-[#111827]">
                          Saldo Kas (ACC)
                        </div>
                        <div className="truncate text-[11px] text-[#6B7280]">
                          Transaksi Approved
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-[12.5px] font-bold whitespace-nowrap text-[#111827]">
                        {formatRupiah(kpis.approved_cash_balance)}
                      </div>
                      <div className="text-[10.5px] font-medium whitespace-nowrap text-[#15803D]">
                        Kas: {formatRupiah(kpis.approved_kas_asisten)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-2.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563]">
                        <Users className="h-4 w-4" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-semibold text-[#111827]">
                          Asisten Aktif
                        </div>
                        <div className="truncate text-[11px] text-[#6B7280]">
                          Login NIM terverifikasi
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-[12.5px] font-bold whitespace-nowrap text-[#111827]">
                        {kpis.active_assistants_count} Asisten
                      </div>
                      <div className="text-[10.5px] whitespace-nowrap text-[#6B7280]">
                        {kpis.onboarding_assistants_count > 0
                          ? `${kpis.onboarding_assistants_count} Onboarding`
                          : `${kpis.jabatan_count ?? 0} Jabatan Lab`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-2.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#2563EB]">
                        <Clock className="h-4 w-4" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-semibold text-[#111827]">
                          Antrean Pending
                        </div>
                        <div className="truncate text-[11px] text-[#6B7280]">
                          Kas {kpis.pending_queues.finance_pending_count} ·
                          Reset{' '}
                          {kpis.pending_queues.reset_password_pending_count} ·
                          Proker{' '}
                          {kpis.pending_queues.proker_progress_pending_count}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-[12.5px] font-bold whitespace-nowrap text-[#2563EB]">
                        {kpis.pending_queues.total_pending_count} Tiket
                      </div>
                      <div className="text-[10.5px] whitespace-nowrap text-[#6B7280]">
                        Perlu tinjauan
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <Link
                href="/keuangan"
                onMouseEnter={() => prefetchRouteData('/keuangan')}
                onFocus={() => prefetchRouteData('/keuangan')}
                className="mt-3.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-[12px] font-semibold text-[#111827] transition-colors hover:bg-[#F8F9FA]"
              >
                <Pencil className="h-3.5 w-3.5 text-[#4B5563]" strokeWidth={1.75} />
                <span>Kelola Rekap Keuangan</span>
              </Link>
            </section>

            {/* Card 2: Arus Kas Lab (Approved) */}
            <section className="flex min-w-0 flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[13.5px] font-bold whitespace-nowrap text-[#111827]">
                  Arus Kas Lab (ACC)
                </h2>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                    surplusAmount >= 0
                      ? 'bg-[#EFF6FF] text-[#2563EB]'
                      : 'bg-[#FEF2F2] text-[#DC2626]'
                  }`}
                >
                  {formatCompactRupiah(surplusAmount)}{' '}
                  {surplusAmount >= 0 ? 'Surplus' : 'Defisit'}
                </span>
              </div>

              <div className="mt-4 min-w-0">
                <GroupedBarChart data={chartSeries} height={176} />
              </div>
            </section>

            {/* Card 3: Progres Proker Aktif (Paused Hidden per ADR-010) */}
            <section className="flex min-w-0 flex-col rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-bold text-[#111827]">
                  Progres Proker Aktif
                </h2>
                <Link
                  href="/proker"
                  onMouseEnter={() => prefetchRouteData('/proker')}
                  onFocus={() => prefetchRouteData('/proker')}
                  className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold whitespace-nowrap text-[#2563EB] hover:underline"
                >
                  <span>Direktori</span>
                  <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                </Link>
              </div>

              {(data?.active_prokers ?? []).length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                  <FolderKanban
                    className="h-7 w-7 text-[#9CA3AF]"
                    strokeWidth={1.5}
                  />
                  <p className="mt-2 text-[12px] text-[#6B7280]">
                    Belum ada program kerja berstatus Sedang Berjalan.
                  </p>
                </div>
              ) : (
                <div className="mt-3.5 space-y-2.5">
                  {(data?.active_prokers ?? []).slice(0, 3).map((proker, idx) => (
                    <Link
                      key={proker.id}
                      href={`/proker/${proker.id}`}
                      onMouseEnter={() => prefetchRouteData(`/proker/${proker.id}`)}
                      onFocus={() => prefetchRouteData(`/proker/${proker.id}`)}
                      className="block rounded-xl border border-[#EAECF0] bg-[#F8F9FA] p-3 transition-colors hover:bg-[#F3F4F6]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-bold text-[#111827]">
                          {proker.name}
                        </span>
                        <span
                          className={`shrink-0 text-[12px] font-semibold whitespace-nowrap ${getProgressTextColor(
                            proker.percentage
                          )}`}
                        >
                          {proker.percentage}% Done
                        </span>
                      </div>

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                        <div
                          className={`h-full rounded-full ${getProgressBarColor(
                            idx,
                            proker.percentage
                          )}`}
                          style={{ width: `${proker.percentage}%` }}
                        />
                      </div>

                      <div className="mt-2 truncate text-[11px] text-[#6B7280]">
                        {proker.done_tasks}/{proker.total_tasks} task selesai
                        {proker.pending_progress_count
                          ? ` · ${proker.pending_progress_count} butuh ACC progres`
                          : proker.end_date
                            ? ` · Tenggat ${proker.end_date}`
                            : ` · Ketua: ${proker.lead_name}`}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Row 2: 2 Columns — Agenda Lab Terdekat | Berita & Aktivitas Terbaru */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Agenda Lab Terdekat */}
            <section className="min-w-0 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-bold text-[#111827]">
                  Agenda Lab Terdekat (Google Calendar)
                </h2>
                <Link
                  href="/kalender"
                  onMouseEnter={() => prefetchRouteData('/kalender')}
                  onFocus={() => prefetchRouteData('/kalender')}
                  className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold whitespace-nowrap text-[#2563EB] hover:underline"
                >
                  <span>Kalender</span>
                  <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                </Link>
              </div>

              {(data?.upcoming_events ?? []).length === 0 ? (
                <div className="py-8 text-center text-[12px] text-[#6B7280]">
                  Belum ada agenda terdekat yang terjadwal.
                </div>
              ) : (
                <ul className="mt-3.5 space-y-2.5">
                  {(data?.upcoming_events ?? []).slice(0, 3).map((ev, idx) => {
                    const badge = parseDateBadge(ev.start_date);
                    return (
                      <li key={ev.id}>
                        <Link
                          href="/kalender"
                          onMouseEnter={() => prefetchRouteData('/kalender')}
                          className="flex items-center gap-3 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-3 py-2.5 transition-colors hover:bg-[#F3F4F6]"
                        >
                          <div
                            className={`flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg leading-none font-bold ${
                              DATE_TILE_TONES[idx % DATE_TILE_TONES.length]
                            }`}
                          >
                            <span className="text-[13px]">{badge.day}</span>
                            <span className="mt-0.5 text-[9px] tracking-wider uppercase">
                              {badge.month}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-[#111827]">
                              {ev.title}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[#6B7280]">
                              {ev.start_date}
                              {ev.location ? ` · ${ev.location}` : ''}
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Berita & Aktivitas Terbaru */}
            <section className="min-w-0 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-bold text-[#111827]">
                  Berita &amp; Aktivitas Terbaru
                </h2>
                <Link
                  href="/berita"
                  onMouseEnter={() => prefetchRouteData('/berita')}
                  onFocus={() => prefetchRouteData('/berita')}
                  className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold whitespace-nowrap text-[#2563EB] hover:underline"
                >
                  <span>Lihat Semua</span>
                  <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                </Link>
              </div>

              {(data?.recent_news ?? []).length === 0 ? (
                <div className="py-8 text-center text-[12px] text-[#6B7280]">
                  Belum ada berita terbaru yang dipublikasikan.
                </div>
              ) : (
                <ul className="mt-3.5 space-y-2.5">
                  {(data?.recent_news ?? []).slice(0, 3).map((news) => (
                    <li key={news.id}>
                      <Link
                        href="/berita"
                        onMouseEnter={() => prefetchRouteData('/berita')}
                        className="block rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-3.5 py-2.5 transition-colors hover:bg-[#F3F4F6]"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${getAudienceBadgeStyle(
                              news.target_audience
                            )}`}
                          >
                            {news.target_audience}
                          </span>
                          <span className="truncate text-[13px] font-semibold text-[#111827]">
                            {news.title}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-[11px] text-[#6B7280]">
                          Dipublikasikan oleh {news.author_name} ·{' '}
                          {news.category}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
