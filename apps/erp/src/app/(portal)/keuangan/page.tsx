'use client';

import type { FinanceCategory, FinanceType } from '@mobcomm/shared';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Plus,
  Receipt,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Fragment,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { Dropzone } from '@/components/ui/dropzone';
import {
  GroupedBarChart,
  type CashflowBarPoint,
} from '@/components/ui/grouped-bar-chart';
import { ProofViewer } from '@/components/ui/proof-viewer';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';
import {
  groupTransactionsByPeriod,
  type TransactionPeriodMode,
  type TransactionSortOrder,
} from '@/lib/finance-grouping';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';
import { uploadMediaFile } from '@/lib/upload-media';

interface FinanceSummary {
  total_balance: number;
  total_income: number;
  total_expense: number;
  kas_asisten_collected: number;
  net_profit: number;
  pending_count: number;
}

interface CashflowPoint {
  month: string;
  income: number;
  expense: number;
}

interface FinanceTransactionItem {
  id: string;
  type: FinanceType;
  category: FinanceCategory;
  proker_id: string | null;
  source_or_target: string;
  amount: number;
  transaction_date: string;
  running_balance: number | null;
  description: string | null;
  proof_url: string | null;
  status: 'Pending' | 'Approved' | 'Rejected';
  rejection_note: string | null;
  created_at: string;
  requester: {
    id: string;
    nim: string;
    full_name: string;
    jabatan_name: string;
  };
  approver: {
    id: string;
    nim: string;
    full_name: string;
  } | null;
}

interface DuesMonthColumn {
  month_key: string;
  label: string;
  full_label: string;
}

interface AssistantDuesRow {
  assistant_id: string;
  nim: string;
  full_name: string | null;
  display_name: string;
  profile_completed: boolean;
  jabatan_name: string;
  division_name: string | null;
  payments: Record<
    string,
    {
      is_paid: boolean;
      amount: number;
      paid_at: string | null;
      transaction_id: string | null;
    }
  >;
  paid_months_count: number;
  paid_amount: number;
  remaining_amount: number;
}

interface DuesMatrixData {
  period: {
    period_key: string;
    label: string;
    start_month: string;
    months_count: number;
    monthly_amount: number;
  };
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
  rows: AssistantDuesRow[];
}

const KEUANGAN_PAGE_TABS: readonly UnderlineTabItem[] = [
  { id: 'ringkasan', label: 'Ringkasan & Arus Kas' },
  { id: 'transaksi', label: 'Transaksi & Persetujuan' },
  { id: 'iuran', label: 'Iuran Uang Kas' },
];

const DUES_STATUS_TABS: readonly UnderlineTabItem[] = [
  { id: 'ALL', label: 'Semua' },
  { id: 'LUNAS', label: 'Lunas' },
  { id: 'BELUM_LUNAS', label: 'Belum Lunas' },
];

function getTodayJakartaDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
}

function formatTransactionDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const DETAIL_MODAL_TABS: readonly UnderlineTabItem[] = [
  { id: 'info', label: 'Info Transaksi' },
  { id: 'nota', label: 'Bukti Nota' },
];

const MONTH_LABELS = [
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

function formatMonthShort(monthKey: string): string {
  const parts = monthKey.split('-');
  const idx = Number(parts[1]) - 1;
  return MONTH_LABELS[idx] ?? monthKey;
}

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

export default function KasAsistenPage() {
  const { permissions } = useAuth();
  const canCrud = permissions['kas.asisten'] === 'CRUD';

  const [activeTab, setActiveTab] = useState<string>('ringkasan');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [periodMode, setPeriodMode] = useState<TransactionPeriodMode>('daily');
  const [sortOrder, setSortOrder] = useState<TransactionSortOrder>('desc');
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({});
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15R Modal Catat Kas
  const [catatModalOpen, setCatatModalOpen] = useState(false);
  const [catatTitle, setCatatTitle] = useState('');
  const [catatType, setCatatType] = useState<FinanceType>('IN');
  const [catatCategory, setCatatCategory] =
    useState<FinanceCategory>('Kas Asisten');
  const [catatAmount, setCatatAmount] = useState('');
  const [catatDate, setCatatDate] = useState(getTodayJakartaDate);
  const [catatDescription, setCatatDescription] = useState('');
  const [catatProofFile, setCatatProofFile] = useState<File | null>(null);
  const [catatSubmitting, setCatatSubmitting] = useState(false);

  // Iuran Uang Kas Tab
  const [duesSearch, setDuesSearch] = useState('');
  const [duesFilter, setDuesFilter] = useState<string>('ALL');
  const [togglingCell, setTogglingCell] = useState<string | null>(null);

  // 15E-A / 15E-B Modal Detail Transaksi & Bukti Nota
  const [selectedTx, setSelectedTx] = useState<FinanceTransactionItem | null>(
    null
  );
  const [detailTab, setDetailTab] = useState<string>('info');
  const [rejectionNote, setRejectionNote] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  const {
    data: sumData,
    isLoading: sumLoading,
    refresh: refreshSummary,
  } = useRealtimeQuery<{
    summary: FinanceSummary;
    cashflow_series: CashflowPoint[];
  }>('/api/finance/summary', {
    topics: ['finance'],
    staleTimeMs: 4000,
  });

  const {
    data: txData,
    isLoading: txLoading,
    refresh: refreshTransactions,
  } = useRealtimeQuery<{ transactions: FinanceTransactionItem[] }>(
    '/api/finance/transactions',
    {
      topics: ['finance'],
      staleTimeMs: 4000,
    }
  );

  const {
    data: duesData,
    isLoading: duesLoading,
    refresh: refreshDues,
  } = useRealtimeQuery<DuesMatrixData>('/api/finance/dues', {
    topics: ['finance'],
    staleTimeMs: 4000,
  });

  const loading = sumLoading || txLoading;
  const summary: FinanceSummary = sumData?.summary ?? {
    total_balance: 0,
    total_income: 0,
    total_expense: 0,
    kas_asisten_collected: 0,
    net_profit: 0,
    pending_count: 0,
  };
  const cashflowSeries = useMemo(
    () => sumData?.cashflow_series ?? [],
    [sumData]
  );
  const transactions = useMemo(() => txData?.transactions ?? [], [txData]);

  async function loadFinanceData() {
    invalidateTopics(['finance', 'dashboard']);
    await Promise.all([
      refreshSummary(),
      refreshTransactions(),
      refreshDues(),
    ]);
  }

  const filteredDuesRows = useMemo(() => {
    const rows = duesData?.rows ?? [];
    const q = duesSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (duesFilter === 'LUNAS' && row.remaining_amount !== 0) return false;
      if (duesFilter === 'BELUM_LUNAS' && row.remaining_amount === 0) {
        return false;
      }
      if (q) {
        const hay = `${row.display_name} ${row.nim} ${row.division_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [duesData, duesSearch, duesFilter]);

  async function handleToggleDues(
    assistantId: string,
    monthKey: string,
    nextPaid: boolean
  ) {
    if (!canCrud || !duesData) return;
    const cellKey = `${assistantId}:${monthKey}`;
    setTogglingCell(cellKey);
    setFeedback(null);
    try {
      const res = await fetch('/api/finance/dues/toggle', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          assistant_id: assistantId,
          period_key: duesData.period.period_key,
          month_key: monthKey,
          is_paid: nextPaid,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal memperbarui status iuran kas',
        });
        return;
      }
      await loadFinanceData();
    } finally {
      setTogglingCell(null);
    }
  }

  const txStatusTabs: readonly UnderlineTabItem[] = useMemo(() => {
    const pendingCount = transactions.filter(
      (t) => t.status === 'Pending'
    ).length;
    return [
      { id: 'ALL', label: 'Semua' },
      { id: 'Pending', label: `Pending (${pendingCount})` },
      { id: 'Approved', label: 'Approved' },
      { id: 'Rejected', label: 'Rejected' },
    ];
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (statusFilter !== 'ALL' && tx.status !== statusFilter) {
        return false;
      }
      if (q) {
        return (
          tx.source_or_target.toLowerCase().includes(q) ||
          tx.requester.full_name.toLowerCase().includes(q) ||
          tx.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [transactions, statusFilter, searchQuery]);

  const groupedTransactions = useMemo(
    () =>
      groupTransactionsByPeriod(
        filteredTransactions,
        periodMode,
        sortOrder,
        statusFilter
      ),
    [filteredTransactions, periodMode, sortOrder, statusFilter]
  );

  function toggleGroupCollapse(groupKey: string) {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }));
  }

  const chartData: CashflowBarPoint[] = useMemo(() => {
    return cashflowSeries.map((pt) => ({
      label: formatMonthShort(pt.month),
      income: pt.income,
      expense: pt.expense,
    }));
  }, [cashflowSeries]);

  async function handleCatatKasSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const parsedAmount = Number(catatAmount.replace(/[^0-9]/g, ''));
    if (!catatTitle.trim() || !parsedAmount || parsedAmount <= 0) {
      setFeedback({
        type: 'error',
        text: 'Judul transaksi dan nominal valid wajib diisi',
      });
      return;
    }

    setCatatSubmitting(true);
    try {
      let proofUrl: string | null = null;
      if (catatProofFile) {
        try {
          proofUrl = await uploadMediaFile(catatProofFile, 'finance-proofs');
        } catch (err) {
          setFeedback({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Gagal mengunggah bukti nota',
          });
          return;
        }
      }

      const res = await fetch('/api/finance/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          type: catatType,
          category: catatCategory,
          source_or_target: catatTitle.trim(),
          amount: parsedAmount,
          transaction_date: catatDate || undefined,
          description: catatDescription.trim() || null,
          proof_url: proofUrl,
          status: 'Approved',
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal mencatat transaksi kas',
        });
        return;
      }

      setCatatModalOpen(false);
      setCatatTitle('');
      setCatatAmount('');
      setCatatDate(getTodayJakartaDate());
      setCatatDescription('');
      setCatatProofFile(null);
      setFeedback({
        type: 'success',
        text: 'Transaksi kas berhasil dicatat dan saldo kas telah diperbarui.',
      });
      await loadFinanceData();
    } finally {
      setCatatSubmitting(false);
    }
  }

  async function handleApproveTx(txId: string) {
    setReviewSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/finance/transactions/${txId}/approve`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyetujui transaksi',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Transaksi disetujui (Approved) dan dihitung ke dalam Saldo Kas.',
      });
      setSelectedTx(null);
      await loadFinanceData();
    } finally {
      setReviewSubmitting(false);
    }
  }

  async function handleRejectTx(txId: string) {
    if (rejectionNote.trim().length < 3) {
      setFeedback({
        type: 'error',
        text: 'Catatan penolakan wajib diisi minimal 3 karakter',
      });
      return;
    }

    setReviewSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/finance/transactions/${txId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ rejection_note: rejectionNote.trim() }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menolak transaksi',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Transaksi ditolak (Rejected) dengan catatan untuk pengaju.',
      });
      setSelectedTx(null);
      setRejectionNote('');
      await loadFinanceData();
    } finally {
      setReviewSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Kas Asisten
        </h1>
        {canCrud ? (
          <button
            type="button"
            onClick={() => setCatatModalOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#111827]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Catat Kas</span>
          </button>
        ) : null}
      </div>

      <UnderlineTabs
        tabs={KEUANGAN_PAGE_TABS}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />

      {feedback ? (
        <div
          className={`rounded-lg px-4 py-2.5 text-[13px] font-medium ${
            feedback.type === 'success'
              ? 'bg-[#ECFDF5] text-[#15803D]'
              : 'bg-[#FEF2F2] text-[#DC2626]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {activeTab === 'ringkasan' ? (
        <div className="space-y-5">
          {/* 09-A: 3 KPI Cards */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div>
                <div className="text-[12px] font-medium text-[#6B7280]">
                  Saldo Kas (Approved Only)
                </div>
                <div className="mt-1.5 text-[22px] font-bold tracking-tight text-[#111827]">
                  {formatRupiah(summary.total_balance)}
                </div>
                <div className="mt-1 text-[11px] font-medium text-[#15803D]">
                  Pemasukan {formatRupiah(summary.total_income)} · Approved Only
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#15803D]">
                <Wallet className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div>
                <div className="text-[12px] font-medium text-[#6B7280]">
                  Kas Asisten Terkumpul
                </div>
                <div className="mt-1.5 text-[22px] font-bold tracking-tight text-[#15803D]">
                  {formatRupiah(summary.kas_asisten_collected)}
                </div>
                <div className="mt-1 text-[11px] text-[#6B7280]">
                  Total pengeluaran: {formatRupiah(summary.total_expense)}
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
                <Users className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div>
                <div className="text-[12px] font-medium text-[#6B7280]">
                  Antrean ACC Bendahara
                </div>
                <div className="mt-1.5 text-[22px] font-bold tracking-tight text-[#2563EB]">
                  {summary.pending_count} Pending
                </div>
                <div className="mt-1 text-[11px] text-[#6B7280]">
                  Butuh verifikasi Bendahara / Koor
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#B45309]">
                <Clock className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>
          </div>

          {/* 09-A: Grouped Vertical Bar Chart Arus Kas Bulanan */}
          <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-bold text-[#111827]">
                Arus Kas Bulanan (Pemasukan · Iuran Kas · Pengeluaran)
              </h2>
              <div className="flex items-center gap-4 text-[11px] text-[#4B5563]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#56C288]" />
                  <span>Pemasukan</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#F4D03F]" />
                  <span>Pengeluaran</span>
                </span>
              </div>
            </div>

            <GroupedBarChart
              data={chartData}
              height={220}
              showLegend={false}
            />
          </section>
        </div>
      ) : activeTab === 'transaksi' ? (
        <div className="space-y-4">
          {/* 09-B Toolbar: Search Left + Right-Aligned Underline Status Tabs */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="relative w-full sm:w-[260px]">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#9CA3AF]"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari transaksi atau pengaju..."
                aria-label="Cari transaksi atau pengaju"
                className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <UnderlineTabs
              tabs={txStatusTabs}
              activeTab={statusFilter}
              onTabChange={setStatusFilter}
            />
          </div>

          {/* 09-B Period Grouping & Sort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#4B5563]">
                Periode:
              </span>
              <div
                role="group"
                aria-label="Pengelompokan periode transaksi"
                className="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5"
              >
                {(
                  [
                    { id: 'daily', label: 'Harian (Semua)' },
                    { id: 'weekly', label: 'Mingguan (7 Hari)' },
                    { id: 'monthly', label: 'Bulanan' },
                  ] as const
                ).map((opt) => {
                  const active = periodMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPeriodMode(opt.id)}
                      aria-pressed={active}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-[#1E242B] text-white'
                          : 'text-[#6B7280] hover:text-[#111827]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))
              }
              aria-label="Ubah urutan tanggal transaksi"
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-[11px] font-semibold text-[#374151] hover:bg-[#F3F4F6]"
            >
              <ArrowUpDown
                className="h-3.5 w-3.5 text-[#6B7280]"
                strokeWidth={1.75}
              />
              <span>
                {sortOrder === 'desc' ? 'Urutan: Terbaru' : 'Urutan: Terlama'}
              </span>
            </button>
          </div>

          {/* 09-B Table */}
          <div className="min-w-0 overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[12px] font-semibold text-[#4B5563]">
                  <th className="px-2.5 py-2.5 whitespace-nowrap">Tanggal</th>
                  <th className="px-2.5 py-2.5">Pengaju</th>
                  <th className="px-2.5 py-2.5">Transaksi</th>
                  <th className="px-2.5 py-2.5">Kategori</th>
                  <th className="px-2.5 py-2.5">Nominal</th>
                  <th className="px-2.5 py-2.5 whitespace-nowrap">Saldo</th>
                  <th className="px-2.5 py-2.5">Status</th>
                  <th className="px-2.5 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {loading ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                    >
                      Memuat daftar transaksi kas...
                    </td>
                  </tr>
                ) : filteredTransactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                    >
                      Belum ada transaksi pada filter ini.
                    </td>
                  </tr>
                ) : (
                  groupedTransactions.map((group) => {
                    const showGroupDivider = periodMode !== 'daily';
                    const isCollapsed =
                      showGroupDivider && Boolean(collapsedGroups[group.key]);
                    return (
                      <Fragment key={group.key}>
                        {showGroupDivider ? (
                          <tr className="bg-[#F8F9FA]">
                            <td colSpan={8} className="p-0">
                              <button
                                type="button"
                                onClick={() => toggleGroupCollapse(group.key)}
                                aria-expanded={!isCollapsed}
                                className="sticky left-0 flex w-[calc(100vw-4.5rem)] max-w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2.5 py-2 text-left sm:static sm:w-full"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  {isCollapsed ? (
                                    <ChevronRight
                                      className="h-4 w-4 shrink-0 text-[#6B7280]"
                                      strokeWidth={1.75}
                                    />
                                  ) : (
                                    <ChevronDown
                                      className="h-4 w-4 shrink-0 text-[#6B7280]"
                                      strokeWidth={1.75}
                                    />
                                  )}
                                  <span className="text-[12px] font-bold text-[#111827]">
                                    {group.title}
                                  </span>
                                  {group.subtitle ? (
                                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-[#4B5563] ring-1 ring-[#E5E7EB]">
                                      {group.subtitle}
                                    </span>
                                  ) : null}
                                  <span className="text-[11px] text-[#6B7280]">
                                    {group.items.length} transaksi
                                  </span>
                                  {group.pendingCount > 0 &&
                                  statusFilter === 'ALL' ? (
                                    <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                      {group.pendingCount} Pending
                                    </span>
                                  ) : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                                  <span className="text-[#15803D]">
                                    + {formatRupiah(group.totalIn)}
                                  </span>
                                  <span className="text-[#DC2626]">
                                    - {formatRupiah(group.totalOut)}
                                  </span>
                                </div>
                              </button>
                            </td>
                          </tr>
                        ) : null}

                        {!isCollapsed
                          ? group.items.map((tx) => (
                              <tr key={tx.id} className="hover:bg-[#F8F9FA]">
                                <td className="px-2.5 py-2.5 text-[12px] whitespace-nowrap text-[#4B5563]">
                                  {formatTransactionDate(tx.transaction_date)}
                                </td>
                                <td className="px-2.5 py-2.5 font-medium whitespace-nowrap text-[#111827]">
                                  {tx.requester.full_name}
                                </td>
                                <td className="max-w-[180px] px-2.5 py-2.5 font-medium text-[#111827]">
                                  {tx.source_or_target}
                                </td>
                                <td className="px-2.5 py-2.5 whitespace-nowrap text-[#4B5563]">
                                  {tx.category}
                                </td>
                                <td
                                  className={`px-2.5 py-2.5 font-semibold whitespace-nowrap ${
                                    tx.type === 'IN'
                                      ? 'text-[#15803D]'
                                      : 'text-[#DC2626]'
                                  }`}
                                >
                                  {tx.type === 'IN' ? '+' : '-'}{' '}
                                  {formatRupiah(tx.amount)}
                                </td>
                                <td className="px-2.5 py-2.5 text-[12px] font-medium whitespace-nowrap text-[#374151]">
                                  {tx.running_balance !== null
                                    ? formatRupiah(tx.running_balance)
                                    : '—'}
                                </td>
                                <td className="px-2.5 py-2.5 whitespace-nowrap">
                                  <span
                                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                      tx.status === 'Approved'
                                        ? 'bg-[#ECFDF5] text-[#15803D]'
                                        : tx.status === 'Rejected'
                                          ? 'bg-[#FEF2F2] text-[#DC2626]'
                                          : 'bg-[#FEF3C7] text-[#B45309]'
                                    }`}
                                  >
                                    {tx.status}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                                  {tx.status === 'Pending' && canCrud ? (
                                    <div className="inline-flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedTx(tx);
                                          setDetailTab('info');
                                          setRejectionNote('');
                                        }}
                                        className="text-[12px] font-semibold text-[#2563EB] hover:underline"
                                      >
                                        Detail
                                      </button>
                                      <button
                                        type="button"
                                        disabled={reviewSubmitting}
                                        onClick={() => void handleApproveTx(tx.id)}
                                        className="inline-flex h-7 items-center rounded-lg bg-[#1E242B] px-3 text-[12px] font-semibold text-white hover:bg-[#111827]"
                                      >
                                        Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedTx(tx);
                                          setDetailTab('info');
                                          setRejectionNote('');
                                        }}
                                        className="inline-flex h-7 items-center rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedTx(tx);
                                        setDetailTab('info');
                                        setRejectionNote('');
                                      }}
                                      className="text-[12px] font-medium text-[#6B7280] hover:text-[#111827]"
                                    >
                                      Detail →
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))
                          : null}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Tab 3: Matriks Iuran Uang Kas 12 Bulan */
        <div className="min-w-0 space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div>
                <div className="text-[12px] font-medium text-[#6B7280]">
                  Target Iuran ({duesData?.period.period_key ?? '2026/2027'})
                </div>
                <div className="mt-1.5 text-[20px] font-bold tracking-tight text-[#111827]">
                  {formatRupiah(duesData?.summary.total_target ?? 0)}
                </div>
                <div className="mt-1 text-[11px] text-[#6B7280]">
                  {duesData?.summary.assistant_count ?? 0} asisten ·{' '}
                  {formatRupiah(duesData?.period.monthly_amount ?? 15000)}/bln
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
                <Users className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div>
                <div className="text-[12px] font-medium text-[#6B7280]">
                  Iuran Kas Terkumpul
                </div>
                <div className="mt-1.5 text-[20px] font-bold tracking-tight text-[#15803D]">
                  {formatRupiah(duesData?.summary.total_collected ?? 0)}
                </div>
                <div className="mt-1 text-[11px] font-medium text-[#15803D]">
                  {duesData?.summary.paid_slots ?? 0} /{' '}
                  {duesData?.summary.total_slots ?? 0} bulan lunas
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#15803D]">
                <Wallet className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div>
                <div className="text-[12px] font-medium text-[#6B7280]">
                  Sisa Pembayaran
                </div>
                <div className="mt-1.5 text-[20px] font-bold tracking-tight text-[#DC2626]">
                  {formatRupiah(duesData?.summary.total_remaining ?? 0)}
                </div>
                <div className="mt-1 text-[11px] text-[#6B7280]">
                  {canCrud
                    ? 'Centang otomatis mencatat Kas IN'
                    : 'Mode baca (VIEW_ONLY)'}
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
                <Clock className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="relative w-full sm:w-[260px]">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#9CA3AF]"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={duesSearch}
                onChange={(e) => setDuesSearch(e.target.value)}
                placeholder="Cari nama atau NIM asisten..."
                aria-label="Cari nama atau NIM asisten"
                className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <UnderlineTabs
              tabs={DUES_STATUS_TABS}
              activeTab={duesFilter}
              onTabChange={setDuesFilter}
            />
          </div>

          <div className="min-w-0 overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] font-semibold text-[#4B5563]">
                  <th className="px-3 py-2.5 whitespace-nowrap">No</th>
                  <th className="sticky left-0 z-10 bg-[#F8F9FA] px-3 py-2.5 whitespace-nowrap">
                    Nama Asisten
                  </th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Divisi</th>
                  {(duesData?.months ?? []).map((m) => (
                    <th
                      key={m.month_key}
                      title={m.full_label}
                      className="px-2 py-2.5 text-center whitespace-nowrap"
                    >
                      {m.label}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">
                    Sisa
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {duesLoading ? (
                  <tr>
                    <td
                      colSpan={(duesData?.months.length ?? 12) + 4}
                      className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                    >
                      Memuat matriks iuran uang kas...
                    </td>
                  </tr>
                ) : filteredDuesRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={(duesData?.months.length ?? 12) + 4}
                      className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                    >
                      Tidak ada asisten pada filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredDuesRows.map((row, idx) => (
                    <tr key={row.assistant_id} className="hover:bg-[#F8F9FA]">
                      <td className="px-3 py-2.5 text-[#6B7280]">{idx + 1}</td>
                      <td className="sticky left-0 z-10 bg-white px-3 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-semibold text-[#111827]">
                          <span>{row.display_name}</span>
                          {!row.profile_completed ? (
                            <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-medium text-[#B45309]">
                              Onboarding
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          {row.nim}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[#4B5563]">
                        {row.division_name ?? '—'}
                      </td>
                      {(duesData?.months ?? []).map((m) => {
                        const cell = row.payments[m.month_key];
                        const isPaid = Boolean(cell?.is_paid);
                        const cellKey = `${row.assistant_id}:${m.month_key}`;
                        const busy = togglingCell === cellKey;
                        return (
                          <td
                            key={m.month_key}
                            className="px-2 py-2.5 text-center"
                          >
                            {canCrud ? (
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`${row.display_name} ${m.full_label}`}
                                aria-pressed={isPaid}
                                onClick={() =>
                                  void handleToggleDues(
                                    row.assistant_id,
                                    m.month_key,
                                    !isPaid
                                  )
                                }
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
                                  isPaid
                                    ? 'border-[#15803D] bg-[#ECFDF5] text-[#15803D] hover:bg-[#D1FAE5]'
                                    : 'border-[#D1D5DB] bg-white text-transparent hover:border-[#9CA3AF]'
                                } disabled:opacity-50`}
                              >
                                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                              </button>
                            ) : (
                              <span
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-md border ${
                                  isPaid
                                    ? 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]'
                                    : 'border-[#EAECF0] bg-[#F8F9FA] text-[#9CA3AF]'
                                }`}
                              >
                                {isPaid ? (
                                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                                ) : (
                                  '—'
                                )}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {row.remaining_amount === 0 ? (
                          <span className="inline-flex rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]">
                            Lunas
                          </span>
                        ) : (
                          <span className="font-semibold text-[#DC2626]">
                            {formatRupiah(row.remaining_amount)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 15R Modal Catat Transaksi Kas (1-kolom vertikal) */}
      <SoftModal
        open={catatModalOpen}
        title="Catat Transaksi Kas"
        subtitle="Kas Asisten · Pencatatan langsung Approved"
        icon={<FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="green"
        onClose={() => setCatatModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCatatModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={catatSubmitting}
              onClick={(e) => void handleCatatKasSubmit(e)}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {catatSubmitting ? 'Menyimpan...' : 'Simpan Transaksi'}
            </button>
          </>
        }
      >
        <form onSubmit={handleCatatKasSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="catat-title"
              className="text-[13px] font-medium text-[#111827]"
            >
              Judul Transaksi / Sumber *
            </label>
            <input
              id="catat-title"
              type="text"
              required
              value={catatTitle}
              onChange={(e) => setCatatTitle(e.target.value)}
              placeholder="Contoh: Iuran Kas Rutin Bulan Desember"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="catat-type"
              className="text-[13px] font-medium text-[#111827]"
            >
              Jenis Arus Kas *
            </label>
            <select
              id="catat-type"
              value={catatType}
              onChange={(e) => setCatatType(e.target.value as FinanceType)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              <option value="IN">Pemasukan (+)</option>
              <option value="OUT">Pengeluaran (-)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="catat-category"
              className="text-[13px] font-medium text-[#111827]"
            >
              Kategori *
            </label>
            <select
              id="catat-category"
              value={catatCategory}
              onChange={(e) =>
                setCatatCategory(e.target.value as FinanceCategory)
              }
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              <option value="Kas Asisten">Kas Asisten</option>
              <option value="Pemasukan">Pemasukan</option>
              <option value="Pengeluaran Lab">Pengeluaran Lab</option>
              <option value="Pengeluaran Proker">Pengeluaran Proker</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="catat-amount"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nominal (Rp) *
            </label>
            <input
              id="catat-amount"
              type="number"
              required
              min={1}
              value={catatAmount}
              onChange={(e) => setCatatAmount(e.target.value)}
              placeholder="Contoh: 150000"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="catat-date"
              className="text-[13px] font-medium text-[#111827]"
            >
              Tanggal Transaksi *
            </label>
            <input
              id="catat-date"
              type="date"
              required
              value={catatDate}
              onChange={(e) => setCatatDate(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="catat-desc"
              className="text-[13px] font-medium text-[#111827]"
            >
              Keterangan Tambahan
            </label>
            <textarea
              id="catat-desc"
              rows={2}
              value={catatDescription}
              onChange={(e) => setCatatDescription(e.target.value)}
              placeholder="Detail transaksi..."
              className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="catat-proof"
              className="text-[13px] font-medium text-[#111827]"
            >
              Upload Bukti Nota (Opsional)
            </label>
            <Dropzone
              id="catat-proof"
              accept="image/*"
              title="Pilih atau seret gambar bukti nota"
              subtitle="Format PNG / JPG / WebP"
              selectedFileName={catatProofFile?.name ?? null}
              onFileSelect={setCatatProofFile}
            />
          </div>
        </form>
      </SoftModal>

      {/* 15E-A / 15E-B Modal Detail Transaksi & Bukti Nota */}
      <SoftModal
        open={Boolean(selectedTx)}
        title="Detail Transaksi Kas"
        subtitle={selectedTx?.source_or_target}
        icon={<Receipt className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSelectedTx(null)}
        tabs={DETAIL_MODAL_TABS}
        activeTab={detailTab}
        onTabChange={setDetailTab}
        footer={
          selectedTx?.status === 'Pending' && canCrud ? (
            <>
              <button
                type="button"
                disabled={reviewSubmitting}
                onClick={() => void handleRejectTx(selectedTx.id)}
                className="flex h-9 items-center justify-center rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 text-[13px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-50"
              >
                Tolak Transaksi
              </button>
              <button
                type="button"
                disabled={reviewSubmitting}
                onClick={() => void handleApproveTx(selectedTx.id)}
                className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
              >
                ACC Transaksi
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setSelectedTx(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Tutup
            </button>
          )
        }
      >
        {selectedTx ? (
          detailTab === 'info' ? (
            <div className="flex flex-col gap-3 text-[13px]">
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3.5">
                <div className="text-[15px] font-bold text-[#111827]">
                  {selectedTx.source_or_target}
                </div>
                <div className="mt-1 text-[12px] text-[#6B7280]">
                  {formatTransactionDate(selectedTx.transaction_date)} ·{' '}
                  {selectedTx.category} ·{' '}
                  {selectedTx.type === 'IN' ? 'Pemasukan' : 'Pengeluaran'} ·{' '}
                  <span className="font-semibold text-[#111827]">
                    {formatRupiah(selectedTx.amount)}
                  </span>
                </div>
              </div>

              <div>
                <span className="text-[12px] font-medium text-[#6B7280]">
                  Deskripsi
                </span>
                <p className="mt-0.5 text-[#111827]">
                  {selectedTx.description ?? 'Tidak ada keterangan tambahan.'}
                </p>
              </div>

              <div className="border-t border-[#F3F4F6] pt-2.5 text-[12px] text-[#6B7280]">
                Pengaju: {selectedTx.requester.full_name} (
                {selectedTx.requester.jabatan_name})
                {selectedTx.approver
                  ? ` · ACC oleh: ${selectedTx.approver.full_name}`
                  : ''}
              </div>

              {selectedTx.status === 'Pending' && canCrud ? (
                <div className="flex flex-col gap-1.5 border-t border-[#F3F4F6] pt-3">
                  <label
                    htmlFor="tx-reject-note"
                    className="text-[12px] font-medium text-[#111827]"
                  >
                    Catatan Penolakan (wajib jika menolak)
                  </label>
                  <textarea
                    id="tx-reject-note"
                    rows={2}
                    value={rejectionNote}
                    onChange={(e) => setRejectionNote(e.target.value)}
                    placeholder="Contoh: Bukti nota buram atau nominal tidak sesuai..."
                    className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-2.5 text-[13px] text-[#111827]"
                  />
                </div>
              ) : null}

              {selectedTx.rejection_note ? (
                <div className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#DC2626]">
                  Alasan Penolakan: {selectedTx.rejection_note}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              {selectedTx.proof_url ? (
                <ProofViewer
                  url={selectedTx.proof_url}
                  alt="Bukti nota transaksi"
                />
              ) : (
                <div className="w-full rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8F9FA] py-12 text-center text-[13px] text-[#6B7280]">
                  Tidak ada lampiran bukti nota pada transaksi ini.
                </div>
              )}
            </div>
          )
        ) : null}
      </SoftModal>
    </div>
  );
}
