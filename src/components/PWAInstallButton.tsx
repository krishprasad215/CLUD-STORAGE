import React, { useEffect, useMemo, useState } from "react";
import { Check, Download, Loader2, ShieldCheck, X } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

interface PWAInstallButtonProps {
  variant?: "header" | "landing" | "sidebar";
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = "header",
  className = "",
}) => {
  const {
    isInstallable,
    isInstalled,
    isInstalling,
    isIOS,
    isInIframe,
    wantsDirectInstall,
    install,
    dismissDirectInstallPrompt,
  } = usePWAInstall();
  const [justInstalled, setJustInstalled] = useState(false);
  const [waitExpired, setWaitExpired] = useState(false);

  const canShareIOS =
    isIOS &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function";

  // Give the Service Worker up to 2.5s to emit beforeinstallprompt when opened via ?installApp=1
  useEffect(() => {
    if (!wantsDirectInstall || isInstallable || isInstalled) return;
    const timer = setTimeout(() => setWaitExpired(true), 2500);
    return () => clearTimeout(timer);
  }, [wantsDirectInstall, isInstallable, isInstalled]);

  const standaloneInstallUrl = useMemo(() => {
    if (typeof window === "undefined") return "/?installApp=1";
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("installApp", "1");
      return url.toString();
    } catch {
      return "/?installApp=1";
    }
  }, []);

  // If already installed on device, show a quiet installed indicator
  if (isInstalled || justInstalled) {
    if (variant === "sidebar") {
      return (
        <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-emerald-400 font-medium">
          <Check className="h-3.5 w-3.5" />
          <span>Installed on Device</span>
        </div>
      );
    }
    if (variant === "landing") {
      return null;
    }
    return (
      <div className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/8 px-2.5 py-1.5 text-xs font-medium text-emerald-300">
        <Check className="h-3 w-3 text-emerald-400" />
        <span>Installed</span>
      </div>
    );
  }

  const handleDirectInstall = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setJustInstalled(true);
        dismissDirectInstallPrompt();
      }
      return;
    }
    if (canShareIOS) {
      try {
        await navigator.share({
          title: "Aegis Cloud Vault",
          url: window.location.origin,
        });
      } catch {
        // User cancelled native share sheet
      }
    }
  };

  // Hide button if browser neither supports native prompt nor is inside an iframe
  if (!isInstallable && !isInIframe && !canShareIOS && !wantsDirectInstall) {
    return null;
  }

  const renderButtonOrLink = () => {
    if (isInIframe && !isInstallable) {
      if (variant === "landing") {
        return (
          <a
            href={standaloneInstallUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-2 rounded-xl border border-white/12 bg-[#11151C] px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-200 hover:border-amber-400/40 hover:bg-white/5 transition-all shadow-sm ${className}`}
          >
            <Download className="h-4 w-4 text-amber-400" />
            <span>Install App</span>
          </a>
        );
      }
      if (variant === "sidebar") {
        return (
          <a
            href={standaloneInstallUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-amber-300 border border-amber-500/20 bg-amber-500/8 hover:bg-amber-500/15 transition-colors whitespace-nowrap ${className}`}
          >
            <Download className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span className="truncate">Install App</span>
          </a>
        );
      }
      return (
        <a
          href={standaloneInstallUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Open standalone window to install Aegis Vault onto your device"
          className={`inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0 ${className}`}
        >
          <Download className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden sm:inline">Install App</span>
          <span className="sm:hidden">Install</span>
        </a>
      );
    }

    if (!isInstallable && !canShareIOS) {
      return null;
    }

    if (variant === "landing") {
      return (
        <button
          type="button"
          disabled={isInstalling}
          onClick={() => void handleDirectInstall()}
          className={`inline-flex items-center gap-2 rounded-xl border border-white/12 bg-[#11151C] px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-200 hover:border-amber-400/40 hover:bg-white/5 active:scale-98 transition-all shadow-sm disabled:opacity-60 ${className}`}
        >
          {isInstalling ? (
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
          ) : (
            <Download className="h-4 w-4 text-amber-400" />
          )}
          <span>{isInstalling ? "Installing..." : "Install App"}</span>
        </button>
      );
    }

    if (variant === "sidebar") {
      return (
        <button
          type="button"
          disabled={isInstalling}
          onClick={() => void handleDirectInstall()}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-amber-300 border border-amber-500/20 bg-amber-500/8 hover:bg-amber-500/15 transition-colors whitespace-nowrap disabled:opacity-60 ${className}`}
        >
          {isInstalling ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400 shrink-0" />
          ) : (
            <Download className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          )}
          <span className="truncate">
            {isInstalling ? "Installing..." : "Install App"}
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        disabled={isInstalling}
        onClick={() => void handleDirectInstall()}
        title="Install Aegis Vault onto your device"
        className={`inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${className}`}
      >
        {isInstalling ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
        ) : (
          <Download className="h-3.5 w-3.5 text-amber-400" />
        )}
        <span className="hidden sm:inline">
          {isInstalling ? "Installing..." : "Install App"}
        </span>
        <span className="sm:hidden">{isInstalling ? "..." : "Install"}</span>
      </button>
    );
  };

  return (
    <>
      {renderButtonOrLink()}

      {/* Direct one-tap install overlay when launched via ?installApp=1 outside iframe */}
      {variant === "header" && wantsDirectInstall && !isInIframe && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install Aegis Cloud Vault"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/12 bg-[#11151C] p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-100">
                    Aegis Cloud Vault
                  </h2>
                  <p className="text-xs text-slate-400">
                    Standalone Device App
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissDirectInstallPrompt}
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInstallable || canShareIOS ? (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={() => void handleDirectInstall()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors disabled:opacity-60"
                >
                  {isInstalling ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>
                    {isInstalling ? "Installing on Device..." : "Install Now"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={dismissDirectInstallPrompt}
                  className="w-full rounded-xl border border-white/10 py-2.5 text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-white/5 transition-colors"
                >
                  Continue in Browser
                </button>
              </div>
            ) : !waitExpired ? (
              <div className="flex items-center justify-center gap-2.5 py-4 text-xs text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                <span>Preparing native app installer...</span>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-400 leading-relaxed">
                  Your browser has not exposed a direct install prompt yet (this happens if the app is already installed or when running behind an authenticated preview URL — use your published/shared app URL in Chrome or Safari to install directly).
                </p>
                <button
                  type="button"
                  onClick={dismissDirectInstallPrompt}
                  className="w-full rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
                >
                  Open Vault
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
