import type { ReactNode } from "react";

type Props = { children?: ReactNode };

/** Shown on every screen. Default copy follows the reference screens. */
export function Banner({ children = "Simulated Data · Fictional Malaysian Customers" }: Props) {
  return (
    <span role="note" style={{ display: "inline-block", fontSize: 13, fontWeight: 700, color: "var(--status-info-ink)", background: "var(--purple-100)", border: "1px solid var(--purple-200)", borderRadius: 999, padding: "5px 12px" }}>
      {children}
    </span>
  );
}
