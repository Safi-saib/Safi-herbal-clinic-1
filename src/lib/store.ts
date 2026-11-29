import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import type { Row } from './types';

// One storage interface for every module. Local mode keeps data in this browser
// (falling back to memory if the browser blocks storage); Supabase mode keeps it
// in the clinic_records table scoped by clinic_id (see supabase/schema.sql).
export interface Store {
  mode: 'local' | 'supabase';
  list(collection: string): Promise<Row[]>;
  insert(collection: string, data: Record<string, unknown>): Promise<Row>;
  update(collection: string, id: string, patch: Record<string, unknown>): Promise<Row>;
  put(collection: string, id: string, data: Record<string, unknown>): Promise<Row>;
  remove(collection: string, id: string): Promise<void>;
}

const newId = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

const newestFirst = (rows: Row[]) => rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

// Storage keys are versioned. Earlier prototype data lives under old prefixes and is
// ignored, so every client delivery starts completely clean on first-time admin setup.
const PREFIX = 'systech3:';
const memory = new Map<string, Row[]>();
let activeClinicId: string | null = null;

export function setActiveClinicId(clinicId: string | null) {
  activeClinicId = clinicId ? clinicId.trim() : null;
}

export function getActiveClinicId(): string | null {
  return activeClinicId;
}

function clearStorageByPrefix(storage: Storage | undefined, prefix: string) {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  } catch {
    /* storage blocked */
  }
}

// Removes all saved data, IndexedDB offline cache, and session state in this browser (not the shared database).
export function clearLocalData() {
  clearStorageByPrefix(typeof localStorage !== 'undefined' ? localStorage : undefined, 'systech');
  clearStorageByPrefix(typeof sessionStorage !== 'undefined' ? sessionStorage : undefined, 'systech');
  memory.clear();
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      indexedDB.deleteDatabase('SystechClinicDB');
    }
  } catch {
    /* IndexedDB unavailable or blocked */
  }
}

class LocalStore implements Store {
  mode = 'local' as const;

  private read(collection: string): Row[] {
    try {
      const raw = localStorage.getItem(`${PREFIX}${collection}`);
      return raw ? (JSON.parse(raw) as Row[]) : [];
    } catch {
      return memory.get(collection) ?? [];
    }
  }

  private write(collection: string, rows: Row[]) {
    memory.set(collection, rows);
    try {
      localStorage.setItem(`${PREFIX}${collection}`, JSON.stringify(rows));
    } catch {
      // Storage is blocked here; the in-memory copy still works for this visit.
    }
  }

  async list(collection: string) {
    return newestFirst(this.read(collection));
  }

  async insert(collection: string, data: Record<string, unknown>) {
    const row = { ...data, id: newId(), createdAt: new Date().toISOString() } as Row;
    this.write(collection, [...this.read(collection), row]);
    return row;
  }

  async update(collection: string, id: string, patch: Record<string, unknown>) {
    const rows = this.read(collection);
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) throw new Error('Record not found.');
    rows[i] = { ...rows[i], ...patch, id } as Row;
    this.write(collection, rows);
    return rows[i];
  }

  async put(collection: string, id: string, data: Record<string, unknown>) {
    const rows = this.read(collection);
    const existing = rows.find((r) => r.id === id);
    const row = { ...data, id, createdAt: existing?.createdAt ?? new Date().toISOString() } as Row;
    const i = rows.findIndex((r) => r.id === id);
    if (i >= 0) rows[i] = row;
    else rows.push(row);
    this.write(collection, rows);
    return row;
  }

  async remove(collection: string, id: string) {
    this.write(collection, this.read(collection).filter((r) => r.id !== id));
  }
}

export class SupabaseStore implements Store {
  mode = 'supabase' as const;

  constructor(private db: SupabaseClient, private resolveClinicId: () => string | null = getActiveClinicId) {}

  private requireClinicId(): string {
    const clinicId = this.resolveClinicId();
    if (!clinicId) {
      throw new Error('Sign in to your clinic account before accessing cloud records.');
    }
    return clinicId;
  }

  async list(collection: string) {
    const clinicId = this.resolveClinicId();
    if (!clinicId) return [];
    const { data, error } = await this.db
      .from('clinic_records')
      .select('data')
      .eq('clinic_id', clinicId)
      .eq('collection', collection);
    if (error) throw new Error(error.message);
    return newestFirst((data ?? []).map((r) => r.data as Row));
  }

  async put(collection: string, id: string, data: Record<string, unknown>) {
    const clinicId = this.requireClinicId();
    const row = { createdAt: new Date().toISOString(), ...data, id } as Row;
    const { error } = await this.db
      .from('clinic_records')
      .upsert({ clinic_id: clinicId, collection, id, data: row }, { onConflict: 'clinic_id,collection,id' });
    if (error) throw new Error(error.message);
    return row;
  }

  async insert(collection: string, data: Record<string, unknown>) {
    return this.put(collection, newId(), data);
  }

  async update(collection: string, id: string, patch: Record<string, unknown>) {
    const existing = (await this.list(collection)).find((r) => r.id === id);
    if (!existing) throw new Error('Record not found.');
    return this.put(collection, id, { ...existing, ...patch });
  }

  async remove(collection: string, id: string) {
    const clinicId = this.requireClinicId();
    const { error } = await this.db
      .from('clinic_records')
      .delete()
      .eq('clinic_id', clinicId)
      .eq('collection', collection)
      .eq('id', id);
    if (error) throw new Error(error.message);
  }
}

export const store: Store = supabase ? new SupabaseStore(supabase) : new LocalStore();
