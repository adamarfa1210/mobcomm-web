'use client';

import { ArrowLeft, ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { prefetchRouteData } from '@/lib/realtime-cache';

export interface ProkerSubnavAccessFlags {
  can_view_panitia?: boolean;
  can_view_progress?: boolean;
  can_view_calendar?: boolean;
  can_view_settings?: boolean;
}

export interface ProkerSubnavProps {
  prokerId: string;
  prokerName: string;
  prokerStatus: string;
  startDate?: string | null;
  endDate?: string | null;
  memberCount?: number;
  access?: ProkerSubnavAccessFlags | null;
}

export function getProkerStatusDotColor(status: string): string {
  switch (status) {
    case 'BERJALAN':
      return 'bg-[#15803D]';
    case 'PERLU_DILENGKAPI':
      return 'bg-[#2563EB]';
    case 'PAUSED':
      return 'bg-[#EAB308]';
    case 'DIBATALKAN':
      return 'bg-[#DC2626]';
    case 'SELESAI':
    default:
      return 'bg-[#9CA3AF]';
  }
}

export function getProkerStatusBadge(status: string): {
  label: string;
  className: string;
  dotClass: string;
} {
  switch (status) {
    case 'BERJALAN':
      return {
        label: 'Berjalan',
        className: 'bg-[#ECFDF5] text-[#15803D]',
        dotClass: 'bg-[#15803D]',
      };
    case 'PERLU_DILENGKAPI':
      return {
        label: 'Perlu Dilengkapi',
        className: 'bg-[#EFF6FF] text-[#2563EB]',
        dotClass: 'bg-[#2563EB]',
      };
    case 'PAUSED':
      return {
        label: 'Paused',
        className: 'bg-[#FEF3C7] text-[#B45309]',
        dotClass: 'bg-[#B45309]',
      };
    case 'DIBATALKAN':
      return {
        label: 'Dibatalkan',
        className: 'bg-[#FEF2F2] text-[#DC2626]',
        dotClass: 'bg-[#DC2626]',
      };
    case 'SELESAI':
    default:
      return {
        label: 'Selesai',
        className: 'bg-[#F3F4F6] text-[#4B5563]',
        dotClass: 'bg-[#6B7280]',
      };
  }
}

export function ProkerSubnav({
  prokerId,
  prokerName,
  prokerStatus,
  startDate,
  endDate,
  memberCount,
  access,
}: ProkerSubnavProps) {
  const pathname = usePathname();
  const baseHref = `/proker/${prokerId}`;
  const statusBadge = getProkerStatusBadge(prokerStatus);

  const subnavItems = [
    {
      id: 'panitia',
      label:
        typeof memberCount === 'number' ? `Panitia (${memberCount})` : 'Panitia',
      suffix: '/panitia',
      visible: access?.can_view_panitia !== false,
    },
    {
      id: 'progress',
      label: 'Progress',
      suffix: '/progress',
      visible: access?.can_view_progress !== false,
    },
    {
      id: 'calendar',
      label: 'Calendar',
      suffix: '/calendar',
      visible: access?.can_view_calendar !== false,
    },
    {
      id: 'settings',
      label: 'Settings',
      suffix: '/settings',
      visible: Boolean(access?.can_view_settings),
    },
  ].filter((item) => item.visible);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/proker"
            prefetch={true}
            onMouseEnter={() => prefetchRouteData('/proker')}
            onFocus={() => prefetchRouteData('/proker')}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[#6B7280] hover:text-[#111827]"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
            <span>Daftar Proker</span>
          </Link>

          <h1 className="text-[20px] font-bold tracking-tight text-[#111827] sm:text-[22px]">
            {prokerName}
          </h1>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.className}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${statusBadge.dotClass}`}
            />
            <span>{statusBadge.label}</span>
          </span>

          {startDate || endDate ? (
            <span className="text-[12px] text-[#6B7280]">
              {startDate ?? '—'} – {endDate ?? '—'}
            </span>
          ) : null}
        </div>

        <Link
          href={baseHref}
          prefetch={true}
          onMouseEnter={() => prefetchRouteData(baseHref)}
          onFocus={() => prefetchRouteData(baseHref)}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3.5 text-[12px] font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#111827]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Kembali ke Kanban</span>
        </Link>
      </div>

      <div className="overflow-x-auto overflow-y-hidden border-b border-[#E5E7EB]">
        <nav
          className="flex items-center gap-6"
          aria-label="Sub-navbar Proker"
        >
          {subnavItems.map((item) => {
            const href = `${baseHref}${item.suffix}`;
            const isActive =
              pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={item.id}
                href={href}
                prefetch={true}
                onMouseEnter={() => prefetchRouteData(href)}
                onFocus={() => prefetchRouteData(href)}
                className={`shrink-0 border-b-2 pb-2.5 text-[13px] whitespace-nowrap transition-colors ${
                  isActive
                    ? 'border-[#111827] font-semibold text-[#111827]'
                    : 'border-transparent font-normal text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
