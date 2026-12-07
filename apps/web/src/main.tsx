import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./brand/tokens.css";
import { App } from "./App";
import { DisplaySettingsProvider } from "./ui/settings";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DisplaySettingsProvider>
      <App />
    </DisplaySettingsProvider>
  </StrictMode>,
);
