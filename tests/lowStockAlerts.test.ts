import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOW_STOCK_CONFIG,
  buildLowStockNotificationMessage,
  classifyStockSeverity,
  detectNewlyFlaggedAlerts,
  evaluateLowStockAlerts,
  isAlertAcknowledged,
  resolveItemThreshold,
  type LowStockConfig,
} from '../src/lib/lowStockAlerts.ts';

test('resolveItemThreshold supports per-item reorder level with default fallback and global override mode', () => {
  const perItemCfg: LowStockConfig = { enabled: true, defaultThreshold: 20, useItemReorderLevel: true };
  assert.equal(resolveItemThreshold({ id: '1', createdAt: '', reorderLevel: 40 }, perItemCfg), 40);
  assert.equal(resolveItemThreshold({ id: '2', createdAt: '', reorderLevel: 0 }, perItemCfg), 20);
  assert.equal(resolveItemThreshold({ id: '3', createdAt: '' }, perItemCfg), 20);

  const globalCfg: LowStockConfig = { enabled: true, defaultThreshold: 50, useItemReorderLevel: false };
  assert.equal(resolveItemThreshold({ id: '1', createdAt: '', reorderLevel: 10 }, globalCfg), 50);
});

test('evaluateLowStockAlerts flags low/critical/out-of-stock items sorted by urgency and respects disabled state', () => {
  const rows = [
    { id: 'i1', createdAt: '', name: 'Paracetamol 500mg', category: 'Medicine', quantity: 100, reorderLevel: 30, unit: 'tablets' },
    { id: 'i2', createdAt: '', name: 'Amoxicillin 250mg', category: 'Medicine', quantity: 12, reorderLevel: 40, unit: 'caps' },
    { id: 'i3', createdAt: '', name: 'Surgical Gloves', category: 'Consumable', quantity: 0, reorderLevel: 25, unit: 'boxes' },
    { id: 'i4', createdAt: '', name: 'Saline IV', category: 'Consumable', quantity: 18, reorderLevel: 20, unit: 'bags' },
  ];

  const alerts = evaluateLowStockAlerts(rows, DEFAULT_LOW_STOCK_CONFIG);
  assert.equal(alerts.length, 3);
  assert.equal(alerts[0].id, 'i3');
  assert.equal(alerts[0].severity, 'out-of-stock');
  assert.equal(alerts[0].deficit, 25);

  assert.equal(alerts[1].id, 'i2');
  assert.equal(alerts[1].severity, 'critical');
  assert.equal(alerts[1].deficit, 28);

  assert.equal(alerts[2].id, 'i4');
  assert.equal(alerts[2].severity, 'low');
  assert.equal(alerts[2].deficit, 2);

  assert.deepEqual(evaluateLowStockAlerts(rows, { ...DEFAULT_LOW_STOCK_CONFIG, enabled: false }), []);
});

test('detectNewlyFlaggedAlerts fires when an item crosses below threshold or worsens', () => {
  const prev = evaluateLowStockAlerts(
    [{ id: 'a', createdAt: '', name: 'Ibuprofen', quantity: 15, reorderLevel: 20 }],
    DEFAULT_LOW_STOCK_CONFIG,
  );
  const nextSame = evaluateLowStockAlerts(
    [{ id: 'a', createdAt: '', name: 'Ibuprofen', quantity: 15, reorderLevel: 20 }],
    DEFAULT_LOW_STOCK_CONFIG,
  );
  assert.equal(detectNewlyFlaggedAlerts(prev, nextSame).length, 0);

  const nextWorse = evaluateLowStockAlerts(
    [
      { id: 'a', createdAt: '', name: 'Ibuprofen', quantity: 8, reorderLevel: 20 },
      { id: 'b', createdAt: '', name: 'Syringes', quantity: 5, reorderLevel: 20 },
    ],
    DEFAULT_LOW_STOCK_CONFIG,
  );
  const newlyFlagged = detectNewlyFlaggedAlerts(prev, nextWorse);
  assert.equal(newlyFlagged.length, 2);
});

test('isAlertAcknowledged dismisses at current level but automatically re-triggers if stock drops lower', () => {
  const [alert12] = evaluateLowStockAlerts(
    [{ id: 'a', createdAt: '', name: 'Amoxicillin', quantity: 12, reorderLevel: 40 }],
    DEFAULT_LOW_STOCK_CONFIG,
  );
  const ack = { a: 12 };
  assert.equal(isAlertAcknowledged(alert12, ack), true);

  const [alert8] = evaluateLowStockAlerts(
    [{ id: 'a', createdAt: '', name: 'Amoxicillin', quantity: 8, reorderLevel: 40 }],
    DEFAULT_LOW_STOCK_CONFIG,
  );
  assert.equal(isAlertAcknowledged(alert8, ack), false);
});

test('classifyStockSeverity and buildLowStockNotificationMessage format clear messages', () => {
  assert.equal(classifyStockSeverity(0, 20), 'out-of-stock');
  assert.equal(classifyStockSeverity(10, 20), 'critical');
  assert.equal(classifyStockSeverity(15, 20), 'low');

  const single = evaluateLowStockAlerts(
    [{ id: 'a', createdAt: '', name: 'Amoxicillin 250 mg', quantity: 12, reorderLevel: 40, unit: 'caps' }],
    DEFAULT_LOW_STOCK_CONFIG,
  );
  assert.equal(
    buildLowStockNotificationMessage(single),
    'Low-stock alert: Amoxicillin 250 mg fell to 12 caps (threshold: 40).',
  );

  const multi = evaluateLowStockAlerts(
    [
      { id: 'a', createdAt: '', name: 'Gauze', quantity: 0, reorderLevel: 20 },
      { id: 'b', createdAt: '', name: 'Amoxicillin', quantity: 5, reorderLevel: 40 },
      { id: 'c', createdAt: '', name: 'Saline', quantity: 15, reorderLevel: 20 },
    ],
    DEFAULT_LOW_STOCK_CONFIG,
  );
  assert.equal(
    buildLowStockNotificationMessage(multi),
    'Low-stock alert: 3 items below threshold (Gauze, Amoxicillin +1 more).',
  );
});
