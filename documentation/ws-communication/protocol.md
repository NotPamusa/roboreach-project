# RoboReach Communication Protocol

How the pilot's browser, the relay server, and the ROV (ESP32) talk over WebSockets. This is the authoritative spec — it supersedes [`communication_protocol.md`](./communication_protocol.md). The reasoning behind the design is in [`protocol_review.md`](./protocol_review.md). Implemented across the relay (`relay/`), the browser hook (`app/[lang]/pilot/[rovId]/hooks/use-rov-connection.ts`), and the RoboReach Arduino library (`firmware/RoboReachLIBRARY/RoboReach/`, section 6). The flat test firmware `firmware/esp32_controller/sketch/ws_test5/` implements the same rov side without the library abstraction.

## 1. The big picture

```
┌─────────┐   WebSocket   ┌─────────┐   WebSocket   ┌─────────┐
│ BROWSER │ ────────────▶ │  RELAY  │ ────────────▶ │   ROV   │
│ (pilot) │ ◀──────────── │ (server)│ ◀──────────── │ (ESP32) │
└─────────┘               └─────────┘               └─────────┘
   "user"          pairs both sides by token           "rov"
```

The browser registers as `user`, the ESP32 as `rov`. The relay pairs the two that share the same token and forwards messages between them — it never talks to the ROV on its own beyond a safety `stop`. A third role, `rovCam`, is the ROV's onboard ESP32-CAM: it registers with the same token and streams video to the room's users (§4.7).

**Every message is a JSON object with a `type` field.** Unknown types and unknown fields are ignored, never an error — that's how features get added without breaking old firmware or old browser tabs.

Students never see this JSON. Their firmware uses the RoboReach Arduino library (§6), which hides the connection and parsing behind `Serial`-like calls. This shapes the protocol: messages are flat and small, usually one value each, so the library can expose them as simple reads.

### Message index

| Message       | Direction         | Meaning                                        |
|---------------|-------------------|------------------------------------------------|
| `register`    | user/rov → relay  | "Here's who I am."                             |
| `registered`  | relay → sender    | Registration accepted.                         |
| `error`       | relay → sender    | Something failed, here's why.                  |
| `command`     | user → rov        | Named action: `"forward"`, `"stop"`, …         |
| `axes`        | user → rov        | Analog movement on x / y / z / yaw.            |
| `motor_limit` | user → rov        | Max power for **one** motor (calibration).     |
| `telemetry`   | rov → user        | One named reading, e.g. WiFi signal.           |
| `log`         | rov → user        | Free text from the firmware to the pilot page. |
| `ping`/`pong` | user ↔ rov        | End-to-end latency (browser↔ROV) + keepalive.  |
| `rov_status`  | relay → user      | Paired ROV is online / offline.                |
| `control`     | relay → user      | You are / aren't the active pilot.             |
| `heartbeat`   | rov → relay       | Liveness fallback when nothing else is sent.   |
| `cam_info`    | rovCam → user     | Video stream dimensions, once after register.  |
| *(binary)*    | rovCam → user     | One JPEG video frame per binary WS message.    |

## 2. Registration

First message on any socket:

```json
{ "type": "register", "role": "user", "token": "c35b49aa2c3c4fa6", "v": 1 }
```

- `role`: `"user"` (browser), `"rov"` (motor ESP32) or `"rovCam"` (onboard ESP32-CAM).
- `token`: the ROV's 16-char token from Supabase. Pairs user↔rov.
- `v`: protocol version the client speaks. Optional but recommended.

The relay validates the token against Supabase and replies:

```json
{ "type": "registered" }
```

or, on failure, an `error` followed by closing the socket:

```json
{ "type": "error", "code": "invalid_token", "message": "No ROV found for that token." }
```

`code` is machine-readable (`invalid_token`, `bad_version`, …), `message` is safe to show the pilot. A fatal error (bad token) means *don't retry*; a plain socket drop means *retry with backoff*. The reply is what lets the browser tell those apart.

## 3. Controlling the ROV (browser → ROV)

All three control messages travel browser → relay → ROV. The relay forwards them without inspecting their contents (only checking the sender holds control, §5.3).

### 3.1 `command` — named actions

```json
{ "type": "command", "action": "forward" }
```

`action` is **any string** — the relay never validates it, and the firmware owns its meaning. The pilot page ships seven defaults (`forward` · `backward` · `left` · `right` · `up` · `down` · `stop`), but a student can rebind a button to send `"climb"` or `"endavant"` and handle that string in their firmware.

Commands are **edge-triggered**: an action stays in effect in the firmware until replaced. Press-and-hold "forward" sends `forward` *once*; releasing sends `stop` *once*. The browser does **not** repeat the held command — the WebSocket is TCP, so the single message is guaranteed to arrive, and the firmware failsafe is kept fed by `ping` (§4.3), not by resent commands.

**Only one action is active at a time.** `command` is a single string, not a set — there is no combined `"forward+up"`. If a pilot wants several directions blended together (e.g. forward *and* rising at once), that's exactly what `axes` (§3.2) is for. Reconciling multiple buttons held at once (keyboard, gamepad) is the **browser's** job, not the wire protocol's: the input layer tracks which directions are physically held and sends only the single current one — typically last-pressed-wins, falling back to another still-held direction on release, or `stop` if none remain. This keeps the firmware side of `command` as simple as `if (cmd == "forward")`, with no set-tracking or mixing logic required.

`stop` means "return to neutral" and is intentionally all-or-nothing — there's no per-direction stop. The STOP button is an emergency all-stop: it sends `command: "stop"` and, if a joystick is in use, also zeroes `axes`, so it brings the ROV to neutral regardless of which control tier was active.

### 3.2 `axes` — analog movement

For joysticks and gamepads: how much, on which axis, all blended at once.

```json
{ "type": "axes", "x": 0.8, "y": 0.0, "z": 0.5, "yaw": -0.2 }
```

| Axis  | Range   | `+` means         | `−` means        | Nautical name |
|-------|---------|-------------------|------------------|---------------|
| `x`   | −1 … +1 | forward           | backward         | surge         |
| `y`   | −1 … +1 | strafe right      | strafe left      | sway          |
| `z`   | −1 … +1 | rise              | dive             | heave         |
| `yaw` | −1 … +1 | turn right        | turn left        | yaw           |

Missing axes mean `0` (neutral). The firmware mixes axes into motor outputs however its motor layout requires — the same message works for a 3-motor or 6-motor ROV. Send while any stick is off-center (on change, up to ~10 Hz — these are genuinely changing values, not resends), and one all-zero `axes` (or a `stop` command) when everything returns to center.

### 3.3 `motor_limit` — per-motor max power (calibration, **not** movement)

Real motors aren't identical. If the left motor is weak, "forward" makes the ROV swerve. `motor_limit` caps a motor's maximum output so the pilot can balance the ROV: keep the weak motor at `1.0` and lower the strong one to `0.8` until "forward" goes straight.

```json
{ "type": "motor_limit", "motor": "A", "limit": 0.8 }
```

- One motor per message. `motor` ids (`A`, `B`, `C`, …) are defined by the ROV's firmware.
- `limit` is `0.0`–`1.0`; the default for every motor is `1.0`.
- It's a scale factor the firmware applies on top of whatever `command`/`axes` asks for — sent when a calibration slider changes, not continuously.

## 4. Feedback (ROV / relay → browser)

### 4.1 `telemetry` — one named reading

```json
{ "type": "telemetry", "name": "rssi", "value": -55 }
```

One reading per message: a `name` string and a numeric `value`. The relay forwards it to the paired user; the HUD shows recent readings as informational readouts.

What gets sent is up to the student's firmware. Realistic examples for a bare ESP32 (no extra sensors): `rssi` (WiFi signal, dBm), `uptime` (seconds since boot). If a team later adds a sensor, they just pick a new name — nothing else changes.

**Telemetry is informational only — it never drives the browser's controls or bars.** The HUD's motor bars reflect what the browser itself is currently sending, computed locally. Telemetry arriving late, rarely, or never must not break the UI.

Keep the rate modest (a few messages per second at most) — it's an ESP32 on shared WiFi.

### 4.2 `log` — free text to the pilot page

```json
{ "type": "log", "text": "leak sensor dry" }
```

The firmware library's equivalent of `Serial.println`, but visible on the pilot page — so students can debug their ROV without a USB cable. Shown in a console-style area of the HUD.

### 4.3 `ping` / `pong` — latency **and** keepalive

`ping` does double duty: it measures the **full round trip to the ROV** (the number that tells a pilot how laggy their sub really is) *and* it is the steady signal that feeds the firmware failsafe (§5.1).

```json
{ "type": "ping", "id": 17 }
{ "type": "pong", "id": 17 }
```

The browser sends `ping` at a steady ~250 ms (4× per second); the relay forwards it to the ROV like any other message; the firmware library echoes back a `pong` with the same `id` automatically (students never see it); the relay forwards it back. The browser matches `id`s and the time difference is the round trip.

Two things fall out of this for free:

- **Keepalive.** Because `ping` reaches the ROV on a steady tick, the firmware always hears from an attentive pilot even when no button is pressed and no stick is moving. That's what lets commands be edge-triggered (§3.1) — the ROV doesn't need repeated commands to know the pilot is still there.
- **Reachability.** No `pong` coming back means the ROV is off or unreachable: the badge shows `—`, and `rov_status` (§4.4) explains why.

### 4.4 `rov_status` — is the sub actually there?

Being connected to the relay is not the same as the ROV being powered on. Right after a user registers, and whenever it changes, the relay sends:

```json
{ "type": "rov_status", "online": true }
```

The HUD can then show two honest signals: link to relay, and link to sub.

### 4.5 `control` — who's driving?

If two browsers register on the same token, the relay grants control to one at a time:

```json
{ "type": "control", "granted": true }
```

With `granted: false` you're a spectator — you still receive `telemetry`, `log` and `rov_status`, but your control messages are dropped. Deliberately minimal; fuller session locking via Supabase can come later.

### 4.6 `heartbeat` — liveness fallback

```json
{ "type": "heartbeat" }
```

Any message from the ROV refreshes its "last alive" timestamp at the relay. The library sends a bare `heartbeat` every ~5 s only when nothing else has gone out, so the relay (and Supabase's online flag) never mistake a quiet ROV for a dead one. The camera board sends the same heartbeat, tracked separately by the relay.

### 4.7 Video — `cam_info` and binary JPEG frames

The ROV's onboard ESP32-CAM registers as `rovCam` with the same token as its motor board (the design and its trade-offs live in `documentation/video/esp32_cam_design.md`). After `registered` it sends its stream dimensions once:

```json
{ "type": "cam_info", "width": 640, "height": 480 }
```

The relay forwards `cam_info` to the room's users and also remembers the latest one, replaying it to users who register later. It is cleared when the camera disconnects.

The frames themselves are **not JSON**: every *binary* WebSocket message from the rovCam socket is one complete JPEG frame, no framing header. This works because there is exactly one camera per room, JPEG is self-delimiting, and binary versus text already separates frames from the control protocol. The relay fans each frame out to the pilot and spectators as-is, skipping any user whose socket has too much queued (~256 KB): a slow viewer gets a lower frame rate instead of accumulating seconds of lag. The browser paints the frames onto a canvas (`components/video/mjpeg-canvas.tsx`).

The camera never receives control messages, has no failsafe, and does not affect `rov_status` (which describes the motor board). A dead camera is noticed by its frames stopping.

## 5. Safety

### 5.1 The ROV MUST stop itself when the pilot goes silent

The relay injects a `stop` when the pilot's socket drops — but if the relay itself dies, or the ROV's link drops mid-drive, nobody is left to send it. So the failsafe lives in the firmware:

> **If no message of any kind has arrived from the pilot for `FAILSAFE_MS` (default 1000 ms) while any motor is running, the firmware must zero all motors.**

The deadline watches *any* inbound message, not just control ones — and since `ping` arrives every ~250 ms (§4.3), a present-but-idle pilot keeps the ROV armed without sending a single command. When the pilot's browser freezes, closes, or loses its link, the pings stop, the deadline passes, and the motors zero.

The RoboReach library implements this for free: when the deadline passes it acts as if a `stop` command had arrived — `available()` goes true, `read()` returns `"stop"` and all axes read `0`. Students only have to handle `"stop"` correctly, which they must do anyway.

### 5.2 Cadence — what keeps the failsafe fed

- `ping` at ~250 ms is the floor: it feeds the failsafe on its own, with no button pressed.
- Commands are edge-triggered — one message on press, one `stop` on release. No repeats.
- `axes` streams on change (up to ~10 Hz) while a stick is off-center; one all-zero on return.
- `FAILSAFE_MS` (1000 ms) sits comfortably above the ~250 ms ping tick, so a couple of dropped or delayed pings won't trip it, but a genuinely gone pilot stops the ROV within a second.

### 5.3 Clean disconnect

When the pilot leaves, the browser sends a `stop` and closes. The relay also injects a `stop` toward the ROV when a user socket drops, releases control, and updates Supabase. Belt and braces.

## 6. The firmware library

Students code and flash their own firmware, but on top of the RoboReach Arduino library (its own public repo, mirrored at `firmware/RoboReachLIBRARY/RoboReach/`), designed to feel like `Serial`: WiFi, the WebSocket, JSON, registration, heartbeats, ping replies and the failsafe all live inside it. The API:

```cpp
RoboReach.begin(ssid, pass, token);   // WiFi + relay connection + registration
RoboReach.update();                   // call every loop() — keeps everything alive

if (RoboReach.available()) {          // a new command arrived (edge-triggered)
  String cmd = RoboReach.read();      // "forward" / "stop" / "endavant" / whatever the buttons send
}
float x   = RoboReach.axis("x");      // latest axes value, -1.0 … 1.0 (0 if never received)
float cap = RoboReach.maxThrust("A"); // latest motor_limit for A, 0.0 … 1.0 (default 1.0)

RoboReach.send("depth", 1.4);         // telemetry: one named value
RoboReach.log("motors armed");        // log: free text to the pilot page
RoboReach.isConnected();              // WiFi up and registration accepted
```

The library also sends `rssi` and `uptime` telemetry automatically every 2 s, so the HUD shows live readings even from a minimal sketch. A `begin(ssid, pass, token, host, port)` overload points at a LAN relay during development; the default host is compiled into the library.

The student's job is what a robotics class should be: read commands, mix axes into motor power, multiply by `maxThrust()`, write PWM.

## 7. Tokens & security

Today: one 16-char token per ROV, stored in Supabase, flashed into the firmware, and used by the pilot's browser. Classroom-simple, and fine for now.

Known trade-off: that token is both the ROV's device identity and the pilot's access key, so any pilot could impersonate the ROV. The future fix is splitting them — a secret device token in firmware, and user authorization derived from the pilot's Supabase session (the site already verifies ROV ownership server-side). Nothing in this protocol blocks that change.

## 8. Lifecycle

1. **Provision** — create the ROV in the web app, generate its token, flash it into the ESP32.
2. **ROV boots** — library joins WiFi, connects, sends `register` → gets `registered`; relay marks it online. The camera board does the same as `rovCam`, then sends `cam_info` and starts streaming frames.
3. **Pilot opens the page** — browser sends `register` → gets `registered`, then `rov_status` and `control`.
4. **Piloting** — browser sends `command`/`axes`/`motor_limit` (edge-triggered) plus a steady `ping`; ROV sends `telemetry`/`log` and echoes `pong`. Ping measures latency end-to-end and keeps the firmware failsafe fed.
5. **Pilot leaves** — browser sends `stop`, closes; relay injects a backup `stop` and releases control.
6. **ROV drops** — relay notices silence, marks it offline, sends `rov_status: false`. The firmware failsafe has already stopped the motors.

## 9. Cheat sheet

```jsonc
// ── setup ────────────────────────────────────────────────
{ "type": "register",   "role": "rov" | "user" | "rovCam", "token": "…", "v": 1 }
{ "type": "registered" }
{ "type": "error", "code": "invalid_token", "message": "…" }

// ── control (browser → rov) ──────────────────────────────
{ "type": "command",     "action": "forward" }
{ "type": "axes",        "x": 0.8, "y": 0.0, "z": 0.5, "yaw": -0.2 }
{ "type": "motor_limit", "motor": "A", "limit": 0.8 }

// ── feedback (rov → browser) ─────────────────────────────
{ "type": "telemetry", "name": "rssi", "value": -55 }
{ "type": "log",       "text": "motors armed" }

// ── status (relay → browser) ─────────────────────────────
{ "type": "rov_status", "online": true }
{ "type": "control",    "granted": true }

// ── liveness / timing ────────────────────────────────────
{ "type": "ping", "id": 17 }   // browser → rov (relay forwards)
{ "type": "pong", "id": 17 }   // rov → browser (relay forwards)
{ "type": "heartbeat" }        // rov / rovCam → relay, fallback only

// ── video (rovCam → browser, relay fans out) ─────────────
{ "type": "cam_info", "width": 640, "height": 480 }
// ...plus one complete JPEG per BINARY WebSocket message (no JSON, no header)
```
