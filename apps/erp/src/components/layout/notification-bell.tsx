'use client';

import type {
  NotificationItemDto,
  NotificationListResponseDto,
} from '@mobcomm/shared';
import { Bell, CheckCheck, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useRealtimeQuery } from '@/lib/realtime-cache';

function formatRelativeTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return 'Baru saja';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Baru saja';
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} hari lalu`;
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
}

function getModuleDotClass(moduleName: string): string {
  switch (moduleName) {
    case 'proker':
      return 'bg-[#2563EB]';
    case 'finance':
      return 'bg-[#15803D]';
    case 'reset_password':
      return 'bg-[#DC2626]';
    case 'calendar':
      return 'bg-[#D97706]';
    case 'news':
      return 'bg-[#7C3AED]';
    default:
      return 'bg-[#4B5563]';
  }
}

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'unread'>('all');
  const [busyAll, setBusyAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const queryUrl =
    filterTab === 'unread'
      ? '/api/notifications?limit=20&unread_only=true'
      : '/api/notifications?limit=20';

  const { data, refresh } = useRealtimeQuery<NotificationListResponseDto>(
    queryUrl,
    {
      topics: ['notifications'],
      keepPreviousData: true,
    }
  );

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const unreadCount = data?.unread_count ?? 0;
  const items = data?.items ?? [];

  async function handleMarkAllRead() {
    if (unreadCount === 0 || busyAll) return;
    setBusyAll(true);
    try {
      const res = await fetch('/api/notifications/read-all', {
        method: 'PATCH',
        credentials: 'include',
      });
      if (res.ok) {
        await refresh();
      }
    } finally {
      setBusyAll(false);
    }
  }

  async function handleItemClick(item: NotificationItemDto) {
    setOpen(false);
    if (!item.is_read) {
      void fetch(`/api/notifications/${item.id}/read`, {
        method: 'PATCH',
        credentials: 'include',
      }).then(() => refresh());
    }
    if (item.action_url) {
      router.push(item.action_url);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
        }}
        aria-label="Notifikasi"
        aria-expanded={open}
        className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#4B5563] shadow-2xs transition-colors hover:text-[#111827]"
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {unreadCount > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563EB] px-1 text-[10px] font-semibold text-white ring-2 ring-[#F4F5F6]">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Daftar Notifikasi"
          className="fixed inset-x-3 top-14 z-50 rounded-xl border border-[#E5E7EB] bg-white shadow-xl sm:absolute sm:inset-x-auto sm:top-10 sm:right-0 sm:w-[360px]"
        >
          <div className="flex items-center justify-between border-b border-[#EAECF0] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-[#111827]">
                Notifikasi
              </span>
              {unreadCount > 0 ? (
                <span className="rounded-full bg-[#EFF6FF] px-1.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                  {unreadCount} baru
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={unreadCount === 0 || busyAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#2563EB] transition-colors hover:bg-[#EFF6FF] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Tandai dibaca</span>
              </button>
              <Link
                href="/profil?tab=notifikasi"
                onClick={() => setOpen(false)}
                title="Pengaturan Notifikasi"
                aria-label="Pengaturan Notifikasi"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] transition-colors hover:bg-[#F3F4F6] hover:text-[#111827]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-4 border-b border-[#EAECF0] px-3.5 text-[12px]">
            <button
              type="button"
              onClick={() => setFilterTab('all')}
              className={`border-b-2 py-2 font-medium transition-colors ${
                filterTab === 'all'
                  ? 'border-[#111827] text-[#111827]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Semua
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('unread')}
              className={`border-b-2 py-2 font-medium transition-colors ${
                filterTab === 'unread'
                  ? 'border-[#111827] text-[#111827]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Belum Dibaca
            </button>
          </div>

          <div className="max-h-[360px] divide-y divide-[#F3F4F6] overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12px] text-[#6B7280]">
                {filterTab === 'unread'
                  ? 'Tidak ada notifikasi yang belum dibaca.'
                  : 'Belum ada notifikasi untuk akun Anda.'}
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleItemClick(item)}
                  className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[#F8F9FA] ${
                    item.is_read ? 'bg-white' : 'bg-[#F8FAFF]'
                  }`}
                >
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      item.is_read
                        ? 'bg-[#D1D5DB]'
                        : getModuleDotClass(item.module)
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`truncate text-[12px] ${
                          item.is_read
                            ? 'font-medium text-[#374151]'
                            : 'font-semibold text-[#111827]'
                        }`}
                      >
                        {item.title}
                      </span>
                      <span className="shrink-0 text-[10px] text-[#9CA3AF]">
                        {formatRelativeTime(item.created_at)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-[#6B7280]">
                      {item.body}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
