import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALENDAR_HOURS,
  buildAppointmentDateTime,
  formatMonthTitle,
  formatWeekRange,
  getMonthGridDays,
  getWeekDays,
  groupAppointmentsByDate,
  groupAppointmentsByDayAndHour,
  parseAppointmentDate,
  rescheduleAppointmentDate,
  shiftDateKey,
  shiftMonth,
} from '../src/lib/appointmentCalendar';
import type { Row } from '../src/lib/types';

test('parseAppointmentDate extracts local dateKey, HH:mm time, and defaults date-only values to 09:00', () => {
  assert.deepEqual(parseAppointmentDate('2026-11-28T14:15'), {
    dateKey: '2026-11-28',
    time: '14:15',
    hour: 14,
    minute: 15,
  });

  assert.deepEqual(parseAppointmentDate('2026-11-28'), {
    dateKey: '2026-11-28',
    time: '09:00',
    hour: 9,
    minute: 0,
  });

  assert.equal(parseAppointmentDate(''), null);
  assert.equal(parseAppointmentDate('not-a-date'), null);
});

test('rescheduleAppointmentDate preserves time on day drops and updates time on hourly slot drops', () => {
  // Month view drop: move to new date while keeping existing 14:15 time
  assert.equal(
    rescheduleAppointmentDate('2026-11-28T14:15', '2026-12-03'),
    '2026-12-03T14:15',
  );

  // Week view slot drop: move to new date AND new time
  assert.equal(
    rescheduleAppointmentDate('2026-11-28T14:15', '2026-11-30', '10:00'),
    '2026-11-30T10:00',
  );

  // Fallback time when original value had no time
  assert.equal(
    rescheduleAppointmentDate('', '2026-11-29'),
    '2026-11-29T09:00',
  );

  assert.equal(buildAppointmentDateTime('2026-11-29', '8:30'), '2026-11-29T08:30');
});

test('getMonthGridDays and getWeekDays build Monday-first grids with accurate today flags and navigation', () => {
  // November 2026 starts on Sunday -> 6 leading days (Mon 26 Oct .. Sat 31 Oct) + 30 days = 36 -> 42 cells
  const novGrid = getMonthGridDays(2026, 10, '2026-11-28');
  assert.equal(novGrid.length, 42);
  assert.equal(novGrid[0].dateKey, '2026-10-26');
  assert.equal(novGrid[0].inCurrentMonth, false);
  assert.equal(novGrid[6].dateKey, '2026-11-01');
  assert.equal(novGrid[6].inCurrentMonth, true);
  assert.equal(novGrid.filter((d) => d.isToday).map((d) => d.dateKey)[0], '2026-11-28');

  // Week containing Saturday 2026-11-28 runs Mon 23 Nov .. Sun 29 Nov 2026
  const week = getWeekDays('2026-11-28', '2026-11-28');
  assert.equal(week.length, 7);
  assert.equal(week[0].dateKey, '2026-11-23');
  assert.equal(week[6].dateKey, '2026-11-29');
  assert.equal(week[5].isToday, true);

  assert.equal(shiftDateKey('2026-11-28', 7), '2026-12-05');
  assert.equal(shiftDateKey('2026-11-28', -7), '2026-11-21');
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, monthIndex: 0 });
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, monthIndex: 11 });

  assert.match(formatMonthTitle(2026, 10), /November 2026/);
  assert.match(formatWeekRange(week), /23 Nov.*29 Nov 2026/);
});

test('groupAppointmentsByDate and groupAppointmentsByDayAndHour sort chronologically and clamp off-hour slots', () => {
  const rows: Row[] = [
    { id: 'a1', patientName: 'Late', date: '2026-11-28T21:30' },
    { id: 'a2', patientName: 'Morning', date: '2026-11-28T09:30' },
    { id: 'a3', patientName: 'Early', date: '2026-11-28T06:15' },
    { id: 'a4', patientName: 'NextDay', date: '2026-11-29T11:00' },
  ];

  const byDate = groupAppointmentsByDate(rows);
  assert.deepEqual(
    byDate.get('2026-11-28')?.map((r) => r.id),
    ['a3', 'a2', 'a1'],
  );
  assert.deepEqual(
    byDate.get('2026-11-29')?.map((r) => r.id),
    ['a4'],
  );

  const bySlot = groupAppointmentsByDayAndHour(rows, CALENDAR_HOURS);
  // 06:15 clamps to minHour (8), 21:30 clamps to maxHour (18)
  assert.deepEqual(bySlot.get('2026-11-28__8')?.map((r) => r.id), ['a3']);
  assert.deepEqual(bySlot.get('2026-11-28__9')?.map((r) => r.id), ['a2']);
  assert.deepEqual(bySlot.get('2026-11-28__18')?.map((r) => r.id), ['a1']);
  assert.deepEqual(bySlot.get('2026-11-29__11')?.map((r) => r.id), ['a4']);
});
