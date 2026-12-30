import type { PinLockConfig } from "../types/vault";

const LOCAL_PIN_KEY_PREFIX = "aegis_vault_pin_";

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateSaltHex(length = 16): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bufferToHex(bytes.buffer);
}

export async function hashPinWithSalt(pin: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bufferToHex(digest);
}

export async function createPinConfig(
  pin: string,
  autoLockMinutes = 5
): Promise<PinLockConfig> {
  const salt = generateSaltHex();
  const hash = await hashPinWithSalt(pin, salt);
  return {
    enabled: true,
    salt,
    hash,
    autoLockMinutes,
    updatedAt: new Date().toISOString(),
  };
}

export async function verifyPinAgainstConfig(
  pin: string,
  config: PinLockConfig
): Promise<boolean> {
  if (!config.enabled || !config.salt || !config.hash) return true;
  const candidate = await hashPinWithSalt(pin, config.salt);
  return candidate === config.hash;
}

export function getCachedPinConfig(uid: string): PinLockConfig | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_PIN_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PinLockConfig;
    if (typeof parsed.enabled === "boolean" && typeof parsed.hash === "string") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function setCachedPinConfig(uid: string, config: PinLockConfig | null): void {
  try {
    if (!config || !config.enabled) {
      localStorage.removeItem(`${LOCAL_PIN_KEY_PREFIX}${uid}`);
    } else {
      localStorage.setItem(`${LOCAL_PIN_KEY_PREFIX}${uid}`, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota issues
  }
}
