import type { Row } from './types';

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const CALENDAR_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;

export interface CalendarDayCell {
  dateKey: string; // YYYY-MM-DD
  dayNumber: number;
  weekdayIndex: number; // 0 = Mon ... 6 = Sun
  inCurrentMonth: boolean;
  isToday: boolean;
}

export interface ParsedAppointmentDate {
  dateKey: string; // YYYY-MM-DD
  time: string; // HH:mm
  hour: number;
  minute: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Formats local year, 0-based monthIndex, and day into YYYY-MM-DD without UTC drift. */
export function formatDateKey(year: number, monthIndex: number, day: number): string {
  const d = new Date(year, monthIndex, day);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Parses YYYY-MM-DD into local numeric calendar components. */
export function parseDateKey(dateKey: string): { year: number; monthIndex: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const check = new Date(year, monthIndex, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== monthIndex ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, monthIndex, day };
}

/** Parses appointment date strings (YYYY-MM-DDTHH:mm, YYYY-MM-DD HH:mm, or YYYY-MM-DD). */
export function parseAppointmentDate(raw: unknown): ParsedAppointmentDate | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;

  const localMatch = /^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}):(\d{2}))?/.exec(text);
  if (localMatch) {
    const dateKey = localMatch[1];
    if (!parseDateKey(dateKey)) return null;
    const hour = localMatch[2] !== undefined ? Math.min(23, Math.max(0, Number(localMatch[2]))) : 9;
    const minute = localMatch[3] !== undefined ? Math.min(59, Math.max(0, Number(localMatch[3]))) : 0;
    return {
      dateKey,
      time: `${pad2(hour)}:${pad2(minute)}`,
      hour,
      minute,
    };
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  const dateKey = formatDateKey(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const hour = parsed.getHours();
  const minute = parsed.getMinutes();
  return {
    dateKey,
    time: `${pad2(hour)}:${pad2(minute)}`,
    hour,
    minute,
  };
}

/** Builds a datetime-local compatible string (YYYY-MM-DDTHH:mm). */
export function buildAppointmentDateTime(dateKey: string, time = '09:00'): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  const hh = match ? pad2(Math.min(23, Math.max(0, Number(match[1])))) : '09';
  const mm = match ? pad2(Math.min(59, Math.max(0, Number(match[2])))) : '00';
  return `${dateKey}T${hh}:${mm}`;
}

/**
 * Computes the rescheduled datetime-local value when dropping an appointment onto a new day
 * (preserving its current time) or onto a specific day + time slot.
 */
export function rescheduleAppointmentDate(
  currentRaw: unknown,
  targetDateKey: string,
  targetTime?: string,
): string {
  if (targetTime) {
    return buildAppointmentDateTime(targetDateKey, targetTime);
  }
  const existing = parseAppointmentDate(currentRaw);
  const preservedTime = existing ? existing.time : '09:00';
  return buildAppointmentDateTime(targetDateKey, preservedTime);
}

/** Shifts a YYYY-MM-DD date key forward or backward by N days safely in local time. */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const parts = parseDateKey(dateKey);
  if (!parts) return dateKey;
  return formatDateKey(parts.year, parts.monthIndex, parts.day + deltaDays);
}

/** Shifts a (year, monthIndex) pair by deltaMonths cleanly across year boundaries. */
export function shiftMonth(
  year: number,
  monthIndex: number,
  deltaMonths: number,
): { year: number; monthIndex: number } {
  const d = new Date(year, monthIndex + deltaMonths, 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

/** Returns Monday-first index (0 = Mon ... 6 = Sun) for a JS Date. */
function mondayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

/** Builds the complete Monday-start month calendar grid (35 or 42 cells). */
export function getMonthGridDays(
  year: number,
  monthIndex: number,
  todayKey: string,
): CalendarDayCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const leadDays = mondayIndex(firstOfMonth);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = leadDays + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const offsetDay = 1 - leadDays + i;
    const d = new Date(year, monthIndex, offsetDay);
    const dateKey = formatDateKey(d.getFullYear(), d.getMonth(), d.getDate());
    cells.push({
      dateKey,
      dayNumber: d.getDate(),
      weekdayIndex: i % 7,
      inCurrentMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
      isToday: dateKey === todayKey,
    });
  }
  return cells;
}

/** Returns the 7 Monday–Sunday days for the week containing anchorDateKey. */
export function getWeekDays(anchorDateKey: string, todayKey: string): CalendarDayCell[] {
  const parts = parseDateKey(anchorDateKey) ?? parseDateKey(todayKey);
  if (!parts) return [];
  const anchor = new Date(parts.year, parts.monthIndex, parts.day);
  const offsetToMonday = -mondayIndex(anchor);

  const days: CalendarDayCell[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(parts.year, parts.monthIndex, parts.day + offsetToMonday + i);
    const dateKey = formatDateKey(d.getFullYear(), d.getMonth(), d.getDate());
    days.push({
      dateKey,
      dayNumber: d.getDate(),
      weekdayIndex: i,
      inCurrentMonth: d.getMonth() === parts.monthIndex,
      isToday: dateKey === todayKey,
    });
  }
  return days;
}

/** Groups appointment rows by YYYY-MM-DD and sorts each day chronologically. */
export function groupAppointmentsByDate(rows: Row[]): Map<string, Row[]> {
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    const parsed = parseAppointmentDate(row.date);
    if (!parsed) continue;
    const bucket = map.get(parsed.dateKey);
    if (bucket) {
      bucket.push(row);
    } else {
      map.set(parsed.dateKey, [row]);
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
  }
  return map;
}

/**
 * Groups appointments by `${dateKey}__${slotHour}` for hourly week scheduling.
 * Appointments outside the displayed hour window clamp to the first or last hour slot
 * so no clinic appointment is ever hidden in week view.
 */
export function groupAppointmentsByDayAndHour(
  rows: Row[],
  hours: readonly number[] = CALENDAR_HOURS,
): Map<string, Row[]> {
  const minHour = hours[0] ?? 8;
  const maxHour = hours[hours.length - 1] ?? 18;
  const map = new Map<string, Row[]>();

  for (const row of rows) {
    const parsed = parseAppointmentDate(row.date);
    if (!parsed) continue;
    const clampedHour = Math.min(maxHour, Math.max(minHour, parsed.hour));
    const slotKey = `${parsed.dateKey}__${clampedHour}`;
    const bucket = map.get(slotKey);
    if (bucket) {
      bucket.push(row);
    } else {
      map.set(slotKey, [row]);
    }
  }

  for (const list of map.values()) {
    list.sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
  }
  return map;
}

/** Formats an hour integer as 24-hour HH:00 (e.g., 9 -> "09:00"). */
export function formatHourLabel(hour: number): string {
  return `${pad2(hour)}:00`;
}

/** Formats a month heading (e.g., "November 2026"). */
export function formatMonthTitle(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleString('en-GB', {
    month: 'long',
    year: 'numeric',
  });
}

/** Formats a concise week range header (e.g., "23 Nov – 29 Nov 2026"). */
export function formatWeekRange(days: CalendarDayCell[]): string {
  if (days.length === 0) return '';
  const first = parseDateKey(days[0].dateKey);
  const last = parseDateKey(days[days.length - 1].dateKey);
  if (!first || !last) return '';

  const startDate = new Date(first.year, first.monthIndex, first.day);
  const endDate = new Date(last.year, last.monthIndex, last.day);

  const startStr = startDate.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(first.year !== last.year ? { year: 'numeric' } : {}),
  });
  const endStr = endDate.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${startStr} – ${endStr}`;
}
