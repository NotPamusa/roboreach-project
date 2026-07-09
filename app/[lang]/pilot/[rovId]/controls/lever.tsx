/**
 * controls/lever.tsx
 *
 * A vertical throttle lever for the Advanced control preset, driving the heave
 * (z) axis: push up to rise (z -> +1), pull down to dive (z -> -1), center is
 * neutral. Unlike the joystick it does NOT spring back on release, so a pilot
 * can hold a steady climb or descent rate hands-free, then drag it back to
 * center (or hit STOP) to stop.
 *
 * Matches the deep-sea instrument look (see AGENTS.md): a dark grooved track,
 * an ocean-blue handle, tracked-uppercase caption. Custom pointer + keyboard
 * control so it reads like a submarine ballast lever. Arrow / Home / End adjust
 * it from the keyboard and are kept from bubbling to the window driving keys.
 */

"use client";

import { useCallback, useRef, useState } from "react";

/** Clamp a value to the -1..+1 lever range. */
function clampLever(v: number): number {
  return Math.min(1, Math.max(-1, v));
}

export function Lever({
  label,
  value,
  onChange,
  disabled,
}: {
  /** Tracked-uppercase caption under the track. */
  label: string;
  /** Current lever value, -1 (full dive) .. +1 (full rise). */
  value: number;
  /** Called with the new value whenever the handle moves. */
  onChange: (z: number) => void;
  disabled: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  /**
   * Map a pointer's vertical position on the track to a -1..+1 value. Top of
   * the track is +1 (rise), bottom is -1 (dive), because screen-y grows down.
   */
  const valueFromClientY = useCallback((clientY: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const frac = (clientY - rect.top) / rect.height; // 0 at top, 1 at bottom
    return clampLever(1 - frac * 2);
  }, []);

  const commit = useCallback(
    (v: number) => {
      if (v !== value) onChange(v);
    },
    [value, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    commit(valueFromClientY(e.clientY));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.buttons === 0) {
      setDragging(false);
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      return;
    }
    commit(valueFromClientY(e.clientY));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 0.2 : 0.1;
    let next: number;
    switch (e.key) {
      case "ArrowUp":
        next = value + step;
        break;
      case "ArrowDown":
        next = value - step;
        break;
      case "Home":
        next = 1;
        break;
      case "End":
        next = -1;
        break;
      case "Enter":
      case " ":
        next = 0; // recenter to neutral
        break;
      default:
        // Any other key is left to bubble to the window driving controls.
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    commit(clampLever(Math.round(next * 100) / 100));
  };

  // Handle vertical position: value +1 -> top (0%), -1 -> bottom (100%).
  const handleTopPct = (1 - value) / 2 * 100;
  // The fill grows from the center line toward the handle, colored by
  // direction (green rising, amber diving), echoing the axis's meaning.
  const rising = value >= 0;
  const fillColor = rising ? "var(--d-green-bright)" : "var(--d-amber-bright)";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        flexShrink: 0,
      }}
    >
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuenow={Math.round(value * 100)}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuetext={`${Math.round(value * 100)}%`}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={() => setDragging(false)}
        onKeyDown={handleKeyDown}
        style={{
          position: "relative",
          width: 34,
          height: 100,
          borderRadius: 8,
          background: "var(--d-card)",
          border: `0.5px solid ${
            dragging ? "var(--d-blue-bright)" : "var(--d-border-bright)"
          }`,
          boxShadow: "inset 0 0 10px rgba(0,0,0,0.45)",
          cursor: disabled ? "default" : "pointer",
          touchAction: "none",
          outline: "none",
          transition: "border-color 0.15s",
        }}
      >
        {/* Center (neutral) reference line */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 4,
            right: 4,
            top: "50%",
            height: 0.5,
            background: "var(--d-border-bright)",
            transform: "translateY(-50%)",
            pointerEvents: "none",
          }}
        />
        {/* Fill from center to the handle, direction-colored */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 6,
            right: 6,
            // Anchor at the center line; height grows toward the handle.
            top: rising ? `${handleTopPct}%` : "50%",
            height: `${Math.abs(handleTopPct - 50)}%`,
            background: fillColor,
            opacity: 0.35,
            borderRadius: 3,
            transition: dragging ? "none" : "top 0.14s ease, height 0.14s ease",
            pointerEvents: "none",
          }}
        />
        {/* Handle */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 3,
            right: 3,
            top: `${handleTopPct}%`,
            height: 16,
            marginTop: -8,
            borderRadius: 4,
            background:
              "linear-gradient(180deg, var(--d-blue-bright), var(--d-blue))",
            border: "0.5px solid var(--d-blue-bright)",
            boxShadow: "0 2px 5px rgba(0,0,0,0.5)",
            transition: dragging ? "none" : "top 0.14s ease",
          }}
        />
      </div>
      <span
        style={{
          fontSize: 9,
          fontWeight: 500,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "var(--d-text-dim)",
        }}
      >
        {label}
      </span>
    </div>
  );
}
