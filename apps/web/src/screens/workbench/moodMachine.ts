import { EMOTIONS, type Emotion } from "@dairis/contracts";

/** What the avatar shows now. `play` rises with every transition so the image can be remounted from frame 1. */
export type MoodFrame =
  | { phase: "loop"; mood: Emotion; still: boolean; play: number }
  | { phase: "transition"; from: Emotion; mood: Emotion; ms: number; play: number };

export type MoodMachineOptions = {
  /** Play length in ms of the transition from one mood to another, or undefined when there is none. */
  transitionMs: (from: Emotion, to: Emotion) => number | undefined;
  reducedMotion: () => boolean;
  onFrame: (f: MoodFrame) => void;
};

/** A missing or unknown mood reads as Neutral. */
export const moodOf = (emotion: string | null | undefined): Emotion => ((EMOTIONS as readonly string[]).includes(emotion ?? "") ? (emotion as Emotion) : "Neutral");

/**
 * MoodAvatar state machine (docs/inbox-reminders-moods.md section 1), free of React so it tests with fake timers.
 * Same chat, new mood: play the transition once for its manifest ms, then the new loop.
 * A different chat shows its loop at once. Reduced motion shows the still and swaps at once.
 */
export function createMoodMachine(o: MoodMachineOptions) {
  let chatId: string | null = null;
  let mood: Emotion | null = null;
  let play = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const loop = (m: Emotion) => { mood = m; o.onFrame({ phase: "loop", mood: m, still: o.reducedMotion(), play }); };

  return {
    update(nextChatId: string | null, emotion: string | null | undefined) {
      const target = moodOf(emotion);
      if (nextChatId !== chatId || mood === null) {
        chatId = nextChatId;
        clearTimeout(timer);
        loop(target);
        return;
      }
      if (target === mood) return;
      clearTimeout(timer);
      const from = mood;
      const ms = o.reducedMotion() ? undefined : o.transitionMs(from, target);
      if (ms === undefined) { loop(target); return; }
      mood = target;
      play += 1;
      o.onFrame({ phase: "transition", from, mood: target, ms, play });
      timer = setTimeout(() => loop(target), ms);
    },
    dispose() { clearTimeout(timer); },
  };
}
