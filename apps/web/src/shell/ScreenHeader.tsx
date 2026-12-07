import type { ReactNode } from "react";
import { Link, usePath } from "../router";
import { AppHeader, Avatar } from "../ui";
import { useSession } from "../api/session";
import { SettingsMenu } from "./SettingsMenu";

const NAV = [
  { to: "/workbench", label: "Workbench" },
  { to: "/survey", label: "Caira Survey Insights" },
  { to: "/quality", label: "Quality and ROI" },
];

const initialsOf = (name: string) => { const p = name.split(/\s+/).filter(Boolean); return (p.length > 1 ? p[0][0] + p[p.length - 1][0] : (p[0] ?? "AG").slice(0, 2)).toUpperCase(); };

/** Header for every signed-in screen: logos, Simulated Data banner, navigation, Settings, agent name. `children` sit before Settings (the Workbench status control). */
export function ScreenHeader({ children }: { children?: ReactNode }) {
  const path = usePath();
  const session = useSession();
  return (
    <AppHeader nav={
      <nav aria-label="Screens" style={{ display: "flex", gap: 18, marginLeft: 10 }}>
        {NAV.map((n) => {
          const on = path === n.to;
          return (
            <Link key={n.to} to={n.to} aria-current={on ? "page" : undefined}
              style={{ fontWeight: 700, fontSize: 14, minHeight: 44, display: "inline-flex", alignItems: "center", textDecoration: "none", color: on ? "var(--purple-hover)" : "var(--purple)", borderBottom: on ? "3px solid var(--purple)" : "3px solid transparent", boxSizing: "border-box" }}>
              {n.label}
            </Link>
          );
        })}
      </nav>
    }>
      {children}
      <SettingsMenu />
      {session && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14 }}>
          <Avatar initials={initialsOf(session.agentName)} />
          {session.agentName} · Kirana Care EN
        </span>
      )}
    </AppHeader>
  );
}
