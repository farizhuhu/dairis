import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost";
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant };

const base = { minHeight: 44, padding: "0 18px", borderRadius: 8, fontSize: 15, fontWeight: 600 } as const;
const variants: Record<ButtonVariant, React.CSSProperties> = {
  primary: { background: "var(--purple)", color: "#fff", border: "1px solid var(--purple)" },
  secondary: { background: "#fff", color: "var(--purple)", border: "1px solid var(--purple)" },
  ghost: { background: "transparent", color: "var(--purple)", border: "1px solid transparent" },
};

/** Labels must be Title Case. No danger variant: red is never an error colour. */
export function Button({ variant = "primary", style, type = "button", disabled, ...rest }: Props) {
  return <button type={type} disabled={disabled} style={{ ...base, ...variants[variant], opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : "pointer", ...style }} {...rest} />;
}
