/**
 * hooks/use-keyboard-controls.ts
 *
 * Keyboard bindings for the pilot HUD.
 *
 * Hold-to-move semantics:
 *   - On keydown → calls onInstruction(direction)
 *   - On keyup   → calls onInstruction("stop")
 *
 * Key map:
 *   W / ArrowUp    → forward
 *   S / ArrowDown  → backward
 *   A / ArrowLeft  → left
 *   D / ArrowRight → right
 *   Space          → up
 *   Shift          → down
 *
 * Deduplication: a Set tracks which keys are currently held so that OS-level
 * key-repeat events don't spam the server with duplicate instructions.
 */

"use client";

import { useEffect, useRef } from "react";
import type { Instruction } from "@/relay/types";

/** Maps a KeyboardEvent.key value to an ROV Instruction (or null if unmapped). */
function keyToInstruction(key: string): Instruction | null {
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
    case " ": // Space → ascend
      return "up";
    case "Shift": // Either shift → descend
      return "down";
    default:
      return null;
  }
}

interface UseKeyboardControlsOptions {
  /** Called whenever the active instruction changes. */
  onInstruction: (instruction: Instruction) => void;
  /** Set to false to temporarily suspend keyboard input (e.g. when a modal is open). */
  enabled?: boolean;
}

/**
 * Attaches window-level keyboard listeners for ROV control.
 * Safe to call unconditionally — does nothing server-side.
 */
export function useKeyboardControls({
  onInstruction,
  enabled = true,
}: UseKeyboardControlsOptions): void {
  // Track which instruction-keys are currently held to suppress OS key-repeat
  const heldKeys = useRef<Set<string>>(new Set());

  // Keep a stable ref to onInstruction so the listeners don't need to be
  // re-attached every time the parent re-renders.
  const onInstructionRef = useRef(onInstruction);
  onInstructionRef.current = onInstruction;

  useEffect(() => {
    if (!enabled) return;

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

      const instruction = keyToInstruction(e.key);
      if (!instruction) return;

      // Suppress OS key-repeat: only fire if this key wasn't already held
      if (heldKeys.current.has(e.key)) return;
      heldKeys.current.add(e.key);

      // Prevent default browser behaviour (e.g. Space scrolling the page)
      e.preventDefault();

      onInstructionRef.current(instruction);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const instruction = keyToInstruction(e.key);
      if (!instruction) return;

      heldKeys.current.delete(e.key);

      // Only send stop when no other movement key is still held
      if (heldKeys.current.size === 0) {
        onInstructionRef.current("stop");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      // Clear held-key state on cleanup (e.g. component unmount)
      heldKeys.current.clear();
    };
  }, [enabled]);
}
