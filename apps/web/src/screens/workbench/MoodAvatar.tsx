import { useEffect, useRef, useState } from "react";
import type { Emotion } from "@dairis/contracts";
import manifest from "../../brand/moods/moods.json";
import { createMoodMachine, moodOf, type MoodFrame } from "./moodMachine";

/** Every mood file is bundled by Vite, so the avatar works with Wi-Fi off. Keys look like /src/brand/moods/loops/01_Angry.gif. */
const FILES = import.meta.glob("../../brand/moods/{loops,transitions}/*.gif", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const STILLS = import.meta.glob("../../brand/moods/stills/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const urlOf = (files: Record<string, string>, rel: string) => files[`../../brand/moods/${rel}`] ?? "";

type Manifest = { loops: Record<string, { file: string }>; stills: Record<string, string>; transitions: Record<string, { file: string; ms: number }> };
const M = manifest as unknown as Manifest;
const transitionMs = (from: Emotion, to: Emotion) => M.transitions[`${from}>${to}`]?.ms;
const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The customer mood face: 64 px in the chat header, 40 px in the inbox rows (`decorative` tile). Sized by height only. */
export function MoodAvatar({ chatId, emotion, height = 64, decorative = false, critical = false }: { chatId: string; emotion: string | null | undefined; height?: number; decorative?: boolean; critical?: boolean }) {
  const [frame, setFrame] = useState<MoodFrame>({ phase: "loop", mood: moodOf(emotion), still: reduced(), play: 0 });
  const machine = useRef<ReturnType<typeof createMoodMachine>>();
  if (!machine.current) machine.current = createMoodMachine({ transitionMs, reducedMotion: reduced, onFrame: setFrame });
  useEffect(() => () => machine.current?.dispose(), []);
  useEffect(() => { machine.current?.update(chatId, emotion); }, [chatId, emotion]);

  const mood = frame.mood;
  const src = frame.phase === "transition"
    ? `${urlOf(FILES, M.transitions[`${frame.from}>${frame.mood}`]?.file ?? "")}#play-${frame.play}`
    : frame.still ? urlOf(STILLS, M.stills[frame.mood] ?? "") : urlOf(FILES, M.loops[frame.mood]?.file ?? "");
  // A transition remounts with a fresh key and URL fragment each time, so the GIF restarts from its first frame.
  const key = frame.phase === "transition" ? `t-${frame.play}` : `l-${frame.mood}`;
  const img = <img key={key} src={src} alt={`Customer mood: ${mood}`} data-mood={mood} data-phase={frame.phase} style={{ height, width: "auto", flex: "none", display: "block" }} />;
  // Rows: a white rounded tile keeps the GIF's own light background reading well on the purple selected row.
  // `critical` (Angry in the inbox) puts the bold critical border on the tile; it blinks only while the admin blink setting is on.
  if (decorative) return <span className={critical ? "blink" : undefined} data-critical={critical ? "true" : undefined} style={{ flex: "none", display: "inline-flex", background: "#fff", borderRadius: 10, overflow: "hidden", height, boxSizing: "content-box", border: critical ? "3px solid var(--status-critical-ink)" : "3px solid transparent" }}>{img}</span>;
  return img;
}
