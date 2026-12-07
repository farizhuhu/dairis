import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type DisplaySettings = { blinkEnabled: boolean };
export type SettingsLoader = { load: () => Promise<DisplaySettings> | DisplaySettings; save: (s: DisplaySettings) => Promise<void> | void };

/** In-memory loader. A later phase swaps in one backed by the API settings route. */
export function memoryLoader(initial: DisplaySettings = { blinkEnabled: true }): SettingsLoader {
  let state = initial;
  return { load: () => state, save: (s) => { state = s; } };
}

type Ctx = DisplaySettings & { setBlinkEnabled: (on: boolean) => void };
const SettingsContext = createContext<Ctx>({ blinkEnabled: true, setBlinkEnabled: () => {} });

export function DisplaySettingsProvider({ children, loader }: { children: ReactNode; loader?: SettingsLoader }) {
  const [source] = useState(() => loader ?? memoryLoader());
  const [settings, setSettings] = useState<DisplaySettings>({ blinkEnabled: true });
  useEffect(() => {
    let live = true;
    Promise.resolve(source.load()).then((s) => { if (live) setSettings(s); }).catch(() => {});
    return () => { live = false; };
  }, [source]);
  useEffect(() => {
    document.documentElement.dataset.blink = settings.blinkEnabled ? "on" : "off";
  }, [settings.blinkEnabled]);
  const setBlinkEnabled = useCallback((on: boolean) => {
    const next = { ...settings, blinkEnabled: on };
    setSettings(next);
    void source.save(next);
  }, [settings, source]);
  const value = useMemo(() => ({ ...settings, setBlinkEnabled }), [settings, setBlinkEnabled]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useDisplaySettings(): Ctx {
  return useContext(SettingsContext);
}
