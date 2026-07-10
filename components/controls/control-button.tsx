/**
 * components/controls/control-button.tsx
 *
 * A single hold-to-press control button, used by the pilot HUD's directional
 * pads and STOP button and by the controls editor's live preview. Fires
 * onPress on mousedown / touchstart and onRelease on mouseup / touchend /
 * mouseleave, so holding it means "keep going" and letting go means "stop".
 *
 * Styled with the deep-sea CSS variables (see documentation/design/
 * design-notes.md). The "stop" variant is the red emergency style.
 */

"use client";

export function ControlButton({
  id,
  label,
  onPress,
  onRelease,
  isActive,
  variant = "default",
  style: extraStyle,
}: {
  id: string;
  /** Text on the button, also used as the accessible name. */
  label: string;
  /** Fired once when the button is pressed down. */
  onPress: () => void;
  /** Fired once when the press ends (mouse up, touch end, or mouse leave). */
  onRelease: () => void;
  /** Drives the pressed-down visual state. */
  isActive: boolean;
  variant?: "default" | "stop";
  style?: React.CSSProperties;
}) {
  const isStop = variant === "stop";

  const baseStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    fontWeight: 500,
    letterSpacing: "0.08em",
    cursor: "pointer",
    border: "0.5px solid",
    userSelect: "none",
    touchAction: "none", // prevent scroll hijack on touch
    transition: "background 0.08s, border-color 0.08s, transform 0.06s",
    // Active (pressed) visual feedback
    ...(isStop
      ? {
          background: isActive
            ? "rgba(139,32,32,0.7)"
            : "rgba(139,32,32,0.25)",
          borderColor: "var(--d-red-bright)",
          color: "#f87171",
          padding: "8px 16px",
          fontSize: 12,
          transform: isActive ? "scale(0.95)" : "scale(1)",
        }
      : {
          background: isActive
            ? "rgba(26,110,181,0.6)"
            : "var(--d-card)",
          borderColor: isActive
            ? "var(--d-blue-bright)"
            : "var(--d-border-bright)",
          color: isActive ? "#e0f0ff" : "var(--d-text-muted)",
          padding: "7px 10px",
          fontSize: 10,
          transform: isActive ? "scale(0.93)" : "scale(1)",
          boxShadow: isActive
            ? "0 0 8px rgba(42,142,232,0.35)"
            : "none",
        }),
    ...extraStyle,
  };

  return (
    <button
      id={id}
      aria-label={label}
      aria-pressed={isActive}
      style={baseStyle}
      // Mouse events
      onMouseDown={(e) => {
        e.preventDefault();
        onPress();
      }}
      onMouseUp={() => onRelease()}
      onMouseLeave={() => {
        if (isActive) onRelease();
      }}
      // Touch events (mobile / tablet)
      onTouchStart={(e) => {
        e.preventDefault();
        onPress();
      }}
      onTouchEnd={(e) => {
        e.preventDefault();
        onRelease();
      }}
    >
      {label}
    </button>
  );
}
