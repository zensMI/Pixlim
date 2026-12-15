const DB_NAME = 'pixlim-history';
const STORE_NAME = 'optimizations';
const DB_VERSION = 1;
const MAX_ENTRIES = 25;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Save metadata-only optimization record to IndexedDB.
 * Never stores image bytes.
 * @param {{ filename: string, originalSize: number, outputSize: number, format: string, width: number, height: number, timestamp: number }} entry
 */
export async function saveHistoryEntry(entry) {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.add(entry);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    // Trim old entries beyond MAX_ENTRIES
    const all = await getHistoryEntries();
    if (all.length > MAX_ENTRIES) {
      const toDelete = all.slice(MAX_ENTRIES);
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of toDelete) {
        store.delete(item.id);
      }
    }
    db.close();
  } catch {
    // Ignore storage quota / private mode errors gracefully
  }
}

/**
 * Retrieve recent metadata-only optimization records (newest first).
 * @returns {Promise<Array>}
 */
export async function getHistoryEntries() {
  try {
    const db = await openDb();
    if (!db) return [];
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.timestamp - a.timestamp);
  } catch {
    return [];
  }
}

export async function clearHistoryEntries() {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}
