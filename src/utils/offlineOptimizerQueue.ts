import type { AIAnalysisResult, CompressionMethod } from "../types/vault";

export interface PendingOptimizationRecord {
  fileId: string;
  uid: string;
  originalName: string;
  originalMimeType: string;
  originalSize: number;
  compressedBlob: Blob;
  outputFileName: string;
  outputMimeType: string;
  compressedSize: number;
  savedBytes: number;
  method: CompressionMethod;
  analysis: AIAnalysisResult;
  isNote: boolean;
  needsAI: boolean;
  createdAt: number;
}

const DB_NAME = "aegis_offline_optimizer_v1";
const STORE_NAME = "pending_optimizations";
const DB_VERSION = 1;

function openOptimizerDB(): Promise<IDBDatabase> {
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
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB."));
  });
}

export async function savePendingOptimization(
  record: PendingOptimizationRecord
): Promise<void> {
  try {
    const db = await openOptimizerDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to save optimization job."));
    });
    db.close();
  } catch {
    // Best-effort offline cache; never break upload flow
  }
}

export async function getPendingOptimizations(
  uid: string
): Promise<PendingOptimizationRecord[]> {
  try {
    const db = await openOptimizerDB();
    const records = await new Promise<PendingOptimizationRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const index = tx.objectStore(STORE_NAME).index("by_uid");
      const req = index.getAll(uid);
      req.onsuccess = () => resolve((req.result as PendingOptimizationRecord[]) || []);
      req.onerror = () => reject(req.error ?? new Error("Failed to read pending jobs."));
    });
    db.close();
    return records.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function removePendingOptimization(fileId: string): Promise<void> {
  try {
    const db = await openOptimizerDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(fileId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to remove optimization job."));
    });
    db.close();
  } catch {
    // Ignore delete error
  }
}
