'use client';

import type { CalendarCategoryDto, CalendarEventDto } from '@mobcomm/shared';
import {
  CalendarPlus,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { Pagination } from '@/components/ui/pagination';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  getLocalTodayDateKey,
  getMondayToSundayRange,
  isEventInDateRange,
  paginateItems,
  sortCalendarEventsFromToday,
} from '@/lib/calendar-agenda';
import { resolveCategoryStyleByName } from '@/lib/calendar-categories';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

const WEEKDAYS = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'] as const;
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
const DAYS_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

function buildCalendarGrid(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  // Sunday-first offset (Min=0 ... Sab=6), matching Figcraft 11
  const leadingCount = firstDay.getDay();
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

function formatReadableDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const dayName = DAYS_SHORT_ID[d.getDay()] ?? '';
  const monthShort = (MONTHS_ID[d.getMonth()] ?? '').slice(0, 3);
  return `${dayName}, ${d.getDate()} ${monthShort}`;
}

function getTodayParts() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = String(now.getDate()).padStart(2, '0');
  const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${day}`;
  return { year, month, dateKey };
}

export default function KalenderLabPage() {
  const { permissions } = useAuth();
  const canCrud = permissions['kalender.lab'] === 'CRUD';
  const initialToday = useMemo(() => getTodayParts(), []);

  const [viewYear, setViewYear] = useState(initialToday.year);
  const [viewMonth, setViewMonth] = useState(initialToday.month);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(
    initialToday.dateKey
  );
  const [agendaScope, setAgendaScope] = useState<'ALL' | 'THIS_WEEK'>('ALL');
  const [agendaPage, setAgendaPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15U Modal Tambah / Edit Agenda
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventDto | null>(
    null
  );
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Rapat Internal');
  const [startDate, setStartDate] = useState(initialToday.dateKey);
  const [endDate, setEndDate] = useState(initialToday.dateKey);
  const [location, setLocation] = useState('Lab Mobcomm TULT 0604');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // 15V Modal Detail Agenda
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventDto | null>(
    null
  );

  // 15W Modal Konfirmasi Hapus Agenda
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const {
    data: calendarData,
    isLoading: loading,
    refresh: loadCalendar,
  } = useRealtimeQuery<{
    events: CalendarEventDto[];
    categories?: CalendarCategoryDto[];
  }>('/api/calendar', {
    topics: ['calendar', 'settings'],
    staleTimeMs: 5000,
  });

  const events = useMemo(() => calendarData?.events ?? [], [calendarData]);
  const categories = useMemo(
    () => calendarData?.categories ?? [],
    [calendarData]
  );

  const gridCells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const todayDateKey = getLocalTodayDateKey();
  const weekRange = getMondayToSundayRange();

  const sortedPanelEvents = useMemo(() => {
    const scoped =
      agendaScope === 'THIS_WEEK'
        ? events.filter((ev) =>
            isEventInDateRange(
              ev,
              weekRange.startDateKey,
              weekRange.endDateKey
            )
          )
        : events;
    return sortCalendarEventsFromToday(scoped, todayDateKey);
  }, [
    events,
    agendaScope,
    weekRange.startDateKey,
    weekRange.endDateKey,
    todayDateKey,
  ]);

  const paginatedAgenda = useMemo(
    () => paginateItems(sortedPanelEvents, agendaPage, 6),
    [sortedPanelEvents, agendaPage]
  );

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleGoToday() {
    const today = getTodayParts();
    setViewYear(today.year);
    setViewMonth(today.month);
    setSelectedDateKey(today.dateKey);
  }

  function openCreateModal() {
    const fallbackDate = selectedDateKey || getTodayParts().dateKey;
    setEditingEvent(null);
    setTitle('');
    setCategory(categories[0]?.name ?? 'Agenda Lab');
    setStartDate(fallbackDate);
    setEndDate(fallbackDate);
    setLocation('Lab Mobcomm TULT 0604');
    setDescription('');
    setFormModalOpen(true);
  }

  function openEditModal(ev: CalendarEventDto) {
    setSelectedEvent(null);
    setEditingEvent(ev);
    setTitle(ev.title);
    setCategory(ev.category || categories[0]?.name || 'Agenda Lab');
    setStartDate(ev.start_date);
    setEndDate(ev.end_date);
    setLocation(ev.location ?? '');
    setDescription(ev.description ?? '');
    setFormModalOpen(true);
  }

  async function handleSaveEvent() {
    if (title.trim().length < 3) {
      setFeedback({
        type: 'error',
        text: 'Judul agenda minimal 3 karakter',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const url = editingEvent
        ? `/api/calendar/${editingEvent.id}`
        : '/api/calendar';
      const method = editingEvent ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: title.trim(),
          category,
          start_date: startDate,
          end_date: endDate,
          location: location.trim() || null,
          description: description.trim() || null,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyimpan agenda ke Google Calendar',
        });
        return;
      }

      setFormModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingEvent
          ? 'Agenda Google Calendar berhasil diperbarui.'
          : 'Agenda baru berhasil ditambahkan ke Google Calendar Lab.',
      });
      invalidateTopics(['calendar', 'dashboard']);
      await loadCalendar();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!selectedEvent) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/calendar/${selectedEvent.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setDeleteConfirmOpen(false);
        setSelectedEvent(null);
        setFeedback({
          type: 'success',
          text: 'Agenda telah dihapus dari Google Calendar Lab.',
        });
        invalidateTopics(['calendar', 'dashboard']);
        await loadCalendar();
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Kalender Lab
        </h1>

        {canCrud ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3.5 text-[13px] font-semibold text-white hover:bg-[#111827]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Tambah Agenda</span>
          </button>
        ) : null}
      </div>

      {feedback ? (
        <div
          className={`rounded-lg px-4 py-2.5 text-[13px] font-medium ${
            feedback.type === 'success'
              ? 'bg-[#ECFDF5] text-[#15803D]'
              : 'bg-[#FEF2F2] text-[#DC2626]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {loading ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="h-[460px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] lg:col-span-8" />
          <div className="h-[460px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] lg:col-span-4" />
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Calendar Card (11. Calendar Lab) */}
          <section className="min-w-0 rounded-xl border border-[#E5E7EB] bg-white p-4 sm:p-5 lg:col-span-8">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="text-[16px] font-bold text-[#111827]">
                  {MONTHS_ID[viewMonth]} {viewYear}
                </h2>
                <div className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#111827]">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    aria-label="Bulan sebelumnya"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={handleGoToday}
                    className="rounded-md px-2 py-1 hover:bg-[#F3F4F6]"
                  >
                    Hari Ini
                  </button>
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    aria-label="Bulan berikutnya"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  >
                    <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              <span className="text-[12px] font-medium text-[#6B7280]">
                {events.length} Agenda
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#E5E7EB]">
              <div className="min-w-[520px] md:min-w-0">
                <div className="grid grid-cols-7 border-b border-[#E5E7EB] bg-[#F8F9FA] text-center text-[11px] font-semibold text-[#6B7280]">
                  {WEEKDAYS.map((day) => (
                    <div key={day} className="py-2.5">
                      {day}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 divide-x divide-y divide-[#EAECF0]">
                  {gridCells.map((cell) => {
                    const dayEvents = events.filter(
                      (e) =>
                        e.start_date <= cell.dateKey &&
                        (e.end_date || e.start_date) >= cell.dateKey
                    );
                    const isSelected = selectedDateKey === cell.dateKey;

                    return (
                      <div
                        key={cell.dateKey}
                        onClick={() => setSelectedDateKey(cell.dateKey)}
                        className={`min-h-[92px] cursor-pointer p-2 transition-colors ${
                          cell.inMonth ? 'bg-white' : 'bg-[#F8F9FA]/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold ${
                              isSelected
                                ? 'bg-[#111827] text-white'
                                : cell.inMonth
                                  ? 'text-[#111827]'
                                  : 'text-[#9CA3AF]'
                            }`}
                          >
                            {cell.dayNum}
                          </span>
                        </div>

                        <div className="mt-1.5 space-y-1">
                          {dayEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedEvent(ev);
                              }}
                              className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-semibold transition-colors ${
                                resolveCategoryStyleByName(
                                  ev.category,
                                  categories
                                ).chipClass
                              }`}
                            >
                              {ev.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Right Panel: Agenda Lab */}
          <aside className="flex flex-col rounded-xl border border-[#E5E7EB] bg-white p-4 sm:p-5 lg:col-span-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-bold text-[#111827]">
                  Agenda Lab
                </h2>

                <div
                  role="group"
                  aria-label="Filter rentang agenda lab"
                  className="inline-flex shrink-0 rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setAgendaScope('ALL');
                      setAgendaPage(1);
                    }}
                    aria-pressed={agendaScope === 'ALL'}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      agendaScope === 'ALL'
                        ? 'bg-[#1E242B] text-white'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAgendaScope('THIS_WEEK');
                      setAgendaPage(1);
                    }}
                    aria-pressed={agendaScope === 'THIS_WEEK'}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      agendaScope === 'THIS_WEEK'
                        ? 'bg-[#1E242B] text-white'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    Minggu Ini
                  </button>
                </div>
              </div>

              {agendaScope === 'THIS_WEEK' ? (
                <p className="text-[11px] text-[#6B7280]">
                  Sen–Min: {formatReadableDate(weekRange.startDateKey)} –{' '}
                  {formatReadableDate(weekRange.endDateKey)}
                </p>
              ) : null}
            </div>

            <div className="mt-4 flex-1 space-y-2.5">
              {paginatedAgenda.totalItems === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E5E7EB] py-10 text-center text-[12px] text-[#6B7280]">
                  {agendaScope === 'THIS_WEEK'
                    ? 'Tidak ada agenda pada minggu ini (Senin–Minggu).'
                    : 'Belum ada agenda terjadwal.'}
                </div>
              ) : (
                paginatedAgenda.items.map(({ item: ev, isPast }) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className={`block w-full rounded-xl border p-3.5 text-left transition-colors ${
                      isPast
                        ? 'border-[#EAECF0] bg-[#F8F9FA]/40 opacity-75 hover:bg-[#F3F4F6]/80 hover:opacity-100'
                        : 'border-[#EAECF0] bg-[#F8F9FA]/80 hover:bg-[#F3F4F6]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className={`text-[13px] ${
                          isPast
                            ? 'font-semibold text-[#4B5563]'
                            : 'font-bold text-[#111827]'
                        }`}
                      >
                        {ev.title}
                      </div>
                      {isPast ? (
                        <span className="shrink-0 rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6B7280]">
                          Draft
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 text-[12px] text-[#6B7280]">
                      {ev.end_date && ev.end_date !== ev.start_date
                        ? `${formatReadableDate(ev.start_date)} – ${formatReadableDate(ev.end_date)}`
                        : formatReadableDate(ev.start_date)}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </div>
                  </button>
                ))
              )}
            </div>

            {paginatedAgenda.totalPages > 1 ? (
              <div className="mt-4 border-t border-[#F3F4F6] pt-3">
                <Pagination
                  compact
                  showPageLabel
                  currentPage={paginatedAgenda.currentPage}
                  totalPages={paginatedAgenda.totalPages}
                  onPageChange={setAgendaPage}
                />
              </div>
            ) : null}
          </aside>
        </div>
      )}

      {/* 15U Modal Tambah / Edit Agenda */}
      <SoftModal
        open={formModalOpen}
        title={editingEvent ? 'Edit Agenda Lab' : 'Tambah Agenda Lab'}
        subtitle="Sinkron ke Google Calendar Lab"
        icon={<CalendarPlus className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setFormModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSaveEvent()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Agenda'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-title"
              className="text-[13px] font-medium text-[#111827]"
            >
              Judul Agenda *
            </label>
            <input
              id="cal-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Rapat Koordinasi BPH Mobcomm"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-cat"
              className="text-[13px] font-medium text-[#111827]"
            >
              Kategori
            </label>
            <select
              id="cal-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                </option>
              ))}
              {category &&
              !categories.some(
                (cat) =>
                  cat.name.trim().toLowerCase() === category.trim().toLowerCase()
              ) ? (
                <option value={category}>
                  {category}
                  {categories.length > 0 ? ' (Kategori tersimpan)' : ''}
                </option>
              ) : null}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-start"
              className="text-[13px] font-medium text-[#111827]"
            >
              Tanggal Mulai *
            </label>
            <input
              id="cal-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-end"
              className="text-[13px] font-medium text-[#111827]"
            >
              Tanggal Selesai *
            </label>
            <input
              id="cal-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-loc"
              className="text-[13px] font-medium text-[#111827]"
            >
              Lokasi
            </label>
            <input
              id="cal-loc"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Contoh: Lab Mobcomm TULT 0604"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-desc"
              className="text-[13px] font-medium text-[#111827]"
            >
              Deskripsi
            </label>
            <textarea
              id="cal-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Catatan agenda..."
              className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
            />
          </div>
        </div>
      </SoftModal>

      {/* 15V Modal Detail Agenda */}
      <SoftModal
        open={Boolean(selectedEvent) && !deleteConfirmOpen}
        title="Detail Agenda Lab"
        subtitle={selectedEvent?.category}
        icon={<CalendarRange className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSelectedEvent(null)}
        leftFooter={
          selectedEvent && canCrud ? (
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2]"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Hapus</span>
            </button>
          ) : undefined
        }
        footer={
          selectedEvent && canCrud ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => openEditModal(selectedEvent)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Edit Agenda</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setSelectedEvent(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Tutup
            </button>
          )
        }
      >
        {selectedEvent ? (
          <div className="flex flex-col gap-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                  resolveCategoryStyleByName(selectedEvent.category, categories)
                    .badgeClass
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: resolveCategoryStyleByName(
                      selectedEvent.category,
                      categories
                    ).dotColor,
                  }}
                />
                <span>{selectedEvent.category}</span>
              </span>
            </div>
            <div className="text-[16px] font-bold text-[#111827]">
              {selectedEvent.title}
            </div>
            <div className="text-[12px] text-[#6B7280]">
              {selectedEvent.start_date} s/d {selectedEvent.end_date}
            </div>
            {selectedEvent.location ? (
              <div className="inline-flex items-center gap-1.5 text-[12px] text-[#4B5563]">
                <MapPin className="h-3.5 w-3.5" />
                <span>{selectedEvent.location}</span>
              </div>
            ) : null}
            <p className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3 text-[#4B5563]">
              {selectedEvent.description ?? 'Tidak ada deskripsi tambahan.'}
            </p>
          </div>
        ) : null}
      </SoftModal>

      {/* 15W Modal Konfirmasi Hapus Agenda */}
      <SoftModal
        open={deleteConfirmOpen}
        title="Yakin hapus agenda ini?"
        subtitle={selectedEvent?.title}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeleteConfirmOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {deleting ? 'Menghapus...' : 'Hapus Agenda'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-[#4B5563]">
          Agenda{' '}
          <span className="font-semibold text-[#111827]">
            {selectedEvent?.title}
          </span>{' '}
          akan dihapus permanen dari Google Calendar Lab.
        </p>
      </SoftModal>
    </div>
  );
}
