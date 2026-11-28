import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_COLLECTIONS,
  buildBackupFilename,
  buildBackupSnapshot,
  canManageBackups,
  computeNextBackupLabel,
  formatBytes,
  getExpiredBackupIds,
  isDailyBackupDue,
  parseScheduleTime,
  sanitizeUserRow,
  type BackupScheduleConfig,
} from '../src/lib/backup.ts';

test('canManageBackups restricts database backups strictly to clinic owners', () => {
  assert.equal(canManageBackups('owner'), true);
  assert.equal(canManageBackups('staff'), false);
  assert.equal(canManageBackups('demo'), false);
  assert.equal(canManageBackups(undefined), false);
});

test('sanitizeUserRow and buildBackupSnapshot redact sensitive password and recovery hashes', () => {
  const userRow = {
    id: 'u-1',
    createdAt: '2026-11-28T08:00:00.000Z',
    username: 'admin',
    displayName: 'Dr. Admin',
    role: 'owner',
    active: true,
    expiresAt: null,
    passwordHash: 'secret-pbkdf2-hash',
    salt: 'secret-salt',
    recoverySalt: 'rec-salt',
    recoveryHash: 'rec-hash',
  };

  const sanitized = sanitizeUserRow(userRow);
  assert.equal(sanitized.username, 'admin');
  assert.equal(sanitized.displayName, 'Dr. Admin');
  assert.equal('passwordHash' in sanitized, false);
  assert.equal('salt' in sanitized, false);
  assert.equal('recoverySalt' in sanitized, false);
  assert.equal('recoveryHash' in sanitized, false);

  const snapshot = buildBackupSnapshot({
    collections: {
      patients: [{ id: 'p-1', createdAt: '2026-11-28T09:00:00.000Z', fullName: 'Amina Rahimi' }],
      appointments: [{ id: 'a-1', createdAt: '2026-11-28T09:05:00.000Z', patientName: 'Amina Rahimi' }],
      users: [userRow],
    },
    generatedBy: 'Dr. Admin',
    trigger: 'daily-auto',
    storageMode: 'local',
    now: new Date('2026-11-28T14:00:00.000Z'),
  });

  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.trigger, 'daily-auto');
  assert.equal(snapshot.summary.totalRecords, 3);
  assert.equal(snapshot.summary.collectionCounts.patients, 1);
  assert.equal(snapshot.summary.collectionCounts.appointments, 1);
  assert.equal(snapshot.summary.collectionCounts.users, 1);
  assert.equal(Object.keys(snapshot.collections).length, BACKUP_COLLECTIONS.length);
  assert.equal('passwordHash' in snapshot.collections.users[0], false);
});

test('isDailyBackupDue triggers once per calendar day once scheduled time is reached', () => {
  const cfg: BackupScheduleConfig = {
    enabled: true,
    scheduledTime: '09:00',
    retentionCount: 7,
    autoDownload: false,
    lastBackupAt: null,
  };

  // Before 09:00 local -> not due yet
  assert.equal(isDailyBackupDue(cfg, new Date(2026, 10, 28, 8, 30)), false);
  // At 09:00 local with no prior backup -> due
  assert.equal(isDailyBackupDue(cfg, new Date(2026, 10, 28, 9, 0)), true);
  // Already backed up today -> not due again today
  const backedUpToday: BackupScheduleConfig = {
    ...cfg,
    lastBackupAt: new Date(2026, 10, 28, 9, 5).toISOString(),
  };
  assert.equal(isDailyBackupDue(backedUpToday, new Date(2026, 10, 28, 18, 0)), false);
  // Next day after 09:00 -> due again
  assert.equal(isDailyBackupDue(backedUpToday, new Date(2026, 10, 29, 9, 1)), true);
  // Disabled -> never due
  assert.equal(isDailyBackupDue({ ...cfg, enabled: false }, new Date(2026, 10, 28, 12, 0)), false);
});

test('computeNextBackupLabel, parseScheduleTime, getExpiredBackupIds, filename, and formatBytes behave accurately', () => {
  assert.deepEqual(parseScheduleTime('14:30'), { hour: 14, minute: 30 });
  assert.deepEqual(parseScheduleTime('invalid'), { hour: 2, minute: 0 });

  const cfg: BackupScheduleConfig = {
    enabled: true,
    scheduledTime: '18:00',
    retentionCount: 2,
    autoDownload: false,
    lastBackupAt: null,
  };
  assert.equal(computeNextBackupLabel(cfg, new Date(2026, 10, 28, 10, 0)), 'Today at 18:00');
  assert.equal(computeNextBackupLabel(cfg, new Date(2026, 10, 28, 19, 0)), 'Due now');
  assert.equal(
    computeNextBackupLabel({ ...cfg, lastBackupAt: new Date(2026, 10, 28, 18, 5).toISOString() }, new Date(2026, 10, 28, 19, 0)),
    'Tomorrow at 18:00',
  );
  assert.equal(computeNextBackupLabel({ ...cfg, enabled: false }, new Date(2026, 10, 28, 10, 0)), 'Paused');

  const expired = getExpiredBackupIds(
    [
      { id: 'b1', createdAt: '2026-11-26T02:00:00.000Z' },
      { id: 'b2', createdAt: '2026-11-27T02:00:00.000Z' },
      { id: 'b3', createdAt: '2026-11-28T02:00:00.000Z' },
    ],
    2,
  );
  assert.deepEqual(expired, ['b1']);

  assert.equal(buildBackupFilename(new Date(2026, 10, 28, 14, 5), false), 'systech-clinic-backup-2026-11-28.json');
  assert.equal(buildBackupFilename(new Date(2026, 10, 28, 14, 5), true), 'systech-clinic-backup-2026-11-28-1405.json');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
});
