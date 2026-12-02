'use client';

import { Palette, Plus, Trash2, X } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import {
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  ProkerSubnav,
  type ProkerSubnavAccessFlags,
} from '@/components/proker/proker-subnav';
import { SoftModal } from '@/components/ui/soft-modal';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';
import { uploadMediaFile } from '@/lib/upload-media';

interface ProkerDivision {
  id: string;
  name: string;
  color: string;
}

const DIVISION_COLOR_SWATCHES = [
  { hex: '#2563EB', label: 'Biru' },
  { hex: '#15803D', label: 'Hijau' },
  { hex: '#B45309', label: 'Amber' },
  { hex: '#7C3AED', label: 'Ungu' },
  { hex: '#DC2626', label: 'Merah' },
] as const;

export default function DetailProkerSettingsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const prokerId = params.id;

  const [activeTab, setActiveTab] = useState<'informasi' | 'status'>(
    'informasi'
  );
  const [name, setName] = useState('Program Kerja');
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<
    'BERJALAN' | 'PAUSED' | 'SELESAI' | 'DIBATALKAN'
  >('BERJALAN');
  const [memberCount, setMemberCount] = useState(0);
  const [divisions, setDivisions] = useState<ProkerDivision[]>([]);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15P Modal Tambah Divisi Baru
  const [divModalOpen, setDivModalOpen] = useState(false);
  const [newDivName, setNewDivName] = useState('');
  const [newDivColor, setNewDivColor] = useState('#2563EB');

  // 15O Modal Konfirmasi Delete Proker Permanen
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const {
    data: prokerDetail,
    isLoading: loading,
    refresh: refreshProkerSettings,
  } = useRealtimeQuery<{
    proker: {
      name: string;
      description: string | null;
      cover_image_url: string | null;
      start_date: string | null;
      end_date: string | null;
      status: 'BERJALAN' | 'PAUSED' | 'SELESAI' | 'DIBATALKAN';
    };
    members: Array<{ id: string }>;
    divisions: ProkerDivision[];
    current_member_access?: ProkerSubnavAccessFlags & {
      can_manage_settings?: boolean;
    };
  }>(`/api/prokers/${prokerId}`, {
    topics: ['prokers'],
    staleTimeMs: 4000,
  });

  const canViewSettings =
    prokerDetail?.current_member_access?.can_view_settings !== false;
  const canManageSettings = Boolean(
    prokerDetail?.current_member_access?.can_manage_settings
  );

  useEffect(() => {
    if (!prokerDetail) return;
    setName(prokerDetail.proker.name);
    setDescription(prokerDetail.proker.description ?? '');
    setCoverImageUrl(prokerDetail.proker.cover_image_url ?? null);
    setStartDate(prokerDetail.proker.start_date ?? '');
    setEndDate(prokerDetail.proker.end_date ?? '');
    setMemberCount((prokerDetail.members ?? []).length);
    if (
      prokerDetail.proker.status === 'BERJALAN' ||
      prokerDetail.proker.status === 'PAUSED' ||
      prokerDetail.proker.status === 'SELESAI' ||
      prokerDetail.proker.status === 'DIBATALKAN'
    ) {
      setStatus(prokerDetail.proker.status);
    }
    setDivisions(prokerDetail.divisions ?? []);
  }, [prokerDetail]);

  async function loadSettings() {
    invalidateTopics(['prokers', 'dashboard']);
    await refreshProkerSettings();
  }

  async function handleCoverUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    setFeedback(null);
    try {
      const publicUrl = await uploadMediaFile(file, 'proker-covers', {
        aspectRatio16x9: true,
      });
      setCoverImageUrl(publicUrl);
      setFeedback({
        type: 'success',
        text: 'Foto cover 16:9 (.webp) siap disimpan.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah foto cover program kerja',
      });
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleSaveInfo(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/prokers/${prokerId}/settings/info`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          cover_image_url: coverImageUrl,
          start_date: startDate || null,
          end_date: endDate || null,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyimpan informasi proker',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Informasi program kerja berhasil diperbarui.',
      });
      await loadSettings();
    } finally {
      setSaving(false);
    }
  }

  async function handleAddDivision() {
    if (newDivName.trim().length < 2) return;
    setFeedback(null);
    const res = await fetch(`/api/prokers/${prokerId}/divisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name: newDivName.trim(),
        color: newDivColor,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal menambahkan divisi proker',
      });
      return;
    }
    setNewDivName('');
    setDivModalOpen(false);
    await loadSettings();
  }

  async function handleSaveStatus(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/prokers/${prokerId}/settings/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal mengubah status proker',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Status program kerja diperbarui menjadi ${status}.`,
      });
      await loadSettings();
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteProker() {
    setDeleting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/prokers/${prokerId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menghapus program kerja',
        });
        setDeleteModalOpen(false);
        return;
      }
      invalidateTopics(['prokers', 'dashboard']);
      router.push('/proker');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <ProkerSubnav
        prokerId={prokerId}
        prokerName={name}
        prokerStatus={status}
        startDate={startDate || null}
        endDate={endDate || null}
        memberCount={memberCount}
        access={prokerDetail?.current_member_access}
      />

      {!loading && prokerDetail && !canViewSettings ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-8 text-center">
          <p className="text-[14px] font-semibold text-[#111827]">
            Akses Settings Proker Dibatasi
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            Role Proker Anda tidak memiliki izin untuk mengakses pengaturan program kerja ini.
          </p>
        </div>
      ) : (
        <>
          {!loading && prokerDetail && !canManageSettings ? (
            <div className="rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/60 px-4 py-2.5 text-[12px] font-medium text-[#B45309]">
              Mode Lihat Saja (View Only): Anda dapat melihat informasi proker tetapi tidak dapat mengubah data, status, atau menghapus proker.
            </div>
          ) : null}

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

      {/* 10F-A & 10F-B: Sidebar Teks Internal Tanpa Kotak (Informasi | Status) */}
      <div className="flex flex-col gap-8 md:flex-row">
        <aside className="w-full shrink-0 border-b border-[#E5E7EB] pb-3 md:w-[160px] md:border-b-0 md:pb-0">
          <div className="flex flex-row gap-5 md:flex-col md:gap-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('informasi')}
              className={`text-left text-[13px] transition-colors ${
                activeTab === 'informasi'
                  ? 'font-bold text-[#111827]'
                  : 'font-normal text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Informasi
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('status')}
              className={`text-left text-[13px] transition-colors ${
                activeTab === 'status'
                  ? 'font-bold text-[#111827]'
                  : 'font-normal text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Status
            </button>
          </div>
        </aside>

        <div className="min-w-0 max-w-[580px] flex-1">
          {activeTab === 'informasi' ? (
            <form onSubmit={handleSaveInfo} className="flex flex-col gap-4">
              <h2 className="text-[16px] font-bold text-[#111827]">
                Informasi Program Kerja
              </h2>

              <div className="flex items-center gap-4">
                <div className="h-[72px] w-[128px] shrink-0 overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]">
                  {coverImageUrl ? (
                    <img
                      src={coverImageUrl}
                      alt={name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[11px] font-medium text-[#9CA3AF]">
                      16:9 Cover
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="text-[13px] font-semibold text-[#111827]">
                    Foto Cover Proker (16:9)
                  </div>
                  <div className="text-[11px] text-[#6B7280]">
                    Ditampilkan pada kartu /proker · Format JPG/WebP maks. 2 MB
                  </div>
                  {canManageSettings ? (
                    <label
                      htmlFor="settings-cover-file"
                      className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                    >
                      {uploadingCover ? 'Mengunggah...' : 'Ganti Foto Cover'}
                      <input
                        id="settings-cover-file"
                        type="file"
                        accept="image/*"
                        onChange={handleCoverUpload}
                        className="hidden"
                      />
                    </label>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="set-proker-name"
                  className="text-[13px] font-medium text-[#111827]"
                >
                  Nama Program Kerja *
                </label>
                <input
                  id="set-proker-name"
                  type="text"
                  required
                  disabled={!canManageSettings}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] disabled:bg-[#F3F4F6]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="set-proker-desc"
                  className="text-[13px] font-medium text-[#111827]"
                >
                  Deskripsi Singkat
                </label>
                <textarea
                  id="set-proker-desc"
                  rows={3}
                  disabled={!canManageSettings}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827] disabled:bg-[#F3F4F6]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="set-proker-start"
                  className="text-[13px] font-medium text-[#111827]"
                >
                  Tanggal Mulai
                </label>
                <input
                  id="set-proker-start"
                  type="date"
                  disabled={!canManageSettings}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] disabled:bg-[#F3F4F6]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="set-proker-end"
                  className="text-[13px] font-medium text-[#111827]"
                >
                  Tanggal Selesai
                </label>
                <input
                  id="set-proker-end"
                  type="date"
                  disabled={!canManageSettings}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] disabled:bg-[#F3F4F6]"
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[13px] font-medium text-[#111827]">
                  Daftar Divisi Program Kerja
                </span>
                <div className="flex flex-wrap gap-2">
                  {divisions.map((div) => (
                    <span
                      key={div.id}
                      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold"
                      style={{
                        backgroundColor: `${div.color}14`,
                        borderColor: `${div.color}35`,
                        color: div.color,
                      }}
                    >
                      <span>{div.name}</span>
                      <X className="h-3 w-3 opacity-60" strokeWidth={2} />
                    </span>
                  ))}
                  {canManageSettings ? (
                    <button
                      type="button"
                      onClick={() => setDivModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#D1D5DB] bg-[#F8F9FA] px-3 py-1 text-[12px] font-semibold text-[#111827] hover:bg-[#F3F4F6]"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2} />
                      <span>Divisi</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {canManageSettings ? (
                <div className="mt-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex h-10 items-center justify-center rounded-[10px] bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Perubahan Proker'}
                  </button>
                </div>
              ) : null}
            </form>
          ) : (
            <div className="flex flex-col gap-7">
              <form onSubmit={handleSaveStatus} className="flex flex-col gap-3">
                <h2 className="text-[16px] font-bold text-[#111827]">
                  Status Program Kerja
                </h2>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="set-proker-status"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Pilih Status Proker *
                  </label>
                  <select
                    id="set-proker-status"
                    disabled={!canManageSettings}
                    value={status}
                    onChange={(e) =>
                      setStatus(
                        e.target.value as
                          | 'BERJALAN'
                          | 'PAUSED'
                          | 'SELESAI'
                          | 'DIBATALKAN'
                      )
                    }
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827] disabled:bg-[#F3F4F6]"
                  >
                    <option value="BERJALAN">Berjalan</option>
                    <option value="PAUSED">Paused (Kanban Read-Only)</option>
                    <option value="SELESAI">Selesai</option>
                    <option value="DIBATALKAN">Dibatalkan</option>
                  </select>
                  <p className="text-[11px] text-[#6B7280]">
                    Opsi status: Berjalan (Hijau), Paused (Kuning — sembunyi di
                    Dashboard &amp; Kanban Read-Only), Selesai (Abu-abu), atau
                    Dibatalkan (Merah).
                  </p>
                </div>

                {canManageSettings ? (
                  <div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex h-10 items-center justify-center rounded-[10px] bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
                    >
                      {saving ? 'Memperbarui...' : 'Simpan Perubahan Status'}
                    </button>
                  </div>
                ) : null}
              </form>

              {canManageSettings ? (
                <div className="space-y-3 border-t border-[#E5E7EB] pt-5">
                  <h3 className="text-[15px] font-bold text-[#DC2626]">
                    Hapus Program Kerja
                  </h3>
                  <p className="text-[12px] text-[#6B7280]">
                    Menghapus proker akan membuang seluruh board Kanban, panitia,
                    agenda kalender, dan riwayat task secara permanen.
                  </p>
                  <button
                    type="button"
                    onClick={() => setDeleteModalOpen(true)}
                    className="inline-flex h-10 items-center justify-center rounded-[10px] bg-[#DC2626] px-5 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
                  >
                    Delete Proker Permanen
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
        </>
      )}

      {/* 15P Modal Tambah Divisi */}
      <SoftModal
        open={divModalOpen}
        title="Tambah Divisi Proker"
        subtitle={name}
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
              onClick={() => void handleAddDivision()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
            >
              Simpan Divisi
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="settings-div-name"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Divisi *
            </label>
            <input
              id="settings-div-name"
              type="text"
              value={newDivName}
              onChange={(e) => setNewDivName(e.target.value)}
              placeholder="Contoh: Divisi Humas"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[#111827]">
              Warna Badge Divisi *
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

      {/* 15O Modal Konfirmasi Delete Proker Permanen */}
      <SoftModal
        open={deleteModalOpen}
        title="Yakin hapus program kerja ini?"
        subtitle={name}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeleteModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDeleteProker()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {deleting ? 'Menghapus...' : 'Delete Proker Permanen'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Program kerja{' '}
          <span className="font-semibold text-[#111827]">{name}</span> beserta
          seluruh divisi, panitia, dan task Kanban akan dihapus permanen.
        </p>
      </SoftModal>
    </div>
  );
}
