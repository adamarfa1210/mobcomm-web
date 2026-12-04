'use client';

import type { AttendanceStatus, AttendanceTag } from '@mobcomm/shared';
import {
  ChevronLeft,
  Download,
  Image as ImageIcon,
  MapPin,
  Pencil,
  QrCode,
  Search,
  Wifi,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { QrSessionModal } from '@/components/calendar/qr-session-modal';
import { useAuth } from '@/components/providers/auth-provider';
import { ProofViewer } from '@/components/ui/proof-viewer';
import { SoftModal } from '@/components/ui/soft-modal';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface DraftSummary {
  total_wajib: number;
  total_tambahan: number;
  hadir: number;
  telat: number;
  tidak_hadir: number;
}

interface DraftListItem {
  id: string;
  draft_type: 'MEETING_ATTENDANCE';
  title: string;
  reference_id: string;
  status: string;
  created_at: string;
  viewer_role: 'ALL' | 'PEMBUAT_RAPAT' | 'PESERTA_RAPAT';
  view_mode: 'FULL' | 'SELF_ONLY' | 'DENIED';
  meeting: {
    session_id: string;
    calendar_event_id: string;
    start_date: string;
    end_date: string;
    geofence_enabled: boolean;
    location_name: string | null;
    qr_is_open: boolean;
    qr_expires_at: string;
  };
  summary: DraftSummary | null;
  my_record: {
    status: AttendanceStatus;
    participation_tag: AttendanceTag;
  } | null;
}

interface DetailedRecord {
  id: string;
  session_id: string;
  assistant_id: string;
  participation_tag: AttendanceTag;
  status: AttendanceStatus;
  checked_in_at: string | null;
  selfie_url: string | null;
  distance_meters: number | null;
  is_manual_override: boolean;
  override_note: string | null;
  nim: string;
  full_name: string | null;
  nickname: string | null;
  jabatan_name: string;
  division_name: string | null;
}

interface DraftDetailResponse {
  draft: {
    id: string;
    draft_type: 'MEETING_ATTENDANCE';
    title: string;
    status: string;
    created_at: string;
  };
  view_mode: 'FULL' | 'SELF_ONLY';
  meeting: {
    session_id: string;
    calendar_event_id: string;
    title: string;
    description: string | null;
    start_date: string;
    end_date: string;
    geofence_enabled: boolean;
    location_name: string | null;
    radius_meters: number | null;
    qr_is_open: boolean;
    qr_expires_at: string;
  };
  summary: DraftSummary | null;
  records: DetailedRecord[];
  my_record: DetailedRecord | null;
  permissions: {
    can_control_qr: boolean;
    can_override_status: boolean;
    can_export: boolean;
  };
}

function StatusBadge({ status }: { status: AttendanceStatus }) {
  if (status === 'HADIR') {
    return (
      <span className="inline-flex rounded-md bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">
        Hadir
      </span>
    );
  }
  if (status === 'TELAT') {
    return (
      <span className="inline-flex rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">
        Telat
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-md bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#DC2626]">
      Tidak Hadir
    </span>
  );
}

function TagBadge({ tag }: { tag: AttendanceTag }) {
  return (
    <span
      className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
        tag === 'WAJIB'
          ? 'bg-[#EFF6FF] text-[#2563EB]'
          : 'bg-[#F3F4F6] text-[#4B5563]'
      }`}
    >
      {tag === 'WAJIB' ? 'Wajib' : 'Tambahan'}
    </span>
  );
}

function formatDateTime(val: string | null): string {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export default function DraftPage() {
  const { permissions, loading: authLoading } = useAuth();
  const draftAccess = permissions['draft.access'] ?? 'HIDDEN';
  const canViewDraft = draftAccess === 'ALL' || draftAccess === 'SCOPED';

  const [activeCategory, setActiveCategory] = useState('MEETING_ATTENDANCE');
  const [listSearch, setListSearch] = useState('');
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<'ALL' | 'WAJIB' | 'TAMBAHAN'>('ALL');
  const [recordSearch, setRecordSearch] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Modals
  const [qrSessionId, setQrSessionId] = useState<string | null>(null);
  const [viewingSelfie, setViewingSelfie] = useState<{
    url: string;
    name: string;
  } | null>(null);
  const [editingRecord, setEditingRecord] = useState<DetailedRecord | null>(
    null
  );
  const [overrideStatus, setOverrideStatus] =
    useState<AttendanceStatus>('HADIR');
  const [overrideNote, setOverrideNote] = useState('');
  const [overrideSaving, setOverrideSaving] = useState(false);

  const {
    data: listData,
    isLoading: listLoading,
    refresh: refreshList,
  } = useRealtimeQuery<{ drafts: DraftListItem[] }>(
    canViewDraft && !selectedDraftId
      ? `/api/drafts?type=${activeCategory}`
      : null,
    {
      topics: ['draft', 'attendance', 'calendar'],
      staleTimeMs: 4000,
    }
  );

  const {
    data: detailData,
    isLoading: detailLoading,
    refresh: refreshDetail,
  } = useRealtimeQuery<DraftDetailResponse>(
    canViewDraft && selectedDraftId ? `/api/drafts/${selectedDraftId}` : null,
    {
      topics: ['draft', 'attendance', 'calendar'],
      staleTimeMs: 3000,
    }
  );

  const drafts = useMemo(() => {
    const items = listData?.drafts ?? [];
    const q = listSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter((d) => d.title.toLowerCase().includes(q));
  }, [listData, listSearch]);

  const filteredRecords = useMemo(() => {
    const recs = detailData?.records ?? [];
    return recs.filter((rec) => {
      if (tagFilter !== 'ALL' && rec.participation_tag !== tagFilter) {
        return false;
      }
      const q = recordSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        rec.nim.toLowerCase().includes(q) ||
        (rec.full_name ?? '').toLowerCase().includes(q) ||
        (rec.nickname ?? '').toLowerCase().includes(q)
      );
    });
  }, [detailData, tagFilter, recordSearch]);

  function openOverrideModal(rec: DetailedRecord) {
    setEditingRecord(rec);
    setOverrideStatus(rec.status);
    setOverrideNote(rec.override_note ?? '');
  }

  async function handleSaveOverride() {
    if (!selectedDraftId || !editingRecord) return;
    setOverrideSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/drafts/${selectedDraftId}/attendance/${editingRecord.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            status: overrideStatus,
            note: overrideNote.trim() || null,
          }),
        }
      );
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: body?.message ?? 'Gagal memperbarui status kehadiran',
        });
        return;
      }
      setEditingRecord(null);
      setFeedback({
        type: 'success',
        text: 'Status kehadiran peserta berhasil diperbarui.',
      });
      invalidateTopics(['draft', 'attendance']);
      await Promise.all([refreshDetail(), refreshList()]);
    } finally {
      setOverrideSaving(false);
    }
  }

  if (!authLoading && !canViewDraft) {
    return (
      <div className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] p-6">
        <h1 className="text-[16px] font-bold text-[#991B1B]">
          Akses Menu Draft Ditolak
        </h1>
        <p className="mt-1.5 text-[13px] text-[#7F1D1D]">
          Jabatan Anda tidak memiliki izin untuk mengakses arsip Draft.
        </p>
      </div>
    );
  }

  if (selectedDraftId) {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => {
            setSelectedDraftId(null);
            setTagFilter('ALL');
            setRecordSearch('');
            setFeedback(null);
          }}
          className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#6B7280] hover:text-[#111827]"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
          <span>Daftar Draft</span>
        </button>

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

        {detailLoading || !detailData ? (
          <div className="h-[300px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
        ) : detailData.view_mode === 'SELF_ONLY' && detailData.my_record ? (
          <div className="max-w-[540px] space-y-4 rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div className="space-y-1 border-b border-[#EAECF0] pb-3">
              <h1 className="text-[18px] font-bold text-[#111827]">
                {detailData.meeting.title}
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#6B7280]">
                <span>{detailData.meeting.start_date}</span>
                <span className="inline-flex items-center gap-1">
                  {detailData.meeting.geofence_enabled ? (
                    <>
                      <MapPin className="h-3.5 w-3.5" />
                      <span>{detailData.meeting.location_name ?? '-'}</span>
                    </>
                  ) : (
                    <>
                      <Wifi className="h-3.5 w-3.5" />
                      <span>Online</span>
                    </>
                  )}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-[13px]">
              <div>
                <div className="text-[11px] text-[#6B7280]">Kategori</div>
                <div className="mt-1">
                  <TagBadge tag={detailData.my_record.participation_tag} />
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6B7280]">
                  Status Kehadiran
                </div>
                <div className="mt-1">
                  <StatusBadge status={detailData.my_record.status} />
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6B7280]">Waktu Absen</div>
                <div className="mt-1 font-medium text-[#111827]">
                  {formatDateTime(detailData.my_record.checked_in_at)}
                </div>
              </div>
              {detailData.my_record.distance_meters !== null ? (
                <div>
                  <div className="text-[11px] text-[#6B7280]">Jarak</div>
                  <div className="mt-1 font-medium text-[#111827]">
                    {detailData.my_record.distance_meters} m
                  </div>
                </div>
              ) : null}
            </div>

            {detailData.my_record.selfie_url ? (
              <button
                type="button"
                onClick={() =>
                  setViewingSelfie({
                    url: detailData.my_record!.selfie_url!,
                    name:
                      detailData.my_record!.full_name ??
                      detailData.my_record!.nim,
                  })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3.5 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
              >
                <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Lihat Foto Selfie</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-[20px] font-bold tracking-tight text-[#111827]">
                  {detailData.meeting.title}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-[12px] text-[#6B7280]">
                  <span>{detailData.meeting.start_date}</span>
                  <span className="inline-flex items-center gap-1">
                    {detailData.meeting.geofence_enabled ? (
                      <>
                        <MapPin className="h-3.5 w-3.5" />
                        <span>
                          {detailData.meeting.location_name ?? 'Geofencing'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Wifi className="h-3.5 w-3.5" />
                        <span>Online</span>
                      </>
                    )}
                  </span>
                  <span
                    className={
                      detailData.meeting.qr_is_open
                        ? 'font-semibold text-[#15803D]'
                        : 'font-semibold text-[#DC2626]'
                    }
                  >
                    {detailData.meeting.qr_is_open
                      ? 'QR Dibuka'
                      : 'QR Ditutup'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {detailData.permissions.can_control_qr ? (
                  <button
                    type="button"
                    onClick={() => setQrSessionId(detailData.meeting.session_id)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3.5 text-[13px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                  >
                    <QrCode className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Tampilkan QR</span>
                  </button>
                ) : null}
                {detailData.permissions.can_export ? (
                  <a
                    href={`/api/drafts/${selectedDraftId}/export`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Export CSV</span>
                  </a>
                ) : null}
              </div>
            </div>

            {detailData.summary ? (
              <div className="flex flex-wrap items-center gap-5 text-[13px] text-[#4B5563]">
                <span>
                  Hadir:{' '}
                  <strong className="text-[#15803D]">
                    {detailData.summary.hadir}
                  </strong>
                </span>
                <span>
                  Telat:{' '}
                  <strong className="text-[#B45309]">
                    {detailData.summary.telat}
                  </strong>
                </span>
                <span>
                  Tidak Hadir:{' '}
                  <strong className="text-[#DC2626]">
                    {detailData.summary.tidak_hadir}
                  </strong>
                </span>
                <span>
                  Wajib/Tambahan:{' '}
                  <strong className="text-[#111827]">
                    {detailData.summary.total_wajib}/
                    {detailData.summary.total_tambahan}
                  </strong>
                </span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <UnderlineTabs
                tabs={[
                  { id: 'ALL', label: 'Semua' },
                  { id: 'WAJIB', label: 'Wajib' },
                  { id: 'TAMBAHAN', label: 'Tambahan' },
                ]}
                activeTab={tagFilter}
                onTabChange={(id) =>
                  setTagFilter(id as 'ALL' | 'WAJIB' | 'TAMBAHAN')
                }
              />

              <div className="relative w-full sm:w-[240px]">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={recordSearch}
                  onChange={(e) => setRecordSearch(e.target.value)}
                  placeholder="Cari nama atau NIM..."
                  className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827]"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
              <table className="w-full min-w-[760px] text-left text-[13px]">
                <thead className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[11px] font-semibold text-[#6B7280] uppercase">
                  <tr>
                    <th className="px-4 py-3">NIM</th>
                    <th className="px-4 py-3">Nama</th>
                    <th className="px-4 py-3">Jabatan / Divisi</th>
                    <th className="px-4 py-3">Kategori</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">Selfie</th>
                    {detailData.permissions.can_override_status ? (
                      <th className="px-4 py-3 text-right">Aksi</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECF0]">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td
                        colSpan={
                          detailData.permissions.can_override_status ? 8 : 7
                        }
                        className="px-4 py-8 text-center text-[#6B7280]"
                      >
                        Tidak ada data peserta yang cocok.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[#F8F9FA]/60">
                        <td className="px-4 py-3 font-mono text-[12px] text-[#4B5563]">
                          {rec.nim}
                        </td>
                        <td className="px-4 py-3 font-medium text-[#111827]">
                          {rec.full_name ?? rec.nickname ?? rec.nim}
                        </td>
                        <td className="px-4 py-3 text-[12px] text-[#4B5563]">
                          {rec.jabatan_name}
                          {rec.division_name ? ` · ${rec.division_name}` : ''}
                        </td>
                        <td className="px-4 py-3">
                          <TagBadge tag={rec.participation_tag} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={rec.status} />
                            {rec.is_manual_override ? (
                              <span className="text-[11px] text-[#6B7280]">
                                (Manual)
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[12px] text-[#4B5563]">
                          {formatDateTime(rec.checked_in_at)}
                        </td>
                        <td className="px-4 py-3">
                          {rec.selfie_url ? (
                            <button
                              type="button"
                              onClick={() =>
                                setViewingSelfie({
                                  url: rec.selfie_url!,
                                  name: rec.full_name ?? rec.nim,
                                })
                              }
                              aria-label={`Lihat selfie ${rec.full_name ?? rec.nim}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#374151] hover:bg-[#F3F4F6]"
                            >
                              <ImageIcon
                                className="h-4 w-4"
                                strokeWidth={1.75}
                              />
                            </button>
                          ) : (
                            <span className="text-[12px] text-[#9CA3AF]">-</span>
                          )}
                        </td>
                        {detailData.permissions.can_override_status ? (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openOverrideModal(rec)}
                              aria-label={`Ubah status ${rec.full_name ?? rec.nim}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#374151] hover:bg-[#F3F4F6]"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <QrSessionModal
          open={Boolean(qrSessionId)}
          sessionId={qrSessionId}
          onClose={() => setQrSessionId(null)}
          onUpdated={() => void refreshDetail()}
        />

        <SoftModal
          open={Boolean(viewingSelfie)}
          title="Foto Selfie Kehadiran"
          subtitle={viewingSelfie?.name}
          icon={<ImageIcon className="h-4 w-4" strokeWidth={1.75} />}
          iconTone="blue"
          onClose={() => setViewingSelfie(null)}
          footer={
            <button
              type="button"
              onClick={() => setViewingSelfie(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Tutup
            </button>
          }
        >
          {viewingSelfie ? (
            <ProofViewer
              url={viewingSelfie.url}
              alt={`Selfie ${viewingSelfie.name}`}
              maxHeightClass="max-h-[380px]"
            />
          ) : null}
        </SoftModal>

        <SoftModal
          open={Boolean(editingRecord)}
          title="Ubah Status Kehadiran"
          subtitle={
            editingRecord
              ? `${editingRecord.full_name ?? editingRecord.nim} (${editingRecord.nim})`
              : undefined
          }
          icon={<Pencil className="h-4 w-4" strokeWidth={1.75} />}
          iconTone="blue"
          onClose={() => setEditingRecord(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={overrideSaving}
                onClick={() => void handleSaveOverride()}
                className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
              >
                {overrideSaving ? 'Menyimpan...' : 'Simpan Status'}
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="override-status"
                className="text-[13px] font-medium text-[#111827]"
              >
                Status Kehadiran *
              </label>
              <select
                id="override-status"
                value={overrideStatus}
                onChange={(e) =>
                  setOverrideStatus(e.target.value as AttendanceStatus)
                }
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
              >
                <option value="HADIR">Hadir</option>
                <option value="TELAT">Telat</option>
                <option value="TIDAK_HADIR">Tidak Hadir</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="override-note"
                className="text-[13px] font-medium text-[#111827]"
              >
                Catatan
              </label>
              <textarea
                id="override-note"
                rows={2}
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="Alasan penyesuaian status..."
                className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
              />
            </div>
          </div>
        </SoftModal>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Draft
        </h1>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <UnderlineTabs
          tabs={[{ id: 'MEETING_ATTENDANCE', label: 'Kehadiran Rapat' }]}
          activeTab={activeCategory}
          onTabChange={setActiveCategory}
        />

        <div className="relative w-full sm:w-[260px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
          <input
            type="text"
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            placeholder="Cari judul rapat..."
            className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827]"
          />
        </div>
      </div>

      {listLoading ? (
        <div className="space-y-3">
          <div className="h-[76px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
          <div className="h-[76px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
        </div>
      ) : drafts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-white py-12 text-center text-[13px] text-[#6B7280]">
          Belum ada data kehadiran rapat yang tersimpan di Draft.
        </div>
      ) : (
        <div className="space-y-2.5">
          {drafts.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedDraftId(item.id)}
              className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4 text-left transition-colors hover:bg-[#F8F9FA]"
            >
              <div className="min-w-0 space-y-1">
                <div className="text-[14px] font-bold text-[#111827]">
                  {item.title}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#6B7280]">
                  <span>{item.meeting.start_date}</span>
                  <span className="inline-flex items-center gap-1">
                    {item.meeting.geofence_enabled ? (
                      <>
                        <MapPin className="h-3.5 w-3.5" />
                        <span>{item.meeting.location_name ?? 'Geofencing'}</span>
                      </>
                    ) : (
                      <>
                        <Wifi className="h-3.5 w-3.5" />
                        <span>Online</span>
                      </>
                    )}
                  </span>
                  <span
                    className={
                      item.meeting.qr_is_open
                        ? 'font-semibold text-[#15803D]'
                        : 'font-semibold text-[#DC2626]'
                    }
                  >
                    {item.meeting.qr_is_open ? 'QR Dibuka' : 'QR Ditutup'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 text-[12px]">
                {item.summary ? (
                  <div className="flex items-center gap-3 text-[#4B5563]">
                    <span>
                      Hadir:{' '}
                      <strong className="text-[#15803D]">
                        {item.summary.hadir}
                      </strong>
                    </span>
                    <span>
                      Telat:{' '}
                      <strong className="text-[#B45309]">
                        {item.summary.telat}
                      </strong>
                    </span>
                    <span>
                      Tidak Hadir:{' '}
                      <strong className="text-[#DC2626]">
                        {item.summary.tidak_hadir}
                      </strong>
                    </span>
                  </div>
                ) : item.my_record ? (
                  <div className="flex items-center gap-2">
                    <TagBadge tag={item.my_record.participation_tag} />
                    <StatusBadge status={item.my_record.status} />
                  </div>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
