import { dateOnly, dateTime, today } from './format';
import { formatShortId } from './search';
import type { Row } from './types';
import type { ModuleDef } from '../modules';

export interface VisitVitals {
  bloodPressure: string;
  temperature: string;
  weight: string;
  hasAny: boolean;
}

export interface VisitSummaryDoc {
  documentNo: string;
  issuedDate: string;
  visitDate: string;
  patientName: string;
  patientId: string | null;
  patientPhone: string;
  patientGender: string;
  patientDob: string;
  patientBloodGroup: string;
  allergies: string;
  hasAllergyWarning: boolean;
  doctor: string;
  vitals: VisitVitals;
  complaint: string;
  diagnosis: string;
  prescriptionLines: string[];
  followUpDate: string;
  notes: string;
}

export interface InvoiceLineItem {
  description: string;
  detail: string;
  amount: number;
}

export interface InvoiceDoc {
  documentNo: string;
  documentKind: 'invoice' | 'receipt' | 'voucher';
  title: string;
  issuedDate: string;
  serviceDate: string;
  patientName: string;
  patientId: string | null;
  patientPhone: string;
  doctor: string;
  category: string;
  paymentMethod: string;
  paymentStatus: string;
  lineItems: InvoiceLineItem[];
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  isPartlyPaid: boolean;
}

export interface LedgerStatementDoc {
  statementNo: string;
  issuedDate: string;
  periodLabel: string;
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  incomeCount: number;
  expenseCount: number;
  entries: {
    id: string;
    date: string;
    type: string;
    category: string;
    description: string;
    paymentMethod: string;
    amount: number;
  }[];
}

/** Matches a patient row by fullName (case-insensitive) to enrich clinical & billing prints. */
export function findLinkedPatient(patientName: unknown, patients: Row[]): Row | null {
  const needle = String(patientName ?? '').trim().toLowerCase();
  if (!needle) return null;
  return (
    patients.find((p) => String(p.fullName ?? '').trim().toLowerCase() === needle) ?? null
  );
}

/** Splits multi-line or semicolon-delimited prescriptions into clean printable items. */
export function parsePrescriptionLines(raw: unknown): string[] {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  return text
    .split(/\r?\n|;/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

/** Builds a structured, printer-friendly Clinical Visit Summary from a consultation row. */
export function buildConsultationVisitSummary(
  consultation: Row,
  linkedPatient?: Row | null,
  issuedDate: string = today(),
): VisitSummaryDoc {
  const idCode = formatShortId(consultation.id).toUpperCase();
  const bp = String(consultation.bloodPressure ?? '').trim();
  const temp = String(consultation.temperature ?? '').trim();
  const weight = String(consultation.weight ?? '').trim();

  const allergiesRaw = String(linkedPatient?.allergies ?? '').trim();
  const hasAllergyWarning = allergiesRaw !== '' && !/^none(\s+known)?$/i.test(allergiesRaw);

  return {
    documentNo: `VS-${idCode}`,
    issuedDate,
    visitDate: consultation.date ? dateOnly(consultation.date) : issuedDate,
    patientName: String(consultation.patientName || linkedPatient?.fullName || 'Patient'),
    patientId: linkedPatient?.id ? formatShortId(linkedPatient.id) : null,
    patientPhone: String(linkedPatient?.phone ?? '').trim(),
    patientGender: String(linkedPatient?.gender ?? '').trim(),
    patientDob: linkedPatient?.dateOfBirth ? dateOnly(linkedPatient.dateOfBirth) : '',
    patientBloodGroup: String(linkedPatient?.bloodGroup ?? '').trim(),
    allergies: allergiesRaw,
    hasAllergyWarning,
    doctor: String(consultation.doctor ?? '').trim() || 'Attending clinician',
    vitals: {
      bloodPressure: bp ? (/mmhg/i.test(bp) ? bp : `${bp} mmHg`) : '',
      temperature: temp ? (/°?c/i.test(temp) ? temp : `${temp} °C`) : '',
      weight: weight ? (/kg/i.test(weight) ? weight : `${weight} kg`) : '',
      hasAny: Boolean(bp || temp || weight),
    },
    complaint: String(consultation.complaint ?? '').trim(),
    diagnosis: String(consultation.diagnosis ?? '').trim(),
    prescriptionLines: parsePrescriptionLines(consultation.prescription),
    followUpDate: consultation.followUpDate ? dateOnly(consultation.followUpDate) : '',
    notes: String(consultation.notes ?? '').trim(),
  };
}

/**
 * Builds a structured, printer-friendly Invoice / Receipt / Expense Voucher
 * across Appointments, Pharmacy Dispensing, and Finance (Income & Expenses).
 */
export function buildInvoiceDocument(
  mod: ModuleDef,
  row: Row,
  linkedPatient?: Row | null,
  issuedDate: string = today(),
): InvoiceDoc {
  const idCode = formatShortId(row.id).toUpperCase();
  const amountKey = mod.receiptAmountKey ?? 'amount';
  const totalAmount = Math.max(0, Number(row[amountKey] ?? 0) || 0);
  const isExpense = mod.collection === 'accounting' && String(row.type ?? '').toLowerCase() === 'expense';

  const paymentStatus = isExpense
    ? 'Recorded'
    : String(row.paymentStatus ?? (mod.collection === 'accounting' ? 'Paid' : 'Unpaid')).trim() || 'Unpaid';
  const isPaid = /^paid$/i.test(paymentStatus) || (mod.collection === 'accounting' && !isExpense);
  const isPartlyPaid = /^partly/i.test(paymentStatus);

  const amountPaid = isExpense ? totalAmount : isPaid ? totalAmount : 0;
  const balanceDue = isExpense || isPaid ? 0 : totalAmount;

  let documentKind: 'invoice' | 'receipt' | 'voucher' = 'invoice';
  if (isExpense) documentKind = 'voucher';
  else if (isPaid) documentKind = 'receipt';

  const prefix = isExpense ? 'VCH' : isPaid ? 'RCP' : 'INV';

  let title = mod.receiptTitle ?? 'Clinic Invoice & Receipt';
  if (mod.collection === 'accounting') {
    title = isExpense ? 'Clinic Expense Voucher' : 'Clinic Income Invoice / Receipt';
  } else if (mod.collection === 'appointments') {
    title = isPaid ? 'Appointment Receipt' : 'Appointment Invoice';
  } else if (mod.collection === 'dispensing') {
    title = isPaid ? 'Pharmacy Receipt' : 'Pharmacy Invoice';
  }

  const serviceDate =
    mod.collection === 'appointments'
      ? dateTime(row.date)
      : row.date
        ? dateOnly(row.date)
        : issuedDate;

  const lineItems: InvoiceLineItem[] = [];
  if (mod.collection === 'appointments') {
    const reason = String(row.reason ?? '').trim() || 'Clinic consultation appointment';
    const doctor = String(row.doctor ?? '').trim();
    lineItems.push({
      description: reason,
      detail: [doctor ? `Provider: ${doctor}` : '', row.status ? `Status: ${String(row.status)}` : '']
        .filter(Boolean)
        .join(' · '),
      amount: totalAmount,
    });
  } else if (mod.collection === 'dispensing') {
    const rawItems = String(row.items ?? '').trim() || 'Dispensed medications';
    lineItems.push({
      description: rawItems,
      detail: row.paymentMethod ? `Dispensed · ${String(row.paymentMethod)}` : 'Pharmacy dispensing',
      amount: totalAmount,
    });
  } else {
    const desc = String(row.description ?? '').trim() || String(row.category ?? 'Clinic ledger entry');
    const cat = String(row.category ?? '').trim();
    lineItems.push({
      description: desc,
      detail: [cat, row.type ? String(row.type) : ''].filter(Boolean).join(' · '),
      amount: totalAmount,
    });
  }

  return {
    documentNo: `${prefix}-${idCode}`,
    documentKind,
    title,
    issuedDate,
    serviceDate,
    patientName: String(row.patientName || linkedPatient?.fullName || '').trim(),
    patientId: linkedPatient?.id ? formatShortId(linkedPatient.id) : null,
    patientPhone: String(linkedPatient?.phone ?? '').trim(),
    doctor: String(row.doctor ?? '').trim(),
    category: String(row.category ?? '').trim(),
    paymentMethod: String(row.paymentMethod ?? '').trim(),
    paymentStatus,
    lineItems,
    totalAmount,
    amountPaid,
    balanceDue,
    isPartlyPaid,
  };
}

/** Builds a printable Income & Expense Period Statement for the Finance / Invoice module. */
export function buildLedgerStatementDocument(
  rows: Row[],
  periodLabel: string,
  issuedDate: string = today(),
): LedgerStatementDoc {
  const sorted = [...rows].sort((a, b) =>
    String(b.date ?? '').localeCompare(String(a.date ?? '')),
  );

  let totalIncome = 0;
  let totalExpense = 0;
  let incomeCount = 0;
  let expenseCount = 0;

  const entries = sorted.map((r) => {
    const amount = Math.max(0, Number(r.amount ?? 0) || 0);
    const type = String(r.type ?? 'Income');
    if (type.toLowerCase() === 'expense') {
      totalExpense += amount;
      expenseCount += 1;
    } else {
      totalIncome += amount;
      incomeCount += 1;
    }
    return {
      id: formatShortId(r.id),
      date: r.date ? dateOnly(r.date) : '—',
      type,
      category: String(r.category ?? 'General'),
      description: String(r.description ?? '—'),
      paymentMethod: String(r.paymentMethod ?? '—'),
      amount,
    };
  });

  const periodSlug = periodLabel.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase() || 'ALL';

  return {
    statementNo: `STMT-${periodSlug}-${issuedDate.replace(/-/g, '')}`,
    issuedDate,
    periodLabel,
    totalIncome,
    totalExpense,
    netBalance: totalIncome - totalExpense,
    incomeCount,
    expenseCount,
    entries,
  };
}
