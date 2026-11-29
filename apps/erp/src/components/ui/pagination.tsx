'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  showPageLabel?: boolean;
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  showPageLabel = false,
}: PaginationProps) {
  const safeTotal = Math.max(1, totalPages);
  const pages = Array.from({ length: safeTotal }, (_, i) => i + 1);

  return (
    <div className="flex items-center justify-end gap-3">
      {showPageLabel ? (
        <span className="text-[12px] text-[#6B7280]">
          Halaman {currentPage} / {safeTotal}
        </span>
      ) : null}
      <nav aria-label="Pagination" className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          aria-label="Halaman sebelumnya"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280] transition-colors hover:bg-[#F8F9FA] disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
        </button>

        {pages.map((page) => {
          const isActive = page === currentPage;
          return (
            <button
              key={page}
              type="button"
              onClick={() => onPageChange(page)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-[12px] font-semibold transition-colors ${
                isActive
                  ? 'bg-[#1E242B] text-white'
                  : 'border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F8F9FA]'
              }`}
            >
              {page}
            </button>
          );
        })}

        <button
          type="button"
          disabled={currentPage >= safeTotal}
          onClick={() => onPageChange(Math.min(safeTotal, currentPage + 1))}
          aria-label="Halaman berikutnya"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280] transition-colors hover:bg-[#F8F9FA] disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </nav>
    </div>
  );
}
