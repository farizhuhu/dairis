/** Display helpers for the held reply. The API sends dueAt and the text; these only format them. No rules live here. */
import type { HeldReply } from "@dairis/contracts";

/** Whole seconds left until dueAt, never below 0. */
export function secondsLeft(dueAtIso: string, nowMs: number): number {
  const due = Date.parse(dueAtIso);
  if (Number.isNaN(due)) return 0;
  return Math.max(0, Math.ceil((due - nowMs) / 1000));
}

/** 9 reads "0:09", 44 reads "0:44", 75 reads "1:15". */
export function clockLabel(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "Held · Sends in 0:09", or for a held waiting note "Held · Merges With Your Answer · Sends Alone in 0:44". */
export function holdLabel(hold: Pick<HeldReply, "dueAt" | "reason">, nowMs: number): string {
  const t = clockLabel(secondsLeft(hold.dueAt, nowMs));
  return hold.reason === "waiting_note" ? `Held · Merges With Your Answer · Sends Alone in ${t}` : `Held · Sends in ${t}`;
}

/** Send stays locked for debounceSeconds after a click (LM5). Returns the time the lock ends. */
export const lockUntil = (clickedAtMs: number, debounceSeconds: number): number => clickedAtMs + debounceSeconds * 1000;
export const isLocked = (until: number, nowMs: number): boolean => nowMs < until;

/** Add Questions (FR5): the missing questions go under the draft, one per line. */
export function appendQuestions(text: string, missing: string[]): string {
  const base = text.replace(/\s+$/, "");
  const add = missing.map((q) => q.trim()).filter(Boolean).join("\n");
  return add ? (base ? `${base}\n${add}` : add) : base;
}
