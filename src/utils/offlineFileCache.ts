export interface OfflineCachedFile {
  fileId: string;
  uid: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  size: number;
  savedAt: number;
}

const DB_NAME = "aegis_offline_files_v1";
const STORE_NAME = "cached_files";
const DB_VERSION = 1;
const AUTO_DOWNLOAD_PREF_KEY = "aegis_auto_offline_download";

// Per-file auto-download cap (25 MB) so background caching never floods device storage
export const OFFLINE_AUTO_DOWNLOAD_MAX_BYTES = 25 * 1024 * 1024;

export function isAutoOfflineDownloadEnabled(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_DOWNLOAD_PREF_KEY);
    if (raw === null) return true; // Enabled by default
    return raw === "1";
  } catch {
    return true;
  }
}

export function setAutoOfflineDownloadEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_DOWNLOAD_PREF_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors
  }
}

function openOfflineFilesDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "fileId" });
        store.createIndex("by_uid", "uid", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open offline file DB."));
  });
}

export async function saveOfflineFile(record: OfflineCachedFile): Promise<void> {
  try {
    const db = await openOfflineFilesDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to cache file offline."));
    });
    db.close();
  } catch {
    // Best-effort offline cache; never break normal app flow
  }
}

export async function getOfflineFile(
  fileId: string
): Promise<OfflineCachedFile | null> {
  try {
    const db = await openOfflineFilesDB();
    const record = await new Promise<OfflineCachedFile | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(fileId);
      req.onsuccess = () => resolve((req.result as OfflineCachedFile) ?? null);
      req.onerror = () => reject(req.error ?? new Error("Failed to read offline file."));
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function getOfflineCacheIndex(
  uid: string
): Promise<{ ids: Set<string>; count: number; totalBytes: number }> {
  try {
    const db = await openOfflineFilesDB();
    const records = await new Promise<OfflineCachedFile[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const index = tx.objectStore(STORE_NAME).index("by_uid");
      const req = index.getAll(uid);
      req.onsuccess = () => resolve((req.result as OfflineCachedFile[]) || []);
      req.onerror = () => reject(req.error ?? new Error("Failed to list offline files."));
    });
    db.close();
    const ids = new Set<string>();
    let totalBytes = 0;
    for (const r of records) {
      ids.add(r.fileId);
      totalBytes += r.size || r.blob?.size || 0;
    }
    return { ids, count: ids.size, totalBytes };
  } catch {
    return { ids: new Set(), count: 0, totalBytes: 0 };
  }
}

export async function removeOfflineFile(fileId: string): Promise<void> {
  try {
    const db = await openOfflineFilesDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(fileId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to remove offline file."));
    });
    db.close();
  } catch {
    // Ignore error
  }
}

export async function clearOfflineFilesForUser(uid?: string): Promise<void> {
  if (!uid) return;
  try {
    const db = await openOfflineFilesDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const index = store.index("by_uid");
      const req = index.getAllKeys(uid);
      req.onsuccess = () => {
        const keys = req.result || [];
        for (const key of keys) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to clear offline files."));
    });
    db.close();
  } catch {
    // Ignore error
  }
}
