export const VAULT_CATEGORIES = [
  "Notes",
  "Documents",
  "Finance",
  "Identity",
  "Code & Config",
  "Media",
  "Research",
  "Personal",
] as const;

export type VaultCategory = (typeof VAULT_CATEGORIES)[number];

export type CompressionMethod = "webp" | "jpeg" | "gzip" | "raw";

export interface CompressionResult {
  originalFile: File;
  compressedBlob: Blob;
  outputFileName: string;
  outputMimeType: string;
  originalSize: number;
  compressedSize: number;
  savedBytes: number;
  reductionPercent: number;
  method: CompressionMethod;
  width?: number;
  height?: number;
  previewBeforeUrl?: string;
  previewAfterUrl?: string;
  analysisThumbBase64?: string;
}

export interface AIAnalysisResult {
  category: string;
  summary: string;
  keywords: string[];
}

export interface VaultItem {
  id: string;
  name: string;
  originalName: string;
  originalMimeType: string;
  driveMimeType: string;
  originalSize: number;
  compressedSize: number;
  savedBytes: number;
  reductionPercent: number;
  compressionMethod: CompressionMethod;
  category: string;
  summary: string;
  keywords: string[];
  isNote: boolean;
  optimizationStatus?: "pending" | "optimizing" | "ready-offline" | "done";
  createdTime: string;
  modifiedTime: string;
}

export interface PinLockConfig {
  enabled: boolean;
  salt: string;
  hash: string;
  autoLockMinutes: number; // 0 = manual only
  updatedAt: string;
}

export interface UploadProgressItem {
  localId: string;
  fileName: string;
  stage: "compressing" | "analyzing" | "uploading" | "done" | "error";
  progressPercent: number;
  loadedBytes?: number;
  totalBytes?: number;
  stepLabel?: string;
  originalSize: number;
  compressedSize?: number;
  savedBytes?: number;
  reductionPercent?: number;
  method?: CompressionMethod;
  category?: string;
  summary?: string;
  error?: string;
}

export interface DriveStorageQuota {
  limit: number | null;
  usage: number;
  usageInDrive: number;
  usageInDriveTrash: number;
  freeBytes: number | null;
}

