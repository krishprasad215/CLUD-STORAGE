import React, { useEffect, useRef, useState } from "react";
import { Check, Loader2, SlidersHorizontal, UploadCloud, X, Zap } from "lucide-react";
import type { AIAnalysisResult, CompressionResult } from "../types/vault";
import { analyzeFileWithAI } from "../services/aiAnalyzer";
import {
  compressFilesParallel,
  formatBytes,
  formatSpaceSavedMBGB,
  type CompressionPreset,
} from "../utils/compressor";

export interface StagedFileEntry {
  localId: string;
  originalFile: File;
  compression: CompressionResult;
}

interface UploadCompressorModalProps {
  isOpen: boolean;
  initialFiles: File[];
  onConfirmUpload: (
    entries: StagedFileEntry[],
    preset: CompressionPreset,
    preAnalyzedMap?: Map<string, Promise<AIAnalysisResult>>
  ) => Promise<void>;
  onClose: () => void;
}

export const UploadCompressorModal: React.FC<UploadCompressorModalProps> = ({
  isOpen,
  initialFiles,
  onConfirmUpload,
  onClose,
}) => {
  const [preset, setPreset] = useState<CompressionPreset>("smart");
  const [entries, setEntries] = useState<StagedFileEntry[]>([]);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [compareEntryId, setCompareEntryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preAnalysisRef = useRef<Map<string, Promise<AIAnalysisResult>>>(new Map());

  useEffect(() => {
    if (!isOpen || initialFiles.length === 0) {
      setEntries([]);
      setCompareEntryId(null);
      preAnalysisRef.current = new Map();
      return;
    }

    let cancelled = false;
    const prevUrls: string[] = [];

    const runCompression = async () => {
      setIsCompressing(true);
      setError(null);
      preAnalysisRef.current = new Map();
      try {
        // Multi-threaded compression across all available CPU cores
        const results = await compressFilesParallel(initialFiles, preset);
        const nextEntries: StagedFileEntry[] = results.map((result, idx) => {
          if (result.previewBeforeUrl) prevUrls.push(result.previewBeforeUrl);
          if (result.previewAfterUrl) prevUrls.push(result.previewAfterUrl);
          return {
            localId: crypto.randomUUID(),
            originalFile: initialFiles[idx],
            compression: result,
          };
        });

        if (!cancelled) {
          // Pre-warm AI categorization in background immediately while user previews savings
          const nextMap = new Map<string, Promise<AIAnalysisResult>>();
          for (const entry of nextEntries) {
            nextMap.set(entry.localId, analyzeFileWithAI(entry.compression));
          }
          preAnalysisRef.current = nextMap;

          setEntries(nextEntries);
          const firstImage = nextEntries.find(
            (e) => e.compression.previewBeforeUrl && e.compression.previewAfterUrl
          );
          setCompareEntryId(firstImage ? firstImage.localId : null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to compress selected files."
          );
        }
      } finally {
        if (!cancelled) setIsCompressing(false);
      }
    };

    void runCompression();

    return () => {
      cancelled = true;
      for (const url of prevUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [isOpen, initialFiles, preset]);

  if (!isOpen) return null;

  const totalOrig = entries.reduce((acc, e) => acc + e.compression.originalSize, 0);
  const totalComp = entries.reduce((acc, e) => acc + e.compression.compressedSize, 0);
  const totalSaved = Math.max(0, totalOrig - totalComp);
  const totalPct =
    totalOrig > 0 ? Math.round((totalSaved / totalOrig) * 1000) / 10 : 0;

  const activeCompare = entries.find((e) => e.localId === compareEntryId);

  const handleUpload = () => {
    if (entries.length === 0 || isCompressing) return;
    setIsUploading(true);
    void onConfirmUpload(entries, preset, preAnalysisRef.current);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compressor-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-white/10 bg-[#11151C] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-5 border-b border-white/8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-400">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="compressor-modal-title"
                className="font-display text-lg font-semibold text-slate-100"
              >
                Client-Side Compression Studio
              </h2>
              <p className="text-xs text-slate-400">
                Files are optimized locally in your browser before uploading to Google Drive
                appDataFolder
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            aria-label="Close compressor studio"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Preset selector + Total savings summary */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/8">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090B0F] border border-white/8 self-start">
              {(
                [
                  { id: "smart", label: "Smart (~70% Target)" },
                  { id: "balanced", label: "Maximum Savings" },
                  { id: "high-detail", label: "High Detail" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isCompressing || isUploading}
                  onClick={() => setPreset(opt.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    preset === opt.id
                      ? "bg-amber-500 text-slate-950 font-semibold"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-6 text-right">
              <div>
                <p className="text-xs text-slate-500">Original</p>
                <p className="font-mono text-sm text-slate-300 tabular-nums">
                  {formatBytes(totalOrig)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Compressed</p>
                <p className="font-mono text-sm text-slate-100 tabular-nums">
                  {formatBytes(totalComp)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Space Saved</p>
                <p className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                  {formatSpaceSavedMBGB(totalSaved)} ({totalPct}%)
                </p>
              </div>
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          )}

          {isCompressing ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
              <span>Compressing files locally without losing visible quality...</span>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Side-by-side quality comparison for selected image */}
              {activeCompare &&
                activeCompare.compression.previewBeforeUrl &&
                activeCompare.compression.previewAfterUrl && (
                  <div className="rounded-xl border border-white/8 bg-[#090B0F] p-4">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-medium text-slate-300 truncate">
                        Visual Quality Check · {activeCompare.originalFile.name}
                      </p>
                      <span className="font-mono text-xs text-emerald-400 tabular-nums">
                        Saved {formatBytes(activeCompare.compression.savedBytes)} (
                        {activeCompare.compression.reductionPercent}%)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>Original</span>
                          <span className="font-mono tabular-nums">
                            {formatBytes(activeCompare.compression.originalSize)}
                          </span>
                        </div>
                        <div className="h-44 rounded-lg border border-white/8 bg-[#06080B] overflow-hidden flex items-center justify-center">
                          <img
                            src={activeCompare.compression.previewBeforeUrl}
                            alt="Original uncompressed"
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-slate-300">
                          <span>
                            Compressed ({activeCompare.compression.method.toUpperCase()})
                          </span>
                          <span className="font-mono text-emerald-400 tabular-nums">
                            {formatBytes(activeCompare.compression.compressedSize)}
                          </span>
                        </div>
                        <div className="h-44 rounded-lg border border-amber-500/25 bg-[#06080B] overflow-hidden flex items-center justify-center">
                          <img
                            src={activeCompare.compression.previewAfterUrl}
                            alt="Compressed output"
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

              {/* Staged File List */}
              <div className="divide-y divide-white/8 rounded-xl border border-white/8 bg-[#090B0F]">
                {entries.map((entry) => {
                  const { compression } = entry;
                  const hasImagePreview = Boolean(compression.previewAfterUrl);
                  const isActiveCompare = entry.localId === compareEntryId;
                  return (
                    <div
                      key={entry.localId}
                      className="flex items-center justify-between gap-4 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-100 truncate">
                          {entry.originalFile.name}
                        </p>
                        <p className="mt-0.5 text-slate-400 font-mono tabular-nums">
                          {compression.method.toUpperCase()} ·{" "}
                          {formatBytes(compression.originalSize)} →{" "}
                          {formatBytes(compression.compressedSize)}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                          −{formatBytes(compression.savedBytes)} ({compression.reductionPercent}%)
                        </span>
                        {hasImagePreview && (
                          <button
                            type="button"
                            onClick={() => setCompareEntryId(entry.localId)}
                            className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                              isActiveCompare
                                ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                                : "border border-white/10 text-slate-300 hover:bg-white/5"
                            }`}
                          >
                            {isActiveCompare ? "Inspecting" : "Compare"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-t border-white/8 bg-[#0D1016]">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/12 border border-amber-500/25 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
              <Zap className="h-3 w-3 text-amber-400" />
              <span>8x Turbo Upload Boost Active</span>
            </span>
            <span className="hidden sm:inline text-slate-600">·</span>
            <span className="hidden sm:inline">
              8-stream parallel pipeline &amp; pre-warmed AI categorization
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isUploading}
              className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleUpload()}
              disabled={isCompressing || isUploading || entries.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors disabled:opacity-50"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : entries.length > 0 ? (
                <UploadCloud className="h-3.5 w-3.5" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>
                {isUploading
                  ? "Uploading to Vault..."
                  : `Save ${entries.length} Compressed File${entries.length === 1 ? "" : "s"}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
