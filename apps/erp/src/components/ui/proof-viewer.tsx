'use client';

import { isSafeUrlOrUploadPath } from '@mobcomm/shared';
import { ExternalLink, FileText } from 'lucide-react';

export function isImageProofUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('data:image/')) {
    return true;
  }
  return /\.(webp|png|jpe?g|gif)(\?.*)?$/i.test(trimmed);
}

export function ProofViewer({
  url,
  alt,
  maxHeightClass = 'max-h-[300px]',
}: {
  url: string;
  alt: string;
  maxHeightClass?: string;
}) {
  if (!isSafeUrlOrUploadPath(url)) {
    return (
      <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-4 text-center text-[12px] font-medium text-[#DC2626]">
        Tautan bukti lampiran tidak valid atau diblokir demi keamanan.
      </div>
    );
  }

  if (isImageProofUrl(url)) {
    return (
      <img
        src={url}
        alt={alt}
        className={`${maxHeightClass} w-full rounded-xl border border-[#E5E7EB] object-contain`}
      />
    );
  }

  return (
    <div className="flex w-full flex-col items-center gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] px-4 py-6 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#2563EB]">
        <FileText className="h-5 w-5" strokeWidth={1.75} />
      </div>
      <div className="space-y-1">
        <div className="text-[13px] font-semibold text-[#111827]">
          Lampiran Bukti Nota Eksternal
        </div>
        <p className="max-w-[340px] truncate text-[12px] text-[#6B7280]">
          {url}
        </p>
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-4 text-[12px] font-semibold text-white hover:bg-[#111827]"
      >
        <span>Buka Bukti Eksternal</span>
        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
      </a>
    </div>
  );
}
