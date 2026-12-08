// Everything the user makes is kept in this browser's IndexedDB, never on a server.
const DB_NAME = 'nexusvox';
const VERSION = 1;
export const STORES = ['history', 'transcripts', 'voices', 'subtitles'];

let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.addEventListener('upgradeneeded', () => {
        const db = req.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
          }
        }
      });
      req.addEventListener('success', () => resolve(req.result));
      req.addEventListener('error', () => { dbPromise = null; reject(req.error); });
      req.addEventListener('blocked', () => { dbPromise = null; reject(new Error('blocked')); });
    });
  }
  return dbPromise;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.addEventListener('complete', () => resolve(req ? req.result : undefined));
    tx.addEventListener('error', () => reject(tx.error));
    tx.addEventListener('abort', () => reject(tx.error || new Error('aborted')));
  }));
}

const changed = (store) => window.dispatchEvent(new CustomEvent('nv:store', { detail: { store } }));

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export async function put(store, record) {
  await run(store, 'readwrite', (s) => s.put(record));
  changed(store);
  return record;
}

export const get = (store, id) => run(store, 'readonly', (s) => s.get(id));

export async function del(store, id) {
  await run(store, 'readwrite', (s) => s.delete(id));
  changed(store);
}

export async function clearStore(store) {
  await run(store, 'readwrite', (s) => s.clear());
  changed(store);
}

/** Newest first. */
export async function all(store) {
  const rows = await run(store, 'readonly', (s) => s.index('createdAt').getAll());
  return (rows || []).reverse();
}

export const count = (store) => run(store, 'readonly', (s) => s.count());

/** Approximate bytes held in one store (blobs plus text). */
export async function sizeOf(store) {
  const rows = await all(store);
  let bytes = 0;
  const walk = (v) => {
    if (!v) return;
    if (v instanceof Blob) bytes += v.size;
    else if (typeof v === 'string') bytes += v.length * 2;
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  for (const r of rows) walk(r);
  return bytes;
}

export async function estimate() {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
  return { usage: e.usage || 0, quota: e.quota || 0, persisted };
}

export async function persist() {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}
