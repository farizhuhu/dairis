import type { ReactNode } from "react";
import { Link, usePath } from "../router";
import { AppHeader } from "../ui";
import { useSession } from "../api/session";
import { SettingsMenu } from "./SettingsMenu";

const icon = (d: ReactNode) => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
const NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: "/workbench", label: "Workbench", icon: icon(<path d="M4 5h16v11H9l-5 4z" />) },
  { to: "/survey", label: "Caira Survey Insights", icon: icon(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>) },
  { to: "/quality", label: "Quality and ROI", icon: icon(<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></>) },
];

const initialsOf = (name: string) => { const p = name.split(/\s+/).filter(Boolean); return (p.length > 1 ? p[0][0] + p[p.length - 1][0] : (p[0] ?? "AG").slice(0, 2)).toUpperCase(); };

/**
 * Header for every signed-in screen: white logos, navigation pills, the one Simulated Data chip, Settings, agent chip.
 * `children` sit before Settings (the Workbench status control).
 */
export function ScreenHeader({ children }: { children?: ReactNode }) {
  const path = usePath();
  const session = useSession();
  return (
    <AppHeader nav={
      <nav aria-label="Screens" style={{ display: "flex", gap: 6, alignItems: "center" }}>
        {NAV.map((n) => {
          const on = path === n.to;
          return (
            <Link key={n.to} to={n.to} aria-current={on ? "page" : undefined}
              style={{ fontWeight: 700, fontSize: 14, minHeight: 40, display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none", padding: "0 14px", borderRadius: 999, boxSizing: "border-box", background: on ? "var(--purple)" : "transparent", color: on ? "#fff" : "#E4E0FA" }}>
              {n.icon}{n.label}
            </Link>
          );
        })}
      </nav>
    }>
      {session?.mode === "simulator" && (
        <span title="Fictional Malaysian customers" style={{ display: "inline-flex", alignItems: "center", fontSize: 13, fontWeight: 700, color: "#E4E0FA", background: "#2D2766", border: "1px solid var(--chrome-line)", borderRadius: 999, padding: "4px 12px", whiteSpace: "nowrap" }}>
          Simulated Data
        </span>
      )}
      {children}
      <SettingsMenu />
      {session && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, color: "var(--on-chrome)", background: "var(--chrome-2)", border: "1px solid var(--chrome-line)", borderRadius: 999, padding: "3px 12px 3px 4px", whiteSpace: "nowrap" }}>
          <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--purple)", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12 }}>{initialsOf(session.agentName)}</span>
          {session.agentName} · Kirana Care EN
        </span>
      )}
    </AppHeader>
  );
}
