/**
 * hooks/use-keyboard-controls.ts
 *
 * Keyboard bindings for the pilot HUD.
 *
 * Hold-to-move semantics with last-pressed-wins reconciliation, as described
 * in documentation/ws-communication/protocol.md section 3.1: the wire carries
 * exactly one active action at a time, so this input layer tracks which keys
 * are physically held and resolves them to a single action.
 *   - On keydown, the new key's action becomes active (last pressed wins)
 *   - On keyup, control falls back to the most recently pressed key that is
 *     still held, or "stop" when none remain
 *
 * Key map (the defaults; a future customization page may remap these):
 *   W / ArrowUp    -> forward
 *   S / ArrowDown  -> backward
 *   A / ArrowLeft  -> left
 *   D / ArrowRight -> right
 *   Space          -> up
 *   Shift          -> down
 *
 * Deduplication: the held-keys list doubles as protection against OS-level
 * key-repeat, so holding a key fires its action exactly once (edge-triggered,
 * per the protocol).
 */

"use client";

import { useEffect, useRef } from "react";
import type { DefaultAction } from "@/relay/types";

/** Maps a KeyboardEvent.key value to a default action (or null if unmapped). */
function keyToAction(key: string): DefaultAction | null {
  switch (key) {
    case "w":
    case "W":
    case "ArrowUp":
      return "forward";
    case "s":
    case "S":
    case "ArrowDown":
      return "backward";
    case "a":
    case "A":
    case "ArrowLeft":
      return "left";
    case "d":
    case "D":
    case "ArrowRight":
      return "right";
    case " ": // Space -> ascend
      return "up";
    case "Shift": // Either shift -> descend
      return "down";
    default:
      return null;
  }
}

interface UseKeyboardControlsOptions {
  /** Called whenever the resolved active action changes. */
  onAction: (action: DefaultAction) => void;
  /** Set to false to suspend keyboard input (e.g. while spectating). */
  enabled?: boolean;
}

/**
 * Attaches window-level keyboard listeners for ROV control.
 * Safe to call unconditionally — does nothing server-side.
 */
export function useKeyboardControls({
  onAction,
  enabled = true,
}: UseKeyboardControlsOptions): void {
  // Keys currently held, in press order, so the most recent survivor can
  // take over when the active key is released.
  const heldKeys = useRef<string[]>([]);

  // The action we last told the parent about, so we never repeat the same
  // action twice in a row (commands are edge-triggered on the wire).
  const activeAction = useRef<DefaultAction | null>(null);

  // Keep a stable ref to onAction so the listeners don't need to be
  // re-attached every time the parent re-renders. The ref is refreshed in
  // its own effect (not during render) so the rules of hooks are respected;
  // onActionRef.current is only read inside the key event handlers, which
  // fire well after this effect has pointed it at the latest callback.
  const onActionRef = useRef(onAction);
  useEffect(() => {
    onActionRef.current = onAction;
  });

  useEffect(() => {
    if (!enabled) return;

    /** Tell the parent about a change, skipping repeats. */
    const emit = (action: DefaultAction) => {
      if (activeAction.current === action) return;
      activeAction.current = action === "stop" ? null : action;
      onActionRef.current(action);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't hijack keyboard shortcuts inside input elements
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      ) {
        return;
      }

      const action = keyToAction(e.key);
      if (!action) return;

      // Suppress OS key-repeat: only react if this key wasn't already held
      if (heldKeys.current.includes(e.key)) return;
      heldKeys.current.push(e.key);

      // Prevent default browser behaviour (e.g. Space scrolling the page)
      e.preventDefault();

      emit(action);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const action = keyToAction(e.key);
      if (!action) return;

      heldKeys.current = heldKeys.current.filter((k) => k !== e.key);

      // Fall back to the most recently pressed key still held, or stop.
      const survivor = heldKeys.current[heldKeys.current.length - 1];
      emit(survivor ? keyToAction(survivor)! : "stop");
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      // Clear held-key state on cleanup (e.g. component unmount)
      heldKeys.current = [];
      activeAction.current = null;
    };
  }, [enabled]);
}
