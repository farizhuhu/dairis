import { moodIcon } from "./tone";
import type { ReactNode } from "react";

/** Small inline icons, decorative only (aria-hidden). Colour comes from the surrounding text. */
const Svg = ({ children, size = 14 }: { children: ReactNode; size?: number }) => (
  <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>{children}</svg>
);

export const ChannelIcon = ({ channel, size }: { channel: string; size?: number }) => {
  switch (channel) {
    case "email": return <Svg size={size}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></Svg>;
    case "voice": return <Svg size={size}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></Svg>;
    case "self_service": return <Svg size={size}><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M10 18h4" /></Svg>;
    case "live_chat": case "facebook": return <Svg size={size}><path d="M4 5h16v11H9l-5 4z" /></Svg>;
    default: return <Svg size={size}><path d="M20 12a8 8 0 0 1-11.9 7L4 20l1.1-4A8 8 0 1 1 20 12z" /><path d="M9 9c0 3 3 6 6 6l1-2-2-1-1 .8c-.8-.4-1.600-1.200-2-2L11.800 10l-1-2z" /></Svg>;
  }
};
export const channelName = (c: string) => ({ whatsapp: "WhatsApp", email: "Email", live_chat: "Live Chat", voice: "Voice", facebook: "Facebook", self_service: "Self-Service" } as Record<string, string>)[c] ?? c;

export const SentimentIcon = ({ emotion }: { emotion: string }) => {
  const kind = moodIcon(emotion);
  if (kind === "concerned") return <Svg><path d="M12 3l10 18H2z" /><path d="M12 10v4M12 17.500v.01" /></Svg>;
  if (kind === "angry") return <Svg><circle cx="12" cy="12" r="9" /><path d="M8 9l3 1.500M16 9l-3 1.500M8.500 16c1-1.500 6-1.500 7 0" /></Svg>;
  if (kind === "neutral") return <Svg><circle cx="12" cy="12" r="9" /><path d="M9 15h6M9 9.500v.01M15 9.500v.01" /></Svg>;
  if (kind === "smile") return <Svg><circle cx="12" cy="12" r="9" /><path d="M8 14c1 2 7 2 8 0M9 9.500v.01M15 9.500v.01" /></Svg>;
  return null;
};
export const Lock = () => <Svg><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Svg>;
export const Chevron = ({ open }: { open: boolean }) => <Svg size={16}><path d={open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></Svg>;
export const Check = ({ size }: { size?: number }) => <Svg size={size}><path d="M5 12.500l4.500 4.500L19 7" /></Svg>;
export const Sparkle = ({ size }: { size?: number }) => <Svg size={size}><path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" /></Svg>;
export const SendIcon = () => <Svg size={16}><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" /></Svg>;
export const Search = () => <Svg size={16}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.300-4.300" /></Svg>;
export const Warn = () => <Svg size={16}><path d="M12 3l10 18H2z" /><path d="M12 10v4M12 17.500v.01" /></Svg>;
export const Ticket = () => <Svg size={15}><path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z" /></Svg>;
