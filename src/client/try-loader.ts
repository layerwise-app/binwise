import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { openTry, type Shelf, type TryDatabase } from './try';

const NAME = 'binwise-try';

/** A one-value IndexedDB store. */
function store<T>(mode: IDBTransactionMode, use: (files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = use(open.result.transaction('files', mode).objectStore('files'));
      request.onsuccess = () => {
        resolve(request.result);
        open.result.close();
      };
      request.onerror = () => {
        reject(request.error);
        open.result.close();
      };
    };
  });
}

const shelf: Shelf = {
  load: async () => (await store<Uint8Array | undefined>('readonly', (files) => files.get('db'))) ?? null,
  save: async (bytes) => void (await store('readwrite', (files) => files.put(bytes, 'db')))
};

let opening: Promise<TryDatabase> | undefined;

/** The browser's copy of Pedal & Post, shared by the landing page and the app. */
export function loadTry(): Promise<TryDatabase> {
  if (opening) return opening;
  const started = initSqlJs({ locateFile: () => wasmUrl })
    .then((sql) => openTry(sql, shelf))
    .then((database) => {
      addEventListener('pagehide', () => void database.flush());
      return database;
    });
  opening = started;
  started.catch(() => (opening = undefined));
  return started;
}
