import crypto from "crypto";

const KEY_PREFIX = "sbs_";

/**
 * Menghasilkan API key perangkat baru untuk autentikasi HTTP ESP32.
 * Plaintext key hanya dikembalikan sekali kepada pengguna saat pembuatan / rotasi.
 * Di database hanya disimpan hash SHA-256.
 */
export function generateDeviceApiKey(): {
  plainKey: string;
  keyHash: string;
  keyPrefix: string;
} {
  const randomHex = crypto.randomBytes(24).toString("hex");
  const plainKey = `${KEY_PREFIX}${randomHex}`;
  const keyHash = hashDeviceApiKey(plainKey);
  const keyPrefix = `${plainKey.slice(0, 12)}...`;
  return { plainKey, keyHash, keyPrefix };
}

export function hashDeviceApiKey(plainKey: string): string {
  return crypto.createHash("sha256").update(plainKey).digest("hex");
}

export function verifyDeviceApiKey(plainKey: string, storedHash: string): boolean {
  const computed = hashDeviceApiKey(plainKey);
  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Mengekstrak API key perangkat dari header `x-device-key` atau `Authorization: Bearer ...`.
 */
export function extractDeviceKeyFromRequest(headers: Headers): string | null {
  const direct = headers.get("x-device-key")?.trim();
  if (direct) return direct;

  const auth = headers.get("authorization")?.trim();
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }

  return null;
}
