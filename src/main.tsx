import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App.tsx";
import "./index.css";

if (import.meta.env.DEV) {
  if ("caches" in window) {
    void caches.delete("app-shell-cache");
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .register("/dev-sw.js?dev-sw", { scope: "/", updateViaCache: "none" })
      .then((reg) => reg.update().catch(() => undefined))
      .catch(() => {
        // Ignore dev SW error when offline or unsupported
      });
  }
} else {
  registerSW({ immediate: true });
}

createRoot(document.getElementById("root")!).render(<App />);
