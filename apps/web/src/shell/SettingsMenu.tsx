import { useEffect, useRef, useState } from "react";
import { Toggle, useDisplaySettings } from "../ui";

/** Header Settings menu, on every screen. The Blinking Alerts toggle is the administrator display setting. */
export function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const { blinkEnabled, setBlinkEnabled } = useDisplaySettings();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}
        style={{ minHeight: 44, display: "inline-flex", alignItems: "center", gap: 8, border: "1px solid var(--line)", background: "#fff", color: "var(--ink)", borderRadius: 8, padding: "0 14px", fontSize: 14, fontWeight: 700 }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
        Settings
      </button>
      {open && (
        <div role="menu" aria-label="Settings" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 20, width: 320, background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 16, boxShadow: "0 12px 32px rgba(32,20,90,0.18)", display: "flex", flexDirection: "column", gap: 8 }}>
          <Toggle label="Blinking Alerts" checked={blinkEnabled} onChange={setBlinkEnabled} />
          <p style={{ margin: 0, fontSize: 13, lineHeight: "18px", color: "var(--ink-muted)" }}>Only very critical or priority items blink · Administrator setting</p>
        </div>
      )}
    </div>
  );
}
