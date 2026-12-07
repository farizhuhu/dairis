import { useEffect, useState } from "react";
import daisyLogo from "./brand/logos/Daisy_Logo_Colour_Stroke_Matched.png";
import airisLogo from "./brand/logos/Airis_Logo_Colour.png";
import { UiKit } from "./ui/UiKit";

type Meta = { version: string; dataMode: string; aiProvider: string; liveProductionEnabled: boolean };

/** Phase 0 shell. Phase 3 replaces this with the Login and Agent Workbench screens from docs/reference/. */
export function App() {
  if (location.pathname === "/ui-kit") return <UiKit />;
  return <Shell />;
}

function Shell() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/v1/meta").then((r) => r.json()).then(setMeta).catch(() => setError("Airis API is not reachable on port 4000."));
  }, []);
  return (
    <main style={{ maxWidth: 720, margin: "48px auto", padding: "0 24px" }}>
      <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
        <img src={daisyLogo} alt="Daisy" style={{ height: 33, width: "auto" }} />
        <img src={airisLogo} alt="Airis" style={{ height: 34, width: "auto" }} />
      </div>
      <h1>Airis Inside Daisy</h1>
      <p>Local demo build. Simulated data only. Screens arrive in Phase 3.</p>
      {meta && (
        <p>
          API {meta.version} · data {meta.dataMode} · AI provider {meta.aiProvider} · Live Production{" "}
          {meta.liveProductionEnabled ? "enabled" : "disabled"}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
