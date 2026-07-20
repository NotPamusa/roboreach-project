# The RoboReach Arduino Library

The RoboReach library is the piece of code students flash onto their ESP32 so their underwater robot can be piloted from the RoboReach web app. It lives at [`firmware/RoboReachLIBRARY/RoboReach/`](../../firmware/RoboReachLIBRARY/RoboReach/) in this repository, and it also has its own public repository so it can be installed straight from the Arduino IDE's Library Manager.

This document explains what the library is for, the decisions behind how it is built, how it works internally, and how a student actually uses it. For the wire-level details of the messages it exchanges, see the [communication protocol spec](../ws-communication/protocol.md); this library is the reference implementation of that spec's "rov" role.

The motor board can also be a much cheaper ESP8266 instead of an ESP32, which is how the lowest-cost demo ROVs are built. The chip-specific details are documented separately in [ESP8266 Support](ESP8266_Support.md); this document describes the library as a whole and its examples assume an ESP32 unless stated otherwise.

## 1. Why the library exists

A RoboReach ROV is an ESP32 that talks to the pilot's browser over WebSockets, relayed by a small server. Doing that from scratch means WiFi setup, a WebSocket client, JSON encoding and decoding, a registration handshake, ping replies for latency measurement, liveness heartbeats, and a safety failsafe that stops the motors if the pilot disappears. None of that is robotics, and all of it is fiddly.

The whole point of the library is to hide every one of those concerns so the student is left with only the part that belongs in a robotics class: read what the pilot is asking for, and drive the motors accordingly.

The guiding idea is that the API should feel like `Serial`, which is the one communication interface every Arduino student already knows. There is a single global object called `RoboReach` (just as `Serial` is a single global object), you call `begin()` once, you `update()` every loop, and you check `available()` and `read()` to get input. A student who can use `Serial` can use this library without learning anything genuinely new.

## 2. What a sketch looks like

The smallest complete firmware is short enough to read in one glance:

```cpp
#include <RoboReach.h>

void setup() {
  Serial.begin(115200);
  // set up your motor pins here
  RoboReach.begin("MyWiFi", "MyPassword", "my-rov-token");
}

void loop() {
  RoboReach.update();

  if (RoboReach.available()) {
    String command = RoboReach.read();
    if (command == "forward") { /* motors ahead */ }
    if (command == "stop")    { /* all motors off */ }
  }
}
```

Three things are happening here:

- `RoboReach.begin(...)` connects to WiFi, opens the connection to the relay, and registers the ROV using its token. It is called once, in `setup()`.
- `RoboReach.update()` is the housekeeping call. It must run on every pass of `loop()`, because it is what pumps the WebSocket, answers pings, sends heartbeats and telemetry, and enforces the failsafe. If it stops being called, the ROV soon goes offline and the motors are no longer safe.
- `available()` and `read()` deliver the pilot's commands one at a time, exactly like reading from `Serial`.

## 3. The design decisions

### 3.1 A single global instance

Like `Serial`, the library exposes one ready-made global object named `RoboReach`. Students never construct anything, never manage a pointer, and never wonder how many instances they should have. There is one ROV, one connection, and one object. The class behind it is `RoboReachClass`, but that name barely appears in student code.

### 3.2 Commands are edge-triggered, and "stop" is always safe to rely on

The protocol sends one message when a button is pressed and one `"stop"` when it is released. It does not repeat a held button. The library mirrors this: `available()` becomes true once per change, and `read()` hands back the latest action string. Whatever the last command asked for stays in effect in the student's own variables until the next command replaces it.

The action string is deliberately open. The seven defaults from the web app are `"forward"`, `"backward"`, `"left"`, `"right"`, `"up"`, `"down"`, and `"stop"`, but a student can rebind a button on the website to send any word, for example `"climb"` or `"endavant"`, and simply handle that string in their sketch. The library never validates the action; the firmware owns its meaning.

### 3.3 The failsafe is built in, not left to the student

This is the most important safety decision. If nothing at all is heard from the pilot for one second while the ROV is being driven, the library behaves exactly as if a `"stop"` command had arrived: `available()` goes true, `read()` returns `"stop"`, and every axis reads `0`. The student only ever has to handle `"stop"` correctly, which they must do anyway, and their ROV can then never run away when the browser freezes, closes, or loses its connection.

The failsafe watches for *any* inbound message, not only commands. Because the browser sends a `ping` roughly every 250 ms, an attentive but idle pilot keeps the ROV armed without pressing a single button. Only genuine silence trips the one-second deadline. That gap between the 250 ms ping tick and the 1000 ms deadline is intentional: a couple of dropped or delayed pings will not trip the failsafe, but a pilot who is truly gone stops the motors within a second.

### 3.4 Free telemetry from even the most minimal sketch

Every couple of seconds the library reports WiFi signal strength (`rssi`) and uptime to the pilot page on its own, with no code required in the sketch. This means the HUD shows live, honest readings even for a student who has only written the bare minimum. Anything the student wants to add on top is one `send()` call away.

### 3.5 Sensible defaults baked in, with escape hatches

The relay host and port are compiled into the library, so a student's sketch only ever needs three things: WiFi name, WiFi password, and the ROV token. For developers who run a relay on their own network there is a second `begin()` that also takes a host and port. Every timing constant (failsafe deadline, heartbeat interval, telemetry interval, reconnect interval) is a `#define` that a sketch can override before including the header, but the defaults match the protocol spec and rarely need touching.

### 3.6 WiFi power save is turned off

A small but deliberate choice: the library disables the ESP32's WiFi modem sleep. With power save on (the default), the radio dozes between access-point beacons and ping round trips jump around between roughly 10 ms and a few hundred milliseconds. A piloted ROV wants a steady, low-latency link, and the small extra power draw is nothing next to the thrusters.

## 4. How it works inside

Everything the library does hangs off the two public entry points, `begin()` and `update()`.

### 4.1 begin() — getting connected

`begin()` stores the token, connects to WiFi (blocking, with dots printed to `Serial` so the student sees progress), then opens the WebSocket to the relay and registers a handler for socket events. It sets an auto-reconnect interval so a dropped link retries itself. It does not block waiting for registration; that completes asynchronously once the relay replies.

The connection is a plain (non-TLS) WebSocket for now. There is a marked spot in the code to switch to `beginSSL` once the public relay is deployed behind TLS.

### 4.2 update() — the per-loop heartbeat of the whole thing

Called every loop, `update()`:

1. Returns immediately if `begin()` was never called, or if a fatal registration error has occurred (see below).
2. Pumps the WebSocket, which is what actually delivers incoming messages and fires the event handler.
3. Checks the failsafe: if the ROV is being driven and no message has arrived for longer than the deadline, it triggers a `"stop"`.
4. Once registered, sends the automatic `rssi` and `uptime` telemetry on its interval.
5. Sends a bare `heartbeat` only when nothing else has been sent for a while, so the relay never mistakes a quiet ROV for a dead one. Because every outgoing message (telemetry, pongs) refreshes the "last sent" timestamp, the heartbeat only actually fires during genuine silence.

### 4.3 Handling incoming messages

When a text frame arrives, the library parses the JSON and switches on its `type`:

- **`ping`** is echoed straight back as a `pong` with the same `id`. The browser matches ids to measure the full round-trip latency to the ROV. This runs about four times a second, so it is kept lean.
- **`command`** sets the current action string and raises `available()`. If the action is anything other than `"stop"`, the ROV is now considered to be driving (which is what arms the failsafe).
- **`axes`** updates the four analog values (`x`, `y`, `z`, `yaw`). A missing axis is treated as `0`. The ROV counts as driving whenever any axis is non-zero.
- **`motor_limit`** updates the calibration cap for a single motor, identified by a letter `A` through `H`, clamped to the range `0.0` to `1.0`.
- **`registered`** marks the ROV as accepted and logs `"firmware online"` back to the pilot page.
- **`error`** is printed to `Serial`. If the code is one that retrying can never fix (`invalid_token`, `bad_version`, `invalid_role`), the library sets a fatal-error flag so it stops hammering the relay. For a bad token it prints a specific hint to re-copy the token from the ROV settings page.

Unknown message types are ignored on purpose. This is what lets the protocol grow: new message types can be added without breaking firmware that predates them.

### 4.4 State the library keeps

Internally the library tracks a handful of things: whether it has begun, whether the relay has accepted registration, whether a fatal error has occurred, timestamps for the last inbound message, last outbound message and last telemetry batch, the current action string and its "new command" flag, the four axis values, the eight motor caps, and whether the ROV is currently being driven. That last flag is the linchpin of the failsafe: the deadline is only enforced while it is true.

## 5. The student-facing API

| Call | What it does |
|---|---|
| `RoboReach.begin(ssid, pass, token)` | Connects WiFi and registers with the relay. Call once in `setup()`. |
| `RoboReach.begin(ssid, pass, token, host, port)` | Same, but against a specific relay on your own network. For development. |
| `RoboReach.update()` | Keeps everything alive. Call every `loop()`, always. |
| `RoboReach.available()` | `true` when a new command has arrived since the last `read()`. |
| `RoboReach.read()` | The latest command as a `String`: `"forward"`, `"stop"`, or any custom action a rebound button sends. |
| `RoboReach.axis("x")` | Latest joystick value, `-1.0` to `1.0`, for `"x"` (forward), `"y"` (strafe), `"z"` (rise), or `"yaw"` (turn). `0` when no joystick is in use. |
| `RoboReach.maxThrust("A")` | Calibration cap for one motor, `0.0` to `1.0` (default `1.0`), set by the pilot. Multiply your motor output by it. |
| `RoboReach.send("depth", 1.4)` | Sends one named numeric reading, shown live on the pilot page. |
| `RoboReach.log("motors armed")` | Sends free text to the console on the pilot page. Like `Serial.println`, but visible in the browser with no USB cable. |
| `RoboReach.isConnected()` | `true` while WiFi is up and the relay has accepted the ROV. |

### The two control tiers

The library supports two ways of piloting, and a sketch can use either or both:

- **Buttons**, read through `available()` and `read()`. Simple, discrete, one action at a time. This is where every beginner starts.
- **Analog axes**, read through `axis()`. These come from a joystick or gamepad and blend several directions at once. A released stick reads `0`, so a button-only pilot is completely unaffected by them.

On top of both sits `maxThrust()`, the per-motor calibration cap the pilot sets on the website. Multiplying a motor's output by its cap lets a pilot hold back a strong motor until the ROV drives straight, without touching the firmware.

## 6. The two bundled examples

The library ships with two examples, reachable in the Arduino IDE under **File > Examples > RoboReach**.

- **BasicControl** is the seven-button starting point: read the command, and fill in the motor logic for each of `forward`, `backward`, `left`, `right`, `up`, `down`, and `stop`. It is intentionally almost empty, so a student's first task is exactly the robotics.
- **AdvancedControl** shows the full API on a three-motor ROV: it blends button commands with live joystick axes, mixes them into per-motor power like a tank drive, applies the `maxThrust()` calibration caps, and sends its own custom telemetry. The motor writes are left as `Serial` prints for the student to replace with real PWM for their ESCs or motor drivers.

## 7. Installation and first run

The library is installed like any other Arduino library, through **Tools > Manage Libraries**, searching for **RoboReach**, and accepting its two dependencies: **WebSockets** by Markus Sattler and **ArduinoJson** by Benoit Blanchon. It targets the `esp32` architecture, so the Espressif ESP32 boards package must also be installed.

To get a ROV running for the first time:

1. Create the ROV on the RoboReach website and open its settings page to copy the token.
2. Open the BasicControl example, fill in WiFi name, WiFi password, and the token.
3. Upload to the ESP32 and open the Serial Monitor at 115200 baud.
4. Open the ROV's pilot page. The sub indicator turns green, and every button press prints on the Serial Monitor. From there, the comments get replaced with real motor code.

## 8. Common problems

- **`invalid_token` on the Serial Monitor.** The token in the sketch does not match any ROV. Re-copy it from the ROV settings page; tokens change when someone rotates them there.
- **Stuck on "connecting to WiFi....".** Wrong WiFi name or password, or the network is 5 GHz only. The ESP32 needs a 2.4 GHz network.
- **Connected, but the pilot page shows the sub offline.** `RoboReach.update()` is probably not being called on every pass of `loop()`, or a long `delay()` is starving it.
- **Motors keep running when the browser closes.** The library guarantees a `"stop"` is delivered, but stopping the actual hardware is the sketch's job. The `"stop"` handler has to switch off every motor.

## 9. Relationship to the rest of the project

- The library is the reference implementation of the "rov" role in the [communication protocol](../ws-communication/protocol.md). The flat test sketch at [`firmware/esp32_controller/sketch/ws_test5/`](../../firmware/esp32_controller/sketch/ws_test5/) implements the same behaviour without the class abstraction, and the library was reshaped from it.
- The relay server and the browser's pilot-side hook are the two other implementations of the same protocol; all three must agree on the message shapes.
- The library source lives in this repo for context at [`firmware/RoboReachLIBRARY/RoboReach/`](../../firmware/RoboReachLIBRARY/RoboReach/), mirrored to its own public repository for distribution through the Arduino Library Manager.
