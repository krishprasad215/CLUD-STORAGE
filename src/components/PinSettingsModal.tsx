import React, { useState } from "react";
import { KeyRound, Lock, ShieldOff, X } from "lucide-react";
import type { PinLockConfig } from "../types/vault";
import { createPinConfig, verifyPinAgainstConfig } from "../utils/pinLock";

interface PinSettingsModalProps {
  isOpen: boolean;
  currentConfig: PinLockConfig | null;
  isSaving: boolean;
  onSaveConfig: (config: PinLockConfig) => Promise<void>;
  onDisablePin: () => Promise<void>;
  onClose: () => void;
}

export const PinSettingsModal: React.FC<PinSettingsModalProps> = ({
  isOpen,
  currentConfig,
  isSaving,
  onSaveConfig,
  onDisablePin,
  onClose,
}) => {
  const isEnabled = Boolean(currentConfig?.enabled);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(
    currentConfig?.autoLockMinutes ?? 5
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDisable, setConfirmDisable] = useState(false);

  if (!isOpen) return null;

  const handleDigitsOnly = (val: string) => val.replace(/\D/g, "").slice(0, 6);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isEnabled && currentConfig) {
      if (!currentPin) {
        setError("Enter your current Secret PIN to make changes.");
        return;
      }
      const valid = await verifyPinAgainstConfig(currentPin, currentConfig);
      if (!valid) {
        setError("Current Secret PIN is incorrect.");
        return;
      }
    }

    if (newPin.length < 4 || newPin.length > 6) {
      setError("Secret PIN must be 4 to 6 numeric digits.");
      return;
    }

    if (newPin !== confirmPin) {
      setError("PIN confirmation does not match.");
      return;
    }

    const config = await createPinConfig(newPin, autoLockMinutes);
    await onSaveConfig(config);
    setCurrentPin("");
    setNewPin("");
    setConfirmPin("");
    onClose();
  };

  const handleRemovePin = async () => {
    setError(null);
    if (isEnabled && currentConfig) {
      const valid = await verifyPinAgainstConfig(currentPin, currentConfig);
      if (!valid) {
        setError("Enter your current Secret PIN above before disabling PIN Lock.");
        setConfirmDisable(false);
        return;
      }
    }
    await onDisablePin();
    setCurrentPin("");
    setConfirmDisable(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-settings-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#11151C] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="pin-settings-title"
                className="font-display text-lg font-semibold text-slate-100"
              >
                Secret PIN Lock
              </h2>
              <p className="text-xs text-slate-400">
                {isEnabled
                  ? "PIN protection active · Synced privately to Drive appDataFolder"
                  : "Protect your vault behind a 4–6 digit passcode"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PIN settings"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          {isEnabled && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Current Secret PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={currentPin}
                onChange={(e) => setCurrentPin(handleDigitsOnly(e.target.value))}
                placeholder="Enter current PIN"
                className="w-full rounded-lg border border-white/10 bg-[#090B0F] px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {isEnabled ? "New PIN (4–6 digits)" : "Secret PIN (4–6 digits)"}
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => setNewPin(handleDigitsOnly(e.target.value))}
                placeholder="••••"
                className="w-full rounded-lg border border-white/10 bg-[#090B0F] px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirm PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={confirmPin}
                onChange={(e) => setConfirmPin(handleDigitsOnly(e.target.value))}
                placeholder="••••"
                className="w-full rounded-lg border border-white/10 bg-[#090B0F] px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Auto-Lock Inactivity Timeout
            </label>
            <select
              value={autoLockMinutes}
              onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-white/10 bg-[#090B0F] px-3.5 py-2.5 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
            >
              <option value={0}>Manual lock only</option>
              <option value={1}>Lock after 1 minute</option>
              <option value={5}>Lock after 5 minutes</option>
              <option value={15}>Lock after 15 minutes</option>
            </select>
          </div>

          {error && (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-between gap-3">
            {isEnabled ? (
              !confirmDisable ? (
                <button
                  type="button"
                  onClick={() => setConfirmDisable(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 hover:text-red-300 transition-colors"
                >
                  <ShieldOff className="h-3.5 w-3.5" />
                  <span>Disable PIN Lock</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleRemovePin()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600/20 border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-600/30 transition-colors"
                >
                  Confirm Disable PIN
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors disabled:opacity-60"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{isSaving ? "Saving..." : isEnabled ? "Update PIN" : "Enable PIN Lock"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
