'use client';

import { Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';

export interface DropzoneProps {
  id: string;
  accept?: string;
  title: string;
  subtitle?: string;
  selectedFileName?: string | null;
  onFileSelect: (file: File | null) => void;
}

export function Dropzone({
  id,
  accept,
  title,
  subtitle,
  selectedFileName,
  onFileSelect,
}: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    onFileSelect(file);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    if (file) {
      onFileSelect(file);
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
        dragging
          ? 'border-[#2563EB] bg-[#EFF6FF]'
          : 'border-[#D1D5DB] bg-[#F8F9FA] hover:border-[#9CA3AF] hover:bg-[#F3F4F6]/60'
      }`}
    >
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        onChange={handleChange}
        className="hidden"
      />
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB]">
        <Upload className="h-4 w-4" strokeWidth={1.8} />
      </div>
      <div className="mt-2.5 text-[13px] font-semibold text-[#111827]">
        {selectedFileName ? selectedFileName : title}
      </div>
      {subtitle ? (
        <div className="mt-1 text-[11px] text-[#6B7280]">{subtitle}</div>
      ) : null}
    </div>
  );
}
