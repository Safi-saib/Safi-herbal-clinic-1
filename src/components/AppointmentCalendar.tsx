import { useMemo, useRef, useState, type DragEvent } from 'react';
import { ChevronLeft, ChevronRight, GripVertical, Plus } from 'lucide-react';
import type { Row } from '../lib/types';
import {
  CALENDAR_HOURS,
  WEEKDAY_LABELS,
  formatHourLabel,
  formatMonthTitle,
  formatWeekRange,
  getMonthGridDays,
  getWeekDays,
  groupAppointmentsByDate,
  groupAppointmentsByDayAndHour,
  parseAppointmentDate,
  parseDateKey,
  shiftDateKey,
  shiftMonth,
} from '../lib/appointmentCalendar';
import { getAppointmentStatusMeta } from '../lib/appointmentStatus';
import { today } from '../lib/format';

export type CalendarGranularity = 'week' | 'month';
type StatusFilter = 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled';

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

function matchesStatusFilter(status: unknown, filter: StatusFilter): boolean {
  if (filter === 'all') return true;
  const text = String(status ?? '').trim();
  if (filter === 'pending') return /pending|sched/i.test(text);
  if (filter === 'confirmed') return /confirm|checked in/i.test(text);
  if (filter === 'completed') return /complete/i.test(text);
  if (filter === 'cancelled') return /cancel|no show/i.test(text);
  return true;
}

function statusTextClass(tone: 'gold' | 'ok' | 'danger' | 'neutral'): string {
  if (tone === 'ok') return 'text-ok';
  if (tone === 'danger') return 'text-danger';
  if (tone === 'gold') return 'text-gold';
  return 'text-muted';
}

function cardSurfaceClass(tone: 'gold' | 'ok' | 'danger' | 'neutral'): string {
  if (tone === 'danger') return 'border-danger/35 bg-danger/10 hover:border-danger/70';
  if (tone === 'ok') return 'border-ok/35 bg-ink/80 hover:border-ok/70';
  if (tone === 'gold') return 'border-gold/35 bg-ink/80 hover:border-gold/75';
  return 'border-line bg-ink/70 hover:border-gold/60';
}

export function AppointmentCalendar({
  rows,
  loading,
  reschedulingId,
  onReschedule,
  onSelectAppointment,
  onQuickBook,
}: {
  rows: Row[];
  loading?: boolean;
  reschedulingId?: string | null;
  onReschedule: (row: Row, targetDateKey: string, targetTime?: string) => void | Promise<void>;
  onSelectAppointment: (row: Row) => void;
  onQuickBook: (dateKey: string, time?: string) => void;
}) {
  const todayKey = today();
  const [granularity, setGranularity] = useState<CalendarGranularity>('week');
  const [anchorDate, setAnchorDate] = useState<string>(todayKey);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);

  const anchorParts = useMemo(
    () => parseDateKey(anchorDate) ?? parseDateKey(todayKey)!,
    [anchorDate, todayKey],
  );

  const filteredRows = useMemo(
    () => rows.filter((r) => matchesStatusFilter(r.status, statusFilter)),
    [rows, statusFilter],
  );

  const rowById = useMemo(
    () => new Map(rows.map((r) => [r.id, r])),
    [rows],
  );

  const weekDays = useMemo(
    () => getWeekDays(anchorDate, todayKey),
    [anchorDate, todayKey],
  );

  const monthDays = useMemo(
    () => getMonthGridDays(anchorParts.year, anchorParts.monthIndex, todayKey),
    [anchorParts.year, anchorParts.monthIndex, todayKey],
  );

  const byDate = useMemo(
    () => groupAppointmentsByDate(filteredRows),
    [filteredRows],
  );

  const byDayAndHour = useMemo(
    () => groupAppointmentsByDayAndHour(filteredRows, CALENDAR_HOURS),
    [filteredRows],
  );

  const periodTitle =
    granularity === 'week'
      ? formatWeekRange(weekDays)
      : formatMonthTitle(anchorParts.year, anchorParts.monthIndex);

  const visibleCount = useMemo(() => {
    const visibleKeys = new Set(
      (granularity === 'week' ? weekDays : monthDays.filter((d) => d.inCurrentMonth)).map(
        (d) => d.dateKey,
      ),
    );
    let count = 0;
    for (const key of visibleKeys) {
      count += byDate.get(key)?.length ?? 0;
    }
    return count;
  }, [granularity, weekDays, monthDays, byDate]);

  const goPrev = () => {
    if (granularity === 'week') {
      setAnchorDate((prev) => shiftDateKey(prev, -7));
    } else {
      const next = shiftMonth(anchorParts.year, anchorParts.monthIndex, -1);
      setAnchorDate(`${next.year}-${String(next.monthIndex + 1).padStart(2, '0')}-01`);
    }
  };

  const goNext = () => {
    if (granularity === 'week') {
      setAnchorDate((prev) => shiftDateKey(prev, 7));
    } else {
      const next = shiftMonth(anchorParts.year, anchorParts.monthIndex, 1);
      setAnchorDate(`${next.year}-${String(next.monthIndex + 1).padStart(2, '0')}-01`);
    }
  };

  const goToday = () => setAnchorDate(todayKey);

  const handleDragStart = (e: DragEvent<HTMLElement>, row: Row) => {
    draggingIdRef.current = row.id;
    setDraggingId(row.id);
    e.dataTransfer.setData('text/plain', row.id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnd = () => {
    draggingIdRef.current = null;
    setDraggingId(null);
    setDragOverKey(null);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>, targetKey: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverKey !== targetKey) {
      setDragOverKey(targetKey);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>, targetKey: string) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (dragOverKey === targetKey) {
      setDragOverKey(null);
    }
  };

  const handleDrop = (
    e: DragEvent<HTMLElement>,
    targetDateKey: string,
    targetTime?: string,
  ) => {
    e.preventDefault();
    const droppedId = e.dataTransfer.getData('text/plain') || draggingIdRef.current || draggingId;
    draggingIdRef.current = null;
    setDraggingId(null);
    setDragOverKey(null);
    if (!droppedId) return;
    const row = rowById.get(droppedId);
    if (!row) return;
    void onReschedule(row, targetDateKey, targetTime);
  };

  const renderAppointmentItem = (row: Row, compact: boolean) => {
    const parsed = parseAppointmentDate(row.date);
    const meta = getAppointmentStatusMeta(row.status);
    const isDragging = draggingId === row.id;
    const isSaving = reschedulingId === row.id;
    const patientName = String(row.patientName || 'Patient');
    const doctor = String(row.doctor || '').trim();
    const reason = String(row.reason || '').trim();

    return (
      <div
        key={row.id}
        draggable
        data-appointment-id={row.id}
        onDragStart={(e) => handleDragStart(e, row)}
        onDragEnd={handleDragEnd}
        onClick={(e) => {
          e.stopPropagation();
          onSelectAppointment(row);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectAppointment(row);
          }
        }}
        aria-label={`${patientName} at ${parsed?.time ?? '09:00'}, ${meta.label}. Drag to reschedule or press Enter to view details.`}
        className={`group/appt cursor-grab rounded-lg border px-2 py-1.5 text-left transition active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${cardSurfaceClass(meta.tone)} ${
          isDragging ? 'opacity-45' : ''
        } ${isSaving ? 'opacity-65' : ''}`}
      >
        <div className="flex items-start gap-1">
          <GripVertical
            size={12}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-muted/60 transition group-hover/appt:text-gold"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-cream" title={patientName}>
              {patientName}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted">
              <span className="font-mono tabular-nums text-gold">{parsed?.time ?? '09:00'}</span>
              <span aria-hidden="true"> · </span>
              <span className={`font-medium ${statusTextClass(meta.tone)}`}>{meta.label}</span>
              {!compact && doctor ? ` · ${doctor}` : ''}
              {!compact && reason ? ` · ${reason}` : ''}
            </p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-forest/80">
      {/* Calendar Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-ink/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center rounded-lg border border-line bg-forest/80 p-0.5">
            <button
              type="button"
              onClick={goPrev}
              aria-label={granularity === 'week' ? 'Previous week' : 'Previous month'}
              className="rounded-md p-1.5 text-muted transition hover:bg-forest-2 hover:text-gold"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium text-cream transition hover:bg-forest-2 hover:text-gold"
            >
              Today
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label={granularity === 'week' ? 'Next week' : 'Next month'}
              className="rounded-md p-1.5 text-muted transition hover:bg-forest-2 hover:text-gold"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div>
            <h2 className="text-base font-semibold text-cream tabular-nums">{periodTitle}</h2>
            <p className="text-xs text-muted tabular-nums">
              {visibleCount} {visibleCount === 1 ? 'appointment' : 'appointments'} in view · Drag any card to reschedule
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Interactive Status Filter */}
          <div
            role="group"
            aria-label="Filter appointments by status"
            className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-ink/60 p-0.5"
          >
            {STATUS_FILTERS.map((f) => {
              const active = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-forest-2 text-gold'
                      : 'text-muted hover:text-cream'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {/* Week / Month Switcher */}
          <div
            role="group"
            aria-label="Calendar timeframe"
            className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-ink/60 p-0.5"
          >
            <button
              type="button"
              onClick={() => setGranularity('week')}
              aria-pressed={granularity === 'week'}
              className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-semibold transition ${
                granularity === 'week'
                  ? 'bg-linear-to-b from-gold-2 to-gold text-ink'
                  : 'text-muted hover:text-cream'
              }`}
            >
              Week
            </button>
            <button
              type="button"
              onClick={() => setGranularity('month')}
              aria-pressed={granularity === 'month'}
              className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-semibold transition ${
                granularity === 'month'
                  ? 'bg-linear-to-b from-gold-2 to-gold text-ink'
                  : 'text-muted hover:text-cream'
              }`}
            >
              Month
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="px-4 py-12 text-center text-sm text-muted">Loading schedule…</div>
      ) : granularity === 'week' ? (
        /* WEEK VIEW: 7 columns × hourly time slots */
        <div className="overflow-x-auto">
          <div className="min-w-[860px]">
            {/* Day headers */}
            <div className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))] border-b border-line bg-ink/30">
              <div className="border-r border-line/60 px-2 py-2.5 text-right text-[11px] font-medium text-muted">
                Time
              </div>
              {weekDays.map((day) => {
                const dayCount = byDate.get(day.dateKey)?.length ?? 0;
                return (
                  <div
                    key={day.dateKey}
                    className={`flex items-center justify-between border-r border-line/60 px-2.5 py-2.5 last:border-r-0 ${
                      day.isToday ? 'bg-gold/10' : ''
                    }`}
                  >
                    <div className="flex items-baseline gap-1.5">
                      <span className={`text-xs font-medium ${day.isToday ? 'text-gold' : 'text-muted'}`}>
                        {WEEKDAY_LABELS[day.weekdayIndex]}
                      </span>
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          day.isToday ? 'text-gold' : 'text-cream'
                        }`}
                      >
                        {day.dayNumber}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {dayCount > 0 && (
                        <span className="font-mono text-[11px] tabular-nums text-muted">
                          {dayCount}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onQuickBook(day.dateKey, '09:00')}
                        aria-label={`Add appointment on ${day.dateKey}`}
                        title={`Add appointment on ${day.dateKey}`}
                        className="rounded p-0.5 text-muted transition hover:bg-forest-2 hover:text-gold"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Hourly rows */}
            <div className="divide-y divide-line/50">
              {CALENDAR_HOURS.map((hour) => {
                const hourLabel = formatHourLabel(hour);
                return (
                  <div
                    key={hour}
                    className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))]"
                  >
                    <div className="border-r border-line/60 bg-ink/20 px-2 py-2 text-right font-mono text-xs tabular-nums text-muted">
                      {hourLabel}
                    </div>
                    {weekDays.map((day) => {
                      const slotKey = `${day.dateKey}__${hour}`;
                      const slotItems = byDayAndHour.get(slotKey) ?? [];
                      const isOver = dragOverKey === slotKey;

                      return (
                        <div
                          key={slotKey}
                          data-drop-date={day.dateKey}
                          data-drop-time={hourLabel}
                          onDragEnter={(e) => handleDragOver(e, slotKey)}
                          onDragOver={(e) => handleDragOver(e, slotKey)}
                          onDragLeave={(e) => handleDragLeave(e, slotKey)}
                          onDrop={(e) => handleDrop(e, day.dateKey, hourLabel)}
                          className={`group/slot relative min-h-[68px] border-r border-line/50 p-1.5 transition last:border-r-0 ${
                            day.isToday ? 'bg-gold/[0.03]' : ''
                          } ${isOver ? 'bg-gold/15 ring-1 ring-inset ring-gold/70' : ''}`}
                        >
                          <div className="space-y-1.5">
                            {slotItems.map((row) => renderAppointmentItem(row, false))}
                          </div>
                          {isOver && (
                            <p className="mt-1 text-center font-mono text-[10px] font-medium text-gold">
                              Drop · {hourLabel}
                            </p>
                          )}
                          {slotItems.length === 0 && !isOver && !draggingId && (
                            <button
                              type="button"
                              onClick={() => onQuickBook(day.dateKey, hourLabel)}
                              aria-label={`Book ${day.dateKey} at ${hourLabel}`}
                              className="absolute inset-0 flex items-center justify-center opacity-0 transition hover:bg-gold/5 group-hover/slot:opacity-100 focus-visible:opacity-100"
                            >
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-gold">
                                <Plus size={12} /> {hourLabel}
                              </span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* MONTH VIEW: 7-column Mon–Sun calendar grid */
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-7 border-b border-line bg-ink/30">
              {WEEKDAY_LABELS.map((label) => (
                <div
                  key={label}
                  className="border-r border-line/60 px-3 py-2 text-xs font-medium text-muted last:border-r-0"
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-line/50">
              {monthDays.map((day) => {
                const dayItems = byDate.get(day.dateKey) ?? [];
                const isOver = dragOverKey === day.dateKey;

                return (
                  <div
                    key={day.dateKey}
                    data-drop-date={day.dateKey}
                    onDragEnter={(e) => handleDragOver(e, day.dateKey)}
                    onDragOver={(e) => handleDragOver(e, day.dateKey)}
                    onDragLeave={(e) => handleDragLeave(e, day.dateKey)}
                    onDrop={(e) => handleDrop(e, day.dateKey)}
                    className={`group/day flex min-h-[124px] flex-col p-2 transition ${
                      !day.inCurrentMonth ? 'bg-ink/35 opacity-60' : ''
                    } ${day.isToday ? 'bg-gold/[0.06]' : ''} ${
                      isOver ? 'bg-gold/15 ring-1 ring-inset ring-gold/70' : ''
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          day.isToday
                            ? 'text-gold'
                            : day.inCurrentMonth
                              ? 'text-cream'
                              : 'text-muted'
                        }`}
                      >
                        {day.dayNumber}
                        {day.isToday ? ' · Today' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => onQuickBook(day.dateKey, '09:00')}
                        aria-label={`Add appointment on ${day.dateKey}`}
                        title={`Add appointment on ${day.dateKey}`}
                        className="rounded p-0.5 text-muted opacity-0 transition hover:bg-forest-2 hover:text-gold group-hover/day:opacity-100 focus-visible:opacity-100"
                      >
                        <Plus size={13} />
                      </button>
                    </div>

                    <div className="flex-1 space-y-1">
                      {dayItems.slice(0, 4).map((row) => renderAppointmentItem(row, true))}
                      {dayItems.length > 4 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAnchorDate(day.dateKey);
                            setGranularity('week');
                          }}
                          className="w-full pt-0.5 text-left text-[11px] font-medium text-gold hover:underline"
                        >
                          +{dayItems.length - 4} more — open week
                        </button>
                      )}
                      {isOver && (
                        <p className="pt-1 text-center font-mono text-[10px] font-medium text-gold">
                          Drop to move here
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
