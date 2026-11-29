'use client';

import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ProkerSubnav } from '@/components/proker/proker-subnav';
import { SoftModal } from '@/components/ui/soft-modal';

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
  target_division_id: string;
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

  const [prokerName, setProkerName] = useState('Program Kerja');
  const [prokerStatus, setProkerStatus] = useState('BERJALAN');
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState<string | null>(null);
  const [memberCount, setMemberCount] = useState(0);
  const [divisions, setDivisions] = useState<ProkerDivision[]>([]);
  const [tasks, setTasks] = useState<ProkerTaskCalendarItem[]>([]);
  const [divisionFilter, setDivisionFilter] = useState('ALL');
  const [viewYear, setViewYear] = useState(2026);
  const [viewMonth, setViewMonth] = useState(11); // December 2026
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] =
    useState<ProkerTaskCalendarItem | null>(null);
  const [loading, setLoading] = useState(true);

  const loadCalendarTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/prokers/${prokerId}`, {
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as {
          proker: {
            name: string;
            status: string;
            start_date: string | null;
            end_date: string | null;
          };
          divisions: ProkerDivision[];
          members: Array<{ id: string }>;
          tasks: ProkerTaskCalendarItem[];
        };
        setProkerName(data.proker.name);
        setProkerStatus(data.proker.status);
        setStartDate(data.proker.start_date);
        setEndDate(data.proker.end_date);
        setDivisions(data.divisions ?? []);
        setMemberCount((data.members ?? []).length);
        setTasks(data.tasks ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [prokerId]);

  useEffect(() => {
    void loadCalendarTasks();
  }, [loadCalendarTasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter(
      (t) =>
        divisionFilter === 'ALL' || t.target_division_id === divisionFilter
    );
  }, [tasks, divisionFilter]);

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

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
    setSelectedDateKey(null);
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
    setSelectedDateKey(null);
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
      />

      {loading ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="h-[400px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] lg:col-span-8" />
          <div className="h-[400px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] lg:col-span-4" />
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

              <select
                aria-label="Filter Divisi Kalender"
                value={divisionFilter}
                onChange={(e) => setDivisionFilter(e.target.value)}
                className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-[12px] font-medium text-[#111827]"
              >
                <option value="ALL">Semua Divisi</option>
                {divisions.map((div) => (
                  <option key={div.id} value={div.id}>
                    {div.name}
                  </option>
                ))}
              </select>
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
                        onClick={() =>
                          setSelectedDateKey((prev) =>
                            prev === cell.dateKey ? null : cell.dateKey
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedDateKey((prev) =>
                              prev === cell.dateKey ? null : cell.dateKey
                            );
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
          <aside className="rounded-xl border border-[#E5E7EB] bg-white p-4 lg:col-span-4">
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
                  onClick={() => setSelectedDateKey(null)}
                  className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                >
                  Semua
                </button>
              ) : null}
            </div>

            <div className="mt-3.5 space-y-2.5">
              {panelTasks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#E5E7EB] py-8 text-center text-[12px] text-[#9CA3AF]">
                  Tidak ada tenggat task pada tanggal ini.
                </div>
              ) : (
                panelTasks.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]/60 p-3"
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
                      ) : (
                        <span />
                      )}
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

                    <div className="mt-2 text-[13px] font-bold text-[#111827]">
                      {t.title}
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#6B7280]">
                        {t.due_date ?? 'Tanpa tenggat'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedTask(t)}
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
          <button
            type="button"
            onClick={() => setSelectedTask(null)}
            className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
          >
            Tutup
          </button>
        }
      >
        {selectedTask ? (
          <div className="flex flex-col gap-3 text-[13px]">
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
