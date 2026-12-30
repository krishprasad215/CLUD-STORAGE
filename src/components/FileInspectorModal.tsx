import React, { useEffect, useState } from "react";
import {
  Download,
  Edit3,
  ExternalLink,
  FileAudio,
  FileText,
  FileVideo,
  Image as ImageIcon,
  Loader2,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { VAULT_CATEGORIES, type VaultItem } from "../types/vault";
import { formatBytes, isTextLikeFile } from "../utils/compressor";
import { downloadAndDecompressVaultItem } from "../services/driveVault";
import { getOfflineFile, saveOfflineFile } from "../utils/offlineFileCache";

interface FileInspectorModalProps {
  item: VaultItem | null;
  accessToken: string | null;
  uid?: string | null;
  onFileCached?: () => void;
  onClose: () => void;
  onRequestDelete: (item: VaultItem) => void;
  onRequestUpdateMetadata: (
    item: VaultItem,
    updates: { category: string; summary: string; keywords: string[] }
  ) => void;
  onRequestDriveToken: () => Promise<string | null>;
  onAuthError: () => void;
}

type PreviewKind = "image" | "pdf" | "video" | "audio" | "text" | "other";

function inferMimeFromName(fileName: string, fallback: string): string {
  if (fallback && fallback !== "application/octet-stream") return fallback;
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".mkv")) return "video/x-matroska";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".txt") || lower.endsWith(".log")) return "text/plain";
  if (lower.endsWith(".md")) return "text/markdown";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
  if (lower.endsWith(".doc")) return "application/msword";
  if (lower.endsWith(".docx"))
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".xls")) return "application/vnd.ms-excel";
  if (lower.endsWith(".xlsx"))
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (lower.endsWith(".ppt")) return "application/vnd.ms-powerpoint";
  if (lower.endsWith(".pptx"))
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  if (lower.endsWith(".zip")) return "application/zip";
  return fallback || "application/octet-stream";
}

function getPreviewKind(item: VaultItem): PreviewKind {
  const mime = inferMimeFromName(item.originalName, item.originalMimeType).toLowerCase();
  const driveMime = (item.driveMimeType || "").toLowerCase();
  const lower = item.originalName.toLowerCase();

  if (mime.startsWith("image/") || driveMime.startsWith("image/")) return "image";
  if (mime === "application/pdf" || lower.endsWith(".pdf")) return "pdf";
  if (mime.startsWith("video/") || /\.(mp4|webm|mov|mkv|avi)$/.test(lower))
    return "video";
  if (mime.startsWith("audio/") || /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(lower))
    return "audio";
  if (item.isNote || isTextLikeFile(item.originalName, mime)) return "text";
  return "other";
}

function getDownloadFileName(item: VaultItem): string {
  return item.compressionMethod === "webp" || item.compressionMethod === "jpeg"
    ? item.name
    : item.originalName;
}

export const FileInspectorModal: React.FC<FileInspectorModalProps> = ({
  item,
  accessToken,
  uid,
  onFileCached,
  onClose,
  onRequestDelete,
  onRequestUpdateMetadata,
  onRequestDriveToken,
  onAuthError,
}) => {
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [isLoadedFromOffline, setIsLoadedFromOffline] = useState(false);
  const [busyAction, setBusyAction] = useState<
    null | "share" | "tab" | "download"
  >(null);

  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editCategory, setEditCategory] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editKeywords, setEditKeywords] = useState("");

  useEffect(() => {
    if (!item) {
      setPreviewUrl(null);
      setPreviewText(null);
      setPreviewError(null);
      setActionNotice(null);
      setIsEditingMeta(false);
      return;
    }

    setEditCategory(item.category);
    setEditSummary(item.summary);
    setEditKeywords(item.keywords.join(", "));
    setIsEditingMeta(false);
    setActionNotice(null);

    const kind = getPreviewKind(item);
    if (kind === "other") {
      setPreviewUrl(null);
      setPreviewText(null);
      setIsLoadedFromOffline(false);
      setLoadingPreview(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    const loadPreview = async () => {
      setLoadingPreview(true);
      setPreviewError(null);
      setIsLoadedFromOffline(false);
      try {
        const cached = await getOfflineFile(item.id);
        if (cancelled) return;
        let blob: Blob | null = cached?.blob ?? null;

        if (blob) {
          setIsLoadedFromOffline(true);
        } else {
          if (!accessToken) {
            setPreviewUrl(null);
            setPreviewText(null);
            setLoadingPreview(false);
            return;
          }
          blob = await downloadAndDecompressVaultItem(accessToken, item);
          if (cancelled) return;
          if (uid) {
            const targetName = getDownloadFileName(item);
            const targetMime = inferMimeFromName(
              targetName,
              item.originalMimeType || blob.type
            );
            void saveOfflineFile({
              fileId: item.id,
              uid,
              blob,
              fileName: targetName,
              mimeType: targetMime,
              size: blob.size,
              savedAt: Date.now(),
            }).then(() => onFileCached?.());
          }
        }

        const effectiveMime = inferMimeFromName(
          getDownloadFileName(item),
          item.originalMimeType || blob.type
        );
        const typedBlob =
          blob.type === effectiveMime
            ? blob
            : new Blob([blob], { type: effectiveMime });

        if (kind === "text") {
          const text = await typedBlob.text();
          if (cancelled) return;
          setPreviewText(text.slice(0, 60000));
          setPreviewUrl(null);
        } else {
          objectUrl = URL.createObjectURL(typedBlob);
          setPreviewUrl(objectUrl);
          setPreviewText(null);
        }
      } catch (err: unknown) {
        if (cancelled) return;
        if (err instanceof Error && err.name === "DriveAuthError") {
          onAuthError();
          return;
        }
        setPreviewError(
          err instanceof Error ? err.message : "Failed to load preview from Drive."
        );
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    };

    void loadPreview();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item, accessToken, uid, onFileCached, onAuthError]);

  if (!item) return null;

  const ensureFileBlob = async (): Promise<{
    blob: Blob;
    fileName: string;
    mimeType: string;
  } | null> => {
    const fileName = getDownloadFileName(item);
    const cached = await getOfflineFile(item.id);
    let rawBlob: Blob | null = cached?.blob ?? null;

    if (!rawBlob) {
      const activeToken = accessToken || (await onRequestDriveToken());
      if (!activeToken) return null;
      rawBlob = await downloadAndDecompressVaultItem(activeToken, item);
      const mimeType = inferMimeFromName(fileName, item.originalMimeType || rawBlob.type);
      if (uid) {
        void saveOfflineFile({
          fileId: item.id,
          uid,
          blob: rawBlob,
          fileName,
          mimeType,
          size: rawBlob.size,
          savedAt: Date.now(),
        }).then(() => onFileCached?.());
      }
    }

    const mimeType = inferMimeFromName(fileName, item.originalMimeType || rawBlob.type);
    const blob =
      rawBlob.type === mimeType ? rawBlob : new Blob([rawBlob], { type: mimeType });
    return { blob, fileName, mimeType };
  };

  const triggerDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleOpenWithApp = async () => {
    setBusyAction("share");
    setPreviewError(null);
    setActionNotice(null);
    try {
      const data = await ensureFileBlob();
      if (!data) return;

      const fileObj = new File([data.blob], data.fileName, {
        type: data.mimeType,
      });

      const canShareFiles =
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        (typeof navigator.canShare !== "function" ||
          navigator.canShare({ files: [fileObj] }));

      if (canShareFiles) {
        try {
          await navigator.share({
            files: [fileObj],
            title: data.fileName,
          });
          setActionNotice("Opened system Open With / Share sheet.");
          return;
        } catch (shareErr: unknown) {
          if (shareErr instanceof Error && shareErr.name === "AbortError") {
            return;
          }
          // Fall through to open in tab / download fallback
        }
      }

      // Desktop browser fallback: open directly in a new tab if browser can view it, else download
      const kind = getPreviewKind(item);
      if (kind !== "other") {
        const url = URL.createObjectURL(data.blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        setActionNotice(
          "Is browser me direct app chooser available nahi hai — file new tab me khol di gayi hai."
        );
      } else {
        triggerDownload(data.blob, data.fileName);
        setActionNotice(
          "File save ho gayi hai — download notification ya folder se click karke kisi bhi app me kholen."
        );
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "DriveAuthError") {
        onAuthError();
        return;
      }
      setPreviewError(err instanceof Error ? err.message : "Could not open file.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenInNewTab = async () => {
    setBusyAction("tab");
    setPreviewError(null);
    setActionNotice(null);
    try {
      const data = await ensureFileBlob();
      if (!data) return;

      const url = URL.createObjectURL(data.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setActionNotice("File new browser tab me open ki gayi hai.");
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "DriveAuthError") {
        onAuthError();
        return;
      }
      setPreviewError(
        err instanceof Error ? err.message : "Could not open file in tab."
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = async () => {
    setBusyAction("download");
    setPreviewError(null);
    setActionNotice(null);
    try {
      const data = await ensureFileBlob();
      if (!data) return;
      triggerDownload(data.blob, data.fileName);
      setActionNotice(
        "File downloaded — ab ispar click karke apni pasand ki app me open kar sakte hain."
      );
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "DriveAuthError") {
        onAuthError();
        return;
      }
      setPreviewError(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveMeta = () => {
    const keywords = editKeywords
      .split(",")
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 4);
    onRequestUpdateMetadata(item, {
      category: editCategory || "Documents",
      summary: editSummary.trim() || item.summary,
      keywords,
    });
  };

  const previewKind = getPreviewKind(item);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-title"
    >
      <div className="w-full max-w-xl h-full bg-[#11151C] border-l border-white/10 flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-white/8">
          <div className="min-w-0 flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#090B0F] text-amber-400">
              {previewKind === "image" ? (
                <ImageIcon className="h-4 w-4" />
              ) : previewKind === "video" ? (
                <FileVideo className="h-4 w-4" />
              ) : previewKind === "audio" ? (
                <FileAudio className="h-4 w-4" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="inspector-title"
                className="font-display text-base font-semibold text-slate-100 truncate"
              >
                {item.originalName}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                {item.category} · {item.compressionMethod.toUpperCase()} ·{" "}
                {new Date(item.modifiedTime).toLocaleDateString()}
                {isLoadedFromOffline && (
                  <span className="text-emerald-400"> · offline ready</span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close file inspector"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Instant Open With Action Strip */}
        <div className="px-6 py-3 border-b border-white/8 bg-[#0D1016] flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleOpenWithApp()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {busyAction === "share" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
            <span>Open With App</span>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenInNewTab()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#11151C] px-3 py-2 text-xs font-medium text-slate-100 hover:border-amber-500/40 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {busyAction === "tab" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ExternalLink className="h-3.5 w-3.5" />
            )}
            <span>Open in Tab</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#11151C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {busyAction === "download" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Save &amp; Open</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {actionNotice && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              {actionNotice}
            </div>
          )}

          {/* Rich Preview Area */}
          <div className="rounded-xl border border-white/8 bg-[#090B0F] overflow-hidden">
            {loadingPreview ? (
              <div className="h-56 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
                <span>Opening file preview...</span>
              </div>
            ) : previewError ? (
              <div className="p-6 text-xs text-red-400">{previewError}</div>
            ) : previewKind === "image" && previewUrl ? (
              <div className="p-3 flex items-center justify-center bg-[#07090C]">
                <img
                  src={previewUrl}
                  alt={item.originalName}
                  referrerPolicy="no-referrer"
                  className="max-h-80 w-auto rounded-lg object-contain"
                />
              </div>
            ) : previewKind === "pdf" && previewUrl ? (
              <iframe
                src={previewUrl}
                title={item.originalName}
                className="w-full h-96 bg-white"
              />
            ) : previewKind === "video" && previewUrl ? (
              <div className="p-2 bg-black flex items-center justify-center">
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  className="w-full max-h-80 rounded-lg"
                />
              </div>
            ) : previewKind === "audio" && previewUrl ? (
              <div className="p-6 flex flex-col items-center gap-4">
                <FileAudio className="h-10 w-10 text-amber-400" />
                <audio src={previewUrl} controls className="w-full" />
              </div>
            ) : previewKind === "text" && previewText !== null ? (
              <pre className="max-h-80 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                {previewText}
              </pre>
            ) : !accessToken && previewKind !== "other" ? (
              <div className="p-8 flex flex-col items-center justify-center text-center gap-3">
                <p className="text-xs text-slate-400 max-w-xs">
                  File offline cache me nahi hai. Drive se open karne ke liye reconnect karein.
                </p>
                <button
                  type="button"
                  onClick={() => void onRequestDriveToken()}
                  className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
                >
                  Load &amp; Open from Drive
                </button>
              </div>
            ) : (
              <div className="p-8 flex flex-col items-center justify-center text-center gap-3">
                <FileText className="h-9 w-9 text-amber-400/90" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-200">
                    Open With Your App
                  </p>
                  <p className="text-xs text-slate-400 max-w-xs">
                    {item.originalName} ({inferMimeFromName(item.originalName, item.originalMimeType)}) ko upar diye gaye{" "}
                    <strong className="text-slate-200">Open With App</strong> ya{" "}
                    <strong className="text-slate-200">Save &amp; Open</strong> button se turant kisi bhi installed app me kholen.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Compression Breakdown */}
          <div>
            <h3 className="text-xs font-medium text-slate-400 mb-3">
              Compression Efficiency
            </h3>
            <div className="grid grid-cols-3 gap-3 border-y border-white/8 py-3.5">
              <div>
                <p className="text-xs text-slate-500">Original Size</p>
                <p className="mt-1 font-mono text-sm font-medium text-slate-200 tabular-nums">
                  {formatBytes(item.originalSize)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Stored in Drive</p>
                <p className="mt-1 font-mono text-sm font-medium text-slate-200 tabular-nums">
                  {formatBytes(item.compressedSize)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Space Saved</p>
                <p className="mt-1 font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                  {formatBytes(item.savedBytes)} ({item.reductionPercent}%)
                </p>
              </div>
            </div>
          </div>

          {/* AI Summary & Categorization */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-slate-400">
                AI Categorization &amp; Summary
              </h3>
              {!isEditingMeta && (
                <button
                  type="button"
                  onClick={() => setIsEditingMeta(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit Details</span>
                </button>
              )}
            </div>

            {!isEditingMeta ? (
              <div className="space-y-3">
                <p className="text-sm leading-relaxed text-slate-200">
                  {item.summary}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="font-medium text-slate-200">{item.category}</span>
                  {item.keywords.map((kw, i) => (
                    <React.Fragment key={`${kw}-${i}`}>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span>{kw}</span>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#090B0F] p-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Category
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    {VAULT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Summary
                  </label>
                  <textarea
                    rows={3}
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={editKeywords}
                    onChange={(e) => setEditKeywords(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#11151C] px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsEditingMeta(false)}
                    className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveMeta}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-white/8 bg-[#0D1016]">
          <button
            type="button"
            onClick={() => onRequestDelete(item)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {busyAction === "download" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>
              {busyAction === "download" ? "Preparing..." : "Download Original"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
