'use client';

import type { ProkerMemberRole } from '@mobcomm/shared';
import { Pencil, Plus, Search, UserPlus, UserX } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  ProkerSubnav,
  type ProkerSubnavAccessFlags,
} from '@/components/proker/proker-subnav';
import { getInitials } from '@/components/ui/avatar-stack';
import { Pagination } from '@/components/ui/pagination';
import { SoftModal } from '@/components/ui/soft-modal';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface ProkerDivision {
  id: string;
  name: string;
  color: string;
}

interface ProkerMemberItem {
  id: string;
  assistant_id: string;
  full_name: string;
  whatsapp_number?: string | null;
  proker_role: ProkerMemberRole | null;
  display_role: string;
  proker_division_id: string | null;
  division: ProkerDivision | null;
}

interface AssistantOption {
  id: string;
  nim: string;
  full_name: string | null;
}

const AVATAR_TONES = [
  'bg-[#2563EB] text-white',
  'bg-[#0D9488] text-white',
  'bg-[#15803D] text-white',
  'bg-[#DB2777] text-white',
  'bg-[#7C3AED] text-white',
  'bg-[#EA580C] text-white',
] as const;

function getRoleBadgeClass(role: string | null): string {
  switch (role) {
    case 'Penanggung Jawab':
      return 'bg-[#EFF6FF] text-[#2563EB]';
    case 'Inti':
      return 'bg-[#F3E8FF] text-[#7C3AED]';
    case 'Kepala Divisi':
      return 'bg-[#ECFDF5] text-[#15803D]';
    case 'Staff Divisi':
      return 'bg-[#F3F4F6] text-[#374151]';
    default:
      return 'bg-[#F3F4F6] text-[#9CA3AF]';
  }
}

const PAGE_SIZE = 6;

export default function DetailProkerPanitiaPage() {
  const params = useParams<{ id: string }>();
  const prokerId = params.id;

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [divisionFilter, setDivisionFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15M Modal Tambah / Edit Panitia Proker
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [memberModalMode, setMemberModalMode] = useState<'add' | 'edit'>('add');
  const [memberModalError, setMemberModalError] = useState<string | null>(null);
  const [selectedAssistantId, setSelectedAssistantId] = useState('');
  const [selectedRole, setSelectedRole] =
    useState<ProkerMemberRole>('Staff Divisi');
  const [selectedDivisionId, setSelectedDivisionId] = useState('');
  const [savingMember, setSavingMember] = useState(false);

  // 15N Modal Konfirmasi Keluarkan Panitia
  const [removeTarget, setRemoveTarget] = useState<ProkerMemberItem | null>(
    null
  );
  const [removing, setRemoving] = useState(false);

  const {
    data: prokerData,
    isLoading: loading,
    refresh: refreshProker,
  } = useRealtimeQuery<{
    proker: {
      name: string;
      status: string;
      start_date: string | null;
      end_date: string | null;
    };
    divisions: ProkerDivision[];
    members: ProkerMemberItem[];
    current_member_access?: ProkerSubnavAccessFlags & {
      can_manage_panitia?: boolean;
      can_add_panitia?: boolean;
    };
  }>(`/api/prokers/${prokerId}`, {
    topics: ['prokers'],
    staleTimeMs: 4000,
  });

  const canViewPanitia =
    prokerData?.current_member_access?.can_view_panitia !== false;
  const canManagePanitia = Boolean(
    prokerData?.current_member_access?.can_manage_panitia
  );
  const canAddPanitia = Boolean(
    prokerData?.current_member_access?.can_add_panitia
  );

  const { data: assistantsData } = useRealtimeQuery<{
    assistants: AssistantOption[];
  }>(
    canAddPanitia || canManagePanitia ? '/api/prokers/candidates' : null,
    {
      topics: ['assistants', 'prokers'],
      staleTimeMs: 10000,
    }
  );

  const prokerName = prokerData?.proker.name ?? 'Program Kerja';
  const prokerStatus = prokerData?.proker.status ?? 'BERJALAN';
  const startDate = prokerData?.proker.start_date ?? null;
  const endDate = prokerData?.proker.end_date ?? null;
  const divisions = useMemo(() => prokerData?.divisions ?? [], [prokerData]);
  const members = useMemo(() => prokerData?.members ?? [], [prokerData]);
  const assistants = useMemo(
    () => assistantsData?.assistants ?? [],
    [assistantsData]
  );

  useEffect(() => {
    if (divisions[0] && !selectedDivisionId) {
      setSelectedDivisionId(divisions[0].id);
    }
  }, [divisions, selectedDivisionId]);

  useEffect(() => {
    if (assistants[0] && !selectedAssistantId) {
      setSelectedAssistantId(assistants[0].id);
    }
  }, [assistants, selectedAssistantId]);

  async function loadData() {
    invalidateTopics(['prokers', 'assistants', 'dashboard']);
    await refreshProker();
  }

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== 'ALL' && (m.proker_role ?? 'UNSET') !== roleFilter) {
        return false;
      }
      if (
        divisionFilter !== 'ALL' &&
        m.proker_division_id !== divisionFilter
      ) {
        return false;
      }
      if (q) {
        return (
          m.full_name.toLowerCase().includes(q) ||
          m.display_role.toLowerCase().includes(q) ||
          (m.division?.name ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [members, searchQuery, roleFilter, divisionFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / PAGE_SIZE));
  const paginatedMembers = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredMembers.slice(start, start + PAGE_SIZE);
  }, [filteredMembers, currentPage]);

  const roleRequiresDivision =
    selectedRole === 'Kepala Divisi' || selectedRole === 'Staff Divisi';

  const selectableAssistants = useMemo(() => {
    if (memberModalMode === 'edit') return assistants;
    const existingIds = new Set(members.map((m) => m.assistant_id));
    const nonMembers = assistants.filter((a) => !existingIds.has(a.id));
    return nonMembers.length > 0 ? nonMembers : assistants;
  }, [assistants, members, memberModalMode]);

  function openAddMemberModal() {
    setMemberModalMode('add');
    setMemberModalError(null);
    const existingIds = new Set(members.map((m) => m.assistant_id));
    const firstNew = assistants.find((a) => !existingIds.has(a.id)) ?? assistants[0];
    if (firstNew) {
      setSelectedAssistantId(firstNew.id);
    }
    setSelectedRole('Staff Divisi');
    if (divisions[0]) {
      setSelectedDivisionId(divisions[0].id);
    }
    setMemberModalOpen(true);
  }

  function openEditMemberModal(item: ProkerMemberItem) {
    setMemberModalMode('edit');
    setMemberModalError(null);
    setSelectedAssistantId(item.assistant_id);
    setSelectedRole(item.proker_role ?? 'Staff Divisi');
    setSelectedDivisionId(
      item.proker_division_id ?? divisions[0]?.id ?? ''
    );
    setMemberModalOpen(true);
  }

  async function handleSaveMember() {
    setFeedback(null);
    setMemberModalError(null);
    if (roleRequiresDivision && !selectedDivisionId) {
      setMemberModalError(
        'Kepala Divisi dan Staff Divisi wajib memilih Divisi Proker'
      );
      return;
    }

    setSavingMember(true);
    try {
      const res = await fetch(`/api/prokers/${prokerId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          assistant_id: selectedAssistantId,
          proker_role: selectedRole,
          proker_division_id: roleRequiresDivision
            ? selectedDivisionId
            : null,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setMemberModalError(
          data.message ?? 'Gagal menyimpan data panitia proker'
        );
        return;
      }

      setMemberModalOpen(false);
      setFeedback({
        type: 'success',
        text: 'Role & Divisi panitia proker berhasil diperbarui.',
      });
      await loadData();
    } finally {
      setSavingMember(false);
    }
  }

  async function handleConfirmRemove() {
    if (!removeTarget) return;
    setRemoving(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/prokers/${prokerId}/members/${removeTarget.id}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      );
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal mengeluarkan anggota panitia',
        });
        setRemoveTarget(null);
        return;
      }
      setRemoveTarget(null);
      setFeedback({
        type: 'success',
        text: `${removeTarget.full_name} dikeluarkan dari kepanitiaan proker.`,
      });
      await loadData();
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="space-y-5">
      <ProkerSubnav
        prokerId={prokerId}
        prokerName={prokerName}
        prokerStatus={prokerStatus}
        startDate={startDate}
        endDate={endDate}
        memberCount={canViewPanitia ? members.length : undefined}
        access={prokerData?.current_member_access}
      />

      {!loading && prokerData && !canViewPanitia ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-8 text-center">
          <p className="text-[14px] font-semibold text-[#111827]">
            Akses Tab Panitia Dibatasi
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            Role Proker Anda tidak memiliki izin untuk melihat daftar kepanitiaan proker ini.
          </p>
        </div>
      ) : (
        <>
          {/* Filter Bar + CTA (10C) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[210px] flex-1 sm:max-w-[260px]">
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
              placeholder="Cari nama panitia atau role..."
              aria-label="Cari nama panitia atau role"
              className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter Role Proker"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-medium text-[#111827]"
          >
            <option value="ALL">Semua Role</option>
            <option value="Penanggung Jawab">Penanggung Jawab</option>
            <option value="Inti">Inti</option>
            <option value="Kepala Divisi">Kepala Divisi</option>
            <option value="Staff Divisi">Staff Divisi</option>
            <option value="UNSET">Belum Diatur</option>
          </select>

          <select
            aria-label="Filter Divisi Proker"
            value={divisionFilter}
            onChange={(e) => {
              setDivisionFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-medium text-[#111827]"
          >
            <option value="ALL">Semua Divisi</option>
            {divisions.map((div) => (
              <option key={div.id} value={div.id}>
                {div.name}
              </option>
            ))}
          </select>
        </div>

          {canAddPanitia ? (
            <button
              type="button"
              onClick={openAddMemberModal}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3.5 text-[12px] font-semibold text-white hover:bg-[#111827]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Tambah Panitia</span>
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

      {/* 10C Tabel Panitia */}
      <div className="rounded-xl border border-[#E5E7EB] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[11px] font-semibold tracking-wider text-[#6B7280] uppercase">
                <th className="px-4 py-2.5">Nama Panitia (Asisten)</th>
                <th className="px-4 py-2.5">Role Proker</th>
                <th className="px-4 py-2.5">Divisi Proker</th>
                <th className="px-4 py-2.5">Kontak WhatsApp</th>
                {canManagePanitia ? (
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {loading ? (
                <tr>
                  <td
                    colSpan={canManagePanitia ? 5 : 4}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Memuat daftar panitia...
                  </td>
                </tr>
              ) : paginatedMembers.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManagePanitia ? 5 : 4}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Belum ada anggota panitia yang sesuai filter.
                  </td>
                </tr>
              ) : (
                paginatedMembers.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-[#F8F9FA]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                            AVATAR_TONES[idx % AVATAR_TONES.length]
                          }`}
                        >
                          {getInitials(item.full_name)}
                        </span>
                        <span className="font-semibold text-[#111827]">
                          {item.full_name}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${getRoleBadgeClass(
                          item.proker_role
                        )}`}
                      >
                        {item.display_role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {item.division ? (
                        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap text-[#374151]">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: item.division.color }}
                          />
                          <span>{item.division.name}</span>
                        </span>
                      ) : item.proker_role ? (
                        <span className="text-[#9CA3AF]">—</span>
                      ) : (
                        <span className="text-[#9CA3AF]">Belum Diatur</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#4B5563]">
                      {item.whatsapp_number ?? '—'}
                    </td>
                    {canManagePanitia ? (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditMemberModal(item)}
                            aria-label={`Edit panitia ${item.full_name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemoveTarget(item)}
                            aria-label={`Keluarkan panitia ${item.full_name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#DC2626] hover:bg-[#FEF2F2]"
                          >
                            <UserX className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </td>
                    ) : null}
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
            showPageLabel
          />
        </div>
      </div>

      {/* 15M Modal Tambah / Edit Panitia Proker */}
      <SoftModal
        open={memberModalOpen}
        title="Atur Role & Divisi Panitia"
        subtitle={prokerName}
        icon={<UserPlus className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setMemberModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setMemberModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={savingMember}
              onClick={() => void handleSaveMember()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {savingMember ? 'Menyimpan...' : 'Simpan Panitia'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {memberModalError ? (
            <div className="rounded-lg bg-[#FEF2F2] px-3.5 py-2 text-[12px] font-medium text-[#DC2626]">
              {memberModalError}
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="panitia-assistant"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Asisten *
            </label>
            <select
              id="panitia-assistant"
              disabled={memberModalMode === 'edit'}
              value={selectedAssistantId}
              onChange={(e) => setSelectedAssistantId(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827] disabled:bg-[#F3F4F6]"
            >
              {selectableAssistants.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name ?? a.nim}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="panitia-role"
              className="text-[13px] font-medium text-[#111827]"
            >
              Role Proker *
            </label>
            <select
              id="panitia-role"
              value={selectedRole}
              onChange={(e) =>
                setSelectedRole(e.target.value as ProkerMemberRole)
              }
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              <option value="Penanggung Jawab">Penanggung Jawab</option>
              <option value="Inti">Inti</option>
              <option value="Kepala Divisi">Kepala Divisi</option>
              <option value="Staff Divisi">Staff Divisi</option>
            </select>
          </div>

          {roleRequiresDivision ? (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="panitia-division"
                className="text-[13px] font-medium text-[#111827]"
              >
                Divisi Proker *
              </label>
              <select
                id="panitia-division"
                value={selectedDivisionId}
                onChange={(e) => setSelectedDivisionId(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
              >
                {divisions.map((div) => (
                  <option key={div.id} value={div.id}>
                    {div.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </SoftModal>

      {/* 15N Modal Konfirmasi Keluarkan Panitia */}
      <SoftModal
        open={Boolean(removeTarget)}
        title="Yakin keluarkan panitia ini?"
        subtitle={removeTarget?.full_name}
        icon={<UserX className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setRemoveTarget(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRemoveTarget(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={removing}
              onClick={() => void handleConfirmRemove()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {removing ? 'Memproses...' : 'Keluarkan'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-[#4B5563]">
          <span className="font-semibold text-[#111827]">
            {removeTarget?.full_name}
          </span>{' '}
          akan dihapus dari daftar panitia program kerja ini.
        </p>
      </SoftModal>
        </>
      )}
    </div>
  );
}
