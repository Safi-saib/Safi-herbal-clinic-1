import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Clock, Database, Download, Play, ShieldCheck, Trash2 } from 'lucide-react';
import { store } from '../lib/store';
import { useAuth } from '../lib/auth';
import { logActivity } from '../lib/activity';
import { dateTime } from '../lib/format';
import {
  BACKUP_COLLECTIONS,
  DEFAULT_BACKUP_CONFIG,
  canManageBackups,
  computeNextBackupLabel,
  createAndStoreBackup,
  downloadJsonText,
  formatBytes,
  isDailyBackupDue,
  loadBackupConfig,
  saveBackupConfig,
  type BackupScheduleConfig,
  type StoredBackupRecord,
} from '../lib/backup';
import { Badge, Button, Card, EmptyState, PageHeader, Stat, inputCls } from '../components/ui';

const RETENTION_OPTIONS = [
  { label: 'Keep last 7 snapshots', value: 7 },
  { label: 'Keep last 14 snapshots', value: 14 },
  { label: 'Keep last 30 snapshots', value: 30 },
];

export function BackupPage() {
  const { user } = useAuth();
  const isOwner = canManageBackups(user?.role);

  const [config, setConfig] = useState<BackupScheduleConfig>(DEFAULT_BACKUP_CONFIG);
  const [backups, setBackups] = useState<StoredBackupRecord[]>([]);
  const [liveCount, setLiveCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'download' | 'save' | 'auto' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, storedBackups, counts] = await Promise.all([
        loadBackupConfig(store),
        store.list('backups'),
        Promise.all(BACKUP_COLLECTIONS.map(async (c) => (await store.list(c)).length)),
      ]);
      setConfig(cfg);
      setBackups(storedBackups as StoredBackupRecord[]);
      setLiveCount(counts.reduce((sum, n) => sum + n, 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load backup data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!isOwner) return null;

  const triggerManualDownload = async () => {
    setBusyAction('download');
    setError(null);
    try {
      const { record, snapshot, jsonText } = await createAndStoreBackup({
        store,
        generatedBy: user?.displayName ?? 'Owner',
        trigger: 'manual',
        retentionCount: config.retentionCount,
      });
      const ok = downloadJsonText(record.filename, jsonText);
      await logActivity(
        user?.displayName ?? 'Owner',
        'Backed up',
        'Database',
        `${snapshot.summary.totalRecords} records (${record.filename})`,
      );
      await loadData();
      setToast(
        ok
          ? `Downloaded ${record.filename} (${snapshot.summary.totalRecords} records).`
          : 'Snapshot saved, but the browser blocked the file download.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create database backup.');
    } finally {
      setBusyAction(null);
    }
  };

  const runDailySnapshotNow = async () => {
    setBusyAction('auto');
    setError(null);
    try {
      const { record, snapshot, jsonText } = await createAndStoreBackup({
        store,
        generatedBy: `${user?.displayName ?? 'Owner'} (Daily schedule)`,
        trigger: 'daily-auto',
        retentionCount: config.retentionCount,
      });
      if (config.autoDownload) {
        downloadJsonText(record.filename, jsonText);
      }
      await logActivity(
        user?.displayName ?? 'Owner',
        'Backed up',
        'Database',
        `Daily snapshot · ${snapshot.summary.totalRecords} records (${record.filename})`,
      );
      await loadData();
      setToast(
        config.autoDownload
          ? `Daily snapshot created and downloaded (${record.filename}).`
          : `Daily snapshot saved (${snapshot.summary.totalRecords} records).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not run daily backup.');
    } finally {
      setBusyAction(null);
    }
  };

  const saveSchedule = async (e: FormEvent) => {
    e.preventDefault();
    setBusyAction('save');
    setError(null);
    try {
      await saveBackupConfig(store, config);
      await logActivity(
        user?.displayName ?? 'Owner',
        'Updated',
        'Backup schedule',
        config.enabled
          ? `Daily at ${config.scheduledTime} · keep last ${config.retentionCount}`
          : 'Automated daily backups paused',
      );
      await loadData();
      setToast('Daily backup schedule saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save backup schedule.');
    } finally {
      setBusyAction(null);
    }
  };

  const downloadStoredSnapshot = async (item: StoredBackupRecord) => {
    const ok = downloadJsonText(item.filename, item.snapshotJson);
    if (ok) {
      await logActivity(user?.displayName ?? 'Owner', 'Exported', 'Database backup', item.filename);
      setToast(`Downloaded ${item.filename}.`);
    } else {
      setError('Could not download the selected backup file.');
    }
  };

  const deleteSnapshot = async (item: StoredBackupRecord) => {
    try {
      await store.remove('backups', item.id);
      await logActivity(user?.displayName ?? 'Owner', 'Deleted', 'Database backup', item.filename);
      await loadData();
      setToast(`Removed snapshot ${item.filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete snapshot.');
    }
  };

  const nextRunLabel = computeNextBackupLabel(config);
  const dueNow = isDailyBackupDue(config);

  return (
    <div>
      <PageHeader
        title="Database backups"
        subtitle="Automated daily JSON snapshots and on-demand downloads of your clinic system data."
        actions={
          <Button onClick={triggerManualDownload} disabled={busyAction !== null}>
            <Download size={16} />
            {busyAction === 'download' ? 'Creating snapshot…' : 'Download JSON snapshot'}
          </Button>
        }
      />

      {error && (
        <div className="mb-6 rounded-lg border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Daily automation"
          value={config.enabled ? 'Active' : 'Paused'}
          hint={`Next run: ${nextRunLabel}`}
        />
        <Stat
          label="Last backup"
          value={config.lastBackupAt ? dateTime(config.lastBackupAt) : 'Not yet run'}
          hint={dueNow ? 'Daily snapshot is due' : 'Protected'}
        />
        <Stat
          label="Stored snapshots"
          value={backups.length}
          hint={`Retention: last ${config.retentionCount}`}
        />
        <Stat
          label="Live clinic records"
          value={liveCount}
          hint={`Across ${BACKUP_COLLECTIONS.length} system collections`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold text-gold">
              <Clock size={17} /> Automated daily schedule
            </h2>
            <Badge tone={config.enabled ? 'ok' : 'neutral'}>{config.enabled ? 'Enabled' : 'Paused'}</Badge>
          </div>

          <form onSubmit={saveSchedule} className="space-y-4">
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-ink/40 p-3">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => setConfig((c) => ({ ...c, enabled: e.target.checked }))}
                className="mt-1 h-4 w-4 accent-gold"
              />
              <span className="text-sm">
                <span className="block font-medium text-cream">Enable automated daily backups</span>
                <span className="mt-0.5 block text-xs text-muted">
                  Automatically captures one full JSON snapshot each day after your chosen time.
                </span>
              </span>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Daily backup time</span>
              <input
                type="time"
                className={inputCls}
                value={config.scheduledTime}
                onChange={(e) => setConfig((c) => ({ ...c, scheduledTime: e.target.value }))}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Snapshot retention</span>
              <select
                className={inputCls}
                value={config.retentionCount}
                onChange={(e) => setConfig((c) => ({ ...c, retentionCount: Number(e.target.value) }))}
              >
                {RETENTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-ink/40 p-3">
              <input
                type="checkbox"
                checked={config.autoDownload}
                onChange={(e) => setConfig((c) => ({ ...c, autoDownload: e.target.checked }))}
                className="mt-1 h-4 w-4 accent-gold"
              />
              <span className="text-sm">
                <span className="block font-medium text-cream">Auto-download JSON file on daily run</span>
                <span className="mt-0.5 block text-xs text-muted">
                  Downloads a copy to this computer automatically when the daily backup completes.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="submit" disabled={busyAction !== null} className="flex-1">
                {busyAction === 'save' ? 'Saving…' : 'Save schedule'}
              </Button>
              <Button type="button" variant="ghost" disabled={busyAction !== null} onClick={runDailySnapshotNow}>
                <Play size={15} /> {busyAction === 'auto' ? 'Running…' : 'Run daily backup now'}
              </Button>
            </div>
          </form>

          <div className="mt-5 rounded-lg border border-gold/30 bg-gold/5 p-3.5 text-xs leading-relaxed text-muted">
            <p className="flex items-center gap-1.5 font-semibold text-gold">
              <ShieldCheck size={14} /> Security hygiene built in
            </p>
            <p className="mt-1">
              Every JSON snapshot includes patients, appointments, consultations, dispensing, inventory, accounting,
              staff, settings, activity logs, and account metadata while automatically redacting password hashes and
              recovery secrets.
            </p>
          </div>
        </Card>

        <Card className="overflow-hidden lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h2 className="flex items-center gap-2 font-semibold text-gold">
              <Database size={17} /> Saved snapshots
            </h2>
            <span className="text-xs text-muted">Storage mode: {store.mode}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ink/40 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="whitespace-nowrap px-3.5 py-3 font-medium">Created</th>
                  <th className="whitespace-nowrap px-3 py-3 font-medium">Type</th>
                  <th className="whitespace-nowrap px-3 py-3 font-medium">Records</th>
                  <th className="whitespace-nowrap px-3 py-3 font-medium">Size</th>
                  <th className="whitespace-nowrap px-3.5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-muted">
                      Loading snapshots…
                    </td>
                  </tr>
                )}
                {!loading && backups.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState text="No snapshots stored yet. Click Download JSON snapshot or Run daily backup now." />
                    </td>
                  </tr>
                )}
                {backups.map((item) => (
                  <tr key={item.id} className="border-b border-line/60 hover:bg-gold/5">
                    <td className="px-3.5 py-3">
                      <span className="block whitespace-nowrap text-cream">{dateTime(item.createdAt)}</span>
                      <span
                        title={item.filename}
                        className="block max-w-[210px] truncate font-mono text-[11px] text-muted"
                      >
                        {item.filename}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <Badge tone={item.trigger === 'daily-auto' ? 'ok' : 'gold'}>
                        {item.trigger === 'daily-auto' ? 'Daily auto' : 'Manual'}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-cream">{item.totalRecords}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-muted">{formatBytes(item.sizeBytes)}</td>
                    <td className="whitespace-nowrap px-3.5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void downloadStoredSnapshot(item)}
                        className="mr-3 inline-flex items-center gap-1 text-gold hover:text-gold-2"
                      >
                        <Download size={14} /> Download
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteSnapshot(item)}
                        className="inline-flex items-center gap-1 text-muted hover:text-danger"
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line px-4 py-2 text-xs text-muted">
            {backups.length} {backups.length === 1 ? 'snapshot' : 'snapshots'} stored · newest first
          </div>
        </Card>
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-gold/50 bg-forest px-4 py-3 text-sm text-gold shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
