/** The overdue and critical pill text: "Waiting 47 Sec" under a minute, "Waiting 3 Min" from a minute on (Title Case). */
export const waitLabel = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return s >= 60 ? `Waiting ${Math.floor(s / 60)} Min` : `Waiting ${s} Sec`;
};

/** The short pill under a row's face: "47 Sec" under a minute, "3 Min" from a minute on (Title Case). */
export const waitShort = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return s >= 60 ? `${Math.floor(s / 60)} Min` : `${s} Sec`;
};
