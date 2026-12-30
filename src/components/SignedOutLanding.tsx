import React, { useState } from "react";
import { ShieldCheck, HardDrive, Lock, Zap } from "lucide-react";
import { PWAInstallButton } from "./PWAInstallButton";

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export const SignedOutLanding: React.FC<SignedOutLandingProps> = ({
  onSignIn,
  isSigningIn,
  notice,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-[#090B0F] text-slate-100 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-6 py-6 flex items-center justify-between gap-8 border-b border-white/6">
        <span className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          Aegis Vault
        </span>
        <div className="hidden sm:flex items-center gap-6 text-sm text-slate-400">
          <span className="whitespace-nowrap shrink-0">Client-Side Compressor</span>
          <span aria-hidden="true" className="text-slate-700">/</span>
          <span className="whitespace-nowrap shrink-0">AI Organizer</span>
          <span aria-hidden="true" className="text-slate-700">/</span>
          <span className="whitespace-nowrap shrink-0">Drive appDataFolder</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton variant="header" />
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isSigningIn ? "Connecting..." : "Connect Drive"}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-8 py-4">
            <div className="space-y-4">
              <p className="text-xs font-medium tracking-wider uppercase text-amber-400/90">
                Private Cloud Vault
              </p>
              <h1
                className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-50 leading-[1.12] max-w-xl"
                style={{ textWrap: "balance" }}
              >
                Compress, organize, and lock your files in your own Google Drive.
              </h1>
              <p className="text-base text-slate-300 leading-relaxed max-w-xl">
                Connect your Google account to unlock isolated cloud storage inside your
                private Google Drive app data folder. Images compress up to 70% in your
                browser before upload, notes and documents are summarized automatically,
                and your workspace stays gated behind a Secret PIN Lock.
              </p>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn}
                className="gsi-material-button"
              >
                <div className="gsi-material-button-state" />
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: "block" }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {isSigningIn ? "Signing in with Google..." : "Sign in with Google"}
                  </span>
                </div>
              </button>

              <div className="flex items-center gap-3 pt-1">
                <PWAInstallButton variant="landing" />
              </div>

              {notice && (
                <p className="text-sm text-amber-300 max-w-md" role="alert">
                  {notice}
                </p>
              )}

              <p className="text-xs text-slate-500">
                Requests isolated access only to Aegis Vault&apos;s private Google Drive
                appDataFolder. Your main Drive files remain untouched.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-white/8">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                  <Zap className="h-4 w-4 text-amber-400" />
                  <span>Turbo Upload Boost</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Multi-threaded 8x parallel streams with pre-warmed Flash Lite AI categorization.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                  <HardDrive className="h-4 w-4 text-amber-400" />
                  <span>Up to 70% Smaller</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Browser-side WebP, JPEG, and GZIP compression runs locally before upload.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                  <Lock className="h-4 w-4 text-amber-400" />
                  <span>Secret PIN Lock</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  SHA-256 salted passcode screen conceals your vault until unlocked.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex">
            <div className="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#11151C] min-h-[340px] lg:h-full">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/vault_obsidian_shield_1798554160508.jpg"
                  alt="Anodized obsidian titanium vault cylinder"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full flex flex-col items-center justify-center bg-gradient-to-br from-[#131822] to-[#090B0F] p-8 text-center">
                  <ShieldCheck className="h-14 w-14 text-amber-400/80 mb-4" />
                  <p className="font-display text-lg font-semibold text-slate-200">
                    Isolated Cloud Vault
                  </p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#090B0F] via-[#090B0F]/35 to-transparent" />
              <div className="absolute bottom-0 inset-x-0 p-6">
                <p className="text-xs font-mono text-amber-300/90">
                  Google Drive · appDataFolder Isolation
                </p>
                <p className="mt-1 text-sm text-slate-200 leading-relaxed">
                  Hidden application storage visible only to this vault on your signed-in
                  Google account.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
