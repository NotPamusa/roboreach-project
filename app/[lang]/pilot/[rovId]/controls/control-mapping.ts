/**
 * controls/control-mapping.ts
 *
 * Pure translation helpers that keep the two control tiers (command and axes)
 * in sync, so a pilot can drive the ROV regardless of how the firmware is
 * written (reading `command` strings, or mixing `axes`, or both). See
 * documentation/ws-communication/protocol.md sections 3.1 and 3.2.
 *
 * The rule is symmetric:
 *   - A named command (forward, up, ...) has one canonical axes vector, so the
 *     Basic preset can send both at once (commandToAxes).
 *   - A joystick's continuous axes vector resolves to the single most similar
 *     command, so the Advanced preset can send both at once (axesToCommand).
 *
 * Axis convention (from the protocol table, "surge + sway" mapping):
 *   x = surge  (forward +, backward -)
 *   y = sway   (strafe right +, strafe left -)
 *   z = heave  (rise +, dive -)
 *   yaw is left at neutral by the default presets.
 */

import type { AxesInput } from "../hooks/use-rov-connection";
import type { DefaultAction } from "@/relay/types";

/**
 * The canonical axes vector for each named default action. Full deflection on
 * the one axis the action maps to; every other axis stays neutral (0). "stop"
 * and any unmapped action zero everything.
 */
export function commandToAxes(action: DefaultAction): AxesInput {
  switch (action) {
    case "forward":
      return { x: 1, y: 0, z: 0, yaw: 0 };
    case "backward":
      return { x: -1, y: 0, z: 0, yaw: 0 };
    case "right":
      return { x: 0, y: 1, z: 0, yaw: 0 };
    case "left":
      return { x: 0, y: -1, z: 0, yaw: 0 };
    case "up":
      return { x: 0, y: 0, z: 1, yaw: 0 };
    case "down":
      return { x: 0, y: 0, z: -1, yaw: 0 };
    case "stop":
    default:
      return { x: 0, y: 0, z: 0, yaw: 0 };
  }
}

/**
 * Resolve a continuous axes vector to the single most similar named command,
 * so an ROV that only understands `command` strings still moves in roughly the
 * right direction. Picks the axis with the largest magnitude and returns the
 * matching direction; returns "stop" when the whole vector is inside a small
 * dead zone (everything near center).
 *
 * @param deadZone Magnitude below which the vector counts as neutral (0..1).
 */
export function axesToCommand(
  axes: AxesInput,
  deadZone = 0.15
): DefaultAction {
  const x = axes.x ?? 0;
  const y = axes.y ?? 0;
  const z = axes.z ?? 0;

  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);

  // Everything near center -> neutral.
  if (Math.max(ax, ay, az) < deadZone) return "stop";

  // The dominant axis wins; on that axis the sign chooses the direction.
  if (ax >= ay && ax >= az) return x >= 0 ? "forward" : "backward";
  if (ay >= ax && ay >= az) return y >= 0 ? "right" : "left";
  return z >= 0 ? "up" : "down";
}
