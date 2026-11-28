import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConsultationVisitSummary,
  buildInvoiceDocument,
  buildLedgerStatementDocument,
  findLinkedPatient,
  parsePrescriptionLines,
} from '../src/lib/printDocuments';
import { MODULES } from '../src/modules';
import type { Row } from '../src/lib/types';

test('findLinkedPatient matches patients case-insensitively and parsePrescriptionLines splits prescriptions cleanly', () => {
  const patients: Row[] = [
    { id: 'pat-12345678', fullName: 'Amina Noor', phone: '0700 111 222', allergies: 'Penicillin' },
  ];
  assert.equal(findLinkedPatient('  amina noor ', patients)?.id, 'pat-12345678');
  assert.equal(findLinkedPatient('Unknown', patients), null);

  assert.deepEqual(
    parsePrescriptionLines('- Paracetamol 500mg twice daily\n• Rest and hydration; Follow up in 5 days'),
    ['Paracetamol 500mg twice daily', 'Rest and hydration', 'Follow up in 5 days'],
  );
});

test('buildConsultationVisitSummary formats vitals, allergy alerts, prescriptions, and linked patient metadata', () => {
  const consultation: Row = {
    id: 'cons98765432',
    patientName: 'Amina Noor',
    doctor: 'Dr. Karimi',
    date: '2026-11-28',
    bloodPressure: '120/80',
    temperature: '37.2',
    weight: '64',
    complaint: 'Persistent headache for three days',
    diagnosis: 'Tension headache',
    prescription: 'Paracetamol 500 mg twice daily for 3 days\nHydration and rest',
    followUpDate: '2026-12-05',
    notes: 'Return earlier if symptoms worsen.',
  };
  const patient: Row = {
    id: 'pat11223344',
    fullName: 'Amina Noor',
    phone: '0700 111 222',
    gender: 'Female',
    dateOfBirth: '1991-04-10',
    bloodGroup: 'A+',
    allergies: 'Penicillin',
  };

  const doc = buildConsultationVisitSummary(consultation, patient, '2026-11-28');
  assert.equal(doc.documentNo, 'VS-CONS9876');
  assert.equal(doc.patientId, 'pat11223');
  assert.equal(doc.hasAllergyWarning, true);
  assert.equal(doc.allergies, 'Penicillin');
  assert.equal(doc.vitals.hasAny, true);
  assert.equal(doc.vitals.bloodPressure, '120/80 mmHg');
  assert.equal(doc.vitals.temperature, '37.2 °C');
  assert.equal(doc.vitals.weight, '64 kg');
  assert.deepEqual(doc.prescriptionLines, [
    'Paracetamol 500 mg twice daily for 3 days',
    'Hydration and rest',
  ]);
  assert.equal(doc.followUpDate, '2026-12-05');

  // "None known" should not trigger an allergy warning banner
  const noAllergyDoc = buildConsultationVisitSummary(
    consultation,
    { ...patient, allergies: 'None known' },
    '2026-11-28',
  );
  assert.equal(noAllergyDoc.hasAllergyWarning, false);
});

test('buildInvoiceDocument handles paid receipts, unpaid invoices, and accounting expense vouchers', () => {
  const paidAppt: Row = {
    id: 'appt11112222',
    patientName: 'Sample Patient A',
    doctor: 'Dr. Sample',
    date: '2026-11-28T09:30',
    reason: 'Follow-up',
    status: 'Completed',
    fee: 500,
    paymentStatus: 'Paid',
  };
  const paidDoc = buildInvoiceDocument(MODULES.appointments, paidAppt, null, '2026-11-28');
  assert.equal(paidDoc.documentKind, 'receipt');
  assert.equal(paidDoc.documentNo, 'RCP-APPT1111');
  assert.equal(paidDoc.totalAmount, 500);
  assert.equal(paidDoc.amountPaid, 500);
  assert.equal(paidDoc.balanceDue, 0);

  const unpaidDispensing: Row = {
    id: 'disp33334444',
    patientName: 'Sample Patient B',
    items: 'Amoxicillin 250 mg x 14',
    amount: 168,
    paymentMethod: 'Card',
    paymentStatus: 'Unpaid',
    date: '2026-11-28',
  };
  const unpaidDoc = buildInvoiceDocument(MODULES.dispensing, unpaidDispensing, null, '2026-11-28');
  assert.equal(unpaidDoc.documentKind, 'invoice');
  assert.equal(unpaidDoc.documentNo, 'INV-DISP3333');
  assert.equal(unpaidDoc.amountPaid, 0);
  assert.equal(unpaidDoc.balanceDue, 168);

  const expenseEntry: Row = {
    id: 'acct55556666',
    type: 'Expense',
    category: 'Medical supplies',
    description: 'Syringes restock',
    amount: 3600,
    paymentMethod: 'Cash',
    date: '2026-11-28',
  };
  const voucherDoc = buildInvoiceDocument(MODULES.accounting, expenseEntry, null, '2026-11-28');
  assert.equal(voucherDoc.documentKind, 'voucher');
  assert.equal(voucherDoc.documentNo, 'VCH-ACCT5555');
  assert.equal(voucherDoc.title, 'Clinic Expense Voucher');
  assert.equal(voucherDoc.balanceDue, 0);
});

test('buildLedgerStatementDocument computes period totals and sorts entries newest first', () => {
  const entries: Row[] = [
    { id: 'e1', date: '2026-11-01', type: 'Income', category: 'Consultation fee', description: 'Visits', amount: 1300, paymentMethod: 'Cash' },
    { id: 'e2', date: '2026-11-15', type: 'Expense', category: 'Utilities', description: 'Power bill', amount: 500, paymentMethod: 'Mobile transfer' },
    { id: 'e3', date: '2026-11-20', type: 'Income', category: 'Pharmacy sales', description: 'Dispensing', amount: 700, paymentMethod: 'Card' },
  ];

  const stmt = buildLedgerStatementDocument(entries, '2026-11', '2026-11-28');
  assert.equal(stmt.totalIncome, 2000);
  assert.equal(stmt.totalExpense, 500);
  assert.equal(stmt.netBalance, 1500);
  assert.equal(stmt.incomeCount, 2);
  assert.equal(stmt.expenseCount, 1);
  assert.equal(stmt.entries[0].date, '2026-11-20');
  assert.equal(stmt.entries[2].date, '2026-11-01');
});
