import type { Sealed, VaultConfig } from "./types";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const PBKDF2_ITERATIONS = 600_000;
const VAULT_CHECK = "cipher-notes::vault-check::v1";

export function cryptoAvailable(): boolean {
  return typeof crypto !== "undefined" && typeof crypto.subtle !== "undefined";
}

export function toB64(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function seal(key: CryptoKey, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(JSON.stringify(value)),
  );
  return { iv: toB64(iv), ct: toB64(ct) };
}

export async function unseal<T>(key: CryptoKey, sealed: Sealed): Promise<T> {
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(sealed.iv) },
    key,
    fromB64(sealed.ct),
  );
  return JSON.parse(decoder.decode(pt)) as T;
}

export async function createVault(
  passphrase: string,
): Promise<{ config: VaultConfig; key: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const check = await seal(key, VAULT_CHECK);
  return {
    key,
    config: {
      v: 1,
      kdf: "PBKDF2-SHA256",
      cipher: "AES-256-GCM",
      salt: toB64(salt),
      iterations: PBKDF2_ITERATIONS,
      check,
      createdAt: Date.now(),
    },
  };
}

/** Returns the derived key when the passphrase is correct, otherwise null. */
export async function openVault(
  config: VaultConfig,
  passphrase: string,
): Promise<CryptoKey | null> {
  const key = await deriveKey(passphrase, fromB64(config.salt), config.iterations);
  try {
    const check = await unseal<string>(key, config.check);
    return check === VAULT_CHECK ? key : null;
  } catch {
    return null;
  }
}

/** Rough entropy estimate in bits, used only for the strength meter. */
export function estimateEntropy(pass: string): number {
  if (!pass) return 0;
  let pool = 0;
  if (/[a-z]/.test(pass)) pool += 26;
  if (/[A-Z]/.test(pass)) pool += 26;
  if (/[0-9]/.test(pass)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pass)) pool += 33;
  const unique = new Set(pass).size;
  const effectiveLen = Math.min(pass.length, unique * 2);
  return Math.round(effectiveLen * Math.log2(Math.max(pool, 2)));
}
