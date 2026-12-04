import { describe, expect, it } from 'vitest';
import {
  getLocalTodayDateKey,
  getMondayToSundayRange,
  isEventInDateRange,
  paginateItems,
  sortCalendarEventsFromToday,
  sortProkerTasksFromToday,
  type CalendarAgendaEventLike,
  type ProkerCalendarTaskLike,
} from '../../apps/erp/src/lib/calendar-agenda.js';

describe('calendar-agenda helpers', () => {
  it('computes local YYYY-MM-DD date key cleanly', () => {
    expect(getLocalTodayDateKey(new Date(2026, 11, 4, 23, 59))).toBe(
      '2026-12-04'
    );
    expect(getLocalTodayDateKey(new Date(2026, 0, 5, 0, 15))).toBe(
      '2026-01-05'
    );
  });

  it('computes Monday-to-Sunday week range across weekdays, Sundays, month boundaries, year boundaries, and leap years', () => {
    // Jumat 4 Des 2026 -> Senin 30 Nov s/d Minggu 6 Des 2026
    expect(getMondayToSundayRange(new Date(2026, 11, 4))).toEqual({
      startDateKey: '2026-11-30',
      endDateKey: '2026-12-06',
    });

    // Minggu 6 Des 2026 (getDay() === 0) -> tetap Senin 30 Nov s/d Minggu 6 Des 2026
    expect(getMondayToSundayRange(new Date(2026, 11, 6))).toEqual({
      startDateKey: '2026-11-30',
      endDateKey: '2026-12-06',
    });

    // Senin 30 Nov 2026 -> Senin 30 Nov s/d Minggu 6 Des 2026
    expect(getMondayToSundayRange(new Date(2026, 10, 30))).toEqual({
      startDateKey: '2026-11-30',
      endDateKey: '2026-12-06',
    });

    // Perbatasan tahun: Kamis 31 Des 2026 -> Senin 28 Des 2026 s/d Minggu 3 Jan 2027
    expect(getMondayToSundayRange(new Date(2026, 11, 31))).toEqual({
      startDateKey: '2026-12-28',
      endDateKey: '2027-01-03',
    });

    // Tahun kabisat: Selasa 29 Feb 2028 -> Senin 28 Feb s/d Minggu 5 Mar 2028
    expect(getMondayToSundayRange(new Date(2028, 1, 29))).toEqual({
      startDateKey: '2028-02-28',
      endDateKey: '2028-03-05',
    });
  });

  it('matches single-day and multi-day overlapping events inside Monday-to-Sunday range', () => {
    const week = { startDateKey: '2026-11-30', endDateKey: '2026-12-06' };

    expect(
      isEventInDateRange(
        { start_date: '2026-11-28', end_date: '2026-11-30' },
        week.startDateKey,
        week.endDateKey
      )
    ).toBe(true);
    expect(
      isEventInDateRange(
        { start_date: '2026-12-05', end_date: '2026-12-08' },
        week.startDateKey,
        week.endDateKey
      )
    ).toBe(true);
    expect(
      isEventInDateRange(
        { start_date: '2026-11-25', end_date: '2026-11-29' },
        week.startDateKey,
        week.endDateKey
      )
    ).toBe(false);
    expect(
      isEventInDateRange(
        { start_date: '2026-12-07', end_date: '2026-12-07' },
        week.startDateKey,
        week.endDateKey
      )
    ).toBe(false);
  });

  it('sorts Kalender Lab events starting from today ascending and places past events below as draft', () => {
    const sample: CalendarAgendaEventLike[] = [
      {
        id: 'past-1',
        title: 'Tes Awal Bulan',
        start_date: '2026-12-01',
        end_date: '2026-12-01',
      },
      {
        id: 'past-2',
        title: 'Evaluasi Kemarin',
        start_date: '2026-12-03',
        end_date: '2026-12-03',
      },
      {
        id: 'multi-ongoing',
        title: 'Bootcamp 3 Hari',
        start_date: '2026-12-03',
        end_date: '2026-12-05',
      },
      {
        id: 'today',
        title: 'ToT ATOLL',
        start_date: '2026-12-04',
        end_date: '2026-12-04',
      },
      {
        id: 'future-far',
        title: 'Rapat Akhir Tahun',
        start_date: '2026-12-20',
        end_date: '2026-12-20',
      },
    ];

    const sortedDay4 = sortCalendarEventsFromToday(sample, '2026-12-04');
    expect(sortedDay4.map((e) => [e.item.id, e.isPast])).toEqual([
      ['multi-ongoing', false],
      ['today', false],
      ['future-far', false],
      ['past-2', true],
      ['past-1', true],
    ]);

    // Saat hari berganti ke 2026-12-05, agenda 2026-12-04 otomatis turun ke draft bawah
    const sortedDay5 = sortCalendarEventsFromToday(sample, '2026-12-05');
    expect(sortedDay5.map((e) => [e.item.id, e.isPast])).toEqual([
      ['multi-ongoing', false],
      ['future-far', false],
      ['today', true],
      ['past-2', true],
      ['past-1', true],
    ]);
  });

  it('sorts Proker tasks from today ascending, past tasks below as draft, and null due_date last', () => {
    const sample: ProkerCalendarTaskLike[] = [
      { id: 't-null', title: 'Backlog Tanpa Tanggal', due_date: null, status: 'Pending' },
      { id: 't-past-old', title: 'Rundown Seminar', due_date: '2026-12-01', status: 'Done' },
      { id: 't-past-new', title: 'Upload Coming Soon', due_date: '2026-12-03', status: 'Done' },
      { id: 't-today-done', title: 'Checklist Venue', due_date: '2026-12-04', status: 'Done' },
      { id: 't-today-pending', title: 'Briefing Panitia', due_date: '2026-12-04', status: 'Pending' },
      { id: 't-future', title: 'Upload Poster Oprec', due_date: '2026-12-05', status: 'Pending' },
    ];

    const sorted = sortProkerTasksFromToday(sample, '2026-12-04');
    expect(sorted.map((t) => [t.item.id, t.isPast])).toEqual([
      ['t-today-pending', false],
      ['t-today-done', false],
      ['t-future', false],
      ['t-past-new', true],
      ['t-past-old', true],
      ['t-null', false],
    ]);
  });

  it('paginates with safe page clamping for Lab (6/page) and Proker (4/page)', () => {
    const tenItems = Array.from({ length: 10 }, (_, i) => i + 1);

    const labPage1 = paginateItems(tenItems, 1, 6);
    expect(labPage1).toEqual({
      items: [1, 2, 3, 4, 5, 6],
      currentPage: 1,
      totalPages: 2,
      totalItems: 10,
      startIndex: 0,
      endIndex: 6,
    });

    const labPage2Clamped = paginateItems(tenItems, 99, 6);
    expect(labPage2Clamped).toEqual({
      items: [7, 8, 9, 10],
      currentPage: 2,
      totalPages: 2,
      totalItems: 10,
      startIndex: 6,
      endIndex: 10,
    });

    const prokerPage2 = paginateItems(tenItems, 2, 4);
    expect(prokerPage2).toEqual({
      items: [5, 6, 7, 8],
      currentPage: 2,
      totalPages: 3,
      totalItems: 10,
      startIndex: 4,
      endIndex: 8,
    });

    const empty = paginateItems([], 3, 4);
    expect(empty).toEqual({
      items: [],
      currentPage: 1,
      totalPages: 1,
      totalItems: 0,
      startIndex: 0,
      endIndex: 0,
    });
  });
});
