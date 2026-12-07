/** The overdue and critical pill text: "Waiting 47 Sec" under a minute, "Waiting 3 Min" from a minute on (Title Case). */
export const waitLabel = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return s >= 60 ? `Waiting ${Math.floor(s / 60)} Min` : `Waiting ${s} Sec`;
};
