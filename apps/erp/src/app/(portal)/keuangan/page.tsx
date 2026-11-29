'use client';

import type { FinanceCategory, FinanceType } from '@mobcomm/shared';
import {
  Clock,
  FileSpreadsheet,
  Plus,
  Receipt,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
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
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';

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

const KEUANGAN_PAGE_TABS: readonly UnderlineTabItem[] = [
  { id: 'ringkasan', label: 'Ringkasan & Arus Kas' },
  { id: 'transaksi', label: 'Transaksi & Persetujuan' },
];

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
  const canCrud = (permissions['kas.asisten'] ?? 'CRUD') === 'CRUD';

  const [activeTab, setActiveTab] = useState<string>('ringkasan');
  const [summary, setSummary] = useState<FinanceSummary>({
    total_balance: 0,
    total_income: 0,
    total_expense: 0,
    kas_asisten_collected: 0,
    net_profit: 0,
    pending_count: 0,
  });
  const [cashflowSeries, setCashflowSeries] = useState<CashflowPoint[]>([]);
  const [transactions, setTransactions] = useState<FinanceTransactionItem[]>(
    []
  );
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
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
  const [catatDescription, setCatatDescription] = useState('');
  const [catatProofFile, setCatatProofFile] = useState<File | null>(null);
  const [catatSubmitting, setCatatSubmitting] = useState(false);

  // 15E-A / 15E-B Modal Detail Transaksi & Bukti Nota
  const [selectedTx, setSelectedTx] = useState<FinanceTransactionItem | null>(
    null
  );
  const [detailTab, setDetailTab] = useState<string>('info');
  const [rejectionNote, setRejectionNote] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  const loadFinanceData = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, txRes] = await Promise.all([
        fetch('/api/finance/summary', { credentials: 'include' }),
        fetch('/api/finance/transactions', {
          credentials: 'include',
        }),
      ]);

      if (sumRes.ok) {
        const sData = (await sumRes.json()) as {
          summary: FinanceSummary;
          cashflow_series: CashflowPoint[];
        };
        setSummary(sData.summary);
        setCashflowSeries(sData.cashflow_series ?? []);
      }

      if (txRes.ok) {
        const tData = (await txRes.json()) as {
          transactions: FinanceTransactionItem[];
        };
        setTransactions(tData.transactions ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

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
        const formData = new FormData();
        formData.append('file', catatProofFile);
        formData.append('folder', 'finance-proofs');
        const upRes = await fetch('/api/media/upload', {
          method: 'POST',
          credentials: 'include',
          body: formData,
        });
        if (upRes.ok) {
          const upJson = (await upRes.json()) as {
            media?: { publicUrl: string };
          };
          proofUrl = upJson.media?.publicUrl ?? null;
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
      ) : (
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

          {/* 09-B Table */}
          <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[12px] font-semibold text-[#4B5563]">
                  <th className="px-4 py-2.5">Pengaju</th>
                  <th className="px-4 py-2.5">Transaksi</th>
                  <th className="px-4 py-2.5">Kategori</th>
                  <th className="px-4 py-2.5">Nominal</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {loading ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                    >
                      Memuat daftar transaksi kas...
                    </td>
                  </tr>
                ) : filteredTransactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                    >
                      Belum ada transaksi pada filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-3 font-medium whitespace-nowrap text-[#111827]">
                        {tx.requester.full_name}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#111827]">
                        {tx.source_or_target}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-[#4B5563]">
                        {tx.category}
                      </td>
                      <td
                        className={`px-4 py-3 font-semibold whitespace-nowrap ${
                          tx.type === 'IN'
                            ? 'text-[#15803D]'
                            : 'text-[#DC2626]'
                        }`}
                      >
                        {tx.type === 'IN' ? '+' : '-'}{' '}
                        {formatRupiah(tx.amount)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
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
                      <td className="px-4 py-3 text-right whitespace-nowrap">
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
                <img
                  src={selectedTx.proof_url}
                  alt="Bukti nota transaksi"
                  className="max-h-[300px] w-full rounded-xl border border-[#E5E7EB] object-contain"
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
