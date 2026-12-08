import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type DisplaySettings = { blinkEnabled: boolean; apiActivityVisible: boolean; turnArrowsAnimated: boolean };
export type DisplaySettingsPatch = Partial<DisplaySettings>;
export type SettingsLoader = { load: () => Promise<DisplaySettings> | DisplaySettings; save: (patch: DisplaySettingsPatch) => Promise<void> | void };

const DEFAULTS: DisplaySettings = { blinkEnabled: true, apiActivityVisible: false, turnArrowsAnimated: true };

/** In-memory loader, used before the API settings route answers. */
export function memoryLoader(initial: DisplaySettings = DEFAULTS): SettingsLoader {
  let state = initial;
  return { load: () => state, save: (p) => { state = { ...state, ...p }; } };
}

type Ctx = DisplaySettings & { setBlinkEnabled: (on: boolean) => void; setApiActivityVisible: (on: boolean) => void; setTurnArrowsAnimated: (on: boolean) => void };
const SettingsContext = createContext<Ctx>({ ...DEFAULTS, setBlinkEnabled: () => {}, setApiActivityVisible: () => {}, setTurnArrowsAnimated: () => {} });

export function DisplaySettingsProvider({ children, loader }: { children: ReactNode; loader?: SettingsLoader }) {
  const [source] = useState(() => loader ?? memoryLoader());
  const [settings, setSettings] = useState<DisplaySettings>(DEFAULTS);
  useEffect(() => {
    let live = true;
    Promise.resolve(source.load()).then((s) => { if (live) setSettings({ ...DEFAULTS, ...s }); }).catch(() => {});
    return () => { live = false; };
  }, [source]);
  useEffect(() => {
    document.documentElement.dataset.blink = settings.blinkEnabled ? "on" : "off";
  }, [settings.blinkEnabled]);
  useEffect(() => {
    document.documentElement.dataset.turnArrows = settings.turnArrowsAnimated ? "on" : "off";
  }, [settings.turnArrowsAnimated]);
  const patch = useCallback((p: DisplaySettingsPatch) => {
    setSettings((s) => ({ ...s, ...p }));
    void source.save(p);
  }, [source]);
  const value = useMemo<Ctx>(() => ({ ...settings, setBlinkEnabled: (on) => patch({ blinkEnabled: on }), setApiActivityVisible: (on) => patch({ apiActivityVisible: on }), setTurnArrowsAnimated: (on) => patch({ turnArrowsAnimated: on }) }), [settings, patch]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useDisplaySettings(): Ctx {
  return useContext(SettingsContext);
}
