import { dateOnly } from './format';
import { parsePrescriptionLines } from './printDocuments';
import type { PatientFinancialSummary } from './patientReceipt';
import type { Row } from './types';

export interface MonthlyVisitPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Nov"
  appointments: number;
  consultations: number;
  dispensing: number;
  total: number;
}

export interface BalanceSlice {
  name: string;
  value: number;
  color: string;
}

export interface BalanceDashboardData {
  hasCharges: boolean;
  totalBilled: number;
  totalSettled: number;
  outstanding: number;
  settledPct: number;
  outstandingPct: number;
  slices: BalanceSlice[];
}

export interface RecentPrescriptionItem {
  id: string;
  medication: string;
  date: string;
  source: 'Rx Consultation' | 'Dispensed';
  context: string;
  consultationRow?: Row;
}

export interface MedicationFrequencyPoint {
  name: string;
  count: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function monthKeyFromDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function monthShortLabel(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleString('en-GB', { month: 'short' });
}

function extractMonthKey(raw: unknown): string {
  const s = String(raw ?? '').trim();
  const match = /^(\d{4}-\d{2})/.exec(s);
  return match ? match[1] : '';
}

/**
 * Builds a chronological monthly visit activity series covering the last `monthsBack` months
 * (default 6 months) across appointments, consultations, and pharmacy dispensing.
 */
export function buildVisitHistorySeries(
  visits: Row[],
  consults: Row[],
  sales: Row[],
  monthsBack = 6,
  now: Date = new Date(),
): MonthlyVisitPoint[] {
  const count = Math.max(1, Math.min(24, Math.floor(monthsBack)));
  const buckets = new Map<string, MonthlyVisitPoint>();
  const orderedKeys: string[] = [];

  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKeyFromDate(d);
    orderedKeys.push(key);
    buckets.set(key, {
      monthKey: key,
      label: monthShortLabel(d.getFullYear(), d.getMonth()),
      appointments: 0,
      consultations: 0,
      dispensing: 0,
      total: 0,
    });
  }

  for (const v of visits) {
    const bucket = buckets.get(extractMonthKey(v.date));
    if (bucket) {
      bucket.appointments += 1;
      bucket.total += 1;
    }
  }
  for (const c of consults) {
    const bucket = buckets.get(extractMonthKey(c.date));
    if (bucket) {
      bucket.consultations += 1;
      bucket.total += 1;
    }
  }
  for (const s of sales) {
    const bucket = buckets.get(extractMonthKey(s.date));
    if (bucket) {
      bucket.dispensing += 1;
      bucket.total += 1;
    }
  }

  return orderedKeys.map((k) => buckets.get(k)!);
}

/**
 * Computes Recharts donut slices and settlement percentages for a patient's financial balance.
 */
export function buildBalanceDashboardData(
  summary: PatientFinancialSummary,
): BalanceDashboardData {
  const totalBilled = Math.max(0, Number(summary.totalBilled || 0));
  const totalSettled = Math.max(0, Number(summary.totalSettled || 0));
  const outstanding = Math.max(0, Number(summary.outstanding || 0));
  const hasCharges = totalBilled > 0;

  if (!hasCharges) {
    return {
      hasCharges: false,
      totalBilled: 0,
      totalSettled: 0,
      outstanding: 0,
      settledPct: 100,
      outstandingPct: 0,
      slices: [{ name: 'No balance', value: 1, color: '#1f4536' }],
    };
  }

  const settledPct = Math.round((totalSettled / totalBilled) * 100);
  const outstandingPct = Math.max(0, 100 - settledPct);

  const slices: BalanceSlice[] = [];
  if (totalSettled > 0) {
    slices.push({ name: 'Settled', value: totalSettled, color: '#6fcf97' });
  }
  if (outstanding > 0) {
    slices.push({ name: 'Outstanding', value: outstanding, color: '#e0705f' });
  }
  if (slices.length === 0) {
    slices.push({ name: 'Settled', value: totalBilled, color: '#6fcf97' });
  }

  return {
    hasCharges: true,
    totalBilled,
    totalSettled,
    outstanding,
    settledPct,
    outstandingPct,
    slices,
  };
}

/** Extracts a concise base medication label for chart frequency grouping. */
export function normalizeMedicationLabel(raw: string): string {
  const cleaned = raw
    .replace(/\s*[x×]\s*\d+.*$/i, '')
    .split(',')[0]
    .trim();
  if (!cleaned) return 'Medication';
  return cleaned.length > 26 ? `${cleaned.slice(0, 25)}…` : cleaned;
}

/**
 * Extracts recent prescriptions from consultations and dispensed items from pharmacy sales,
 * sorted newest-first.
 */
export function extractRecentPrescriptions(
  consults: Row[],
  sales: Row[],
  limit = 6,
): RecentPrescriptionItem[] {
  const items: RecentPrescriptionItem[] = [];

  for (const c of consults) {
    const lines = parsePrescriptionLines(c.prescription);
    const date = c.date ? dateOnly(c.date) : '';
    const diag = String(c.diagnosis ?? '').trim();
    const doc = String(c.doctor ?? '').trim();
    const context = [diag, doc].filter(Boolean).join(' · ') || 'Consultation prescription';

    lines.forEach((line, idx) => {
      items.push({
        id: `rx-${c.id}-${idx}`,
        medication: line,
        date,
        source: 'Rx Consultation',
        context,
        consultationRow: c,
      });
    });
  }

  for (const s of sales) {
    const lines = parsePrescriptionLines(s.items);
    const date = s.date ? dateOnly(s.date) : '';
    const status = String(s.paymentStatus ?? '').trim();
    const method = String(s.paymentMethod ?? '').trim();
    const context = [status, method].filter(Boolean).join(' · ') || 'Pharmacy dispensing';

    lines.forEach((line, idx) => {
      items.push({
        id: `disp-${s.id}-${idx}`,
        medication: line,
        date,
        source: 'Dispensed',
        context,
      });
    });
  }

  items.sort((a, b) => b.date.localeCompare(a.date));
  return items.slice(0, Math.max(1, limit));
}

/** Aggregates prescription/dispensing entries into top medication counts for a Recharts bar chart. */
export function buildMedicationFrequency(
  prescriptions: RecentPrescriptionItem[],
  limit = 4,
): MedicationFrequencyPoint[] {
  const counts = new Map<string, number>();
  for (const item of prescriptions) {
    const key = normalizeMedicationLabel(item.medication);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, Math.max(1, limit));
}
