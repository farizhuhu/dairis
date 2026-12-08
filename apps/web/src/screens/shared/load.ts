import type { ApiResult } from "../../api/client";

export type Loadable<T> = { state: "idle" | "loading" | "ready" | "unavailable" | "error"; data: T | null; error?: string };
export const idle = <T,>(): Loadable<T> => ({ state: "idle", data: null });

/** Turns an API result into a Loadable, keeping the previous data on a failed refresh. */
export function settle<T>(r: ApiResult<T>, prev: Loadable<T>): Loadable<T> {
  if (r.ok) return { state: "ready", data: r.data };
  return r.unavailable ? { state: "unavailable", data: null } : { state: "error", data: prev.data, error: r.error };
}

const KL = "Asia/Kuala_Lumpur";
const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: KL });
/** Display only: "9:32 am" (12-hour, lower-case, no leading zero, Kuala Lumpur time). Empty when the time cannot be read. */
export function timeLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(TIME.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute} ${String(p.dayPeriod).toLowerCase()}`;
}
const TIME_SEC = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZone: KL });
/** Display only: "9:32:05 am", Kuala Lumpur time, for the Audit Trail. Empty when the time cannot be read. */
export function timeLabelSeconds(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(TIME_SEC.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}:${p.second} ${String(p.dayPeriod).toLowerCase()}`;
}
/** Display only: "7 Dec, 10:20 am". The time itself comes from the API. */
export function whenLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: KL });
  return `${date}, ${timeLabel(iso)}`;
}
