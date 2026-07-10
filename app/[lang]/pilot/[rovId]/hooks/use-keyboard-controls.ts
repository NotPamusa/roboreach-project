/**
 * hooks/use-keyboard-controls.ts
 *
 * Keyboard bindings for the pilot HUD, driven by the active controls config
 * (lib/controls/config.ts): the caller passes a key-to-slot map built from
 * the config, so rebound keys and renamed commands work without touching
 * this hook.
 *
 * Hold-to-move semantics with last-pressed-wins reconciliation, as described
 * in documentation/ws-communication/protocol.md section 3.1: the wire carries
 * exactly one active action at a time, so this input layer tracks which keys
 * are physically held and resolves them to a single direction slot.
 *   - On keydown, the new key's slot becomes active (last pressed wins)
 *   - On keyup, control falls back to the most recently pressed key that is
 *     still held, or null (neutral) when none remain
 *
 * Deduplication: the held-keys list doubles as protection against OS-level
 * key-repeat, so holding a key fires its slot exactly once (edge-triggered,
 * per the protocol).
 */

"use client";

import { useEffect, useRef } from "react";
import type { ControlSlot } from "@/lib/controls/config";

interface UseKeyboardControlsOptions {
  /**
   * Maps KeyboardEvent.key values to direction slots. Built from the active
   * config with buildKeyMap(). Single-character keys are matched
   * case-insensitively (so caps lock does not strand the pilot).
   */
  keyMap: Record<string, ControlSlot>;
  /** Called whenever the resolved active slot changes; null means neutral. */
  onSlotChange: (slot: ControlSlot | null) => void;
  /** Set to false to suspend keyboard input (e.g. while spectating). */
  enabled?: boolean;
}

/**
 * Attaches window-level keyboard listeners for ROV control.
 * Safe to call unconditionally — does nothing server-side.
 */
export function useKeyboardControls({
  keyMap,
  onSlotChange,
  enabled = true,
}: UseKeyboardControlsOptions): void {
  // Keys currently held, in press order, so the most recent survivor can
  // take over when the active key is released. Stored in canonical form
  // (see canon below).
  const heldKeys = useRef<string[]>([]);

  // The slot we last told the parent about, so we never repeat the same
  // slot twice in a row (commands are edge-triggered on the wire).
  const activeSlot = useRef<ControlSlot | null>(null);

  // Stable refs so the listeners never need re-attaching when the parent
  // re-renders or the config changes. Refreshed in their own effect (not
  // during render) to respect the rules of hooks; both are only read inside
  // the key event handlers, which fire well after the effect has run.
  const onSlotChangeRef = useRef(onSlotChange);
  const keyMapRef = useRef(keyMap);
  useEffect(() => {
    onSlotChangeRef.current = onSlotChange;
    keyMapRef.current = keyMap;
  });

  useEffect(() => {
    if (!enabled) return;

    // Canonical form of a key: single characters lowercased (so "W" from
    // caps lock matches a "w" binding), named keys ("Shift", "ArrowUp",
    // " ") kept as-is.
    const canon = (key: string) => (key.length === 1 ? key.toLowerCase() : key);

    /** Slot bound to a key, or null. Bindings store keys in canonical form. */
    const slotFor = (key: string): ControlSlot | null => {
      const map = keyMapRef.current;
      return map[key] ?? map[canon(key)] ?? null;
    };

    /** Tell the parent about a change, skipping repeats. */
    const emit = (slot: ControlSlot | null) => {
      if (activeSlot.current === slot) return;
      activeSlot.current = slot;
      onSlotChangeRef.current(slot);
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

      const slot = slotFor(e.key);
      if (!slot) return;

      // Suppress OS key-repeat: only react if this key wasn't already held
      const k = canon(e.key);
      if (heldKeys.current.includes(k)) return;
      heldKeys.current.push(k);

      // Prevent default browser behaviour (e.g. Space scrolling the page)
      e.preventDefault();

      emit(slot);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const k = canon(e.key);
      if (!heldKeys.current.includes(k)) return;
      heldKeys.current = heldKeys.current.filter((held) => held !== k);

      // Fall back to the most recently pressed key still held, or neutral.
      const survivor = heldKeys.current[heldKeys.current.length - 1];
      emit(survivor !== undefined ? slotFor(survivor) : null);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      // Clear held-key state on cleanup (e.g. component unmount)
      heldKeys.current = [];
      activeSlot.current = null;
    };
  }, [enabled]);
}
