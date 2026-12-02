'use client';

import { ArrowRight, CheckCircle2, ClipboardList } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  ProkerSubnav,
  type ProkerSubnavAccessFlags,
} from '@/components/proker/proker-subnav';
import { SoftModal } from '@/components/ui/soft-modal';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface ProkerDivision {
  id: string;
  name: string;
  color: string;
}

interface DivisionTaskItem {
  id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  status: 'Pending' | 'On Progress' | 'Done';
  is_all_divisions?: boolean;
  creator_name: string;
  status_requests?: Array<{ id: string; approval_status: string }>;
}

interface DivisionProgressSummary {
  division: ProkerDivision;
  total_tasks: number;
  done_tasks: number;
  percentage: number;
  member_count?: number;
  lead_name?: string | null;
  pending_progress_count?: number;
  tasks: DivisionTaskItem[];
}

export default function DetailProkerProgressPage() {
  const params = useParams<{ id: string }>();
  const prokerId = params.id;

  // 15C-R Modal Ringkasan Task Divisi
  const [selectedDivSummary, setSelectedDivSummary] =
    useState<DivisionProgressSummary | null>(null);

  // 15G Modal Detail Task Kanban
  const [selectedTask, setSelectedTask] = useState<DivisionTaskItem | null>(
    null
  );
  const [accSubmitting, setAccSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const {
    data: prokerData,
    isLoading: loading,
    refresh: refreshProker,
  } = useRealtimeQuery<{
    proker: {
      name: string;
      status: string;
      start_date: string | null;
      end_date: string | null;
    };
    members: Array<{ id: string }>;
    progress_by_division: DivisionProgressSummary[];
    current_member_access?: ProkerSubnavAccessFlags & {
      can_manage_progress?: boolean;
      can_manage_all_divisions_task?: boolean;
    };
  }>(`/api/prokers/${prokerId}`, {
    topics: ['prokers'],
    staleTimeMs: 4000,
  });

  const canViewProgress =
    prokerData?.current_member_access?.can_view_progress !== false;
  const canManageProgress = Boolean(
    prokerData?.current_member_access?.can_manage_progress
  );
  const canManageAllDivisionsTask = Boolean(
    prokerData?.current_member_access?.can_manage_all_divisions_task
  );
  const isPaused = prokerData?.proker.status === 'PAUSED';

  async function handleAccTaskDone(task: DivisionTaskItem) {
    setAccSubmitting(true);
    setModalError(null);
    try {
      const pendingReq = task.status_requests?.find(
        (r) => r.approval_status === 'PENDING'
      );
      const url = pendingReq
        ? `/api/prokers/${prokerId}/progress-requests/${pendingReq.id}/approve`
        : `/api/prokers/${prokerId}/tasks/${task.id}/status`;
      const method = pendingReq ? 'POST' : 'PATCH';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: pendingReq ? undefined : JSON.stringify({ status: 'Done' }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setModalError(data?.message ?? 'Gagal menyetujui task ke Done');
        return;
      }
      setSelectedTask(null);
      setSelectedDivSummary(null);
      invalidateTopics(['prokers', 'dashboard']);
      await refreshProker();
    } finally {
      setAccSubmitting(false);
    }
  }

  const prokerName = prokerData?.proker.name ?? 'Program Kerja';
  const prokerStatus = prokerData?.proker.status ?? 'BERJALAN';
  const startDate = prokerData?.proker.start_date ?? null;
  const endDate = prokerData?.proker.end_date ?? null;
  const memberCount = prokerData?.members.length ?? 0;
  const progressItems = useMemo(
    () => prokerData?.progress_by_division ?? [],
    [prokerData]
  );

  const totalTasks = progressItems.reduce(
    (sum, item) => sum + item.total_tasks,
    0
  );
  const totalDone = progressItems.reduce(
    (sum, item) => sum + item.done_tasks,
    0
  );
  const overallPercentage =
    totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;

  return (
    <div className="space-y-5">
      <ProkerSubnav
        prokerId={prokerId}
        prokerName={prokerName}
        prokerStatus={prokerStatus}
        startDate={startDate}
        endDate={endDate}
        memberCount={memberCount}
        access={prokerData?.current_member_access}
      />

      {loading ? (
        <div className="space-y-4">
          <div className="h-[84px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
          <div className="grid gap-4 md:grid-cols-2">
            <div className="h-[196px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
            <div className="h-[196px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
          </div>
        </div>
      ) : prokerData && !canViewProgress ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-8 text-center">
          <p className="text-[14px] font-semibold text-[#111827]">
            Akses Tab Progress Dibatasi
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            Role Proker Anda tidak memiliki izin untuk melihat ringkasan progres divisi.
          </p>
        </div>
      ) : (
        <>
          {/* 10D Overall Progress Bar Card */}
          <section className="rounded-xl border border-[#E5E7EB] bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-bold text-[#111827]">
                Progres Keseluruhan Program Kerja
              </h2>
              <span className="text-[12px] font-medium text-[#6B7280]">
                {totalDone} / {totalTasks} Task Selesai ({overallPercentage}%)
              </span>
            </div>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#F3F4F6]">
              <div
                className="h-full rounded-full bg-[#15803D] transition-all"
                style={{ width: `${overallPercentage}%` }}
              />
            </div>
          </section>

          {/* 10D Division Progress Cards (2 Columns) */}
          {progressItems.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[#6B7280]">
              Belum ada divisi pada program kerja ini.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {progressItems.map((item) => {
                const remainingTasks = Math.max(
                  0,
                  item.total_tasks - item.done_tasks
                );
                const isAllDone =
                  item.total_tasks > 0 && remainingTasks === 0;

                return (
                  <article
                    key={item.division.id}
                    className="flex flex-col justify-between gap-3.5 rounded-xl border border-[#E5E7EB] bg-white p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-[15px] font-bold text-[#111827]">
                          {item.division.name}
                        </h3>
                        <p className="mt-0.5 truncate text-[12px] text-[#6B7280]">
                          {item.lead_name
                            ? `${item.lead_name} · ${item.member_count ?? 0} Anggota`
                            : `${item.member_count ?? 0} Anggota`}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isAllDone
                            ? 'bg-[#ECFDF5] text-[#15803D]'
                            : item.percentage >= 50
                              ? 'bg-[#EFF6FF] text-[#2563EB]'
                              : 'bg-[#FEF3C7] text-[#B45309]'
                        }`}
                      >
                        {item.done_tasks} / {item.total_tasks} Selesai
                      </span>
                    </div>

                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#F3F4F6]">
                      <div
                        className="h-full rounded-full bg-[#15803D] transition-all"
                        style={{ width: `${item.percentage}%` }}
                      />
                    </div>

                    {/* 3 Sub-stat boxes */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-lg bg-[#F8F9FA] px-3 py-2">
                        <div className="text-[11px] text-[#6B7280]">
                          Task Diberikan
                        </div>
                        <div className="mt-0.5 text-[14px] font-bold text-[#111827]">
                          {item.total_tasks} Task
                        </div>
                      </div>

                      <div className="rounded-lg bg-[#ECFDF5] px-3 py-2">
                        <div className="text-[11px] text-[#15803D]">
                          Sudah Selesai
                        </div>
                        <div className="mt-0.5 text-[14px] font-bold text-[#15803D]">
                          {item.done_tasks} Task
                        </div>
                      </div>

                      <div
                        className={`rounded-lg px-3 py-2 ${
                          remainingTasks > 0
                            ? 'bg-[#FEF3C7]/75'
                            : 'bg-[#F8F9FA]'
                        }`}
                      >
                        <div
                          className={`text-[11px] ${
                            remainingTasks > 0
                              ? 'text-[#B45309]'
                              : 'text-[#6B7280]'
                          }`}
                        >
                          Belum Selesai
                        </div>
                        <div
                          className={`mt-0.5 text-[14px] font-bold ${
                            remainingTasks > 0
                              ? 'text-[#B45309]'
                              : 'text-[#111827]'
                          }`}
                        >
                          {remainingTasks} Task
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="truncate text-[12px] text-[#6B7280]">
                        {isAllDone
                          ? `Semua task ${item.division.name} selesai`
                          : item.pending_progress_count
                            ? `${item.pending_progress_count} task menunggu ACC progres`
                            : `${item.percentage}% pekerjaan divisi selesai`}
                      </span>

                      <button
                        type="button"
                        onClick={() => setSelectedDivSummary(item)}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3 text-[12px] font-semibold text-white hover:bg-[#111827]"
                      >
                        <span>Lihat Task ({item.total_tasks})</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* 15C-R Modal Ringkasan Task Divisi */}
      <SoftModal
        open={Boolean(selectedDivSummary) && !selectedTask}
        title={
          selectedDivSummary
            ? `Ringkasan Task — ${selectedDivSummary.division.name}`
            : 'Ringkasan Task Divisi'
        }
        subtitle={prokerName}
        icon={<ClipboardList className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSelectedDivSummary(null)}
        footer={
          <button
            type="button"
            onClick={() => setSelectedDivSummary(null)}
            className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
          >
            Tutup
          </button>
        }
      >
        {selectedDivSummary ? (
          <div className="flex flex-col gap-2.5">
            {selectedDivSummary.tasks.length === 0 ? (
              <div className="py-6 text-center text-[13px] text-[#6B7280]">
                Belum ada task pada divisi ini.
              </div>
            ) : (
              selectedDivSummary.tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setSelectedTask(task)}
                  className="flex w-full items-center justify-between rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] px-3.5 py-2.5 text-left hover:bg-[#F3F4F6]"
                >
                  <div className="min-w-0 pr-3">
                    <div className="truncate text-[13px] font-semibold text-[#111827]">
                      {task.title}
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      Tenggat: {task.due_date ?? '—'}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      task.status === 'Done'
                        ? 'bg-[#ECFDF5] text-[#15803D]'
                        : task.status === 'On Progress'
                          ? 'bg-[#EFF6FF] text-[#2563EB]'
                          : 'bg-[#F3F4F6] text-[#4B5563]'
                    }`}
                  >
                    {task.status}
                  </span>
                </button>
              ))
            )}
          </div>
        ) : null}
      </SoftModal>

      {/* 15G Modal Detail Task Kanban */}
      <SoftModal
        open={Boolean(selectedTask)}
        title="Detail Task Kanban"
        subtitle={prokerName}
        icon={<CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="green"
        onClose={() => {
          setSelectedTask(null);
          setModalError(null);
        }}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setSelectedTask(null);
                setModalError(null);
              }}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Kembali ke Ringkasan
            </button>
            {selectedTask &&
            canManageProgress &&
            !isPaused &&
            selectedTask.status !== 'Done' &&
            (!selectedTask.is_all_divisions || canManageAllDivisionsTask) ? (
              <button
                type="button"
                disabled={accSubmitting}
                onClick={() => void handleAccTaskDone(selectedTask)}
                className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
              >
                {accSubmitting ? 'Memproses...' : 'ACC ke Done'}
              </button>
            ) : null}
          </>
        }
      >
        {selectedTask ? (
          <div className="flex flex-col gap-3 text-[13px]">
            {modalError ? (
              <div className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-[12px] font-medium text-[#DC2626]">
                {modalError}
              </div>
            ) : null}
            <div className="text-[16px] font-bold text-[#111827]">
              {selectedTask.title}
            </div>
            <div className="text-[12px] text-[#6B7280]">
              Status: {selectedTask.status} · Tenggat:{' '}
              {selectedTask.due_date ?? '—'}
            </div>
            <p className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3 text-[#4B5563]">
              {selectedTask.description ?? 'Tidak ada deskripsi tambahan.'}
            </p>
            <div className="border-t border-[#F3F4F6] pt-2 text-[12px] text-[#6B7280]">
              Pembuat: {selectedTask.creator_name}
            </div>
          </div>
        ) : null}
      </SoftModal>
    </div>
  );
}
