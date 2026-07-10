/**
 * hooks/use-gamepad-controls.ts
 *
 * Console game controller (Gamepad API) input for the pilot HUD.
 *
 * The mapping is fixed and built in. It is deliberately NOT part of the
 * controls config: like slot physics (lib/controls/config.ts), a stick
 * pushed forward always means "surge +1" no matter what the active config
 * renamed its commands to. The HUD's unified emit path resolves the merged
 * axes vector to the active config's command string, so renamed commands
 * still reach the wire from a gamepad with no extra work here.
 *
 * Standard-layout mapping (https://w3c.github.io/gamepad/#remapping):
 *   - Left stick horizontal (axes[0])          -> yaw (turn), proportional
 *   - Left stick vertical (axes[1], inverted)  -> x (surge), proportional
 *   - R2 / RT trigger (buttons[7])             -> z rise, proportional
 *   - L2 / LT trigger (buttons[6])             -> z dive (net z = R2 - L2)
 *   - D-pad (buttons[12..15])                  -> digital full-deflection x / yaw
 *   - B / Circle (buttons[1])                  -> emergency STOP (edge-triggered)
 *
 * The Gamepad API is poll-only: navigator.getGamepads() returns snapshots,
 * so while a pad is connected this hook runs a requestAnimationFrame loop.
 * It only invokes onAxesChange when a value actually changed, so an idle
 * controller costs nothing downstream (and the connection hook throttles
 * the wire to ~10 Hz anyway).
 *
 * Failsafe: whenever input stops being trustworthy (pad disconnects, the
 * hook is disabled, the component unmounts) one final all-neutral vector is
 * emitted, so a deflected stick can never strand a moving ROV.
 */

"use client";

import { useEffect, useRef } from "react";
import { AXES_DEAD_ZONE } from "@/lib/controls/config";

/** The gamepad's contribution to the merged axes vector (y is never driven). */
export interface GamepadAxes {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Triggers can rest slightly depressed on worn controllers, so they get a
 * small dead zone of their own (sticks use AXES_DEAD_ZONE radially).
 */
const TRIGGER_DEAD_ZONE = 0.05;

/** Changes smaller than this are noise and not worth re-emitting. */
const EPSILON = 0.01;

/** Standard-mapping button indices used by the fixed mapping. */
const BTN_STOP = 1; // B on Xbox, Circle on PlayStation
const BTN_LT = 6; // left trigger (dive)
const BTN_RT = 7; // right trigger (rise)
const BTN_DPAD_UP = 12;
const BTN_DPAD_DOWN = 13;
const BTN_DPAD_LEFT = 14;
const BTN_DPAD_RIGHT = 15;

interface UseGamepadControlsOptions {
  /**
   * Called with the pad's current {x, z, yaw} contribution whenever it
   * changes (including the final all-neutral failsafe emit).
   */
  onAxesChange: (axes: GamepadAxes) => void;
  /** Called once per press of the STOP button (B / Circle). */
  onStop: () => void;
  /** Called when a controller becomes available / goes away, for the HUD badge. */
  onConnectedChange: (connected: boolean) => void;
  /** Set to false to suspend gamepad input (e.g. while spectating). */
  enabled?: boolean;
}

/**
 * Apply a radial dead zone to a 2D stick and rescale, so output ramps
 * smoothly from 0 just outside the dead zone up to 1 at full deflection
 * (a plain cutoff would make the ROV jump from standstill to 15% thrust).
 */
function applyStickDeadZone(h: number, v: number): { h: number; v: number } {
  const mag = Math.hypot(h, v);
  if (mag < AXES_DEAD_ZONE) return { h: 0, v: 0 };
  const scaled = Math.min(1, (mag - AXES_DEAD_ZONE) / (1 - AXES_DEAD_ZONE));
  return { h: (h / mag) * scaled, v: (v / mag) * scaled };
}

/**
 * Attaches gamepad listeners and, while a controller is connected, polls it
 * every animation frame. Safe to call unconditionally: does nothing
 * server-side or in browsers without the Gamepad API.
 */
export function useGamepadControls({
  onAxesChange,
  onStop,
  onConnectedChange,
  enabled = true,
}: UseGamepadControlsOptions): void {
  // Stable refs so the effect never needs re-running when the parent
  // re-renders (same pattern as use-keyboard-controls).
  const onAxesChangeRef = useRef(onAxesChange);
  const onStopRef = useRef(onStop);
  const onConnectedChangeRef = useRef(onConnectedChange);
  useEffect(() => {
    onAxesChangeRef.current = onAxesChange;
    onStopRef.current = onStop;
    onConnectedChangeRef.current = onConnectedChange;
  });

  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator === "undefined" || !navigator.getGamepads) return;

    let rafId: number | null = null;
    let connected = false;
    // Last values handed to the parent, to skip no-change frames.
    let last: GamepadAxes = { x: 0, z: 0, yaw: 0 };
    // Whether STOP was down on the previous frame (edge-triggering).
    let stopWasDown = false;

    /** Report connection state to the parent only on actual transitions. */
    const setConnected = (next: boolean) => {
      if (connected === next) return;
      connected = next;
      onConnectedChangeRef.current(next);
    };

    /** Emit a vector if it differs from the last one sent. */
    const emit = (axes: GamepadAxes) => {
      if (
        Math.abs(axes.x - last.x) < EPSILON &&
        Math.abs(axes.z - last.z) < EPSILON &&
        Math.abs(axes.yaw - last.yaw) < EPSILON
      ) {
        return;
      }
      last = axes;
      onAxesChangeRef.current(axes);
    };

    /** Failsafe: force the contribution back to neutral. */
    const emitNeutral = () => {
      if (last.x === 0 && last.z === 0 && last.yaw === 0) return;
      last = { x: 0, z: 0, yaw: 0 };
      onAxesChangeRef.current(last);
    };

    /**
     * The first pad still physically present, preferring one the browser
     * recognised as standard layout (getGamepads() keeps null holes for
     * disconnected indices).
     */
    const pickPad = (): Gamepad | null => {
      const pads = navigator.getGamepads();
      let fallback: Gamepad | null = null;
      for (const pad of pads) {
        if (!pad || !pad.connected) continue;
        if (pad.mapping === "standard") return pad;
        fallback = fallback ?? pad;
      }
      return fallback;
    };

    /** One polling step: read the pad, translate, emit. */
    const poll = () => {
      const pad = pickPad();
      if (!pad) {
        // The last pad went away mid-loop: neutralise and stop polling
        // until a gamepadconnected event starts us again.
        setConnected(false);
        emitNeutral();
        stopWasDown = false;
        rafId = null;
        return;
      }
      setConnected(true);

      // Left stick: vertical is negative-up in the Gamepad API, so invert
      // to get surge forward = +1. Radial dead zone with rescaling.
      const stick = applyStickDeadZone(pad.axes[0] ?? 0, -(pad.axes[1] ?? 0));

      // Triggers: net heave is rise minus dive, each past its dead zone.
      const trigger = (i: number) => {
        const v = pad.buttons[i]?.value ?? 0;
        return v > TRIGGER_DEAD_ZONE ? v : 0;
      };
      let z = trigger(BTN_RT) - trigger(BTN_LT);

      // D-pad: digital full deflection, for pilots who prefer buttons.
      // Opposite directions cancel out, matching how sums clamp elsewhere.
      let x = stick.v;
      let yaw = stick.h;
      if (pad.buttons[BTN_DPAD_UP]?.pressed) x += 1;
      if (pad.buttons[BTN_DPAD_DOWN]?.pressed) x -= 1;
      if (pad.buttons[BTN_DPAD_RIGHT]?.pressed) yaw += 1;
      if (pad.buttons[BTN_DPAD_LEFT]?.pressed) yaw -= 1;

      const clamp = (v: number) => Math.min(1, Math.max(-1, v));
      x = clamp(x);
      z = clamp(z);
      yaw = clamp(yaw);

      // STOP (B / Circle): edge-triggered, one call per physical press.
      const stopDown = pad.buttons[BTN_STOP]?.pressed ?? false;
      if (stopDown && !stopWasDown) {
        // Reset our own contribution first so the next frame's reading
        // does not immediately re-drive the ROV out of the stop.
        last = { x: 0, z: 0, yaw: 0 };
        onStopRef.current();
      } else {
        emit({ x, z, yaw });
      }
      stopWasDown = stopDown;

      rafId = requestAnimationFrame(poll);
    };

    /** Start the polling loop if it is not already running. */
    const startPolling = () => {
      if (rafId === null) rafId = requestAnimationFrame(poll);
    };

    // Browsers only surface a gamepad after the user presses something on
    // it, so this event doubles as the "pilot picked up the controller"
    // signal. Also probe once on mount for the page-reload case where the
    // pad is already known to the browser.
    const handleConnected = () => startPolling();
    const handleDisconnected = () => {
      // poll() will notice on its next frame; if the loop was somehow not
      // running, reflect the state right away.
      if (rafId === null && !pickPad()) {
        setConnected(false);
        emitNeutral();
      }
    };
    window.addEventListener("gamepadconnected", handleConnected);
    window.addEventListener("gamepaddisconnected", handleDisconnected);
    if (pickPad()) startPolling();

    return () => {
      window.removeEventListener("gamepadconnected", handleConnected);
      window.removeEventListener("gamepaddisconnected", handleDisconnected);
      if (rafId !== null) cancelAnimationFrame(rafId);
      // Failsafe on unmount / disable: never leave a stale contribution.
      emitNeutral();
      setConnected(false);
    };
  }, [enabled]);
}
