import { useEffect, useRef, useState } from "react";
import { Event } from "@dairis/contracts";
import { getSessionStatus, signInDemo } from "./client";
import { signOut } from "./signOut";
import { getSession, setSession } from "./session";
import { recordEvent } from "./lastCall";

export type StreamState = "connecting" | "open" | "retrying";

/** Every event type in the contract. The API names each SSE frame by type, so each needs its own listener. */
const TYPES = Event.options.map((o) => o.shape.type.value);

/**
 * Subscribes to GET /v1/events?token=<session token>. Frames are parsed with the contract Event schema.
 * On error it closes, signs in again quietly (the API may have restarted) and reconnects with a short back-off.
 */
export function useEventStream(token: string | undefined, agentId: string | undefined, onEvent: (e: Event) => void): StreamState {
  const [state, setState] = useState<StreamState>("connecting");
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!token || !agentId) return;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let failures = 0;
    let current = token;

    const connect = () => {
      if (stopped) return;
      setState(failures ? "retrying" : "connecting");
      source = new EventSource(`/v1/events?token=${encodeURIComponent(current)}&agent=${encodeURIComponent(agentId)}`);
      source.onopen = () => { failures = 0; setState("open"); };
      const onFrame = (m: MessageEvent<string>) => {
        let raw: unknown;
        try { raw = JSON.parse(m.data); } catch { return; }
        const parsed = Event.safeParse(raw);
        if (!parsed.success) return;
        recordEvent(`${parsed.data.type}`);
        handler.current(parsed.data);
      };
      for (const t of TYPES) source.addEventListener(t, onFrame as EventListener);
      source.onerror = () => {
        source?.close();
        if (stopped) return;
        failures += 1;
        setState("retrying");
        timer = setTimeout(async () => {
          if (failures >= 2) {
            const prev = getSession();
            // A Live session is not replaced by a Simulator one. If the API no longer knows it (a restart), the person signs in to Live again.
            if (prev?.mode === "production") {
              const status = await getSessionStatus();
              if (status.ok && !status.data.active) { stopped = true; void signOut(false); return; }
              failures = 1; connect(); return;
            }
            const r = await signInDemo({ mode: "simulator", agentId: prev?.agentId });
            if (r.ok && prev) { setSession(r.data); current = r.data.token; }
          }
          connect();
        }, Math.min(500 * failures, 4000));
      };
    };
    connect();
    return () => { stopped = true; clearTimeout(timer); source?.close(); };
  }, [token, agentId]);

  return state;
}
