/**
 * components/status-chip.tsx
 *
 * Small status pill with a colored dot, matching the design-example chips.
 * Online: bioluminescent green with a pulsing dot.
 * Offline: muted gray, static dot.
 * Server-compatible (no client JS). The label text comes from the caller
 * so the component stays dictionary-agnostic.
 */

export function StatusChip({
  online,
  label,
}: {
  online: boolean;
  label: string;
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium"
      style={
        online
          ? {
              background: "rgba(58, 216, 120, 0.12)",
              color: "var(--d-green-bright)",
              border: "0.5px solid rgba(58, 216, 120, 0.25)",
            }
          : {
              background: "rgba(90, 132, 168, 0.12)",
              color: "var(--d-text-muted)",
              border: "0.5px solid var(--d-border)",
            }
      }
    >
      <span
        className="w-1.5 h-1.5 rounded-full bg-current"
        style={
          online
            ? { animation: "pulse-dot 1.4s ease-in-out infinite" }
            : undefined
        }
      />
      {label}
    </span>
  );
}
