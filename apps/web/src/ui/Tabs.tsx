type Tab = { id: string; label: string };
type Props = { tabs: Tab[]; value: string; onChange: (id: string) => void; label?: string };

/** Labels must be Title Case. */
export function Tabs({ tabs, value, onChange, label = "Tabs" }: Props) {
  return (
    <div role="tablist" aria-label={label} style={{ display: "flex", gap: 6, padding: 4, background: "var(--grey-100)", border: "1px solid var(--line)", borderRadius: 10 }}>
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <button key={t.id} role="tab" type="button" aria-selected={on} onClick={() => onChange(t.id)}
            style={{ minHeight: 40, padding: "0 16px", border: 0, borderRadius: 7, fontSize: 15, fontWeight: 600, background: on ? "var(--purple)" : "transparent", color: on ? "#fff" : "var(--ink)" }}>
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
