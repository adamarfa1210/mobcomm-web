'use client';

import type {
  AttendanceLocationDto,
  JabatanAccessLevel,
  JabatanRuleKey,
  MeetingAccessLevel,
  MeetingRole,
  MeetingRuleKey,
} from '@mobcomm/shared';
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  LocateFixed,
  MapPin,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SoftModal } from '@/components/ui/soft-modal';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

export interface AttendanceSettingsJabatanItem {
  id: string;
  name: string;
}

export interface AttendanceSettingsJabatanPerm {
  jabatan_id: string;
  rule_key: JabatanRuleKey;
  access_level: JabatanAccessLevel;
}

export interface AttendanceSettingsMeetingPerm {
  id: string;
  meeting_role: MeetingRole;
  rule_key: MeetingRuleKey;
  access_level: MeetingAccessLevel;
}

interface AttendanceSettingsSectionProps {
  jabatanPositions: readonly AttendanceSettingsJabatanItem[];
  jabatanPermissions: readonly AttendanceSettingsJabatanPerm[];
  meetingRolePermissions: readonly AttendanceSettingsMeetingPerm[];
  canManageJabatan: boolean;
  canManageLocations: boolean;
  onUpdateJabatanPermission: (
    jabatanId: string,
    ruleKey: JabatanRuleKey,
    accessLevel: JabatanAccessLevel
  ) => Promise<void>;
  onRefreshRbac: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string } | null) => void;
}

interface JabatanRuleDef {
  ruleKey: JabatanRuleKey;
  title: string;
  defaultFallback: JabatanAccessLevel;
  options: ReadonlyArray<{ value: JabatanAccessLevel; label: string }>;
}

const ATTENDANCE_JABATAN_RULES: readonly JabatanRuleDef[] = [
  {
    ruleKey: 'kalender.qr',
    title: 'Buat QR Absensi Rapat (/kalender)',
    defaultFallback: 'DENIED',
    options: [
      { value: 'ALLOWED', label: 'Diizinkan' },
      { value: 'DENIED', label: 'Tidak Diizinkan' },
    ],
  },
  {
    ruleKey: 'absensi.scan',
    title: 'Akses Menu Kamera & Scan QR (/kamera)',
    defaultFallback: 'ALLOWED',
    options: [
      { value: 'ALLOWED', label: 'Diizinkan' },
      { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan)' },
    ],
  },
  {
    ruleKey: 'absensi.lokasi',
    title: 'Kelola Master Lokasi Geofencing (/settings)',
    defaultFallback: 'DENIED',
    options: [
      { value: 'ALLOWED', label: 'Diizinkan' },
      { value: 'DENIED', label: 'Tidak Diizinkan' },
    ],
  },
  {
    ruleKey: 'draft.access',
    title: 'Akses Menu Draft & Rekap Kehadiran (/draft)',
    defaultFallback: 'SCOPED',
    options: [
      { value: 'ALL', label: 'Semua Rapat' },
      { value: 'SCOPED', label: 'Ikuti Peran Rapat' },
      { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan)' },
    ],
  },
];

const MEETING_ROLE_LABELS: Record<MeetingRole, string> = {
  PEMBUAT_RAPAT: 'Pembuat Rapat',
  PESERTA_RAPAT: 'Peserta Rapat',
};

const MEETING_RULE_DEFS: ReadonlyArray<{
  ruleKey: MeetingRuleKey;
  title: string;
  defaultFallback: MeetingAccessLevel;
  options: ReadonlyArray<{ value: MeetingAccessLevel; label: string }>;
}> = [
  {
    ruleKey: 'meeting.qr_control',
    title: 'Kontrol Tampilkan & Buka/Tutup QR',
    defaultFallback: 'DENIED',
    options: [
      { value: 'ALLOWED', label: 'Diizinkan' },
      { value: 'DENIED', label: 'Tidak Diizinkan' },
    ],
  },
  {
    ruleKey: 'meeting.draft_view',
    title: 'Visibilitas Rekap Kehadiran di Draft',
    defaultFallback: 'SELF_ONLY',
    options: [
      { value: 'FULL', label: 'Rekap Penuh' },
      { value: 'SELF_ONLY', label: 'Hanya Kehadiran Sendiri' },
      { value: 'DENIED', label: 'Tidak Diizinkan' },
    ],
  },
  {
    ruleKey: 'meeting.attendance_override',
    title: 'Ubah Status Kehadiran Manual',
    defaultFallback: 'DENIED',
    options: [
      { value: 'ALLOWED', label: 'Diizinkan' },
      { value: 'DENIED', label: 'Tidak Diizinkan' },
    ],
  },
  {
    ruleKey: 'meeting.export',
    title: 'Unduh Rekap Kehadiran (CSV)',
    defaultFallback: 'DENIED',
    options: [
      { value: 'ALLOWED', label: 'Diizinkan' },
      { value: 'DENIED', label: 'Tidak Diizinkan' },
    ],
  },
];

function getSemanticClass(value: string): string {
  switch (value) {
    case 'ALLOWED':
    case 'ALL':
    case 'FULL':
      return 'text-[#15803D]';
    case 'SCOPED':
    case 'SELF_ONLY':
      return 'text-[#2563EB]';
    case 'HIDDEN':
    case 'DENIED':
    default:
      return 'text-[#DC2626]';
  }
}

function reorderIds(
  ids: readonly string[],
  draggedId: string,
  targetId: string
): string[] | null {
  const fromIdx = ids.indexOf(draggedId);
  const toIdx = ids.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return null;
  const next = [...ids];
  const [moved] = next.splice(fromIdx, 1);
  if (!moved) return null;
  next.splice(toIdx, 0, moved);
  return next;
}

export function AttendanceSettingsSection({
  jabatanPositions,
  jabatanPermissions,
  meetingRolePermissions,
  canManageJabatan,
  canManageLocations,
  onUpdateJabatanPermission,
  onRefreshRbac,
  onFeedback,
}: AttendanceSettingsSectionProps) {
  const [expandedJabatanRule, setExpandedJabatanRule] =
    useState<string>('kalender.qr');
  const [expandedMeetingRule, setExpandedMeetingRule] = useState<string>(
    'meeting.qr_control'
  );

  // Master Lokasi Geofencing
  const {
    data: locData,
    isLoading: locLoading,
    refresh: refreshLocations,
  } = useRealtimeQuery<{ locations: AttendanceLocationDto[] }>(
    '/api/attendance/locations',
    {
      topics: ['attendance', 'settings'],
      staleTimeMs: 4000,
    }
  );

  const locations = useMemo(() => locData?.locations ?? [], [locData]);
  const [orderedIds, setOrderedIds] = useState<string[] | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  useEffect(() => {
    setOrderedIds(null);
  }, [locData]);

  const displayedLocations = useMemo(() => {
    if (!orderedIds) return locations;
    const map = new Map(locations.map((l) => [l.id, l]));
    return orderedIds
      .map((id) => map.get(id))
      .filter((item): item is AttendanceLocationDto => Boolean(item));
  }, [locations, orderedIds]);

  // Modal Tambah / Edit Lokasi
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [editingLoc, setEditingLoc] = useState<AttendanceLocationDto | null>(
    null
  );
  const [locName, setLocName] = useState('');
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locRadius, setLocRadius] = useState('100');
  const [locActive, setLocActive] = useState(true);
  const [locSubmitting, setLocSubmitting] = useState(false);
  const [gettingGps, setGettingGps] = useState(false);

  // Modal Konfirmasi Hapus Lokasi
  const [deletingLoc, setDeletingLoc] = useState<AttendanceLocationDto | null>(
    null
  );
  const [deletingSubmitting, setDeletingSubmitting] = useState(false);

  function openCreateLocation() {
    setEditingLoc(null);
    setLocName('');
    setLocLat('');
    setLocLng('');
    setLocRadius('100');
    setLocActive(true);
    setLocModalOpen(true);
  }

  function openEditLocation(loc: AttendanceLocationDto) {
    setEditingLoc(loc);
    setLocName(loc.name);
    setLocLat(String(loc.latitude));
    setLocLng(String(loc.longitude));
    setLocRadius(String(loc.radius_meters));
    setLocActive(loc.is_active);
    setLocModalOpen(true);
  }

  function handleFillCurrentLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onFeedback({
        type: 'error',
        text: 'Browser tidak mendukung geolokasi',
      });
      return;
    }
    setGettingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocLat(pos.coords.latitude.toFixed(6));
        setLocLng(pos.coords.longitude.toFixed(6));
        setGettingGps(false);
      },
      () => {
        onFeedback({
          type: 'error',
          text: 'Gagal mengambil lokasi GPS saat ini',
        });
        setGettingGps(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  async function handleSaveLocation() {
    const lat = Number(locLat);
    const lng = Number(locLng);
    const radius = Number(locRadius);

    if (locName.trim().length < 2) {
      onFeedback({ type: 'error', text: 'Nama lokasi minimal 2 karakter' });
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      onFeedback({ type: 'error', text: 'Latitude harus di antara -90 s/d 90' });
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      onFeedback({
        type: 'error',
        text: 'Longitude harus di antara -180 s/d 180',
      });
      return;
    }
    if (!Number.isInteger(radius) || radius < 10 || radius > 10000) {
      onFeedback({
        type: 'error',
        text: 'Radius harus bilangan bulat 10 s/d 10.000 meter',
      });
      return;
    }

    setLocSubmitting(true);
    onFeedback(null);
    try {
      const url = editingLoc
        ? `/api/attendance/locations/${editingLoc.id}`
        : '/api/attendance/locations';
      const method = editingLoc ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: locName.trim(),
          latitude: lat,
          longitude: lng,
          radius_meters: radius,
          is_active: locActive,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        onFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menyimpan lokasi geofencing',
        });
        return;
      }
      setLocModalOpen(false);
      invalidateTopics(['attendance', 'settings', 'calendar']);
      await refreshLocations();
      onFeedback({
        type: 'success',
        text: editingLoc
          ? 'Lokasi geofencing berhasil diperbarui.'
          : 'Lokasi geofencing baru berhasil ditambahkan.',
      });
    } finally {
      setLocSubmitting(false);
    }
  }

  async function handleReorderLocations(nextIds: string[]) {
    onFeedback(null);
    const res = await fetch('/api/attendance/locations/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ ordered_ids: nextIds }),
    });
    if (!res.ok) {
      setOrderedIds(null);
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      onFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal memperbarui urutan lokasi',
      });
      return;
    }
    invalidateTopics(['attendance', 'settings']);
    await refreshLocations();
    onFeedback({
      type: 'success',
      text: 'Urutan lokasi geofencing diperbarui.',
    });
  }

  async function handleDeleteLocation() {
    if (!deletingLoc) return;
    setDeletingSubmitting(true);
    onFeedback(null);
    try {
      const res = await fetch(`/api/attendance/locations/${deletingLoc.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        onFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menghapus lokasi geofencing',
        });
        return;
      }
      setDeletingLoc(null);
      invalidateTopics(['attendance', 'settings', 'calendar']);
      await refreshLocations();
      onFeedback({
        type: 'success',
        text: 'Lokasi geofencing berhasil dihapus.',
      });
    } finally {
      setDeletingSubmitting(false);
    }
  }

  async function handleUpdateMeetingRolePermission(
    meetingRole: MeetingRole,
    ruleKey: MeetingRuleKey,
    accessLevel: MeetingAccessLevel
  ) {
    onFeedback(null);
    const res = await fetch('/api/settings/rbac/meeting-role', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        meeting_role: meetingRole,
        rule_key: ruleKey,
        access_level: accessLevel,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      onFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal memperbarui hak akses peran rapat',
      });
      return;
    }
    invalidateTopics(['settings', 'attendance', 'draft', 'calendar']);
    await onRefreshRbac();
    onFeedback({
      type: 'success',
      text: 'Pengaturan hak akses Peran Rapat berhasil diperbarui.',
    });
  }

  function getJabatanLevel(
    jabatanId: string,
    ruleKey: JabatanRuleKey,
    fallback: JabatanAccessLevel
  ): JabatanAccessLevel {
    return (
      jabatanPermissions.find(
        (p) => p.jabatan_id === jabatanId && p.rule_key === ruleKey
      )?.access_level ?? fallback
    );
  }

  function getMeetingLevel(
    role: MeetingRole,
    ruleKey: MeetingRuleKey,
    fallback: MeetingAccessLevel
  ): MeetingAccessLevel {
    return (
      meetingRolePermissions.find(
        (p) => p.meeting_role === role && p.rule_key === ruleKey
      )?.access_level ?? fallback
    );
  }

  return (
    <div className="space-y-5">
      <h2 className="text-[15px] font-bold text-[#111827]">
        Absensi QR, Geofencing &amp; Draft
      </h2>

      {/* Card 1: Master Lokasi Geofencing */}
      <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-[#111827]">
            Master Lokasi Geofencing
          </h3>
          {canManageLocations ? (
            <button
              type="button"
              onClick={openCreateLocation}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Tambah Lokasi</span>
            </button>
          ) : null}
        </div>

        {locLoading ? (
          <p className="py-6 text-center text-[13px] text-[#6B7280]">
            Memuat daftar lokasi...
          </p>
        ) : displayedLocations.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-[#6B7280]">
            Belum ada lokasi geofencing terdaftar.
          </p>
        ) : (
          <div className="divide-y divide-[#EAECF0]">
            {displayedLocations.map((loc) => (
              <div
                key={loc.id}
                draggable={canManageLocations}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', loc.id);
                  setDraggingId(loc.id);
                }}
                onDragOver={(e) => {
                  if (!canManageLocations) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverId !== loc.id) setDragOverId(loc.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === loc.id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const sourceId =
                    draggingId || e.dataTransfer.getData('text/plain');
                  setDraggingId(null);
                  setDragOverId(null);
                  if (!canManageLocations || !sourceId || sourceId === loc.id) {
                    return;
                  }
                  const nextIds = reorderIds(
                    displayedLocations.map((i) => i.id),
                    sourceId,
                    loc.id
                  );
                  if (!nextIds) return;
                  setOrderedIds(nextIds);
                  void handleReorderLocations(nextIds);
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDragOverId(null);
                }}
                className={`flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px] ${
                  canManageLocations ? 'cursor-grab active:cursor-grabbing' : ''
                } ${draggingId === loc.id ? 'opacity-50' : ''} ${
                  dragOverId === loc.id && draggingId !== loc.id
                    ? 'border-t-2 border-t-[#2563EB] bg-[#EFF6FF]/40'
                    : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {canManageLocations ? (
                    <GripVertical
                      className="h-4 w-4 shrink-0 text-[#9CA3AF]"
                      strokeWidth={1.75}
                    />
                  ) : null}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#111827]">
                        {loc.name}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          loc.is_active
                            ? 'bg-[#ECFDF5] text-[#15803D]'
                            : 'bg-[#F3F4F6] text-[#6B7280]'
                        }`}
                      >
                        {loc.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#6B7280]">
                      {loc.latitude.toFixed(6)}, {loc.longitude.toFixed(6)} ·
                      Radius {loc.radius_meters} m
                    </div>
                  </div>
                </div>

                {canManageLocations ? (
                  <div className="flex items-center gap-2 text-[12px] text-[#6B7280]">
                    <button
                      type="button"
                      onClick={() => openEditLocation(loc)}
                      className="font-medium text-[#374151] hover:text-[#111827] hover:underline"
                    >
                      Edit
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setDeletingLoc(loc)}
                      className="font-medium text-[#DC2626] hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Card 2: RBAC Per Jabatan */}
      <div className="space-y-3">
        <h3 className="text-[13px] font-bold text-[#111827]">
          Hak Akses Jabatan — Kalender QR, Kamera &amp; Draft
        </h3>
        {ATTENDANCE_JABATAN_RULES.map((def) => {
          const isExpanded = expandedJabatanRule === def.ruleKey;
          return (
            <div
              key={def.ruleKey}
              className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white"
            >
              <button
                type="button"
                onClick={() =>
                  setExpandedJabatanRule(isExpanded ? '' : def.ruleKey)
                }
                className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-[#F8F9FA]"
              >
                <span className="text-[13px] font-semibold text-[#111827]">
                  {def.title}
                </span>
                {isExpanded ? (
                  <ChevronDown
                    className="h-4 w-4 text-[#4B5563]"
                    strokeWidth={1.75}
                  />
                ) : (
                  <ChevronRight
                    className="h-4 w-4 text-[#6B7280]"
                    strokeWidth={1.75}
                  />
                )}
              </button>

              {isExpanded ? (
                <div className="divide-y divide-[#EAECF0] border-t border-[#EAECF0] px-4">
                  {jabatanPositions.map((jab) => {
                    const currentLevel = getJabatanLevel(
                      jab.id,
                      def.ruleKey,
                      def.defaultFallback
                    );
                    return (
                      <div
                        key={jab.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <span className="text-[13px] font-medium text-[#111827]">
                          {jab.name}
                        </span>
                        <select
                          disabled={!canManageJabatan}
                          aria-label={`Izin ${def.title} untuk ${jab.name}`}
                          value={currentLevel}
                          onChange={(e) =>
                            void onUpdateJabatanPermission(
                              jab.id,
                              def.ruleKey,
                              e.target.value as JabatanAccessLevel
                            )
                          }
                          className={`h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold focus:border-[#2563EB] focus:outline-none disabled:bg-[#F9FAFB] sm:w-[240px] ${getSemanticClass(
                            currentLevel
                          )}`}
                        >
                          {def.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Card 3: RBAC Peran Rapat (Pembuat Rapat & Peserta Rapat) */}
      <div className="space-y-3">
        <h3 className="text-[13px] font-bold text-[#111827]">
          Hak Akses Peran Rapat (Saat Mode Ikuti Peran Rapat)
        </h3>
        {MEETING_RULE_DEFS.map((rule) => {
          const isExpanded = expandedMeetingRule === rule.ruleKey;
          return (
            <div
              key={rule.ruleKey}
              className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white"
            >
              <button
                type="button"
                onClick={() =>
                  setExpandedMeetingRule(isExpanded ? '' : rule.ruleKey)
                }
                className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-[#F8F9FA]"
              >
                <span className="text-[13px] font-semibold text-[#111827]">
                  {rule.title}
                </span>
                {isExpanded ? (
                  <ChevronDown
                    className="h-4 w-4 text-[#4B5563]"
                    strokeWidth={1.75}
                  />
                ) : (
                  <ChevronRight
                    className="h-4 w-4 text-[#6B7280]"
                    strokeWidth={1.75}
                  />
                )}
              </button>

              {isExpanded ? (
                <div className="divide-y divide-[#EAECF0] border-t border-[#EAECF0] px-4">
                  {(['PEMBUAT_RAPAT', 'PESERTA_RAPAT'] as const).map(
                    (role) => {
                      const currentLevel = getMeetingLevel(
                        role,
                        rule.ruleKey,
                        rule.defaultFallback
                      );
                      return (
                        <div
                          key={role}
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                        >
                          <span className="text-[13px] font-medium text-[#111827]">
                            {MEETING_ROLE_LABELS[role]}
                          </span>
                          <select
                            disabled={!canManageJabatan}
                            aria-label={`Izin ${rule.ruleKey} ${role}`}
                            value={currentLevel}
                            onChange={(e) =>
                              void handleUpdateMeetingRolePermission(
                                role,
                                rule.ruleKey,
                                e.target.value as MeetingAccessLevel
                              )
                            }
                            className={`h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold focus:border-[#2563EB] focus:outline-none disabled:bg-[#F9FAFB] sm:w-[240px] ${getSemanticClass(
                              currentLevel
                            )}`}
                          >
                            {rule.options.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    }
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Modal Tambah / Edit Lokasi (1 kolom menurun) */}
      <SoftModal
        open={locModalOpen}
        title={editingLoc ? 'Edit Lokasi Geofencing' : 'Tambah Lokasi Geofencing'}
        icon={<MapPin className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setLocModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setLocModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={locSubmitting}
              onClick={() => void handleSaveLocation()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {locSubmitting ? 'Menyimpan...' : 'Simpan Lokasi'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="loc-name"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Lokasi *
            </label>
            <input
              id="loc-name"
              type="text"
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
              placeholder="Contoh: Telkom University Landmark Tower (TULT)"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <button
            type="button"
            disabled={gettingGps}
            onClick={handleFillCurrentLocation}
            className="inline-flex h-9 items-center justify-center gap-1.5 self-start rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA] disabled:opacity-50"
          >
            <LocateFixed className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>
              {gettingGps ? 'Mengambil GPS...' : 'Gunakan Lokasi Saat Ini'}
            </span>
          </button>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="loc-lat"
              className="text-[13px] font-medium text-[#111827]"
            >
              Latitude *
            </label>
            <input
              id="loc-lat"
              type="number"
              step="any"
              value={locLat}
              onChange={(e) => setLocLat(e.target.value)}
              placeholder="-6.969282"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="loc-lng"
              className="text-[13px] font-medium text-[#111827]"
            >
              Longitude *
            </label>
            <input
              id="loc-lng"
              type="number"
              step="any"
              value={locLng}
              onChange={(e) => setLocLng(e.target.value)}
              placeholder="107.628157"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="loc-radius"
              className="text-[13px] font-medium text-[#111827]"
            >
              Radius (meter) *
            </label>
            <input
              id="loc-radius"
              type="number"
              min={10}
              max={10000}
              value={locRadius}
              onChange={(e) => setLocRadius(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <label className="flex items-center gap-2 text-[13px] font-medium text-[#111827]">
            <input
              type="checkbox"
              checked={locActive}
              onChange={(e) => setLocActive(e.target.checked)}
              className="h-4 w-4 rounded border-[#D1D5DB] accent-[#1E242B]"
            />
            <span>Lokasi Aktif</span>
          </label>
        </div>
      </SoftModal>

      {/* Modal Konfirmasi Hapus Lokasi */}
      <SoftModal
        open={Boolean(deletingLoc)}
        title="Yakin hapus lokasi ini?"
        subtitle={deletingLoc?.name}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeletingLoc(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeletingLoc(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deletingSubmitting}
              onClick={() => void handleDeleteLocation()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {deletingSubmitting ? 'Menghapus...' : 'Hapus Lokasi'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-[#4B5563]">
          Lokasi{' '}
          <span className="font-semibold text-[#111827]">
            {deletingLoc?.name}
          </span>{' '}
          akan dihapus dari pilihan geofencing baru. Rapat terdahulu tetap
          menyimpan salinan koordinatnya.
        </p>
      </SoftModal>
    </div>
  );
}
