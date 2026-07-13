# ESP8266 Support (the low-cost motor board)

The RoboReach library began as an ESP32-only project, and the ESP32 is still the recommended board for a full build. But the motor board, the part that reads the pilot's commands and drives the thrusters, does very little that is specific to the ESP32. As of library version `1.1.0` that board can also be an ESP8266.

This document explains why we added ESP8266 support, exactly what changes between the two chips, how the library papers over those differences, and the one real caveat (TLS memory) to keep in mind. It complements the main [RoboReach Arduino Library](RoboReachLibrary.md) document, which describes the library as a whole.

## 1. Why bother: the cheapest possible demo ROV

The original plan targeted the ESP32 alone, and for a fully featured ROV (motors plus an onboard camera) that is still the right choice. But a lot of the value of RoboReach is letting a classroom, a workshop, or a curious beginner build *a* working ROV for as little money as possible. The demo and starter builds do not need the onboard camera; they need to move and be piloted from the web.

For that job the ESP8266 is compelling on price. A Wemos D1 Mini or a bare ESP-12 module costs noticeably less than an ESP32 dev board, and many people already have one in a drawer. Supporting it means the cheapest viable RoboReach ROV drops in price with no loss of the core piloting experience: the same buttons, the same joystick axes, the same motor calibration, the same safety failsafe, the same live telemetry on the HUD.

The trade is deliberate and small: the ESP8266 build is a **motor board only**. The camera role stays ESP32-CAM exclusive, because the ESP8266 has no camera peripheral and no PSRAM to buffer video (see section 4). A demo ROV that wants first-person video still pairs a cheap ESP8266 motor board with an ESP32-CAM; the two are independent boards joined only by the shared ROV token.

## 2. What works, and what does not

Everything in the "rov" (motor) role works identically on the ESP8266:

- Button commands through `available()` and `read()`.
- Analog joystick and gamepad axes through `axis()`.
- Per-motor calibration caps through `maxThrust()`.
- Custom telemetry with `send()` and console text with `log()`.
- The built-in `rssi` and `uptime` telemetry.
- Ping replies for the latency badge, liveness heartbeats, auto-reconnect, and the one-second safety failsafe.

The only thing the ESP8266 cannot do is the camera role. Calling `beginCamera()` on an ESP8266 does not silently misbehave and does not fail to compile: the library keeps the method present on every board, and on a non-ESP32 chip it prints a clear message on `Serial` ("beginCamera() needs an ESP32-CAM board...") and then stays quiet, exactly like a broken camera on a real ESP32-CAM would. A student who flashes the wrong sketch to the wrong board gets a readable explanation instead of a cryptic linker error.

## 3. What actually differs between the two chips

Only a handful of things are genuinely chip-specific. The library handles all of them internally with conditional compilation, so a student's motor sketch is nearly identical on either board. The differences are collected here so they are documented in one place.

### 3.1 The WiFi header

The two Arduino cores expose their WiFi API under different header names. The ESP32 core uses `<WiFi.h>`; the ESP8266 core uses `<ESP8266WiFi.h>`, and a plain `<WiFi.h>` there would pull in the unrelated Arduino WiFi-shield library. The library selects the correct header automatically:

```cpp
#if defined(ESP8266)
#include <ESP8266WiFi.h>
#else
#include <WiFi.h>
#endif
```

### 3.2 Turning off WiFi power save

The library disables WiFi modem sleep so the piloting link stays low-latency (see section 3.6 of the main library document). The call is spelled differently on each core. The ESP8266's `setSleep(bool)` alias only exists on newer core versions, so the library uses the classic, always-present form:

```cpp
#if defined(ESP8266)
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
#else
  WiFi.setSleep(false);
#endif
```

### 3.3 PWM for the motors

This is the difference a student will actually see, because motor output lives in their own sketch, not inside the library.

The ESP32 drives PWM through its LEDC peripheral (`ledcAttach()` to set up a pin, `ledcWrite()` to set the duty cycle). The ESP8266 has none of that; it uses the classic Arduino `analogWrite()`, configured globally with `analogWriteFreq()` and `analogWriteRange()`.

The bundled `BasicControl` example in the library handles both with an `#if defined(ESP32)` branch, so the same example compiles on either board. A standalone ESP8266 sketch simply uses the `analogWrite` form directly:

```cpp
void setup() {
  analogWriteFreq(100);      // 100 Hz is the ESP8266's minimum PWM frequency
  analogWriteRange(65535);   // match the 16-bit duty range used on the ESP32
  // ...
}

void writePWM(int pin, float power) {
  power = constrain(power, -1.0f, 1.0f);
  int duty = (int)((power + 1.0f) * 0.5f * 65535.0f);
  analogWrite(pin, duty);
}
```

One hardware limit to be aware of: the ESP8266's PWM cannot go below 100 Hz. Hobby ESCs that strictly need a 50 Hz servo pulse should be driven with the `Servo` library on the ESP8266 rather than raw `analogWrite`. For direct motor drivers (an H-bridge such as an L298N or DRV8871) the higher frequency is fine.

### 3.4 Usable motor pins

The ESP32 example uses GPIO 16, 17 and 18. Those numbers do not carry over:

- On the ESP8266, GPIO16 exists but has **no PWM** (it is a special pin with a different peripheral path).
- GPIO17 and GPIO18 **do not exist** on the ESP8266 at all.

The safe, PWM-capable general purpose pins on a NodeMCU / Wemos board are D5, D6 and D7, which map to GPIO14, GPIO12 and GPIO13. The ESP8266 example uses those. Avoid D3/D4/D8 (GPIO0/2/15) for motors, since those are boot-strapping pins and a motor driver pulling them at reset can stop the board from booting.

## 4. Why the camera role stays ESP32 only

The camera role is not merely disabled on the ESP8266 out of caution; it genuinely cannot run there. It needs two things the ESP8266 does not have:

- **A camera peripheral and its driver.** The `esp_camera` driver ships only with the ESP32 core and talks to the OV2640 over the ESP32's dedicated camera interface. There is no equivalent on the ESP8266.
- **PSRAM.** RoboReach streams VGA JPEG frames using two frame buffers held in PSRAM. The ESP8266 has no PSRAM and nowhere near enough internal RAM to hold those buffers.

So all camera code in the library (the `esp_camera.h` include, the AI-Thinker pin map, `initCamera()`, `streamFrame()`, and the camera branch of `update()`) is wrapped in `#if defined(ESP32)` and is simply absent from an ESP8266 build. This also keeps the ESP8266 binary smaller, which matters more on that chip.

## 5. The one real caveat: TLS memory

This is the thing to watch, and the reason the feature must always be verified on real hardware before a workshop relies on it.

The public relay, and any relay exposed over HTTPS (for example through an ngrok tunnel), is reached with `wss://` on port 443. On the ESP8266, TLS means BearSSL, and BearSSL's buffers want on the order of 22 KB of heap. The ESP8266 has roughly 40 to 50 KB of free heap once WiFi is up, so this works but leaves a smaller margin than on the ESP32. The control messages RoboReach exchanges are tiny, so in practice the connection holds, but a sketch that also allocates large buffers of its own could tip it over.

Practical guidance:

- If an ESP8266 fails to connect to an HTTPS relay, suspect heap before anything else. Print `ESP.getFreeHeap()` on `Serial`, or send it to the HUD with `RoboReach.send("heap", ESP.getFreeHeap())`, and watch it around the moment of connection.
- A relay reached over the local network with plain `ws://` (any port other than 443) skips TLS entirely and removes this concern. That is the most reliable path for a classroom on its own WiFi.
- The library connects without pinning the relay's TLS certificate. That is acceptable for development and demo use; it is worth knowing rather than assuming the connection is certificate-verified.

## 6. Connecting a local relay through ngrok

A common development setup is a relay running on a laptop, exposed to the ESP8266 through an [ngrok](https://ngrok.com) tunnel so the board can reach it over the internet as if it were the public server. ngrok gives an HTTPS forwarding address such as `https://<subdomain>.ngrok-free.dev`. To point the library at it, pass the bare host (no `https://`, no trailing slash) and port 443 to the five-argument `begin()`:

```cpp
const char *RELAY_HOST = "your-subdomain.ngrok-free.dev";
const uint16_t RELAY_PORT = 443;

RoboReach.begin(WIFI_SSID, WIFI_PASSWORD, ROV_TOKEN, RELAY_HOST, RELAY_PORT);
```

Because the port is 443, the library opens a `wss://` connection on the `/ws` path, which is exactly what the ngrok HTTPS endpoint expects. Two ngrok-specific things to keep in mind:

- The TLS memory caveat from section 5 applies, since this is a `wss://` connection.
- On the free ngrok plan, ngrok can inject a browser interstitial warning page. WebSocket upgrade requests normally pass straight through, but if a handshake is intercepted, either use a paid ngrok domain or fall back to a plain `ws://` LAN connection on a non-443 port for local testing.

A complete, working example of this setup lives at [`firmware/esp8266/BasicControl/`](../../firmware/esp8266/BasicControl/). It is the ESP8266 counterpart to the library's `BasicControl` example, pre-wired for the ngrok case and carrying the pin, PWM and TLS notes inline.

## 7. Building an ESP8266 ROV: checklist

1. Install the **esp8266** boards package (ESP8266 Community) in the Arduino IDE, and select your board, for example NodeMCU 1.0 or LOLIN(WeMos) D1 mini.
2. Install the library and its dependencies as usual (**WebSockets** by Markus Sattler, **ArduinoJson** by Benoit Blanchon). The library's `architectures` field is now `esp32,esp8266`, so it shows up for both.
3. Wire the motor driver to PWM-capable pins: D5, D6, D7 (GPIO14, 12, 13). Keep motors off the boot-strapping pins (D3, D4, D8).
4. Start from the library's `BasicControl` example (it compiles on both chips) or from [`firmware/esp8266/BasicControl/`](../../firmware/esp8266/BasicControl/) if you are tunnelling through ngrok.
5. Fill in the WiFi credentials, the ROV token, and the relay host and port if you are not using the public server.
6. Flash, open the Serial Monitor at 115200 baud, and open the ROV's pilot page. The sub indicator turns green and button presses print on the monitor, exactly as on the ESP32.

## 8. Summary of the changes for maintainers

For anyone maintaining the library, ESP8266 support touched five places and nothing else:

- `src/RoboReach.h`: conditional WiFi header include.
- `src/RoboReach.cpp`: camera code guarded by `#if defined(ESP32)`, a non-ESP32 `beginCamera()` that fails cleanly, and the per-core `setSleep` / `setSleepMode` call.
- `library.properties`: `architectures=esp32,esp8266`, version bumped to `1.1.0`.
- `examples/BasicControl/BasicControl.ino`: portable PWM with an `#if defined(ESP32)` branch, and ESP8266 pin notes.
- `README.md`: a "Supported boards" section and updated installation notes.

Everything else in the library (`WebSocketsClient`, `ArduinoJson`, `Serial.printf`, `WiFi.status()/RSSI()/localIP()`, `constrain`, `millis`) is already portable across both cores.
