/** The customer's average reply time: "0:20" under an hour, "1 h 5 min" from an hour on. */
export const replyTime = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds));
  if (s >= 3600) {
    const m = Math.floor((s % 3600) / 60);
    return `${Math.floor(s / 3600)} h${m ? ` ${m} min` : ""}`;
  }
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export const REPLY_HINT = "Customer's average reply time over their last 3 replies";

/** "(0:20)" after the customer's name, or null when the customer has not replied yet. */
export const replyBrief = (seconds: number | null | undefined): string | null => (seconds == null ? null : `(${replyTime(seconds)})`);
