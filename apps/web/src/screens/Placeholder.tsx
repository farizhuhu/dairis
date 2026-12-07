import { ScreenHeader } from "../shell/ScreenHeader";
import { ApiBarConnected } from "../shell/ApiBarConnected";

/** Phase 5 and 6 screens: header, banner and a short note until they are built. */
export function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: "var(--grey-100)" }}>
      <ScreenHeader />
      <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 32 }}>
        <div style={{ maxWidth: 520, textAlign: "center", display: "flex", flexDirection: "column", gap: 8 }}>
          <h1 style={{ margin: 0 }}>{title}</h1>
          <p style={{ margin: 0 }}>{note}</p>
        </div>
      </main>
      <ApiBarConnected />
    </div>
  );
}
