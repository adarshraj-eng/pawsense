// Tiny IndexedDB wrapper. Everything stays on this device. If storage is blocked
// (some private modes), the app keeps working in memory and tells the user.
const DB = 'pawsense';
const STORES = ['pets', 'readings', 'cards', 'logs', 'meta'];
let dbp = null;
export const status = { ok: true };

function open() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      if (typeof indexedDB === 'undefined') return rej(new Error('no indexedDB'));
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

async function run(store, mode, fn) {
  try {
    const d = await open();
    return await new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  } catch (e) {
    status.ok = false;
    return undefined;
  }
}

export const getAll = async (s) => (await run(s, 'readonly', (st) => st.getAll())) || [];
export const put = (s, obj) => run(s, 'readwrite', (st) => st.put(obj));
export const del = (s, id) => run(s, 'readwrite', (st) => st.delete(id));
export const clear = (s) => run(s, 'readwrite', (st) => st.clear());

export async function loadAll() {
  const [pets, readings, cards, logs, meta] = await Promise.all(STORES.map(getAll));
  const settings = (meta.find((m) => m.id === 'settings') || {}).value || {};
  return { pets, readings, cards, logs, settings };
}

export async function replaceAll({ pets, readings, cards, logs, settings }) {
  for (const s of ['pets', 'readings', 'cards', 'logs']) await clear(s);
  for (const p of pets) await put('pets', p);
  for (const r of readings) await put('readings', r);
  for (const c of cards) await put('cards', c);
  for (const l of logs) await put('logs', l);
  await put('meta', { id: 'settings', value: settings });
}

export const saveSettings = (settings) => put('meta', { id: 'settings', value: settings });
