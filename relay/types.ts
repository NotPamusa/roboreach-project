/**
 * relay/types.ts
 *
 * Shared message types for the RoboReach WebSocket protocol.
 * This file is the single source of truth for the wire format, imported by
 * both the relay server and the browser (type-only imports, so it adds no
 * runtime weight to the client bundle). Keep it free of dependencies.
 *
 * The authoritative spec is documentation/ws-communication/protocol.md.
 * Every message is a flat JSON object with a `type` field. Unknown types
 * and unknown fields are ignored by all parties, never treated as errors,
 * which is how the protocol stays forward compatible.
 */

/** Protocol version the current codebase speaks. Sent in `register` as `v`. */
export const PROTOCOL_VERSION = 1;

/**
 * Who is registering. `user` is the pilot's browser, `rov` the motor ESP32,
 * and `rovCam` the onboard ESP32-CAM, which registers with the same token as
 * its motor board and then pushes one JPEG frame per binary WS message
 * (see documentation/video/esp32_cam_design.md).
 */
export type Role = 'user' | 'rov' | 'rovCam';

/**
 * An action name carried by a `command` message. Deliberately an open string:
 * the relay never validates it and the firmware owns its meaning, so students
 * can rebind buttons to send custom actions like "climb" or "endavant".
 */
export type RovAction = string;

/**
 * The seven preset actions the pilot page ships with. These are only the
 * defaults for the HUD's buttons and keyboard map. They do NOT constrain the
 * wire format (see RovAction above).
 */
export const DEFAULT_ACTIONS = [
  'forward',
  'backward',
  'left',
  'right',
  'up',
  'down',
  'stop',
] as const;

export type DefaultAction = (typeof DEFAULT_ACTIONS)[number];

/** Machine-readable failure codes sent in `error` messages. */
export type ErrorCode =
  | 'invalid_token' // no ROV row matches the token: fatal, do not retry
  | 'bad_version' // client speaks a newer protocol than the relay: fatal
  | 'invalid_role' // role is not 'user', 'rov' or 'rovCam': fatal
  | 'server_error'; // relay-side failure (e.g. database down): retry later

// ── Setup ─────────────────────────────────────────────────────────────────────

/** First message on any socket. Pairs user and rov by the shared token. */
export interface RegisterMessage {
  type: 'register';
  role: Role;
  /** 16-character API token that uniquely identifies the ROV (rovs.token). */
  token: string;
  /** Protocol version the client speaks. Optional but recommended. */
  v?: number;
}

/** Relay accepted the registration. */
export interface RegisteredMessage {
  type: 'registered';
}

/**
 * Registration (or anything else) failed. The relay sends this and then
 * closes the socket. `code` is machine-readable so the browser can tell a
 * fatal error (invalid_token: stop retrying) from a transient one.
 * `message` is safe to show the pilot.
 */
export interface ErrorMessage {
  type: 'error';
  code: ErrorCode;
  message: string;
}

// ── Control (browser to ROV, forwarded blind by the relay) ───────────────────

/**
 * A named action. Edge-triggered: one message on press, one 'stop' on
 * release, never repeated while held. Only one action is active at a time.
 */
export interface CommandMessage {
  type: 'command';
  action: RovAction;
}

/**
 * Analog movement for joysticks and gamepads. Each axis is -1 to +1 and a
 * missing axis means 0 (neutral). Streamed on change, up to about 10 Hz.
 * x = surge (forward+), y = sway (strafe right+), z = heave (rise+), yaw
 * = turn (right+).
 */
export interface AxesMessage {
  type: 'axes';
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
}

/**
 * Per-motor maximum power cap, for calibration (balancing unequal motors).
 * One motor per message. Motor ids (A, B, C, ...) are defined by the
 * firmware. Not a drive channel: it scales whatever command/axes ask for.
 */
export interface MotorLimitMessage {
  type: 'motor_limit';
  motor: string;
  /** 0.0 to 1.0. Every motor defaults to 1.0 until a limit is sent. */
  limit: number;
}

// ── Feedback (ROV to browser) ─────────────────────────────────────────────────

/**
 * One named numeric reading, e.g. { name: "rssi", value: -55 }.
 * Informational only: telemetry never drives the browser's controls or
 * motor bars (those reflect what the browser itself is sending).
 */
export interface TelemetryMessage {
  type: 'telemetry';
  name: string;
  value: number;
}

/** Free text from the firmware to the pilot page's console area. */
export interface LogMessage {
  type: 'log';
  text: string;
}

// ── Latency and keepalive (browser to ROV and back, relay forwards) ──────────

/**
 * Sent by the browser about every 250 ms. The relay forwards it to the ROV
 * like any other message (it never answers pings itself). Doubles as the
 * keepalive that feeds the firmware failsafe.
 */
export interface PingMessage {
  type: 'ping';
  id: number;
}

/** Echoed by the firmware with the same id; relay forwards it back. */
export interface PongMessage {
  type: 'pong';
  id: number;
}

// ── Status (relay to browser) ─────────────────────────────────────────────────

/**
 * Whether the paired ROV is connected to the relay. Sent right after a user
 * registers and again whenever it changes, so the HUD can show "link to
 * relay" and "link to sub" as two honest, separate signals.
 */
export interface RovStatusMessage {
  type: 'rov_status';
  online: boolean;
}

/**
 * Pilot arbitration. granted: true means you are the active pilot;
 * granted: false means you are a spectator (you still receive telemetry,
 * log and rov_status, but your control messages are dropped by the relay).
 */
export interface ControlMessage {
  type: 'control';
  granted: boolean;
}

// ── Liveness fallback (ROV to relay) ──────────────────────────────────────────

/**
 * Bare liveness signal sent by the firmware about every 5 seconds, but only
 * when nothing else has gone out. Any message from the ROV refreshes its
 * "last alive" timestamp at the relay; this one exists so a quiet ROV is
 * never mistaken for a dead one.
 */
export interface HeartbeatMessage {
  type: 'heartbeat';
}

// ── Video (ESP32-CAM to browser, relay forwards and replays) ──────────────────

/**
 * Stream metadata sent once by the ESP32-CAM right after `registered`.
 * The video frames themselves are NOT JSON: after registering, every binary
 * WebSocket message from the rovCam socket is one complete JPEG frame, which
 * the relay fans out to the room's users as-is. Binary versus text is what
 * separates frames from this control protocol, so no framing header is
 * needed. The relay remembers the latest cam_info and replays it to users
 * who register later, so a late-joining browser still learns the dimensions.
 */
export interface CamInfoMessage {
  type: 'cam_info';
  width: number;
  height: number;
}

// ── Union ─────────────────────────────────────────────────────────────────────

export type WSMessage =
  | RegisterMessage
  | RegisteredMessage
  | ErrorMessage
  | CommandMessage
  | AxesMessage
  | MotorLimitMessage
  | TelemetryMessage
  | LogMessage
  | PingMessage
  | PongMessage
  | RovStatusMessage
  | ControlMessage
  | HeartbeatMessage
  | CamInfoMessage;
