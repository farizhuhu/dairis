type Props = { label: string; value: string; masked?: boolean };

/** Presentation only. Masked values come from the API already masked; revealing is not done here. */
export function FieldValue({ label, value, masked = false }: Props) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: 14 }}>
      <span style={{ color: "var(--ink-muted)" }}>{label}</span>
      <span style={{ fontWeight: 600, letterSpacing: masked ? 1 : 0, borderBottom: masked ? "1.5px dotted var(--ink-muted)" : "none" }}>{value}</span>
    </div>
  );
}
