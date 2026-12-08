import { randomBytes } from "node:crypto";

export interface SessionRecord {
  token: string;
  agentId: string;
  mode: "simulator" | "production";
  /** telco for Simulator sessions, ewallet for Live sessions. Each session serves one world only. */
  world: "telco" | "ewallet";
  expiresAt: number;
}

const TTL_MS = 8 * 60 * 60 * 1000;

/** In-memory demo sessions. Cleared when the API restarts. */
export class Sessions {
  private byToken = new Map<string, SessionRecord>();

  create(agentId: string, mode: SessionRecord["mode"], world: SessionRecord["world"] = "telco"): SessionRecord {
    const rec = { token: randomBytes(24).toString("hex"), agentId, mode, world, expiresAt: Date.now() + TTL_MS };
    this.byToken.set(rec.token, rec);
    return rec;
  }

  /** Ends a session. Unknown tokens are ignored. */
  delete(token: string | undefined | null): SessionRecord | undefined {
    if (!token) return undefined;
    const rec = this.byToken.get(token);
    this.byToken.delete(token);
    return rec;
  }

  get(token: string | undefined | null): SessionRecord | undefined {
    if (!token) return undefined;
    const rec = this.byToken.get(token);
    if (!rec) return undefined;
    if (rec.expiresAt < Date.now()) {
      this.byToken.delete(token);
      return undefined;
    }
    return rec;
  }
}

export const SESSION_COOKIE = "airis_session";

/** The caller's session token: Bearer header, then ?token=, then the cookie. */
export function tokenOf(req: { headers: { authorization?: string; cookie?: string }; query?: unknown }): string | undefined {
  const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  return bearer ?? (req.query as { token?: string } | undefined)?.token ?? tokenFromCookie(req.headers.cookie);
}

export function tokenFromCookie(header: string | undefined): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join("="));
  }
  return undefined;
}
