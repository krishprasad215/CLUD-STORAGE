import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderLock,
  Grid3X3,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  LayoutList,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  invalidateAccessToken,
  logout,
} from "./services/auth";
import {
  deleteCloudPinConfig,
  deleteVaultFile,
  downloadAndDecompressVaultItem,
  getDriveStorageQuota,
  listVaultFiles,
  loadCloudPinConfig,
  replaceVaultFileWithOptimized,
  saveCloudPinConfig,
  updateVaultFileMetadata,
  uploadToVault,
} from "./services/driveVault";
import { analyzeFileWithAI } from "./services/aiAnalyzer";
import {
  compressFileClientSide,
  decompressBlobIfNeeded,
  formatBytes,
  formatSpaceSavedMBGB,
  TARGET_REDUCTION_PERCENT,
  type CompressionPreset,
} from "./utils/compressor";
import {
  getPendingOptimizations,
  removePendingOptimization,
  savePendingOptimization,
  type PendingOptimizationRecord,
} from "./utils/offlineOptimizerQueue";
import {
  clearOfflineFilesForUser,
  getOfflineCacheIndex,
  isAutoOfflineDownloadEnabled,
  OFFLINE_AUTO_DOWNLOAD_MAX_BYTES,
  removeOfflineFile,
  saveOfflineFile,
  setAutoOfflineDownloadEnabled,
} from "./utils/offlineFileCache";
import { getCachedPinConfig, setCachedPinConfig } from "./utils/pinLock";
import type {
  AIAnalysisResult,
  CompressionResult,
  DriveStorageQuota,
  PinLockConfig,
  UploadProgressItem,
  VaultItem,
} from "./types/vault";
import { SignedOutLanding } from "./components/SignedOutLanding";
import { VaultLockScreen } from "./components/VaultLockScreen";
import { PinSettingsModal } from "./components/PinSettingsModal";
import { NoteComposerModal } from "./components/NoteComposerModal";
import { FileInspectorModal } from "./components/FileInspectorModal";
import {
  UploadCompressorModal,
  type StagedFileEntry,
} from "./components/UploadCompressorModal";
import { ConfirmActionModal } from "./components/ConfirmActionModal";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { OfflineIndicator } from "./components/OfflineIndicator";

type NavFilter = "all" | "media" | "notes";
type ViewMode = "table" | "grid";

const VAULT_CACHE_KEY_PREFIX = "aegis_vault_items_";

function getCachedVaultItems(uid: string): VaultItem[] {
  try {
    const raw = localStorage.getItem(`${VAULT_CACHE_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VaultItem[]) : [];
  } catch {
    return [];
  }
}

function setCachedVaultItems(uid: string, items: VaultItem[]): void {
  try {
    localStorage.setItem(`${VAULT_CACHE_KEY_PREFIX}${uid}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function clearCachedVaultItems(uid?: string): void {
  if (!uid) return;
  try {
    localStorage.removeItem(`${VAULT_CACHE_KEY_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors
  }
}

const DRIVE_QUOTA_CACHE_KEY_PREFIX = "aegis_drive_quota_";

function getCachedDriveQuota(uid: string): DriveStorageQuota | null {
  try {
    const raw = localStorage.getItem(`${DRIVE_QUOTA_CACHE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DriveStorageQuota;
    if (parsed && typeof parsed.usage === "number") return parsed;
    return null;
  } catch {
    return null;
  }
}

function setCachedDriveQuota(uid: string, quota: DriveStorageQuota): void {
  try {
    localStorage.setItem(
      `${DRIVE_QUOTA_CACHE_KEY_PREFIX}${uid}`,
      JSON.stringify(quota)
    );
  } catch {
    // Ignore storage errors
  }
}

function clearCachedDriveQuota(uid?: string): void {
  if (!uid) return;
  try {
    localStorage.removeItem(`${DRIVE_QUOTA_CACHE_KEY_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors
  }
}

function formatGB(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 100) return `${gb.toFixed(1)} GB`;
  return `${gb.toFixed(2)} GB`;
}

interface PendingConfirmation {
  type: "delete-single" | "delete-bulk" | "update-meta";
  title: string;
  description: string;
  affectedItems: string[];
  confirmLabel: string;
  isDestructive: boolean;
  payload: unknown;
}

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Vault state
  const [items, setItems] = useState<VaultItem[]>([]);
  const [driveQuota, setDriveQuota] = useState<DriveStorageQuota | null>(null);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Navigation & filters
  const [navFilter, setNavFilter] = useState<NavFilter>("all");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // PIN Lock state
  const [pinConfig, setPinConfig] = useState<PinLockConfig | null>(null);
  const [isVaultLocked, setIsVaultLocked] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [isSavingPin, setIsSavingPin] = useState(false);

  // Modals & Drag/Drop
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [compressorOpen, setCompressorOpen] = useState(false);
  const [inspectedItem, setInspectedItem] = useState<VaultItem | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Upload queue & savings notice
  const [uploadQueue, setUploadQueue] = useState<UploadProgressItem[]>([]);
  const [lastSavingsBanner, setLastSavingsBanner] = useState<{
    fileCount: number;
    savedBytes: number;
    originalBytes: number;
    reductionPercent: number;
  } | null>(null);
  // Upload Speed Booster (multi-stream parallel pipeline)
  const [uploadBoostEnabled, setUploadBoostEnabled] = useState(true);
  const [uploadSpeedMetric, setUploadSpeedMetric] = useState<string | null>(null);

  // Offline Auto-Download state (stores files up to 25 MB each in IndexedDB)
  const [autoOfflineDownload, setAutoOfflineDownload] = useState<boolean>(() =>
    isAutoOfflineDownloadEnabled()
  );
  const [offlineCachedIds, setOfflineCachedIds] = useState<Set<string>>(new Set());
  const [offlineCacheStats, setOfflineCacheStats] = useState<{
    count: number;
    totalBytes: number;
  }>({ count: 0, totalBytes: 0 });
  const [offlineDownloadStatus, setOfflineDownloadStatus] = useState<string | null>(
    null
  );

  // Confirmation modal
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(
    null
  );
  const [isExecutingConfirm, setIsExecutingConfirm] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const bgOptimizeQueueRef = useRef<
    Array<{ fileId: string; file: File; isNote: boolean }>
  >([]);
  const bgWorkerRunningRef = useRef(false);
  const flushingOfflineRef = useRef(false);
  const offlineAutoDlRunningRef = useRef(false);
  const activeUserUidRef = useRef<string | null>(null);

  const [isReconnectingDrive, setIsReconnectingDrive] = useState(false);

  useEffect(() => {
    activeUserUidRef.current = user?.uid ?? null;
  }, [user]);

  const handleSessionExpired = useCallback(() => {
    invalidateAccessToken();
    setToken(null);
    setLoadError(
      "Google Drive sync session expired. Click Sync Drive to refresh access."
    );
  }, []);

  // Auth listener: keeps Firebase signed-in users logged in across reloads
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);

        const cachedItems = getCachedVaultItems(signedInUser.uid);
        if (cachedItems.length > 0) {
          setItems((prev) => (prev.length > 0 ? prev : cachedItems));
        }

        const cachedQuota = getCachedDriveQuota(signedInUser.uid);
        if (cachedQuota) {
          setDriveQuota((prev) => prev ?? cachedQuota);
        }

        const cachedPin = getCachedPinConfig(signedInUser.uid);
        if (cachedPin?.enabled) {
          setPinConfig((prev) => prev ?? cachedPin);
          setIsVaultLocked((prev) => prev || true);
        }

        void getOfflineCacheIndex(signedInUser.uid).then((idx) => {
          setOfflineCachedIds(idx.ids);
          setOfflineCacheStats({ count: idx.count, totalBytes: idx.totalBytes });
        });
      },
      () => {
        setUser(null);
        setToken(null);
        setDriveQuota(null);
        setOfflineCachedIds(new Set());
        setOfflineCacheStats({ count: 0, totalBytes: 0 });
        setOfflineDownloadStatus(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  // Keep local non-sensitive metadata cache synced for instant load on reopen
  useEffect(() => {
    if (user && !needsAuth) {
      setCachedVaultItems(user.uid, items);
    }
  }, [user, needsAuth, items]);

  const refreshDriveQuota = useCallback(
    async (accessToken: string, uid?: string) => {
      try {
        const quota = await getDriveStorageQuota(accessToken);
        setDriveQuota(quota);
        const targetUid = uid ?? activeUserUidRef.current;
        if (targetUid) setCachedDriveQuota(targetUid, quota);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "DriveAuthError") {
          handleSessionExpired();
        }
      }
    },
    [handleSessionExpired]
  );

  const refreshOfflineCacheIndex = useCallback(async (uid?: string | null) => {
    const targetUid = uid ?? activeUserUidRef.current;
    if (!targetUid) return;
    const idx = await getOfflineCacheIndex(targetUid);
    setOfflineCachedIds(idx.ids);
    setOfflineCacheStats({ count: idx.count, totalBytes: idx.totalBytes });
  }, []);

  const runOfflineAutoDownload = useCallback(
    async (fileList: VaultItem[], accessToken: string, uid: string) => {
      if (
        !autoOfflineDownload ||
        !navigator.onLine ||
        offlineAutoDlRunningRef.current
      ) {
        return;
      }
      offlineAutoDlRunningRef.current = true;
      try {
        const existingIdx = await getOfflineCacheIndex(uid);
        setOfflineCachedIds(existingIdx.ids);
        setOfflineCacheStats({
          count: existingIdx.count,
          totalBytes: existingIdx.totalBytes,
        });

        const targets = fileList.filter(
          (f) =>
            !existingIdx.ids.has(f.id) &&
            f.compressedSize > 0 &&
            f.compressedSize <= OFFLINE_AUTO_DOWNLOAD_MAX_BYTES
        );
        if (targets.length === 0) {
          setOfflineDownloadStatus(null);
          return;
        }

        for (let i = 0; i < targets.length; i++) {
          if (!navigator.onLine || !isAutoOfflineDownloadEnabled()) break;
          const liveToken = getAccessToken() || accessToken;
          if (!liveToken) break;

          const item = targets[i];
          setOfflineDownloadStatus(
            `Auto-saving offline (${i + 1}/${targets.length})...`
          );

          try {
            const blob = await downloadAndDecompressVaultItem(liveToken, item);
            await saveOfflineFile({
              fileId: item.id,
              uid,
              blob,
              fileName:
                item.compressionMethod === "webp" || item.compressionMethod === "jpeg"
                  ? item.name
                  : item.originalName,
              mimeType: item.originalMimeType || blob.type || "application/octet-stream",
              size: blob.size,
              savedAt: Date.now(),
            });
            setOfflineCachedIds((prev) => {
              const next = new Set(prev);
              next.add(item.id);
              return next;
            });
            setOfflineCacheStats((prev) => ({
              count: prev.count + 1,
              totalBytes: prev.totalBytes + blob.size,
            }));
          } catch (err: unknown) {
            if (err instanceof Error && err.name === "DriveAuthError") {
              handleSessionExpired();
              break;
            }
            // Skip failed item and continue gently
          }

          await new Promise((r) => setTimeout(r, 300));
        }
      } finally {
        offlineAutoDlRunningRef.current = false;
        setOfflineDownloadStatus(null);
      }
    },
    [autoOfflineDownload, handleSessionExpired]
  );

  const toggleAutoOfflineDownload = () => {
    setAutoOfflineDownload((prev) => {
      const next = !prev;
      setAutoOfflineDownloadEnabled(next);
      if (next && user && navigator.onLine) {
        const liveToken = getAccessToken() || token;
        if (liveToken && items.length > 0) {
          void runOfflineAutoDownload(items, liveToken, user.uid);
        }
      }
      return next;
    });
  };

  const fetchVaultData = useCallback(
    async (accessToken: string, uid?: string) => {
      setIsLoadingItems(true);
      setLoadError(null);
      try {
        const [files, cloudPin, pendingJobs, quota] = await Promise.all([
          listVaultFiles(accessToken),
          loadCloudPinConfig(accessToken).catch(() => null),
          uid ? getPendingOptimizations(uid) : Promise.resolve([]),
          getDriveStorageQuota(accessToken).catch(() => null),
        ]);
        const pendingMap = new Map(pendingJobs.map((j) => [j.fileId, j]));
        const mergedFiles = files.map((f) => {
          const pending = pendingMap.get(f.id);
          if (!pending) return f;
          const pct =
            pending.originalSize > 0
              ? Math.round((pending.savedBytes / pending.originalSize) * 1000) / 10
              : 0;
          return {
            ...f,
            compressedSize: pending.compressedSize,
            savedBytes: pending.savedBytes,
            reductionPercent: pct,
            compressionMethod: pending.method,
            category: pending.analysis.category,
            summary: pending.analysis.summary,
            keywords: pending.analysis.keywords,
            optimizationStatus: "ready-offline" as const,
          };
        });
        setItems(mergedFiles);
        if (uid) setCachedVaultItems(uid, mergedFiles);

        if (quota) {
          setDriveQuota(quota);
          if (uid) setCachedDriveQuota(uid, quota);
        }

        if (cloudPin?.enabled) {
          setPinConfig(cloudPin);
          if (uid) setCachedPinConfig(uid, cloudPin);
        }

        if (uid && autoOfflineDownload && navigator.onLine) {
          void runOfflineAutoDownload(mergedFiles, accessToken, uid);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "DriveAuthError") {
          handleSessionExpired();
          return;
        }
        setLoadError(
          err instanceof Error
            ? err.message
            : "Unable to load files from Google Drive appDataFolder."
        );
      } finally {
        setIsLoadingItems(false);
      }
    },
    [handleSessionExpired, autoOfflineDownload, runOfflineAutoDownload]
  );

  const flushOfflineOptimizations = useCallback(
    async (accessToken: string, uid: string) => {
      if (flushingOfflineRef.current || !navigator.onLine) return;
      flushingOfflineRef.current = true;
      try {
        const pending = await getPendingOptimizations(uid);
        for (const rec of pending) {
          if (!navigator.onLine) break;
          const liveToken = getAccessToken() || accessToken;
          if (!liveToken) break;

          await new Promise((r) => setTimeout(r, 250));

          let analysis = rec.analysis;
          if (rec.needsAI && navigator.onLine) {
            try {
              const sourceBlob =
                rec.method === "gzip"
                  ? await decompressBlobIfNeeded(
                      rec.compressedBlob,
                      rec.method,
                      rec.originalMimeType
                    )
                  : rec.compressedBlob;
              const synthFile = new File([sourceBlob], rec.originalName, {
                type: rec.originalMimeType || "application/octet-stream",
              });
              const synthCompression: CompressionResult = {
                originalFile: synthFile,
                compressedBlob: rec.compressedBlob,
                outputFileName: rec.outputFileName,
                outputMimeType: rec.outputMimeType,
                originalSize: rec.originalSize,
                compressedSize: rec.compressedSize,
                savedBytes: rec.savedBytes,
                reductionPercent:
                  rec.originalSize > 0
                    ? Math.round((rec.savedBytes / rec.originalSize) * 1000) / 10
                    : 0,
                method: rec.method,
              };
              analysis = await analyzeFileWithAI(synthCompression);
              rec.analysis = analysis;
              rec.needsAI = false;
              await savePendingOptimization(rec);
            } catch {
              // Keep existing fallback analysis and proceed with syncing compressed file
            }
          }

          try {
            setItems((prev) =>
              prev.map((item) =>
                item.id === rec.fileId
                  ? { ...item, optimizationStatus: "optimizing" }
                  : item
              )
            );
            const updated = await replaceVaultFileWithOptimized(
              liveToken,
              rec.fileId,
              {
                originalName: rec.originalName,
                originalMimeType: rec.originalMimeType,
                originalSize: rec.originalSize,
                compressedBlob: rec.compressedBlob,
                outputFileName: rec.outputFileName,
                outputMimeType: rec.outputMimeType,
                compressedSize: rec.compressedSize,
                savedBytes: rec.savedBytes,
                method: rec.method,
                analysis,
                isNote: rec.isNote,
              }
            );
            setItems((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item))
            );
            await removePendingOptimization(rec.fileId);
          } catch (err: unknown) {
            if (err instanceof Error && err.name === "DriveAuthError") {
              setItems((prev) =>
                prev.map((item) =>
                  item.id === rec.fileId
                    ? { ...item, optimizationStatus: "ready-offline" }
                    : item
                )
              );
              handleSessionExpired();
              break;
            }
            setItems((prev) =>
              prev.map((item) =>
                item.id === rec.fileId
                  ? { ...item, optimizationStatus: "ready-offline" }
                  : item
              )
            );
            break;
          }
        }
      } finally {
        flushingOfflineRef.current = false;
      }
    },
    [handleSessionExpired]
  );

  useEffect(() => {
    if (!needsAuth && token && user) {
      void fetchVaultData(token, user.uid);
      if (navigator.onLine) {
        void flushOfflineOptimizations(token, user.uid);
      }
    }
  }, [needsAuth, token, user, fetchVaultData, flushOfflineOptimizations]);

  // Auto-sync any locally shrunk offline files back to Google Drive when back online
  useEffect(() => {
    const onOnline = () => {
      const liveToken = getAccessToken() || token;
      const uid = activeUserUidRef.current;
      if (liveToken && uid) {
        void flushOfflineOptimizations(liveToken, uid);
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [token, flushOfflineOptimizations]);

  // Inactivity auto-lock tracker
  useEffect(() => {
    if (!pinConfig?.enabled || !pinConfig.autoLockMinutes || isVaultLocked) return;

    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);

    const interval = setInterval(() => {
      const limitMs = pinConfig.autoLockMinutes * 60 * 1000;
      if (Date.now() - lastActivityRef.current >= limitMs) {
        setIsVaultLocked(true);
      }
    }, 5000);

    return () => {
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
      clearInterval(interval);
    };
  }, [pinConfig, isVaultLocked]);


  const handleLogin = async () => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
        const cachedPin = getCachedPinConfig(result.user.uid);
        const cloudPin = await loadCloudPinConfig(result.accessToken).catch(
          () => null
        );
        const activePin = cloudPin?.enabled ? cloudPin : cachedPin;
        if (activePin?.enabled) {
          setPinConfig(activePin);
          setCachedPinConfig(result.user.uid, activePin);
          setIsVaultLocked(true);
        } else {
          setPinConfig(null);
          setIsVaultLocked(false);
        }
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (
        code === "auth/cancelled-popup-request" ||
        code === "auth/popup-closed-by-user"
      ) {
        setAuthNotice("Sign-in window was closed. Click Sign in with Google when ready.");
      } else {
        setAuthNotice(
          "Sign-in was blocked or cancelled. Allow pop-ups and try again."
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const ensureDriveToken = useCallback(async (): Promise<string | null> => {
    const existing = getAccessToken() || token;
    if (existing) return existing;

    setIsReconnectingDrive(true);
    setLoadError(null);
    try {
      const result = await googleSignIn(user?.email);
      if (result?.accessToken) {
        setUser(result.user);
        setToken(result.accessToken);
        return result.accessToken;
      }
      return null;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/cancelled-popup-request") {
        // Another popup request superseded or user double-clicked; no fatal error banner
        return getAccessToken() || null;
      }
      if (code === "auth/popup-closed-by-user") {
        setLoadError("Drive sync window was closed. Click Sync Drive to authorize.");
      } else {
        setLoadError(
          "Drive sync authorization was cancelled or blocked. Please allow pop-ups and click Sync Drive."
        );
      }
      return null;
    } finally {
      setIsReconnectingDrive(false);
    }
  }, [token, user]);

  const handleSignOut = async () => {
    const currentUid = user?.uid;
    await logout();
    clearCachedVaultItems(currentUid);
    clearCachedDriveQuota(currentUid);
    void clearOfflineFilesForUser(currentUid);
    setItems([]);
    setDriveQuota(null);
    setOfflineCachedIds(new Set());
    setOfflineCacheStats({ count: 0, totalBytes: 0 });
    setOfflineDownloadStatus(null);
    setSelectedIds(new Set());
    setInspectedItem(null);
    setIsVaultLocked(false);
    setPinConfig(null);
    setLastSavingsBanner(null);
    setLoadError(null);
    setAuthNotice(null);
    setNeedsAuth(true);
  };

  // Gentle single-threaded background AI shrink & optimize queue (works even offline)
  const runBackgroundOptimizer = useCallback(async () => {
    if (bgWorkerRunningRef.current) return;
    bgWorkerRunningRef.current = true;
    try {
      while (bgOptimizeQueueRef.current.length > 0) {
        const job = bgOptimizeQueueRef.current.shift();
        if (!job) break;

        // Gentle pause so UI stays snappy and battery/network stay calm
        await new Promise((r) => setTimeout(r, 250));

        setItems((prev) =>
          prev.map((item) =>
            item.id === job.fileId
              ? { ...item, optimizationStatus: "optimizing" }
              : item
          )
        );

        let compression: CompressionResult;
        try {
          compression = await compressFileClientSide(job.file, "smart");
        } catch {
          setItems((prev) =>
            prev.map((item) =>
              item.id === job.fileId
                ? { ...item, optimizationStatus: "done" }
                : item
            )
          );
          continue;
        }

        let analysis: AIAnalysisResult = {
          category: job.file.type.startsWith("image/") ? "Media" : "Documents",
          summary: `${job.file.name} optimized locally (${compression.reductionPercent}% smaller).`,
          keywords: [compression.method],
        };
        let needsAI = true;

        if (navigator.onLine) {
          try {
            analysis = await analyzeFileWithAI(compression);
            needsAI = false;
          } catch {
            needsAI = true;
          }
        }

        const uid = activeUserUidRef.current;
        const record: PendingOptimizationRecord = {
          fileId: job.fileId,
          uid: uid || "default",
          originalName: job.file.name,
          originalMimeType: job.file.type || "application/octet-stream",
          originalSize: compression.originalSize,
          compressedBlob: compression.compressedBlob,
          outputFileName: compression.outputFileName,
          outputMimeType: compression.outputMimeType,
          compressedSize: compression.compressedSize,
          savedBytes: compression.savedBytes,
          method: compression.method,
          analysis,
          isNote: job.isNote,
          needsAI,
          createdAt: Date.now(),
        };

        await savePendingOptimization(record);

        const liveToken = getAccessToken();
        if (navigator.onLine && liveToken) {
          try {
            const updated = await replaceVaultFileWithOptimized(
              liveToken,
              job.fileId,
              {
                originalName: record.originalName,
                originalMimeType: record.originalMimeType,
                originalSize: record.originalSize,
                compressedBlob: record.compressedBlob,
                outputFileName: record.outputFileName,
                outputMimeType: record.outputMimeType,
                compressedSize: record.compressedSize,
                savedBytes: record.savedBytes,
                method: record.method,
                analysis: record.analysis,
                isNote: record.isNote,
              }
            );
            setItems((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item))
            );
            await removePendingOptimization(job.fileId);
            void refreshDriveQuota(liveToken);
            if (compression.savedBytes > 0) {
              setLastSavingsBanner((prev) => {
                const orig = (prev?.originalBytes ?? 0) + compression.originalSize;
                const saved = (prev?.savedBytes ?? 0) + compression.savedBytes;
                const count = (prev?.fileCount ?? 0) + 1;
                return {
                  fileCount: count,
                  savedBytes: saved,
                  originalBytes: orig,
                  reductionPercent:
                    orig > 0 ? Math.round((saved / orig) * 1000) / 10 : 0,
                };
              });
            }
          } catch (err: unknown) {
            if (err instanceof Error && err.name === "DriveAuthError") {
              handleSessionExpired();
            }
            setItems((prev) =>
              prev.map((item) =>
                item.id === job.fileId
                  ? {
                      ...item,
                      compressedSize: compression.compressedSize,
                      savedBytes: compression.savedBytes,
                      reductionPercent: compression.reductionPercent,
                      compressionMethod: compression.method,
                      category: analysis.category,
                      summary: analysis.summary,
                      keywords: analysis.keywords,
                      optimizationStatus: "ready-offline",
                    }
                  : item
              )
            );
          }
        } else {
          // Offline or token unavailable: keep shrunk file & AI tags queued locally
          setItems((prev) =>
            prev.map((item) =>
              item.id === job.fileId
                ? {
                    ...item,
                    compressedSize: compression.compressedSize,
                    savedBytes: compression.savedBytes,
                    reductionPercent: compression.reductionPercent,
                    compressionMethod: compression.method,
                    category: analysis.category,
                    summary: analysis.summary,
                    keywords: analysis.keywords,
                    optimizationStatus: "ready-offline",
                  }
                : item
            )
          );
        }
      }
    } finally {
      bgWorkerRunningRef.current = false;
    }
  }, [handleSessionExpired]);

  // High-speed raw upload first (zero timeout), then gentle background AI shrink
  const uploadFilesInstantFirst = async (files: File[]) => {
    const activeToken = await ensureDriveToken();
    if (!activeToken) return;
    const validToken = activeToken;

    const entries = files.map((file) => ({
      localId: crypto.randomUUID(),
      file,
    }));

    setUploadQueue(
      entries.map(({ localId, file }) => ({
        localId,
        fileName: file.name,
        stage: "uploading",
        progressPercent: 0,
        loadedBytes: 0,
        totalBytes: file.size,
        stepLabel: "Starting real-time upload...",
        originalSize: file.size,
        compressedSize: file.size,
        savedBytes: 0,
        reductionPercent: 0,
        method: "raw",
      }))
    );
    setUploadSpeedMetric(null);

    const startTime = Date.now();
    const liveBytesMap = new Map<string, number>();
    let lastSpeedUpdate = 0;
    const updateSpeedMetric = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSpeedUpdate < 140) return;
      lastSpeedUpdate = now;
      let sum = 0;
      for (const b of liveBytesMap.values()) sum += b;
      const elapsedSec = Math.max(0.15, (now - startTime) / 1000);
      const rateMBs = sum / (1024 * 1024) / elapsedSec;
      setUploadSpeedMetric(`${rateMBs.toFixed(1)} MB/s`);
    };

    const concurrency = Math.min(8, entries.length);
    let nextIdx = 0;

    async function uploadOne(entry: { localId: string; file: File }) {
      const { localId, file } = entry;
      const rawCompression: CompressionResult = {
        originalFile: file,
        compressedBlob: file,
        outputFileName: file.name,
        outputMimeType: file.type || "application/octet-stream",
        originalSize: file.size,
        compressedSize: file.size,
        savedBytes: 0,
        reductionPercent: 0,
        method: "raw",
      };
      const rawAnalysis: AIAnalysisResult = {
        category: file.type.startsWith("image/") ? "Media" : "Documents",
        summary: `Uploaded instantly · queued for gentle AI shrink & tagging.`,
        keywords: ["pending-ai"],
      };

      try {
        const uploadedItem = await uploadToVault(
          validToken,
          rawCompression,
          rawAnalysis,
          false,
          ({ loaded, total, percent, finalizing }) => {
            liveBytesMap.set(localId, loaded);
            updateSpeedMetric();
            const mappedPercent = finalizing ? 99 : Math.min(98, Math.max(0, percent));
            setUploadQueue((prev) =>
              prev.map((q) => {
                if (q.localId !== localId) return q;
                return {
                  ...q,
                  stage: "uploading",
                  progressPercent: mappedPercent,
                  loadedBytes: loaded,
                  totalBytes: total,
                  stepLabel: finalizing
                    ? "Finalizing save in Google Drive Vault..."
                    : `Uploading · ${mappedPercent}% (${formatBytes(loaded)} / ${formatBytes(total)})`,
                };
              })
            );
          },
          "pending"
        );

        liveBytesMap.set(localId, file.size);
        updateSpeedMetric(true);

        setItems((prev) => [uploadedItem, ...prev]);
        if (autoOfflineDownload && activeUserUidRef.current) {
          void saveOfflineFile({
            fileId: uploadedItem.id,
            uid: activeUserUidRef.current,
            blob: file,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            savedAt: Date.now(),
          }).then(() => refreshOfflineCacheIndex(activeUserUidRef.current));
        }
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  stage: "done",
                  progressPercent: 100,
                  stepLabel: "Uploaded · AI shrinking gently in background",
                }
              : q
          )
        );

        bgOptimizeQueueRef.current.push({
          fileId: uploadedItem.id,
          file,
          isNote: false,
        });
        void runBackgroundOptimizer();
      } catch (err: unknown) {
        const isAuthErr = err instanceof Error && err.name === "DriveAuthError";
        if (isAuthErr) {
          handleSessionExpired();
        }
        const errText = isAuthErr
          ? "Drive session expired · Click Sync Drive to retry"
          : err instanceof Error
            ? err.message
            : "Upload failed";
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  stage: "error",
                  stepLabel: errText,
                  error: errText,
                }
              : q
          )
        );
      }
    }

    async function worker() {
      while (nextIdx < entries.length) {
        const idx = nextIdx++;
        await uploadOne(entries[idx]);
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    void refreshDriveQuota(validToken);

    setTimeout(() => {
      setUploadQueue((prev) => prev.filter((q) => q.stage === "error"));
    }, 4000);
  };

  // File Selection / Drag-Drop: Instant raw upload-first in Turbo mode, else visual studio
  const handleFilesSelected = (fileList: FileList | File[]) => {
    const picked = Array.from(fileList);
    if (picked.length === 0) return;
    if (uploadBoostEnabled) {
      void uploadFilesInstantFirst(picked);
      return;
    }
    setStagedFiles(picked);
    setCompressorOpen(true);
  };

  const processAndUploadEntries = async (
    entries: StagedFileEntry[],
    _preset: CompressionPreset,
    preAnalyzedMap?: Map<string, Promise<AIAnalysisResult>>
  ) => {
    const activeToken = await ensureDriveToken();
    if (!activeToken) {
      return;
    }
    const validToken = activeToken;

    const initialQueue: UploadProgressItem[] = entries.map((e) => ({
      localId: e.localId,
      fileName: e.originalFile.name,
      stage: "analyzing",
      progressPercent: 8,
      stepLabel: "Compressed locally · Waiting for AI tag...",
      originalSize: e.compression.originalSize,
      compressedSize: e.compression.compressedSize,
      savedBytes: e.compression.savedBytes,
      reductionPercent: e.compression.reductionPercent,
      method: e.compression.method,
    }));
    setUploadQueue(initialQueue);
    setUploadSpeedMetric(null);

    let batchOrig = 0;
    let batchSaved = 0;
    let successCount = 0;
    const newlyUploaded: VaultItem[] = [];

    const concurrency = uploadBoostEnabled ? 8 : 1;
    let nextIdx = 0;
    const startTime = Date.now();
    const liveBytesMap = new Map<string, number>();
    let lastSpeedUpdate = 0;

    const updateSpeedMetric = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSpeedUpdate < 140) return;
      lastSpeedUpdate = now;
      let sum = 0;
      for (const b of liveBytesMap.values()) sum += b;
      const elapsedSec = Math.max(0.15, (now - startTime) / 1000);
      const rateMBs = sum / (1024 * 1024) / elapsedSec;
      setUploadSpeedMetric(`${rateMBs.toFixed(1)} MB/s`);
    };

    async function processEntry(entry: StagedFileEntry) {
      const { localId, compression } = entry;
      try {
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  stage: "analyzing",
                  progressPercent: Math.max(q.progressPercent, 12),
                  stepLabel: "AI categorizing & generating summary...",
                }
              : q
          )
        );

        let analysis: AIAnalysisResult = {
          category: compression.originalFile.type.startsWith("image/")
            ? "Media"
            : "Documents",
          summary: `${compression.originalFile.name} compressed (${compression.reductionPercent}% smaller).`,
          keywords: [compression.method],
        };

        try {
          const aiPromise =
            preAnalyzedMap?.get(localId) ?? analyzeFileWithAI(compression);
          if (uploadBoostEnabled) {
            // Never let AI latency stall Drive upload beyond 1.5s in 8x Turbo mode
            const raced = await Promise.race<AIAnalysisResult | null>([
              aiPromise.catch(() => null),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
            ]);
            if (raced) analysis = raced;
          } else {
            analysis = await aiPromise;
          }
        } catch (aiErr) {
          console.warn("AI analysis fallback:", aiErr);
        }

        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  stage: "uploading",
                  progressPercent: Math.max(q.progressPercent, 18),
                  category: analysis.category,
                  summary: analysis.summary,
                  stepLabel: `Starting upload to Drive (${analysis.category})...`,
                }
              : q
          )
        );

        const uploadedItem = await uploadToVault(
          validToken,
          compression,
          analysis,
          false,
          ({ loaded, total, percent, finalizing }) => {
            liveBytesMap.set(localId, loaded);
            updateSpeedMetric();
            const mappedPercent = finalizing ? 99 : Math.min(98, Math.max(0, percent));
            setUploadQueue((prev) =>
              prev.map((q) => {
                if (q.localId !== localId) return q;
                return {
                  ...q,
                  stage: "uploading",
                  progressPercent: mappedPercent,
                  loadedBytes: loaded,
                  totalBytes: total,
                  stepLabel: finalizing
                    ? "Finalizing save in Google Drive Vault..."
                    : `Uploading to Google Drive · ${mappedPercent}% (${formatBytes(loaded)} / ${formatBytes(total)})`,
                };
              })
            );
          }
        );

        newlyUploaded.push(uploadedItem);
        if (autoOfflineDownload && activeUserUidRef.current) {
          const offlineBlob =
            compression.method === "gzip"
              ? entry.originalFile
              : compression.compressedBlob;
          void saveOfflineFile({
            fileId: uploadedItem.id,
            uid: activeUserUidRef.current,
            blob: offlineBlob,
            fileName:
              compression.method === "webp" || compression.method === "jpeg"
                ? compression.outputFileName
                : entry.originalFile.name,
            mimeType:
              compression.method === "gzip"
                ? entry.originalFile.type || "application/octet-stream"
                : compression.outputMimeType || "application/octet-stream",
            size: offlineBlob.size,
            savedAt: Date.now(),
          }).then(() => refreshOfflineCacheIndex(activeUserUidRef.current));
        }
        batchOrig += compression.originalSize;
        batchSaved += compression.savedBytes;
        successCount += 1;
        liveBytesMap.set(localId, compression.compressedSize);
        updateSpeedMetric(true);

        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  stage: "done",
                  progressPercent: 100,
                  stepLabel: `Completed · Saved in ${analysis.category}`,
                }
              : q
          )
        );
      } catch (err: unknown) {
        const isAuthErr = err instanceof Error && err.name === "DriveAuthError";
        if (isAuthErr) {
          handleSessionExpired();
        }
        const errText = isAuthErr
          ? "Drive session expired · Click Sync Drive to retry"
          : err instanceof Error
            ? err.message
            : "Upload failed";
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  stage: "error",
                  stepLabel: errText,
                  error: errText,
                }
              : q
          )
        );
      }
    }

    async function worker() {
      while (nextIdx < entries.length) {
        const idx = nextIdx++;
        await processEntry(entries[idx]);
      }
    }

    const workerCount = Math.min(concurrency, entries.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (newlyUploaded.length > 0) {
      setItems((prev) => [...newlyUploaded, ...prev]);
      void refreshDriveQuota(validToken);
      const pct =
        batchOrig > 0 ? Math.round((batchSaved / batchOrig) * 1000) / 10 : 0;
      setLastSavingsBanner({
        fileCount: successCount,
        savedBytes: batchSaved,
        originalBytes: batchOrig,
        reductionPercent: pct,
      });
    }

    setTimeout(() => {
      setUploadQueue((prev) => prev.filter((q) => q.stage === "error"));
    }, 5000);
  };

  const handleSubmitNote = async (title: string, content: string) => {
    const activeToken = await ensureDriveToken();
    if (!activeToken) {
      return;
    }

    const localId = crypto.randomUUID();
    setIsSavingNote(true);
    try {
      const safeTitle = title.replace(/[^\w\-. ]+/g, "_").trim() || "Note";
      const fileName = safeTitle.endsWith(".md") || safeTitle.endsWith(".txt")
        ? safeTitle
        : `${safeTitle}.md`;
      const noteFile = new File([content], fileName, {
        type: "text/markdown",
      });

      setUploadQueue([
        {
          localId,
          fileName,
          stage: "compressing",
          progressPercent: 10,
          stepLabel: "Compressing note locally...",
          originalSize: noteFile.size,
        },
      ]);

      const compression = await compressFileClientSide(noteFile, "smart");
      setUploadQueue([
        {
          localId,
          fileName,
          stage: "analyzing",
          progressPercent: 30,
          stepLabel: "AI categorizing & summarizing note...",
          originalSize: compression.originalSize,
          compressedSize: compression.compressedSize,
          savedBytes: compression.savedBytes,
          reductionPercent: compression.reductionPercent,
          method: compression.method,
        },
      ]);

      let analysis: AIAnalysisResult = {
        category: "Notes",
        summary: content.slice(0, 140),
        keywords: ["note"],
      };
      try {
        analysis = await analyzeFileWithAI(compression);
      } catch (aiErr) {
        console.warn("Note AI analysis fallback:", aiErr);
      }

      const uploaded = await uploadToVault(
        activeToken,
        compression,
        analysis,
        true,
        ({ loaded, total, percent, finalizing }) => {
          const mapped = finalizing ? 99 : Math.min(98, Math.max(0, percent));
          setUploadQueue((prev) =>
            prev.map((q) =>
              q.localId === localId
                ? {
                    ...q,
                    stage: "uploading",
                    progressPercent: mapped,
                    loadedBytes: loaded,
                    totalBytes: total,
                    category: analysis.category,
                    stepLabel: finalizing
                      ? "Finalizing note in Google Drive Vault..."
                      : `Uploading note · ${mapped}% (${formatBytes(loaded)} / ${formatBytes(total)})`,
                  }
                : q
            )
          );
        }
      );

      setUploadQueue((prev) =>
        prev.map((q) =>
          q.localId === localId
            ? {
                ...q,
                stage: "done",
                progressPercent: 100,
                stepLabel: `Saved to Drive · ${analysis.category}`,
              }
            : q
        )
      );
      setTimeout(() => {
        setUploadQueue((prev) => prev.filter((q) => q.localId !== localId));
      }, 3500);

      setItems((prev) => [uploaded, ...prev]);
      if (autoOfflineDownload && activeUserUidRef.current) {
        void saveOfflineFile({
          fileId: uploaded.id,
          uid: activeUserUidRef.current,
          blob: noteFile,
          fileName: noteFile.name,
          mimeType: noteFile.type || "text/markdown",
          size: noteFile.size,
          savedAt: Date.now(),
        }).then(() => refreshOfflineCacheIndex(activeUserUidRef.current));
      }
      setLastSavingsBanner({
        fileCount: 1,
        savedBytes: compression.savedBytes,
        originalBytes: compression.originalSize,
        reductionPercent: compression.reductionPercent,
      });
    } catch (err: unknown) {
      setUploadQueue((prev) => prev.filter((q) => q.localId !== localId));
      if (err instanceof Error && err.name === "DriveAuthError") {
        handleSessionExpired();
        return;
      }
      setLoadError(
        err instanceof Error ? err.message : "Failed to save note to Drive."
      );
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleSavePinConfig = async (config: PinLockConfig) => {
    if (!user) return;
    const activeToken = await ensureDriveToken();
    if (!activeToken) return;
    setIsSavingPin(true);
    try {
      await saveCloudPinConfig(activeToken, config);
      setPinConfig(config);
      setCachedPinConfig(user.uid, config);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "DriveAuthError") {
        handleSessionExpired();
        return;
      }
      throw err;
    } finally {
      setIsSavingPin(false);
    }
  };

  const handleDisablePin = async () => {
    if (!user) return;
    const activeToken = await ensureDriveToken();
    if (!activeToken) return;
    setIsSavingPin(true);
    try {
      await deleteCloudPinConfig(activeToken);
      setPinConfig(null);
      setCachedPinConfig(user.uid, null);
      setIsVaultLocked(false);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "DriveAuthError") {
        handleSessionExpired();
        return;
      }
      throw err;
    } finally {
      setIsSavingPin(false);
    }
  };

  // Deletion & Metadata Update Confirmations (Mandatory explicit user confirmation)
  const requestDeleteSingle = (item: VaultItem) => {
    setPendingConfirm({
      type: "delete-single",
      title: "Delete file from Google Drive?",
      description: `Are you sure you want to permanently delete "${item.originalName}" from your private Google Drive appDataFolder? This action cannot be undone.`,
      affectedItems: [item.originalName],
      confirmLabel: "Delete Permanently",
      isDestructive: true,
      payload: item,
    });
  };

  const requestDeleteBulk = () => {
    const targets = items.filter((i) => selectedIds.has(i.id));
    if (targets.length === 0) return;
    setPendingConfirm({
      type: "delete-bulk",
      title: `Delete ${targets.length} selected file(s)?`,
      description: `Are you sure you want to permanently delete ${targets.length} item(s) from your private Google Drive appDataFolder? This action cannot be undone.`,
      affectedItems: targets.map((t) => t.originalName),
      confirmLabel: `Delete ${targets.length} File(s)`,
      isDestructive: true,
      payload: targets,
    });
  };

  const requestUpdateMeta = (
    item: VaultItem,
    updates: { category: string; summary: string; keywords: string[] }
  ) => {
    setPendingConfirm({
      type: "update-meta",
      title: "Update file details in Google Drive?",
      description: `Confirm saving updated category ("${updates.category}") and AI summary metadata for "${item.originalName}" in Google Drive.`,
      affectedItems: [item.originalName],
      confirmLabel: "Save Updates",
      isDestructive: false,
      payload: { item, updates },
    });
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm) return;
    const activeToken = await ensureDriveToken();
    if (!activeToken) {
      setPendingConfirm(null);
      return;
    }

    setIsExecutingConfirm(true);
    try {
      if (pendingConfirm.type === "delete-single") {
        const target = pendingConfirm.payload as VaultItem;
        await deleteVaultFile(activeToken, target.id);
        setItems((prev) => prev.filter((i) => i.id !== target.id));
        if (inspectedItem?.id === target.id) setInspectedItem(null);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(target.id);
          return next;
        });
        void removeOfflineFile(target.id).then(() =>
          refreshOfflineCacheIndex(activeUserUidRef.current)
        );
        void refreshDriveQuota(activeToken);
      } else if (pendingConfirm.type === "delete-bulk") {
        const targets = pendingConfirm.payload as VaultItem[];
        for (let i = 0; i < targets.length; i += 6) {
          await Promise.all(
            targets.slice(i, i + 6).map((t) => deleteVaultFile(activeToken, t.id))
          );
        }
        const removed = new Set(targets.map((t) => t.id));
        setItems((prev) => prev.filter((i) => !removed.has(i.id)));
        if (inspectedItem && removed.has(inspectedItem.id)) {
          setInspectedItem(null);
        }
        setSelectedIds(new Set());
        void Promise.all(targets.map((t) => removeOfflineFile(t.id))).then(() =>
          refreshOfflineCacheIndex(activeUserUidRef.current)
        );
        void refreshDriveQuota(activeToken);
      } else if (pendingConfirm.type === "update-meta") {
        const { item, updates } = pendingConfirm.payload as {
          item: VaultItem;
          updates: { category: string; summary: string; keywords: string[] };
        };
        const updated = await updateVaultFileMetadata(
          activeToken,
          item,
          updates
        );
        setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
        setInspectedItem(updated);
      }
      setPendingConfirm(null);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "DriveAuthError") {
        setPendingConfirm(null);
        handleSessionExpired();
        return;
      }
      setLoadError(
        err instanceof Error ? err.message : "Failed to complete action."
      );
      setPendingConfirm(null);
    } finally {
      setIsExecutingConfirm(false);
    }
  };

  // Derived metrics & filtered items
  const metrics = useMemo(() => {
    const totalOrig = items.reduce((acc, i) => acc + i.originalSize, 0);
    const totalComp = items.reduce((acc, i) => acc + i.compressedSize, 0);
    const totalSaved = items.reduce((acc, i) => acc + i.savedBytes, 0);
    const pct =
      totalOrig > 0 ? Math.round((totalSaved / totalOrig) * 1000) / 10 : 0;
    return {
      count: items.length,
      totalOrig,
      totalComp,
      totalSaved,
      pct,
    };
  }, [items]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      map.set(item.category, (map.get(item.category) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (navFilter === "media" && !item.originalMimeType.startsWith("image/")) {
        return false;
      }
      if (
        navFilter === "notes" &&
        !item.isNote &&
        item.originalMimeType.startsWith("image/")
      ) {
        return false;
      }
      if (selectedCategory && item.category !== selectedCategory) {
        return false;
      }
      if (q) {
        const haystack = [
          item.originalName,
          item.category,
          item.summary,
          ...item.keywords,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [items, navFilter, selectedCategory, searchQuery]);

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredItems.length && filteredItems.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((i) => i.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Auth loading state
  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#090B0F] flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
        <p className="text-xs font-medium tracking-wide">
          Checking Google Drive vault session...
        </p>
      </div>
    );
  }

  // Signed-out gate (no fake/mocked Workspace data)
  if (needsAuth) {
    return (
      <SignedOutLanding
        onSignIn={() => void handleLogin()}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  // Secret PIN Lock gate
  if (isVaultLocked && pinConfig?.enabled) {
    return (
      <VaultLockScreen
        pinConfig={pinConfig}
        userEmail={user?.email}
        onUnlock={() => {
          lastActivityRef.current = Date.now();
          setIsVaultLocked(false);
        }}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  const activeBreadcrumb = selectedCategory
    ? `Vault / ${selectedCategory}`
    : navFilter === "media"
      ? "Vault / Images & Media"
      : navFilter === "notes"
        ? "Vault / Notes & Documents"
        : "Vault / All Files";

  return (
    <div
      className="min-h-screen bg-[#090B0F] text-slate-100 flex"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      {/* Drag Overlay */}
      {isDraggingOver && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 backdrop-blur-xs pointer-events-none">
          <div className="rounded-2xl border-2 border-dashed border-amber-400 bg-[#11151C] px-10 py-8 text-center shadow-2xl">
            <UploadCloud className="mx-auto h-10 w-10 text-amber-400 mb-3" />
            <p className="font-display text-lg font-semibold text-slate-100">
              Drop files to compress &amp; archive
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Images optimize up to 70% smaller locally before saving to Drive
              appDataFolder
            </p>
          </div>
        </div>
      )}

      {/* Hidden File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFilesSelected(e.target.files);
            e.target.value = "";
          }
        }}
      />

      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Navigation (260px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[260px] shrink-0 border-r border-white/8 bg-[#0D1016] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-5 h-16 border-b border-white/8">
          <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
            Aegis Vault
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          <div className="space-y-1">
            <p className="px-3 text-xs font-medium text-slate-500 mb-2">
              Workspace
            </p>
            {(
              [
                { id: "all", label: "All Vault Files", icon: FolderLock },
                { id: "media", label: "Images & Media", icon: ImageIcon },
                { id: "notes", label: "Notes & Docs", icon: FileText },
              ] as const
            ).map((entry) => {
              const Icon = entry.icon;
              const active = navFilter === entry.id && !selectedCategory;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    setNavFilter(entry.id);
                    setSelectedCategory(null);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                    active
                      ? "bg-amber-500/12 text-amber-300 font-medium"
                      : "text-slate-300 hover:bg-white/5 hover:text-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{entry.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <p className="px-3 text-xs font-medium text-slate-500 mb-2">
              AI Categories
            </p>
            {categoryCounts.length === 0 ? (
              <p className="px-3 py-1.5 text-xs text-slate-600">
                Categories appear automatically after upload
              </p>
            ) : (
              categoryCounts.map(([cat, count]) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(active ? null : cat);
                      setNavFilter("all");
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-xs transition-colors ${
                      active
                        ? "bg-amber-500/12 text-amber-300 font-medium"
                        : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                    }`}
                  >
                    <span className="truncate">{cat}</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {count}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </nav>

        {/* Bottom Storage Savings & User Footer */}
        <div className="p-4 border-t border-white/8 space-y-4">
          <div className="rounded-xl border border-white/8 bg-[#11151C] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-slate-400">Drive Free Space</span>
              {driveQuota ? (
                <span className="font-mono font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                  {driveQuota.freeBytes !== null
                    ? `${formatGB(driveQuota.freeBytes)} free`
                    : "Unlimited"}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void ensureDriveToken().then((tk) => {
                      if (tk) void refreshDriveQuota(tk, user?.uid);
                    });
                  }}
                  className="text-[11px] font-medium text-amber-400 hover:text-amber-300"
                >
                  Check GB
                </button>
              )}
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#090B0F] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  driveQuota?.limit && driveQuota.usage / driveQuota.limit > 0.85
                    ? "bg-red-500"
                    : "bg-amber-500"
                }`}
                style={{
                  width: `${
                    driveQuota?.limit
                      ? Math.min(100, Math.max(2, (driveQuota.usage / driveQuota.limit) * 100))
                      : Math.min(100, Math.max(4, metrics.pct))
                  }%`,
                }}
              />
            </div>
            <p className="text-[11px] font-mono text-slate-500 tabular-nums leading-snug">
              {driveQuota
                ? driveQuota.limit !== null
                  ? `${formatGB(driveQuota.usage)} used of ${formatGB(driveQuota.limit)}`
                  : `${formatGB(driveQuota.usage)} used · Unlimited plan`
                : "Sync Drive to view live GB quota"}
            </p>
            <p className="text-[11px] font-mono text-slate-400/90 tabular-nums pt-1 border-t border-white/6">
              Saved by AI: <span className="text-emerald-400">{formatSpaceSavedMBGB(metrics.totalSaved)}</span> ({metrics.pct}% / {TARGET_REDUCTION_PERCENT}% target)
            </p>
          </div>

          {/* Offline Auto-Download Control */}
          <div className="rounded-xl border border-white/8 bg-[#11151C] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-300 font-medium">Offline Auto-Download</span>
              <button
                type="button"
                onClick={toggleAutoOfflineDownload}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  autoOfflineDownload
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "bg-white/5 text-slate-400 border border-white/10"
                }`}
              >
                {autoOfflineDownload ? "ON" : "OFF"}
              </button>
            </div>
            <p className="text-[11px] font-mono text-slate-500 tabular-nums leading-snug">
              {offlineDownloadStatus
                ? offlineDownloadStatus
                : `${offlineCacheStats.count} file(s) ready offline (${formatBytes(offlineCacheStats.totalBytes)})`}
            </p>
          </div>

          <div className="pt-0.5">
            <PWAInstallButton variant="sidebar" />
          </div>

          <div className="space-y-2.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-200 truncate">
                {user?.displayName || "Google Account"}
              </p>
              <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs font-medium text-slate-300 hover:border-red-500/40 hover:text-red-300 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-6 border-b border-white/8 bg-[#090B0F]/95 backdrop-blur-sm flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg p-2 text-slate-300 hover:bg-white/5"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="font-display text-sm sm:text-base font-semibold text-slate-100 truncate">
              {activeBreadcrumb}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Install on Device button */}
            <PWAInstallButton variant="header" />

            {/* Turbo Upload Speed Booster Toggle */}
            <button
              type="button"
              onClick={() => setUploadBoostEnabled((prev) => !prev)}
              title={
                uploadBoostEnabled
                  ? "Turbo Instant Upload is active: uploads raw files at full speed with zero timeout, then gently AI-shrinks them in the background (works offline & syncs when online). Click to switch to manual Studio."
                  : "Manual Compression Studio mode. Click to enable instant upload-first + background AI shrinking."
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                uploadBoostEnabled
                  ? "border-amber-500/40 bg-amber-500/12 text-amber-300 hover:bg-amber-500/20"
                  : "border-white/10 bg-[#11151C] text-slate-400 hover:text-slate-200 hover:bg-white/5"
              }`}
            >
              <Zap
                className={`h-3.5 w-3.5 ${
                  uploadBoostEnabled ? "text-amber-400 fill-amber-400/20" : "text-slate-500"
                }`}
              />
              <span className="hidden sm:inline">Turbo Boost:</span>
              <span>{uploadBoostEnabled ? "8x ON" : "OFF"}</span>
            </button>

            {pinConfig?.enabled ? (
              <>
                <button
                  type="button"
                  onClick={() => setIsVaultLocked(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Lock className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Lock Vault</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPinModalOpen(true)}
                  title="PIN Lock Settings"
                  aria-label="PIN Lock Settings"
                  className="rounded-lg border border-white/10 bg-[#11151C] p-2 text-slate-300 hover:bg-white/5 transition-colors shrink-0"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setPinModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 hover:border-white/20 transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Set PIN Lock</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setNoteModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Note</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Upload &amp; Compress</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              title={`Sign out (${user?.email || "Google Account"})`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs font-medium text-slate-300 hover:border-red-500/40 hover:text-red-300 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-6 max-w-6xl w-full mx-auto space-y-6">
          {/* Drive Reconnect Banner when signed-in session restored across reload */}
          {!token && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/8 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5 text-amber-200">
                <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  Signed in as <strong>{user?.email}</strong>. Your vault index is loaded — click <strong>Sync Drive</strong> anytime to refresh or upload files to Google Drive.
                </span>
              </div>
              <button
                type="button"
                disabled={isReconnectingDrive}
                onClick={() => void ensureDriveToken()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isReconnectingDrive ? "animate-spin" : ""}`}
                />
                <span>{isReconnectingDrive ? "Syncing..." : "Sync Drive"}</span>
              </button>
            </div>
          )}
          {/* Plain-text Drive Free GB Summary Line */}
          {driveQuota && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-4 py-3 text-sm text-emerald-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <HardDrive className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  {driveQuota.freeBytes !== null && driveQuota.limit !== null ? (
                    <>
                      Aapke Google Drive me{" "}
                      <strong className="font-mono text-emerald-300 tabular-nums">
                        {formatGB(driveQuota.freeBytes)} free
                      </strong>{" "}
                      hai (total{" "}
                      <span className="font-mono tabular-nums">
                        {formatGB(driveQuota.limit)}
                      </span>{" "}
                      me se{" "}
                      <span className="font-mono tabular-nums">
                        {formatGB(driveQuota.usage)}
                      </span>{" "}
                      use hua hai).
                    </>
                  ) : (
                    <>
                      Google Drive storage:{" "}
                      <strong className="font-mono text-emerald-300 tabular-nums">
                        Unlimited
                      </strong>{" "}
                      (
                      <span className="font-mono tabular-nums">
                        {formatGB(driveQuota.usage)}
                      </span>{" "}
                      use hua hai).
                    </>
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  void ensureDriveToken().then((tk) => {
                    if (tk) void refreshDriveQuota(tk, user?.uid);
                  });
                }}
                className="text-xs font-medium text-emerald-300 hover:text-emerald-200 whitespace-nowrap shrink-0"
              >
                Refresh GB
              </button>
            </div>
          )}

          {/* 5-Column Tabular Metrics Strip with Live Drive Free GB */}
          <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 border border-white/8 rounded-xl bg-[#11151C] divide-y lg:divide-y-0 lg:divide-x divide-white/8">
            <div className="p-4 sm:p-5">
              <p className="text-xs text-slate-400">Free in Drive</p>
              {driveQuota ? (
                <>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                    {driveQuota.freeBytes !== null
                      ? formatGB(driveQuota.freeBytes)
                      : "Unlimited"}
                  </p>
                  <p className="mt-1 text-xs font-mono text-slate-500 tabular-nums">
                    {driveQuota.limit !== null
                      ? `${formatGB(driveQuota.usage)} / ${formatGB(driveQuota.limit)} used`
                      : `${formatGB(driveQuota.usage)} used`}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-300 tabular-nums">
                    —
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      void ensureDriveToken().then((tk) => {
                        if (tk) void refreshDriveQuota(tk, user?.uid);
                      });
                    }}
                    className="mt-1 text-xs text-amber-400 hover:text-amber-300 font-medium"
                  >
                    Sync Drive to check
                  </button>
                </>
              )}
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-slate-400">Stored Items</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {metrics.count}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Google Drive appDataFolder
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-slate-400">Original Size</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {formatSpaceSavedMBGB(metrics.totalOrig)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Uncompressed source total
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-slate-400">Cloud Footprint</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {formatSpaceSavedMBGB(metrics.totalComp)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Actual Drive storage used
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-slate-400">Total Space Saved</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                {formatSpaceSavedMBGB(metrics.totalSaved)}
              </p>
              <div className="mt-2 h-1.5 w-full rounded-full bg-[#090B0F] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    metrics.pct >= TARGET_REDUCTION_PERCENT
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(0, (metrics.pct / TARGET_REDUCTION_PERCENT) * 100)
                    )}%`,
                  }}
                />
              </div>
              <p className="mt-1 text-xs font-mono text-emerald-400/80 tabular-nums">
                {metrics.pct}% / {TARGET_REDUCTION_PERCENT}% target
              </p>
            </div>
          </section>

          {/* Last Upload Savings Banner */}
          {lastSavingsBanner && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5 text-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  Upload complete: saved{" "}
                  <strong className="font-mono tabular-nums text-emerald-300">
                    {formatSpaceSavedMBGB(lastSavingsBanner.savedBytes)}
                  </strong>{" "}
                  ({lastSavingsBanner.reductionPercent}% smaller) across{" "}
                  {lastSavingsBanner.fileCount} file(s) before storing privately in
                  Google Drive.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLastSavingsBanner(null)}
                aria-label="Dismiss savings summary"
                className="text-emerald-300/70 hover:text-emerald-200 p-1"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Active Upload & AI Analysis Queue with Animated Moving Arrow & Live Percentage */}
          {uploadQueue.length > 0 && (() => {
            const totalItems = uploadQueue.length;
            const doneCount = uploadQueue.filter((q) => q.stage === "done").length;
            const errorCount = uploadQueue.filter((q) => q.stage === "error").length;
            const activeCount = totalItems - doneCount - errorCount;
            const totalBatchBytes = uploadQueue.reduce(
              (acc, q) => acc + (q.totalBytes ?? q.compressedSize ?? q.originalSize ?? 0),
              0
            );
            const loadedBatchBytes = uploadQueue.reduce(
              (acc, q) =>
                acc +
                (q.stage === "done"
                  ? (q.totalBytes ?? q.compressedSize ?? q.originalSize ?? 0)
                  : (q.loadedBytes ?? 0)),
              0
            );
            const overallPercent =
              totalBatchBytes > 0
                ? Math.min(100, Math.round((loadedBatchBytes / totalBatchBytes) * 100))
                : totalItems > 0
                  ? Math.round(
                      uploadQueue.reduce((acc, q) => acc + (q.progressPercent || 0), 0) /
                        totalItems
                    )
                  : 0;
            const isAllFinished = activeCount === 0;
            const activeUploadItem = uploadQueue.find((q) => q.stage === "uploading");
            const activeAnalyzeItem = uploadQueue.find(
              (q) => q.stage === "compressing" || q.stage === "analyzing"
            );
            const liveHeaderAction = isAllFinished
              ? errorCount > 0
                ? `Completed with ${errorCount} error(s)`
                : `All ${doneCount} file(s) uploaded to Drive Vault`
              : activeUploadItem
                ? `Uploading instantly (${activeCount} active · no timeout)`
                : activeAnalyzeItem
                  ? "Compressing & AI categorizing before upload..."
                  : "Preparing upload pipeline...";

            return (
              <div className="rounded-xl border border-amber-500/25 bg-[#11151C] divide-y divide-white/8 overflow-hidden shadow-xl">
                <div className="px-4 py-3 bg-[#0D1016] space-y-2.5 border-b border-white/8">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`flex h-7 w-7 items-center justify-center rounded-lg border shrink-0 ${
                          isAllFinished
                            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-400"
                            : "border-amber-500/35 bg-amber-500/12 text-amber-400"
                        }`}
                      >
                        {isAllFinished ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <ArrowUp className="h-4 w-4 animate-upload-arrow" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-100 truncate">
                          {liveHeaderAction}
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {doneCount} of {totalItems} finished
                          {uploadSpeedMetric ? ` · ${uploadSpeedMetric}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={`font-mono text-base font-bold tabular-nums ${
                          isAllFinished ? "text-emerald-400" : "text-amber-300"
                        }`}
                      >
                        {overallPercent}%
                      </span>
                      {isAllFinished && (
                        <button
                          type="button"
                          onClick={() => setUploadQueue([])}
                          aria-label="Dismiss upload status"
                          className="rounded-md p-1 text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Overall Batch Progress Bar */}
                  <div className="h-2 w-full rounded-full bg-[#090B0F] overflow-hidden border border-white/5">
                    <div
                      className={`h-full transition-all duration-150 ${
                        isAllFinished ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, overallPercent))}%` }}
                    />
                  </div>
                </div>

                {uploadQueue.map((q) => {
                  const isUploadingFile = q.stage === "uploading";
                  const isPreparing =
                    q.stage === "compressing" || q.stage === "analyzing";
                  return (
                    <div key={q.localId} className="px-4 py-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0 flex items-center gap-3">
                          {q.stage === "done" ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                          ) : q.stage === "error" ? (
                            <X className="h-4 w-4 text-red-400 shrink-0" />
                          ) : isUploadingFile ? (
                            <ArrowUp className="h-4 w-4 text-amber-400 animate-upload-arrow shrink-0" />
                          ) : (
                            <ArrowRight className="h-4 w-4 text-amber-400 animate-arrow-flow shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-slate-100 truncate">
                              {q.fileName}
                            </p>
                            <p className="text-slate-400 truncate">
                              {q.stepLabel ||
                                (isPreparing
                                  ? "Categorizing & summarizing with AI..."
                                  : isUploadingFile
                                    ? `Uploading to Drive (${q.category || "Documents"})...`
                                    : q.stage === "done"
                                      ? `Saved · ${q.category || "Documents"}`
                                      : q.error || "Upload error")}
                            </p>
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums shrink-0 space-y-0.5">
                          <p
                            className={`font-semibold ${
                              q.stage === "done"
                                ? "text-emerald-400"
                                : q.stage === "error"
                                  ? "text-red-400"
                                  : "text-amber-300"
                            }`}
                          >
                            {q.stage === "error" ? "ERR" : `${q.progressPercent}%`}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            −{formatBytes(q.savedBytes || 0)} ({q.reductionPercent || 0}%)
                          </p>
                        </div>
                      </div>

                      {/* Per-file live progress bar */}
                      <div className="h-1 w-full rounded-full bg-[#090B0F] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-150 ${
                            q.stage === "done"
                              ? "bg-emerald-500"
                              : q.stage === "error"
                                ? "bg-red-500"
                                : "bg-amber-500"
                          }`}
                          style={{
                            width: `${Math.min(100, Math.max(0, q.progressPercent))}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Toolbar: Search + View Mode + Bulk Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search filenames, AI summaries, categories..."
                className="w-full rounded-lg border border-white/10 bg-[#11151C] pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2.5 self-end sm:self-auto">
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={requestDeleteBulk}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete ({selectedIds.size})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  void ensureDriveToken().then((tk) => {
                    if (tk) void fetchVaultData(tk, user?.uid);
                  });
                }}
                disabled={isLoadingItems || isReconnectingDrive}
                title="Refresh vault files"
                aria-label="Refresh vault files"
                className="rounded-lg border border-white/10 bg-[#11151C] p-2 text-slate-300 hover:bg-white/5 transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingItems ? "animate-spin" : ""}`}
                />
              </button>

              <div className="flex items-center gap-1 p-1 rounded-lg border border-white/10 bg-[#11151C]">
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  aria-label="Table view"
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === "table"
                      ? "bg-white/10 text-slate-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  aria-label="Grid view"
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === "grid"
                      ? "bg-white/10 text-slate-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Grid3X3 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Error Banner */}
          {loadError && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => {
                  void ensureDriveToken().then((tk) => {
                    if (tk) void fetchVaultData(tk, user?.uid);
                  });
                }}
                className="rounded-md border border-red-400/30 px-2.5 py-1 font-medium hover:bg-red-500/20 shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Main File Content Area */}
          {isLoadingItems ? (
            <div className="rounded-xl border border-white/8 bg-[#11151C] divide-y divide-white/8">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="px-4 py-4 flex items-center justify-between gap-4 animate-pulse"
                >
                  <div className="space-y-2 flex-1">
                    <div className="h-3.5 w-48 rounded bg-white/8" />
                    <div className="h-3 w-80 max-w-full rounded bg-white/5" />
                  </div>
                  <div className="h-3.5 w-24 rounded bg-white/8" />
                </div>
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/12 bg-[#11151C]/60 px-6 py-16 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 bg-[#090B0F] text-amber-400">
                <HardDrive className="h-5 w-5" />
              </div>
              <h2 className="mt-4 font-display text-lg font-semibold text-slate-100">
                {items.length === 0
                  ? "Your private cloud vault is empty"
                  : "No files match your filter"}
              </h2>
              <p className="mt-1.5 text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                {items.length === 0
                  ? "Drag and drop images, PDFs, or documents anywhere here. Files compress locally in your browser (up to 70% smaller for images), get summarized by AI, and save privately to your Google Drive appDataFolder."
                  : "Try clearing your search query or switching to All Vault Files."}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {items.length === 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
                    >
                      <UploadCloud className="h-4 w-4" />
                      <span>Compress &amp; Upload First File</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteModalOpen(true)}
                      className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#090B0F] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/5 transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Write AI Note</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedCategory(null);
                      setNavFilter("all");
                    }}
                    className="rounded-lg border border-white/10 bg-[#090B0F] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/5"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            </div>
          ) : viewMode === "table" ? (
            <div className="rounded-xl border border-white/8 bg-[#11151C] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400 bg-[#0D1016]">
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={
                            selectedIds.size === filteredItems.length &&
                            filteredItems.length > 0
                          }
                          onChange={toggleSelectAll}
                          aria-label="Select all visible files"
                          className="rounded border-white/20 bg-[#090B0F] accent-amber-500"
                        />
                      </th>
                      <th className="py-3 px-3">File &amp; AI Summary</th>
                      <th className="py-3 px-3 hidden md:table-cell">Category</th>
                      <th className="py-3 px-3 text-right">Original</th>
                      <th className="py-3 px-3 text-right">Drive Size</th>
                      <th className="py-3 px-3 text-right">Space Saved</th>
                      <th className="py-3 pl-2 pr-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6 text-xs">
                    {filteredItems.map((item) => {
                      const isImg = item.originalMimeType.startsWith("image/");
                      const checked = selectedIds.has(item.id);
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setInspectedItem(item)}
                          className="group hover:bg-white/[0.03] cursor-pointer transition-colors"
                        >
                          <td
                            className="py-3 pl-4 pr-2 align-top"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelectOne(item.id)}
                              aria-label={`Select ${item.originalName}`}
                              className="mt-0.5 rounded border-white/20 bg-[#090B0F] accent-amber-500"
                            />
                          </td>
                          <td className="py-3 px-3 min-w-[220px] max-w-md">
                            <div className="flex items-start gap-2.5">
                              {isImg ? (
                                <ImageIcon className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                              ) : (
                                <FileText className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-slate-100 truncate group-hover:text-amber-300 transition-colors">
                                  {item.originalName}
                                </p>
                                <p className="mt-0.5 text-slate-400 line-clamp-1">
                                  {item.summary}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 hidden md:table-cell text-slate-300 whitespace-nowrap">
                            {item.category}
                            <span className="text-slate-600 mx-1.5">·</span>
                            <span className="font-mono text-[11px] text-slate-500 uppercase">
                              {item.compressionMethod}
                            </span>
                            {item.optimizationStatus === "pending" && (
                              <span className="text-amber-400/80 text-[11px] ml-1.5">
                                · queued to shrink
                              </span>
                            )}
                            {item.optimizationStatus === "optimizing" && (
                              <span className="text-amber-300 text-[11px] ml-1.5">
                                · AI shrinking...
                              </span>
                            )}
                            {item.optimizationStatus === "ready-offline" && (
                              <span className="text-emerald-400/80 text-[11px] ml-1.5">
                                · shrunk offline (syncs online)
                              </span>
                            )}
                            {offlineCachedIds.has(item.id) && (
                              <span className="text-emerald-400/75 text-[11px] ml-1.5">
                                · offline ready
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                            {formatBytes(item.originalSize)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                            {formatBytes(item.compressedSize)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                            {formatBytes(item.savedBytes)} ({item.reductionPercent}%)
                          </td>
                          <td
                            className="py-3 pl-2 pr-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setInspectedItem(item)}
                              className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>Open With</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredItems.map((item) => {
                const isImg = item.originalMimeType.startsWith("image/");
                return (
                  <div
                    key={item.id}
                    onClick={() => setInspectedItem(item)}
                    className="group rounded-xl border border-white/8 bg-[#11151C] p-4 hover:border-amber-500/35 cursor-pointer transition-colors flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          {isImg ? (
                            <ImageIcon className="h-4 w-4 text-amber-400 shrink-0" />
                          ) : (
                            <FileText className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <h3 className="text-sm font-medium text-slate-100 truncate group-hover:text-amber-300 transition-colors">
                            {item.originalName}
                          </h3>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectedItem(item);
                            }}
                            title="Open With"
                            aria-label={`Open ${item.originalName}`}
                            className="rounded-md p-1 text-amber-400 hover:bg-amber-500/15"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              requestDeleteSingle(item);
                            }}
                            aria-label={`Delete ${item.originalName}`}
                            className="rounded-md p-1 text-slate-500 hover:text-red-400 hover:bg-white/5"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                        {item.summary}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-white/6 flex items-center justify-between text-xs gap-2">
                      <span className="text-slate-400 truncate">
                        {item.category} · {item.compressionMethod.toUpperCase()}
                        {item.optimizationStatus === "pending" && (
                          <span className="text-amber-400/80"> · queued to shrink</span>
                        )}
                        {item.optimizationStatus === "optimizing" && (
                          <span className="text-amber-300"> · AI shrinking...</span>
                        )}
                        {item.optimizationStatus === "ready-offline" && (
                          <span className="text-emerald-400/80"> · shrunk offline</span>
                        )}
                        {offlineCachedIds.has(item.id) && (
                          <span className="text-emerald-400/75"> · offline ready</span>
                        )}
                      </span>
                      <span className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
                        −{item.reductionPercent}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Dropzone Quick Footer Strip */}
          {items.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-dashed border-white/10 bg-[#0D1016] px-5 py-4 text-xs text-slate-400">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  Drop additional files anywhere on this page to compress locally and
                  archive in Google Drive appDataFolder.
                </span>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-amber-400 font-medium hover:text-amber-300 whitespace-nowrap shrink-0"
              >
                Browse Files
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <PinSettingsModal
        isOpen={pinModalOpen}
        currentConfig={pinConfig}
        isSaving={isSavingPin}
        onSaveConfig={handleSavePinConfig}
        onDisablePin={handleDisablePin}
        onClose={() => setPinModalOpen(false)}
      />

      <NoteComposerModal
        isOpen={noteModalOpen}
        isSubmitting={isSavingNote}
        onSubmitNote={handleSubmitNote}
        onClose={() => setNoteModalOpen(false)}
      />

      <UploadCompressorModal
        isOpen={compressorOpen}
        initialFiles={stagedFiles}
        onConfirmUpload={processAndUploadEntries}
        onClose={() => {
          setCompressorOpen(false);
          setStagedFiles([]);
        }}
      />

      <FileInspectorModal
        item={inspectedItem}
        accessToken={token}
        uid={user?.uid}
        onFileCached={() => void refreshOfflineCacheIndex(user?.uid)}
        onClose={() => setInspectedItem(null)}
        onRequestDelete={requestDeleteSingle}
        onRequestUpdateMetadata={requestUpdateMeta}
        onRequestDriveToken={ensureDriveToken}
        onAuthError={handleSessionExpired}
      />

      <ConfirmActionModal
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ""}
        description={pendingConfirm?.description || ""}
        affectedItems={pendingConfirm?.affectedItems}
        confirmLabel={pendingConfirm?.confirmLabel}
        isDestructive={pendingConfirm?.isDestructive ?? true}
        isProcessing={isExecutingConfirm}
        onConfirm={() => void executeConfirmedAction()}
        onCancel={() => !isExecutingConfirm && setPendingConfirm(null)}
      />

      <OfflineIndicator />
    </div>
  );
}
