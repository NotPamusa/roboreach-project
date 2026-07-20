# Firmware

Everything in this folder runs on (or talks to) the microcontrollers inside a RoboReach ROV. It contains two kinds of content, and the distinction matters:

1. **Ready-to-use sketches** that students flash onto their boards. These are the firmware actually used in the workshops.
2. **Development and test sketches** written while building the WebSocket relay and the communication protocol, before the RoboReach Arduino library existed. They are kept deliberately as a record of that process (see below).

All sketches in category 1 depend on the **RoboReach Arduino library**, which implements the whole WebSocket protocol behind a Serial-like API so students only write robotics code. The library is developed in its own git repository, publicly available at <https://github.com/NotPamusa/RoboReach>. A working copy lives at `RoboReachLIBRARY/RoboReach/` during development, but the GitHub repository is the authoritative source. See [documentation/ARDUINO_LIBRARY/RoboReachLibrary.md](../documentation/ARDUINO_LIBRARY/RoboReachLibrary.md) for its design and API.

## Folder map

| Folder | What it is |
| --- | --- |
| `esp32_controller/BasicControl/` | The standard student firmware for the main ESP32 board: receives the seven default pilot commands and drives the three thrusters, with motor power caps from the HUD calibration sliders. |
| `esp32_cam/CameraStream_v1/` | Firmware for the AI-Thinker ESP32-CAM module: streams first-person JPEG video to the pilot page. Flashed to a separate chip that shares the same ROV token as the motor board. |
| `esp8266/BasicControl/` | The ESP8266 (NodeMCU / Wemos D1 Mini) build of BasicControl, pointed at a locally hosted relay through an ngrok tunnel. Also used to verify the library's ESP8266 support (see [documentation/ARDUINO_LIBRARY/ESP8266_Support.md](../documentation/ARDUINO_LIBRARY/ESP8266_Support.md)). |
| `esp32_controller/sketch/` | The protocol development sketches, `ws_localTest1` through `ws_test5`. Historical, superseded by the library. |
| `test/` | Minimal browser-side HTML pages used alongside the early sketches to exercise the WebSocket path by hand. |
| `shared/` | Pointers to resources shared by all firmware: the protocol spec and the library docs. |
| `RoboReachLIBRARY/` | Working copy of the RoboReach Arduino library (its own git repository, linked above). |

## The development sketches, and why they are still here

The relay, the protocol and the library were not written in one pass. They were validated through a ladder of small sketches, where each step isolates exactly one new variable:

- `sketch/ws_localTest1/`: the ESP32 acts as a WebSocket **server** and the browser connects to it directly inside the same local network. This only proves the basics: the board holds WiFi, hosts a connection and exchanges text. No relay involved. The matching browser pages are `test/wsSimpleTest1.html` (bare connection check) and `test/wsTestPage.html` (a button-grid controller page). Documented in [01_local_server_test.md](../documentation/ws-communication/01_local_server_test.md).
- `sketch/ws_test2/` and `ws_test3/`: the architecture flips to its final shape. The relay sits in the middle and both the board and the browser connect to it as **clients**. This step introduces JSON registration with roles, command routing and ArduinoJson. Documented in [02_relay_client_test.md](../documentation/ws-communication/02_relay_client_test.md). The same setup was then proven over the real Internet, exposing the local relay with ngrok and connecting the board over TLS (`wss://`) from an independent mobile network, documented in [03_ngrok_internet_test.md](../documentation/ws-communication/03_ngrok_internet_test.md).
- `sketch/ws_test4/`: implements registration and commands against the real relay code.
- `sketch/ws_test5/`: the complete `rov` side of the protocol without any library: safety failsafe, ping and pong for the latency badge, telemetry and heartbeat, tested function by function against the real pilot HUD. The RoboReach library was remodeled directly from this sketch, which is why it is the most valuable one to read.

These sketches are intentionally preserved rather than deleted: they are the traceable record of how the relay and the library were tested and grown, and several of them appear as code snippets in the project's memòria. The full narrative of this staged testing process is in **chapter 9 of the memòria (Implementació i proves)**, in its final "Proves" section.

## Flashing the student sketches

Each sketch's header comment explains its board settings and wiring assumptions. In short: install the RoboReach library, open the sketch in the Arduino IDE, fill in the WiFi credentials and the 16-character ROV token generated on the website's ROV settings page, and upload. The motor board and the camera board are flashed separately but must share the same token, which is what pairs their video and controls to the same ROV on the website.
