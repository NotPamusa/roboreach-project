# Protocol Review: ESP32 ↔ Relay ↔ Browser

A critical review of the original communication protocol, and the reasoning behind the design in [`protocol.md`](./protocol.md). This document is the *why*; `protocol.md` is the *what*.

## 1. What exists today

The original protocol is described in [`communication_protocol.md`](./communication_protocol.md) and is partially implemented across four places:

| Piece                | File                                                   | State |
|----------------------|--------------------------------------------------------|-------|
| Message types        | `relay/types.ts`                                       | `register`, `heartbeat`, `command` |
| Relay routing        | `relay/index.ts`, `relay/registry.ts`                  | forwards `command` user→ROV; stops ROV on user drop |
| Browser client (old) | `lib/ws/client.ts` (`ROVClient`)                       | minimal, being replaced |
| Browser client (new) | `app/[lang]/pilot/[rovId]/hooks/use-rov-connection.ts` | reconnect, ping/pong, disconnect-with-stop |
| Firmware             | `firmware/esp32_controller/sketch/ws_test4/ws_test4.ino`     | registers, receives `command` |

The core shape is right: JSON envelopes with a `type` discriminator, a relay that survives NAT/firewalls, and a fire-and-forget command stream. The problems below are about expressiveness, feedback, and safety, not the architecture.

## 2. A design constraint that shapes everything: the firmware library

Students won't write raw WebSocket/JSON code. Their firmware sits on a RoboReach Arduino library that works like `Serial`: `readCommand()` returns a plain string, `axis("x")` returns a float, and the connection plumbing is invisible. Two consequences for the wire protocol:

- **Messages stay flat and small, usually one value each**, so the library can expose them as simple reads without handing students nested structures.
- Anything mechanical (registration, heartbeats, ping replies, the failsafe) can be a **hard protocol requirement**, because the library provides it for free, so students can't forget it.

## 3. Gaps in the original protocol

### 3.1 Commands couldn't express analog input

`Instruction` was a closed union of seven strings (`relay/types.ts:14`). Fine for buttons, but the roadmap ([`pilot_page.md`](../pilot_HUD/pilot_page.md)) calls for a joystick, with continuous values and several directions blended at once. A bare string has nowhere to put a magnitude.

**→ `protocol.md` §3.2:** an `axes` message carrying a universal axial representation: `x` (surge), `y` (sway), `z` (heave), `yaw`, each −1…+1. Axis names are hardware-independent; the firmware mixes them into its own motor layout.

### 3.2 The closed enum fought the "customizable buttons" feature

`pilot_page.md` wants a student to rebind a button so it sends `"climb"` or `"subir"` instead of `"up"`. A fixed TypeScript union and a firmware switch on known strings make that impossible.

**→ `protocol.md` §3.1:** the verb is an open `action: string`, opaque to the relay. The site treats the seven defaults as presets; the firmware owns the meaning. A student handles `"climb"` in their own code and it works end-to-end.

### 3.3 Per-motor control is calibration, not driving

The HUD's per-motor sliders looked like a third way to *drive* the ROV, and an early draft specced a `motors` message carrying a full thrust map. That was wrong twice over: pilots drive with buttons or sticks, not per-motor thrust; and the real need is **balancing unequal motors**. If the left motor is weak, cap the right one so "forward" goes straight instead of swerving.

**→ `protocol.md` §3.3:** `motor_limit`, a per-motor **max power cap** (0…1, default 1), one motor per message, applied by the firmware on top of whatever `command`/`axes` request. Sent when a calibration slider moves, not continuously.

### 3.4 No ROV → browser channel at all

The original protocol had no message flowing from the ROV to the pilot. Two additions, both deliberately modest:

- **`telemetry`** (`protocol.md` §4.1): one named numeric reading per message. There is no depth/battery/temperature sensor on these ROVs, so the spec doesn't pretend there is. Realistic bare-ESP32 examples are `rssi` and `uptime`, and a team that adds a sensor just picks a new name. Telemetry is **informational only**: the HUD's motor bars reflect what the browser is sending, computed locally, and never wait on telemetry.
- **`log`** (`protocol.md` §4.2): free text from firmware to the pilot page, `Serial.println` without the USB cable. Probably the single most useful debugging tool a student can have.

## 4. Correctness / feedback gaps

### 4.1 ping/pong was sent by the client but answered by no one

`use-rov-connection.ts:134-140` sends `{ type: "ping" }` every 5 s; the relay's switch (`relay/index.ts:17`) has no `ping` case, so the latency badge stays at its placeholder dash forever.

Beyond the missing case, the plan measured the wrong thing: browser↔relay latency says little about how laggy the *sub* feels.

**→ `protocol.md` §4.3:** `ping` travels browser → relay → ROV and `pong` comes all the way back, with an echoed `id` so in-flight pings can't be confused. The firmware library answers automatically (an echo costs the ESP32 almost nothing), so the badge shows true browser↔ROV round-trip, and a missing `pong` is itself a signal that the sub is unreachable.

Because that steady tick already reaches the ROV, `ping` also serves as the **keepalive** that feeds the failsafe (§5.1), which is what lets commands be edge-triggered. See §5.1 below.

### 4.2 Registration had no success/failure reply

An invalid token just closed the socket. The client couldn't tell "wrong token" from "relay down" from "network blip", and the reconnect loop would retry a hopeless token eight times.

**→ `protocol.md` §2:** the relay replies `registered` on success or `error { code, message }` before closing. Fatal errors stop the retry loop; transient drops back off and retry.

### 4.3 The "connected" dot lied

A user can register successfully while the ESP32 is powered off; the HUD would show green over a sub that isn't there. The registry already knows which ROVs are online; it just never told the user.

**→ `protocol.md` §4.4:** `rov_status { online }`, sent on register and on every change, so the HUD shows two honest signals: link to relay, link to sub.

## 5. Safety gaps

### 5.1 No failsafe if the relay (not the user) dies

The only safety stop was injected by the relay when the *user* socket closed (`registry.ts:47`). If the relay process crashes, or the ROV's own link drops mid-`forward`, nothing stops the sub. The fix cannot live in the relay; it's the thing that died.

**→ `protocol.md` §5.1:** a deadman timeout in firmware: no message *of any kind* from the pilot for `FAILSAFE_MS` (1000 ms) → motors zero. Because the library implements it (by synthesizing a `"stop"` through `readCommand()` and zeroing axes), every student gets it without writing it.

An earlier draft fed this by resending the held command every ~200 ms, which is wasteful, repeating an unchanging `forward` several times a second only to prove the pilot is still there. The signal that proves liveness is already available: the browser→ROV `ping` (§4.1) ticks every ~250 ms regardless of what's pressed. So commands became **edge-triggered** (one message on change; TCP guarantees delivery, so no resend is needed for reliability) and `ping` is the keepalive that feeds the deadman. One steady signal does latency, reachability, and liveness. `protocol.md` §5.2 lays out the resulting cadence.

### 5.2 Two pilots, one ROV, no arbitration

Nothing stopped two browsers registering on the same token and sending contradictory commands.

**→ `protocol.md` §4.5:** the relay grants control to one user at a time and tells everyone via `control { granted }`. Spectators still receive feedback; their control messages are dropped. Fuller session locking via Supabase can build on this later.

### 5.3 The device secret is handed to every pilot

The same token is the ROV's identity *and* the pilot's access key, so any pilot holds the credential to impersonate the ROV. Low-stakes in a classroom, painful to unpick later.

**→ `protocol.md` §7:** documented as a known trade-off with the future direction (device token in firmware, user auth from the Supabase session) so today's simple flow isn't blocked and nobody designs into a corner.

## 6. Smaller notes

- **Liveness:** any message from the ROV refreshes its "last alive"; the bare `heartbeat` remains only as a low-rate fallback for quiet ROVs. One mechanism, no drift.
- **Version field:** an optional `v` on `register` lets the relay log/refuse protocol mismatches cheaply once flashed firmware and the deployed site start disagreeing.
- **Units pinned inline:** every message in `protocol.md` states its range where it's defined (axes −1…+1, limits 0…1) instead of a separate units appendix.
- **`lib/ws/client.ts` is stale:** the old `ROVClient` is superseded by `use-rov-connection.ts` and should be deleted or updated.

## 7. Summary of changes vs the original protocol

| # | Change | Type | Why |
|---|--------|------|-----|
| 1 | `action` widened to open string; 7 defaults become presets | expressiveness | custom buttons (§3.2) |
| 2 | `axes` message (x / y / z / yaw) | new | joystick control (§3.1) |
| 3 | `motor_limit`, per-motor max power cap, one motor per message | new | balance unequal motors (§3.3) |
| 4 | `telemetry` (one named reading) + `log` (free text) | new | feedback & debugging (§3.4) |
| 5 | `ping`/`pong` end-to-end browser↔ROV, echoed `id`, doubles as keepalive | fix | honest latency badge + edge-triggered commands (§4.1, §5.1) |
| 6 | `registered` / `error` replies | fix | fatal vs transient failures (§4.2) |
| 7 | `rov_status` | fix | honest connection dot (§4.3) |
| 8 | Firmware deadman timeout, implemented in the library | **safety** | relay-crash failsafe (§5.1) |
| 9 | `control` ownership grant | safety | two-pilot arbitration (§5.2) |
| 10 | Device token vs user auth split (future) | security | §5.3 |

Nothing breaks the existing button HUD: discrete `command` stays, and every addition is a new message type an old client safely ignores. The teaching ladder stays intact: beginners use named commands they can read aloud, intermediate students wire a joystick to `axes`, advanced students calibrate with `motor_limit` and instrument their firmware with `telemetry`/`log`. Each rung is a new message, not a rewrite of the last.
