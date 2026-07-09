/**
 * controls/joystick.tsx
 *
 * A 360-degree analog joystick for the Advanced control preset. Drag the knob
 * anywhere inside the ring; its position becomes an axes vector:
 *   x = surge (up on screen -> forward +, down -> backward -)
 *   y = sway  (right on screen -> strafe right +, left -> strafe left -)
 * The vector is clamped to the unit circle so a corner drag never exceeds full
 * deflection. On release the knob springs back to center and emits neutral.
 *
 * Styled to match the deep-sea instrument look (see AGENTS.md): dark card
 * surface, ocean-blue knob, a tracked-uppercase label. Built as a custom
 * pointer control (not a native input) so it feels like a dive-computer stick.
 *
 * It reports continuous change through onChange(x, y); the parent decides how
 * to throttle and what to send on the wire.
 */

"use client";

import { useCallback, useRef, useState } from "react";

export function Joystick({
  label,
  onChange,
  onRelease,
  disabled,
}: {
  /** Tracked-uppercase caption under the ring. */
  label: string;
  /** Called on every position change with the clamped unit-circle vector. */
  onChange: (x: number, y: number) => void;
  /** Called once when the pointer is released and the knob recenters. */
  onRelease: () => void;
  disabled: boolean;
}) {
  const ringRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  // Knob offset as a fraction of the ring radius (-1..1 per axis, clamped to
  // the unit circle). {0,0} is center / neutral.
  const [pos, setPos] = useState({ dx: 0, dy: 0 });

  /**
   * Map a pointer position to the knob offset and the axes vector, then report.
   * Screen-up is forward (+x), screen-right is strafe-right (+y): dy is negated
   * because CSS y grows downward while surge grows upward.
   */
  const updateFromClientXY = useCallback(
    (clientX: number, clientY: number) => {
      const el = ringRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const radius = rect.width / 2;
      // Offset from center, normalized to the radius.
      let dx = (clientX - (rect.left + radius)) / radius;
      let dy = (clientY - (rect.top + radius)) / radius;

      // Clamp to the unit circle so diagonal drags never exceed full power.
      const mag = Math.hypot(dx, dy);
      if (mag > 1) {
        dx /= mag;
        dy /= mag;
      }

      setPos({ dx, dy });
      // x = surge (screen-up positive -> negate dy), y = sway (screen-right).
      onChange(dx, -dy);
    },
    [onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientXY(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    // If the button was released while off-screen and we missed the up event,
    // recenter now rather than tracking a phantom drag.
    if (e.buttons === 0) {
      recenter(e);
      return;
    }
    updateFromClientXY(e.clientX, e.clientY);
  };

  /** Spring the knob back to center and emit a single neutral update. */
  const recenter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setPos({ dx: 0, dy: 0 });
    onRelease();
  };

  // Knob travel in pixels: the ring has radius 55px, the knob is 44px, so it
  // can move up to ~33px from center before its edge reaches the ring edge.
  const travel = 33;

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
        // A 2D analog control doesn't fit any single-value ARIA widget role,
        // so it is exposed as a labelled application region whose live text
        // reports the current x / y deflection for assistive tech.
        role="application"
        aria-label={`${label}: x ${(-pos.dy).toFixed(2)}, y ${pos.dx.toFixed(2)}`}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={recenter}
        onPointerCancel={recenter}
        onLostPointerCapture={() => {
          // Fallback stop for any capture loss the up/cancel handlers missed.
          if (dragging) {
            setDragging(false);
            setPos({ dx: 0, dy: 0 });
            onRelease();
          }
        }}
        style={{
          position: "relative",
          width: 110,
          height: 110,
          borderRadius: "50%",
          background:
            "radial-gradient(circle at 50% 45%, rgba(26,110,181,0.12), var(--d-card))",
          border: `0.5px solid ${
            dragging ? "var(--d-blue-bright)" : "var(--d-border-bright)"
          }`,
          boxShadow: dragging
            ? "0 0 12px rgba(42,142,232,0.35), inset 0 0 12px rgba(0,0,0,0.4)"
            : "inset 0 0 12px rgba(0,0,0,0.4)",
          cursor: disabled ? "default" : "grab",
          touchAction: "none",
          transition: "border-color 0.15s, box-shadow 0.15s",
        }}
      >
        {/* Crosshair guide lines */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage:
              "linear-gradient(0deg, transparent calc(50% - 0.5px), var(--d-border) 50%, transparent calc(50% + 0.5px)), linear-gradient(90deg, transparent calc(50% - 0.5px), var(--d-border) 50%, transparent calc(50% + 0.5px))",
            borderRadius: "50%",
            opacity: 0.5,
            pointerEvents: "none",
          }}
        />
        {/* Knob */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: 44,
            height: 44,
            borderRadius: "50%",
            marginLeft: -22,
            marginTop: -22,
            transform: `translate(${pos.dx * travel}px, ${pos.dy * travel}px)`,
            background:
              "radial-gradient(circle at 40% 35%, var(--d-blue-bright), var(--d-blue))",
            border: "0.5px solid var(--d-blue-bright)",
            boxShadow: "0 2px 6px rgba(0,0,0,0.5)",
            transition: dragging ? "none" : "transform 0.18s ease",
            cursor: disabled ? "default" : dragging ? "grabbing" : "grab",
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
