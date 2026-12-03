// Provably fair maths. Must stay identical to public.compute_crash_point in the database.
const E = 2n ** 52n;
export const HOUSE_EDGE_PERCENT = 3;
export const MAX_CRASH = 100000;

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(message)));
}

/** Crash point from the first 52 bits of HMAC-SHA256(serverSeed, "clientSeed:nonce"). */
export function crashPointFromHex(hex: string): number {
  const h = BigInt("0x" + hex.slice(0, 13));
  const q = (BigInt(100 - HOUSE_EDGE_PERCENT) * E) / (E - h);
  return Math.max(1, Math.min(Number(q) / 100, MAX_CRASH));
}

export async function computeCrashPoint(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
): Promise<number> {
  return crashPointFromHex(await hmacSha256Hex(serverSeed, `${clientSeed}:${nonce}`));
}
