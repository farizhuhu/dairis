import type { ReactNode } from "react";
import daisyLogo from "../brand/logos/Daisy_Logo_Colour_Stroke_Matched.png";
import airisLogo from "../brand/logos/Airis_Logo_Colour.png";
import { Banner } from "./Banner";

type Props = { children?: ReactNode; nav?: ReactNode; showBanner?: boolean };

/** Daisy at 33 px beside Airis at 34 px, sized by height only. `children` fill the right side. */
export function AppHeader({ children, nav, showBanner = true }: Props) {
  return (
    <header style={{ background: "#fff", borderBottom: "1px solid var(--line)", padding: "8px 16px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
      <img src={daisyLogo} alt="Daisy" style={{ height: 33, width: "auto" }} />
      <img src={airisLogo} alt="Airis" style={{ height: 34, width: "auto" }} />
      {showBanner && <Banner />}
      {nav}
      <span style={{ flex: 1 }} />
      {children}
    </header>
  );
}
