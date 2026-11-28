import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBalanceDashboardData,
  buildMedicationFrequency,
  buildVisitHistorySeries,
  extractRecentPrescriptions,
  normalizeMedicationLabel,
} from '../src/lib/patientDashboard';
import { buildPatientFinancialSummary } from '../src/lib/patientReceipt';
import type { Row } from '../src/lib/types';

test('buildVisitHistorySeries aggregates appointments, consultations, and dispensing across trailing months', () => {
  const now = new Date(2026, 10, 28); // Nov 2026
  const visits: Row[] = [
    { id: 'v1', date: '2026-11-10T09:30' },
    { id: 'v2', date: '2026-11-28T11:00' },
    { id: 'v3', date: '2026-09-14T10:00' },
    { id: 'v4', date: '2025-01-01T10:00' }, // Outside 6-month window
  ];
  const consults: Row[] = [{ id: 'c1', date: '2026-11-28' }];
  const sales: Row[] = [
    { id: 's1', date: '2026-11-28' },
    { id: 's2', date: '2026-08-05' },
  ];

  const series = buildVisitHistorySeries(visits, consults, sales, 6, now);
  assert.equal(series.length, 6);
  assert.equal(series[0].monthKey, '2026-06');
  assert.equal(series[5].monthKey, '2026-11');

  const nov = series[5];
  assert.equal(nov.appointments, 2);
  assert.equal(nov.consultations, 1);
  assert.equal(nov.dispensing, 1);
  assert.equal(nov.total, 4);

  const sep = series.find((p) => p.monthKey === '2026-09')!;
  assert.equal(sep.appointments, 1);
  assert.equal(sep.total, 1);

  const aug = series.find((p) => p.monthKey === '2026-08')!;
  assert.equal(aug.dispensing, 1);
});

test('buildBalanceDashboardData computes settled vs outstanding slices and handles zero-charge patients', () => {
  const patient: Row = { id: 'p1', fullName: 'Sample Patient A' };
  const visits: Row[] = [
    { id: 'a1', date: '2026-11-28T09:30', fee: 600, paymentStatus: 'Paid' },
    { id: 'a2', date: '2026-11-29T10:00', fee: 400, paymentStatus: 'Unpaid' },
  ];
  const summary = buildPatientFinancialSummary(patient, visits, [], []);
  const data = buildBalanceDashboardData(summary);

  assert.equal(data.hasCharges, true);
  assert.equal(data.totalBilled, 1000);
  assert.equal(data.totalSettled, 600);
  assert.equal(data.outstanding, 400);
  assert.equal(data.settledPct, 60);
  assert.equal(data.outstandingPct, 40);
  assert.equal(data.slices.length, 2);
  assert.equal(data.slices[0].name, 'Settled');
  assert.equal(data.slices[1].name, 'Outstanding');

  const emptySummary = buildPatientFinancialSummary(patient, [], [], []);
  const emptyData = buildBalanceDashboardData(emptySummary);
  assert.equal(emptyData.hasCharges, false);
  assert.equal(emptyData.slices.length, 1);
});

test('extractRecentPrescriptions and buildMedicationFrequency combine consultations and dispensing chronologically', () => {
  const consults: Row[] = [
    {
      id: 'c1',
      date: '2026-11-28',
      doctor: 'Dr. Sample',
      diagnosis: 'Tension headache',
      prescription: 'Paracetamol 500 mg, twice daily for 3 days\nIbuprofen 400 mg as needed',
    },
  ];
  const sales: Row[] = [
    {
      id: 's1',
      date: '2026-11-29',
      items: 'Paracetamol 500 mg x 10',
      paymentMethod: 'Cash',
      paymentStatus: 'Paid',
    },
  ];

  const recent = extractRecentPrescriptions(consults, sales, 10);
  assert.equal(recent.length, 3);
  assert.equal(recent[0].source, 'Dispensed');
  assert.equal(recent[0].date, '2026-11-29');
  assert.equal(recent[1].source, 'Rx Consultation');
  assert.equal(recent[1].consultationRow?.id, 'c1');

  assert.equal(normalizeMedicationLabel('Paracetamol 500 mg x 10'), 'Paracetamol 500 mg');
  assert.equal(normalizeMedicationLabel('Paracetamol 500 mg, twice daily for 3 days'), 'Paracetamol 500 mg');

  const freq = buildMedicationFrequency(recent);
  assert.equal(freq[0].name, 'Paracetamol 500 mg');
  assert.equal(freq[0].count, 2);
  assert.equal(freq[1].name, 'Ibuprofen 400 mg as needed');
  assert.equal(freq[1].count, 1);
});
