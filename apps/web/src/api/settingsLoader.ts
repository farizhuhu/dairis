import type { SettingsLoader } from "../ui/settings";
import { getSettings, putSettings } from "./client";

/** Display settings backed by GET/PUT /v1/settings. Falls back to the in-memory value while the route is not built. */
export function apiSettingsLoader(): SettingsLoader {
  let memory = { blinkEnabled: true };
  return {
    load: async () => {
      const r = await getSettings();
      if (r.ok) memory = r.data;
      return memory;
    },
    save: async (s) => {
      memory = s;
      await putSettings(s);
    },
  };
}
