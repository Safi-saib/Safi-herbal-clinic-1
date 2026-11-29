import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { useCollection } from '../lib/useCollection';
import { useAuth } from '../lib/auth';
import { logActivity } from '../lib/activity';
import { dateOnly, money, today } from '../lib/format';
import { formatShortId } from '../lib/search';
import type { PatientFinancialSummary } from '../lib/patientReceipt';
import {
  buildConsultationVisitSummary,
  buildInvoiceDocument,
  buildLedgerStatementDocument,
  findLinkedPatient,
} from '../lib/printDocuments';
import { BRAND, CLINIC_PROFILE } from '../config/brand';
import type { Row } from '../lib/types';
import type { ModuleDef } from '../modules';
import { Button, Modal } from './ui';

type ReceiptLayout = 'a4' | 'compact';

function ClinicLetterhead({ clinic, compact = false }: { clinic: Row; compact?: boolean }) {
  const clinicName = String(clinic.name || BRAND.company);
  const clinicField = String(clinic.field || CLINIC_PROFILE.field);
  const clinicAddress = String(clinic.address || CLINIC_PROFILE.location);
  const clinicPhone = String(clinic.phone || CLINIC_PROFILE.phone);
  const clinicEmail = String(clinic.email || CLINIC_PROFILE.email);
  const clinicWebsite = String(clinic.website || CLINIC_PROFILE.website);
  return (
    <div className="text-center">
      <p className={`${compact ? 'text-base' : 'text-xl'} font-bold tracking-tight text-ink`}>
        {clinicName}
      </p>
      {clinicField ? <p className="mt-0.5 text-[11px] font-medium text-ink/80">{clinicField}</p> : null}
      {clinicAddress ? <p className="mt-0.5 text-xs text-ink/75">{clinicAddress}</p> : null}
      <div className="mt-0.5 flex flex-wrap justify-center gap-x-3 text-xs text-ink/75">
        {clinicPhone ? <span className="tabular-nums">Tel: {clinicPhone}</span> : null}
        {clinicEmail ? <span>{clinicEmail}</span> : null}
        {clinicWebsite ? <span>{clinicWebsite}</span> : null}
        {clinic.hours ? <span>{String(clinic.hours)}</span> : null}
      </div>
    </div>
  );
}

/**
 * Printable Invoice / Receipt / Expense Voucher for Appointments, Pharmacy Dispensing,
 * and Finance (Income & Expenses). Supports both A4 Invoice and 80mm Compact Receipt layouts.
 */
export function ReceiptModal({ mod, row, onClose }: { mod: ModuleDef; row: Row; onClose: () => void }) {
  const { rows: settingsRows } = useCollection('settings');
  const { rows: patientRows } = useCollection('patients');
  const { user } = useAuth();
  const [layout, setLayout] = useState<ReceiptLayout>('a4');
  const [printError, setPrintError] = useState<string | null>(null);

  const clinic = (settingsRows.find((r) => r.id === 'clinic') ?? {}) as Row;
  const clinicName = String(clinic.name || BRAND.company);
  const linkedPatient = useMemo(
    () => findLinkedPatient(row.patientName, patientRows),
    [row.patientName, patientRows],
  );
  const doc = useMemo(
    () => buildInvoiceDocument(mod, row, linkedPatient),
    [mod, row, linkedPatient],
  );

  const handlePrint = () => {
    setPrintError(null);
    void logActivity(
      user?.displayName ?? 'Staff',
      'Printed',
      doc.documentKind === 'voucher' ? 'voucher' : 'invoice',
      `${doc.documentNo}${doc.patientName ? ` · ${doc.patientName}` : ''} (${money(doc.totalAmount)})`,
    );
    try {
      window.print();
    } catch {
      setPrintError('Printing is not available in this preview. Use your browser menu to print this page.');
    }
  };

  return (
    <Modal title={doc.title} onClose={onClose} wide={layout === 'a4'}>
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          Formatted for clean white-paper printing with navigation hidden automatically.
        </p>
        <div
          role="group"
          aria-label="Print layout format"
          className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-ink/60 p-0.5"
        >
          <button
            type="button"
            onClick={() => setLayout('a4')}
            aria-pressed={layout === 'a4'}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition ${
              layout === 'a4' ? 'bg-forest-2 text-gold' : 'text-muted hover:text-cream'
            }`}
          >
            A4 Invoice
          </button>
          <button
            type="button"
            onClick={() => setLayout('compact')}
            aria-pressed={layout === 'compact'}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition ${
              layout === 'compact' ? 'bg-forest-2 text-gold' : 'text-muted hover:text-cream'
            }`}
          >
            Compact Receipt
          </button>
        </div>
      </div>

      <div
        id="receipt-print"
        className={`print-sheet mx-auto rounded-lg border border-line bg-cream text-ink ${
          layout === 'compact' ? 'print-sheet-compact max-w-sm p-5' : 'p-6'
        }`}
      >
        <ClinicLetterhead clinic={clinic} compact={layout === 'compact'} />

        <hr className="my-4 border-ink/25" />

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-ink">{doc.title}</p>
            <p className="mt-0.5 text-xs text-ink/70">
              Status: <span className="font-semibold text-ink">{doc.paymentStatus}</span>
              {doc.paymentMethod ? ` · ${doc.paymentMethod}` : ''}
            </p>
          </div>
          <div className="text-right text-xs text-ink/75 tabular-nums">
            <p className="font-mono font-semibold text-ink">{doc.documentNo}</p>
            <p>Issued {doc.issuedDate}</p>
          </div>
        </div>

        <dl
          className={`mt-4 grid gap-x-6 gap-y-2 border-y border-ink/15 py-3 text-xs ${
            layout === 'compact' ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {doc.patientName ? (
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-ink/60">Patient</dt>
              <dd className="mt-0.5 font-semibold text-ink">{doc.patientName}</dd>
            </div>
          ) : null}
          {doc.patientId ? (
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-ink/60">Patient ID</dt>
              <dd className="mt-0.5 font-mono font-semibold text-ink">{doc.patientId}</dd>
            </div>
          ) : null}
          {doc.patientPhone ? (
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-ink/60">Phone</dt>
              <dd className="mt-0.5 font-medium text-ink tabular-nums">{doc.patientPhone}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-ink/60">Service date</dt>
            <dd className="mt-0.5 font-medium text-ink tabular-nums">{doc.serviceDate}</dd>
          </div>
          {doc.doctor ? (
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-ink/60">Clinician</dt>
              <dd className="mt-0.5 font-medium text-ink">{doc.doctor}</dd>
            </div>
          ) : null}
          {doc.category ? (
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-ink/60">Category</dt>
              <dd className="mt-0.5 font-medium text-ink">{doc.category}</dd>
            </div>
          ) : null}
        </dl>

        <div className="mt-4">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-ink/30 text-[11px] uppercase tracking-wider text-ink/70">
                <th className="py-1.5 pr-3 font-semibold">Description</th>
                <th className="py-1.5 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {doc.lineItems.map((item, idx) => (
                <tr key={idx} className="border-b border-ink/10">
                  <td className="py-2 pr-3">
                    <p className="font-medium text-ink">{item.description}</p>
                    {item.detail ? <p className="mt-0.5 text-[11px] text-ink/65">{item.detail}</p> : null}
                  </td>
                  <td className="whitespace-nowrap py-2 text-right font-semibold text-ink tabular-nums">
                    {money(item.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 ml-auto max-w-xs border-t border-ink/25 pt-3 text-sm tabular-nums">
          <div className="flex justify-between py-0.5 text-xs text-ink/75">
            <span>Subtotal</span>
            <span>{money(doc.totalAmount)}</span>
          </div>
          {doc.documentKind === 'voucher' ? (
            <div className="mt-1.5 flex justify-between border-t border-ink/30 pt-2 text-base font-bold text-ink">
              <span>Total Recorded</span>
              <span>{money(doc.totalAmount)}</span>
            </div>
          ) : (
            <>
              <div className="flex justify-between py-0.5 text-xs text-ink/75">
                <span>{doc.isPartlyPaid ? 'Payment Status' : 'Amount Paid'}</span>
                <span>{doc.isPartlyPaid ? 'Partly paid' : money(doc.amountPaid)}</span>
              </div>
              <div className="mt-1.5 flex justify-between border-t border-ink/30 pt-2 text-base font-bold text-ink">
                <span>{doc.balanceDue > 0 ? 'Balance Due' : 'Total Paid'}</span>
                <span>{money(doc.balanceDue > 0 ? doc.balanceDue : doc.totalAmount)}</span>
              </div>
            </>
          )}
        </div>

        {layout === 'a4' && (
          <div className="mt-8 grid grid-cols-2 gap-8 pt-4 text-xs text-ink/70">
            <div className="border-t border-ink/30 pt-2">
              <p className="font-medium text-ink">Prepared by</p>
              <p>{user?.displayName ?? 'Clinic Reception'}</p>
            </div>
            <div className="border-t border-ink/30 pt-2 text-right">
              <p className="font-medium text-ink">Authorized signature / stamp</p>
              <p>{doc.issuedDate}</p>
            </div>
          </div>
        )}

        <div className="mt-6 border-t border-ink/15 pt-3 text-center text-xs text-ink/65">
          <p>Thank you for choosing {clinicName}.</p>
          <p className="mt-1 text-[10px] leading-snug text-ink/55">{CLINIC_PROFILE.legalStatement}</p>
          <p className="mt-1 text-[10px] font-medium text-ink/50">Presented by {BRAND.poweredBy}</p>
        </div>
      </div>

      {printError && <p className="no-print mt-3 text-sm text-danger">{printError}</p>}

      <div className="no-print mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button onClick={handlePrint}>
          <Printer size={16} /> Print {doc.documentKind === 'voucher' ? 'Voucher' : layout === 'compact' ? 'Receipt' : 'Invoice'}
        </Button>
      </div>
    </Modal>
  );
}

/**
 * Print-Friendly Clinical Visit Summary modal for the Consultations module and Patient Profile.
 */
export function ConsultationSummaryModal({
  consultation,
  patient,
  onClose,
}: {
  consultation: Row;
  patient?: Row | null;
  onClose: () => void;
}) {
  const { rows: settingsRows } = useCollection('settings');
  const { rows: patientRows } = useCollection('patients');
  const { user } = useAuth();
  const [printError, setPrintError] = useState<string | null>(null);

  const clinic = (settingsRows.find((r) => r.id === 'clinic') ?? {}) as Row;
  const clinicName = String(clinic.name || BRAND.company);

  const linkedPatient = useMemo(
    () => patient ?? findLinkedPatient(consultation.patientName, patientRows),
    [patient, consultation.patientName, patientRows],
  );

  const doc = useMemo(
    () => buildConsultationVisitSummary(consultation, linkedPatient),
    [consultation, linkedPatient],
  );

  const handlePrint = () => {
    setPrintError(null);
    void logActivity(
      user?.displayName ?? 'Clinician',
      'Printed',
      'visit summary',
      `${doc.documentNo} · ${doc.patientName} (${doc.visitDate})`,
    );
    try {
      window.print();
    } catch {
      setPrintError('Printing is not available in this preview. Use your browser menu to print this page.');
    }
  };

  return (
    <Modal title="Clinical Visit Summary" onClose={onClose} wide>
      <div id="receipt-print" className="print-sheet rounded-lg border border-line bg-cream p-6 text-ink">
        <ClinicLetterhead clinic={clinic} />

        <hr className="my-4 border-ink/25" />

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-ink">
              Clinical Visit Summary & Prescription
            </p>
            <p className="mt-0.5 text-xs text-ink/70">
              Visit date: <span className="font-semibold text-ink tabular-nums">{doc.visitDate}</span>
              {' · '}
              Clinician: <span className="font-semibold text-ink">{doc.doctor}</span>
            </p>
          </div>
          <div className="text-right text-xs text-ink/75 tabular-nums">
            <p className="font-mono font-semibold text-ink">{doc.documentNo}</p>
            <p>Issued {doc.issuedDate}</p>
          </div>
        </div>

        {/* Patient Demographics */}
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 rounded-md border border-ink/15 bg-white/70 p-3.5 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-ink/60">Patient</dt>
            <dd className="mt-0.5 font-semibold text-ink">{doc.patientName}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-ink/60">Patient ID</dt>
            <dd className="mt-0.5 font-mono font-semibold text-ink">{doc.patientId || 'Walk-in'}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-ink/60">Phone</dt>
            <dd className="mt-0.5 font-medium text-ink tabular-nums">{doc.patientPhone || '—'}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-ink/60">Blood group</dt>
            <dd className="mt-0.5 font-medium text-ink">{doc.patientBloodGroup || '—'}</dd>
          </div>
          {(doc.patientGender || doc.patientDob) && (
            <div className="col-span-2">
              <dt className="text-[11px] uppercase tracking-wider text-ink/60">Gender · Date of birth</dt>
              <dd className="mt-0.5 font-medium text-ink tabular-nums">
                {[doc.patientGender, doc.patientDob].filter(Boolean).join(' · ')}
              </dd>
            </div>
          )}
          {doc.followUpDate && (
            <div className="col-span-2">
              <dt className="text-[11px] uppercase tracking-wider text-ink/60">Recommended follow-up</dt>
              <dd className="mt-0.5 font-semibold text-ink tabular-nums">{doc.followUpDate}</dd>
            </div>
          )}
        </dl>

        {doc.hasAllergyWarning && (
          <div className="mt-3 rounded-md border border-red-700/40 bg-red-50 px-3.5 py-2 text-xs text-red-900">
            <span className="font-bold uppercase tracking-wider">Recorded Allergies: </span>
            <span className="font-medium">{doc.allergies}</span>
          </div>
        )}

        {/* Vitals */}
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-ink/70">Vital Signs</p>
          <div className="grid grid-cols-3 divide-x divide-ink/15 rounded-md border border-ink/15 bg-white/70 text-xs">
            <div className="px-3 py-2">
              <p className="text-[11px] text-ink/60">Blood Pressure</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                {doc.vitals.bloodPressure || '—'}
              </p>
            </div>
            <div className="px-3 py-2">
              <p className="text-[11px] text-ink/60">Temperature</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                {doc.vitals.temperature || '—'}
              </p>
            </div>
            <div className="px-3 py-2">
              <p className="text-[11px] text-ink/60">Weight</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                {doc.vitals.weight || '—'}
              </p>
            </div>
          </div>
        </div>

        {/* Clinical Assessment & Plan */}
        <div className="mt-4 space-y-3 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-ink/15 bg-white/60 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/60">
                Chief Complaint
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-ink">
                {doc.complaint || 'Not recorded'}
              </p>
            </div>
            <div className="rounded-md border border-ink/15 bg-white/60 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/60">
                Clinical Diagnosis
              </p>
              <p className="mt-1 whitespace-pre-line text-sm font-semibold text-ink">
                {doc.diagnosis || 'Pending evaluation'}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-ink/20 bg-white/80 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/65">
              Prescription & Treatment Plan (Rx)
            </p>
            {doc.prescriptionLines.length === 0 ? (
              <p className="mt-1.5 text-sm text-ink/65">No medications prescribed during this visit.</p>
            ) : (
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-ink">
                {doc.prescriptionLines.map((line, i) => (
                  <li key={i} className="leading-snug">
                    {line}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {doc.notes && (
            <div className="rounded-md border border-ink/15 bg-white/60 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/60">
                Clinician Notes & Patient Instructions
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-ink">{doc.notes}</p>
            </div>
          )}
        </div>

        <div className="mt-8 grid grid-cols-2 gap-8 pt-4 text-xs text-ink/70">
          <div className="border-t border-ink/30 pt-2">
            <p className="font-semibold text-ink">{doc.doctor}</p>
            <p>Attending Clinician Signature</p>
          </div>
          <div className="border-t border-ink/30 pt-2 text-right tabular-nums">
            <p className="font-semibold text-ink">{doc.visitDate}</p>
            <p>Consultation Date</p>
          </div>
        </div>

        <div className="mt-6 border-t border-ink/15 pt-3 text-center text-xs text-ink/65">
          <p>Confidential medical summary issued by {clinicName}. Bring this sheet to your follow-up visit.</p>
          <p className="mt-1 text-[10px] leading-snug text-ink/55">{CLINIC_PROFILE.legalStatement}</p>
          <p className="mt-1 text-[10px] font-medium text-ink/50">Presented by {BRAND.poweredBy}</p>
        </div>
      </div>

      {printError && <p className="no-print mt-3 text-sm text-danger">{printError}</p>}

      <div className="no-print mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button onClick={handlePrint}>
          <Printer size={16} /> Print Visit Summary
        </Button>
      </div>
    </Modal>
  );
}

/**
 * Print-Friendly Financial Period Statement for the Finance / Invoice (Accounting) module.
 */
export function LedgerStatementModal({
  rows,
  periodLabel,
  onClose,
}: {
  rows: Row[];
  periodLabel: string;
  onClose: () => void;
}) {
  const { rows: settingsRows } = useCollection('settings');
  const { user } = useAuth();
  const [printError, setPrintError] = useState<string | null>(null);

  const clinic = (settingsRows.find((r) => r.id === 'clinic') ?? {}) as Row;
  const clinicName = String(clinic.name || BRAND.company);
  const stmt = useMemo(
    () => buildLedgerStatementDocument(rows, periodLabel),
    [rows, periodLabel],
  );

  const handlePrint = () => {
    setPrintError(null);
    void logActivity(
      user?.displayName ?? 'Staff',
      'Printed',
      'financial statement',
      `${stmt.statementNo} (${stmt.periodLabel}, ${stmt.entries.length} entries)`,
    );
    try {
      window.print();
    } catch {
      setPrintError('Printing is not available in this preview. Use your browser menu to print this page.');
    }
  };

  return (
    <Modal title="Financial Statement" onClose={onClose} wide>
      <div id="receipt-print" className="print-sheet rounded-lg border border-line bg-cream p-6 text-ink">
        <ClinicLetterhead clinic={clinic} />

        <hr className="my-4 border-ink/25" />

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-ink">
              Income & Expense Statement
            </p>
            <p className="mt-0.5 text-xs text-ink/70">
              Period: <span className="font-semibold text-ink">{stmt.periodLabel}</span>
            </p>
          </div>
          <div className="text-right text-xs text-ink/75 tabular-nums">
            <p className="font-mono font-semibold text-ink">{stmt.statementNo}</p>
            <p>Issued {stmt.issuedDate}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 divide-x divide-ink/15 rounded-md border border-ink/15 bg-white/70 text-xs tabular-nums">
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] uppercase tracking-wider text-ink/60">
              Total Income ({stmt.incomeCount})
            </p>
            <p className="mt-0.5 text-base font-bold text-ink">{money(stmt.totalIncome)}</p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] uppercase tracking-wider text-ink/60">
              Total Expenses ({stmt.expenseCount})
            </p>
            <p className="mt-0.5 text-base font-bold text-ink">{money(stmt.totalExpense)}</p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] uppercase tracking-wider text-ink/60">Net Balance</p>
            <p className="mt-0.5 text-base font-bold text-ink">{money(stmt.netBalance)}</p>
          </div>
        </div>

        <div className="mt-4">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-ink/30 text-[11px] uppercase tracking-wider text-ink/70">
                <th className="py-1.5 pr-2 font-semibold">Date</th>
                <th className="py-1.5 pr-2 font-semibold">Type</th>
                <th className="py-1.5 pr-2 font-semibold">Category</th>
                <th className="py-1.5 pr-2 font-semibold">Description</th>
                <th className="py-1.5 pr-2 font-semibold">Payment</th>
                <th className="py-1.5 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {stmt.entries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-ink/60">
                    No transactions recorded for this period.
                  </td>
                </tr>
              ) : (
                stmt.entries.map((entry) => (
                  <tr key={entry.id} className="border-b border-ink/10">
                    <td className="whitespace-nowrap py-1.5 pr-2 text-ink/80 tabular-nums">{entry.date}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2 font-medium">{entry.type}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2 text-ink/80">{entry.category}</td>
                    <td className="py-1.5 pr-2">{entry.description}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2 text-ink/80">{entry.paymentMethod}</td>
                    <td className="whitespace-nowrap py-1.5 text-right font-medium tabular-nums">
                      {money(entry.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-6 border-t border-ink/15 pt-3 text-center text-xs text-ink/60">
          Generated by {clinicName} · Presented by {BRAND.poweredBy}
        </p>
      </div>

      {printError && <p className="no-print mt-3 text-sm text-danger">{printError}</p>}

      <div className="no-print mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button onClick={handlePrint}>
          <Printer size={16} /> Print Statement
        </Button>
      </div>
    </Modal>
  );
}

// Printable patient financial summary receipt using the unified .print-sheet / #receipt-print styles.
export function PatientReceiptModal({
  summary,
  patient,
  onClose,
}: {
  summary: PatientFinancialSummary;
  patient: Row;
  onClose: () => void;
}) {
  const { rows } = useCollection('settings');
  const { user } = useAuth();
  const [printError, setPrintError] = useState<string | null>(null);
  const clinic = (rows.find((r) => r.id === 'clinic') ?? {}) as Row;
  const clinicName = String(clinic.name || BRAND.company);

  const handlePrint = () => {
    setPrintError(null);
    void logActivity(
      user?.displayName ?? 'Staff',
      'Printed',
      'patient receipt',
      `${summary.receiptNo} · ${summary.patientName} (${money(summary.totalBilled)})`,
    );
    try {
      window.print();
    } catch {
      setPrintError('Printing is not available in this preview. Use your browser menu to print this page.');
    }
  };

  return (
    <Modal title="Patient Financial Receipt" onClose={onClose} wide>
      <div id="receipt-print" className="print-sheet rounded-lg border border-line bg-cream p-6 text-ink">
        <ClinicLetterhead clinic={clinic} />

        <hr className="my-4 border-ink/25" />

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-bold uppercase tracking-wider">Patient Financial Summary Receipt</p>
          <p className="text-xs text-ink/75 tabular-nums">
            <span className="font-mono font-semibold text-ink">{summary.receiptNo}</span> · Issued {today()}
          </p>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 rounded-md border border-ink/15 bg-white/60 p-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="uppercase tracking-wider text-ink/60">Patient</dt>
            <dd className="mt-0.5 font-semibold text-ink">{summary.patientName}</dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-ink/60">Patient ID</dt>
            <dd className="mt-0.5 font-mono font-semibold text-ink">{formatShortId(summary.patientId)}</dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-ink/60">Phone</dt>
            <dd className="mt-0.5 font-medium text-ink tabular-nums">{summary.phone || '—'}</dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-ink/60">Records</dt>
            <dd className="mt-0.5 font-medium text-ink tabular-nums">
              {summary.visitCount} {summary.visitCount === 1 ? 'visit' : 'visits'} · {summary.dispensingCount}{' '}
              {summary.dispensingCount === 1 ? 'purchase' : 'purchases'}
            </dd>
          </div>
          {patient.dateOfBirth ? (
            <div>
              <dt className="uppercase tracking-wider text-ink/60">Date of birth</dt>
              <dd className="mt-0.5 font-medium text-ink tabular-nums">{dateOnly(patient.dateOfBirth)}</dd>
            </div>
          ) : null}
          {patient.bloodGroup ? (
            <div>
              <dt className="uppercase tracking-wider text-ink/60">Blood group</dt>
              <dd className="mt-0.5 font-medium text-ink">{String(patient.bloodGroup)}</dd>
            </div>
          ) : null}
        </dl>

        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink/70">Itemized Charges</p>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-ink/30 text-[11px] uppercase tracking-wider text-ink/70">
                <th className="py-1.5 pr-2 font-semibold">Date</th>
                <th className="py-1.5 pr-2 font-semibold">Type</th>
                <th className="py-1.5 pr-2 font-semibold">Description</th>
                <th className="py-1.5 pr-2 font-semibold">Status</th>
                <th className="py-1.5 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {summary.items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-ink/60">
                    No billable visits or pharmacy purchases recorded.
                  </td>
                </tr>
              ) : (
                summary.items.map((item) => (
                  <tr key={`${item.type}-${item.id}`} className="border-b border-ink/10">
                    <td className="whitespace-nowrap py-1.5 pr-2 text-ink/80 tabular-nums">{dateOnly(item.date)}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2 font-medium">{item.type}</td>
                    <td className="py-1.5 pr-2">{item.description}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2 text-ink/80">
                      {item.paymentStatus}
                      {item.paymentMethod ? ` · ${item.paymentMethod}` : ''}
                    </td>
                    <td className="whitespace-nowrap py-1.5 text-right font-medium tabular-nums">{money(item.amount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 ml-auto max-w-xs border-t border-ink/25 pt-3 text-sm tabular-nums">
          <div className="flex justify-between py-0.5 text-xs text-ink/75">
            <span>Appointments ({summary.visitCount})</span>
            <span>{money(summary.appointmentsTotal)}</span>
          </div>
          <div className="flex justify-between py-0.5 text-xs text-ink/75">
            <span>Pharmacy / Dispensing ({summary.dispensingCount})</span>
            <span>{money(summary.dispensingTotal)}</span>
          </div>
          <div className="mt-1.5 flex justify-between border-t border-ink/20 pt-1.5 font-semibold">
            <span>Total Billed</span>
            <span>{money(summary.totalBilled)}</span>
          </div>
          <div className="flex justify-between py-0.5 text-xs text-ink/75">
            <span>Settled / Paid</span>
            <span>{money(summary.totalSettled)}</span>
          </div>
          <div className="mt-1.5 flex justify-between border-t border-ink/30 pt-2 text-base font-bold">
            <span>Outstanding Balance</span>
            <span>{money(summary.outstanding)}</span>
          </div>
        </div>

        <div className="mt-6 border-t border-ink/15 pt-3 text-center text-xs text-ink/65">
          <p>Thank you for choosing {clinicName}.</p>
          <p className="mt-1 text-[10px] leading-snug text-ink/55">{CLINIC_PROFILE.legalStatement}</p>
          <p className="mt-1 text-[10px] font-medium text-ink/50">Presented by {BRAND.poweredBy}</p>
        </div>
      </div>

      {printError && <p className="no-print mt-3 text-sm text-danger">{printError}</p>}

      <div className="no-print mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button onClick={handlePrint}>
          <Printer size={16} /> Print Receipt
        </Button>
      </div>
    </Modal>
  );
}
