import Dexie, { type Table } from 'dexie';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { getActiveClinicId } from './store';
import { convertToAfn, DEFAULT_EXCHANGE_RATES, type ExchangeRates } from './currencyRates';
import type { SupportedCurrency } from '../config/brand';

export interface OfflinePatient {
  id?: number;
  client_id: string;
  clinic_id: string;
  name: string;
  phone: string;
  address: string;
  created_at: string;
  synced: boolean;
}

export interface OfflineQarzTransaction {
  id?: number;
  client_id: string;
  clinic_id: string;
  entity_type: 'patient' | 'supplier';
  entity_id: string;
  entity_name: string;
  transaction_type: 'debit' | 'credit' | 'payment';
  amount: number;
  currency: SupportedCurrency;
  exchange_rate: number;
  description: string;
  created_at: string;
  synced: boolean;
}

export interface OfflineMedicine {
  id?: number;
  client_id: string;
  clinic_id?: string;
  name_en: string;
  name_ps?: string;
  name_fa?: string;
  generic_name?: string;
  category: string;
  unit: string;
  batch_number: string;
  manufacturer?: string;
  cost_price?: number;
  selling_price: number;
  currency: SupportedCurrency;
  quantity_in_stock: number;
  low_stock_threshold: number;
  expiry_date: string;
  location?: string;
  barcode?: string;
  created_at: string;
  synced?: boolean;
}

export interface OfflineInventoryTransaction {
  id?: number;
  client_id: string;
  medicine_id: string;
  medicine_name: string;
  transaction_type: 'purchase' | 'sale' | 'adjustment' | 'return';
  quantity: number;
  unit_price?: number;
  total_amount?: number;
  currency: SupportedCurrency;
  notes?: string;
  created_at: string;
  synced: boolean;
}

export interface SyncQueueItem {
  id?: number;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  table: 'patients' | 'qarz_ledger' | 'medicines' | 'inventory_transactions';
  localId?: number;
  payload: Record<string, unknown>;
  timestamp: number;
}

export interface SyncConfig {
  autoSyncOnOnline: boolean;
  lastForcedSyncAt: string | null;
  lastSyncSummary: string | null;
}

export interface SyncResult {
  processed: number;
  remaining: number;
  skippedReason?: 'offline' | 'unconfigured' | 'unauthenticated' | 'empty' | 'error' | 'disabled';
  message?: string;
}

export type MedicineStockStatus = 'expired' | 'expiring-soon' | 'low-stock' | 'in-stock';

export const OFFLINE_SYNC_EVENT = 'systech:offline-sync-changed';

const SYNC_CONFIG_KEY = 'systech3:sync_config';

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  autoSyncOnOnline: true,
  lastForcedSyncAt: null,
  lastSyncSummary: null,
};

let memorySyncConfig: SyncConfig = { ...DEFAULT_SYNC_CONFIG };

export function loadSyncConfig(): SyncConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...memorySyncConfig };
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return { ...memorySyncConfig };
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    const merged: SyncConfig = {
      autoSyncOnOnline: typeof parsed.autoSyncOnOnline === 'boolean' ? parsed.autoSyncOnOnline : true,
      lastForcedSyncAt: typeof parsed.lastForcedSyncAt === 'string' ? parsed.lastForcedSyncAt : null,
      lastSyncSummary: typeof parsed.lastSyncSummary === 'string' ? parsed.lastSyncSummary : null,
    };
    memorySyncConfig = merged;
    return { ...merged };
  } catch {
    return { ...memorySyncConfig };
  }
}

export function saveSyncConfig(patch: Partial<SyncConfig>): SyncConfig {
  const next: SyncConfig = {
    ...loadSyncConfig(),
    ...patch,
  };
  memorySyncConfig = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(next));
    }
  } catch {
    /* storage blocked: memory copy persists for this session */
  }
  emitSyncChange();
  return { ...next };
}

export function setAutoSyncOnOnline(enabled: boolean): SyncConfig {
  return saveSyncConfig({ autoSyncOnOnline: Boolean(enabled) });
}

export function shouldRunAutoSync(config: Pick<SyncConfig, 'autoSyncOnOnline'>): boolean {
  return config.autoSyncOnOnline === true;
}

export function describeSyncResult(result: SyncResult): string {
  if (result.skippedReason === 'empty') {
    return 'All local records are already up to date (0 items queued).';
  }
  if (result.skippedReason === 'offline') {
    return `Browser is offline. ${result.remaining} ${result.remaining === 1 ? 'record remains' : 'records remain'} safely queued locally.`;
  }
  if (result.skippedReason === 'unconfigured') {
    return `Local browser mode active (${result.remaining} ${result.remaining === 1 ? 'record' : 'records'} queued). Add Supabase credentials in .env to push to cloud.`;
  }
  if (result.skippedReason === 'unauthenticated') {
    return `Sign in with your Supabase cloud account to push ${result.remaining} queued ${result.remaining === 1 ? 'record' : 'records'}.`;
  }
  if (result.skippedReason === 'disabled') {
    return `Auto-Sync on Online is disabled (${result.remaining} queued). Use Force Sync Now to push manually.`;
  }
  if (result.skippedReason === 'error') {
    return `Synced ${result.processed} ${result.processed === 1 ? 'record' : 'records'}; ${result.remaining} still queued after a network or permission error.`;
  }
  return `Forced sync complete: ${result.processed} ${result.processed === 1 ? 'record' : 'records'} synced to cloud.`;
}

function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function emitSyncChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_EVENT));
  }
}

class ClinicDatabase extends Dexie {
  patients!: Table<OfflinePatient, number>;
  qarz_ledger!: Table<OfflineQarzTransaction, number>;
  medicines!: Table<OfflineMedicine, number>;
  inventory_transactions!: Table<OfflineInventoryTransaction, number>;
  syncQueue!: Table<SyncQueueItem, number>;

  constructor() {
    super('SystechClinicDB');
    this.version(2).stores({
      patients: '++id, client_id, name, phone, synced',
      qarz_ledger: '++id, client_id, entity_type, entity_id, created_at',
      medicines: '++id, client_id, name_en, expiry_date, quantity_in_stock',
      inventory_transactions: '++id, client_id, medicine_id, created_at',
      syncQueue: '++id, action, table, timestamp',
    });
  }
}

export const db = new ClinicDatabase();

// Pure calculation helpers (tested independently via node:test)
export function getDaysUntilExpiry(expiryDate: string, referenceDate: Date = new Date()): number {
  if (!expiryDate) return Number.POSITIVE_INFINITY;
  const ref = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const expiry = new Date(expiryDate);
  if (Number.isNaN(expiry.getTime())) return Number.POSITIVE_INFINITY;
  const expiryDay = new Date(expiry.getFullYear(), expiry.getMonth(), expiry.getDate());
  return Math.ceil((expiryDay.getTime() - ref.getTime()) / (1000 * 60 * 60 * 24));
}

export function getMedicineStatus(
  medicine: Pick<OfflineMedicine, 'expiry_date' | 'quantity_in_stock' | 'low_stock_threshold'>,
  referenceDate: Date = new Date(),
): MedicineStockStatus {
  const days = getDaysUntilExpiry(medicine.expiry_date, referenceDate);
  if (days < 0) return 'expired';
  if (days <= 30) return 'expiring-soon';
  if (medicine.quantity_in_stock <= medicine.low_stock_threshold) return 'low-stock';
  return 'in-stock';
}

export function calculateInventoryStats(
  medicines: Array<Pick<OfflineMedicine, 'expiry_date' | 'quantity_in_stock' | 'low_stock_threshold'>>,
  referenceDate: Date = new Date(),
) {
  return {
    total: medicines.length,
    lowStock: medicines.filter((m) => m.quantity_in_stock <= m.low_stock_threshold).length,
    expiringSoon: medicines.filter((m) => {
      const days = getDaysUntilExpiry(m.expiry_date, referenceDate);
      return days >= 0 && days <= 30;
    }).length,
    expired: medicines.filter((m) => getDaysUntilExpiry(m.expiry_date, referenceDate) < 0).length,
  };
}

export function calculateQarzSummary(
  entries: Array<
    Pick<OfflineQarzTransaction, 'entity_type' | 'transaction_type' | 'amount'> & {
      currency?: SupportedCurrency | string;
      exchange_rate?: number;
    }
  >,
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
) {
  let patientDebit = 0;
  let patientPayments = 0;
  let supplierCredit = 0;
  let supplierPayments = 0;

  for (const entry of entries) {
    const amountAfn = convertToAfn(Number(entry.amount) || 0, entry.currency, rates, entry.exchange_rate);
    if (entry.entity_type === 'patient') {
      if (entry.transaction_type === 'debit') patientDebit += amountAfn;
      else patientPayments += amountAfn;
    } else {
      if (entry.transaction_type === 'credit' || entry.transaction_type === 'debit') supplierCredit += amountAfn;
      else supplierPayments += amountAfn;
    }
  }

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const patientReceivable = round2(Math.max(0, patientDebit - patientPayments));
  const supplierPayable = round2(Math.max(0, supplierCredit - supplierPayments));
  const totalPayments = round2(patientPayments + supplierPayments);
  const netPosition = round2(patientReceivable - supplierPayable);

  return {
    patientReceivable,
    supplierPayable,
    totalPayments,
    netPosition,
    totalEntries: entries.length,
  };
}

// Returns medicines stored in IndexedDB sorted by expiry date (no pre-seeded demo items).
export async function ensureSampleMedicines(): Promise<OfflineMedicine[]> {
  return db.medicines.orderBy('expiry_date').toArray();
}

// Save patient offline (+ optional initial Qarz transaction)
export async function savePatientOffline(
  patientData: Omit<OfflinePatient, 'id' | 'client_id' | 'synced'> & { client_id?: string },
): Promise<OfflinePatient> {
  const client_id = patientData.client_id || createClientId();
  const record: OfflinePatient = {
    ...patientData,
    client_id,
    synced: false,
  };
  const localId = await db.patients.add(record);
  await db.syncQueue.add({
    action: 'INSERT',
    table: 'patients',
    localId,
    payload: {
      id: client_id,
      name: record.name,
      phone: record.phone,
      address: record.address,
      created_at: record.created_at,
    },
    timestamp: Date.now(),
  });
  emitSyncChange();
  void attemptSync();
  return { ...record, id: localId };
}

// Save medicine offline
export async function saveMedicineOffline(
  medicineData: Omit<OfflineMedicine, 'id' | 'client_id' | 'synced' | 'created_at'> & {
    client_id?: string;
    created_at?: string;
  },
): Promise<OfflineMedicine> {
  const client_id = medicineData.client_id || createClientId();
  const created_at = medicineData.created_at || new Date().toISOString();
  const record: OfflineMedicine = {
    ...medicineData,
    client_id,
    created_at,
    synced: false,
  };
  const localId = await db.medicines.add(record);
  await db.syncQueue.add({
    action: 'INSERT',
    table: 'medicines',
    localId,
    payload: {
      id: client_id,
      name_en: record.name_en,
      name_ps: record.name_ps || null,
      name_fa: record.name_fa || null,
      category: record.category,
      unit: record.unit,
      batch_number: record.batch_number,
      selling_price: record.selling_price,
      currency: record.currency,
      quantity_in_stock: record.quantity_in_stock,
      low_stock_threshold: record.low_stock_threshold,
      expiry_date: record.expiry_date || null,
      created_at,
    },
    timestamp: Date.now(),
  });
  emitSyncChange();
  void attemptSync();
  return { ...record, id: localId };
}

// Adjust medicine stock offline and log an inventory transaction
export async function adjustMedicineStockOffline(
  medicine: OfflineMedicine,
  delta: number,
  transactionType: 'purchase' | 'sale' | 'adjustment' | 'return',
  notes = '',
): Promise<OfflineMedicine> {
  const nextQty = Math.max(0, medicine.quantity_in_stock + delta);
  if (medicine.id !== undefined) {
    await db.medicines.update(medicine.id, { quantity_in_stock: nextQty, synced: false });
  }
  const tx: OfflineInventoryTransaction = {
    client_id: createClientId(),
    medicine_id: medicine.client_id,
    medicine_name: medicine.name_en,
    transaction_type: transactionType,
    quantity: Math.abs(delta),
    unit_price: medicine.selling_price,
    total_amount: Math.abs(delta) * medicine.selling_price,
    currency: medicine.currency,
    notes,
    created_at: new Date().toISOString(),
    synced: false,
  };
  const txLocalId = await db.inventory_transactions.add(tx);
  await db.syncQueue.add({
    action: 'INSERT',
    table: 'inventory_transactions',
    localId: txLocalId,
    payload: {
      id: tx.client_id,
      medicine_id: tx.medicine_id,
      transaction_type: tx.transaction_type,
      quantity: tx.quantity,
      unit_price: tx.unit_price,
      total_amount: tx.total_amount,
      currency: tx.currency,
      notes: tx.notes,
      created_at: tx.created_at,
    },
    timestamp: Date.now(),
  });
  emitSyncChange();
  void attemptSync();
  return { ...medicine, quantity_in_stock: nextQty };
}

// Save Qarz transaction offline
export async function saveQarzTransactionOffline(
  transactionData: Omit<OfflineQarzTransaction, 'id' | 'client_id' | 'synced' | 'created_at' | 'exchange_rate'> & {
    client_id?: string;
    created_at?: string;
    exchange_rate?: number;
  },
): Promise<OfflineQarzTransaction> {
  const client_id = transactionData.client_id || createClientId();
  const created_at = transactionData.created_at || new Date().toISOString();
  const record: OfflineQarzTransaction = {
    ...transactionData,
    client_id,
    exchange_rate: transactionData.exchange_rate ?? 1,
    created_at,
    synced: false,
  };
  const localId = await db.qarz_ledger.add(record);
  await db.syncQueue.add({
    action: 'INSERT',
    table: 'qarz_ledger',
    localId,
    payload: {
      id: client_id,
      entity_type: record.entity_type,
      entity_id: record.entity_id,
      entity_name: record.entity_name,
      transaction_type: record.transaction_type,
      amount: record.amount,
      currency: record.currency,
      exchange_rate: record.exchange_rate,
      description: record.description,
      created_at,
    },
    timestamp: Date.now(),
  });
  emitSyncChange();
  void attemptSync();
  return { ...record, id: localId };
}

export async function getPendingSyncCount(): Promise<number> {
  return db.syncQueue.count();
}

// Background sync engine (respects 'Auto-Sync on Online' unless force: true is passed)
export async function attemptSync(options?: { force?: boolean }): Promise<SyncResult> {
  const force = options?.force === true;
  const queue = await db.syncQueue.toArray();
  if (queue.length === 0) {
    const res: SyncResult = { processed: 0, remaining: 0, skippedReason: 'empty' };
    return { ...res, message: describeSyncResult(res) };
  }
  if (!force && !shouldRunAutoSync(loadSyncConfig())) {
    const res: SyncResult = { processed: 0, remaining: queue.length, skippedReason: 'disabled' };
    return { ...res, message: describeSyncResult(res) };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const res: SyncResult = { processed: 0, remaining: queue.length, skippedReason: 'offline' };
    return { ...res, message: describeSyncResult(res) };
  }
  if (!isSupabaseConfigured || !supabase) {
    const res: SyncResult = { processed: 0, remaining: queue.length, skippedReason: 'unconfigured' };
    return { ...res, message: describeSyncResult(res) };
  }
  const clinicId = getActiveClinicId();
  if (!clinicId) {
    const res: SyncResult = { processed: 0, remaining: queue.length, skippedReason: 'unauthenticated' };
    return { ...res, message: describeSyncResult(res) };
  }

  let processed = 0;
  for (const item of queue) {
    try {
      const payloadWithClinic = { ...item.payload, clinic_id: clinicId };
      const { error } = await supabase.from(item.table).upsert(payloadWithClinic, { onConflict: 'id' });
      if (!error) {
        if (item.id !== undefined) {
          await db.syncQueue.delete(item.id);
        }
        if (item.localId !== undefined) {
          if (item.table === 'patients') await db.patients.update(item.localId, { synced: true });
          else if (item.table === 'qarz_ledger') await db.qarz_ledger.update(item.localId, { synced: true });
          else if (item.table === 'medicines') await db.medicines.update(item.localId, { synced: true });
          else if (item.table === 'inventory_transactions') {
            await db.inventory_transactions.update(item.localId, { synced: true });
          }
        }
        processed += 1;
      } else {
        const remaining = await db.syncQueue.count();
        const res: SyncResult = { processed, remaining, skippedReason: 'error' };
        emitSyncChange();
        return { ...res, message: describeSyncResult(res) };
      }
    } catch {
      const remaining = await db.syncQueue.count();
      const res: SyncResult = { processed, remaining, skippedReason: 'error' };
      emitSyncChange();
      return { ...res, message: describeSyncResult(res) };
    }
  }

  const remaining = await db.syncQueue.count();
  const res: SyncResult = { processed, remaining };
  emitSyncChange();
  return { ...res, message: describeSyncResult(res) };
}

// Manually triggers a forced sync pass regardless of the 'Auto-Sync on Online' toggle.
export async function forceSync(): Promise<SyncResult> {
  const result = await attemptSync({ force: true });
  const message = result.message ?? describeSyncResult(result);
  saveSyncConfig({
    lastForcedSyncAt: new Date().toISOString(),
    lastSyncSummary: message,
  });
  return { ...result, message };
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (shouldRunAutoSync(loadSyncConfig())) {
      void attemptSync();
    }
  });
}
