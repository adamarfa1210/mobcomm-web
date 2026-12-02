'use client';

import type { FinanceCategory } from '@mobcomm/shared';
import { ArrowRight, Plus, Receipt, Wallet } from 'lucide-react';
import {
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { Dropzone } from '@/components/ui/dropzone';
import { ProofViewer } from '@/components/ui/proof-viewer';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';
import { uploadMediaFile } from '@/lib/upload-media';

interface FinanceRequestItem {
  id: string;
  type: 'IN' | 'OUT';
  category: FinanceCategory;
  proker_id: string | null;
  source_or_target: string;
  amount: number;
  transaction_date: string;
  description: string | null;
  proof_url: string | null;
  status: 'Pending' | 'Approved' | 'Rejected';
  rejection_note: string | null;
  created_at: string;
  requester: {
    id: string;
    nim: string;
    full_name: string;
  };
}

interface MyDuesStatus {
  eligible: boolean;
  ineligible_reason: string | null;
  period: {
    period_key: string;
    label: string;
    monthly_amount: number;
    months_count: number;
  };
  paid_months_count: number;
  unpaid_months: Array<{ month_key: string; label: string; full_label: string }>;
  pending_months_count: number;
  available_months: Array<{ month_key: string; label: string; full_label: string }>;
  max_request_months: number;
  max_request_amount: number;
}

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function getTodayJakartaDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
}

function formatDateId(value: string): string {
  const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T00:00:00Z`
    : value;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'UTC' : 'Asia/Jakarta',
  });
}

export default function PengajuanKeuanganPage() {
  const [activeFilter, setActiveFilter] = useState<string>('ALL');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15S Modal Ajukan Keuangan Baru (1-kolom vertikal)
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] =
    useState<FinanceCategory>('Pengeluaran Lab');
  const [amount, setAmount] = useState('');
  const [duesMonthCount, setDuesMonthCount] = useState(1);
  const [txDate, setTxDate] = useState(getTodayJakartaDate);
  const [selectedProkerId, setSelectedProkerId] = useState('');
  const [description, setDescription] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 15T Modal Detail & Ajukan Ulang
  const [selectedRequest, setSelectedRequest] =
    useState<FinanceRequestItem | null>(null);
  const [resubmitTitle, setResubmitTitle] = useState('');
  const [resubmitCategory, setResubmitCategory] =
    useState<FinanceCategory>('Pengeluaran Lab');
  const [resubmitAmount, setResubmitAmount] = useState('');
  const [resubmitDuesMonthCount, setResubmitDuesMonthCount] = useState(1);
  const [resubmitDate, setResubmitDate] = useState(getTodayJakartaDate);
  const [resubmitDesc, setResubmitDesc] = useState('');
  const [resubmitting, setResubmitting] = useState(false);

  const {
    data: reqData,
    isLoading: loading,
    refresh: refreshRequests,
  } = useRealtimeQuery<{ requests: FinanceRequestItem[] }>(
    '/api/finance/requests',
    {
      topics: ['finance'],
      staleTimeMs: 4000,
    }
  );

  const { data: prokersData } = useRealtimeQuery<{
    prokers: Array<{ id: string; name: string; status: string }>;
  }>('/api/prokers', {
    topics: ['prokers'],
    staleTimeMs: 10000,
  });

  const {
    data: myDues,
    refresh: refreshMyDues,
  } = useRealtimeQuery<MyDuesStatus>('/api/finance/dues/my-status', {
    topics: ['finance', 'settings'],
    staleTimeMs: 4000,
  });

  const allRequests = useMemo(() => reqData?.requests ?? [], [reqData]);
  const prokerOptions = useMemo(() => prokersData?.prokers ?? [], [prokersData]);

  async function loadRequests() {
    invalidateTopics(['finance', 'dashboard']);
    await Promise.all([refreshRequests(), refreshMyDues()]);
  }

  const filterTabs: readonly UnderlineTabItem[] = useMemo(() => {
    const pending = allRequests.filter((r) => r.status === 'Pending').length;
    const approved = allRequests.filter((r) => r.status === 'Approved').length;
    const rejected = allRequests.filter((r) => r.status === 'Rejected').length;
    return [
      { id: 'ALL', label: `Semua (${allRequests.length})` },
      { id: 'Pending', label: `Pending (${pending})` },
      { id: 'Approved', label: `Approved (${approved})` },
      { id: 'Rejected', label: `Rejected (${rejected})` },
    ];
  }, [allRequests]);

  const visibleRequests = useMemo(() => {
    if (activeFilter === 'ALL') return allRequests;
    return allRequests.filter((r) => r.status === activeFilter);
  }, [allRequests, activeFilter]);

  function resolveKasAsistenAmount(monthsCount: number): number | null {
    if (!myDues || !myDues.eligible || myDues.max_request_months <= 0) {
      return null;
    }
    const clamped = Math.min(
      Math.max(1, monthsCount),
      myDues.max_request_months
    );
    return clamped * myDues.period.monthly_amount;
  }

  const createKasAsistenBlocked =
    category === 'Kas Asisten' &&
    (!myDues || !myDues.eligible || myDues.max_request_months <= 0);

  const resubmitKasAsistenBlocked =
    resubmitCategory === 'Kas Asisten' &&
    (!myDues || !myDues.eligible || myDues.max_request_months <= 0);

  async function handleSubmitRequest(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const parsedAmount =
      category === 'Kas Asisten'
        ? (resolveKasAsistenAmount(duesMonthCount) ?? 0)
        : Number(amount.replace(/[^0-9]/g, ''));

    if (!title.trim() || !parsedAmount || parsedAmount <= 0) {
      setFeedback({
        type: 'error',
        text: 'Judul pengajuan dan nominal valid wajib diisi',
      });
      return;
    }

    setSubmitting(true);
    try {
      let proofUrl: string | null = null;
      if (proofFile) {
        try {
          proofUrl = await uploadMediaFile(proofFile, 'finance-proofs');
        } catch (err) {
          setFeedback({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Gagal mengunggah bukti nota pengajuan',
          });
          return;
        }
      }

      const res = await fetch('/api/finance/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          category,
          proker_id: selectedProkerId || null,
          source_or_target: title.trim(),
          amount: parsedAmount,
          transaction_date: txDate || undefined,
          description: description.trim() || null,
          proof_url: proofUrl,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal mengirim pengajuan keuangan',
        });
        return;
      }

      setCreateModalOpen(false);
      setTitle('');
      setAmount('');
      setDuesMonthCount(1);
      setTxDate(getTodayJakartaDate());
      setSelectedProkerId('');
      setDescription('');
      setProofFile(null);
      setFeedback({
        type: 'success',
        text: 'Pengajuan keuangan berhasil dikirim dengan status Pending.',
      });
      await loadRequests();
    } finally {
      setSubmitting(false);
    }
  }

  function openDetailModal(item: FinanceRequestItem) {
    setSelectedRequest(item);
    setResubmitTitle(item.source_or_target);
    setResubmitCategory(item.category);
    setResubmitAmount(String(item.amount));
    if (myDues && myDues.max_request_months > 0 && myDues.period.monthly_amount > 0) {
      const estimated = Math.round(item.amount / myDues.period.monthly_amount);
      setResubmitDuesMonthCount(
        Math.min(myDues.max_request_months, Math.max(1, estimated))
      );
    } else {
      setResubmitDuesMonthCount(1);
    }
    setResubmitDate(item.transaction_date || getTodayJakartaDate());
    setResubmitDesc(item.description ?? '');
  }

  async function handleResubmit() {
    if (!selectedRequest) return;
    const parsedAmount =
      resubmitCategory === 'Kas Asisten'
        ? (resolveKasAsistenAmount(resubmitDuesMonthCount) ?? 0)
        : Number(resubmitAmount.replace(/[^0-9]/g, ''));

    if (!resubmitTitle.trim() || !parsedAmount || parsedAmount <= 0) {
      setFeedback({
        type: 'error',
        text: 'Judul dan nominal wajib diisi untuk pengajuan ulang',
      });
      return;
    }

    setResubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/finance/requests/${selectedRequest.id}/resubmit`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            category: resubmitCategory,
            source_or_target: resubmitTitle.trim(),
            amount: parsedAmount,
            transaction_date: resubmitDate || undefined,
            description: resubmitDesc.trim() || null,
          }),
        }
      );

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal mengajukan ulang transaksi',
        });
        return;
      }

      setSelectedRequest(null);
      setFeedback({
        type: 'success',
        text: 'Pengajuan berhasil diajukan ulang (status kembali ke Pending).',
      });
      await loadRequests();
    } finally {
      setResubmitting(false);
    }
  }

  function renderKasAsistenSelector(
    selectId: string,
    monthsCount: number,
    onMonthsChange: (next: number) => void
  ) {
    if (!myDues) {
      return (
        <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F8F9FA] px-3.5 py-2.5 text-[12px] text-[#6B7280]">
          Memuat informasi kuota &amp; tarif iuran uang kas...
        </div>
      );
    }

    if (!myDues.eligible) {
      return (
        <div className="rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-[12px] text-[#92400E]">
          {myDues.ineligible_reason ??
            'Akun Anda dikecualikan dari daftar iuran uang kas.'}
        </div>
      );
    }

    if (myDues.max_request_months <= 0) {
      return (
        <div className="rounded-[10px] border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 text-[12px] text-[#1E40AF]">
          {myDues.unpaid_months.length === 0
            ? 'Seluruh bulan iuran uang kas periode ini sudah lunas.'
            : 'Seluruh sisa bulan iuran uang kas Anda saat ini sedang menunggu persetujuan Bendahara.'}
        </div>
      );
    }

    const tariff = myDues.period.monthly_amount;
    const safeMonths = Math.min(
      Math.max(1, monthsCount),
      myDues.max_request_months
    );
    const previewMonths = myDues.available_months.slice(0, safeMonths);

    return (
      <div className="flex flex-col gap-2">
        <label
          htmlFor={selectId}
          className="text-[13px] font-medium text-[#111827]"
        >
          Jumlah Bulan Iuran *
        </label>
        <select
          id={selectId}
          value={String(safeMonths)}
          onChange={(e) => onMonthsChange(Number(e.target.value))}
          className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
        >
          {Array.from({ length: myDues.max_request_months }, (_, i) => i + 1).map(
            (n) => {
              const total = n * tariff;
              const isAllRemaining =
                n === myDues.max_request_months &&
                myDues.pending_months_count === 0;
              return (
                <option key={n} value={String(n)}>
                  {n} Bulan — {formatRupiah(total)}
                  {isAllRemaining ? ' (Lunas sisa periode)' : ''}
                </option>
              );
            }
          )}
        </select>

        <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F8F9FA] px-3.5 py-2.5 text-[12px] text-[#374151]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Tarif:{' '}
              <strong className="text-[#111827]">
                {formatRupiah(tariff)}/bln
              </strong>{' '}
              · Sisa tersedia:{' '}
              <strong className="text-[#111827]">
                {myDues.max_request_months} bulan
              </strong>
            </span>
            <span className="font-bold text-[#15803D]">
              Total: {formatRupiah(safeMonths * tariff)}
            </span>
          </div>
          {myDues.pending_months_count > 0 ? (
            <p className="mt-1 text-[11px] text-[#B45309]">
              ({myDues.pending_months_count} bulan sedang menunggu ACC Bendahara)
            </p>
          ) : null}
          <p className="mt-1 text-[11px] text-[#4B5563]">
            Otomatis tercentang saat ACC:{' '}
            <span className="font-semibold text-[#111827]">
              {previewMonths.map((m) => m.full_label).join(', ')}
            </span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Pengajuan Keuangan
        </h1>
        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#111827]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Ajukan Keuangan</span>
        </button>
      </div>

      <UnderlineTabs
        tabs={filterTabs}
        activeTab={activeFilter}
        onTabChange={setActiveFilter}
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

      {/* 08 Stacked Card List: Riwayat Pengajuan Saya */}
      <section className="rounded-xl border border-[#E5E7EB] bg-white p-4 sm:p-5">
        <h2 className="text-[14px] font-bold text-[#111827]">
          Riwayat Pengajuan Saya
        </h2>

        {loading ? (
          <div className="mt-4 space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[66px] animate-pulse rounded-xl border border-[#EAECF0] bg-[#F8F9FA]"
              />
            ))}
          </div>
        ) : visibleRequests.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-[#6B7280]">
            Belum ada riwayat pengajuan keuangan pada filter ini.
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {visibleRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EAECF0] bg-[#F8F9FA]/70 px-4 py-3.5 transition-colors hover:bg-[#F8F9FA]"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-bold text-[#111827]">
                    {req.source_or_target}
                  </div>
                  {req.status === 'Rejected' && req.rejection_note ? (
                    <div className="mt-0.5 truncate text-[12px] font-medium text-[#DC2626]">
                      Catatan Bendahara: {req.rejection_note}
                    </div>
                  ) : (
                    <div className="mt-0.5 truncate text-[12px] text-[#6B7280]">
                      Kategori: {req.category}
                      {req.transaction_date || req.created_at
                        ? ` · ${formatDateId(req.transaction_date || req.created_at)}`
                        : ''}
                      {req.proof_url ? ' · Bukti terlampir' : ''}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-4">
                  <span
                    className={`text-[13px] font-bold whitespace-nowrap ${
                      req.type === 'IN' ? 'text-[#15803D]' : 'text-[#4B5563]'
                    }`}
                  >
                    {req.type === 'IN' ? '+' : '-'} {formatRupiah(req.amount)}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      req.status === 'Approved'
                        ? 'bg-[#ECFDF5] text-[#15803D]'
                        : req.status === 'Rejected'
                          ? 'bg-[#FEF2F2] text-[#DC2626]'
                          : 'bg-[#FEF3C7] text-[#B45309]'
                    }`}
                  >
                    <span>
                      {req.status === 'Approved'
                        ? '✓'
                        : req.status === 'Rejected'
                          ? '×'
                          : '•'}
                    </span>
                    <span>{req.status}</span>
                  </span>

                  <button
                    type="button"
                    onClick={() => openDetailModal(req)}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#2563EB] hover:underline"
                  >
                    <span>Detail</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 15S Modal Ajukan Keuangan Baru (1-kolom vertikal) */}
      <SoftModal
        open={createModalOpen}
        title="Ajukan Keuangan Baru"
        subtitle="Pengajuan akan masuk antrean verifikasi Bendahara"
        icon={<Wallet className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setCreateModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submitting || createKasAsistenBlocked}
              onClick={(e) => void handleSubmitRequest(e)}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {submitting ? 'Mengirim...' : 'Kirim Pengajuan'}
            </button>
          </>
        }
      >
        <form onSubmit={handleSubmitRequest} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="req-title"
              className="text-[13px] font-medium text-[#111827]"
            >
              Judul Pengajuan *
            </label>
            <input
              id="req-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Setoran Iuran Kas / Pembelian Komponen"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="req-category"
              className="text-[13px] font-medium text-[#111827]"
            >
              Kategori *
            </label>
            <select
              id="req-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as FinanceCategory)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              <option value="Kas Asisten">Kas Asisten (Setoran)</option>
              <option value="Pengeluaran Lab">Pengeluaran Lab</option>
              <option value="Pengeluaran Proker">Pengeluaran Proker</option>
              <option value="Pemasukan">Pemasukan</option>
            </select>
          </div>

          {category === 'Kas Asisten' ? (
            renderKasAsistenSelector(
              'req-dues-months',
              duesMonthCount,
              setDuesMonthCount
            )
          ) : (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="req-amount"
                className="text-[13px] font-medium text-[#111827]"
              >
                Nominal (Rp) *
              </label>
              <input
                id="req-amount"
                type="number"
                required
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Contoh: 250000"
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="req-date"
              className="text-[13px] font-medium text-[#111827]"
            >
              Tanggal Transaksi *
            </label>
            <input
              id="req-date"
              type="date"
              required
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="req-proker"
              className="text-[13px] font-medium text-[#111827]"
            >
              Proker Terkait (Opsional)
            </label>
            <select
              id="req-proker"
              value={selectedProkerId}
              onChange={(e) => setSelectedProkerId(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              <option value="">— Tidak terkait program kerja —</option>
              {prokerOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="req-desc"
              className="text-[13px] font-medium text-[#111827]"
            >
              Keterangan / Keperluan
            </label>
            <textarea
              id="req-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan rincian pengajuan..."
              className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="req-proof"
              className="text-[13px] font-medium text-[#111827]"
            >
              Upload Bukti Nota / Transfer (Opsional)
            </label>
            <Dropzone
              id="req-proof"
              accept="image/*"
              title="Pilih atau seret gambar bukti nota"
              subtitle="Format PNG / JPG / WebP"
              selectedFileName={proofFile?.name ?? null}
              onFileSelect={setProofFile}
            />
          </div>
        </form>
      </SoftModal>

      {/* 15T Modal Detail Pengajuan Saya (+ Ajukan Ulang jika Rejected) */}
      <SoftModal
        open={Boolean(selectedRequest)}
        title="Detail Pengajuan Saya"
        subtitle={selectedRequest?.source_or_target}
        icon={<Receipt className="h-4 w-4" strokeWidth={1.75} />}
        iconTone={selectedRequest?.status === 'Rejected' ? 'red' : 'blue'}
        onClose={() => setSelectedRequest(null)}
        footer={
          selectedRequest?.status === 'Rejected' ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resubmitting || resubmitKasAsistenBlocked}
                onClick={() => void handleResubmit()}
                className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
              >
                {resubmitting ? 'Mengajukan Ulang...' : 'Ajukan Ulang'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setSelectedRequest(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Tutup
            </button>
          )
        }
      >
        {selectedRequest ? (
          selectedRequest.status === 'Rejected' ? (
            <div className="flex flex-col gap-3">
              {selectedRequest.rejection_note ? (
                <div className="rounded-lg bg-[#FEF2F2] px-3 py-2.5 text-[12px] text-[#DC2626]">
                  Catatan Penolakan Bendahara: {selectedRequest.rejection_note}
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="resubmit-title"
                  className="text-[12px] font-medium text-[#111827]"
                >
                  Judul Pengajuan *
                </label>
                <input
                  id="resubmit-title"
                  type="text"
                  value={resubmitTitle}
                  onChange={(e) => setResubmitTitle(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="resubmit-category"
                  className="text-[12px] font-medium text-[#111827]"
                >
                  Kategori *
                </label>
                <select
                  id="resubmit-category"
                  value={resubmitCategory}
                  onChange={(e) =>
                    setResubmitCategory(e.target.value as FinanceCategory)
                  }
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px]"
                >
                  <option value="Kas Asisten">Kas Asisten</option>
                  <option value="Pengeluaran Lab">Pengeluaran Lab</option>
                  <option value="Pengeluaran Proker">Pengeluaran Proker</option>
                  <option value="Pemasukan">Pemasukan</option>
                </select>
              </div>

              {resubmitCategory === 'Kas Asisten' ? (
                renderKasAsistenSelector(
                  'resubmit-dues-months',
                  resubmitDuesMonthCount,
                  setResubmitDuesMonthCount
                )
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="resubmit-amount"
                    className="text-[12px] font-medium text-[#111827]"
                  >
                    Nominal (Rp) *
                  </label>
                  <input
                    id="resubmit-amount"
                    type="number"
                    value={resubmitAmount}
                    onChange={(e) => setResubmitAmount(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px]"
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="resubmit-date"
                  className="text-[12px] font-medium text-[#111827]"
                >
                  Tanggal Transaksi *
                </label>
                <input
                  id="resubmit-date"
                  type="date"
                  value={resubmitDate}
                  onChange={(e) => setResubmitDate(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="resubmit-desc"
                  className="text-[12px] font-medium text-[#111827]"
                >
                  Keterangan
                </label>
                <textarea
                  id="resubmit-desc"
                  rows={2}
                  value={resubmitDesc}
                  onChange={(e) => setResubmitDesc(e.target.value)}
                  className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-2.5 text-[13px]"
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-[13px]">
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3.5">
                <div className="text-[15px] font-bold text-[#111827]">
                  {selectedRequest.source_or_target}
                </div>
                <div className="mt-1 text-[12px] text-[#6B7280]">
                  {selectedRequest.category} ·{' '}
                  <span className="font-semibold text-[#111827]">
                    {formatRupiah(selectedRequest.amount)}
                  </span>{' '}
                  · Status: {selectedRequest.status}
                </div>
              </div>
              <p className="text-[#4B5563]">
                {selectedRequest.description ??
                  'Tidak ada keterangan tambahan.'}
              </p>
              {selectedRequest.proof_url ? (
                <ProofViewer
                  url={selectedRequest.proof_url}
                  alt="Bukti pengajuan"
                  maxHeightClass="max-h-[220px]"
                />
              ) : null}
            </div>
          )
        ) : null}
      </SoftModal>
    </div>
  );
}
