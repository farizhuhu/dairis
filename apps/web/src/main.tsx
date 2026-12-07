import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./brand/tokens.css";
import { App } from "./App";
import { DisplaySettingsProvider } from "./ui/settings";
import { apiSettingsLoader } from "./api/settingsLoader";

const settingsLoader = apiSettingsLoader();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DisplaySettingsProvider loader={settingsLoader}>
      <App />
    </DisplaySettingsProvider>
  </StrictMode>,
);
