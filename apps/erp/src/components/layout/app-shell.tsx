'use client';

import {
  ERP_SIDEBAR_ITEMS,
  resolveNavHref,
  type ErpNavItem,
} from '@mobcomm/shared';
import {
  AlignLeft,
  Calendar,
  Camera,
  ChevronDown,
  ChevronsUpDown,
  FileEdit,
  FileText,
  FolderArchive,
  FolderKanban,
  GitBranch,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  Newspaper,
  Search,
  Settings,
  User,
  UserCircle,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { NotificationBell } from '@/components/layout/notification-bell';
import {
  prefetchRouteData,
  scheduleIdleWarmup,
} from '@/lib/realtime-cache';

export interface AppShellProps {
  children: ReactNode;
  activePeriod?: string;
}

function getShortJabatanLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('koordinator') && !lower.includes('wakil')) return 'Koor';
  if (lower.includes('wakil')) return 'Wakoor';
  if (lower.includes('bendahara')) return 'Bendahara';
  if (lower.includes('sekretaris')) return 'Sekre';
  if (lower.includes('kepala')) return 'Kadiv';
  if (lower.includes('asisten')) return 'Asisten';
  return name.length > 12 ? `${name.slice(0, 10)}…` : name;
}

function renderNavIcon(id: string) {
  const iconProps = { className: 'h-4 w-4 shrink-0', strokeWidth: 1.65 };
  switch (id) {
    case 'dashboard':
      return <LayoutDashboard {...iconProps} />;
    case 'asisten':
      return <Users {...iconProps} />;
    case 'proker':
      return <FolderKanban {...iconProps} />;
    case 'kas-asisten':
      return <Wallet {...iconProps} />;
    case 'pengajuan-kas':
      return <FileText {...iconProps} />;
    case 'kalender':
      return <Calendar {...iconProps} />;
    case 'kamera':
      return <Camera {...iconProps} />;
    case 'draft':
      return <FolderArchive {...iconProps} />;
    case 'berita':
      return <Newspaper {...iconProps} />;
    case 'berita-kelola':
      return <FileEdit {...iconProps} />;
    case 'cms':
      return <LayoutTemplate {...iconProps} />;
    case 'reset-password':
      return <KeyRound {...iconProps} />;
    case 'profil':
      return <UserCircle {...iconProps} />;
    case 'settings':
      return <Settings {...iconProps} />;
    default:
      return <LayoutDashboard {...iconProps} />;
  }
}

export function AppShell({
  children,
  activePeriod = '2025 / 2026',
}: AppShellProps) {
  const pathname = usePathname();
  const {
    user,
    permissions,
    hiddenMenus,
    pendingResetCount,
    loading,
    realtimeStatus,
    logout,
  } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [navProgressVisible, setNavProgressVisible] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const navProgressTimerRef = useRef<number | null>(null);

  const startNavProgress = useCallback(
    (targetHref: string) => {
      if (targetHref === pathname) return;
      if (navProgressTimerRef.current !== null) {
        window.clearTimeout(navProgressTimerRef.current);
      }
      navProgressTimerRef.current = window.setTimeout(() => {
        setNavProgressVisible(true);
      }, 120);
    },
    [pathname]
  );

  useEffect(() => {
    if (navProgressTimerRef.current !== null) {
      window.clearTimeout(navProgressTimerRef.current);
      navProgressTimerRef.current = null;
    }
    setNavProgressVisible(false);
  }, [pathname]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !isEditable) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setAccountMenuOpen(false);
        setHelpOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(e.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const displayAccount = user
    ? user.nickname
      ? `${user.nickname.toLowerCase().replace(/\s+/g, '.')}@mobcomm`
      : `${user.nim}@mobcomm`
    : loading
      ? 'Memuat akun...'
      : 'Belum Login';
  const displayJabatan = user?.jabatan.name ?? (loading ? '...' : 'Tamu');
  const shortJabatan = user?.jabatan.name
    ? getShortJabatanLabel(user.jabatan.name)
    : loading
      ? '...'
      : 'Guest';

  const isSidebarItemVisible = useCallback(
    (item: ErpNavItem): boolean => {
      if (item.ruleKey && hiddenMenus.includes(item.ruleKey)) {
        return false;
      }
      if (item.id === 'kamera' && permissions['absensi.scan'] !== 'ALLOWED') {
        return false;
      }
      if (
        item.id === 'draft' &&
        permissions['draft.access'] !== 'ALL' &&
        permissions['draft.access'] !== 'SCOPED'
      ) {
        return false;
      }
      if (item.id === 'settings' && permissions['settings.access'] !== 'ALLOWED') {
        return false;
      }
      return true;
    },
    [hiddenMenus, permissions]
  );

  const allowedVisibleHrefs = useMemo(
    () =>
      ERP_SIDEBAR_ITEMS.filter(isSidebarItemVisible).map((item) =>
        resolveNavHref(item)
      ),
    [isSidebarItemVisible]
  );

  useEffect(() => {
    if (!user?.id) return;
    return scheduleIdleWarmup(user.id, allowedVisibleHrefs);
  }, [user?.id, allowedVisibleHrefs]);

  const visibleItems = ERP_SIDEBAR_ITEMS.filter((item) => {
    if (!isSidebarItemVisible(item)) {
      return false;
    }
    if (
      searchQuery.trim() &&
      !item.label.toLowerCase().includes(searchQuery.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const utamaItems = visibleItems.filter((item) => item.group === 'Utama');
  const periodeItems = visibleItems.filter((item) => item.group === 'Periode');
  const akunItems = visibleItems.filter(
    (item) => item.group === 'Akun & Sistem'
  );

  function renderNavGroup(items: readonly ErpNavItem[]) {
    return (
      <ul className="space-y-0.5">
        {items.map((item) => {
          const targetHref = resolveNavHref(item);
          const hasMoreSpecificSibling = ERP_SIDEBAR_ITEMS.some(
            (other) =>
              other.id !== item.id &&
              other.href.startsWith(`${item.href}/`) &&
              (pathname === other.href || pathname.startsWith(`${other.href}/`))
          );
          const isActive =
            pathname === item.href ||
            (!hasMoreSpecificSibling &&
              item.href !== '/' &&
              pathname.startsWith(`${item.href}/`));
          const badge =
            item.id === 'reset-password' ? pendingResetCount : item.badgeCount;

          return (
            <li key={item.id}>
              <Link
                href={targetHref}
                prefetch={true}
                onMouseEnter={() => prefetchRouteData(targetHref)}
                onFocus={() => prefetchRouteData(targetHref)}
                onClick={() => {
                  setMobileMenuOpen(false);
                  startNavProgress(targetHref);
                }}
                className={`flex h-8 items-center justify-between rounded-lg px-2.5 text-[13px] transition-colors ${
                  isActive
                    ? 'bg-[#E5E7EB]/85 font-semibold text-[#111827]'
                    : 'font-medium text-[#4B5563] hover:bg-black/[0.04] hover:text-[#111827]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {renderNavIcon(item.id)}
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof badge === 'number' && badge > 0 ? (
                  <span className="rounded-full bg-[#EFF6FF] px-1.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                    {badge}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col gap-4 px-3 pt-1 pb-4">
      <div className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#9CA3AF]"
          strokeWidth={1.75}
        />
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search..."
          aria-label="Cari menu navigasi"
          className="h-8 w-full rounded-lg border border-transparent bg-[#E9ECEF]/75 pr-7 pl-8 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:bg-white focus:outline-none"
        />
        <span className="pointer-events-none absolute right-2 flex h-4 w-4 items-center justify-center rounded border border-[#E5E7EB] bg-white text-[10px] font-medium text-[#6B7280]">
          /
        </span>
      </div>

      <div className="space-y-4 overflow-y-auto">
        <div>
          <div className="mb-1.5 px-2.5 text-[11px] font-medium text-[#9CA3AF]">
            Utama
          </div>
          {renderNavGroup(utamaItems)}
        </div>

        <div>
          <div className="mb-1.5 px-2.5 text-[11px] font-medium text-[#9CA3AF]">
            Periode
          </div>
          <div className="mb-2 flex h-9 items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#111827] shadow-2xs">
            <span className="flex items-center gap-2">
              <GitBranch
                className="h-3.5 w-3.5 text-[#6B7280]"
                strokeWidth={1.75}
              />
              <span>{activePeriod}</span>
            </span>
            <ChevronsUpDown
              className="h-3.5 w-3.5 text-[#9CA3AF]"
              strokeWidth={1.75}
            />
          </div>
          {renderNavGroup(periodeItems)}
        </div>

        <div>
          <div className="mb-1.5 px-2.5 text-[11px] font-medium text-[#9CA3AF]">
            Akun &amp; Sistem
          </div>
          {renderNavGroup(akunItems)}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F5F6]">
      {navProgressVisible ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] overflow-hidden bg-transparent"
        >
          <div className="route-progress-bar h-full w-1/2 rounded-full bg-[#2563EB]" />
        </div>
      ) : null}
      <header className="flex h-[56px] shrink-0 items-center justify-between gap-2 bg-[#F4F5F6] px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle sidebar"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563] lg:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Menu className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>

          <Link href="/" className="flex shrink-0 items-center">
            <img
              src="/assets/logo-mobcomm.png"
              alt="Logo Mobcomm"
              className="h-6 w-auto object-contain sm:h-7"
            />
          </Link>

          <span className="text-[13px] text-[#D1D5DB]">/</span>

          <div ref={accountMenuRef} className="relative min-w-0">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((prev) => !prev)}
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              className="flex h-8 min-w-0 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-2.5 text-[12px] shadow-2xs transition-colors hover:bg-[#F8F9FA] sm:gap-2"
            >
              <User
                className="h-3.5 w-3.5 shrink-0 text-[#6B7280]"
                strokeWidth={1.75}
              />
              <span className="hidden truncate font-medium text-[#111827] sm:inline">
                {displayAccount}
              </span>
              <span className="max-w-[96px] truncate rounded-md bg-[#F3F4F6] px-1.5 py-0.5 text-[11px] font-medium text-[#4B5563] sm:max-w-none">
                {shortJabatan}
              </span>
              <ChevronDown
                className="h-3.5 w-3.5 shrink-0 text-[#6B7280]"
                strokeWidth={1.75}
              />
            </button>

            {accountMenuOpen ? (
              <div
                role="menu"
                className="absolute left-0 z-50 mt-1.5 w-56 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-lg"
              >
                <div className="border-b border-[#F3F4F6] px-2.5 py-2">
                  <div className="truncate text-[12px] font-semibold text-[#111827]">
                    {user?.full_name ?? displayAccount}
                  </div>
                  <div className="truncate text-[11px] text-[#6B7280]">
                    {displayJabatan}
                  </div>
                </div>
                <Link
                  href="/profil"
                  role="menuitem"
                  onClick={() => setAccountMenuOpen(false)}
                  className="mt-1 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-[#374151] hover:bg-[#F8F9FA] hover:text-[#111827]"
                >
                  <UserCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Profil Saya</span>
                </Link>
                {user ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      void logout();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                  >
                    <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Keluar</span>
                  </button>
                ) : (
                  <Link
                    href="/login"
                    role="menuitem"
                    onClick={() => setAccountMenuOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-[#2563EB] hover:bg-[#EFF6FF]"
                  >
                    <span>Login Portal</span>
                  </Link>
                )}
              </div>
            ) : null}
          </div>

          <span className="hidden text-[13px] text-[#D1D5DB] md:inline">/</span>

          <div className="hidden h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#111827] shadow-2xs md:flex">
            <AlignLeft
              className="h-3.5 w-3.5 text-[#6B7280]"
              strokeWidth={1.75}
            />
            <span>Lab Mobcomm</span>
            <ChevronDown
              className="h-3.5 w-3.5 text-[#6B7280]"
              strokeWidth={1.75}
            />
          </div>
        </div>

        <div className="relative flex shrink-0 items-center gap-2">
          <div
            title={
              realtimeStatus === 'live'
                ? 'Sinkronisasi realtime aktif'
                : realtimeStatus === 'reconnecting'
                  ? 'Menghubungkan ulang sinkronisasi realtime...'
                  : 'Status koneksi sistem'
            }
            className="hidden h-8 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#111827] shadow-2xs sm:flex"
          >
            <span className="relative flex h-2 w-2 items-center justify-center">
              {realtimeStatus === 'live' ? (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22C55E] opacity-55" />
              ) : null}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  realtimeStatus === 'reconnecting'
                    ? 'bg-[#F59E0B]'
                    : 'bg-[#15803D]'
                }`}
              />
            </span>
            <span>All OK</span>
          </div>

          <NotificationBell />

          <button
            type="button"
            onClick={() => setHelpOpen((prev) => !prev)}
            aria-label="Bantuan"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#4B5563] shadow-2xs hover:text-[#111827]"
          >
            <HelpCircle className="h-4 w-4" strokeWidth={1.75} />
          </button>

          {helpOpen ? (
            <div className="absolute top-10 right-8 z-50 w-64 rounded-xl border border-[#E5E7EB] bg-white p-3 text-[12px] shadow-lg">
              <div className="font-semibold text-[#111827]">
                Bantuan ERP Mobcomm
              </div>
              <p className="mt-1 leading-relaxed text-[#6B7280]">
                Tekan <kbd className="rounded border px-1">/</kbd> untuk mencari
                menu. Untuk kendala akses atau reset password, hubungi
                Koordinator Lab.
              </p>
            </div>
          ) : null}

          <img
            src="/assets/logo-telkom-university.png"
            alt="Logo Telkom University"
            className="h-6 w-auto shrink-0 object-contain sm:h-7"
          />
        </div>
      </header>

      <div className="flex min-w-0 flex-1">
        <aside className="hidden w-[216px] shrink-0 bg-[#F4F5F6] lg:block">
          {sidebarContent}
        </aside>

        {mobileMenuOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-black/30"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative z-50 w-[240px] border-r border-[#E5E7EB] bg-[#F4F5F6] pt-3">
              {sidebarContent}
            </aside>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 px-2.5 pb-3 sm:px-4 sm:pb-4 lg:pl-1">
          <div className="min-h-[calc(100vh-72px)] min-w-0 overflow-hidden rounded-[14px] border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-6">
            <div key={pathname} className="page-enter">
              {children}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
