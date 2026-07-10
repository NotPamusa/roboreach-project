/**
 * components/controls/lever.tsx
 *
 * The analog vertical (depth) control, used by the pilot HUD (Advanced
 * preset and custom configs) and by the controls editor's live preview.
 * It drives the heave (z) axis: push
 * the handle up to rise (+1), pull it down to dive (-1), center is neutral.
 *
 * Unlike the joystick, the lever HOLDS its position on release, like a real
 * throttle: a pilot can set a steady climb or descent rate and let go. It
 * snaps to the center when released close to it, so finding neutral by hand
 * is easy, and the STOP button recenters it from outside through the `value`
 * prop.
 *
 * Custom pointer plus keyboard control styled with the deep-sea CSS
 * variables (see documentation/design/design-notes.md). Arrow keys nudge it,
 * Home / End jump to full rise / full dive, Enter or Space recenter it; all
 * of those are stopped from bubbling so they never reach the window level
 * driving keys.
 */

"use client";

import { useCallback, useRef, useState } from "react";

/** Track height in px. */
const TRACK_HEIGHT = 104;
/** Track width in px. */
const TRACK_WIDTH = 34;
/** Handle height in px. */
const HANDLE_HEIGHT = 16;

/** Released (or keyed) inside this distance of center, the lever snaps to 0. */
const CENTER_SNAP = 0.08;

/** Clamp to the lever's -1..+1 range and round to hundredths. */
function clampZ(v: number): number {
  return Math.round(Math.min(1, Math.max(-1, v)) * 100) / 100;
}

export function Lever({
  label,
  value,
  driven = 0,
  onChange,
  disabled,
}: {
  /** Tracked-uppercase caption shown under the track. */
  label: string;
  /** Current heave value, -1 (full dive) .. +1 (full rise). Parent owned. */
  value: number;
  /**
   * External heave contribution to SHOW, added to `value` for display only
   * (clamped to the range). This is how keyboard and gamepad input mirror
   * onto the throttle: pressing rise (space / R2) pushes the handle to the
   * top, dive (shift / L2) to the bottom, the same way the up/down buttons
   * light up. The pilot's own drag and keyboard-arrow math still run off
   * `value` alone, so holding a manual position stays exact.
   */
  driven?: number;
  /** Fired with the new value whenever the handle moves. */
  onChange: (z: number) => void;
  /** True while spectating: the lever is shown but cannot be moved. */
  disabled: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  /** Map a pointer's vertical position to a lever value. Top of track is +1. */
  const valueFromClientY = useCallback((clientY: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const fromTop = (clientY - rect.top) / rect.height; // 0 top .. 1 bottom
    return clampZ(1 - fromTop * 2);
  }, []);

  /** Report a value if it differs from the current one. */
  const commit = useCallback(
    (z: number) => {
      if (z !== value) onChange(z);
    },
    [value, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    // Capture the pointer so the drag keeps tracking outside the track.
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    commit(valueFromClientY(e.clientY));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    // Stop following a pointer whose button release we never saw.
    if (e.buttons === 0) {
      endDrag();
      return;
    }
    commit(valueFromClientY(e.clientY));
  };

  /** End the drag, snapping to neutral when the handle sits near center. */
  const endDrag = useCallback(() => {
    setDragging(false);
    if (Math.abs(value) < CENTER_SNAP && value !== 0) onChange(0);
  }, [value, onChange]);

  const handlePointerEnd = () => {
    if (dragging) endDrag();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 0.25 : 0.1;
    let next: number;
    switch (e.key) {
      case "ArrowUp":
      case "ArrowRight":
        next = value + step;
        break;
      case "ArrowDown":
      case "ArrowLeft":
        next = value - step;
        break;
      case "Home":
        next = 1; // full rise
        break;
      case "End":
        next = -1; // full dive
        break;
      case "Enter":
      case " ":
        next = 0; // back to neutral
        break;
      default:
        // Every other key bubbles on to the window level driving handler.
        return;
    }
    // Keep these keys from also driving the ROV or scrolling the page.
    e.preventDefault();
    e.stopPropagation();
    commit(clampZ(next));
  };

  // Position actually shown on the track: the held value plus whatever
  // keyboard or gamepad is currently pushing, clamped. The drag and keyboard
  // math above deliberately use `value` alone, so external input moves the
  // handle for feedback without disturbing the pilot's held setting.
  const shown = clampZ(value + driven);
  // Handle position: shown +1 sits at the top (0%), -1 at the bottom (100%).
  const handleTopPct = ((1 - shown) / 2) * 100;
  // The fill grows from the center line toward the handle. Its color says
  // which way the ROV is being asked to go: green rising, amber diving,
  // matching the design system's physical color anchors.
  const rising = shown >= 0;
  const fillColor = rising ? "var(--d-green-bright)" : "var(--d-amber-bright)";
  // Light the track border while dragging or while an external source pushes
  // the handle, mirroring how the up/down buttons highlight on any input.
  const externallyDriven = Math.abs(driven) > 0.001;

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
        aria-orientation="vertical"
        aria-valuenow={Math.round(value * 100)}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuetext={`${Math.round(value * 100)}%`}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        // Safety net for capture losses that pointerup never reports.
        onLostPointerCapture={handlePointerEnd}
        onKeyDown={handleKeyDown}
        style={{
          position: "relative",
          width: TRACK_WIDTH,
          height: TRACK_HEIGHT,
          borderRadius: 8,
          background: "var(--d-card)",
          border: `0.5px solid ${
            dragging || externallyDriven
              ? "var(--d-blue-bright)"
              : "var(--d-border-bright)"
          }`,
          boxShadow: "inset 0 0 10px rgba(0,0,0,0.45)",
          cursor: disabled ? "default" : "pointer",
          touchAction: "none", // we own the drag on touch, no page scroll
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
            pointerEvents: "none",
          }}
        />

        {/* Fill from the center line to the handle, direction colored */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 6,
            right: 6,
            top: rising ? `${handleTopPct}%` : "50%",
            height: `${Math.abs(handleTopPct - 50)}%`,
            background: fillColor,
            opacity: 0.35,
            borderRadius: 3,
            transition: dragging ? "none" : "top 0.14s ease, height 0.14s ease",
            pointerEvents: "none",
          }}
        />

        {/* The handle */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 3,
            right: 3,
            top: `${handleTopPct}%`,
            height: HANDLE_HEIGHT,
            marginTop: -HANDLE_HEIGHT / 2,
            borderRadius: 4,
            background:
              "linear-gradient(180deg, var(--d-blue-bright), var(--d-blue))",
            border: "0.5px solid var(--d-blue-bright)",
            boxShadow: "0 2px 5px rgba(0,0,0,0.5)",
            transition: dragging ? "none" : "top 0.14s ease",
          }}
        />
      </div>

      {/* Tracked-uppercase caption, matching the HUD's section labels */}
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
