import React from "react";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmActionModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  affectedItems?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  isDestructive?: boolean;
  isProcessing?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  isOpen,
  title,
  description,
  affectedItems = [],
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  isDestructive = true,
  isProcessing = false,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#11151C] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                isDestructive
                  ? "border-red-500/25 bg-red-500/10 text-red-400"
                  : "border-amber-500/25 bg-amber-500/10 text-amber-400"
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h2
              id="confirm-modal-title"
              className="text-lg font-semibold text-slate-100 font-display"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isProcessing}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-300">{description}</p>

        {affectedItems.length > 0 && (
          <div className="mt-4 max-h-36 overflow-y-auto rounded-lg border border-white/8 bg-[#090B0F] p-3">
            <ul className="space-y-1.5 text-xs text-slate-300 font-mono">
              {affectedItems.slice(0, 8).map((item, idx) => (
                <li key={`${item}-${idx}`} className="truncate">
                  {item}
                </li>
              ))}
              {affectedItems.length > 8 && (
                <li className="text-slate-500">
                  + {affectedItems.length - 8} more item(s)
                </li>
              )}
            </ul>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isProcessing}
            className="rounded-lg border border-white/10 bg-transparent px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 transition-colors whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isProcessing}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              isDestructive
                ? "bg-red-600 text-white hover:bg-red-500"
                : "bg-amber-500 text-slate-950 hover:bg-amber-400"
            }`}
          >
            {isProcessing ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
