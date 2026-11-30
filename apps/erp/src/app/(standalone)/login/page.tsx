'use client';

import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  ShieldQuestion,
  User,
} from 'lucide-react';
import {
  useRouter,
} from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  useAuth,
  type AuthBootstrapData,
} from '@/components/providers/auth-provider';
import { SoftModal } from '@/components/ui/soft-modal';
import { prefetchUrl } from '@/lib/realtime-cache';

export default function LoginPage() {
  const router = useRouter();
  const { hydrateAuth, refreshAuth } = useAuth();
  const [nim, setNim] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 15A Modal Lupa Password
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [resetStatus, setResetStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ nim: nim.trim(), password }),
      });

      const data = (await res.json()) as Partial<AuthBootstrapData> & {
        message?: string;
        onboarding_required?: boolean;
      };

      if (!res.ok) {
        setErrorMessage(data.message ?? 'NIM atau password salah');
        return;
      }

      if (data.user) {
        hydrateAuth(data as AuthBootstrapData);
        void refreshAuth({ silent: true });
      } else {
        await refreshAuth();
      }
      void prefetchUrl('/api/dashboard?range=MONTH');

      if (data.onboarding_required) {
        router.push('/lengkapi-akun');
      } else {
        router.push('/');
      }
    } catch {
      setErrorMessage('Gagal menghubungi server autentikasi');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestReset() {
    setResetStatus(null);
    const targetNim = nim.trim();

    if (!targetNim || targetNim.length < 4) {
      setResetStatus({
        type: 'error',
        text: 'Masukkan NIM Anda pada kolom login terlebih dahulu agar sistem dapat mendeteksi akun.',
      });
      return;
    }

    if (resetReason.trim().length < 5) {
      setResetStatus({
        type: 'error',
        text: 'Alasan reset password minimal 5 karakter',
      });
      return;
    }

    setResetSubmitting(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nim: targetNim,
          reason: resetReason.trim(),
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setResetStatus({
          type: 'error',
          text: data.message ?? 'Gagal mengajukan reset password',
        });
        return;
      }

      setResetStatus({
        type: 'success',
        text: 'Pengajuan reset password berhasil dikirim ke Koordinator Lab.',
      });
      setResetReason('');
    } catch {
      setResetStatus({
        type: 'error',
        text: 'Gagal menghubungi server',
      });
    } finally {
      setResetSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#ECEEF2] p-3 sm:p-6">
      <div className="grid w-full max-w-[1160px] overflow-hidden rounded-[22px] bg-[#1E242B] p-2 shadow-2xl lg:min-h-[680px] lg:grid-cols-12">
        {/* Left Hero Panel */}
        <section
          aria-label="Informasi ERP Mobcomm"
          className="relative hidden flex-col items-center justify-center overflow-hidden rounded-[16px] bg-[#0D1318] p-10 text-center lg:col-span-5 lg:flex"
        >
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 82% 16%, rgba(16, 185, 129, 0.16) 0%, rgba(37, 99, 235, 0.14) 38%, transparent 72%)',
            }}
          />
          <div className="relative flex max-w-[300px] flex-col items-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/5 shadow-inner">
              <img
                src="/assets/logo-mobcomm.png"
                alt="Logo Mobcomm"
                className="h-8 w-8 object-contain"
              />
            </div>

            <h2 className="mt-6 text-[22px] leading-snug font-bold tracking-tight text-white">
              One Platform to Streamline All Lab Operations
            </h2>

            <p className="mt-3 text-[13px] leading-relaxed text-[#9CA3AF]">
              Kelola data asisten, kas lab, program kerja, dan portal publik
              dalam satu ruang kerja terpadu.
            </p>

            <div className="mt-7 flex items-center gap-1.5" aria-hidden="true">
              <span className="h-1.5 w-5 rounded-full bg-white" />
              <span className="h-1.5 w-1.5 rounded-full bg-white/30" />
              <span className="h-1.5 w-1.5 rounded-full bg-white/30" />
            </div>
          </div>
        </section>

        {/* Right Form Panel */}
        <section className="flex flex-col justify-between rounded-[16px] bg-white p-6 sm:p-9 lg:col-span-7">
          {/* Top Brand Bar */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/logo-mobcomm.png"
                alt="Logo Mobcomm"
                className="h-6 w-auto object-contain"
              />
              <span className="text-[14px] font-bold text-[#111827]">
                ERP Mobcomm
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden text-[12px] text-[#6B7280] sm:inline">
                Need access?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setResetStatus(null);
                    setResetModalOpen(true);
                  }}
                  className="font-medium text-[#111827] underline underline-offset-2 hover:text-[#2563EB]"
                >
                  Contact Admin
                </button>
              </span>
              <img
                src="/assets/logo-telkom-university.png"
                alt="Logo Telkom University"
                className="h-6 w-auto object-contain"
              />
            </div>
          </div>

          {/* Center Form */}
          <div className="mx-auto my-10 w-full max-w-[360px]">
            <div className="text-center">
              <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
                Welcome back to Mobcomm!
              </h1>
              <p className="mt-1.5 text-[13px] text-[#6B7280]">
                Masukkan NIM dan password Anda untuk masuk ke portal
              </p>
            </div>

            <form onSubmit={handleLogin} className="mt-7 flex flex-col gap-4">
              {errorMessage ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[13px] font-medium text-[#DC2626]"
                >
                  {errorMessage}
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="login-nim"
                  className="text-[12px] font-semibold text-[#374151]"
                >
                  NIM
                </label>
                <div className="relative flex items-center">
                  <User
                    className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]"
                    strokeWidth={1.75}
                  />
                  <input
                    id="login-nim"
                    type="text"
                    required
                    autoComplete="username"
                    value={nim}
                    onChange={(e) => setNim(e.target.value)}
                    placeholder="Contoh: 1101210042"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-3.5 pl-9 text-[13px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="login-password"
                  className="text-[12px] font-semibold text-[#374151]"
                >
                  Password
                </label>
                <div className="relative flex items-center">
                  <Lock
                    className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]"
                    strokeWidth={1.75}
                  />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white pr-10 pl-9 text-[13px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? 'Sembunyikan password' : 'Lihat password'
                    }
                    className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] hover:text-[#111827]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <Eye className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-[10px] bg-[#1E242B] text-[13px] font-semibold text-white transition-colors hover:bg-[#111827] disabled:opacity-50"
              >
                <span>{submitting ? 'Memproses...' : 'Sign In'}</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
              </button>

              <div className="mt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setResetStatus(null);
                    setResetModalOpen(true);
                  }}
                  className="text-[12px] font-medium text-[#4B5563] underline underline-offset-2 hover:text-[#111827]"
                >
                  Forgot password?
                </button>
              </div>
            </form>
          </div>

          {/* Bottom Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
            <span>© 2026 Mobile Comm Lab — Telkom University</span>
            <div className="flex items-center gap-4">
              <span>Kebijakan Privasi</span>
              <span>Bantuan Lab</span>
            </div>
          </div>
        </section>
      </div>

      {/* 15A Modal Ajukan Reset Password (ADR-009 §3: hanya alasan reset, NIM otomatis) */}
      <SoftModal
        open={resetModalOpen}
        title="Ajukan Reset Password"
        subtitle={
          nim.trim()
            ? `NIM ${nim.trim()} terdeteksi otomatis · Masuk /reset-password`
            : 'NIM terdeteksi otomatis · Masuk /reset-password'
        }
        icon={<ShieldQuestion className="h-5 w-5" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setResetModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setResetModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151] hover:bg-[#F8F9FA]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={resetSubmitting}
              onClick={() => void handleRequestReset()}
              className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              <span>
                {resetSubmitting ? 'Mengirim...' : 'Kirim Pengajuan'}
              </span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </>
        }
      >
        {resetStatus ? (
          <div
            className={`rounded-lg px-3.5 py-2.5 text-[13px] font-medium ${
              resetStatus.type === 'success'
                ? 'bg-[#ECFDF5] text-[#15803D]'
                : 'bg-[#FEF2F2] text-[#DC2626]'
            }`}
          >
            {resetStatus.text}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="reset-reason"
            className="text-[13px] font-medium text-[#111827]"
          >
            Alasan Reset Password *
          </label>
          <textarea
            id="reset-reason"
            rows={4}
            value={resetReason}
            onChange={(e) => setResetReason(e.target.value)}
            placeholder="Lupa password setelah ganti perangkat laptop baru. Mohon bantuan ACC Koor / Wakoor / Admin."
            className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
          />
        </div>
      </SoftModal>
    </main>
  );
}
