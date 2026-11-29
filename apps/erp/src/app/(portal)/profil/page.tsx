'use client';

import {
  AtSign,
  Briefcase,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  GraduationCap,
  Hash,
  KeyRound,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { getInitials } from '@/components/ui/avatar-stack';
import { Dropzone } from '@/components/ui/dropzone';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';

const PROFILE_TABS: readonly UnderlineTabItem[] = [
  { id: 'biodata', label: 'Biodata Asisten' },
  { id: 'keamanan', label: 'Keamanan & Password' },
];

export default function ProfilSayaPage() {
  const { user, refreshAuth } = useAuth();
  const [activeTab, setActiveTab] = useState<string>('biodata');

  const [fullName, setFullName] = useState('Adam Arfa Sidqi');
  const [nickname, setNickname] = useState('Adam');
  const [birthDate, setBirthDate] = useState('2003-05-14');
  const [prodi, setProdi] = useState('S1 Teknik Telekomunikasi');
  const [angkatan, setAngkatan] = useState('2022');
  const [whatsappNumber, setWhatsappNumber] = useState('081288990011');
  const [instagram, setInstagram] = useState('@adamarfa');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [selectedAvatarFile, setSelectedAvatarFile] = useState<File | null>(
    null
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name ?? '');
      setNickname(user.nickname ?? '');
      setBirthDate(user.birth_date ?? '');
      setProdi(user.prodi ?? '');
      setAngkatan(user.angkatan ?? '');
      setWhatsappNumber(user.whatsapp_number ?? '');
      setInstagram(user.instagram ?? '');
      setAvatarUrl(user.avatar_url ?? null);
    }
  }, [user]);

  async function handleSaveBiodata(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/profile/biodata', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          full_name: fullName.trim(),
          nickname: nickname.trim(),
          birth_date: birthDate.trim(),
          prodi: prodi.trim(),
          angkatan: angkatan.trim(),
          whatsapp_number: whatsappNumber.trim(),
          instagram: instagram.trim(),
          avatar_url: avatarUrl,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal memperbarui biodata profil',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Biodata profil berhasil disimpan.',
      });
      await refreshAuth();
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdatePassword(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (newPassword !== confirmPassword) {
      setFeedback({
        type: 'error',
        text: 'Konfirmasi password baru tidak cocok',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/profile/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal memperbarui password',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Password akun berhasil diperbarui.',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadAvatar() {
    if (!selectedAvatarFile) return;
    setUploadingAvatar(true);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append('file', selectedAvatarFile);
      formData.append('folder', 'avatars');

      const uploadRes = await fetch('/api/media/upload', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });

      const uploadData = (await uploadRes.json()) as {
        media?: { publicUrl: string };
        message?: string;
      };

      if (!uploadRes.ok || !uploadData.media) {
        setFeedback({
          type: 'error',
          text: uploadData.message ?? 'Gagal mengunggah foto profil',
        });
        return;
      }

      const newUrl = uploadData.media.publicUrl;
      setAvatarUrl(newUrl);

      await fetch('/api/profile/biodata', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          full_name: fullName.trim() || 'Adam Arfa Sidqi',
          nickname: nickname.trim() || 'Adam',
          birth_date: birthDate.trim() || '2003-05-14',
          prodi: prodi.trim() || 'S1 Teknik Telekomunikasi',
          angkatan: angkatan.trim() || '2022',
          whatsapp_number: whatsappNumber.trim() || '081288990011',
          instagram: instagram.trim() || '@adamarfa',
          avatar_url: newUrl,
        }),
      });

      setAvatarModalOpen(false);
      setSelectedAvatarFile(null);
      setFeedback({
        type: 'success',
        text: 'Foto profil (.webp) berhasil diperbarui.',
      });
      await refreshAuth();
    } finally {
      setUploadingAvatar(false);
    }
  }

  const displayNim = user?.nim ?? '1101210001';
  const displayJabatan = user?.jabatan.name ?? 'Koordinator Lab';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Profil Saya &amp; Keamanan Akun
        </h1>

        {activeTab === 'biodata' ? (
          <button
            type="submit"
            form="profil-biodata-form"
            disabled={saving}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
          </button>
        ) : null}
      </div>

      <UnderlineTabs
        tabs={PROFILE_TABS}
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

      {activeTab === 'biodata' ? (
        /* 03-A: 2-Column Layout */
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Summary Card */}
          <aside className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-5 lg:col-span-4">
            <div>
              <div className="flex flex-col items-center text-center">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-[#112A26] text-[22px] font-bold text-white">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt="Avatar Asisten"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span>{getInitials(fullName || nickname || 'AA')}</span>
                  )}
                </div>

                <h2 className="mt-3 text-[16px] font-bold text-[#111827]">
                  {fullName || 'Asisten Mobcomm'}
                </h2>

                <span className="mt-1.5 rounded-full bg-[#EFF6FF] px-3 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                  {displayJabatan}
                </span>
              </div>

              <div className="mt-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280]">
                      <Hash className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <div className="text-[12px] font-semibold text-[#111827]">
                        NIM Mahasiswa
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        Identitas login utama
                      </div>
                    </div>
                  </div>
                  <span className="text-[12px] font-bold text-[#111827]">
                    {displayNim}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280]">
                      <GraduationCap className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <div className="text-[12px] font-semibold text-[#111827]">
                        Prodi &amp; Angkatan
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        Fakultas Teknik Elektro
                      </div>
                    </div>
                  </div>
                  <span className="text-[12px] font-bold text-[#111827]">
                    {angkatan || '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#15803D]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <div className="text-[12px] font-semibold text-[#111827]">
                        Status Keanggotaan
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        Periode 2025 / 2026
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#15803D]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                    <span>{user?.status ?? 'Aktif'}</span>
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAECF0] bg-[#F8F9FA] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <div className="text-[12px] font-semibold text-[#111827]">
                        Keamanan Sesi
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        HttpOnly Cookie JWT
                      </div>
                    </div>
                  </div>
                  <span className="text-[12px] font-medium text-[#4B5563]">
                    Terenkripsi
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setAvatarModalOpen(true)}
              className="mt-5 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
            >
              <Camera className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Ubah Foto Profil</span>
            </button>
          </aside>

          {/* Right Form Card */}
          <form
            id="profil-biodata-form"
            onSubmit={handleSaveBiodata}
            className="flex flex-col gap-4 rounded-xl border border-[#E5E7EB] bg-white p-5 lg:col-span-8"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Informasi Biodata Asisten
              </h2>
              <span className="text-[11px] text-[#6B7280]">
                Terakhir diperbarui
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-fullname"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Nama Lengkap *
              </label>
              <div className="relative flex items-center">
                <User className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  id="prof-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-3.5 pl-9 text-[13px] text-[#111827]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-nickname"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Nama Panggilan *
              </label>
              <div className="relative flex items-center">
                <User className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  id="prof-nickname"
                  type="text"
                  required
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-3.5 pl-9 text-[13px] text-[#111827]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] font-semibold text-[#111827]">
                Jabatan di Lab *
              </label>
              <div className="relative flex items-center">
                <Briefcase className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  type="text"
                  readOnly
                  value={displayJabatan}
                  className="h-10 w-full rounded-[10px] border border-[#E5E7EB] bg-[#F8F9FA] pr-3.5 pl-9 text-[13px] text-[#6B7280]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-wa"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Nomor WA Aktif *
              </label>
              <div className="relative flex items-center">
                <Phone className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  id="prof-wa"
                  type="text"
                  required
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-3.5 pl-9 text-[13px] text-[#111827]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-ig"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Instagram Aktif *
              </label>
              <div className="relative flex items-center">
                <AtSign className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  id="prof-ig"
                  type="text"
                  required
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-3.5 pl-9 text-[13px] text-[#111827]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-prodi"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Program Studi *
              </label>
              <div className="relative flex items-center">
                <GraduationCap className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  id="prof-prodi"
                  type="text"
                  required
                  value={prodi}
                  onChange={(e) => setProdi(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-3.5 pl-9 text-[13px] text-[#111827]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-angkatan"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Angkatan *
              </label>
              <input
                id="prof-angkatan"
                type="text"
                required
                value={angkatan}
                onChange={(e) => setAngkatan(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-birthdate"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Tanggal Lahir *
              </label>
              <div className="relative flex items-center">
                <Calendar className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  id="prof-birthdate"
                  type="date"
                  required
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-3.5 pl-9 text-[13px] text-[#111827]"
                />
              </div>
            </div>
          </form>
        </div>
      ) : (
        /* 03-B Tab Keamanan & Password */
        <form
          onSubmit={handleUpdatePassword}
          className="rounded-xl border border-[#E5E7EB] bg-white p-6"
        >
          <div className="max-w-[460px] space-y-4">
            <h2 className="text-[15px] font-bold text-[#111827]">
              Keamanan &amp; Ubah Password
            </h2>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-curr-pass"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Password Saat Ini
              </label>
              <input
                id="prof-curr-pass"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Masukkan password saat ini"
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-new-pass"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Password Baru (!= NIM)
              </label>
              <input
                id="prof-new-pass"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prof-confirm-pass"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Konfirmasi Password Baru
              </label>
              <input
                id="prof-confirm-pass"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi password baru"
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <p className="text-[12px] text-[#6B7280]">
              Perubahan password akan menjaga sesi cookie HttpOnly tetap
              tervalidasi.
            </p>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" strokeWidth={1.75} />
              <span>
                {saving ? 'Memperbarui...' : 'Update Password & Sesi'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* 15AC Modal Ubah Foto Profil */}
      <SoftModal
        open={avatarModalOpen}
        title="Ubah Foto Profil"
        subtitle="Konversi otomatis ke WebP"
        icon={<Camera className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setAvatarModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setAvatarModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={!selectedAvatarFile || uploadingAvatar}
              onClick={() => void handleUploadAvatar()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {uploadingAvatar ? 'Mengunggah...' : 'Simpan Foto'}
            </button>
          </>
        }
      >
        <Dropzone
          id="avatar-file-input"
          accept="image/*"
          title="Pilih atau seret foto profil Anda"
          subtitle="Format PNG / JPG / WebP"
          selectedFileName={selectedAvatarFile?.name ?? null}
          onFileSelect={setSelectedAvatarFile}
        />
      </SoftModal>
    </div>
  );
}
