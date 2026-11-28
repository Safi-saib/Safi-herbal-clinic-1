import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  Check,
  Filter,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { CollectionPage } from './CollectionPage';
import { MODULES } from '../modules';
import { store } from '../lib/store';
import { useCollection } from '../lib/useCollection';
import { useAuth } from '../lib/auth';
import { logActivity } from '../lib/activity';
import {
  DEFAULT_LOW_STOCK_CONFIG,
  buildLowStockNotificationMessage,
  detectNewlyFlaggedAlerts,
  emitInventoryChanged,
  evaluateLowStockAlerts,
  isAlertAcknowledged,
  loadLowStockConfig,
  saveLowStockConfig,
  type LowStockAlert,
  type LowStockConfig,
} from '../lib/lowStockAlerts';
import type { Row } from '../lib/types';
import { Badge, Button, Card, inputCls } from '../components/ui';

const ACK_STORAGE_KEY = 'systech_inventory_ack_alerts_v1';

function loadAcknowledgedMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(ACK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function InventoryPage({
  autoOpenNewToken,
  focusSearchToken,
}: {
  autoOpenNewToken?: number;
  focusSearchToken?: number;
}) {
  const { user } = useAuth();
  const { rows: inventoryRows, reload: reloadInventory } = useCollection('inventory');

  const [config, setConfig] = useState<LowStockConfig>(DEFAULT_LOW_STOCK_CONFIG);
  const [draftConfig, setDraftConfig] = useState<LowStockConfig>(DEFAULT_LOW_STOCK_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [ackMap, setAckMap] = useState<Record<string, number>>(() => loadAcknowledgedMap());
  const [alertToast, setAlertToast] = useState<string | null>(null);

  const prevAlertsRef = useRef<LowStockAlert[] | null>(null);

  useEffect(() => {
    let alive = true;
    loadLowStockConfig(store)
      .then((cfg) => {
        if (!alive) return;
        setConfig(cfg);
        setDraftConfig(cfg);
        setConfigLoaded(true);
      })
      .catch(() => {
        if (alive) setConfigLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(ACK_STORAGE_KEY, JSON.stringify(ackMap));
    } catch {
      // Ignore storage errors
    }
  }, [ackMap]);

  useEffect(() => {
    if (!alertToast) return;
    const t = window.setTimeout(() => setAlertToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [alertToast]);

  const allAlerts = useMemo(
    () => evaluateLowStockAlerts(inventoryRows, config),
    [inventoryRows, config],
  );

  const activeAlerts = useMemo(
    () => allAlerts.filter((a) => !isAlertAcknowledged(a, ackMap)),
    [allAlerts, ackMap],
  );

  const acknowledgedCount = allAlerts.length - activeAlerts.length;
  const alertById = useMemo(() => new Map(allAlerts.map((a) => [a.id, a])), [allAlerts]);

  // Automatically trigger notification toast & audit log when items fall below threshold.
  useEffect(() => {
    if (!configLoaded) return;
    if (prevAlertsRef.current === null) {
      prevAlertsRef.current = allAlerts;
      return;
    }
    const newlyFlagged = detectNewlyFlaggedAlerts(prevAlertsRef.current, allAlerts);
    prevAlertsRef.current = allAlerts;
    if (newlyFlagged.length > 0) {
      const msg = buildLowStockNotificationMessage(newlyFlagged);
      setAlertToast(msg);
      void logActivity('System (Inventory Alert)', 'Flagged', 'Inventory', msg);
    }
  }, [allAlerts, configLoaded]);

  const handleInventoryDataChanged = useCallback(() => {
    void reloadInventory();
    emitInventoryChanged();
  }, [reloadInventory]);

  const saveThresholdSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const saved = await saveLowStockConfig(store, draftConfig);
      setConfig(saved);
      setDraftConfig(saved);
      const nextAlerts = evaluateLowStockAlerts(inventoryRows, saved);
      await logActivity(
        user?.displayName ?? 'Staff',
        'Updated',
        'Inventory alerts',
        saved.enabled
          ? `${saved.useItemReorderLevel ? 'Per-item reorder level' : 'Global threshold'} (default ${saved.defaultThreshold}) · ${nextAlerts.length} flagged`
          : 'Automated low-stock alerts paused',
      );
      if (saved.enabled && nextAlerts.length > 0) {
        setAlertToast(buildLowStockNotificationMessage(nextAlerts));
      } else {
        setAlertToast(saved.enabled ? 'Threshold saved — all items are above threshold.' : 'Low-stock alerts paused.');
      }
      setShowSettings(false);
    } finally {
      setSavingConfig(false);
    }
  };

  const acknowledgeAlert = (alert: LowStockAlert) => {
    setAckMap((prev) => ({ ...prev, [alert.id]: alert.quantity }));
  };

  const resetAcknowledged = () => {
    setAckMap({});
  };

  const rowFilter = useMemo(
    () => (onlyLowStock ? (row: Row) => alertById.has(row.id) : undefined),
    [onlyLowStock, alertById],
  );

  const rowClassName = useCallback(
    (row: Row) => {
      const flagged = alertById.get(row.id);
      if (!flagged) return '';
      if (flagged.severity === 'out-of-stock' || flagged.severity === 'critical') {
        return 'bg-danger/10 border-l-2 border-l-danger';
      }
      return 'bg-gold/8 border-l-2 border-l-gold';
    },
    [alertById],
  );

  const criticalCount = activeAlerts.filter((a) => a.severity === 'out-of-stock' || a.severity === 'critical').length;

  return (
    <>
      <CollectionPage
        mod={MODULES.inventory}
        autoOpenNewToken={autoOpenNewToken}
        focusSearchToken={focusSearchToken}
        rowFilter={rowFilter}
        rowClassName={rowClassName}
        onDataChanged={handleInventoryDataChanged}
        header={
          <div className="mb-6 space-y-4">
            {/* Automated Low-Stock Notification Banner */}
            {config.enabled && activeAlerts.length > 0 ? (
              <div
                role="alert"
                className="overflow-hidden rounded-xl border border-danger/50 bg-linear-to-r from-danger/15 via-forest to-forest shadow-lg"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-danger/30 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-danger/50 bg-danger/20 text-danger">
                      <AlertTriangle size={16} />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-cream">
                        Automated low-stock alert · {activeAlerts.length}{' '}
                        {activeAlerts.length === 1 ? 'item' : 'items'} below threshold
                      </p>
                      <p className="text-xs text-muted">
                        {criticalCount > 0
                          ? `${criticalCount} critical or out of stock · `
                          : ''}
                        Policy:{' '}
                        {config.useItemReorderLevel
                          ? `per-item reorder level (default ${config.defaultThreshold})`
                          : `global threshold (${config.defaultThreshold})`}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={onlyLowStock ? 'gold' : 'ghost'}
                      onClick={() => setOnlyLowStock((v) => !v)}
                    >
                      <Filter size={14} />
                      {onlyLowStock ? 'Showing low stock only' : `Filter low stock (${allAlerts.length})`}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowSettings((s) => !s)}
                    >
                      <SlidersHorizontal size={14} /> Threshold settings
                    </Button>
                  </div>
                </div>

                <ul className="divide-y divide-line/60">
                  {activeAlerts.slice(0, 6).map((alert) => (
                    <li
                      key={alert.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Badge tone={alert.severity === 'low' ? 'gold' : 'danger'}>
                          {alert.severity === 'out-of-stock'
                            ? 'Out of stock'
                            : alert.severity === 'critical'
                              ? 'Critical'
                              : 'Low stock'}
                        </Badge>
                        <span className="truncate font-medium text-cream">{alert.name}</span>
                        <span className="hidden text-xs text-muted sm:inline">({alert.category})</span>
                      </div>

                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-cream">
                          <strong className={alert.severity === 'low' ? 'text-gold' : 'text-danger'}>
                            {alert.quantity}
                          </strong>
                          {alert.unit ? ` ${alert.unit}` : ''} on hand
                          <span className="text-muted"> · threshold {alert.threshold}</span>
                          {alert.deficit > 0 && (
                            <span className="ml-1.5 text-gold">(need +{alert.deficit})</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => acknowledgeAlert(alert)}
                          className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-muted transition hover:border-gold hover:text-gold"
                        >
                          <Check size={12} /> Acknowledge
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                {(activeAlerts.length > 6 || acknowledgedCount > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 bg-ink/30 px-4 py-2 text-xs text-muted">
                    <span>
                      {activeAlerts.length > 6
                        ? `Showing top 6 urgent alerts of ${activeAlerts.length}. Use “Filter low stock” to inspect all.`
                        : 'Alerts automatically re-appear if stock drops further.'}
                    </span>
                    {acknowledgedCount > 0 && (
                      <button
                        type="button"
                        onClick={resetAcknowledged}
                        className="inline-flex items-center gap-1 text-gold hover:underline"
                      >
                        <RotateCcw size={12} /> Show {acknowledgedCount} acknowledged
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-2.5 text-sm">
                  {config.enabled ? (
                    <BellRing size={16} className="text-ok" />
                  ) : (
                    <BellOff size={16} className="text-muted" />
                  )}
                  <span className="text-cream">
                    {!config.enabled
                      ? 'Automated low-stock alerts are paused.'
                      : allAlerts.length > 0
                        ? `All ${allAlerts.length} low-stock ${allAlerts.length === 1 ? 'alert is' : 'alerts are'} acknowledged.`
                        : 'All inventory items are above their low-stock threshold.'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {acknowledgedCount > 0 && config.enabled && (
                    <Button type="button" variant="ghost" onClick={resetAcknowledged}>
                      <RotateCcw size={14} /> Show {acknowledgedCount} acknowledged
                    </Button>
                  )}
                  {allAlerts.length > 0 && config.enabled && (
                    <Button
                      type="button"
                      variant={onlyLowStock ? 'gold' : 'ghost'}
                      onClick={() => setOnlyLowStock((v) => !v)}
                    >
                      <Filter size={14} />
                      {onlyLowStock ? 'Showing low stock only' : `Filter low stock (${allAlerts.length})`}
                    </Button>
                  )}
                  <Button type="button" variant="ghost" onClick={() => setShowSettings((s) => !s)}>
                    <SlidersHorizontal size={14} /> Threshold settings
                  </Button>
                </div>
              </Card>
            )}

            {/* Collapsible Threshold Settings Panel */}
            {showSettings && (
              <Card className="border-gold/40 p-4">
                <form onSubmit={saveThresholdSettings} className="grid gap-4 md:grid-cols-4 md:items-end">
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-ink/40 px-3 py-2.5 text-sm">
                    <input
                      type="checkbox"
                      checked={draftConfig.enabled}
                      onChange={(e) => setDraftConfig((c) => ({ ...c, enabled: e.target.checked }))}
                      className="h-4 w-4 accent-gold"
                    />
                    <span className="font-medium text-cream">Alerts enabled</span>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Threshold mode</span>
                    <select
                      className={inputCls}
                      value={draftConfig.useItemReorderLevel ? 'per-item' : 'global'}
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, useItemReorderLevel: e.target.value === 'per-item' }))
                      }
                    >
                      <option value="per-item">Per-item reorder level (fallback to default)</option>
                      <option value="global">Global threshold for all items</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-xs uppercase tracking-wider text-muted">
                      {draftConfig.useItemReorderLevel ? 'Default threshold' : 'Global threshold'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      className={inputCls}
                      value={draftConfig.defaultThreshold}
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, defaultThreshold: Math.max(0, Number(e.target.value || 0)) }))
                      }
                    />
                  </label>

                  <div className="flex gap-2">
                    <Button type="submit" disabled={savingConfig} className="flex-1">
                      {savingConfig ? 'Saving…' : 'Save threshold'}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setShowSettings(false)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              </Card>
            )}
          </div>
        }
      />

      {alertToast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-danger/60 bg-forest px-4 py-3 text-sm text-cream shadow-xl"
        >
          <AlertTriangle size={16} className="shrink-0 text-danger" aria-hidden="true" />
          <span>{alertToast}</span>
        </div>
      )}
    </>
  );
}
