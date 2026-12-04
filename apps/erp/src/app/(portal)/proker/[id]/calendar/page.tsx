'use client';

import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  ProkerSubnav,
  type ProkerSubnavAccessFlags,
} from '@/components/proker/proker-subnav';
import { Pagination } from '@/components/ui/pagination';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  getLocalTodayDateKey,
  paginateItems,
  sortProkerTasksFromToday,
} from '@/lib/calendar-agenda';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface ProkerDivision {
  id: string;
  name: string;
  color: string;
}

interface ProkerTaskCalendarItem {
  id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  status: 'Pending' | 'On Progress' | 'Done';
  creator_name: string;
  target_division_id: string | null;
  is_all_divisions?: boolean;
  division: ProkerDivision | null;
}

const WEEKDAYS = ['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'MIN'] as const;
const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

function buildMonthGrid(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  // Monday-first offset (Mon=0 ... Sun=6)
  const leadingCount = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: Array<{
    dateKey: string;
    dayNum: number;
    inMonth: boolean;
  }> = [];

  for (let i = leadingCount - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(year, monthIndex - 1, d);
    const key = `${prevDate.getFullYear()}-${String(
      prevDate.getMonth() + 1
    ).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ dateKey: key, dayNum: d, inMonth: false });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(
      d
    ).padStart(2, '0')}`;
    cells.push({ dateKey: key, dayNum: d, inMonth: true });
  }

  const trailing = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= trailing; d++) {
    const nextDate = new Date(year, monthIndex + 1, d);
    const key = `${nextDate.getFullYear()}-${String(
      nextDate.getMonth() + 1
    ).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ dateKey: key, dayNum: d, inMonth: false });
  }

  return cells;
}

export default function DetailProkerCalendarPage() {
  const params = useParams<{ id: string }>();
  const prokerId = params.id;

  const [divisionFilter, setDivisionFilter] = useState('ALL');
  const now = useMemo(() => new Date(), []);
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [taskPage, setTaskPage] = useState(1);
  const [selectedTask, setSelectedTask] =
    useState<ProkerTaskCalendarItem | null>(null);
  const [dueDateDraft, setDueDateDraft] = useState('');
  const [dueDateSaving, setDueDateSaving] = useState(false);
  const [dueDateError, setDueDateError] = useState<string | null>(null);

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
    divisions: ProkerDivision[];
    members: Array<{ id: string }>;
    tasks: ProkerTaskCalendarItem[];
    calendar_tasks?: ProkerTaskCalendarItem[];
    current_member_access?: ProkerSubnavAccessFlags & {
      can_view_all_divisions_calendar?: boolean;
      can_manage_calendar?: boolean;
      can_manage_all_divisions_task?: boolean;
    };
  }>(`/api/prokers/${prokerId}`, {
    topics: ['prokers'],
    staleTimeMs: 4000,
  });

  const canViewCalendar =
    prokerData?.current_member_access?.can_view_calendar !== false;
  const canViewAllDivisionsCalendar = Boolean(
    prokerData?.current_member_access?.can_view_all_divisions_calendar
  );
  const canManageCalendar = Boolean(
    prokerData?.current_member_access?.can_manage_calendar
  );
  const canManageAllDivisionsTask = Boolean(
    prokerData?.current_member_access?.can_manage_all_divisions_task
  );

  const prokerName = prokerData?.proker.name ?? 'Program Kerja';
  const prokerStatus = prokerData?.proker.status ?? 'BERJALAN';
  const isPaused = prokerStatus === 'PAUSED';
  const startDate = prokerData?.proker.start_date ?? null;
  const endDate = prokerData?.proker.end_date ?? null;
  const memberCount = prokerData?.members.length ?? 0;
  const divisions = useMemo(() => prokerData?.divisions ?? [], [prokerData]);
  const tasks = useMemo(
    () => prokerData?.calendar_tasks ?? prokerData?.tasks ?? [],
    [prokerData]
  );

  function openTaskModal(task: ProkerTaskCalendarItem) {
    setSelectedTask(task);
    setDueDateDraft(task.due_date ?? '');
    setDueDateError(null);
  }

  async function handleSaveDueDate() {
    if (!selectedTask) return;
    setDueDateSaving(true);
    setDueDateError(null);
    try {
      const res = await fetch(
        `/api/prokers/${prokerId}/tasks/${selectedTask.id}/due-date`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ due_date: dueDateDraft || null }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setDueDateError(data?.message ?? 'Gagal menyimpan tenggat waktu task');
        return;
      }
      setSelectedTask(null);
      invalidateTopics(['prokers', 'dashboard']);
      await refreshProker();
    } finally {
      setDueDateSaving(false);
    }
  }

  const filteredTasks = useMemo(() => {
    if (!canViewAllDivisionsCalendar) return tasks;
    return tasks.filter((t) => {
      if (divisionFilter === 'ALL') return true;
      if (divisionFilter === 'ALL_DIVISIONS') return Boolean(t.is_all_divisions);
      return t.target_division_id === divisionFilter;
    });
  }, [tasks, divisionFilter, canViewAllDivisionsCalendar]);

  const gridCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const panelTasks = useMemo(() => {
    if (selectedDateKey) {
      return filteredTasks.filter((t) => t.due_date === selectedDateKey);
    }
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
    const inMonth = filteredTasks.filter((t) =>
      t.due_date?.startsWith(prefix)
    );
    return inMonth.length > 0 ? inMonth : filteredTasks;
  }, [filteredTasks, selectedDateKey, viewYear, viewMonth]);

  const todayDateKey = getLocalTodayDateKey();

  const sortedPanelTasks = useMemo(
    () => sortProkerTasksFromToday(panelTasks, todayDateKey),
    [panelTasks, todayDateKey]
  );

  const paginatedTasks = useMemo(
    () => paginateItems(sortedPanelTasks, taskPage, 4),
    [sortedPanelTasks, taskPage]
  );

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
    setSelectedDateKey(null);
    setTaskPage(1);
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
    setSelectedDateKey(null);
    setTaskPage(1);
  }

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
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="h-[400px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] lg:col-span-8" />
          <div className="h-[400px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] lg:col-span-4" />
        </div>
      ) : prokerData && !canViewCalendar ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-8 text-center">
          <p className="text-[14px] font-semibold text-[#111827]">
            Akses Tab Calendar Dibatasi
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            Role Proker Anda tidak memiliki izin untuk melihat agenda kalender proker.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Calendar Grid */}
          <div className="min-w-0 space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Bulan sebelumnya"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F8F9FA]"
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
                </button>
                <h2 className="text-[16px] font-bold text-[#111827]">
                  {MONTHS_ID[viewMonth]} {viewYear}
                </h2>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="Bulan berikutnya"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F8F9FA]"
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                </button>
                <span className="text-[12px] font-medium text-[#6B7280]">
                  {filteredTasks.length} Task
                </span>
              </div>

              {canViewAllDivisionsCalendar ? (
                <select
                  aria-label="Filter Divisi Kalender"
                  value={divisionFilter}
                  onChange={(e) => {
                    setDivisionFilter(e.target.value);
                    setTaskPage(1);
                  }}
                  className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-[12px] font-medium text-[#111827]"
                >
                  <option value="ALL">Semua Divisi (Filter)</option>
                  <option value="ALL_DIVISIONS">Tugas Semua Divisi</option>
                  {divisions.map((div) => (
                    <option key={div.id} value={div.id}>
                      {div.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
              <div className="min-w-[520px] md:min-w-0">
                <div className="grid grid-cols-7 border-b border-[#E5E7EB] bg-[#F8F9FA] text-center text-[11px] font-semibold text-[#6B7280]">
                  {WEEKDAYS.map((day) => (
                    <div key={day} className="py-2">
                      {day}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 divide-x divide-y divide-[#EAECF0]">
                  {gridCells.map((cell) => {
                    const dayTasks = filteredTasks.filter(
                      (t) => t.due_date === cell.dateKey
                    );
                    const isSelected = selectedDateKey === cell.dateKey;
                    return (
                      <div
                        key={cell.dateKey}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedDateKey((prev) =>
                            prev === cell.dateKey ? null : cell.dateKey
                          );
                          setTaskPage(1);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedDateKey((prev) =>
                              prev === cell.dateKey ? null : cell.dateKey
                            );
                            setTaskPage(1);
                          }
                        }}
                        className={`min-h-[84px] cursor-pointer p-1.5 transition-colors ${
                          isSelected
                            ? 'bg-[#EFF6FF] ring-2 ring-[#2563EB] ring-inset'
                            : cell.inMonth
                              ? 'bg-white hover:bg-[#F8F9FA]'
                              : 'bg-[#F8F9FA]/60'
                        }`}
                      >
                        <div
                          className={`text-[11px] font-semibold ${
                            isSelected
                              ? 'text-[#2563EB]'
                              : cell.inMonth
                                ? 'text-[#111827]'
                                : 'text-[#9CA3AF]'
                          }`}
                        >
                          {cell.dayNum}
                        </div>
                        <div className="mt-1 space-y-1">
                          {dayTasks.map((t) => (
                            <div
                              key={t.id}
                              className="truncate rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{
                                backgroundColor: t.division
                                  ? `${t.division.color}18`
                                  : '#EFF6FF',
                                color: t.division?.color ?? '#2563EB',
                              }}
                            >
                              {t.status === 'Done' ? '✓ ' : ''}
                              {t.title}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Right Panel: Detail Agenda Task Proker (10E) */}
          <aside className="flex flex-col rounded-xl border border-[#E5E7EB] bg-white p-4 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-[#111827]">
                  Detail Agenda Task Proker
                </h3>
                <p className="mt-0.5 text-[12px] text-[#6B7280]">
                  {selectedDateKey
                    ? selectedDateKey
                    : `${MONTHS_ID[viewMonth]} ${viewYear}`}
                </p>
              </div>
              {selectedDateKey ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDateKey(null);
                    setTaskPage(1);
                  }}
                  className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                >
                  Semua
                </button>
              ) : null}
            </div>

            <div className="mt-3.5 flex-1 space-y-2.5">
              {paginatedTasks.totalItems === 0 ? (
                <div className="rounded-lg border border-dashed border-[#E5E7EB] py-8 text-center text-[12px] text-[#9CA3AF]">
                  {selectedDateKey
                    ? 'Tidak ada tenggat task pada tanggal ini.'
                    : 'Belum ada task dengan tenggat waktu.'}
                </div>
              ) : (
                paginatedTasks.items.map(({ item: t, isPast }) => (
                  <div
                    key={t.id}
                    className={`rounded-xl border border-[#E5E7EB] p-3 transition-opacity ${
                      isPast
                        ? 'bg-[#F8F9FA]/40 opacity-80 hover:opacity-100'
                        : 'bg-[#F8F9FA]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {t.division ? (
                        <span
                          className="rounded px-2 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: `${t.division.color}18`,
                            color: t.division.color,
                          }}
                        >
                          {t.division.name}
                        </span>
                      ) : t.is_all_divisions ? (
                        <span className="rounded bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-semibold text-[#2563EB]">
                          Semua Divisi
                        </span>
                      ) : (
                        <span />
                      )}
                      <div className="flex items-center gap-1.5">
                        {isPast ? (
                          <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6B7280]">
                            Draft
                          </span>
                        ) : null}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            t.status === 'Done'
                              ? 'bg-[#ECFDF5] text-[#15803D]'
                              : t.status === 'On Progress'
                                ? 'bg-[#FEF3C7] text-[#B45309]'
                                : 'bg-[#F3F4F6] text-[#4B5563]'
                          }`}
                        >
                          {t.status}
                        </span>
                      </div>
                    </div>

                    <div
                      className={`mt-2 text-[13px] ${
                        isPast
                          ? 'font-semibold text-[#4B5563]'
                          : 'font-bold text-[#111827]'
                      }`}
                    >
                      {t.title}
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#6B7280]">
                        {t.due_date ?? 'Tanpa tenggat'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openTaskModal(t)}
                        className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline"
                      >
                        <span>Buka Detail Task</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {paginatedTasks.totalPages > 1 ? (
              <div className="mt-4 border-t border-[#F3F4F6] pt-3">
                <Pagination
                  compact
                  showPageLabel
                  currentPage={paginatedTasks.currentPage}
                  totalPages={paginatedTasks.totalPages}
                  onPageChange={setTaskPage}
                />
              </div>
            ) : null}
          </aside>
        </div>
      )}

      {/* 15G Modal Detail Task */}
      <SoftModal
        open={Boolean(selectedTask)}
        title="Detail Task Kanban"
        subtitle={prokerName}
        icon={<CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSelectedTask(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setSelectedTask(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Tutup
            </button>
            {selectedTask &&
            canManageCalendar &&
            !isPaused &&
            (!selectedTask.is_all_divisions || canManageAllDivisionsTask) ? (
              <button
                type="button"
                disabled={dueDateSaving}
                onClick={() => void handleSaveDueDate()}
                className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
              >
                {dueDateSaving ? 'Menyimpan...' : 'Simpan Tenggat'}
              </button>
            ) : null}
          </>
        }
      >
        {selectedTask ? (
          <div className="flex flex-col gap-3 text-[13px]">
            {dueDateError ? (
              <div className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-[12px] font-medium text-[#DC2626]">
                {dueDateError}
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
            {canManageCalendar &&
            !isPaused &&
            (!selectedTask.is_all_divisions || canManageAllDivisionsTask) ? (
              <div className="flex flex-col gap-1.5 border-t border-[#F3F4F6] pt-2">
                <label
                  htmlFor="calendar-due-date"
                  className="text-[12px] font-semibold text-[#111827]"
                >
                  Atur Ulang Tenggat Waktu
                </label>
                <input
                  id="calendar-due-date"
                  type="date"
                  value={dueDateDraft}
                  onChange={(e) => setDueDateDraft(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
                />
              </div>
            ) : null}
            <div className="border-t border-[#F3F4F6] pt-2 text-[12px] text-[#6B7280]">
              Pembuat: {selectedTask.creator_name}
            </div>
          </div>
        ) : null}
      </SoftModal>
    </div>
  );
}
