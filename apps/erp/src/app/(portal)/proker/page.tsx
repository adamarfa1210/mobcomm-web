'use client';

import {
  ArrowRight,
  FolderPlus,
  Layers,
  Palette,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import Link from 'next/link';
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
} from 'react';
import { getProkerStatusDotColor } from '@/components/proker/proker-subnav';
import { useAuth } from '@/components/providers/auth-provider';
import { AvatarStack, getInitials } from '@/components/ui/avatar-stack';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';
import {
  invalidateTopics,
  prefetchRouteData,
  useRealtimeQuery,
} from '@/lib/realtime-cache';

interface ProkerItem {
  id: string;
  name: string;
  description: string | null;
  cover_image_url: string | null;
  status:
    | 'PERLU_DILENGKAPI'
    | 'BERJALAN'
    | 'PAUSED'
    | 'SELESAI'
    | 'DIBATALKAN';
  lead_assistant_id: string;
  lead_assistant: {
    id: string;
    nim: string;
    full_name: string;
  };
  start_date: string | null;
  end_date: string | null;
  divisions?: Array<{ id: string; name: string; color: string }>;
  member_count?: number;
  member_previews?: Array<{ id: string; full_name: string }>;
  task_summary?: { total: number; done: number };
}

interface AssistantOption {
  id: string;
  nim: string;
  full_name: string | null;
}

interface DraftDivision {
  name: string;
  color: string;
}

const SETUP_MODAL_TABS: readonly UnderlineTabItem[] = [
  { id: 'details', label: 'Details' },
  { id: 'panitia', label: 'Panitia' },
];

const DIVISION_COLOR_SWATCHES = [
  { hex: '#2563EB', label: 'Biru' },
  { hex: '#15803D', label: 'Hijau' },
  { hex: '#B45309', label: 'Amber' },
  { hex: '#7C3AED', label: 'Ungu' },
  { hex: '#DC2626', label: 'Merah' },
  { hex: '#0891B2', label: 'Cyan' },
] as const;

export default function DaftarProkerPage() {
  const { user, permissions } = useAuth();
  const isManager = permissions['proker.manager'] === 'ALLOWED';

  const [activeFilter, setActiveFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15Q Modal Sediakan Proker (Manager)
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [slotName, setSlotName] = useState('');
  const [slotLeadId, setSlotLeadId] = useState('');
  const [slotSubmitting, setSlotSubmitting] = useState(false);

  // 15C-A / 15C-B Modal Lengkapi Proker (Ketua Pelaksana)
  const [setupProkerTarget, setSetupProkerTarget] =
    useState<ProkerItem | null>(null);
  const [setupTab, setSetupTab] = useState<string>('details');
  const [setupName, setSetupName] = useState('');
  const [setupDesc, setSetupDesc] = useState('');
  const [setupStartDate, setSetupStartDate] = useState('2026-11-15');
  const [setupEndDate, setSetupEndDate] = useState('2026-12-20');
  const [setupCoverFile, setSetupCoverFile] = useState<File | null>(null);
  const [setupCoverPreview, setSetupCoverPreview] = useState<string | null>(
    null
  );
  const [setupDivisions, setSetupDivisions] = useState<DraftDivision[]>([
    { name: 'Divisi Acara', color: '#2563EB' },
    { name: 'Divisi Teknis', color: '#15803D' },
  ]);
  const [selectedPanitiaIds, setSelectedPanitiaIds] = useState<string[]>([]);
  const [panitiaCandidateId, setPanitiaCandidateId] = useState<string>('');
  const [setupSubmitting, setSetupSubmitting] = useState(false);

  // 15P Modal Tambah Divisi + Pilih Warna
  const [divModalOpen, setDivModalOpen] = useState(false);
  const [newDivName, setNewDivName] = useState('');
  const [newDivColor, setNewDivColor] = useState('#2563EB');

  const {
    data: prokersData,
    isLoading: prokersLoading,
    refresh: refreshProkers,
  } = useRealtimeQuery<{ prokers: ProkerItem[] }>('/api/prokers', {
    topics: ['prokers'],
    staleTimeMs: 4000,
  });

  const loading = prokersLoading;
  const prokers = useMemo(() => prokersData?.prokers ?? [], [prokersData]);
  const canLoadCandidates = useMemo(
    () =>
      isManager ||
      permissions['master.asisten'] === 'CRUD' ||
      permissions['master.asisten'] === 'VIEW_ONLY' ||
      prokers.some((p) => p.lead_assistant_id === user?.id),
    [isManager, permissions, prokers, user?.id]
  );

  const { data: assistantsData } = useRealtimeQuery<{
    assistants: AssistantOption[];
  }>(canLoadCandidates ? '/api/prokers/candidates' : null, {
    topics: ['assistants', 'prokers'],
    staleTimeMs: 10000,
  });

  const assistants = useMemo(
    () => assistantsData?.assistants ?? [],
    [assistantsData]
  );

  useEffect(() => {
    if (assistants[0]) {
      setSlotLeadId((prev) => prev || assistants[0]!.id);
      setPanitiaCandidateId((prev) => prev || assistants[0]!.id);
    }
  }, [assistants]);

  async function loadData() {
    invalidateTopics(['prokers', 'assistants', 'dashboard']);
    await refreshProkers();
  }

  const statusCounts = useMemo(() => {
    const running = prokers.filter(
      (p) => p.status === 'BERJALAN' || p.status === 'PERLU_DILENGKAPI'
    ).length;
    const paused = prokers.filter((p) => p.status === 'PAUSED').length;
    const done = prokers.filter((p) => p.status === 'SELESAI').length;
    const cancelled = prokers.filter((p) => p.status === 'DIBATALKAN').length;
    return {
      running,
      paused,
      done,
      cancelled,
      all: prokers.length,
    };
  }, [prokers]);

  const filterTabs: readonly UnderlineTabItem[] = useMemo(
    () => [
      { id: 'BERJALAN', label: `Sedang Berjalan (${statusCounts.running})` },
      { id: 'PAUSED', label: `Paused (${statusCounts.paused})` },
      { id: 'SELESAI', label: `Selesai (${statusCounts.done})` },
      { id: 'DIBATALKAN', label: `Dibatalkan (${statusCounts.cancelled})` },
      { id: 'ALL', label: `Semua (${statusCounts.all})` },
    ],
    [statusCounts]
  );

  const filteredProkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return prokers.filter((item) => {
      if (activeFilter !== 'ALL') {
        if (activeFilter === 'BERJALAN') {
          if (
            item.status !== 'BERJALAN' &&
            item.status !== 'PERLU_DILENGKAPI'
          ) {
            return false;
          }
        } else if (item.status !== activeFilter) {
          return false;
        }
      }
      if (q) {
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesLead = item.lead_assistant.full_name
          .toLowerCase()
          .includes(q);
        const matchesDiv = (item.divisions ?? []).some((d) =>
          d.name.toLowerCase().includes(q)
        );
        return matchesName || matchesLead || matchesDiv;
      }
      return true;
    });
  }, [prokers, activeFilter, searchQuery]);

  async function handleCreateSlot() {
    setFeedback(null);
    if (slotName.trim().length < 3 || !slotLeadId) {
      setFeedback({
        type: 'error',
        text: 'Nama proker dan Ketua Pelaksana wajib dipilih',
      });
      return;
    }

    setSlotSubmitting(true);
    try {
      const res = await fetch('/api/prokers/slots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: slotName.trim(),
          lead_assistant_id: slotLeadId,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyediakan slot proker',
        });
        return;
      }

      setSlotModalOpen(false);
      setSlotName('');
      setFeedback({
        type: 'success',
        text: 'Slot proker baru berhasil disediakan untuk dilengkapi Ketua Pelaksana.',
      });
      await loadData();
    } finally {
      setSlotSubmitting(false);
    }
  }

  function openSetupModal(item: ProkerItem) {
    setSetupProkerTarget(item);
    setSetupTab('details');
    setSetupName(item.name);
    setSetupDesc(item.description ?? '');
    setSetupStartDate(item.start_date ?? '2026-11-15');
    setSetupEndDate(item.end_date ?? '2026-12-20');
    setSetupCoverFile(null);
    setSetupCoverPreview(item.cover_image_url);
    setSelectedPanitiaIds([]);
  }

  function handleCoverChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setSetupCoverFile(file);
    if (file) {
      setSetupCoverPreview(URL.createObjectURL(file));
    }
  }

  function handleAddDraftDivision() {
    if (newDivName.trim().length < 2) return;
    setSetupDivisions((prev) => [
      ...prev,
      { name: newDivName.trim(), color: newDivColor },
    ]);
    setNewDivName('');
    setDivModalOpen(false);
  }

  function handleAddPanitiaCandidate() {
    if (!panitiaCandidateId) return;
    setSelectedPanitiaIds((prev) =>
      prev.includes(panitiaCandidateId) ? prev : [...prev, panitiaCandidateId]
    );
  }

  async function handleCompleteSetup() {
    if (!setupProkerTarget) return;
    if (setupName.trim().length < 3 || setupDivisions.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Nama proker dan minimal 1 divisi wajib diisi',
      });
      return;
    }

    setSetupSubmitting(true);
    setFeedback(null);
    try {
      let coverUrl: string | null = setupProkerTarget.cover_image_url;
      if (setupCoverFile) {
        const formData = new FormData();
        formData.append('file', setupCoverFile);
        formData.append('folder', 'proker-covers');
        formData.append('aspectRatio16x9', 'true');
        const upRes = await fetch('/api/media/upload', {
          method: 'POST',
          credentials: 'include',
          body: formData,
        });
        if (upRes.ok) {
          const upData = (await upRes.json()) as {
            media?: { publicUrl: string };
          };
          coverUrl = upData.media?.publicUrl ?? null;
        }
      }

      const res = await fetch(`/api/prokers/${setupProkerTarget.id}/setup`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: setupName.trim(),
          description: setupDesc.trim() || null,
          cover_image_url: coverUrl,
          start_date: setupStartDate,
          end_date: setupEndDate,
          divisions: setupDivisions,
          member_assistant_ids: selectedPanitiaIds,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal melengkapi setup proker',
        });
        return;
      }

      setSetupProkerTarget(null);
      setFeedback({
        type: 'success',
        text: 'Program kerja berhasil dilengkapi dan diaktifkan.',
      });
      await loadData();
    } finally {
      setSetupSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Program Kerja Lab
        </h1>
        {isManager ? (
          <button
            type="button"
            onClick={() => setSlotModalOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#111827]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Sediakan Proker</span>
          </button>
        ) : null}
      </div>

      {/* Filter Tabs Left + Search Right (10A) */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E5E7EB]">
        <div className="-mb-px min-w-0">
          <UnderlineTabs
            tabs={filterTabs}
            activeTab={activeFilter}
            onTabChange={setActiveFilter}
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
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari program kerja atau divisi..."
            aria-label="Cari program kerja atau divisi"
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

      {/* 10A: 3-Column Horizontal Cards (Large 16:9 Cover, No Progress Bar/Description, Colored Status Dot) */}
      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[268px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]"
            />
          ))}
        </div>
      ) : filteredProkers.length === 0 ? (
        <div className="py-12 text-center text-[13px] text-[#6B7280]">
          Tidak ada program kerja pada tab status ini.
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProkers.map((item) => {
            const isSlot = item.status === 'PERLU_DILENGKAPI';
            const canSetupSlot =
              isSlot &&
              (!user || user.id === item.lead_assistant_id || isManager);
            const divCount = item.divisions?.length ?? 0;
            const taskTotal = item.task_summary?.total ?? 0;
            const previews = item.member_previews ?? [
              {
                id: item.lead_assistant.id,
                full_name: item.lead_assistant.full_name,
              },
            ];

            return (
              <article
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white transition-shadow hover:shadow-md"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-[#111827]">
                  {item.cover_image_url ? (
                    <img
                      src={item.cover_image_url}
                      alt={item.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full flex-col items-center justify-center px-6 text-center"
                      style={{
                        background:
                          'radial-gradient(circle at 75% 25%, rgba(37,99,235,0.28), rgba(17,24,39,0.95) 65%)',
                      }}
                    >
                      <span className="text-[11px] font-semibold tracking-wider text-[#93C5FD] uppercase">
                        Program Kerja Mobcomm
                      </span>
                      <span className="mt-1 line-clamp-2 text-[14px] font-bold text-white">
                        {item.name}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-3.5 p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2.5">
                      <h2 className="line-clamp-1 text-[15px] font-bold text-[#111827]">
                        {item.name}
                      </h2>
                      <span
                        title={item.status}
                        className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${getProkerStatusDotColor(
                          item.status
                        )}`}
                      />
                    </div>

                    {isSlot ? (
                      <p className="mt-1 truncate text-[12px] font-medium text-[#2563EB]">
                        Ketua: {item.lead_assistant.full_name} · Perlu
                        Dilengkapi
                      </p>
                    ) : (
                      <p className="mt-1 truncate text-[12px] text-[#6B7280]">
                        {item.start_date ?? '—'} – {item.end_date ?? '—'} ·{' '}
                        {divCount} Divisi · {taskTotal} Task
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <AvatarStack
                      members={previews.map((p) => ({
                        id: p.id,
                        full_name: p.full_name,
                        initials: getInitials(p.full_name),
                      }))}
                      totalCount={item.member_count ?? previews.length}
                      showRemainingText
                    />

                    {isSlot ? (
                      canSetupSlot ? (
                        <button
                          type="button"
                          onClick={() => openSetupModal(item)}
                          className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[#2563EB] hover:underline"
                        >
                          <span>Lengkapi Proker</span>
                          <ArrowRight
                            className="h-3.5 w-3.5"
                            strokeWidth={1.75}
                          />
                        </button>
                      ) : (
                        <span className="text-[12px] font-medium text-[#9CA3AF]">
                          Menunggu Ketua
                        </span>
                      )
                    ) : (
                      <Link
                        href={`/proker/${item.id}`}
                        prefetch={true}
                        onMouseEnter={() => prefetchRouteData(`/proker/${item.id}`)}
                        onFocus={() => prefetchRouteData(`/proker/${item.id}`)}
                        className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[#111827] hover:text-[#2563EB]"
                      >
                        <span>Detail</span>
                        <ArrowRight
                          className="h-3.5 w-3.5"
                          strokeWidth={1.75}
                        />
                      </Link>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 15Q Modal Sediakan Proker (Khusus Manager) */}
      <SoftModal
        open={slotModalOpen}
        title="Sediakan Program Kerja"
        subtitle="Penyedia Proker (Manager)"
        icon={<Pencil className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSlotModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setSlotModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={slotSubmitting}
              onClick={() => void handleCreateSlot()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {slotSubmitting ? 'Menyimpan...' : 'Sediakan Proker'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="slot-proker-name"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Program Kerja *
            </label>
            <input
              id="slot-proker-name"
              type="text"
              value={slotName}
              onChange={(e) => setSlotName(e.target.value)}
              placeholder="Contoh: Sertifikasi IoT & Smart Embedded"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="slot-lead-select"
              className="text-[13px] font-medium text-[#111827]"
            >
              Ketua Pelaksana (Penanggung Jawab) *
            </label>
            <select
              id="slot-lead-select"
              value={slotLeadId}
              onChange={(e) => setSlotLeadId(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              {assistants.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name ?? a.nim} ({a.nim})
                </option>
              ))}
            </select>
          </div>
        </div>
      </SoftModal>

      {/* 15C-A / 15C-B Modal Lengkapi Proker (Ketua Pelaksana) */}
      <SoftModal
        open={Boolean(setupProkerTarget) && !divModalOpen}
        title="Lengkapi Program Kerja"
        subtitle={setupProkerTarget?.name}
        icon={<FolderPlus className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSetupProkerTarget(null)}
        tabs={SETUP_MODAL_TABS}
        activeTab={setupTab}
        onTabChange={setSetupTab}
        footer={
          <>
            <button
              type="button"
              onClick={() => setSetupProkerTarget(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={setupSubmitting}
              onClick={() => void handleCompleteSetup()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {setupSubmitting ? 'Menyimpan...' : 'Simpan & Buat Proker'}
            </button>
          </>
        }
      >
        {setupTab === 'details' ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-[#111827]">
                Foto Cover Proker (16:9)
              </span>
              <div className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-2.5">
                <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-[#E5E7EB]">
                  {setupCoverPreview ? (
                    <img
                      src={setupCoverPreview}
                      alt="Cover"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[10px] font-medium text-[#6B7280]">
                      16:9
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold text-[#111827]">
                    {setupCoverFile
                      ? setupCoverFile.name
                      : 'Opsional · Format JPG/WebP 16:9'}
                  </div>
                  <div className="text-[11px] text-[#6B7280]">
                    Maks. 2 MB · Auto-convert WebP
                  </div>
                  <label
                    htmlFor="setup-cover-file"
                    className="mt-1.5 inline-flex h-7 cursor-pointer items-center rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-[11px] font-semibold text-[#111827] hover:bg-[#F3F4F6]"
                  >
                    {setupCoverFile ? 'Ganti Foto Cover' : 'Pilih Foto Cover'}
                    <input
                      id="setup-cover-file"
                      type="file"
                      accept="image/*"
                      onChange={handleCoverChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="setup-name"
                className="text-[13px] font-medium text-[#111827]"
              >
                Nama Program Kerja *
              </label>
              <input
                id="setup-name"
                type="text"
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="setup-desc"
                className="text-[13px] font-medium text-[#111827]"
              >
                Deskripsi Singkat
              </label>
              <textarea
                id="setup-desc"
                rows={2}
                value={setupDesc}
                onChange={(e) => setSetupDesc(e.target.value)}
                placeholder="Deskripsi program kerja..."
                className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="setup-start"
                className="text-[13px] font-medium text-[#111827]"
              >
                Tanggal Mulai *
              </label>
              <input
                id="setup-start"
                type="date"
                value={setupStartDate}
                onChange={(e) => setSetupStartDate(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="setup-end"
                className="text-[13px] font-medium text-[#111827]"
              >
                Tanggal Selesai *
              </label>
              <input
                id="setup-end"
                type="date"
                value={setupEndDate}
                onChange={(e) => setSetupEndDate(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium text-[#111827]">
                Daftar Divisi Program Kerja *
              </span>

              <div className="flex flex-wrap gap-2">
                {setupDivisions.map((div, idx) => (
                  <span
                    key={`${div.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-semibold"
                    style={{
                      backgroundColor: `${div.color}14`,
                      borderColor: `${div.color}40`,
                      color: div.color,
                    }}
                  >
                    <span>{div.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSetupDivisions((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      aria-label={`Hapus divisi ${div.name}`}
                      className="opacity-70 hover:opacity-100"
                    >
                      <X className="h-3 w-3" strokeWidth={2} />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setDivModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D1D5DB] bg-[#F8F9FA] px-2.5 py-1 text-[12px] font-semibold text-[#111827] hover:bg-[#F3F4F6]"
                >
                  <Plus className="h-3 w-3" strokeWidth={2} />
                  <span>Divisi</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="setup-panitia-select"
                className="text-[13px] font-medium text-[#111827]"
              >
                Nama Panitia (Master Asisten)
              </label>
              <div className="flex gap-2">
                <select
                  id="setup-panitia-select"
                  value={panitiaCandidateId}
                  onChange={(e) => setPanitiaCandidateId(e.target.value)}
                  className="h-10 flex-1 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
                >
                  {assistants.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.full_name ?? a.nim} ({a.nim})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddPanitiaCandidate}
                  className="h-10 rounded-[10px] border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                >
                  Tambah
                </button>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3">
              <div className="text-[12px] font-semibold text-[#4B5563]">
                Panitia Terpilih ({selectedPanitiaIds.length})
              </div>
              {selectedPanitiaIds.length === 0 ? (
                <p className="text-[12px] text-[#6B7280]">
                  Ketua Pelaksana otomatis menjadi Penanggung Jawab. Tambahkan
                  anggota lain di atas (status awal: Belum Diatur).
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {selectedPanitiaIds.map((pid) => {
                    const found = assistants.find((a) => a.id === pid);
                    return (
                      <li
                        key={pid}
                        className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-[12px]"
                      >
                        <span className="font-medium text-[#111827]">
                          {found?.full_name ?? found?.nim ?? pid}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPanitiaIds((prev) =>
                              prev.filter((id) => id !== pid)
                            )
                          }
                          className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                        >
                          Hapus
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </SoftModal>

      {/* 15P Modal Tambah Divisi Proker + Pilih Warna */}
      <SoftModal
        open={divModalOpen}
        title="Tambah Divisi Proker"
        subtitle="Nama divisi & warna badge Kanban"
        icon={<Palette className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setDivModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDivModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleAddDraftDivision}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
            >
              Tambah Divisi
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="new-div-name"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Divisi *
            </label>
            <input
              id="new-div-name"
              type="text"
              value={newDivName}
              onChange={(e) => setNewDivName(e.target.value)}
              placeholder="Contoh: Divisi PDD"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="flex items-center gap-1.5 text-[13px] font-medium text-[#111827]">
              <Layers className="h-3.5 w-3.5 text-[#6B7280]" />
              <span>Warna Badge Divisi *</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {DIVISION_COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() => setNewDivColor(sw.hex)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium ${
                    newDivColor === sw.hex
                      ? 'border-[#111827] bg-[#F8F9FA] text-[#111827]'
                      : 'border-[#E5E7EB] bg-white text-[#4B5563]'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: sw.hex }}
                  />
                  <span>{sw.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </SoftModal>
    </div>
  );
}
