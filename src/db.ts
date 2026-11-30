import type { Session } from './types.js';

export function openDatabase(name = 'moi-trenirovki'): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) request.result.createObjectStore('sessions', { keyPath: 'id' });
      if (event.oldVersion < 2) request.result.createObjectStore('settings');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function transact<T>(
  db: IDBDatabase, store: string, mode: IDBTransactionMode,
  operate: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const request = operate(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error ?? new Error('Запись прервана'));
  });
}

export const readSessions = (db: IDBDatabase): Promise<Session[]> =>
  transact(db, 'sessions', 'readonly', store => store.getAll());
export const saveSession = (db: IDBDatabase, session: Session) =>
  transact(db, 'sessions', 'readwrite', store => store.put(session));
export const deleteSession = (db: IDBDatabase, id: string) =>
  transact(db, 'sessions', 'readwrite', store => store.delete(id));
export const readSetting = <T>(db: IDBDatabase, key: string): Promise<T | undefined> =>
  transact(db, 'settings', 'readonly', store => store.get(key));
export const saveSetting = (db: IDBDatabase, key: string, value: unknown) =>
  transact(db, 'settings', 'readwrite', store => store.put(value, key));

export async function mergeSessions(db: IDBDatabase, sessions: Session[], replace: Set<string>) {
  const tx = db.transaction('sessions', 'readwrite', { durability: 'strict' });
  const store = tx.objectStore('sessions');
  let count = 0;
  for (const session of sessions) {
    const query = store.get(session.id);
    query.onsuccess = () => {
      if (!query.result || replace.has(session.id)) {
        store.put(session);
        count += 1;
      }
    };
  }
  return new Promise<number>((resolve, reject) => {
    tx.oncomplete = () => resolve(count);
    tx.onabort = () => reject(tx.error);
  });
}
