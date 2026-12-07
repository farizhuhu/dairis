type Props = { initials: string; size?: number };

export function Avatar({ initials, size = 36 }: Props) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, flex: "none", borderRadius: "50%", background: "var(--purple-100)", color: "var(--purple-hover)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: Math.round(size * 0.36) }}>
      {initials.slice(0, 2).toUpperCase()}
    </span>
  );
}
