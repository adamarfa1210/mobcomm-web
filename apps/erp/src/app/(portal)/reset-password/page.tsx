'use client';

import { Check, Copy, KeyRound, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { Pagination } from '@/components/ui/pagination';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface ResetPasswordItem {
  id: string;
  assistant_id: string;
  nim: string;
  full_name: string;
  jabatan: {
    id: string;
    name: string;
  };
  reason: string;
  rejection_note: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  created_at: string;
  assistant_profile_completed: boolean;
  assistant_must_change_password?: boolean;
  assistant_status: string;
  can_regenerate: boolean;
}

function formatDateSub(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const PAGE_SIZE = 6;

export default function ResetPasswordPage() {
  const { user, permissions, loading: authLoading, refreshAuth } = useAuth();
  const canAccess = permissions['reset_pw.acc'] === 'ALLOWED';
  const [activeFilter, setActiveFilter] = useState<string>('PENDING');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15AA Konfirmasi ACC Reset
  const [accTarget, setAccTarget] = useState<ResetPasswordItem | null>(null);
  const [accSubmitting, setAccSubmitting] = useState(false);

  // 15AB Tolak Pengajuan
  const [rejectTarget, setRejectTarget] = useState<ResetPasswordItem | null>(
    null
  );
  const [rejectionNote, setRejectionNote] = useState('');
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  // Modal Hasil Password Sementara Satu-Kali & Generate Ulang
  const [revealedCredential, setRevealedCredential] = useState<{
    nim: string;
    fullName: string;
    temporaryPassword: string;
    mode: 'approve' | 'regenerate';
  } | null>(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [regenerateTarget, setRegenerateTarget] =
    useState<ResetPasswordItem | null>(null);
  const [regenerateSubmitting, setRegenerateSubmitting] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const {
    data: resetData,
    isLoading: loading,
    refresh: refreshRequests,
  } = useRealtimeQuery<{ requests: ResetPasswordItem[] }>(
    canAccess ? '/api/reset-password?status=ALL' : null,
    {
      topics: ['reset-password'],
      staleTimeMs: 4000,
    }
  );

  const allRequests = useMemo(() => resetData?.requests ?? [], [resetData]);

  async function loadRequests() {
    invalidateTopics(['reset-password', 'auth', 'dashboard']);
    await refreshRequests();
  }

  const counts = useMemo(() => {
    const pending = allRequests.filter((r) => r.status === 'PENDING').length;
    const done = allRequests.filter((r) => r.status !== 'PENDING').length;
    return { pending, all: allRequests.length, done };
  }, [allRequests]);

  const filterTabs: readonly UnderlineTabItem[] = useMemo(
    () => [
      { id: 'PENDING', label: `Pending (${counts.pending})` },
      { id: 'ALL', label: `Semua (${counts.all})` },
      { id: 'DONE', label: `Selesai (${counts.done})` },
    ],
    [counts]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRequests.filter((r) => {
      if (activeFilter === 'PENDING' && r.status !== 'PENDING') return false;
      if (activeFilter === 'DONE' && r.status === 'PENDING') return false;
      if (q) {
        return (
          r.nim.toLowerCase().includes(q) ||
          r.full_name.toLowerCase().includes(q) ||
          r.jabatan.name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allRequests, activeFilter, searchQuery]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredRequests.length / PAGE_SIZE)
  );
  const paginatedRequests = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRequests.slice(start, start + PAGE_SIZE);
  }, [filteredRequests, currentPage]);

  async function handleCopyTemporaryPassword(password: string) {
    try {
      await navigator.clipboard.writeText(password);
      setCopiedPassword(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedPassword(false);
      }, 2000);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menyalin password sementara ke clipboard browser.',
      });
    }
  }

  function closeRevealedCredentialModal() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setRevealedCredential(null);
    setCopiedPassword(false);
  }

  async function handleConfirmAcc() {
    if (!accTarget) return;
    const target = accTarget;
    setAccSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/reset-password/${target.id}/approve`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as {
        message?: string;
        temporary_password?: string;
      };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyetujui reset password',
        });
        return;
      }
      setAccTarget(null);
      setCopiedPassword(false);
      if (data.temporary_password) {
        setRevealedCredential({
          nim: target.nim,
          fullName: target.full_name,
          temporaryPassword: data.temporary_password,
          mode: 'approve',
        });
      }
      setFeedback({
        type: 'success',
        text: `Password untuk NIM ${target.nim} telah direset ke password sementara.`,
      });
      await loadRequests();
      await refreshAuth();
    } finally {
      setAccSubmitting(false);
    }
  }

  async function handleConfirmRegenerate() {
    if (!regenerateTarget) return;
    const target = regenerateTarget;
    setRegenerateSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/reset-password/${target.id}/regenerate`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as {
        message?: string;
        temporary_password?: string;
      };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal membuat ulang password sementara',
        });
        setRegenerateTarget(null);
        return;
      }
      setRegenerateTarget(null);
      setCopiedPassword(false);
      if (data.temporary_password) {
        setRevealedCredential({
          nim: target.nim,
          fullName: target.full_name,
          temporaryPassword: data.temporary_password,
          mode: 'regenerate',
        });
      }
      setFeedback({
        type: 'success',
        text: `Password sementara baru untuk NIM ${target.nim} telah diterbitkan.`,
      });
      await loadRequests();
      await refreshAuth();
    } finally {
      setRegenerateSubmitting(false);
    }
  }

  async function handleConfirmReject() {
    if (!rejectTarget) return;
    if (rejectionNote.trim().length < 3) {
      setFeedback({
        type: 'error',
        text: 'Catatan penolakan minimal 3 karakter',
      });
      return;
    }

    setRejectSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/reset-password/${rejectTarget.id}/reject`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ rejection_note: rejectionNote.trim() }),
        }
      );
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menolak pengajuan reset password',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Pengajuan reset password NIM ${rejectTarget.nim} telah ditolak.`,
      });
      setRejectTarget(null);
      setRejectionNote('');
      await loadRequests();
      await refreshAuth();
    } finally {
      setRejectSubmitting(false);
    }
  }

  if (!authLoading && user && !canAccess) {
    return (
      <div className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] p-6">
        <h1 className="text-[16px] font-bold text-[#991B1B]">
          Akses Persetujuan Reset Password Ditolak
        </h1>
        <p className="mt-1.5 text-[13px] text-[#7F1D1D]">
          Jabatan Anda ({user.jabatan.name}) tidak memiliki izin untuk mengakses
          halaman Persetujuan Reset Password.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Persetujuan Reset Password
        </h1>
      </div>

      {/* Tabs Left + Search Right (04) */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E5E7EB]">
        <div className="-mb-px">
          <UnderlineTabs
            tabs={filterTabs}
            activeTab={activeFilter}
            onTabChange={(id) => {
              setActiveFilter(id);
              setCurrentPage(1);
            }}
          />
        </div>

        <div className="relative mb-2 w-full sm:w-[240px]">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#9CA3AF]"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari NIM atau nama asisten..."
            aria-label="Cari NIM atau nama asisten"
            className="h-8 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
          />
        </div>
      </div>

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

      <div className="rounded-xl border border-[#E5E7EB] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[12px] font-semibold text-[#4B5563]">
                <th className="px-4 py-2.5">NIM</th>
                <th className="px-4 py-2.5">Nama Asisten</th>
                <th className="px-4 py-2.5">Jabatan</th>
                <th className="px-4 py-2.5">Alasan Pengajuan</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Aksi Persetujuan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Memuat antrean pengajuan reset password...
                  </td>
                </tr>
              ) : paginatedRequests.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Tidak ada pengajuan reset password pada tab ini.
                  </td>
                </tr>
              ) : (
                paginatedRequests.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8F9FA]">
                    <td className="px-4 py-3 font-medium whitespace-nowrap text-[#4B5563]">
                      {item.nim}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#111827]">
                        {item.full_name}
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        Diajukan {formatDateSub(item.created_at)}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#4B5563]">
                      {item.jabatan.name}
                    </td>
                    <td className="px-4 py-3 text-[#4B5563]">{item.reason}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          item.status === 'APPROVED'
                            ? 'bg-[#ECFDF5] text-[#15803D]'
                            : item.status === 'REJECTED'
                              ? 'bg-[#FEF2F2] text-[#DC2626]'
                              : 'bg-[#FEF3C7] text-[#B45309]'
                        }`}
                      >
                        {item.status === 'APPROVED'
                          ? '✓ Approved'
                          : item.status === 'REJECTED'
                            ? '× Rejected'
                            : '• Pending'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {item.status === 'PENDING' ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setAccTarget(item)}
                            aria-label={`ACC reset ${item.nim}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1E242B] px-3 text-[12px] font-semibold text-white hover:bg-[#111827]"
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span>ACC Reset</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectTarget(item);
                              setRejectionNote('');
                            }}
                            aria-label={`Tolak reset ${item.nim}`}
                            className="inline-flex h-8 items-center rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
                          >
                            Tolak
                          </button>
                        </div>
                      ) : item.status === 'APPROVED' ? (
                        item.can_regenerate ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            <span className="text-[12px] font-medium text-[#B45309]">
                              Menunggu Login
                            </span>
                            <button
                              type="button"
                              onClick={() => setRegenerateTarget(item)}
                              aria-label={`Generate ulang password ${item.nim}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-[12px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
                            >
                              <RefreshCw
                                className="h-3.5 w-3.5"
                                strokeWidth={1.75}
                              />
                              <span>Generate Ulang</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[12px] text-[#6B7280]">
                            {item.assistant_profile_completed &&
                            !item.assistant_must_change_password
                              ? 'Di-ACC (Password Diganti)'
                              : item.assistant_status !== 'Aktif'
                                ? 'Di-ACC (Akun Non-Aktif)'
                                : 'Di-ACC (Password Sementara)'}
                          </span>
                        )
                      ) : (
                        <span className="text-[12px] text-[#6B7280]">
                          {`Ditolak · ${item.rejection_note ?? '—'}`}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-[#EAECF0] px-4 py-3">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </div>
      </div>

      {/* 15AA Modal Konfirmasi ACC Reset Password */}
      <SoftModal
        open={Boolean(accTarget)}
        title="Konfirmasi ACC Reset Password"
        subtitle={
          accTarget ? `${accTarget.full_name} · ${accTarget.nim}` : undefined
        }
        icon={<KeyRound className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setAccTarget(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setAccTarget(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={accSubmitting}
              onClick={() => void handleConfirmAcc()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {accSubmitting ? 'Memproses...' : 'Ya, Reset Password'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Password akun{' '}
          <span className="font-semibold text-[#111827]">
            {accTarget?.full_name} ({accTarget?.nim})
          </span>{' '}
          akan direset ke password sementara acak yang hanya ditampilkan satu
          kali setelah disetujui. Asisten wajib mengganti password saat login
          berikutnya.
        </p>
      </SoftModal>

      {/* 15AB Modal Tolak Pengajuan Reset Password */}
      <SoftModal
        open={Boolean(rejectTarget)}
        title="Tolak Pengajuan Reset Password"
        subtitle={
          rejectTarget
            ? `${rejectTarget.full_name} · ${rejectTarget.nim}`
            : undefined
        }
        icon={<X className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setRejectTarget(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={rejectSubmitting}
              onClick={() => void handleConfirmReject()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
            >
              {rejectSubmitting ? 'Menolak...' : 'Tolak Pengajuan'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="reject-pw-note"
            className="text-[13px] font-medium text-[#111827]"
          >
            Alasan Penolakan *
          </label>
          <textarea
            id="reject-pw-note"
            rows={3}
            value={rejectionNote}
            onChange={(e) => setRejectionNote(e.target.value)}
            placeholder="Tuliskan alasan penolakan reset password..."
            className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
          />
        </div>
      </SoftModal>

      {/* Modal Konfirmasi Generate Ulang Password Sementara */}
      <SoftModal
        open={Boolean(regenerateTarget)}
        title="Generate Ulang Password Sementara"
        subtitle={
          regenerateTarget
            ? `${regenerateTarget.full_name} · ${regenerateTarget.nim}`
            : undefined
        }
        icon={<RefreshCw className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="amber"
        onClose={() => setRegenerateTarget(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRegenerateTarget(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={regenerateSubmitting}
              onClick={() => void handleConfirmRegenerate()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {regenerateSubmitting ? 'Memproses...' : 'Ya, Generate Ulang'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Password sementara sebelumnya untuk{' '}
          <span className="font-semibold text-[#111827]">
            {regenerateTarget?.full_name} ({regenerateTarget?.nim})
          </span>{' '}
          akan langsung tidak berlaku dan diganti dengan password sementara acak
          baru yang hanya ditampilkan satu kali.
        </p>
      </SoftModal>

      {/* Modal Hasil Reset Password (One-Time Temporary Password Reveal) */}
      <SoftModal
        open={Boolean(revealedCredential)}
        title="Password Sementara"
        subtitle={
          revealedCredential
            ? `${revealedCredential.fullName} · ${revealedCredential.nim}`
            : undefined
        }
        icon={<KeyRound className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="green"
        preventBackdropClose
        onClose={closeRevealedCredentialModal}
        footer={
          <button
            type="button"
            onClick={closeRevealedCredentialModal}
            className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827]"
          >
            Selesai, Tutup
          </button>
        }
      >
        {revealedCredential ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-[#FDE68A] bg-[#FEF3C7] px-3 py-2 text-[12px] leading-relaxed text-[#92400E]">
              {revealedCredential.mode === 'regenerate'
                ? 'Password sementara baru berhasil diperbarui. '
                : ''}
              Salin dan kirimkan password sementara ini ke asisten melalui kanal
              privat sekarang. Demi keamanan, password hanya ditampilkan satu
              kali dan tidak dapat dilihat kembali setelah modal ditutup. Asisten
              wajib mengganti password saat login berikutnya.
            </div>

            <div className="space-y-2 rounded-lg border border-[#D1D5DB] bg-[#F8F9FA] p-3">
              <div className="flex items-center justify-between text-[12px] text-[#4B5563]">
                <span>NIM</span>
                <span className="font-semibold text-[#111827]">
                  {revealedCredential.nim}
                </span>
              </div>
              <div className="flex items-center gap-2 border-t border-[#E5E7EB] pt-2">
                <code
                  data-testid="temporary-password-value"
                  className="min-w-0 flex-1 break-all font-mono text-[14px] font-bold tracking-wide text-[#111827]"
                >
                  {revealedCredential.temporaryPassword}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyTemporaryPassword(
                      revealedCredential.temporaryPassword
                    )
                  }
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#1E242B] px-3 text-[12px] font-semibold text-white hover:bg-[#111827]"
                >
                  {copiedPassword ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  <span>{copiedPassword ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </SoftModal>
    </div>
  );
}
