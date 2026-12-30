import React, { useMemo, useState } from "react";
import { FileText, Sparkles, X } from "lucide-react";
import { formatBytes } from "../utils/compressor";

interface NoteComposerModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  onSubmitNote: (title: string, content: string) => Promise<void>;
  onClose: () => void;
}

export const NoteComposerModal: React.FC<NoteComposerModalProps> = ({
  isOpen,
  isSubmitting,
  onSubmitNote,
  onClose,
}) => {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);

  const byteLength = useMemo(() => new Blob([content]).size, [content]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      setError("Enter note content before saving to your vault.");
      return;
    }

    const cleanTitle =
      title.trim() || `Note_${new Date().toISOString().slice(0, 10)}`;

    await onSubmitNote(cleanTitle, trimmedContent);
    setTitle("");
    setContent("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="note-composer-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#11151C] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-400">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="note-composer-title"
                className="font-display text-lg font-semibold text-slate-100"
              >
                New Private Note
              </h2>
              <p className="text-xs text-slate-400">
                GZIP compressed in browser · AI categorized &amp; summarized · Saved to
                Drive appDataFolder
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close note composer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Note Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Q4 Architecture Decisions or Recovery Codes"
              className="w-full rounded-lg border border-white/10 bg-[#090B0F] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-300">
                Note Content (Markdown or Plain Text)
              </label>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                Raw: {formatBytes(byteLength)}
              </span>
            </div>
            <textarea
              rows={10}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write or paste confidential notes, meeting minutes, research excerpts, or structured snippets..."
              className="w-full rounded-lg border border-white/10 bg-[#090B0F] px-3.5 py-3 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none resize-y"
            />
          </div>

          {error && (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-white/8">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span>AI will automatically tag category and summary on save</span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !content.trim()}
                className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors disabled:opacity-50"
              >
                {isSubmitting ? "Compressing & Saving..." : "Compress & Save Note"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
