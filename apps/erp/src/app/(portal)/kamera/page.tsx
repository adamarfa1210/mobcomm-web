'use client';

import {
  AlertCircle,
  Camera,
  CheckCircle2,
  MapPin,
  RefreshCw,
  Wifi,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { invalidateTopics } from '@/lib/realtime-cache';

type ScannerStage =
  | 'SCANNING'
  | 'VERIFYING'
  | 'SELFIE'
  | 'SUBMITTING'
  | 'SUCCESS'
  | 'ERROR';

interface VerifyResponse {
  verified: boolean;
  session: {
    id: string;
    title: string;
    geofence_enabled: boolean;
    location_name: string | null;
    qr_expires_at: string;
  };
  predicted_status: 'HADIR' | 'TELAT';
  participation_tag: 'WAJIB' | 'TAMBAHAN';
  distance_meters: number | null;
}

interface CheckInResponse {
  record: {
    id: string;
    status: 'HADIR' | 'TELAT' | 'TIDAK_HADIR';
    participation_tag: 'WAJIB' | 'TAMBAHAN';
    checked_in_at: string | null;
    distance_meters: number | null;
  };
  session_title: string;
}

function requestCurrentCoords(): Promise<{
  lat: number | null;
  lng: number | null;
}> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({ lat: null, lng: null });
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        resolve({ lat: null, lng: null });
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10_000 }
    );
  });
}

interface QrScannerLike {
  stop: () => Promise<void>;
  clear: () => void;
  getState?: () => number;
}

async function safeStopQrScanner(scanner: QrScannerLike | null): Promise<void> {
  if (!scanner) return;
  try {
    // html5-qrcode throws synchronously when stop() is called outside SCANNING/PAUSED (states 2 or 3)
    const state = scanner.getState?.();
    if (state === undefined || state === 2 || state === 3) {
      await scanner.stop();
    }
  } catch {
    // ignore synchronous/async stop errors when already stopped or unmounted
  }
  try {
    scanner.clear();
  } catch {
    // ignore DOM cleanup errors if React already unmounted #mobcomm-qr-reader
  }
}

export default function KameraPage() {
  const { permissions, loading: authLoading } = useAuth();
  const canScan = permissions['absensi.scan'] === 'ALLOWED';

  const [stage, setStage] = useState<ScannerStage>('SCANNING');
  const [scannedToken, setScannedToken] = useState('');
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: null,
    lng: null,
  });
  const [verifiedInfo, setVerifiedInfo] = useState<VerifyResponse | null>(null);
  const [checkInResult, setCheckInResult] = useState<CheckInResponse | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null);

  const qrHandledRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopSelfieCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleVerifyToken = useCallback(async (rawToken: string) => {
    const token = rawToken.trim();
    if (!token) return;
    setScannedToken(token);
    setErrorMsg('');
    setStage('VERIFYING');

    const currentCoords = await requestCurrentCoords();
    setCoords(currentCoords);

    try {
      const res = await fetch('/api/attendance/scan/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          qr_token: token,
          lat: currentCoords.lat,
          lng: currentCoords.lng,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (VerifyResponse & { message?: string })
        | null;

      if (!res.ok || !data?.verified) {
        setErrorMsg(data?.message ?? 'QR absensi tidak valid atau gagal diverifikasi');
        setStage('ERROR');
        return;
      }

      setVerifiedInfo(data);
      setSelfieDataUrl(null);
      setStage('SELFIE');
    } catch {
      setErrorMsg('Gagal menghubungi server untuk verifikasi QR');
      setStage('ERROR');
    }
  }, []);

  // Initialize QR scanner when stage === 'SCANNING'
  useEffect(() => {
    if (authLoading || !canScan || stage !== 'SCANNING') {
      return;
    }

    qrHandledRef.current = false;
    setCameraError('');
    let active = true;
    let qrInstance: QrScannerLike | null = null;

    async function startQrScanner() {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (!active) return;

        const scanner = new Html5Qrcode('mobcomm-qr-reader');

        const onDecoded = (decodedText: string) => {
          if (qrHandledRef.current || !active) return;
          qrHandledRef.current = true;
          qrInstance = null;
          void safeStopQrScanner(scanner).then(() => {
            if (active) {
              void handleVerifyToken(decodedText);
            }
          });
        };

        const scanConfig = { fps: 10, qrbox: { width: 230, height: 230 } };
        try {
          await scanner.start(
            { facingMode: 'environment' },
            scanConfig,
            onDecoded,
            () => {}
          );
        } catch {
          if (!active) return;
          const cameras = await Html5Qrcode.getCameras();
          if (!active) return;
          const fallbackCam = cameras[0]?.id;
          if (!fallbackCam) {
            throw new Error('Kamera tidak ditemukan pada perangkat ini');
          }
          await scanner.start(fallbackCam, scanConfig, onDecoded, () => {});
        }

        if (!active) {
          await safeStopQrScanner(scanner);
          return;
        }
        qrInstance = scanner;
      } catch (err) {
        if (!active) return;
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Tidak dapat mengakses kamera. Pastikan izin kamera diaktifkan.'
        );
      }
    }

    void startQrScanner();

    return () => {
      active = false;
      const current = qrInstance;
      qrInstance = null;
      void safeStopQrScanner(current);
    };
  }, [authLoading, canScan, stage, handleVerifyToken]);

  // Initialize front selfie camera when stage === 'SELFIE' and no photo captured yet
  useEffect(() => {
    if (stage !== 'SELFIE' || selfieDataUrl) {
      stopSelfieCamera();
      return;
    }

    let active = true;
    async function startSelfie() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Browser tidak mendukung kamera selfie');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (!active) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Gagal membuka kamera depan untuk foto selfie'
        );
        setStage('ERROR');
      }
    }

    void startSelfie();
    return () => {
      active = false;
      stopSelfieCamera();
    };
  }, [stage, selfieDataUrl, stopSelfieCamera]);

  function handleCaptureSelfie() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setErrorMsg('Kamera belum siap. Tunggu sebentar lalu coba lagi.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopSelfieCamera();
    setSelfieDataUrl(dataUrl);
  }

  async function handleSubmitAttendance() {
    if (!selfieDataUrl || !scannedToken) return;
    setStage('SUBMITTING');
    setErrorMsg('');

    try {
      const uploadRes = await fetch('/api/media/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          folder: 'attendance-selfies',
          dataBase64: selfieDataUrl,
        }),
      });
      const uploadBody = (await uploadRes.json().catch(() => null)) as {
        media?: { publicUrl: string };
        message?: string;
      } | null;

      if (!uploadRes.ok || !uploadBody?.media?.publicUrl) {
        setErrorMsg(uploadBody?.message ?? 'Gagal mengunggah foto selfie');
        setStage('ERROR');
        return;
      }

      const checkInRes = await fetch('/api/attendance/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          qr_token: scannedToken,
          lat: coords.lat,
          lng: coords.lng,
          selfie_url: uploadBody.media.publicUrl,
        }),
      });
      const checkInBody = (await checkInRes.json().catch(() => null)) as
        | (CheckInResponse & { message?: string })
        | null;

      if (!checkInRes.ok || !checkInBody?.record) {
        setErrorMsg(checkInBody?.message ?? 'Gagal mencatat kehadiran');
        setStage('ERROR');
        return;
      }

      invalidateTopics(['attendance', 'draft', 'calendar']);
      setCheckInResult(checkInBody);
      setStage('SUCCESS');
    } catch {
      setErrorMsg('Terjadi gangguan jaringan saat mengirim kehadiran');
      setStage('ERROR');
    }
  }

  function resetScanner() {
    stopSelfieCamera();
    setScannedToken('');
    setManualToken('');
    setVerifiedInfo(null);
    setCheckInResult(null);
    setSelfieDataUrl(null);
    setErrorMsg('');
    setStage('SCANNING');
  }

  if (!authLoading && !canScan) {
    return (
      <div className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] p-6">
        <h1 className="text-[16px] font-bold text-[#991B1B]">
          Akses Kamera Scanner Ditolak
        </h1>
        <p className="mt-1.5 text-[13px] text-[#7F1D1D]">
          Jabatan Anda tidak memiliki izin akses menu Kamera absensi.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Kamera
        </h1>
      </div>

      <div className="mx-auto max-w-[460px] rounded-2xl border border-[#E5E7EB] bg-white p-5">
        {stage === 'SCANNING' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[14px] font-bold text-[#111827]">
                <Camera className="h-4 w-4 text-[#2563EB]" strokeWidth={1.75} />
                <span>Scan QR Absensi</span>
              </span>
              <button
                type="button"
                onClick={() => setShowManualInput((prev) => !prev)}
                className="text-[12px] font-semibold text-[#2563EB] hover:underline"
              >
                {showManualInput ? 'Tutup Input Manual' : 'Input token manual'}
              </button>
            </div>

            {cameraError ? (
              <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#DC2626]">
                {cameraError}
              </div>
            ) : null}

            <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#111827]">
              <div id="mobcomm-qr-reader" className="w-full" />
            </div>

            {showManualInput ? (
              <div className="flex items-center gap-2 border-t border-[#EAECF0] pt-3">
                <input
                  type="text"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  placeholder="Tempel token QR rapat..."
                  className="h-10 flex-1 rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
                />
                <button
                  type="button"
                  onClick={() => void handleVerifyToken(manualToken)}
                  className="inline-flex h-10 items-center justify-center rounded-[10px] bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
                >
                  Lanjut
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {stage === 'VERIFYING' ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <RefreshCw
              className="h-7 w-7 animate-spin text-[#2563EB]"
              strokeWidth={1.75}
            />
            <div className="text-[14px] font-semibold text-[#111827]">
              Memverifikasi QR &amp; Lokasi...
            </div>
          </div>
        ) : null}

        {stage === 'SELFIE' && verifiedInfo ? (
          <div className="space-y-4">
            <div className="space-y-1.5 border-b border-[#EAECF0] pb-3">
              <div className="text-[15px] font-bold text-[#111827]">
                {verifiedInfo.session.title}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span
                  className={`rounded-md px-2 py-0.5 font-semibold ${
                    verifiedInfo.predicted_status === 'HADIR'
                      ? 'bg-[#ECFDF5] text-[#15803D]'
                      : 'bg-[#FEF3C7] text-[#B45309]'
                  }`}
                >
                  {verifiedInfo.predicted_status === 'HADIR'
                    ? 'Hadir'
                    : 'Telat'}
                </span>
                <span className="rounded-md bg-[#F3F4F6] px-2 py-0.5 font-semibold text-[#374151]">
                  {verifiedInfo.participation_tag === 'WAJIB'
                    ? 'Wajib'
                    : 'Tambahan'}
                </span>
                <span className="inline-flex items-center gap-1 text-[#4B5563]">
                  {verifiedInfo.session.geofence_enabled ? (
                    <>
                      <MapPin className="h-3.5 w-3.5" />
                      <span>
                        {verifiedInfo.session.location_name} (
                        {verifiedInfo.distance_meters ?? 0} m)
                      </span>
                    </>
                  ) : (
                    <>
                      <Wifi className="h-3.5 w-3.5" />
                      <span>Online</span>
                    </>
                  )}
                </span>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#111827]">
              {selfieDataUrl ? (
                <img
                  src={selfieDataUrl}
                  alt="Preview foto selfie absensi"
                  className="aspect-[4/3] w-full object-cover"
                />
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className="aspect-[4/3] w-full -scale-x-100 object-cover"
                />
              )}
            </div>

            {selfieDataUrl ? (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelfieDataUrl(null)}
                  className="flex h-10 items-center justify-center rounded-[10px] border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
                >
                  Ulangi Foto
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmitAttendance()}
                  className="flex h-10 items-center justify-center rounded-[10px] bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827]"
                >
                  Kirim Kehadiran
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={resetScanner}
                  className="flex h-10 items-center justify-center rounded-[10px] border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleCaptureSelfie}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827]"
                >
                  <Camera className="h-4 w-4" strokeWidth={1.75} />
                  <span>Ambil Foto Selfie</span>
                </button>
              </div>
            )}
          </div>
        ) : null}

        {stage === 'SUBMITTING' ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <RefreshCw
              className="h-7 w-7 animate-spin text-[#2563EB]"
              strokeWidth={1.75}
            />
            <div className="text-[14px] font-semibold text-[#111827]">
              Menyimpan Foto &amp; Kehadiran...
            </div>
          </div>
        ) : null}

        {stage === 'SUCCESS' && checkInResult ? (
          <div className="flex flex-col items-center gap-4 py-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#ECFDF5] text-[#15803D]">
              <CheckCircle2 className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div className="space-y-1">
              <div className="text-[16px] font-bold text-[#111827]">
                Absensi Berhasil Dicatat
              </div>
              <div className="text-[13px] text-[#4B5563]">
                {checkInResult.session_title}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[12px]">
              <span
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  checkInResult.record.status === 'HADIR'
                    ? 'bg-[#ECFDF5] text-[#15803D]'
                    : 'bg-[#FEF3C7] text-[#B45309]'
                }`}
              >
                {checkInResult.record.status === 'HADIR' ? 'Hadir' : 'Telat'}
              </span>
              <span className="rounded-md bg-[#F3F4F6] px-2.5 py-1 font-semibold text-[#374151]">
                {checkInResult.record.participation_tag === 'WAJIB'
                  ? 'Wajib'
                  : 'Tambahan'}
              </span>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={resetScanner}
                className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
              >
                Scan QR Lainnya
              </button>
              <Link
                href="/draft"
                className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
              >
                Buka Draft
              </Link>
            </div>
          </div>
        ) : null}

        {stage === 'ERROR' ? (
          <div className="flex flex-col items-center gap-4 py-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF2F2] text-[#DC2626]">
              <AlertCircle className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div className="space-y-1">
              <div className="text-[15px] font-bold text-[#111827]">
                Verifikasi Absensi Gagal
              </div>
              <p className="text-[13px] text-[#DC2626]">{errorMsg}</p>
            </div>
            <button
              type="button"
              onClick={resetScanner}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827]"
            >
              Scan Ulang
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
