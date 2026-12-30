import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  type User,
} from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";

export const DRIVE_SCOPES = ["https://www.googleapis.com/auth/drive.appdata"];

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Ensure Firebase Auth session persists across browser restarts and PWA launches
const persistenceReady = setPersistence(auth, browserLocalPersistence).catch(
  (err) => {
    console.warn("Failed to set auth persistence:", err);
  }
);

function createGoogleProvider(emailHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  if (emailHint) {
    provider.setCustomParameters({ login_hint: emailHint });
  }
  return provider;
}

// Strictly in-memory token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let inFlightSignIn: Promise<{ user: User; accessToken: string } | null> | null = null;

export const initAuth = (
  onSignedIn: (user: User, token: string | null) => void,
  onSignedOut: () => void
) => {
  let unsubscribe: (() => void) | null = null;
  let cancelled = false;

  void persistenceReady.then(() => {
    if (cancelled) return;
    unsubscribe = onAuthStateChanged(auth, (user: User | null) => {
      if (user) {
        onSignedIn(user, cachedAccessToken);
      } else {
        cachedAccessToken = null;
        onSignedOut();
      }
    });
  });

  return () => {
    cancelled = true;
    if (unsubscribe) unsubscribe();
  };
};

export const googleSignIn = async (
  emailHint?: string | null
): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  if (inFlightSignIn) {
    return inFlightSignIn;
  }

  inFlightSignIn = (async () => {
    await persistenceReady;
    const provider = createGoogleProvider(emailHint);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Failed to obtain Google Drive access token from sign-in.");
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  })();

  try {
    return await inFlightSignIn;
  } finally {
    inFlightSignIn = null;
  }
};

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const invalidateAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  await auth.signOut();
};
