'use client';

import { KeyRound, UserCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';

const ONBOARDING_TABS: readonly UnderlineTabItem[] = [
  { id: 'data-diri', label: 'Data diri' },
  { id: 'kontak', label: 'Kontak' },
  { id: 'password', label: 'Ubah Password' },
];

const PRODI_OPTIONS = [
  'S1 Teknik Telekomunikasi',
  'S1 Teknik Elektro',
  'S1 Teknik Komputer',
  'S1 Informatika',
  'S1 Sistem Informasi',
  'S1 Teknik Fisika',
] as const;

const ANGKATAN_OPTIONS = [
  '2021',
  '2022',
  '2023',
  '2024',
  '2025',
  '2026',
] as const;

export default function LengkapiAkunPage() {
  const router = useRouter();
  const { user, passwordChangeOnly, refreshAuth, logout } = useAuth();
  const isPasswordResetOnly =
    passwordChangeOnly ||
    Boolean(user?.profile_completed && user?.must_change_password);

  const [activeTab, setActiveTab] = useState<string>('data-diri');
  const [fullName, setFullName] = useState('');
  const [nickname, setNickname] = useState('');
  const [assistantCode, setAssistantCode] = useState('');
  const [prodi, setProdi] = useState<string>(PRODI_OPTIONS[0]);
  const [angkatan, setAngkatan] = useState<string>('2023');
  const [birthDate, setBirthDate] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [instagram, setInstagram] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user) {
      if (user.full_name) setFullName(user.full_name);
      if (user.nickname) setNickname(user.nickname);
      if (user.assistant_code) setAssistantCode(user.assistant_code.toUpperCase());
      if (user.prodi) setProdi(user.prodi);
      if (user.angkatan) setAngkatan(user.angkatan);
      if (user.birth_date) setBirthDate(user.birth_date);
      if (user.whatsapp_number) setWhatsappNumber(user.whatsapp_number);
      if (user.instagram) setInstagram(user.instagram);
    }
  }, [user]);

  const displayNim = user?.nim ?? '1101210112';
  const displayJabatan = user?.jabatan.name ?? 'Staff Divisi';

  function handleNextFromDataDiri(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    if (
      !fullName.trim() ||
      !nickname.trim() ||
      !prodi.trim() ||
      !angkatan.trim() ||
      !birthDate.trim()
    ) {
      setErrorMessage('Mohon lengkapi seluruh kolom Data diri');
      return;
    }
    if (/\s/.test(assistantCode) || assistantCode.length !== 3) {
      setErrorMessage('Kode asisten wajib tepat 3 karakter tanpa spasi');
      return;
    }
    setActiveTab('kontak');
  }

  function handleNextFromKontak(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    if (!whatsappNumber.trim() || !instagram.trim()) {
      setErrorMessage('Mohon lengkapi Nomor WA aktif dan Instagram aktif');
      return;
    }
    setActiveTab('password');
  }

  async function handleSubmitPasswordReset(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    if (newPassword.length < 6) {
      setErrorMessage('Password baru minimal 6 karakter');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Konfirmasi password tidak cocok');
      return;
    }

    if (newPassword === displayNim) {
      setErrorMessage('Password baru tidak boleh sama dengan NIM');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/complete-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setErrorMessage(data.message ?? 'Gagal memperbarui password akun');
        return;
      }

      await refreshAuth();
      router.push('/');
    } catch {
      setErrorMessage('Gagal menghubungi server');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitOnboarding(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    if (
      !fullName.trim() ||
      !nickname.trim() ||
      !prodi.trim() ||
      !angkatan.trim() ||
      !birthDate.trim()
    ) {
      setActiveTab('data-diri');
      setErrorMessage('Mohon lengkapi seluruh kolom Data diri');
      return;
    }

    if (/\s/.test(assistantCode) || assistantCode.length !== 3) {
      setActiveTab('data-diri');
      setErrorMessage('Kode asisten wajib tepat 3 karakter tanpa spasi');
      return;
    }

    if (!whatsappNumber.trim() || !instagram.trim()) {
      setActiveTab('kontak');
      setErrorMessage('Mohon lengkapi Nomor WA aktif dan Instagram aktif');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Konfirmasi password tidak cocok');
      return;
    }

    if (newPassword === displayNim) {
      setErrorMessage('Password baru tidak boleh sama dengan NIM');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/complete-onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          full_name: fullName.trim(),
          nickname: nickname.trim(),
          assistant_code: assistantCode.toUpperCase(),
          prodi: prodi.trim(),
          angkatan: angkatan.trim(),
          birth_date: birthDate.trim(),
          whatsapp_number: whatsappNumber.trim(),
          instagram: instagram.trim(),
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setErrorMessage(data.message ?? 'Gagal menyimpan data onboarding');
        return;
      }

      await refreshAuth();
      router.push('/');
    } catch {
      setErrorMessage('Gagal menghubungi server');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F5F6]">
      {/* Onboarding Topbar (02A-02C) */}
      <header className="flex h-[56px] shrink-0 items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/assets/logo-mobcomm.png"
            alt="Logo Mobcomm"
            className="h-6 w-auto shrink-0 object-contain sm:h-7"
          />
          <span className="text-[13px] text-[#D1D5DB]">/</span>
          <div className="flex h-8 min-w-0 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#111827] shadow-2xs">
            <span className="truncate">
              NIM {displayNim} · {displayJabatan}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => void logout()}
            className="flex h-8 items-center justify-center rounded-full border border-[#E5E7EB] bg-white px-3.5 text-[12px] font-medium text-[#374151] shadow-2xs hover:bg-[#F8F9FA]"
          >
            Sign Out
          </button>
          <img
            src="/assets/logo-telkom-university.png"
            alt="Logo Telkom University"
            className="h-6 w-auto shrink-0 object-contain sm:h-7"
          />
        </div>
      </header>

      <main className="flex-1 px-3 pb-6 sm:px-6">
        <div className="relative mx-auto min-h-[calc(100vh-80px)] w-full max-w-[1200px] overflow-hidden rounded-[16px] border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {/* SM_Grad Soft Header */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[148px]"
            style={{
              background:
                'linear-gradient(180deg, #E6E9F8 0%, #EFF1FB 40%, #FAFBFD 75%, #FFFFFF 100%)',
            }}
          />

          <div className="relative mx-auto w-full max-w-[560px] px-5 py-8 sm:px-6 sm:py-10">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#BFDBFE]/80 bg-[#DBEAFE]/70 text-[#2563EB]">
                {isPasswordResetOnly ? (
                  <KeyRound className="h-5 w-5" strokeWidth={1.75} />
                ) : (
                  <UserCheck className="h-5 w-5" strokeWidth={1.75} />
                )}
              </div>
              <div>
                <h1 className="text-[20px] font-bold tracking-tight text-[#111827]">
                  {isPasswordResetOnly
                    ? 'Perbarui Password Akun'
                    : 'Lengkapi Akun'}
                </h1>
                <p className="text-[13px] text-[#6B7280]">
                  {isPasswordResetOnly
                    ? 'Anda masuk menggunakan password sementara hasil reset password. Buat password baru untuk melanjutkan ke portal.'
                    : 'Lengkapi data diri, kontak aktif, dan perbarui password akun Anda.'}
                </p>
              </div>
            </div>

            {!isPasswordResetOnly ? (
              <div className="mt-6">
                <UnderlineTabs
                  tabs={ONBOARDING_TABS}
                  activeTab={activeTab}
                  onTabChange={setActiveTab}
                />
              </div>
            ) : null}

            {errorMessage ? (
              <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[13px] font-medium text-[#DC2626]">
                {errorMessage}
              </div>
            ) : null}

            {isPasswordResetOnly ? (
              <form
                onSubmit={handleSubmitPasswordReset}
                className="mt-6 flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="reset-newpass"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Password baru *
                  </label>
                  <input
                    id="reset-newpass"
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter, tidak boleh sama dengan NIM"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="reset-confirmpass"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Konfirmasi *
                  </label>
                  <input
                    id="reset-confirmpass"
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="mt-2 flex justify-end border-t border-[#F3F4F6] pt-4">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex h-10 min-w-[160px] items-center justify-center rounded-[10px] bg-[#1E242B] px-6 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
                  >
                    {submitting ? 'Menyimpan...' : 'Simpan Password Baru'}
                  </button>
                </div>
              </form>
            ) : null}

            {!isPasswordResetOnly && activeTab === 'data-diri' ? (
              <form
                onSubmit={handleNextFromDataDiri}
                className="mt-5 flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <label className="text-[13px] font-medium text-[#111827]">
                    NIM
                  </label>
                  <div className="flex h-10 w-full items-center justify-between rounded-[10px] border border-[#E5E7EB] bg-[#F8F9FA] px-3.5 text-[13px] text-[#6B7280]">
                    <span>{displayNim}</span>
                    <span className="text-[11px] font-medium text-[#9CA3AF]">
                      Read-Only
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[13px] font-medium text-[#111827]">
                    Jabatan
                  </label>
                  <div className="flex h-10 w-full items-center justify-between rounded-[10px] border border-[#E5E7EB] bg-[#F8F9FA] px-3.5 text-[13px] text-[#6B7280]">
                    <span>{displayJabatan}</span>
                    <span className="text-[11px] font-medium text-[#9CA3AF]">
                      Read-Only
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-fullname"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Nama Lengkap *
                  </label>
                  <input
                    id="onb-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Masukkan nama lengkap sesuai KTM"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-nickname"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Nama Panggilan *
                  </label>
                  <input
                    id="onb-nickname"
                    type="text"
                    required
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Masukkan nama panggilan"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-assistant-code"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Kode Asisten *
                  </label>
                  <input
                    id="onb-assistant-code"
                    type="text"
                    required
                    minLength={3}
                    maxLength={3}
                    value={assistantCode}
                    onChange={(e) =>
                      setAssistantCode(
                        e.target.value.replace(/\s+/g, '').toUpperCase().slice(0, 3)
                      )
                    }
                    placeholder="3 karakter tanpa spasi (misal: ADM)"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] font-medium tracking-wider text-[#111827] uppercase focus:border-[#2563EB] focus:outline-none"
                  />
                  <span className="text-[11px] text-[#6B7280]">
                    Wajib 3 karakter tanpa spasi, otomatis disimpan dalam huruf kapital.
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-prodi"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Program Studi *
                  </label>
                  <select
                    id="onb-prodi"
                    required
                    value={prodi}
                    onChange={(e) => setProdi(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  >
                    {PRODI_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-angkatan"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Angkatan *
                  </label>
                  <select
                    id="onb-angkatan"
                    required
                    value={angkatan}
                    onChange={(e) => setAngkatan(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  >
                    {ANGKATAN_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-birthdate"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Tanggal Lahir *
                  </label>
                  <input
                    id="onb-birthdate"
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="mt-2 flex justify-end border-t border-[#F3F4F6] pt-4">
                  <button
                    type="submit"
                    className="flex h-10 min-w-[120px] items-center justify-center rounded-[10px] bg-[#1E242B] px-6 text-[13px] font-semibold text-white hover:bg-[#111827]"
                  >
                    Lanjut
                  </button>
                </div>
              </form>
            ) : null}

            {!isPasswordResetOnly && activeTab === 'kontak' ? (
              <form
                onSubmit={handleNextFromKontak}
                className="mt-5 flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-wa"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Nomor WA aktif *
                  </label>
                  <input
                    id="onb-wa"
                    type="text"
                    required
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    placeholder="Contoh: 081234567890"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-ig"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Instagram Aktif *
                  </label>
                  <input
                    id="onb-ig"
                    type="text"
                    required
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                    placeholder="Contoh: @username"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="mt-2 flex justify-end border-t border-[#F3F4F6] pt-4">
                  <button
                    type="submit"
                    className="flex h-10 min-w-[120px] items-center justify-center rounded-[10px] bg-[#1E242B] px-6 text-[13px] font-semibold text-white hover:bg-[#111827]"
                  >
                    Lanjut
                  </button>
                </div>
              </form>
            ) : null}

            {!isPasswordResetOnly && activeTab === 'password' ? (
              <form
                onSubmit={handleSubmitOnboarding}
                className="mt-5 flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-newpass"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Password baru *
                  </label>
                  <input
                    id="onb-newpass"
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter, tidak boleh sama dengan NIM"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onb-confirmpass"
                    className="text-[13px] font-medium text-[#111827]"
                  >
                    Konfirmasi *
                  </label>
                  <input
                    id="onb-confirmpass"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="mt-2 flex justify-end border-t border-[#F3F4F6] pt-4">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex h-10 min-w-[120px] items-center justify-center rounded-[10px] bg-[#1E242B] px-6 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
                  >
                    {submitting ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}
