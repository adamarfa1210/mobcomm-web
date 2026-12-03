'use client';

import { X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { UnderlineTabs, type UnderlineTabItem } from './underline-tabs';

export type ModalIconTone = 'blue' | 'green' | 'amber' | 'red' | 'neutral';

export interface SoftModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  iconTone?: ModalIconTone;
  onClose: () => void;
  tabs?: readonly UnderlineTabItem[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  children: ReactNode;
  leftFooter?: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
  preventBackdropClose?: boolean;
}

const ICON_TONE_CLASSES: Record<ModalIconTone, string> = {
  blue: 'bg-[#DBEAFE]/70 text-[#2563EB] border-[#BFDBFE]/70',
  green: 'bg-[#DCFCE7]/80 text-[#15803D] border-[#BBF7D0]/80',
  amber: 'bg-[#FEF3C7]/80 text-[#B45309] border-[#FDE68A]/80',
  red: 'bg-[#FEE2E2]/80 text-[#DC2626] border-[#FECACA]/80',
  neutral: 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]',
};

export function SoftModal({
  open,
  title,
  subtitle,
  icon,
  iconTone = 'blue',
  onClose,
  tabs,
  activeTab,
  onTabChange,
  children,
  leftFooter,
  footer,
  maxWidthClass = 'max-w-[480px]',
  preventBackdropClose = false,
}: SoftModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !preventBackdropClose) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose, preventBackdropClose]);

  if (!open || !mounted) {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="soft-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !preventBackdropClose) {
          onClose();
        }
      }}
    >
      <div
        className={`relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-[20px] border border-[#E5E7EB] bg-white shadow-xl ${maxWidthClass}`}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[148px]"
          style={{
            background:
              'linear-gradient(180deg, #E6E9F8 0%, #EFF1FB 40%, #FAFBFD 75%, #FFFFFF 100%)',
          }}
        />
        <div className="relative shrink-0 px-6 pt-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {icon ? (
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${ICON_TONE_CLASSES[iconTone]}`}
                >
                  {icon}
                </div>
              ) : null}
              <div className="min-w-0">
                <h2
                  id="soft-modal-title"
                  className="truncate text-[17px] font-bold tracking-tight text-[#111827]"
                >
                  {title}
                </h2>
                {subtitle ? (
                  <p className="mt-0.5 truncate text-[12px] text-[#6B7280]">
                    {subtitle}
                  </p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7280] shadow-2xs transition-colors hover:bg-[#F8F9FA] hover:text-[#111827]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
          {tabs && activeTab && onTabChange ? (
            <div className="mt-4">
              <UnderlineTabs
                tabs={tabs}
                activeTab={activeTab}
                onTabChange={onTabChange}
              />
            </div>
          ) : null}
        </div>

        <div className="relative flex flex-col gap-4 overflow-y-auto px-6 py-5">
          {children}
        </div>

        {footer || leftFooter ? (
          <div
            className={`relative flex shrink-0 flex-wrap items-center gap-2.5 border-t border-[#F3F4F6] px-6 py-4 ${
              leftFooter ? 'justify-between' : 'justify-end'
            }`}
          >
            {leftFooter ? (
              <div className="flex items-center gap-2">{leftFooter}</div>
            ) : null}
            {footer ? (
              <div className="flex items-center gap-2.5">{footer}</div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
