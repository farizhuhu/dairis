import { useSyncExternalStore } from "react";

/** The signed-in demo session. The token also authorises the event stream (?token=); the API sets an HttpOnly cookie too. */
export type StoredSession = { token: string; agentId: string; agentName: string; mode: "simulator" | "production"; /** Live sessions serve the e-wallet world. */ world?: "telco" | "ewallet"; expiresAt: string; role?: string; team?: string; permissions?: string[] };

const KEY = "airis.session";
const listeners = new Set<() => void>();
let cached: StoredSession | null | undefined;

function read(): StoredSession | null {
  if (cached !== undefined) return cached;
  try {
    const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(KEY);
    cached = raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    cached = null;
  }
  return cached;
}

export const getSession = (): StoredSession | null => read();

export function setSession(s: StoredSession | null) {
  cached = s;
  try {
    if (typeof sessionStorage !== "undefined") {
      if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
      else sessionStorage.removeItem(KEY);
    }
  } catch {
    /* storage unavailable: keep in memory only */
  }
  listeners.forEach((l) => l());
}

export function useSession(): StoredSession | null {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, read, read);
}
