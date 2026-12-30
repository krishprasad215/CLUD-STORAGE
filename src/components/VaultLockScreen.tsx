import React, { useEffect, useState } from "react";
import { Delete, Lock, LogOut, ShieldAlert } from "lucide-react";
import type { PinLockConfig } from "../types/vault";
import { verifyPinAgainstConfig } from "../utils/pinLock";

interface VaultLockScreenProps {
  pinConfig: PinLockConfig;
  userEmail?: string | null;
  onUnlock: () => void;
  onSignOut: () => void;
}

export const VaultLockScreen: React.FC<VaultLockScreenProps> = ({
  pinConfig,
  userEmail,
  onUnlock,
  onSignOut,
}) => {
  const [entered, setEntered] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);
  const [now, setNow] = useState(Date.now());

  const isLockedOut = cooldownUntil > now;
  const remainingSec = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

  useEffect(() => {
    if (!isLockedOut) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [isLockedOut]);

  const handleDigit = (digit: string) => {
    if (isLockedOut) return;
    setErrorMsg(null);
    setEntered((prev) => (prev.length < 6 ? prev + digit : prev));
  };

  const handleBackspace = () => {
    if (isLockedOut) return;
    setErrorMsg(null);
    setEntered((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async (candidatePin = entered) => {
    if (isLockedOut || candidatePin.length < 4) return;
    const ok = await verifyPinAgainstConfig(candidatePin, pinConfig);
    if (ok) {
      setEntered("");
      setAttempts(0);
      setErrorMsg(null);
      onUnlock();
      return;
    }

    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    setEntered("");
    setShake(true);
    setTimeout(() => setShake(false), 400);

    if (nextAttempts >= 5) {
      setCooldownUntil(Date.now() + 15000);
      setAttempts(0);
      setErrorMsg("Too many incorrect attempts. Wait 15 seconds before trying again.");
    } else {
      setErrorMsg(`Incorrect PIN. ${5 - nextAttempts} attempt(s) remaining.`);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= "0" && e.key <= "9") {
        e.preventDefault();
        setErrorMsg(null);
        setEntered((prev) => (prev.length < 6 ? prev + e.key : prev));
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setEntered((prev) => prev.slice(0, -1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#090B0F] px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#11151C] p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold text-slate-100">
            Vault Locked
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {userEmail ? `${userEmail} · ` : ""}Enter your 4–6 digit Secret PIN to unlock
          </p>
        </div>

        <div
          className={`mt-6 flex items-center justify-center gap-3 ${
            shake ? "animate-shake" : ""
          }`}
        >
          {[0, 1, 2, 3, 4, 5].map((idx) => {
            const filled = idx < entered.length;
            return (
              <div
                key={idx}
                className={`h-3.5 w-3.5 rounded-full border transition-all duration-150 ${
                  filled
                    ? "border-amber-400 bg-amber-400 scale-110"
                    : "border-slate-700 bg-transparent"
                }`}
              />
            );
          })}
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-center justify-center gap-2 text-xs text-red-400 text-center">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isLockedOut ? `Locked for ${remainingSec}s` : errorMsg}
            </span>
          </div>
        )}

        <div className="mt-6 grid grid-cols-3 gap-3">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={isLockedOut}
              onClick={() => handleDigit(digit)}
              className="h-12 rounded-xl border border-white/8 bg-[#090B0F] font-mono text-lg font-medium text-slate-100 hover:border-amber-500/40 hover:bg-white/5 active:scale-95 transition-all disabled:opacity-40"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            disabled={isLockedOut}
            onClick={() => setEntered("")}
            className="h-12 rounded-xl border border-white/8 bg-[#090B0F] text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-white/5 transition-colors disabled:opacity-40"
          >
            Clear
          </button>
          <button
            type="button"
            disabled={isLockedOut}
            onClick={() => handleDigit("0")}
            className="h-12 rounded-xl border border-white/8 bg-[#090B0F] font-mono text-lg font-medium text-slate-100 hover:border-amber-500/40 hover:bg-white/5 active:scale-95 transition-all disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            disabled={isLockedOut}
            onClick={handleBackspace}
            aria-label="Delete digit"
            className="h-12 rounded-xl border border-white/8 bg-[#090B0F] flex items-center justify-center text-slate-300 hover:text-slate-100 hover:bg-white/5 transition-colors disabled:opacity-40"
          >
            <Delete className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          disabled={isLockedOut || entered.length < 4}
          onClick={() => void handleSubmit()}
          className="mt-5 w-full rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Unlock Vault
        </button>

        <div className="mt-5 pt-4 border-t border-white/8 flex justify-center">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out of Google account</span>
          </button>
        </div>
      </div>
    </div>
  );
};
