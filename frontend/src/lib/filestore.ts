// Large data persisted in IndexedDB: far larger quota than localStorage and survives reloads.
//   talentlens_files / cv     original CV files (data URLs), by candidate id
//   talentlens_state / state  the HR workspace store (see store.ts), under one key
// Every call is best-effort; if IndexedDB is unavailable (private mode, blocked storage) data stays in memory only.
interface Target { db: string; store: string }
const FILES: Target = { db: 'talentlens_files', store: 'cv' };
const STATE: Target = { db: 'talentlens_state', store: 'state' };
const STATE_KEY = 'store';

const conns = new Map<string, Promise<IDBDatabase>>();
function open(t: Target): Promise<IDBDatabase> {
  let p = conns.get(t.db);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const req = indexedDB.open(t.db, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(t.store);
      req.onsuccess = () => {
        req.result.onversionchange = () => req.result.close(); // never block a newer version opened in another tab
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
    p.catch(() => conns.delete(t.db));
    conns.set(t.db, p);
  }
  return p;
}

async function run<T>(t: Target, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await open(t);
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(t.store, mode).objectStore(t.store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export const idbGetFile = (id: string) => run<string | undefined>(FILES, 'readonly', (s) => s.get(id) as IDBRequest<string | undefined>);
export const idbPutFile = (id: string, dataUrl: string) => run(FILES, 'readwrite', (s) => s.put(dataUrl, id));
export const idbDeleteFiles = (ids: string[]) => Promise.all(ids.map((id) => run(FILES, 'readwrite', (s) => s.delete(id))));
export const idbClearFiles = () => run(FILES, 'readwrite', (s) => s.clear());

export const idbGetState = () => run<unknown>(STATE, 'readonly', (s) => s.get(STATE_KEY));
/** True when the store was saved. */
export const idbPutState = async (value: unknown) => (await run(STATE, 'readwrite', (s) => s.put(value, STATE_KEY))) !== undefined;
