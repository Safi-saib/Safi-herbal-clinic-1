import type { Role, Row } from './types';
import type { Store } from './store';
import { BRAND } from '../config/brand';

export const BACKUP_COLLECTIONS = [
  'patients',
  'appointments',
  'consultations',
  'dispensing',
  'inventory',
  'accounting',
  'staff',
  'settings',
  'activity',
  'users',
] as const;

export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];
export type BackupTrigger = 'manual' | 'daily-auto';

export interface BackupScheduleConfig {
  enabled: boolean;
  scheduledTime: string; // HH:MM (24-hour local clinic time)
  retentionCount: number; // Number of recent snapshots to keep
  autoDownload: boolean;
  lastBackupAt: string | null;
}

export interface DatabaseBackupSnapshot {
  schemaVersion: 1;
  app: string;
  generatedAt: string;
  generatedBy: string;
  trigger: BackupTrigger;
  storageMode: 'local' | 'supabase';
  summary: {
    totalRecords: number;
    collectionCounts: Record<string, number>;
  };
  collections: Record<string, Row[]>;
}

export interface StoredBackupRecord extends Row {
  filename: string;
  trigger: BackupTrigger;
  generatedBy: string;
  totalRecords: number;
  sizeBytes: number;
  storageMode: 'local' | 'supabase';
  snapshotJson: string;
}

export const DEFAULT_BACKUP_CONFIG: BackupScheduleConfig = {
  enabled: true,
  scheduledTime: '02:00',
  retentionCount: 7,
  autoDownload: false,
  lastBackupAt: null,
};

const SENSITIVE_USER_KEYS = new Set(['passwordHash', 'salt', 'recoverySalt', 'recoveryHash']);

/** Only clinic owners (administrators) may configure or download database backups. */
export function canManageBackups(role?: Role | null): boolean {
  return role === 'owner';
}

/** Redacts password hashes and recovery secrets from user rows before exporting JSON backups. */
export function sanitizeUserRow(row: Row): Row {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!SENSITIVE_USER_KEYS.has(k)) {
      clean[k] = v;
    }
  }
  return clean as Row;
}

/** Builds a structured, security-sanitized JSON snapshot object from collected table data. */
export function buildBackupSnapshot(params: {
  collections: Record<string, Row[]>;
  generatedBy: string;
  trigger: BackupTrigger;
  storageMode: 'local' | 'supabase';
  now?: Date;
}): DatabaseBackupSnapshot {
  const now = params.now ?? new Date();
  const sanitized: Record<string, Row[]> = {};
  const collectionCounts: Record<string, number> = {};
  let totalRecords = 0;

  for (const name of BACKUP_COLLECTIONS) {
    const rawRows = params.collections[name] ?? [];
    const rows = name === 'users' ? rawRows.map(sanitizeUserRow) : rawRows;
    sanitized[name] = rows;
    collectionCounts[name] = rows.length;
    totalRecords += rows.length;
  }

  return {
    schemaVersion: 1,
    app: `${BRAND.company} ${BRAND.product}`,
    generatedAt: now.toISOString(),
    generatedBy: params.generatedBy,
    trigger: params.trigger,
    storageMode: params.storageMode,
    summary: {
      totalRecords,
      collectionCounts,
    },
    collections: sanitized,
  };
}

/** Formats local YYYY-MM-DD date key for daily backup scheduling. */
export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parses an HH:MM string into validated hour and minute integers. */
export function parseScheduleTime(timeStr: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!match) return { hour: 2, minute: 0 };
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return { hour, minute };
}

/**
 * Returns true when automated daily backups are enabled, today's scheduled time has
 * been reached (or passed), and no backup has been recorded yet on today's local date.
 */
export function isDailyBackupDue(
  config: BackupScheduleConfig,
  now: Date = new Date(),
): boolean {
  if (!config.enabled) return false;

  const todayKey = localDateKey(now);
  if (config.lastBackupAt) {
    const lastDate = new Date(config.lastBackupAt);
    if (!Number.isNaN(lastDate.getTime()) && localDateKey(lastDate) === todayKey) {
      return false;
    }
  }

  const { hour, minute } = parseScheduleTime(config.scheduledTime);
  const scheduledToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  return now.getTime() >= scheduledToday.getTime();
}

/** Computes a concise, human-readable label for the next automated daily backup run. */
export function computeNextBackupLabel(config: BackupScheduleConfig, now: Date = new Date()): string {
  if (!config.enabled) return 'Paused';
  const { hour, minute } = parseScheduleTime(config.scheduledTime);
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  if (isDailyBackupDue(config, now)) {
    return 'Due now';
  }

  const todayKey = localDateKey(now);
  const ranToday =
    Boolean(config.lastBackupAt) &&
    !Number.isNaN(new Date(config.lastBackupAt!).getTime()) &&
    localDateKey(new Date(config.lastBackupAt!)) === todayKey;

  if (ranToday) {
    return `Tomorrow at ${hhmm}`;
  }

  const scheduledToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  return now.getTime() < scheduledToday.getTime() ? `Today at ${hhmm}` : `Tomorrow at ${hhmm}`;
}

/** Returns IDs of older backups exceeding the retention count (keeps newest first). */
export function getExpiredBackupIds(backups: Row[], retentionCount: number): string[] {
  const limit = Math.max(1, Math.floor(retentionCount || 7));
  const sorted = [...backups].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return sorted.slice(limit).map((b) => b.id);
}

/** Builds a clean, timestamped backup filename. */
export function buildBackupFilename(now: Date = new Date(), includeTime = false): string {
  const datePart = localDateKey(now);
  if (!includeTime) {
    return `systech-clinic-backup-${datePart}.json`;
  }
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `systech-clinic-backup-${datePart}-${hh}${mm}.json`;
}

/** Formats byte counts into readable labels (B, KB, MB). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Triggers a browser download of a JSON backup string. */
export function downloadJsonText(filename: string, jsonText: string): boolean {
  try {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** Reads the backup schedule configuration from the clinic settings collection. */
export async function loadBackupConfig(activeStore: Store): Promise<BackupScheduleConfig> {
  const rows = await activeStore.list('settings');
  const saved = rows.find((r) => r.id === 'backup-config');
  if (!saved) return { ...DEFAULT_BACKUP_CONFIG };
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : DEFAULT_BACKUP_CONFIG.enabled,
    scheduledTime:
      typeof saved.scheduledTime === 'string' && saved.scheduledTime.trim()
        ? saved.scheduledTime
        : DEFAULT_BACKUP_CONFIG.scheduledTime,
    retentionCount:
      typeof saved.retentionCount === 'number' && saved.retentionCount >= 1
        ? saved.retentionCount
        : DEFAULT_BACKUP_CONFIG.retentionCount,
    autoDownload: typeof saved.autoDownload === 'boolean' ? saved.autoDownload : DEFAULT_BACKUP_CONFIG.autoDownload,
    lastBackupAt: typeof saved.lastBackupAt === 'string' ? saved.lastBackupAt : null,
  };
}

/** Persists backup schedule configuration under settings/backup-config. */
export async function saveBackupConfig(activeStore: Store, config: BackupScheduleConfig): Promise<BackupScheduleConfig> {
  await activeStore.put('settings', 'backup-config', { ...config });
  return config;
}

/**
 * Captures a complete database JSON snapshot across all clinic collections,
 * stores it in the `backups` history collection, updates `lastBackupAt`,
 * and prunes snapshots older than the configured retention count.
 */
export async function createAndStoreBackup(params: {
  store: Store;
  generatedBy: string;
  trigger: BackupTrigger;
  retentionCount?: number;
  now?: Date;
}): Promise<{
  record: StoredBackupRecord;
  snapshot: DatabaseBackupSnapshot;
  jsonText: string;
}> {
  const now = params.now ?? new Date();
  const entries = await Promise.all(
    BACKUP_COLLECTIONS.map(async (name) => [name, await params.store.list(name)] as const),
  );
  const collections = Object.fromEntries(entries) as Record<string, Row[]>;

  const snapshot = buildBackupSnapshot({
    collections,
    generatedBy: params.generatedBy,
    trigger: params.trigger,
    storageMode: params.store.mode,
    now,
  });

  const jsonText = JSON.stringify(snapshot, null, 2);
  const sizeBytes = new TextEncoder().encode(jsonText).length;
  const filename = buildBackupFilename(now, params.trigger === 'manual');

  const inserted = await params.store.insert('backups', {
    filename,
    trigger: params.trigger,
    generatedBy: params.generatedBy,
    totalRecords: snapshot.summary.totalRecords,
    sizeBytes,
    storageMode: params.store.mode,
    snapshotJson: jsonText,
  });

  const currentConfig = await loadBackupConfig(params.store);
  const retention = params.retentionCount ?? currentConfig.retentionCount;
  await saveBackupConfig(params.store, {
    ...currentConfig,
    lastBackupAt: now.toISOString(),
  });

  const allBackups = await params.store.list('backups');
  const expiredIds = getExpiredBackupIds(allBackups, retention);
  for (const id of expiredIds) {
    await params.store.remove('backups', id);
  }

  return {
    record: inserted as StoredBackupRecord,
    snapshot,
    jsonText,
  };
}
