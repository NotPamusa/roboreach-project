/**
 * components/controls/joystick.tsx
 *
 * The 360 degree analog drive control, used by the pilot HUD (Advanced
 * preset and custom configs) and by the controls editor's live preview.
 * Dragging the knob anywhere
 * inside the ring produces a continuous vector:
 *
 *   screen up / down    -> x   (surge: forward +1, backward -1)
 *   screen right / left -> yaw (turn: right +1, left -1)
 *
 * The vector is clamped to the unit circle so a corner drag never asks for
 * more than full power, and the knob springs back to center on release,
 * emitting one onRelease so the parent can return the ROV to neutral.
 *
 * Built as a custom pointer control styled with the deep-sea CSS variables
 * (see documentation/design/design-notes.md): no native input maps to a two
 * dimensional analog stick. The parent owns throttling and the wire format;
 * this component only reports positions.
 */

"use client";

import { useCallback, useRef, useState } from "react";

/** Ring diameter in px. The knob travel below is derived from it. */
const RING_SIZE = 112;
/** Knob diameter in px. */
const KNOB_SIZE = 40;
/** How far (px) the knob center may move from the ring center. */
const KNOB_TRAVEL = (RING_SIZE - KNOB_SIZE) / 2 - 2;

export function Joystick({
  label,
  onChange,
  onRelease,
  disabled,
}: {
  /** Tracked-uppercase caption shown under the ring. */
  label: string;
  /** Fired on every knob move with the clamped vector (x surge, yaw turn). */
  onChange: (x: number, yaw: number) => void;
  /** Fired once when the knob is released and springs back to center. */
  onRelease: () => void;
  /** True while spectating: the knob is shown but cannot be grabbed. */
  disabled: boolean;
}) {
  const ringRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  // Knob offset from center as a fraction of the travel radius, clamped to
  // the unit circle. Screen coordinates: right and down are positive.
  const [knob, setKnob] = useState({ right: 0, down: 0 });

  /** Convert a pointer position into the knob offset and report the vector. */
  const track = useCallback(
    (clientX: number, clientY: number) => {
      const el = ringRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();

      // Offset from the ring center, normalized so 1 means full deflection.
      let right = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      let down = (clientY - (rect.top + rect.height / 2)) / (rect.height / 2);

      // Clamp to the unit circle: a drag past the rim keeps the direction but
      // caps the magnitude at full power.
      const mag = Math.hypot(right, down);
      if (mag > 1) {
        right /= mag;
        down /= mag;
      }

      setKnob({ right, down });
      // Screen up means forward, so surge is the negated vertical offset.
      onChange(-down, right);
    },
    [onChange]
  );

  /** Spring the knob back to center and tell the parent exactly once. */
  const release = useCallback(() => {
    setDragging(false);
    setKnob({ right: 0, down: 0 });
    onRelease();
  }, [onRelease]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    // Capture the pointer so the drag keeps tracking outside the ring.
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    track(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    // If the button was let go where we could not see it (outside the window,
    // for example), stop following a pointer that is no longer pressed.
    if (e.buttons === 0) {
      release();
      return;
    }
    track(e.clientX, e.clientY);
  };

  const handlePointerEnd = () => {
    if (dragging) release();
  };

  const active = dragging && !disabled;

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
        ref={ringRef}
        // No ARIA widget role fits a two dimensional analog stick, so the
        // ring is exposed as a labelled application region whose label
        // carries the live deflection for assistive tech.
        role="application"
        aria-label={`${label}: surge ${(-knob.down).toFixed(2)}, turn ${knob.right.toFixed(2)}`}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        // The browser can revoke pointer capture in ways pointerup never
        // reports (tab switch, for one), so this is the safety net that
        // always recenters the knob.
        onLostPointerCapture={handlePointerEnd}
        style={{
          position: "relative",
          width: RING_SIZE,
          height: RING_SIZE,
          borderRadius: "50%",
          background:
            "radial-gradient(circle at 50% 42%, rgba(26,110,181,0.14), var(--d-card) 75%)",
          border: `0.5px solid ${
            active ? "var(--d-blue-bright)" : "var(--d-border-bright)"
          }`,
          boxShadow: active
            ? "0 0 10px rgba(42,142,232,0.35), inset 0 0 14px rgba(0,0,0,0.45)"
            : "inset 0 0 14px rgba(0,0,0,0.45)",
          cursor: disabled ? "default" : active ? "grabbing" : "grab",
          touchAction: "none", // we own the drag on touch, no page scroll
          transition: "border-color 0.15s, box-shadow 0.15s",
        }}
      >
        {/* Crosshair guides marking the four cardinal directions */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            opacity: 0.45,
            pointerEvents: "none",
            backgroundImage:
              "linear-gradient(0deg, transparent calc(50% - 0.5px), var(--d-border) 50%, transparent calc(50% + 0.5px))," +
              "linear-gradient(90deg, transparent calc(50% - 0.5px), var(--d-border) 50%, transparent calc(50% + 0.5px))",
          }}
        />

        {/* Inner ring marking roughly half deflection, a depth gauge touch */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: "25%",
            borderRadius: "50%",
            border: "0.5px solid var(--d-border)",
            opacity: 0.5,
            pointerEvents: "none",
          }}
        />

        {/* The knob itself, offset by the current deflection */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: KNOB_SIZE,
            height: KNOB_SIZE,
            marginLeft: -KNOB_SIZE / 2,
            marginTop: -KNOB_SIZE / 2,
            borderRadius: "50%",
            transform: `translate(${knob.right * KNOB_TRAVEL}px, ${knob.down * KNOB_TRAVEL}px)`,
            background:
              "radial-gradient(circle at 38% 32%, var(--d-blue-bright), var(--d-blue))",
            border: "0.5px solid var(--d-blue-bright)",
            boxShadow: "0 2px 6px rgba(0,0,0,0.5)",
            // The spring-back animation only runs when nothing is dragging;
            // during a drag the knob must stick to the pointer.
            transition: dragging ? "none" : "transform 0.18s ease",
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
