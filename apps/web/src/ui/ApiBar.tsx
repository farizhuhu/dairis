export type ApiCall = { method: string; path: string; status?: number; body?: string };
type Props = { last?: ApiCall | null };

/** Shell only: shows the last call and its response as text. The caller supplies the data. */
export function ApiBar({ last }: Props) {
  return (
    <footer aria-label="Airis API" style={{ background: "var(--grey-100)", borderTop: "1px solid var(--line)", padding: "8px 16px", display: "flex", gap: 12, alignItems: "baseline", fontSize: 13, fontFamily: "ui-monospace, Menlo, Consolas, monospace", color: "var(--ink)", overflow: "hidden" }}>
      <strong style={{ fontFamily: "var(--font-sans)", color: "var(--purple)" }}>Airis API</strong>
      {last ? (
        <>
          <span>{last.method} {last.path}</span>
          {last.status !== undefined && <span>→ {last.status}</span>}
          {last.body && <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--ink-muted)" }}>{last.body}</span>}
        </>
      ) : (
        <span style={{ fontFamily: "var(--font-sans)", color: "var(--ink-muted)" }}>No calls yet</span>
      )}
    </footer>
  );
}
