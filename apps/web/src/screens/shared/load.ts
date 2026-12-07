import type { ApiResult } from "../../api/client";

export type Loadable<T> = { state: "idle" | "loading" | "ready" | "unavailable" | "error"; data: T | null; error?: string };
export const idle = <T,>(): Loadable<T> => ({ state: "idle", data: null });

/** Turns an API result into a Loadable, keeping the previous data on a failed refresh. */
export function settle<T>(r: ApiResult<T>, prev: Loadable<T>): Loadable<T> {
  if (r.ok) return { state: "ready", data: r.data };
  return r.unavailable ? { state: "unavailable", data: null } : { state: "error", data: prev.data, error: r.error };
}

const KL = "Asia/Kuala_Lumpur";
/** Display only: "7 Dec, 10:20 am". The time itself comes from the API. */
export function whenLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: KL });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: KL }).toLowerCase();
  return `${date}, ${time}`;
}
