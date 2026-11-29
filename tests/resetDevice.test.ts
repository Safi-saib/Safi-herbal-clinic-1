import test from 'node:test';
import assert from 'node:assert/strict';

function createMockStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

test('clearLocalData wipes all systech localStorage, sessionStorage, and in-memory records while preserving unrelated keys', async () => {
  const local = createMockStorage();
  const session = createMockStorage();

  const originalLocal = globalThis.localStorage;
  const originalSession = globalThis.sessionStorage;

  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true, writable: true });

  try {
    const { clearLocalData, store } = await import('../src/lib/store.ts');

    await store.insert('users', { username: 'admin', role: 'owner', active: true });
    await store.insert('patients', { fullName: 'Jane Doe' });
    local.setItem('systech_inventory_ack_alerts_v1', JSON.stringify({ item1: '2026-01-01' }));
    local.setItem('unrelated_app_key', 'keep-me');
    session.setItem('systech3:session', 'user-123');
    session.setItem('systech_product_assistant_history_v1', '[]');
    session.setItem('other_session_key', 'keep-session');

    assert.equal((await store.list('users')).length, 1);
    assert.equal((await store.list('patients')).length, 1);

    clearLocalData();

    assert.equal((await store.list('users')).length, 0);
    assert.equal((await store.list('patients')).length, 0);
    assert.equal(local.getItem('systech3:users'), null);
    assert.equal(local.getItem('systech3:patients'), null);
    assert.equal(local.getItem('systech_inventory_ack_alerts_v1'), null);
    assert.equal(local.getItem('unrelated_app_key'), 'keep-me');
    assert.equal(session.getItem('systech3:session'), null);
    assert.equal(session.getItem('systech_product_assistant_history_v1'), null);
    assert.equal(session.getItem('other_session_key'), 'keep-session');

    // Fresh initialization must seed ONLY Safi Natural Care Clinic profile settings and zero sample records
    const { seedSampleData } = await import('../src/lib/seed.ts');
    await seedSampleData();

    const settings = await store.list('settings');
    const clinic = settings.find((row) => row.id === 'clinic');
    assert.ok(clinic);
    assert.equal(clinic.name, 'Safi Natural Care Clinic');
    assert.equal(clinic.address, 'Kabul, Afghanistan');
    assert.equal(clinic.phone, '+93780299299');
    assert.equal(clinic.email, 'info@safihealthcare.com');
    assert.equal(clinic.website, 'www.safihealthcare.com');

    for (const collection of ['users', 'patients', 'appointments', 'consultations', 'inventory', 'dispensing', 'accounting', 'staff']) {
      assert.equal((await store.list(collection)).length, 0, `Expected ${collection} to start empty`);
    }
  } finally {
    if (originalLocal === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: originalLocal, configurable: true, writable: true });
    }
    if (originalSession === undefined) {
      delete (globalThis as Record<string, unknown>).sessionStorage;
    } else {
      Object.defineProperty(globalThis, 'sessionStorage', { value: originalSession, configurable: true, writable: true });
    }
  }
});
