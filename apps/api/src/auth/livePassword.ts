import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** Live sign-in password hashes: scrypt$<saltHex>$<hashHex> (N 16384, r 8, p 1, key length 32, salt 16 bytes). scripts/live-setup.mjs writes the same format. */
const PARAMS = { N: 16384, r: 8, p: 1 } as const;
const KEYLEN = 32;

export function hashPassword(password: string, salt: Buffer = randomBytes(16)): string {
  return `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, KEYLEN, PARAMS).toString("hex")}`;
}

/**
 * True when the password matches the stored hash. A malformed hash never matches. The comparison is constant time.
 * Also accepts scrypt:<saltHex>:<hashHex>, for hosts (Dokploy, Docker Compose) that read `$` in an env value as a variable.
 */
export function verifyPassword(password: string, stored: string | undefined): boolean {
  const [scheme, saltHex, hashHex] = (stored ?? "").split(/[$:]/);
  if (scheme !== "scrypt" || !/^[0-9a-f]+$/i.test(saltHex ?? "") || !/^[0-9a-f]+$/i.test(hashHex ?? "")) return false;
  const want = Buffer.from(hashHex, "hex");
  if (want.length !== KEYLEN) return false;
  const got = scryptSync(password, Buffer.from(saltHex, "hex"), KEYLEN, PARAMS);
  return timingSafeEqual(got, want);
}

/** Constant-time string equality (compares digests, so the lengths never leak). */
export function sameText(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}
