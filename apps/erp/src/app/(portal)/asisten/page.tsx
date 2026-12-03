'use client';

import type { JabatanCategory } from '@mobcomm/shared';
import {
  Download,
  Eye,
  EyeOff,
  Pencil,
  Search,
  Trash2,
  Upload,
  UserCog,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { Dropzone } from '@/components/ui/dropzone';
import { Pagination } from '@/components/ui/pagination';
import { SoftModal } from '@/components/ui/soft-modal';
import type { UnderlineTabItem } from '@/components/ui/underline-tabs';
import { extractNimsFromFile } from '@/lib/import-nim-parser';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface JabatanOption {
  id: string;
  name: string;
  category: JabatanCategory;
  sort_order?: number;
  exclude_from_count?: boolean;
}

interface DivisionOption {
  id: string;
  name: string;
}

interface AssistantItem {
  id: string;
  nim: string;
  full_name: string | null;
  nickname: string | null;
  assistant_code: string | null;
  prodi: string | null;
  angkatan: string | null;
  whatsapp_number: string | null;
  instagram: string | null;
  status: string;
  profile_completed: boolean;
  display_status: string;
  jabatan_id: string;
  jabatan: JabatanOption;
  division_id: string | null;
  division: DivisionOption | null;
}

const IMPORT_TABS: readonly UnderlineTabItem[] = [
  { id: 'upload', label: 'Upload File (XLSX/CSV)' },
  { id: 'paste', label: 'Paste NIM' },
];

const PAGE_SIZE = 8;

export default function MasterAsistenPage() {
  const { permissions } = useAuth();
  const canCrud = permissions['master.asisten'] === 'CRUD';
  const canViewAdmin = permissions['master.asisten_admin'] === 'ALLOWED';

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [jabatanFilter, setJabatanFilter] = useState('ALL');
  const [divisionFilter, setDivisionFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [hideAdmin, setHideAdmin] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15D-A / 15D-B Import Modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTab, setImportTab] = useState<string>('upload');
  const [defaultJabatanId, setDefaultJabatanId] = useState<string>('');
  const [defaultDivisionId, setDefaultDivisionId] = useState<string>('');
  const [pasteNimsText, setPasteNimsText] = useState('');
  const [uploadedNims, setUploadedNims] = useState<string[]>([]);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [importSubmitting, setImportSubmitting] = useState(false);

  // 15H Kelola Asisten Modal
  const [selectedAssistant, setSelectedAssistant] =
    useState<AssistantItem | null>(null);
  const [editJabatanId, setEditJabatanId] = useState<string>('');
  const [editDivisionId, setEditDivisionId] = useState<string>('');
  const [editStatus, setEditStatus] = useState<string>('Aktif');
  const [manageSubmitting, setManageSubmitting] = useState(false);

  // 15I Konfirmasi Hapus Modal
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  const isAdminHidden = !canViewAdmin || hideAdmin;

  const assistantsUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (jabatanFilter !== 'ALL') params.set('jabatan_id', jabatanFilter);
    if (divisionFilter !== 'ALL') params.set('division_id', divisionFilter);
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (!isAdminHidden) params.set('include_admin', 'true');
    const qs = params.toString();
    return qs ? `/api/assistants?${qs}` : '/api/assistants';
  }, [
    debouncedSearch,
    jabatanFilter,
    divisionFilter,
    statusFilter,
    isAdminHidden,
  ]);

  const {
    data: assistantsData,
    isLoading: loading,
    refresh: refreshAssistants,
  } = useRealtimeQuery<{ assistants: AssistantItem[] }>(assistantsUrl, {
    topics: ['assistants', 'settings'],
    keepPreviousData: true,
    staleTimeMs: 4000,
  });

  const { data: jabatanData } = useRealtimeQuery<{ jabatan: JabatanOption[] }>(
    '/api/settings/jabatan',
    {
      topics: ['settings'],
      staleTimeMs: 10000,
    }
  );

  const { data: divisionsData } = useRealtimeQuery<{
    divisions: DivisionOption[];
  }>('/api/settings/divisions', {
    topics: ['settings'],
    staleTimeMs: 10000,
  });

  const assistants = useMemo(
    () => assistantsData?.assistants ?? [],
    [assistantsData]
  );
  const jabatanList = useMemo(
    () => jabatanData?.jabatan ?? [],
    [jabatanData]
  );
  const filterJabatanList = useMemo(
    () =>
      isAdminHidden
        ? jabatanList.filter((j) => !j.exclude_from_count)
        : jabatanList,
    [jabatanList, isAdminHidden]
  );
  const assignableJabatanList = useMemo(
    () =>
      canViewAdmin
        ? jabatanList
        : jabatanList.filter((j) => !j.exclude_from_count),
    [jabatanList, canViewAdmin]
  );
  const divisionList = useMemo(
    () => divisionsData?.divisions ?? [],
    [divisionsData]
  );

  const selectedDefaultJabatan = useMemo(
    () => jabatanList.find((j) => j.id === defaultJabatanId) ?? null,
    [jabatanList, defaultJabatanId]
  );
  const selectedEditJabatan = useMemo(
    () => jabatanList.find((j) => j.id === editJabatanId) ?? null,
    [jabatanList, editJabatanId]
  );

  useEffect(() => {
    if (assignableJabatanList[0] && !defaultJabatanId) {
      const staffDefault = assignableJabatanList.find(
        (j) => j.category === 'STAFF_DIVISI'
      );
      setDefaultJabatanId((staffDefault ?? assignableJabatanList[0]).id);
    }
  }, [assignableJabatanList, defaultJabatanId]);

  useEffect(() => {
    if (
      jabatanFilter !== 'ALL' &&
      !filterJabatanList.some((j) => j.id === jabatanFilter)
    ) {
      setJabatanFilter('ALL');
    }
  }, [jabatanFilter, filterJabatanList]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedSearch,
    jabatanFilter,
    divisionFilter,
    statusFilter,
    isAdminHidden,
  ]);

  const totalPages = Math.max(1, Math.ceil(assistants.length / PAGE_SIZE));
  const paginatedAssistants = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return assistants.slice(start, start + PAGE_SIZE);
  }, [assistants, currentPage]);

  const parsedPasteNims = useMemo(() => {
    return Array.from(
      new Set(
        pasteNimsText
          .split(/[\n,;|\s]+/)
          .map((item) => item.trim())
          .filter((item) => /^\d{4,}$/.test(item))
      )
    );
  }, [pasteNimsText]);

  async function handleDropzoneFileSelect(file: File | null) {
    if (!file) {
      setUploadedFileName('');
      setUploadedNims([]);
      return;
    }
    setUploadedFileName(file.name);
    setFeedback(null);
    try {
      const extracted = await extractNimsFromFile(file);
      setUploadedNims(extracted);
      if (extracted.length === 0) {
        setFeedback({
          type: 'error',
          text: 'Tidak ada NIM valid (6–15 digit) yang ditemukan di dalam file.',
        });
      }
    } catch (err) {
      setUploadedNims([]);
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membaca file daftar NIM',
      });
    }
  }

  async function handleBulkImport() {
    setFeedback(null);
    const nimsToImport =
      importTab === 'upload' ? uploadedNims : parsedPasteNims;

    if (nimsToImport.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Masukkan minimal 1 NIM numerik valid untuk diimport.',
      });
      return;
    }

    if (!defaultJabatanId) {
      setFeedback({
        type: 'error',
        text: 'Pilih Jabatan Default Akun Baru terlebih dahulu.',
      });
      return;
    }

    setImportSubmitting(true);
    try {
      const importDivisionId =
        selectedDefaultJabatan?.category === 'INTI'
          ? null
          : defaultDivisionId || null;
      const res = await fetch('/api/assistants/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          nims: nimsToImport,
          jabatan_id: defaultJabatanId,
          division_id: importDivisionId,
        }),
      });

      const data = (await res.json()) as {
        imported_count?: number;
        message?: string;
      };

      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal melakukan import NIM',
        });
        return;
      }

      setFeedback({
        type: 'success',
        text: `Berhasil mengimport ${data.imported_count ?? 0} akun asisten baru.`,
      });
      setImportModalOpen(false);
      setDefaultDivisionId('');
      setPasteNimsText('');
      setUploadedNims([]);
      setUploadedFileName('');
      invalidateTopics(['assistants', 'dashboard', 'auth']);
      await refreshAssistants();
    } finally {
      setImportSubmitting(false);
    }
  }

  function openManageModal(item: AssistantItem) {
    setSelectedAssistant(item);
    setEditJabatanId(item.jabatan_id);
    setEditDivisionId(item.division_id ?? '');
    setEditStatus(item.status);
  }

  async function handleSaveManage() {
    if (!selectedAssistant) return;
    const requiresDivision =
      selectedEditJabatan && selectedEditJabatan.category !== 'INTI';
    if (requiresDivision && !editDivisionId) {
      setFeedback({
        type: 'error',
        text: 'Divisi wajib dipilih untuk jabatan Kepala Divisi atau Staff Divisi.',
      });
      return;
    }

    setManageSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/assistants/${selectedAssistant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          jabatan_id: editJabatanId,
          division_id: requiresDivision ? editDivisionId : null,
          status: editStatus,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyimpan perubahan asisten',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Data jabatan dan status asisten berhasil diperbarui.',
      });
      setSelectedAssistant(null);
      invalidateTopics(['assistants', 'dashboard', 'auth']);
      await refreshAssistants();
    } finally {
      setManageSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!selectedAssistant) return;
    setDeleteSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/assistants/${selectedAssistant.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menghapus akun asisten',
        });
        setDeleteConfirmOpen(false);
        return;
      }
      setFeedback({
        type: 'success',
        text: `Akun ${selectedAssistant.nim} telah dihapus.`,
      });
      setDeleteConfirmOpen(false);
      setSelectedAssistant(null);
      invalidateTopics(['assistants', 'dashboard', 'auth']);
      await refreshAssistants();
    } finally {
      setDeleteSubmitting(false);
    }
  }

  function renderDefaultImportFields(idPrefix: string) {
    const showOptionalDivision =
      selectedDefaultJabatan && selectedDefaultJabatan.category !== 'INTI';
    return (
      <>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${idPrefix}-jabatan`}
            className="text-[13px] font-medium text-[#111827]"
          >
            Role Default Akun Baru *
          </label>
          <select
            id={`${idPrefix}-jabatan`}
            value={defaultJabatanId}
            onChange={(e) => setDefaultJabatanId(e.target.value)}
            className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
          >
            {assignableJabatanList.map((jab) => (
              <option key={jab.id} value={jab.id}>
                {jab.name}
              </option>
            ))}
          </select>
        </div>

        {showOptionalDivision ? (
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-division`}
              className="text-[13px] font-medium text-[#111827]"
            >
              Divisi Default (Opsional)
            </label>
            <select
              id={`${idPrefix}-division`}
              value={defaultDivisionId}
              onChange={(e) => setDefaultDivisionId(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              <option value="">
                — Belum diatur (pilih nanti di Kelola Asisten) —
              </option>
              {divisionList.map((div) => (
                <option key={div.id} value={div.id}>
                  {div.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Data Master Asisten
        </h1>
        {canCrud ? (
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E242B] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#111827]"
          >
            <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Import NIM</span>
          </button>
        ) : null}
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

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#9CA3AF]"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari NIM, nama, kode, atau prodi..."
            aria-label="Cari NIM, nama, kode, atau prodi"
            className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-9 text-[13px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter Jabatan"
          value={jabatanFilter}
          onChange={(e) => setJabatanFilter(e.target.value)}
          className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[13px] font-medium text-[#111827] focus:border-[#2563EB] focus:outline-none"
        >
          <option value="ALL">Semua Jabatan</option>
          {filterJabatanList.map((jab) => (
            <option key={jab.id} value={jab.id}>
              {jab.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter Divisi"
          value={divisionFilter}
          onChange={(e) => setDivisionFilter(e.target.value)}
          className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[13px] font-medium text-[#111827] focus:border-[#2563EB] focus:outline-none"
        >
          <option value="ALL">Semua Divisi</option>
          <option value="NONE">Inti / Tanpa Divisi</option>
          {divisionList.map((div) => (
            <option key={div.id} value={div.id}>
              {div.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[13px] font-medium text-[#111827] focus:border-[#2563EB] focus:outline-none"
        >
          <option value="ALL">Status: Semua</option>
          <option value="Aktif">Aktif</option>
          <option value="Non-Aktif">Non-Aktif</option>
          <option value="Alumni">Alumni</option>
          <option value="Onboarding">Onboarding</option>
        </select>

        {canViewAdmin ? (
          <button
            type="button"
            aria-pressed={hideAdmin}
            onClick={() => setHideAdmin((prev) => !prev)}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors ${
              hideAdmin
                ? 'border-[#1E242B] bg-[#1E242B] text-white hover:bg-[#111827]'
                : 'border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F8F9FA]'
            }`}
          >
            {hideAdmin ? (
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>Hide Admin</span>
          </button>
        ) : null}
      </div>

      <div className="rounded-xl border border-[#E5E7EB] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[12px] font-semibold text-[#4B5563]">
                <th className="px-2 py-2.5">NIM</th>
                <th className="px-2 py-2.5">Nama Lengkap</th>
                <th className="px-2 py-2.5">Jabatan</th>
                <th className="px-2 py-2.5">Divisi</th>
                <th className="px-2 py-2.5">Prodi</th>
                <th className="px-2 py-2.5">Angk.</th>
                <th className="px-2 py-2.5">Kode</th>
                <th className="px-2 py-2.5">WA Aktif</th>
                <th className="px-2 py-2.5">IG</th>
                <th className="px-2 py-2.5">Status</th>
                <th className="px-2 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {loading ? (
                <tr>
                  <td
                    colSpan={11}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Memuat data asisten...
                  </td>
                </tr>
              ) : paginatedAssistants.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Belum ada data asisten yang sesuai filter.
                  </td>
                </tr>
              ) : (
                paginatedAssistants.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8F9FA]">
                    <td className="px-2 py-3 font-medium whitespace-nowrap text-[#4B5563]">
                      {item.nim}
                    </td>
                    <td className="max-w-[145px] truncate px-2 py-3 font-semibold text-[#111827]">
                      {item.full_name ?? '— (Belum diisi)'}
                    </td>
                    <td className="max-w-[120px] truncate px-2 py-3 text-[#4B5563]">
                      {item.jabatan.name}
                    </td>
                    <td className="max-w-[120px] truncate px-2 py-3 text-[#4B5563]">
                      {item.division?.name ?? '—'}
                    </td>
                    <td
                      title={item.prodi ?? undefined}
                      className="max-w-[125px] truncate px-2 py-3 text-[#4B5563]"
                    >
                      {item.prodi ?? '—'}
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap text-[#4B5563]">
                      {item.angkatan ?? '—'}
                    </td>
                    <td className="px-2 py-3 font-semibold tracking-wider whitespace-nowrap text-[#111827]">
                      {item.assistant_code ?? (
                        <span className="font-normal text-[#4B5563]">—</span>
                      )}
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap text-[#4B5563]">
                      {item.whatsapp_number ?? '—'}
                    </td>
                    <td className="max-w-[100px] truncate px-2 py-3 text-[#4B5563]">
                      {item.instagram ?? '—'}
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          item.display_status === 'Aktif'
                            ? 'bg-[#ECFDF5] text-[#15803D]'
                            : item.display_status === 'Onboarding'
                              ? 'bg-[#EFF6FF] text-[#2563EB]'
                              : item.display_status === 'Non-Aktif'
                                ? 'bg-[#FEF3C7] text-[#B45309]'
                                : 'bg-[#F3F4F6] text-[#4B5563]'
                        }`}
                      >
                        {item.display_status !== 'Onboarding' &&
                        item.display_status !== 'Alumni' ? (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              item.display_status === 'Aktif'
                                ? 'bg-[#15803D]'
                                : 'bg-[#B45309]'
                            }`}
                          />
                        ) : null}
                        {item.display_status}
                      </span>
                    </td>
                    <td className="px-2.5 py-3 text-right">
                      {canCrud ? (
                        <button
                          type="button"
                          onClick={() => openManageModal(item)}
                          aria-label={`Kelola asisten ${item.nim}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#4B5563] transition-colors hover:bg-[#F3F4F6] hover:text-[#111827]"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      ) : (
                        <span className="text-[12px] text-[#9CA3AF]">—</span>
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

      {/* 15D-A / 15D-B Modal Import Massal NIM */}
      <SoftModal
        open={importModalOpen}
        title="Import Massal Asisten"
        subtitle="Master Asisten · Batch Onboarding via NIM"
        icon={<UserCog className="h-5 w-5" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setImportModalOpen(false)}
        tabs={IMPORT_TABS}
        activeTab={importTab}
        onTabChange={setImportTab}
        footer={
          <>
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={importSubmitting}
              onClick={() => void handleBulkImport()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {importSubmitting
                ? 'Mengimport...'
                : importTab === 'upload'
                  ? 'Import File'
                  : `Import ${parsedPasteNims.length} Akun`}
            </button>
          </>
        }
      >
        {importTab === 'upload' ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label
                htmlFor="import-file-input"
                className="text-[13px] font-medium text-[#111827]"
              >
                File Data Asisten (.xlsx / .csv) *
              </label>

              <Dropzone
                id="import-file-input"
                accept=".csv,.xlsx,.txt"
                title="Pilih atau seret file .xlsx / .csv ke sini"
                subtitle={
                  uploadedFileName
                    ? `${uploadedNims.length} NIM terdeteksi`
                    : 'Maks. 5 MB · Format 1 kolom berisi NIM asisten'
                }
                selectedFileName={uploadedFileName || null}
                onFileSelect={handleDropzoneFileSelect}
              />

              <a
                href="/api/assistants/template"
                download="template-import-nim-mobcomm.csv"
                className="mt-0.5 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#2563EB] hover:underline"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Download Template (.xlsx / .csv)</span>
              </a>
            </div>

            {renderDefaultImportFields('import-default-upload')}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="paste-nims-textarea"
                className="text-[13px] font-medium text-[#111827]"
              >
                Daftar NIM *
              </label>
              <textarea
                id="paste-nims-textarea"
                rows={4}
                value={pasteNimsText}
                onChange={(e) => setPasteNimsText(e.target.value)}
                placeholder="Tempel daftar NIM (satu NIM per baris)..."
                className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
              />
            </div>

            {renderDefaultImportFields('import-default-paste')}
          </div>
        )}
      </SoftModal>

      {/* 15H Modal Kelola Asisten */}
      <SoftModal
        open={Boolean(selectedAssistant) && !deleteConfirmOpen}
        title="Kelola Asisten"
        subtitle={
          selectedAssistant
            ? `${selectedAssistant.full_name ?? 'Belum diisi'} · ${selectedAssistant.nim}`
            : undefined
        }
        icon={<Pencil className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSelectedAssistant(null)}
        leftFooter={
          canCrud ? (
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2]"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Hapus Akun</span>
            </button>
          ) : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setSelectedAssistant(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={manageSubmitting}
              onClick={() => void handleSaveManage()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {manageSubmitting ? 'Menyimpan...' : 'Simpan'}
            </button>
          </>
        }
      >
        {selectedAssistant ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="manage-jabatan"
                className="text-[13px] font-medium text-[#111827]"
              >
                Jabatan (Master Jabatan) *
              </label>
              <select
                id="manage-jabatan"
                value={editJabatanId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setEditJabatanId(nextId);
                  const nextJab = jabatanList.find((j) => j.id === nextId);
                  if (nextJab?.category === 'INTI') {
                    setEditDivisionId('');
                  }
                }}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
              >
                {jabatanList
                  .filter(
                    (jab) =>
                      canViewAdmin ||
                      !jab.exclude_from_count ||
                      jab.id === selectedAssistant.jabatan_id
                  )
                  .map((jab) => (
                    <option key={jab.id} value={jab.id}>
                      {jab.name}
                    </option>
                  ))}
              </select>
            </div>

            {selectedEditJabatan && selectedEditJabatan.category !== 'INTI' ? (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="manage-division"
                  className="text-[13px] font-medium text-[#111827]"
                >
                  Divisi (Master Divisi) *
                </label>
                <select
                  id="manage-division"
                  value={editDivisionId}
                  onChange={(e) => setEditDivisionId(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
                >
                  <option value="">— Pilih Divisi —</option>
                  {divisionList.map((div) => (
                    <option key={div.id} value={div.id}>
                      {div.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="rounded-[10px] border border-[#EAECF0] bg-[#F8F9FA] px-3 py-2 text-[12px] text-[#6B7280]">
                Divisi: <span className="font-semibold text-[#111827]">—</span>{' '}
                (Jabatan kategori Inti tidak terikat divisi)
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="manage-status"
                className="text-[13px] font-medium text-[#111827]"
              >
                Status Keanggotaan *
              </label>
              <select
                id="manage-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
              >
                <option value="Aktif">Aktif</option>
                <option value="Non-Aktif">Non-Aktif</option>
                <option value="Alumni">Alumni</option>
              </select>
            </div>
          </div>
        ) : null}
      </SoftModal>

      {/* 15I Modal Konfirmasi Hapus Akun */}
      <SoftModal
        open={deleteConfirmOpen}
        title="Yakin hapus akun ini?"
        subtitle={
          selectedAssistant
            ? `${selectedAssistant.full_name ?? 'Asisten'} · ${selectedAssistant.nim}`
            : undefined
        }
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeleteConfirmOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleteSubmitting}
              onClick={() => void handleConfirmDelete()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
            >
              {deleteSubmitting ? 'Menghapus...' : 'Hapus Permanen'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Tindakan ini akan menghapus akun asisten{' '}
          <span className="font-semibold text-[#111827]">
            {selectedAssistant?.nim}
          </span>{' '}
          secara permanen dari sistem.
        </p>
      </SoftModal>
    </div>
  );
}
