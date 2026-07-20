# Test 2: Relay Server Architecture (Local Network)

## What is this test?
In this test (`ws_test2`), the architecture is completely flipped. The ESP32 is no longer a server; it acts as a **Client**. Both the ESP32 and the Web Browser connect to a central **Node.js Relay Server** (`relay/index.ts`) running on a computer.

## Why did we do this?
For RoboReach, the ROV (ESP32) and the Pilot (Web Browser) will not be on the same Wi-Fi network in production. The ROV connects to the building's router (CIRS_n), while the pilot is using mobile data or at a completely different location. A direct connection is impossible because both devices are hidden behind NATs/firewalls.
By introducing a central Relay Server, both devices connect outwards to a known location, and the server routes messages between them.

Additionally, this test introduced **JSON payloads**. Instead of raw strings, we needed a structured way to say "who" is connecting and "what" command they want to execute.

## The Setup
1. **Server:** The Node.js Relay server is started on the local computer (port 3001) using `pm2` ('npx pm2 start ecosystem.config.js').
2. **Firmware:** The ESP32 uses `WebSocketsClient` to connect to the computer's local IP address (e.g., `192.168.3.149`).
3. **Libraries:** `ArduinoJson` (v7+) is introduced to easily parse and format JSON messages in C++.
4. **HTML Client:** The HTML page was upgraded to include directional buttons, connecting to `ws://localhost:3001`.

## How it works
1. **Registration:** When the ESP32 connects, it immediately sends a JSON payload: `{"type": "register", "role": "rov", "rovId": "ROV_TEST"}`. The browser does the same, but with `"role": "user"`.
2. **Routing:** The Node.js server pairs the User and the ROV based on their `rovId`.
3. **Commands:** When the user clicks "Forward", the browser sends `{"type": "command", "instruction": "forward"}`. The Node.js server receives it and instantly forwards it to the ESP32. The ESP32 parses the JSON and prints `==> EXECUTING COMMAND: forward <==`.

## Files
- [ws_test2.ino](../../firmware/esp32_controller/sketch/ws_test2/ws_test2.ino)
- [wsTestPage.html](../../firmware/test/wsTestPage.html)
- [relay/index.ts](../../relay/index.ts)
