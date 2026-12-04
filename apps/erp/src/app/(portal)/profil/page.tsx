'use client';

import type {
  McpTokenDto,
  NotificationPreferenceItemDto,
  ProkerRole,
} from '@mobcomm/shared';
import {
  AtSign,
  Bell,
  Bot,
  Briefcase,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  GraduationCap,
  Hash,
  KeyRound,
  Lock,
  Phone,
  Plus,
  Send,
  ShieldCheck,
  Tag,
  Trash2,
  User,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { getInitials } from '@/components/ui/avatar-stack';
import { Dropzone } from '@/components/ui/dropzone';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';
import {
  getBrowserPushSupportStatus,
  getCurrentBrowserPushSubscription,
  subscribeBrowserWebPush,
  unsubscribeBrowserWebPush,
  type BrowserPushSupportStatus,
} from '@/lib/web-push-client';

const BASE_PROFILE_TABS: readonly UnderlineTabItem[] = [
  { id: 'biodata', label: 'Biodata Asisten' },
  { id: 'keamanan', label: 'Keamanan & Password' },
  { id: 'notifikasi', label: 'Notifikasi' },
];

const MODULE_LABELS: Record<string, string> = {
  proker: 'Program Kerja & Kanban',
  finance: 'Keuangan & Kas Asisten',
  reset_password: 'Reset Password',
  calendar: 'Kalender Lab',
  news: 'Berita Internal',
  account: 'Akun & Keamanan',
};

function formatDateTime(value: string | Date | null): string {
  if (!value) return 'Belum pernah dipakai';
  return new Date(value).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function ProfilSayaPage() {
  const { user, permissions, refreshAuth } = useAuth();
  const canUseMcp = permissions['mcp.access'] === 'ALLOWED';
  const profileTabs = useMemo<readonly UnderlineTabItem[]>(
    () =>
      canUseMcp
        ? [...BASE_PROFILE_TABS, { id: 'mcp', label: 'Koneksi MCP' }]
        : BASE_PROFILE_TABS,
    [canUseMcp]
  );
  const [activeTab, setActiveTab] = useState<string>('biodata');

  const [fullName, setFullName] = useState('');
  const [nickname, setNickname] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [prodi, setProdi] = useState('');
  const [angkatan, setAngkatan] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [instagram, setInstagram] = useState('');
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

  // Koneksi AI (MCP) state
  const [mcpEndpointUrl, setMcpEndpointUrl] = useState('/mcp');
  const [createMcpModalOpen, setCreateMcpModalOpen] = useState(false);
  const [mcpTokenLabel, setMcpTokenLabel] = useState('');
  const [creatingMcpToken, setCreatingMcpToken] = useState(false);
  const [revealedRawToken, setRevealedRawToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'url' | 'token' | null>(null);
  const [revokingMcpToken, setRevokingMcpToken] = useState<McpTokenDto | null>(
    null
  );
  const [revokingMcpSubmitting, setRevokingMcpSubmitting] = useState(false);

  const {
    data: mcpTokensData,
    isLoading: mcpTokensLoading,
    refresh: refreshMcpTokens,
  } = useRealtimeQuery<{ tokens: McpTokenDto[] }>(
    canUseMcp && activeTab === 'mcp' ? '/api/profile/mcp-tokens' : null,
    {
      topics: ['profile', 'settings'],
      staleTimeMs: 4000,
    }
  );
  const mcpTokens = mcpTokensData?.tokens ?? [];

  // Notifikasi & Web Push state
  const [pushSupport, setPushSupport] =
    useState<BrowserPushSupportStatus>('unsupported');
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushActionBusy, setPushActionBusy] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [savingPrefKey, setSavingPrefKey] = useState<string | null>(null);

  const {
    data: notifPrefsData,
    isLoading: notifPrefsLoading,
    refresh: refreshNotifPrefs,
  } = useRealtimeQuery<{
    can_manage_self: boolean;
    proker_roles: ProkerRole[];
    items: NotificationPreferenceItemDto[];
  }>(activeTab === 'notifikasi' ? '/api/notifications/preferences' : null, {
    topics: ['notifications', 'settings'],
    staleTimeMs: 4000,
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setMcpEndpointUrl(`${window.location.origin}/mcp`);
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (
        tabParam === 'notifikasi' ||
        tabParam === 'keamanan' ||
        tabParam === 'biodata' ||
        (tabParam === 'mcp' && canUseMcp)
      ) {
        setActiveTab(tabParam);
      }
      setPushSupport(getBrowserPushSupportStatus());
      void getCurrentBrowserPushSubscription().then((sub) => {
        setPushSubscribed(Boolean(sub));
      });
    }
  }, [canUseMcp]);

  useEffect(() => {
    if (activeTab === 'mcp' && !canUseMcp) {
      setActiveTab('biodata');
    }
  }, [activeTab, canUseMcp]);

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

      const patchRes = await fetch('/api/profile/avatar', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          avatar_url: newUrl,
        }),
      });

      const patchData = (await patchRes.json().catch(() => null)) as {
        message?: string;
      } | null;

      if (!patchRes.ok) {
        setFeedback({
          type: 'error',
          text: patchData?.message ?? 'Gagal menyimpan foto profil',
        });
        return;
      }

      setAvatarUrl(newUrl);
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

  async function handleCopyText(text: string, key: 'url' | 'token') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menyalin ke clipboard browser.',
      });
    }
  }

  async function handleCreateMcpToken(e: FormEvent) {
    e.preventDefault();
    if (!mcpTokenLabel.trim()) return;
    setCreatingMcpToken(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/profile/mcp-tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: mcpTokenLabel.trim() }),
      });
      const data = (await res.json().catch(() => null)) as {
        raw_token?: string;
        message?: string;
      } | null;
      if (!res.ok || !data?.raw_token) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal membuat token MCP pribadi',
        });
        return;
      }
      setRevealedRawToken(data.raw_token);
      setMcpTokenLabel('');
      invalidateTopics(['profile', 'settings']);
      await refreshMcpTokens();
    } finally {
      setCreatingMcpToken(false);
    }
  }

  async function handleRevokeMcpToken() {
    if (!revokingMcpToken) return;
    setRevokingMcpSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/profile/mcp-tokens/${revokingMcpToken.id}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      );
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal mencabut token MCP',
        });
        return;
      }
      setRevokingMcpToken(null);
      setFeedback({
        type: 'success',
        text: 'Token MCP berhasil dicabut dan langsung tidak berlaku.',
      });
      invalidateTopics(['profile', 'settings']);
      await refreshMcpTokens();
    } finally {
      setRevokingMcpSubmitting(false);
    }
  }

  async function handleToggleBrowserPush() {
    setPushActionBusy(true);
    setFeedback(null);
    try {
      if (pushSubscribed) {
        await unsubscribeBrowserWebPush();
        setPushSubscribed(false);
        setFeedback({
          type: 'success',
          text: 'Web Push pada perangkat ini berhasil dinonaktifkan.',
        });
      } else {
        await subscribeBrowserWebPush();
        setPushSubscribed(true);
        setFeedback({
          type: 'success',
          text: 'Web Push berhasil diaktifkan untuk perangkat ini.',
        });
      }
      await refreshNotifPrefs();
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mengubah status Web Push browser',
      });
    } finally {
      setPushActionBusy(false);
    }
  }

  async function handleSendTestPush() {
    setTestingPush(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/notifications/push/test', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json().catch(() => null)) as {
        sent?: number;
        failed?: number;
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal mengirim tes Web Push',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Tes Web Push terkirim ke ${data?.sent ?? 0} perangkat aktif.`,
      });
    } finally {
      setTestingPush(false);
    }
  }

  async function handleUpdatePreference(
    item: NotificationPreferenceItemDto,
    field: 'in_app_enabled' | 'push_enabled',
    nextValue: boolean
  ) {
    setSavingPrefKey(`${item.event_key}:${field}`);
    setFeedback(null);
    try {
      const res = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferences: [
            {
              event_key: item.event_key,
              in_app_enabled:
                field === 'in_app_enabled' ? nextValue : item.in_app_enabled,
              push_enabled:
                field === 'push_enabled' ? nextValue : item.push_enabled,
            },
          ],
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menyimpan preferensi notifikasi',
        });
        return;
      }
      await refreshNotifPrefs();
    } finally {
      setSavingPrefKey(null);
    }
  }

  const displayNim = user?.nim ?? '—';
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
        ) : activeTab === 'mcp' && canUseMcp ? (
          <button
            type="button"
            onClick={() => {
              setMcpTokenLabel('');
              setRevealedRawToken(null);
              setCreateMcpModalOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Buat Token MCP</span>
          </button>
        ) : null}
      </div>

      <UnderlineTabs
        tabs={profileTabs}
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
                      <Tag className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <div className="text-[12px] font-semibold text-[#111827]">
                        Kode Asisten
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        Inisial 3 karakter asisten
                      </div>
                    </div>
                  </div>
                  <span className="text-[12px] font-bold tracking-wider text-[#111827]">
                    {user?.assistant_code ?? '—'}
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
              <label
                htmlFor="prof-assistant-code"
                className="text-[12px] font-semibold text-[#111827]"
              >
                Kode Asisten
              </label>
              <div className="relative flex items-center">
                <Tag className="pointer-events-none absolute left-3 h-4 w-4 text-[#9CA3AF]" />
                <input
                  id="prof-assistant-code"
                  type="text"
                  readOnly
                  value={user?.assistant_code ?? '—'}
                  className="h-10 w-full rounded-[10px] border border-[#E5E7EB] bg-[#F8F9FA] pr-3.5 pl-9 text-[13px] font-medium tracking-wider text-[#6B7280]"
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
      ) : activeTab === 'keamanan' ? (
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
      ) : activeTab === 'mcp' && canUseMcp ? (
        /* Tab Koneksi AI (MCP) Per-Akun */
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-[#111827]">
                  Endpoint Remote MCP Connector
                </h2>
                <p className="mt-1 text-[12px] text-[#6B7280]">
                  Hubungkan Gemini, ChatGPT (GPT), Claude, Codex, atau
                  Antigravity ke akun ERP Anda ({displayJabatan}). Hak akses
                  data mengikuti izin jabatan &amp; kepanitiaan proker Anda.
                </p>
              </div>
              <span className="rounded-full bg-[#EFF6FF] px-3 py-1 text-[11px] font-semibold text-[#2563EB]">
                Read + Create Draft/Request
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-2">
              <code className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#111827]">
                {mcpEndpointUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyText(mcpEndpointUrl, 'url')}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D1D5DB] bg-white px-2.5 text-[11px] font-semibold text-[#374151] hover:bg-[#F3F4F6]"
              >
                <Copy className="h-3 w-3" />
                <span>{copiedKey === 'url' ? 'Tersalin' : 'Salin URL'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-bold text-[#111827]">
                Token MCP Pribadi Saya
              </h3>
              <span className="text-[12px] text-[#6B7280]">
                {mcpTokens.filter((t) => t.is_active).length} token aktif
              </span>
            </div>

            {mcpTokensLoading ? (
              <div className="py-8 text-center text-[13px] text-[#6B7280]">
                Memuat daftar token MCP...
              </div>
            ) : mcpTokens.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F8F9FA] px-4 py-8 text-center">
                <Bot className="mx-auto h-6 w-6 text-[#9CA3AF]" strokeWidth={1.6} />
                <div className="mt-2 text-[13px] font-semibold text-[#111827]">
                  Belum ada token MCP pribadi
                </div>
                <p className="mt-1 text-[12px] text-[#6B7280]">
                  Klik &ldquo;Buat Token MCP&rdquo; di kanan atas untuk membuat
                  Bearer Token klien AI Anda.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
                {mcpTokens.map((tok) => (
                  <div
                    key={tok.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-[#111827]">
                          {tok.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            tok.auth_type === 'oauth'
                              ? 'bg-[#EFF6FF] text-[#2563EB]'
                              : 'bg-[#F3F4F6] text-[#4B5563]'
                          }`}
                        >
                          {tok.auth_type === 'oauth' ? 'OAuth 2.1' : 'Personal'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            tok.is_active
                              ? 'bg-[#ECFDF5] text-[#15803D]'
                              : 'bg-[#F3F4F6] text-[#6B7280]'
                          }`}
                        >
                          {tok.is_active ? 'Aktif' : 'Dicabut'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#6B7280]">
                        Prefix: <code>{tok.token_prefix}...</code> · Terakhir
                        dipakai: {formatDateTime(tok.last_used_at)}
                      </div>
                    </div>

                    {tok.is_active ? (
                      <button
                        type="button"
                        onClick={() => setRevokingMcpToken(tok)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Revoke</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#9CA3AF]">
                        Dicabut {formatDateTime(tok.revoked_at)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Tab 4: Notifikasi & Web Push */}
      {activeTab === 'notifikasi' ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-xl">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#2563EB]" strokeWidth={1.75} />
                  <h2 className="text-[15px] font-bold text-[#111827]">
                    Web Push Notification (Perangkat Ini)
                  </h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      pushSubscribed
                        ? 'bg-[#ECFDF5] text-[#15803D]'
                        : 'bg-[#F3F4F6] text-[#4B5563]'
                    }`}
                  >
                    {pushSubscribed ? 'Aktif' : 'Belum Aktif'}
                  </span>
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-[#6B7280]">
                  Terima notifikasi langsung di perangkat Desktop atau Android
                  meskipun tab ERP Mobcomm sedang ditutup (100% gratis via
                  standar Web Push VAPID).
                </p>
                {pushSupport === 'ios-needs-pwa' ? (
                  <p className="mt-2 rounded-lg border border-[#FDE68A] bg-[#FEF3C7] px-3 py-2 text-[12px] text-[#92400E]">
                    Pengguna iPhone/iPad (iOS): klik tombol Bagikan lalu pilih{' '}
                    <strong>Add to Home Screen</strong> dan buka aplikasi dari
                    Home Screen agar Web Push aktif.
                  </p>
                ) : null}
                {pushSupport === 'unsupported' ? (
                  <p className="mt-2 text-[12px] text-[#B45309]">
                    Browser ini tidak mendukung Web Push API atau membutuhkan
                    koneksi HTTPS / localhost.
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    pushActionBusy || pushSupport !== 'supported'
                  }
                  onClick={() => void handleToggleBrowserPush()}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold transition-colors disabled:opacity-50 ${
                    pushSubscribed
                      ? 'border border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F8F9FA]'
                      : 'bg-[#1E242B] text-white hover:bg-[#111827]'
                  }`}
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>
                    {pushActionBusy
                      ? 'Memproses...'
                      : pushSubscribed
                        ? 'Nonaktifkan di Perangkat Ini'
                        : 'Aktifkan Web Push'}
                  </span>
                </button>
                {pushSubscribed ? (
                  <button
                    type="button"
                    disabled={testingPush}
                    onClick={() => void handleSendTestPush()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 text-[13px] font-semibold text-[#2563EB] hover:bg-[#DBEAFE] disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{testingPush ? 'Mengirim...' : 'Kirim Tes Push'}</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-[#111827]">
                  Filter Notifikasi Per Event
                </h2>
                <p className="mt-0.5 text-[12px] text-[#6B7280]">
                  Menampilkan jenis notifikasi yang relevan dengan Jabatan dan
                  kepanitiaan Proker Anda.
                </p>
              </div>
              {notifPrefsData && !notifPrefsData.can_manage_self ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#FDE68A] bg-[#FEF3C7] px-3 py-1.5 text-[12px] font-medium text-[#92400E]">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Pengaturan notifikasi dikunci oleh Admin</span>
                </span>
              ) : null}
            </div>

            {notifPrefsLoading && !notifPrefsData ? (
              <div className="py-10 text-center text-[13px] text-[#6B7280]">
                Memuat preferensi notifikasi...
              </div>
            ) : (
              <div className="mt-4 space-y-5">
                {Object.entries(
                  (notifPrefsData?.items ?? []).reduce<
                    Record<string, NotificationPreferenceItemDto[]>
                  >((acc, item) => {
                    const list = acc[item.module] ?? [];
                    list.push(item);
                    acc[item.module] = list;
                    return acc;
                  }, {})
                ).map(([moduleKey, modItems]) => (
                  <div
                    key={moduleKey}
                    className="overflow-hidden rounded-xl border border-[#EAECF0]"
                  >
                    <div className="border-b border-[#EAECF0] bg-[#F8F9FA] px-4 py-2.5 text-[12px] font-bold text-[#111827]">
                      {MODULE_LABELS[moduleKey] ?? moduleKey}
                    </div>
                    <div className="divide-y divide-[#EAECF0]">
                      {modItems.map((item) => {
                        const lockedByRbac = !(notifPrefsData?.can_manage_self ?? false);
                        const inAppDisabled =
                          lockedByRbac ||
                          !item.policy_in_app_allowed ||
                          savingPrefKey === `${item.event_key}:in_app_enabled`;
                        const pushDisabled =
                          lockedByRbac ||
                          !item.policy_push_allowed ||
                          savingPrefKey === `${item.event_key}:push_enabled`;

                        return (
                          <div
                            key={item.event_key}
                            className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[13px] font-semibold text-[#111827]">
                                  {item.label}
                                </span>
                                <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                                  {item.scope_type === 'PROKER_ROLE'
                                    ? 'Kepanitiaan Proker'
                                    : 'Kepengurusan'}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[12px] text-[#6B7280]">
                                {item.description}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-5">
                              <label className="flex items-center gap-2 text-[12px] font-medium text-[#374151]">
                                <input
                                  type="checkbox"
                                  checked={item.in_app_enabled}
                                  disabled={inAppDisabled}
                                  onChange={(e) =>
                                    void handleUpdatePreference(
                                      item,
                                      'in_app_enabled',
                                      e.target.checked
                                    )
                                  }
                                  className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB] disabled:cursor-not-allowed disabled:opacity-50"
                                />
                                <span>In-App</span>
                              </label>
                              <label className="flex items-center gap-2 text-[12px] font-medium text-[#374151]">
                                <input
                                  type="checkbox"
                                  checked={item.push_enabled}
                                  disabled={pushDisabled}
                                  onChange={(e) =>
                                    void handleUpdatePreference(
                                      item,
                                      'push_enabled',
                                      e.target.checked
                                    )
                                  }
                                  className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB] disabled:cursor-not-allowed disabled:opacity-50"
                                />
                                <span>Web Push</span>
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Modal Buat Token MCP Pribadi */}
      <SoftModal
        open={createMcpModalOpen}
        title={revealedRawToken ? 'Token MCP Berhasil Dibuat' : 'Buat Token MCP Pribadi'}
        subtitle="Bearer Token Koneksi AI Pribadi"
        icon={<Bot className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => {
          setCreateMcpModalOpen(false);
          setRevealedRawToken(null);
        }}
        footer={
          revealedRawToken ? (
            <button
              type="button"
              onClick={() => {
                setCreateMcpModalOpen(false);
                setRevealedRawToken(null);
              }}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827]"
            >
              Selesai
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setCreateMcpModalOpen(false)}
                className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
              >
                Batal
              </button>
              <button
                type="submit"
                form="create-mcp-token-form"
                disabled={creatingMcpToken || mcpTokenLabel.trim().length < 2}
                className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
              >
                {creatingMcpToken ? 'Membuat...' : 'Generate Token'}
              </button>
            </>
          )
        }
      >
        {revealedRawToken ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-[#FDE68A] bg-[#FEF3C7] px-3 py-2 text-[12px] text-[#92400E]">
              Simpan token ini sekarang. Demi keamanan, token lengkap hanya
              ditampilkan satu kali dan tidak bisa dilihat kembali setelah modal
              ini ditutup.
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-[#F8F9FA] px-3 py-2.5">
              <code className="min-w-0 flex-1 break-all text-[12px] font-semibold text-[#111827]">
                {revealedRawToken}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyText(revealedRawToken, 'token')}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-[#1E242B] px-3 text-[12px] font-semibold text-white hover:bg-[#111827]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedKey === 'token' ? 'Tersalin' : 'Salin'}</span>
              </button>
            </div>
          </div>
        ) : (
          <form
            id="create-mcp-token-form"
            onSubmit={handleCreateMcpToken}
            className="space-y-3"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="mcp-token-label"
                className="text-[13px] font-medium text-[#111827]"
              >
                Label Klien / Perangkat *
              </label>
              <input
                id="mcp-token-label"
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={mcpTokenLabel}
                onChange={(e) => setMcpTokenLabel(e.target.value)}
                placeholder="Contoh: Gemini Personal / Claude Desktop"
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>
          </form>
        )}
      </SoftModal>

      {/* Modal Konfirmasi Revoke Token Pribadi */}
      <SoftModal
        open={Boolean(revokingMcpToken)}
        title="Cabut Token MCP Pribadi?"
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setRevokingMcpToken(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRevokingMcpToken(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={revokingMcpSubmitting}
              onClick={() => void handleRevokeMcpToken()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-5 text-[13px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
            >
              {revokingMcpSubmitting ? 'Mencabut...' : 'Ya, Revoke Token'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Token <strong>{revokingMcpToken?.name}</strong> (
          <code>{revokingMcpToken?.token_prefix}...</code>) akan langsung
          dinonaktifkan dan klien AI tidak lagi dapat mengakses ERP menggunakan
          token ini.
        </p>
      </SoftModal>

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
