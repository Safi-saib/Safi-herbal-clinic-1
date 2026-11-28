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
    session.setItem('systech2:session', 'user-123');
    session.setItem('systech_product_assistant_history_v1', '[]');
    session.setItem('other_session_key', 'keep-session');

    assert.equal((await store.list('users')).length, 1);
    assert.equal((await store.list('patients')).length, 1);

    clearLocalData();

    assert.equal((await store.list('users')).length, 0);
    assert.equal((await store.list('patients')).length, 0);
    assert.equal(local.getItem('systech2:users'), null);
    assert.equal(local.getItem('systech2:patients'), null);
    assert.equal(local.getItem('systech_inventory_ack_alerts_v1'), null);
    assert.equal(local.getItem('unrelated_app_key'), 'keep-me');
    assert.equal(session.getItem('systech2:session'), null);
    assert.equal(session.getItem('systech_product_assistant_history_v1'), null);
    assert.equal(session.getItem('other_session_key'), 'keep-session');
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
