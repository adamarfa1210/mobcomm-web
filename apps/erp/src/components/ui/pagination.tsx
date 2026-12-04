'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  showPageLabel?: boolean;
  compact?: boolean;
}

type PageSlot = number | 'ellipsis-left' | 'ellipsis-right';

function buildPageSlots(currentPage: number, totalPages: number): PageSlot[] {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  if (currentPage <= 3) {
    return [1, 2, 3, 'ellipsis-right', totalPages];
  }
  if (currentPage >= totalPages - 2) {
    return [1, 'ellipsis-left', totalPages - 2, totalPages - 1, totalPages];
  }
  return [1, 'ellipsis-left', currentPage, 'ellipsis-right', totalPages];
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  showPageLabel = false,
  compact = false,
}: PaginationProps) {
  const safeTotal = Math.max(1, totalPages);
  const safeCurrent = Math.min(Math.max(1, currentPage), safeTotal);
  const slots = buildPageSlots(safeCurrent, safeTotal);

  const navBtnClass = compact ? 'h-7 w-7' : 'h-8 w-8';
  const pageBtnClass = compact
    ? 'h-7 min-w-[28px] px-1.5 text-[11px]'
    : 'h-8 min-w-[32px] px-2 text-[12px]';

  return (
    <div
      className={
        compact && showPageLabel
          ? 'flex flex-wrap items-center justify-between gap-2'
          : 'flex items-center justify-end gap-3'
      }
    >
      {showPageLabel ? (
        <span
          className={
            compact
              ? 'text-[11px] font-medium text-[#6B7280]'
              : 'text-[12px] text-[#6B7280]'
          }
        >
          Halaman {safeCurrent} / {safeTotal}
        </span>
      ) : null}
      <nav aria-label="Pagination" className="flex items-center gap-1">
        <button
          type="button"
          disabled={safeCurrent <= 1}
          onClick={() => onPageChange(Math.max(1, safeCurrent - 1))}
          aria-label="Halaman sebelumnya"
          className={`flex ${navBtnClass} items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280] transition-colors hover:bg-[#F8F9FA] disabled:opacity-40`}
        >
          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {slots.map((slot) => {
          if (slot === 'ellipsis-left' || slot === 'ellipsis-right') {
            return (
              <span
                key={slot}
                aria-hidden="true"
                className={`flex ${pageBtnClass} items-center justify-center text-[#9CA3AF] select-none`}
              >
                …
              </span>
            );
          }

          const isActive = slot === safeCurrent;
          return (
            <button
              key={slot}
              type="button"
              onClick={() => onPageChange(slot)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex ${pageBtnClass} items-center justify-center rounded-lg font-semibold transition-colors ${
                isActive
                  ? 'bg-[#1E242B] text-white'
                  : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F8F9FA]'
              }`}
            >
              {slot}
            </button>
          );
        })}

        <button
          type="button"
          disabled={safeCurrent >= safeTotal}
          onClick={() => onPageChange(Math.min(safeTotal, safeCurrent + 1))}
          aria-label="Halaman berikutnya"
          className={`flex ${navBtnClass} items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280] transition-colors hover:bg-[#F8F9FA] disabled:opacity-40`}
        >
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </nav>
    </div>
  );
}
