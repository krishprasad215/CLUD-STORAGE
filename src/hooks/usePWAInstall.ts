import { useCallback, useEffect, useState } from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __deferredPWAInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

function checkIsInIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function checkIsStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() =>
      typeof window !== "undefined"
        ? window.__deferredPWAInstallPrompt ?? null
        : null
    );
  const [isInstalled, setIsInstalled] = useState<boolean>(() =>
    checkIsStandalone()
  );
  const [isInstalling, setIsInstalling] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isInIframe] = useState<boolean>(() => checkIsInIframe());
  const [wantsDirectInstall, setWantsDirectInstall] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("installApp") === "1";
  });

  useEffect(() => {
    setIsInstalled(checkIsStandalone());

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(userAgent) &&
      !(window as unknown as { MSStream?: boolean }).MSStream;
    setIsIOS(isIOSDevice);

    // Sync any prompt captured before React mounted
    if (window.__deferredPWAInstallPrompt) {
      setDeferredPrompt(window.__deferredPWAInstallPrompt);
    }

    const syncEarlyPrompt = () => {
      if (window.__deferredPWAInstallPrompt) {
        setDeferredPrompt(window.__deferredPWAInstallPrompt);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__deferredPWAInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__deferredPWAInstallPrompt = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
      setWantsDirectInstall(false);
    };

    window.addEventListener("aegis-pwa-ready", syncEarlyPrompt);
    window.addEventListener("aegis-pwa-installed", handleAppInstalled);
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("aegis-pwa-ready", syncEarlyPrompt);
      window.removeEventListener("aegis-pwa-installed", handleAppInstalled);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const activePrompt =
      deferredPrompt ?? window.__deferredPWAInstallPrompt ?? null;
    if (!activePrompt) return false;

    setIsInstalling(true);
    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === "accepted") {
        window.__deferredPWAInstallPrompt = null;
        setIsInstalled(true);
        setDeferredPrompt(null);
        setWantsDirectInstall(false);
        return true;
      }
      return false;
    } catch (err) {
      console.warn("PWA install prompt error:", err);
      return false;
    } finally {
      setIsInstalling(false);
    }
  }, [deferredPrompt]);

  const dismissDirectInstallPrompt = useCallback(() => {
    setWantsDirectInstall(false);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("installApp")) {
        url.searchParams.delete("installApp");
        window.history.replaceState({}, "", url.toString());
      }
    } catch {
      // Ignore history error
    }
  }, []);

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isInstalling,
    isIOS,
    isInIframe,
    wantsDirectInstall,
    install,
    dismissDirectInstallPrompt,
  };
}
