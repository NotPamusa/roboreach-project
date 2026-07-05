/**
 * components/section-label.tsx
 *
 * Tracked-uppercase section heading in the "instrument readout" style
 * of the design system: 10px, weight 500, wide letter spacing, dim color.
 * Server-compatible (no client JS).
 */

export function SectionLabel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`text-[10px] font-medium tracking-[0.1em] uppercase text-d-text-dim ${className}`}
    >
      {children}
    </div>
  );
}
