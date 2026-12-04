'use client';

import { Clock, MapPin, QrCode, Wifi } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { SoftModal } from '@/components/ui/soft-modal';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface QrSessionResponse {
  session: {
    id: string;
    calendar_event_id: string;
    title: string;
    start_date: string;
    end_date: string;
    qr_token: string;
    qr_is_open: boolean;
    qr_expires_at: string;
    geofence_enabled: boolean;
    location_name: string | null;
    radius_meters: number | null;
    can_control_qr: boolean;
  };
  summary: {
    total_wajib: number;
    total_tambahan: number;
    hadir: number;
    telat: number;
    tidak_hadir: number;
  };
}

function formatWibTimeHHMM(isoStr: string): string {
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return '23:59';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '23';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '59';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

export function QrSessionModal({
  open,
  sessionId,
  onClose,
  onUpdated,
}: {
  open: boolean;
  sessionId: string | null;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const { data, isLoading, error, refresh } = useRealtimeQuery<QrSessionResponse>(
    open && sessionId ? `/api/attendance/sessions/${sessionId}/qr` : null,
    {
      topics: ['attendance', 'calendar', 'draft'],
      staleTimeMs: 2000,
    }
  );

  const [closeTimeInput, setCloseTimeInput] = useState('23:59');
  const [saving, setSaving] = useState(false);
  const [actionMsg, setActionMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (data?.session?.qr_expires_at) {
      setCloseTimeInput(formatWibTimeHHMM(data.session.qr_expires_at));
    }
  }, [data?.session?.qr_expires_at]);

  useEffect(() => {
    if (!open) {
      setActionMsg(null);
    }
  }, [open]);

  async function updateQrState(payload: {
    qr_is_open?: boolean;
    close_time?: string;
  }) {
    if (!sessionId) return;
    setSaving(true);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/attendance/sessions/${sessionId}/qr-state`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setActionMsg({
          type: 'error',
          text: body?.message ?? 'Gagal memperbarui status QR rapat',
        });
        return;
      }
      invalidateTopics(['attendance', 'calendar', 'draft']);
      await refresh();
      onUpdated?.();
      setActionMsg({
        type: 'success',
        text:
          payload.qr_is_open !== undefined
            ? payload.qr_is_open
              ? 'QR absensi berhasil dibuka.'
              : 'QR absensi berhasil ditutup.'
            : 'Jam tutup QR berhasil diperbarui.',
      });
    } finally {
      setSaving(false);
    }
  }

  const session = data?.session;
  const summary = data?.summary;

  return (
    <SoftModal
      open={open}
      title="QR Absensi Rapat"
      subtitle={session?.title}
      icon={<QrCode className="h-4 w-4" strokeWidth={1.75} />}
      iconTone="blue"
      onClose={onClose}
      footer={
        session?.can_control_qr ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void updateQrState({ qr_is_open: !session.qr_is_open })
              }
              className={`flex h-9 items-center justify-center rounded-lg px-5 text-[13px] font-semibold text-white disabled:opacity-50 ${
                session.qr_is_open
                  ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                  : 'bg-[#1E242B] hover:bg-[#111827]'
              }`}
            >
              {saving
                ? 'Memproses...'
                : session.qr_is_open
                  ? 'Tutup QR'
                  : 'Buka QR'}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
          >
            Tutup
          </button>
        )
      }
    >
      {isLoading ? (
        <div className="py-10 text-center text-[13px] text-[#6B7280]">
          Memuat QR absensi...
        </div>
      ) : error || !session ? (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#DC2626]">
          {error ?? 'Gagal memuat data QR rapat'}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {actionMsg ? (
            <div
              className={`rounded-lg px-3.5 py-2 text-[12px] font-medium ${
                actionMsg.type === 'success'
                  ? 'bg-[#ECFDF5] text-[#15803D]'
                  : 'bg-[#FEF2F2] text-[#DC2626]'
              }`}
            >
              {actionMsg.text}
            </div>
          ) : null}

          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#E5E7EB] bg-[#F8F9FA] p-5">
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <QRCodeSVG
                value={session.qr_token}
                size={212}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#111827"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[12px]">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
                  session.qr_is_open
                    ? 'bg-[#ECFDF5] text-[#15803D]'
                    : 'bg-[#FEF2F2] text-[#DC2626]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    session.qr_is_open ? 'bg-[#16A34A]' : 'bg-[#DC2626]'
                  }`}
                />
                <span>{session.qr_is_open ? 'QR Dibuka' : 'QR Ditutup'}</span>
              </span>

              <span className="inline-flex items-center gap-1 text-[#4B5563]">
                {session.geofence_enabled ? (
                  <>
                    <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>
                      {session.location_name ?? 'Geofencing'} (
                      {session.radius_meters} m)
                    </span>
                  </>
                ) : (
                  <>
                    <Wifi className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Online</span>
                  </>
                )}
              </span>

              <span className="inline-flex items-center gap-1 text-[#4B5563]">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Tutup {formatWibTimeHHMM(session.qr_expires_at)} WIB</span>
              </span>
            </div>
          </div>

          {summary ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[#EAECF0] py-2.5 text-[12px] text-[#4B5563]">
              <span>
                Hadir:{' '}
                <strong className="text-[#15803D]">{summary.hadir}</strong>
              </span>
              <span>
                Telat:{' '}
                <strong className="text-[#B45309]">{summary.telat}</strong>
              </span>
              <span>
                Tidak Hadir:{' '}
                <strong className="text-[#111827]">{summary.tidak_hadir}</strong>
              </span>
              <span>
                Wajib/Tambahan:{' '}
                <strong className="text-[#111827]">
                  {summary.total_wajib}/{summary.total_tambahan}
                </strong>
              </span>
            </div>
          ) : null}

          {session.can_control_qr ? (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="qr-close-time-modal"
                className="text-[13px] font-medium text-[#111827]"
              >
                Jam &amp; Menit Tutup QR (WIB)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="qr-close-time-modal"
                  type="time"
                  value={closeTimeInput}
                  onChange={(e) => setCloseTimeInput(e.target.value)}
                  className="h-10 flex-1 rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void updateQrState({ close_time: closeTimeInput })
                  }
                  className="inline-flex h-10 items-center justify-center rounded-[10px] border border-[#D1D5DB] bg-white px-4 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA] disabled:opacity-50"
                >
                  Simpan Jam
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </SoftModal>
  );
}
