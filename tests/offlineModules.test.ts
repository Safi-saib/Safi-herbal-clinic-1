import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInventoryStats,
  calculateQarzSummary,
  getDaysUntilExpiry,
  getMedicineStatus,
} from '../src/lib/offlineSync.ts';
import { BRAND, CLINIC_PROFILE, getTagline } from '../src/config/brand.ts';

test('BRAND and CLINIC_PROFILE expose Safi Natural Care Clinic details, supported currencies, and trilingual taglines', () => {
  assert.equal(BRAND.company, 'Safi Natural Care Clinic');
  assert.equal(BRAND.product, 'Clinic Management System');
  assert.equal(BRAND.currency, 'AFN');
  assert.deepEqual([...BRAND.supportedCurrencies], ['AFN', 'USD', 'PKR', 'IRT']);
  assert.equal(CLINIC_PROFILE.location, 'Kabul, Afghanistan');
  assert.equal(CLINIC_PROFILE.phone, '+93780299299');
  assert.equal(CLINIC_PROFILE.email, 'info@safihealthcare.com');
  assert.equal(CLINIC_PROFILE.website, 'www.safihealthcare.com');
  assert.ok(CLINIC_PROFILE.clinicalServices.length >= 6);
  assert.ok(getTagline('en').includes('Herbal Medicine'));
  assert.ok(getTagline('ps').length > 0);
  assert.ok(getTagline('fa').length > 0);
});

test('calculateQarzSummary computes receivable, payable, payments, and net position accurately', () => {
  const summary = calculateQarzSummary([
    { entity_type: 'patient', transaction_type: 'debit', amount: 1500 },
    { entity_type: 'patient', transaction_type: 'payment', amount: 400 },
    { entity_type: 'supplier', transaction_type: 'credit', amount: 900 },
    { entity_type: 'supplier', transaction_type: 'payment', amount: 250 },
  ]);

  assert.equal(summary.patientReceivable, 1100);
  assert.equal(summary.supplierPayable, 650);
  assert.equal(summary.totalPayments, 650);
  assert.equal(summary.netPosition, 450);
  assert.equal(summary.totalEntries, 4);
});

test('calculateQarzSummary returns zeroes for empty ledger', () => {
  const summary = calculateQarzSummary([]);
  assert.deepEqual(summary, {
    patientReceivable: 0,
    supplierPayable: 0,
    totalPayments: 0,
    netPosition: 0,
    totalEntries: 0,
  });
});

test('medicine expiry and stock status helpers classify expired, expiring-soon, low-stock, and in-stock', () => {
  const refDate = new Date('2026-06-15T12:00:00Z');
  const items = [
    { expiry_date: '2026-06-01', quantity_in_stock: 50, low_stock_threshold: 10 }, // expired
    { expiry_date: '2026-06-30', quantity_in_stock: 40, low_stock_threshold: 10 }, // expiring-soon (15 days)
    { expiry_date: '2027-06-15', quantity_in_stock: 8, low_stock_threshold: 15 }, // low-stock
    { expiry_date: '2027-06-15', quantity_in_stock: 100, low_stock_threshold: 20 }, // in-stock
  ];

  assert.ok(getDaysUntilExpiry(items[0].expiry_date, refDate) < 0);
  assert.equal(getMedicineStatus(items[0], refDate), 'expired');
  assert.equal(getMedicineStatus(items[1], refDate), 'expiring-soon');
  assert.equal(getMedicineStatus(items[2], refDate), 'low-stock');
  assert.equal(getMedicineStatus(items[3], refDate), 'in-stock');

  const stats = calculateInventoryStats(items, refDate);
  assert.deepEqual(stats, {
    total: 4,
    lowStock: 1,
    expiringSoon: 1,
    expired: 1,
  });
});

test('currencyRates validates positive rates and normalizes multi-currency Qarz totals into AFN', async () => {
  const {
    DEFAULT_EXCHANGE_RATES,
    convertToAfn,
    sanitizeExchangeRates,
    validateExchangeRateInput,
  } = await import('../src/lib/currencyRates.ts');

  const valid = validateExchangeRateInput({ AFN: '1', USD: '72', PKR: '0.26', IRT: '0.0015' });
  assert.equal(valid.ok, true);
  assert.equal(valid.rates?.USD, 72);

  const invalid = validateExchangeRateInput({ AFN: '1', USD: '-5', PKR: '0.25', IRT: '0.0012' });
  assert.equal(invalid.ok, false);

  const sanitized = sanitizeExchangeRates({ USD: 'bad', PKR: 0.3, IRT: -1 });
  assert.equal(sanitized.AFN, 1);
  assert.equal(sanitized.USD, DEFAULT_EXCHANGE_RATES.USD);
  assert.equal(sanitized.PKR, 0.3);
  assert.equal(sanitized.IRT, DEFAULT_EXCHANGE_RATES.IRT);

  assert.equal(convertToAfn(10, 'USD', { AFN: 1, USD: 72, PKR: 0.25, IRT: 0.0012 }), 720);
  // Uses booked rate when explicitly stored on entry
  assert.equal(convertToAfn(10, 'USD', { AFN: 1, USD: 72, PKR: 0.25, IRT: 0.0012 }, 70), 700);

  const multiCurrencySummary = calculateQarzSummary(
    [
      { entity_type: 'patient', transaction_type: 'debit', amount: 100, currency: 'AFN', exchange_rate: 1 },
      { entity_type: 'patient', transaction_type: 'debit', amount: 10, currency: 'USD', exchange_rate: 72 },
      { entity_type: 'patient', transaction_type: 'payment', amount: 400, currency: 'PKR', exchange_rate: 0.25 },
      { entity_type: 'supplier', transaction_type: 'credit', amount: 100000, currency: 'IRT', exchange_rate: 0.0012 },
    ],
    { AFN: 1, USD: 72, PKR: 0.25, IRT: 0.0012 },
  );

  // Patient debit: 100 + 720 = 820 AFN; payment: 400 * 0.25 = 100 AFN => Receivable: 720 AFN
  // Supplier credit: 100,000 * 0.0012 = 120 AFN => Payable: 120 AFN
  // Net: 720 - 120 = 600 AFN
  assert.equal(multiCurrencySummary.patientReceivable, 720);
  assert.equal(multiCurrencySummary.supplierPayable, 120);
  assert.equal(multiCurrencySummary.totalPayments, 100);
  assert.equal(multiCurrencySummary.netPosition, 600);
});

test('sync config persists Auto-Sync on Online toggle and formats forced sync outcome messages', async () => {
  const {
    describeSyncResult,
    loadSyncConfig,
    setAutoSyncOnOnline,
    shouldRunAutoSync,
  } = await import('../src/lib/offlineSync.ts');

  assert.equal(loadSyncConfig().autoSyncOnOnline, true);
  assert.equal(shouldRunAutoSync(loadSyncConfig()), true);

  const disabled = setAutoSyncOnOnline(false);
  assert.equal(disabled.autoSyncOnOnline, false);
  assert.equal(shouldRunAutoSync(loadSyncConfig()), false);

  const reenabled = setAutoSyncOnOnline(true);
  assert.equal(reenabled.autoSyncOnOnline, true);

  assert.match(describeSyncResult({ processed: 0, remaining: 0, skippedReason: 'empty' }), /up to date/i);
  assert.match(describeSyncResult({ processed: 0, remaining: 2, skippedReason: 'offline' }), /offline/i);
  assert.match(describeSyncResult({ processed: 0, remaining: 3, skippedReason: 'unconfigured' }), /Local browser mode/i);
  assert.match(describeSyncResult({ processed: 0, remaining: 1, skippedReason: 'disabled' }), /Auto-Sync on Online is disabled/i);
  assert.match(describeSyncResult({ processed: 4, remaining: 0 }), /4 records synced/i);
});
