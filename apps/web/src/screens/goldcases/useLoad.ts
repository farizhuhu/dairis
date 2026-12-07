import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiResult } from "../../api/client";

export type Load<T> = { state: "loading" | "ready" | "error"; data: T | null; error?: string; unavailable?: boolean; reload: () => void };

/** Fetches once per `key`, keeps the old data while reloading, and exposes reload for event-driven refreshes. */
export function useLoad<T>(fetcher: () => Promise<ApiResult<T>>, key: string, refreshOn = 0): Load<T> {
  const [s, setS] = useState<{ state: "loading" | "ready" | "error"; data: T | null; error?: string; unavailable?: boolean }>({ state: "loading", data: null });
  const fn = useRef(fetcher);
  fn.current = fetcher;
  const seq = useRef(0);
  const run = useCallback(() => {
    const n = ++seq.current;
    void fn.current().then((r) => {
      if (n !== seq.current) return;
      if (r.ok) setS({ state: "ready", data: r.data });
      else setS((p) => ({ state: "error", data: r.unavailable ? null : p.data, error: r.error, unavailable: r.unavailable }));
    });
  }, []);
  useEffect(() => { setS({ state: "loading", data: null }); run(); }, [key, run]);
  useEffect(() => { if (refreshOn) run(); }, [refreshOn, run]);
  return { ...s, reload: run };
}
