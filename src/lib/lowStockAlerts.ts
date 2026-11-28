import type { Row } from './types';
import type { Store } from './store';

export type AlertSeverity = 'out-of-stock' | 'critical' | 'low';

export interface LowStockConfig {
  enabled: boolean;
  defaultThreshold: number;
  useItemReorderLevel: boolean;
}

export interface LowStockAlert {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  threshold: number;
  deficit: number;
  severity: AlertSeverity;
}

export const DEFAULT_LOW_STOCK_CONFIG: LowStockConfig = {
  enabled: true,
  defaultThreshold: 20,
  useItemReorderLevel: true,
};

export const INVENTORY_CHANGED_EVENT = 'systech:inventory-changed';

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  'out-of-stock': 0,
  critical: 1,
  low: 2,
};

/** Dispatches a lightweight browser event so TopNav and pharmacy views stay synced on stock changes. */
export function emitInventoryChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(INVENTORY_CHANGED_EVENT));
  }
}

/** Resolves the active low-stock threshold for an inventory item under the configured policy. */
export function resolveItemThreshold(row: Row, config: LowStockConfig): number {
  const fallback = Math.max(0, Number(config.defaultThreshold || 0));
  if (!config.useItemReorderLevel) {
    return fallback;
  }
  const itemLevel = Number(row.reorderLevel);
  if (Number.isFinite(itemLevel) && itemLevel > 0) {
    return itemLevel;
  }
  return fallback;
}

/** Classifies severity for an item at or below its low-stock threshold. */
export function classifyStockSeverity(quantity: number, threshold: number): AlertSeverity {
  if (quantity <= 0) return 'out-of-stock';
  if (threshold > 0 && quantity <= Math.max(1, Math.floor(threshold * 0.5))) {
    return 'critical';
  }
  return 'low';
}

/**
 * Evaluates all inventory rows against the defined threshold configuration and returns
 * flagged low-stock items ordered by urgency (out-of-stock -> critical -> low -> lowest ratio).
 */
export function evaluateLowStockAlerts(rows: Row[], config: LowStockConfig): LowStockAlert[] {
  if (!config.enabled) return [];

  const alerts: LowStockAlert[] = [];
  for (const row of rows) {
    const threshold = resolveItemThreshold(row, config);
    if (threshold <= 0) continue;
    const rawQty = Number(row.quantity);
    const quantity = Number.isFinite(rawQty) ? rawQty : 0;
    if (quantity <= threshold) {
      const severity = classifyStockSeverity(quantity, threshold);
      alerts.push({
        id: String(row.id),
        name: String(row.name || 'Unnamed item'),
        category: String(row.category || 'Inventory'),
        quantity,
        unit: String(row.unit || '').trim(),
        threshold,
        deficit: Math.max(0, threshold - quantity),
        severity,
      });
    }
  }

  return alerts.sort((a, b) => {
    const rankDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rankDiff !== 0) return rankDiff;
    const ratioA = a.threshold > 0 ? a.quantity / a.threshold : 0;
    const ratioB = b.threshold > 0 ? b.quantity / b.threshold : 0;
    if (ratioA !== ratioB) return ratioA - ratioB;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Returns alerts that are newly flagged or whose stock dropped further compared to a previous snapshot.
 * Used to automatically emit UI notifications when an item falls below its threshold.
 */
export function detectNewlyFlaggedAlerts(
  prevAlerts: LowStockAlert[],
  nextAlerts: LowStockAlert[],
): LowStockAlert[] {
  const prevById = new Map(prevAlerts.map((a) => [a.id, a]));
  return nextAlerts.filter((next) => {
    const prev = prevById.get(next.id);
    if (!prev) return true;
    return next.quantity < prev.quantity || SEVERITY_RANK[next.severity] < SEVERITY_RANK[prev.severity];
  });
}

/**
 * Returns true if the alert was acknowledged at the current (or lower) quantity.
 * If stock drops even lower after acknowledgment, the alert automatically re-surfaces.
 */
export function isAlertAcknowledged(
  alert: LowStockAlert,
  acknowledgedQtyById: Record<string, number>,
): boolean {
  if (!(alert.id in acknowledgedQtyById)) return false;
  return alert.quantity >= acknowledgedQtyById[alert.id];
}

/** Formats a clear notification message for toast banners and activity logs. */
export function buildLowStockNotificationMessage(alerts: LowStockAlert[]): string {
  if (alerts.length === 0) return '';
  if (alerts.length === 1) {
    const a = alerts[0];
    const qtyLabel = a.unit ? `${a.quantity} ${a.unit}` : `${a.quantity}`;
    return a.quantity <= 0
      ? `Out-of-stock alert: ${a.name} is at 0 (threshold: ${a.threshold}).`
      : `Low-stock alert: ${a.name} fell to ${qtyLabel} (threshold: ${a.threshold}).`;
  }
  const topNames = alerts
    .slice(0, 2)
    .map((a) => a.name)
    .join(', ');
  const extra = alerts.length > 2 ? ` +${alerts.length - 2} more` : '';
  return `Low-stock alert: ${alerts.length} items below threshold (${topNames}${extra}).`;
}

/** Loads persisted threshold configuration from settings/inventory-alerts. */
export async function loadLowStockConfig(activeStore: Store): Promise<LowStockConfig> {
  const rows = await activeStore.list('settings');
  const saved = rows.find((r) => r.id === 'inventory-alerts');
  if (!saved) return { ...DEFAULT_LOW_STOCK_CONFIG };
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : DEFAULT_LOW_STOCK_CONFIG.enabled,
    defaultThreshold:
      typeof saved.defaultThreshold === 'number' && saved.defaultThreshold >= 0
        ? saved.defaultThreshold
        : DEFAULT_LOW_STOCK_CONFIG.defaultThreshold,
    useItemReorderLevel:
      typeof saved.useItemReorderLevel === 'boolean'
        ? saved.useItemReorderLevel
        : DEFAULT_LOW_STOCK_CONFIG.useItemReorderLevel,
  };
}

/** Saves low-stock threshold settings under settings/inventory-alerts and broadcasts update. */
export async function saveLowStockConfig(
  activeStore: Store,
  config: LowStockConfig,
): Promise<LowStockConfig> {
  const sanitized: LowStockConfig = {
    enabled: Boolean(config.enabled),
    defaultThreshold: Math.max(0, Math.floor(Number(config.defaultThreshold) || 0)),
    useItemReorderLevel: Boolean(config.useItemReorderLevel),
  };
  await activeStore.put('settings', 'inventory-alerts', { ...sanitized });
  emitInventoryChanged();
  return sanitized;
}
