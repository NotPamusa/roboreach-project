# Test 1: Local WebSocket Server (Direct Connection)

## What is this test?
In this initial test (`ws_localTest1`), the ESP32 acts as the **WebSocket Server**. The web browser acts as the **Client** and connects directly to the ESP32's IP address.

## Why did we do this?
Before building complex architectures with middlemen and internet routing, we needed to verify the absolute basics:
1. Can the ESP32 connect to a Wi-Fi network reliably?
2. Can the ESP32 host a WebSocket connection?
3. Can a web browser connect to it and exchange raw text?

By starting simple, we eliminate variables like firewalls, routers, or Node.js server bugs. If this test failed, we would know the issue was strictly with the ESP32 hardware or library.

## The Setup
1. **Firmware:** The ESP32 uses the `WebSocketsServer` class from the Markus Sattler library. It listens on port 81.
2. **Network:** Both the ESP32 and the computer running the HTML page must be connected to the **exact same Wi-Fi network**.
3. **Execution:** 
   - Flash the code.
   - Open the Serial Monitor to find the ESP32's local IP address (e.g., `192.168.1.50`).
   - Open the simple HTML test page and point the JavaScript WebSocket URL to `ws://192.168.1.50:81`.
   
## How it works
When the browser connects, the ESP32 logs the connection and sends a "Hello from ESP32!" message. Any text sent by the browser is simply "echoed" back to the browser by the ESP32. This proved two-way communication was functional.

## Files
- [ws_localTest1.ino](../../firmware/esp32_controller/sketch/ws_localTest1/ws_localTest1.ino) (Arduino IDE requires .ino file with the code to be inside a folder with the same name as the code file)
- [wsSimpleTest1.html](../../firmware/test/wsSimpleTest1.html)
