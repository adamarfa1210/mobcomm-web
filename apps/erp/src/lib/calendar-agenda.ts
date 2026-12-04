export interface CalendarAgendaEventLike {
  id: string;
  title: string;
  start_date: string;
  end_date?: string | null;
}

export interface ProkerCalendarTaskLike {
  id: string;
  title: string;
  due_date: string | null;
  status: string;
}

export interface AgendaEntryWithMeta<T> {
  item: T;
  isPast: boolean;
}

export interface PaginationResult<T> {
  items: T[];
  currentPage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
}

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalTodayDateKey(now: Date = new Date()): string {
  return formatLocalDateKey(now);
}

/**
 * Menghitung rentang minggu berjalan dari Senin sampai Minggu berdasarkan tanggal lokal.
 */
export function getMondayToSundayRange(referenceDate: Date = new Date()): {
  startDateKey: string;
  endDateKey: string;
} {
  const dayOfWeek = referenceDate.getDay(); // 0 = Minggu, 1 = Senin, ..., 6 = Sabtu
  const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const monday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + offsetToMonday
  );
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6
  );

  return {
    startDateKey: formatLocalDateKey(monday),
    endDateKey: formatLocalDateKey(sunday),
  };
}

/**
 * Memeriksa apakah agenda (1 hari atau multi-hari) beririsan dengan rentang [startDateKey, endDateKey].
 */
export function isEventInDateRange(
  event: Pick<CalendarAgendaEventLike, 'start_date' | 'end_date'>,
  startDateKey: string,
  endDateKey: string
): boolean {
  const effectiveEnd = event.end_date || event.start_date;
  return effectiveEnd >= startDateKey && event.start_date <= endDateKey;
}

/**
 * Mengurutkan agenda Kalender Lab:
 * - Agenda hari ini & mendatang (effectiveEnd >= todayDateKey) di posisi atas (ascending).
 * - Agenda yang sudah lewat (effectiveEnd < todayDateKey) tetap ditampilkan di bawah sebagai draft (descending terbaru dulu).
 */
export function sortCalendarEventsFromToday<T extends CalendarAgendaEventLike>(
  events: readonly T[],
  todayDateKey: string
): Array<AgendaEntryWithMeta<T>> {
  const upcoming: T[] = [];
  const past: T[] = [];

  for (const ev of events) {
    const effectiveEnd = ev.end_date || ev.start_date;
    if (effectiveEnd >= todayDateKey) {
      upcoming.push(ev);
    } else {
      past.push(ev);
    }
  }

  upcoming.sort((a, b) => {
    const startCmp = a.start_date.localeCompare(b.start_date);
    if (startCmp !== 0) return startCmp;
    const endCmp = (a.end_date || a.start_date).localeCompare(
      b.end_date || b.start_date
    );
    if (endCmp !== 0) return endCmp;
    return a.title.localeCompare(b.title, 'id');
  });

  past.sort((a, b) => {
    const startCmp = b.start_date.localeCompare(a.start_date);
    if (startCmp !== 0) return startCmp;
    const endCmp = (b.end_date || b.start_date).localeCompare(
      a.end_date || a.start_date
    );
    if (endCmp !== 0) return endCmp;
    return a.title.localeCompare(b.title, 'id');
  });

  return [
    ...upcoming.map((item) => ({ item, isPast: false })),
    ...past.map((item) => ({ item, isPast: true })),
  ];
}

/**
 * Mengurutkan task Calendar Proker:
 * - Task hari ini & mendatang (due_date >= todayDateKey) di posisi atas (ascending; non-Done sebelum Done).
 * - Task yang sudah lewat (due_date < todayDateKey) di bawah sebagai draft (descending terbaru dulu).
 * - Task tanpa tenggat (due_date === null) di posisi paling akhir.
 */
export function sortProkerTasksFromToday<T extends ProkerCalendarTaskLike>(
  tasks: readonly T[],
  todayDateKey: string
): Array<AgendaEntryWithMeta<T>> {
  const upcoming: T[] = [];
  const past: T[] = [];
  const noDueDate: T[] = [];

  for (const task of tasks) {
    if (!task.due_date) {
      noDueDate.push(task);
    } else if (task.due_date >= todayDateKey) {
      upcoming.push(task);
    } else {
      past.push(task);
    }
  }

  upcoming.sort((a, b) => {
    const dateCmp = (a.due_date ?? '').localeCompare(b.due_date ?? '');
    if (dateCmp !== 0) return dateCmp;
    const doneCmp =
      (a.status === 'Done' ? 1 : 0) - (b.status === 'Done' ? 1 : 0);
    if (doneCmp !== 0) return doneCmp;
    return a.title.localeCompare(b.title, 'id');
  });

  past.sort((a, b) => {
    const dateCmp = (b.due_date ?? '').localeCompare(a.due_date ?? '');
    if (dateCmp !== 0) return dateCmp;
    return a.title.localeCompare(b.title, 'id');
  });

  noDueDate.sort((a, b) => a.title.localeCompare(b.title, 'id'));

  return [
    ...upcoming.map((item) => ({ item, isPast: false })),
    ...past.map((item) => ({ item, isPast: true })),
    ...noDueDate.map((item) => ({ item, isPast: false })),
  ];
}

/**
 * Memotong daftar item per halaman dengan clamping halaman aman 1..totalPages.
 */
export function paginateItems<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number
): PaginationResult<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const safeRequested =
    Number.isFinite(requestedPage) && requestedPage >= 1
      ? Math.floor(requestedPage)
      : 1;
  const currentPage = Math.min(safeRequested, totalPages);
  const startIndex = (currentPage - 1) * safePageSize;
  const sliced = items.slice(startIndex, startIndex + safePageSize);
  const endIndex = totalItems === 0 ? 0 : startIndex + sliced.length;

  return {
    items: sliced,
    currentPage,
    totalPages,
    totalItems,
    startIndex,
    endIndex,
  };
}
