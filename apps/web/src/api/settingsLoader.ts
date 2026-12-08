import type { SettingsLoader } from "../ui/settings";
import { getSettings, putSettings } from "./client";

/** Display settings backed by GET/PUT /v1/settings. PUT sends only the setting that changed. Falls back to memory while the route is unavailable. */
export function apiSettingsLoader(): SettingsLoader {
  let memory = { blinkEnabled: true, apiActivityVisible: false, turnArrowsAnimated: true };
  return {
    load: async () => {
      const r = await getSettings();
      if (r.ok) memory = { ...memory, ...r.data };
      return memory;
    },
    save: async (patch) => {
      memory = { ...memory, ...patch };
      await putSettings(patch);
    },
  };
}
