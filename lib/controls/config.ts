/**
 * lib/controls/config.ts
 *
 * The controls-config model: one JSON object that fully describes a pilot
 * control setup. The two familiar presets (Basic and Advanced) are built-in,
 * read-only instances of this same shape, and custom setups made in the
 * controls editor are stored in Supabase (control_configs.config) and shared
 * by copy. The database treats the blob as opaque; this module owns the
 * schema, its validation, and the pure helpers that translate between the
 * two wire tiers (protocol.md sections 3.1 and 3.2).
 *
 * Shape of a config:
 *   - Two zones, mirroring the controls bar: "horizontal" (drive) and
 *     "vertical" (depth). Each zone picks a widget: on/off buttons
 *     ("pad" / "buttons") or an analog control ("joystick" / "lever").
 *   - Each zone carries one binding per direction slot. A binding says what
 *     the control shows (label), which keys drive it (keys), and what
 *     command string goes on the wire (command). Slots are semantic
 *     directions, so each has an intrinsic axes vector: renaming "forward"
 *     to "endavant" changes the wire string but never the physics.
 *
 * Axis convention (matches the reference firmware, see control mapping notes):
 *   x = surge (forward +), z = heave (rise +), yaw = turn (right +).
 *   y (sway) is left neutral: the default three-motor ROV cannot strafe.
 *
 * STOP is deliberately NOT part of the config. It always exists on the HUD
 * and always sends the literal "stop" command plus all-neutral axes.
 */

import type { Dictionary } from "@/app/[lang]/dictionaries";

// ─── Axes ─────────────────────────────────────────────────────────────────────

/** A full axes vector as sent on the wire. */
export interface Axes {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** The all-neutral vector. Spread it to make fresh copies. */
export const NEUTRAL_AXES: Axes = { x: 0, y: 0, z: 0, yaw: 0 };

/**
 * Below this magnitude an axes vector counts as centered and translates to
 * "stop". Keeps tiny joystick wobbles near the center from flip-flopping
 * between commands.
 */
export const AXES_DEAD_ZONE = 0.15;

// ─── Config shape ─────────────────────────────────────────────────────────────

export type HorizontalSlot = "forward" | "backward" | "left" | "right";
export type VerticalSlot = "up" | "down";
export type ControlSlot = HorizontalSlot | VerticalSlot;

export const HORIZONTAL_SLOTS: HorizontalSlot[] = [
  "forward",
  "backward",
  "left",
  "right",
];
export const VERTICAL_SLOTS: VerticalSlot[] = ["up", "down"];
export const ALL_SLOTS: ControlSlot[] = [...HORIZONTAL_SLOTS, ...VERTICAL_SLOTS];

/** What one direction slot shows, listens to, and sends. */
export interface ControlBinding {
  /** Text shown on the button and used for accessibility labels. */
  label: string;
  /** KeyboardEvent.key values that drive this slot (empty is allowed). */
  keys: string[];
  /** The command string sent on the wire when this slot activates. */
  command: string;
}

export type HorizontalWidget = "pad" | "joystick";
export type VerticalWidget = "buttons" | "lever";

export interface ControlsConfig {
  /** Schema version. Unknown fields are ignored, like the wire protocol. */
  v: 1;
  /** Display name shown in the picker and the editor. */
  name: string;
  horizontal: {
    widget: HorizontalWidget;
    bindings: Record<HorizontalSlot, ControlBinding>;
  };
  vertical: {
    widget: VerticalWidget;
    bindings: Record<VerticalSlot, ControlBinding>;
  };
}

/** A config as stored in Supabase, already validated. */
export interface SavedControlsConfig {
  id: string;
  name: string;
  config: ControlsConfig;
}

/**
 * What the pilot has selected as active: one of the two built-ins, or the
 * uuid of a saved custom config.
 */
export type ActiveConfigId = "basic" | "advanced" | string;

/** localStorage key remembering the pilot's active config per device. */
export const ACTIVE_CONFIG_STORAGE_KEY = "roboreach.activeControls";

// Validation limits, shared with the editor's inputs.
export const MAX_NAME_LENGTH = 60;
export const MAX_LABEL_LENGTH = 14;
export const MAX_COMMAND_LENGTH = 32;
export const MAX_KEYS_PER_SLOT = 3;

// ─── Slot physics (never editable) ────────────────────────────────────────────

/**
 * The canonical axes contribution of each slot at full deflection. This is
 * the physics of a direction and is intentionally not part of the editable
 * config: whatever a slot is renamed to, "forward" still means surge +1.
 */
const SLOT_AXES: Record<ControlSlot, Partial<Axes>> = {
  forward: { x: 1 },
  backward: { x: -1 },
  left: { yaw: -1 },
  right: { yaw: 1 },
  up: { z: 1 },
  down: { z: -1 },
};

/** Full axes vector for a slot at full deflection (null means neutral). */
export function slotAxes(slot: ControlSlot | null): Axes {
  return slot === null ? { ...NEUTRAL_AXES } : { ...NEUTRAL_AXES, ...SLOT_AXES[slot] };
}

/**
 * Resolve a continuous axes vector to the single closest direction slot, so
 * a firmware that only reads command strings still follows an analog input
 * in roughly the right direction. The axis with the largest magnitude wins
 * and its sign picks the slot; a vector fully inside the dead zone resolves
 * to null (neutral).
 */
export function dominantSlot(axes: Axes): ControlSlot | null {
  const ax = Math.abs(axes.x);
  const az = Math.abs(axes.z);
  const ayaw = Math.abs(axes.yaw);

  if (Math.max(ax, az, ayaw) < AXES_DEAD_ZONE) return null;

  // Largest magnitude wins. Ties resolve in x, z, yaw order, which only
  // matters on exact diagonals.
  if (ax >= az && ax >= ayaw) return axes.x > 0 ? "forward" : "backward";
  if (az >= ayaw) return axes.z > 0 ? "up" : "down";
  return axes.yaw > 0 ? "right" : "left";
}

// ─── Config lookups ───────────────────────────────────────────────────────────

/** The binding a config assigns to a slot. */
export function bindingFor(
  config: ControlsConfig,
  slot: ControlSlot
): ControlBinding {
  return slot === "up" || slot === "down"
    ? config.vertical.bindings[slot]
    : config.horizontal.bindings[slot];
}

/**
 * The wire command for a slot under a config, with null (neutral) mapping to
 * the universal "stop". This is what makes renamed commands work end to end:
 * a joystick pointing forward sends whatever the forward slot was renamed to.
 */
export function commandForSlot(
  config: ControlsConfig,
  slot: ControlSlot | null
): string {
  return slot === null ? "stop" : bindingFor(config, slot).command;
}

/**
 * Key-to-slot map for the keyboard hook. Every zone contributes its keys,
 * whichever widget it uses: the keyboard is always a valid way to drive.
 * When a zone shows an analog widget (joystick / lever), keyboard input still
 * works and the widget mirrors it on screen (the parent sums the sources and
 * feeds the result back to the widget for display), so the two input paths
 * add together instead of fighting.
 */
export function buildKeyMap(
  config: ControlsConfig
): Record<string, ControlSlot> {
  const map: Record<string, ControlSlot> = {};
  const add = (slots: ControlSlot[]) => {
    for (const slot of slots) {
      for (const raw of bindingFor(config, slot).keys) {
        // Canonical form: single characters lowercased, named keys as-is.
        // Matches the lookup the keyboard hook performs.
        const key = raw.length === 1 ? raw.toLowerCase() : raw;
        // First slot to claim a key wins (validation already deduplicates).
        if (!(key in map)) map[key] = slot;
      }
    }
  };
  add(HORIZONTAL_SLOTS);
  add(VERTICAL_SLOTS);
  return map;
}

// ─── Built-in presets ─────────────────────────────────────────────────────────

/** The protocol's default command string for each slot. */
export const DEFAULT_COMMANDS: Record<ControlSlot, string> = {
  forward: "forward",
  backward: "backward",
  left: "left",
  right: "right",
  up: "up",
  down: "down",
};

/** The default key bindings, matching the original keyboard map. */
export const DEFAULT_KEYS: Record<ControlSlot, string[]> = {
  forward: ["w", "ArrowUp"],
  backward: ["s", "ArrowDown"],
  left: ["a", "ArrowLeft"],
  right: ["d", "ArrowRight"],
  up: [" "],
  down: ["Shift"],
};

/**
 * The two built-in presets, expressed as regular configs. Labels come from
 * the dictionary so built-ins follow the page language, which is also why
 * this is a function instead of a constant. Custom configs carry literal
 * labels instead (the student wrote them).
 */
export function getBuiltinConfigs(pilot: Dictionary["pilot"]): {
  basic: ControlsConfig;
  advanced: ControlsConfig;
} {
  const labels: Record<ControlSlot, string> = {
    forward: pilot.fwd,
    backward: pilot.back_btn,
    left: pilot.left,
    right: pilot.right,
    up: pilot.up,
    down: pilot.down,
  };

  const bindings = <S extends ControlSlot>(slots: S[]) =>
    Object.fromEntries(
      slots.map((slot) => [
        slot,
        {
          label: labels[slot],
          keys: [...DEFAULT_KEYS[slot]],
          command: DEFAULT_COMMANDS[slot],
        },
      ])
    ) as Record<S, ControlBinding>;

  return {
    basic: {
      v: 1,
      name: pilot.presetBasic,
      horizontal: { widget: "pad", bindings: bindings(HORIZONTAL_SLOTS) },
      vertical: { widget: "buttons", bindings: bindings(VERTICAL_SLOTS) },
    },
    advanced: {
      v: 1,
      name: pilot.presetAdvanced,
      horizontal: { widget: "joystick", bindings: bindings(HORIZONTAL_SLOTS) },
      vertical: { widget: "lever", bindings: bindings(VERTICAL_SLOTS) },
    },
  };
}

// ─── Validation ───────────────────────────────────────────────────────────────

/**
 * Normalize untrusted data (Supabase blob, imported file, share copy) into a
 * valid ControlsConfig, or null when it is not usable. Guarantees after a
 * non-null return:
 *   - every slot has a binding with a trimmed non-empty command
 *   - lengths are inside the MAX_* limits
 *   - no key is bound to two slots (later claims are dropped)
 *   - the result is a fresh deep copy (safe to mutate in the editor)
 */
export function validateControlsConfig(raw: unknown): ControlsConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;

  const name =
    typeof r.name === "string" && r.name.trim().length > 0
      ? r.name.trim().slice(0, MAX_NAME_LENGTH)
      : null;
  if (name === null) return null;

  const horizontal = r.horizontal as Record<string, unknown> | undefined;
  const vertical = r.vertical as Record<string, unknown> | undefined;
  const hWidget = horizontal?.widget;
  const vWidget = vertical?.widget;
  if (hWidget !== "pad" && hWidget !== "joystick") return null;
  if (vWidget !== "buttons" && vWidget !== "lever") return null;

  // Keys already claimed by an earlier slot, to drop duplicates.
  const seenKeys = new Set<string>();

  const readBinding = (
    zone: Record<string, unknown> | undefined,
    slot: ControlSlot
  ): ControlBinding | null => {
    const bindings = zone?.bindings as Record<string, unknown> | undefined;
    const b = bindings?.[slot] as Record<string, unknown> | undefined;
    if (typeof b !== "object" || b === null) return null;

    const command =
      typeof b.command === "string" && b.command.trim().length > 0
        ? b.command.trim().slice(0, MAX_COMMAND_LENGTH)
        : null;
    if (command === null) return null;

    const label =
      typeof b.label === "string" && b.label.trim().length > 0
        ? b.label.trim().slice(0, MAX_LABEL_LENGTH)
        : slot.toUpperCase();

    const keys: string[] = [];
    if (Array.isArray(b.keys)) {
      for (const k of b.keys) {
        if (typeof k !== "string" || k.length === 0 || k.length > 20) continue;
        if (seenKeys.has(k)) continue;
        seenKeys.add(k);
        keys.push(k);
        if (keys.length >= MAX_KEYS_PER_SLOT) break;
      }
    }

    return { label, keys, command };
  };

  const hBindings = {} as Record<HorizontalSlot, ControlBinding>;
  for (const slot of HORIZONTAL_SLOTS) {
    const b = readBinding(horizontal, slot);
    if (b === null) return null;
    hBindings[slot] = b;
  }
  const vBindings = {} as Record<VerticalSlot, ControlBinding>;
  for (const slot of VERTICAL_SLOTS) {
    const b = readBinding(vertical, slot);
    if (b === null) return null;
    vBindings[slot] = b;
  }

  return {
    v: 1,
    name,
    horizontal: { widget: hWidget, bindings: hBindings },
    vertical: { widget: vWidget, bindings: vBindings },
  };
}
