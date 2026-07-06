/**
 * components/chip.tsx
 *
 * Small rounded status chip from the design system, in the four tints
 * used across the app: green (positive / joined), blue (informative),
 * muted (inactive / closed) and dim (secondary info like finished).
 *
 * StatusChip stays dedicated to the online/offline pair with its pulsing
 * dot; this one covers every other label-style chip.
 * Server compatible, no hooks.
 */

type ChipVariant = "green" | "blue" | "muted" | "dim";

// Tint definitions mirror the chips in documentation/design/design_example.html
const VARIANTS: Record<ChipVariant, React.CSSProperties> = {
  green: {
    background: "rgba(58, 216, 120, 0.12)",
    color: "var(--d-green-bright)",
    border: "0.5px solid rgba(58, 216, 120, 0.25)",
  },
  blue: {
    background: "rgba(26, 110, 181, 0.15)",
    color: "var(--d-blue-bright)",
    border: "0.5px solid rgba(42, 142, 232, 0.25)",
  },
  muted: {
    background: "rgba(90, 132, 168, 0.12)",
    color: "var(--d-text-muted)",
    border: "0.5px solid var(--d-border)",
  },
  dim: {
    background: "transparent",
    color: "var(--d-text-dim)",
    border: "0.5px solid var(--d-border)",
  },
};

export function Chip({
  variant,
  children,
}: {
  variant: ChipVariant;
  children: React.ReactNode;
}) {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap"
      style={VARIANTS[variant]}
    >
      {children}
    </span>
  );
}
