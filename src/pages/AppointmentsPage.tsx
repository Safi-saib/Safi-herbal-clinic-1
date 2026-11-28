import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bell,
  BellRing,
  CalendarDays,
  Download,
  List,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { MODULES, type FieldDef } from '../modules';
import { store } from '../lib/store';
import { useCollection } from '../lib/useCollection';
import { useAuth } from '../lib/auth';
import { logActivity } from '../lib/activity';
import { formatRecordActivitySummary } from '../lib/activityFeed';
import { buildCollectionCsv, canExportCsv, downloadCsv } from '../lib/csv';
import { filterCollectionRows, formatShortId } from '../lib/search';
import {
  buildReminderMessage,
  getPatientPhone,
  hasBeenNotified,
  isReminderEligible,
} from '../lib/appointmentReminder';
import {
  OVERVIEW_WORKFLOW_STATUSES,
  getAppointmentStatusMeta,
  isWorkflowStatusActive,
  type WorkflowStatus,
} from '../lib/appointmentStatus';
import {
  buildAppointmentDateTime,
  rescheduleAppointmentDate,
} from '../lib/appointmentCalendar';
import { dateTime, money, nowLocal, today } from '../lib/format';
import type { Row } from '../lib/types';
import { AppointmentCalendar } from '../components/AppointmentCalendar';
import { ReceiptModal } from '../components/Receipt';
import { Button, Card, EmptyState, Modal, PageHeader, formatCell, inputCls } from '../components/ui';

type ViewMode = 'calendar' | 'list';

interface SortState {
  key: string;
  dir: 1 | -1;
}

interface ToastState {
  message: string;
  undo?: {
    id: string;
    previousDate: string;
    patientName: string;
  };
}

function AppointmentField({
  def,
  value,
  names,
  onChange,
}: {
  def: FieldDef;
  value: string;
  names: string[];
  onChange: (v: string) => void;
}) {
  let control: ReactNode;
  if (def.type === 'select') {
    control = (
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        {!value && <option value="" />}
        {def.options?.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  } else if (def.type === 'patient') {
    control = (
      <>
        <input
          list="appointment-patient-names"
          className={inputCls}
          value={value}
          placeholder="Type a name or pick a registered patient"
          onChange={(e) => onChange(e.target.value)}
        />
        <datalist id="appointment-patient-names">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </>
    );
  } else {
    control = (
      <input
        className={inputCls}
        type={def.type ?? 'text'}
        step={def.type === 'number' ? 'any' : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <label className="block">
      <span className="mb-1 block text-xs uppercase tracking-wider text-muted">
        {def.label}
        {def.required && <span className="text-gold"> *</span>}
      </span>
      {control}
    </label>
  );
}

export function AppointmentsPage({
  autoOpenNewToken,
  focusSearchToken,
}: {
  autoOpenNewToken?: number;
  focusSearchToken?: number;
}) {
  const mod = MODULES.appointments;
  const { rows, loading, error, reload } = useCollection('appointments');
  const { rows: patientRows } = useCollection('patients');
  const { user } = useAuth();

  const [viewMode, setViewMode] = useState<ViewMode>('calendar');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState | null>(null);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [quickDateValue, setQuickDateValue] = useState('');
  const [form, setForm] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [receiptRow, setReceiptRow] = useState<Row | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const handledNewTokenRef = useRef(0);
  const handledFocusTokenRef = useRef(0);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.undo ? 6000 : 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const names = useMemo(
    () => Array.from(new Set(patientRows.map((p) => String(p.fullName ?? '')).filter(Boolean))).sort(),
    [patientRows],
  );

  const filtered = useMemo(
    () => filterCollectionRows(rows, query, mod.searchKeys, patientRows),
    [rows, query, mod.searchKeys, patientRows],
  );

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const out = [...filtered];
    out.sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      const nx = Number(x);
      const ny = Number(y);
      if (x !== '' && y !== '' && x != null && y != null && !Number.isNaN(nx) && !Number.isNaN(ny)) {
        return (nx - ny) * sort.dir;
      }
      return String(x ?? '').localeCompare(String(y ?? '')) * sort.dir;
    });
    return out;
  }, [filtered, sort]);

  // Keep selected appointment detail modal synced with latest row data.
  const activeSelected = useMemo(
    () => (selected ? rows.find((r) => r.id === selected.id) ?? null : null),
    [rows, selected],
  );

  const openNew = (prefillDate?: string) => {
    const init: Record<string, string> = {};
    mod.fields.forEach((f) => {
      init[f.key] = f.options
        ? f.options[0]
        : f.type === 'datetime-local'
          ? prefillDate || nowLocal()
          : '';
    });
    setForm(init);
    setFormError(null);
    setSelected(null);
    setEditing('new');
  };

  const openQuickBook = (dateKey: string, time = '09:00') => {
    openNew(buildAppointmentDateTime(dateKey, time));
  };

  useEffect(() => {
    if (autoOpenNewToken && autoOpenNewToken !== handledNewTokenRef.current) {
      handledNewTokenRef.current = autoOpenNewToken;
      openNew();
    }
  }, [autoOpenNewToken]);

  useEffect(() => {
    if (focusSearchToken && focusSearchToken !== handledFocusTokenRef.current) {
      handledFocusTokenRef.current = focusSearchToken;
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
  }, [focusSearchToken]);

  const openEdit = (row: Row) => {
    const init: Record<string, string> = {};
    mod.fields.forEach((f) => {
      init[f.key] = row[f.key] == null ? '' : String(row[f.key]);
    });
    setForm(init);
    setFormError(null);
    setSelected(null);
    setEditing(row);
  };

  const openInspect = (row: Row) => {
    setSelected(row);
    setQuickDateValue(String(row.date ?? ''));
  };

  const toggleSort = (key: string) =>
    setSort((s) => (s && s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const missing = mod.fields.find((f) => f.required && !form[f.key]?.trim());
    if (missing) {
      setFormError(`${missing.label} is required.`);
      return;
    }
    const data: Record<string, unknown> = {};
    mod.fields.forEach((f) => {
      const v = form[f.key] ?? '';
      data[f.key] = f.type === 'number' ? Number(v || 0) : v;
    });

    setBusy(true);
    try {
      const fallback = String(data[mod.columns[0].key] || mod.singular);
      const label = formatRecordActivitySummary(mod.collection, data, fallback);
      if (editing === 'new') {
        await store.insert(mod.collection, data);
        await logActivity(user?.displayName ?? 'Unknown', 'Added', mod.singular, label);
        setToast({ message: 'Appointment added.' });
      } else if (editing) {
        await store.update(mod.collection, editing.id, data);
        await logActivity(user?.displayName ?? 'Unknown', 'Updated', mod.singular, label);
        setToast({ message: 'Appointment updated.' });
      }
      setEditing(null);
      await reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: Row) => {
    if (!window.confirm('Delete this appointment?')) return;
    try {
      await store.remove(mod.collection, row.id);
      const fallback = String(row.patientName ?? 'appointment');
      await logActivity(
        user?.displayName ?? 'Unknown',
        'Deleted',
        mod.singular,
        formatRecordActivitySummary(mod.collection, row, fallback),
      );
      setSelected(null);
      setToast({ message: 'Appointment deleted.' });
      await reload();
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Could not delete.' });
    }
  };

  const persistReschedule = async (row: Row, nextDate: string, enableUndo = true) => {
    const previousDate = String(row.date ?? '');
    if (!nextDate || nextDate === previousDate) return;
    const patientName = String(row.patientName || 'Patient');

    setReschedulingId(row.id);
    try {
      await store.update('appointments', row.id, { date: nextDate });
      await logActivity(
        user?.displayName ?? 'Unknown',
        'Rescheduled',
        'appointment',
        `${patientName} → ${dateTime(nextDate)}`,
      );
      await reload();
      setQuickDateValue(nextDate);
      setToast({
        message: `Rescheduled ${patientName} to ${dateTime(nextDate)}.`,
        undo: enableUndo && previousDate ? { id: row.id, previousDate, patientName } : undefined,
      });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Could not reschedule appointment.' });
    } finally {
      setReschedulingId(null);
    }
  };

  const handleDropReschedule = async (row: Row, targetDateKey: string, targetTime?: string) => {
    const nextDate = rescheduleAppointmentDate(row.date, targetDateKey, targetTime);
    await persistReschedule(row, nextDate, true);
  };

  const handleUndoReschedule = async () => {
    if (!toast?.undo) return;
    const { id, previousDate, patientName } = toast.undo;
    setToast(null);
    setReschedulingId(id);
    try {
      await store.update('appointments', id, { date: previousDate });
      await logActivity(
        user?.displayName ?? 'Unknown',
        'Restored',
        'appointment',
        `${patientName} → ${dateTime(previousDate)}`,
      );
      await reload();
      setToast({ message: `Restored ${patientName} to ${dateTime(previousDate)}.` });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Could not undo reschedule.' });
    } finally {
      setReschedulingId(null);
    }
  };

  const updateStatus = async (row: Row, nextStatus: WorkflowStatus | 'Cancelled') => {
    setReschedulingId(row.id);
    try {
      await store.update('appointments', row.id, { status: nextStatus });
      await logActivity(
        user?.displayName ?? 'Unknown',
        'Updated',
        'appointment',
        `${String(row.patientName || 'Patient')} → ${nextStatus}`,
      );
      await reload();
      setToast({ message: `Marked ${String(row.patientName || 'appointment')} as ${nextStatus}.` });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Could not update status.' });
    } finally {
      setReschedulingId(null);
    }
  };

  const isAdmin = canExportCsv(user?.role);
  const todayStr = today();

  const notifyAppointment = async (row: Row) => {
    if (!isReminderEligible(row, todayStr)) return;
    try {
      const remindedAt = new Date().toISOString();
      await store.update('appointments', row.id, { remindedAt });
      const phone = getPatientPhone(row.patientName, patientRows);
      const message = buildReminderMessage(row, phone);
      await logActivity(
        user?.displayName ?? 'Unknown',
        'Notified',
        'appointment',
        `${String(row.patientName || 'Patient')} (${dateTime(row.date)})`,
      );
      await reload();
      setToast({ message });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Could not send appointment reminder.' });
    }
  };

  const exportCsv = () => {
    if (!isAdmin || sorted.length === 0) return;
    const filename = `appointments-${today()}.csv`;
    const { headers, rows: exportRows } = buildCollectionCsv(mod, sorted);
    const ok = downloadCsv(filename, headers, exportRows);
    if (ok) {
      void logActivity(
        user?.displayName ?? 'Unknown',
        'Exported',
        mod.title,
        `${sorted.length} records (${filename})`,
      );
      setToast({
        message: `Exported ${sorted.length} ${sorted.length === 1 ? 'record' : 'records'} to CSV.`,
      });
    } else {
      setToast({ message: 'Could not export CSV file.' });
    }
  };

  return (
    <div>
      <PageHeader
        title={mod.title}
        subtitle="Book, track, and drag appointments across the calendar to reschedule."
        actions={
          <>
            <div
              role="group"
              aria-label="Appointments view mode"
              className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-ink/60 p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                aria-pressed={viewMode === 'calendar'}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  viewMode === 'calendar'
                    ? 'bg-forest-2 text-gold'
                    : 'text-muted hover:text-cream'
                }`}
              >
                <CalendarDays size={14} /> Calendar
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-pressed={viewMode === 'list'}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  viewMode === 'list'
                    ? 'bg-forest-2 text-gold'
                    : 'text-muted hover:text-cream'
                }`}
              >
                <List size={14} /> List
              </button>
            </div>

            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                ref={searchInputRef}
                type="text"
                role="searchbox"
                aria-label="Filter appointments by patient name, doctor, or ID"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('');
                }}
                placeholder="Filter appointments…"
                className={`${inputCls} pl-9 pr-8 sm:w-56`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-gold"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {isAdmin && (
              <Button variant="ghost" onClick={exportCsv} disabled={sorted.length === 0}>
                <Download size={16} /> Export to CSV
              </Button>
            )}
            <Button onClick={() => openNew()}>
              <Plus size={16} /> Add appointment
            </Button>
          </>
        }
      />

      {error && (
        <p className="mb-4 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      {viewMode === 'calendar' ? (
        <AppointmentCalendar
          rows={filtered}
          loading={loading}
          reschedulingId={reschedulingId}
          onReschedule={handleDropReschedule}
          onSelectAppointment={openInspect}
          onQuickBook={openQuickBook}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ink/40 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3 font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort('id')}
                      className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-gold"
                    >
                      ID
                      {sort?.key === 'id' ? (
                        sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                      ) : (
                        <ArrowUpDown size={12} className="opacity-40" />
                      )}
                    </button>
                  </th>
                  {mod.columns.map((c) => (
                    <th key={c.key} className="whitespace-nowrap px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key)}
                        className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-gold"
                      >
                        {c.label}
                        {sort?.key === c.key ? (
                          sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                        ) : (
                          <ArrowUpDown size={12} className="opacity-40" />
                        )}
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td colSpan={mod.columns.length + 2} className="px-4 py-6 text-muted">
                      Loading…
                    </td>
                  </tr>
                )}
                {!loading && sorted.length === 0 && (
                  <tr>
                    <td colSpan={mod.columns.length + 2}>
                      {query.trim() ? (
                        <div className="px-4 py-10 text-center text-sm text-muted">
                          <p>No appointments match “{query.trim()}”.</p>
                          <button
                            type="button"
                            onClick={() => setQuery('')}
                            className="mt-2 text-xs font-medium text-gold hover:underline"
                          >
                            Clear search
                          </button>
                        </div>
                      ) : (
                        <EmptyState text="No appointments yet. Click “Add appointment” to start." />
                      )}
                    </td>
                  </tr>
                )}
                {sorted.map((row) => {
                  const notified = hasBeenNotified(row);
                  const canNotify = isReminderEligible(row, todayStr);
                  return (
                    <tr key={row.id} className="border-b border-line/60 hover:bg-gold/5">
                      <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-xs text-muted" title={row.id}>
                        {formatShortId(row.id)}
                      </td>
                      {mod.columns.map((c) => (
                        <td key={c.key} className="px-4 py-3 align-top tabular-nums">
                          {formatCell(row[c.key], c.format)}
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={!canNotify}
                          onClick={() => notifyAppointment(row)}
                          title={
                            !canNotify
                              ? 'Reminders are only available for active upcoming appointments'
                              : notified
                                ? `Reminder sent ${dateTime(row.remindedAt)} — click to notify again`
                                : 'Send upcoming appointment reminder'
                          }
                          className={`mr-3 inline-flex items-center gap-1 transition disabled:cursor-not-allowed disabled:opacity-40 ${
                            notified ? 'font-medium text-gold hover:brightness-110' : 'text-muted hover:text-gold'
                          }`}
                        >
                          {notified ? <BellRing size={14} /> : <Bell size={14} />}
                          Notify
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptRow(row)}
                          className="mr-3 inline-flex items-center gap-1 text-muted hover:text-gold"
                        >
                          <Receipt size={14} /> Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(row)}
                          className="mr-3 inline-flex items-center gap-1 text-muted hover:text-gold"
                        >
                          <Pencil size={14} /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(row)}
                          className="inline-flex items-center gap-1 text-muted hover:text-danger"
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line px-4 py-2 text-xs text-muted tabular-nums">
            {sorted.length} of {rows.length} records
            {query.trim() ? ` matching “${query.trim()}”` : ''}
          </div>
        </Card>
      )}

      {/* Appointment Quick-Inspect & Reschedule Modal */}
      {activeSelected && (() => {
        const meta = getAppointmentStatusMeta(activeSelected.status);
        const notified = hasBeenNotified(activeSelected);
        const canNotify = isReminderEligible(activeSelected, todayStr);
        return (
          <Modal title={String(activeSelected.patientName || 'Appointment')} onClose={() => setSelected(null)}>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 border-b border-line/70 pb-4 text-sm">
                <div>
                  <p className="text-xs text-muted">Scheduled time</p>
                  <p className="mt-0.5 font-medium text-cream tabular-nums">{dateTime(activeSelected.date)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Status</p>
                  <p className="mt-0.5 font-medium text-gold">{meta.label}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Doctor</p>
                  <p className="mt-0.5 text-cream">{String(activeSelected.doctor || '—')}</p>
                </div>
                <div>
                  <p className="text-xs text-muted">Fee · Payment</p>
                  <p className="mt-0.5 text-cream tabular-nums">
                    {money(activeSelected.fee)} · {String(activeSelected.paymentStatus || 'Unpaid')}
                  </p>
                </div>
                {Boolean(activeSelected.reason) && (
                  <div className="col-span-2">
                    <p className="text-xs text-muted">Reason</p>
                    <p className="mt-0.5 text-cream">{String(activeSelected.reason)}</p>
                  </div>
                )}
              </div>

              {/* Quick Status Workflow */}
              <div>
                <p className="mb-2 text-xs text-muted">Update status</p>
                <div className="flex flex-wrap gap-1.5">
                  {OVERVIEW_WORKFLOW_STATUSES.map((st) => {
                    const active = isWorkflowStatusActive(activeSelected.status, st);
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={reschedulingId === activeSelected.id}
                        onClick={() => updateStatus(activeSelected, st)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? 'border-gold bg-gold/15 text-gold'
                            : 'border-line text-muted hover:border-gold/60 hover:text-cream'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={reschedulingId === activeSelected.id}
                    onClick={() => updateStatus(activeSelected, 'Cancelled')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      String(activeSelected.status ?? '') === 'Cancelled'
                        ? 'border-danger bg-danger/15 text-danger'
                        : 'border-line text-muted hover:border-danger/60 hover:text-danger'
                    }`}
                  >
                    Cancelled
                  </button>
                </div>
              </div>

              {/* Direct Reschedule Control (keyboard & touch friendly) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void persistReschedule(activeSelected, quickDateValue, true);
                }}
                className="border-t border-line/70 pt-4"
              >
                <label className="block">
                  <span className="mb-1.5 block text-xs text-muted">Reschedule date and time</span>
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      value={quickDateValue}
                      onChange={(e) => setQuickDateValue(e.target.value)}
                      className={inputCls}
                    />
                    <Button
                      type="submit"
                      variant="ghost"
                      disabled={
                        !quickDateValue ||
                        quickDateValue === String(activeSelected.date ?? '') ||
                        reschedulingId === activeSelected.id
                      }
                      className="whitespace-nowrap shrink-0"
                    >
                      Move
                    </Button>
                  </div>
                </label>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-4">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={!canNotify}
                    onClick={() => notifyAppointment(activeSelected)}
                  >
                    {notified ? <BellRing size={14} /> : <Bell size={14} />}
                    {notified ? 'Notified' : 'Notify'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setReceiptRow(activeSelected);
                      setSelected(null);
                    }}
                  >
                    <Receipt size={14} /> Receipt
                  </Button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="danger" onClick={() => remove(activeSelected)}>
                    <Trash2 size={14} /> Delete
                  </Button>
                  <Button type="button" onClick={() => openEdit(activeSelected)}>
                    <Pencil size={14} /> Edit details
                  </Button>
                </div>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* Add / Edit Appointment Modal */}
      {editing && (
        <Modal
          title={`${editing === 'new' ? 'Add' : 'Edit'} ${mod.singular}`}
          onClose={() => setEditing(null)}
          wide
        >
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            {mod.fields.map((f) => (
              <AppointmentField
                key={f.key}
                def={f}
                names={names}
                value={form[f.key] ?? ''}
                onChange={(v) => setForm((s) => ({ ...s, [f.key]: v }))}
              />
            ))}
            {formError && <p className="text-sm text-danger sm:col-span-2">{formError}</p>}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {receiptRow && <ReceiptModal mod={mod} row={receiptRow} onClose={() => setReceiptRow(null)} />}

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-5 z-50 flex items-center gap-3 rounded-lg border border-gold/50 bg-forest px-4 py-3 text-sm text-gold shadow-lg"
        >
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={handleUndoReschedule}
              className="inline-flex items-center gap-1 rounded-md border border-gold/50 px-2 py-0.5 text-xs font-semibold text-cream transition hover:bg-gold/15 hover:text-gold"
            >
              <RotateCcw size={12} /> Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
