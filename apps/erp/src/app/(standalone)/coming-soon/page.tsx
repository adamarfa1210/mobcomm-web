'use client';

import { Clock } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function ComingSoonPage() {
  const router = useRouter();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F4F5F6] px-4 py-12">
      <section
        aria-labelledby="coming-soon-title"
        className="relative w-full max-w-[460px] overflow-hidden rounded-[20px] border border-[#E5E7EB] bg-white shadow-xs"
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[140px]"
          style={{
            background:
              'linear-gradient(180deg, #E6E9F8 0%, #EFF1FB 40%, #FAFBFD 75%, #FFFFFF 100%)',
          }}
        />

        <div className="relative flex flex-col items-center px-10 pt-9 pb-7 text-center">
          <div className="flex h-[56px] w-[56px] items-center justify-center rounded-[14px] border border-[#BFDBFE] bg-[#EFF6FF]">
            <Clock className="h-6 w-6 text-[#2563EB]" strokeWidth={1.8} />
          </div>

          <h1
            id="coming-soon-title"
            className="mt-5 text-[20px] font-bold tracking-tight text-[#111827]"
          >
            Fitur Masih Dalam Pengembangan
          </h1>

          <p className="mt-3 text-[14px] leading-[21px] text-[#4B5563]">
            Halaman atau modul ini belum tersedia karena masih dalam tahap
            pengembangan backend atau belum dijadwalkan aktif saat ini.
          </p>

          <p className="mt-4 text-[12px] text-[#6B7280]">
            Status: Deferred / Coming Soon · ERP Mobcomm V1
          </p>
        </div>

        <div className="border-t border-[#F3F4F6] px-10 py-6">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="flex h-[40px] w-[124px] items-center justify-center rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] font-semibold text-[#374151] transition-colors hover:bg-[#F8F9FA]"
            >
              Kembali
            </button>

            <Link
              href="/"
              className="flex h-[40px] w-[196px] items-center justify-center rounded-[10px] bg-[#1E242B] text-[13px] font-semibold text-white transition-colors hover:bg-[#111827]"
            >
              ← Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </section>

      <footer className="mt-5 text-center text-[12px] text-[#9CA3AF]">
        Mobile Communication Laboratory · Halaman Utilitas Tanpa Sidebar &amp;
        Navbar
      </footer>
    </main>
  );
}
