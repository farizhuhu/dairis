import type { ReactNode } from "react";

type Props = { title?: ReactNode; actions?: ReactNode; children: ReactNode };

/** `title` is a heading slot: pass Title Case text. */
export function Card({ title, actions, children }: Props) {
  return (
    <section style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      {(title || actions) && (
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px 12px", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 17, lineHeight: "24px", fontWeight: 600, color: "var(--ink)" }}>{title}</h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
