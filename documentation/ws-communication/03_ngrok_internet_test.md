# Test 3: Internet Connection via Ngrok

## What is this test?
In this test (`ws_test3`), the architecture remains the same as Test 2 (Client -> Relay Server <- Client), but the network boundaries are expanded. The Relay server is exposed to the **public internet** using Ngrok, allowing the ESP32 to connect from a completely different network (like a mobile hotspot).

## Why did we do this?
We needed to simulate the final production environment. In production, the Relay Server will be hosted in the cloud (a university's server), and it will have a public HTTPS domain. 

Testing over Ngrok proves that:
1. The ESP32 can connect securely over SSL/TLS (`wss://`).
2. The JSON protocol and routing work flawlessly over the internet with real-world latency.
3. The system does not rely on local subnet tricks (like mDNS or local IP routing).

## The Setup
1. **Ngrok:** The command `ngrok http 3001` is run on the computer hosting the Node.js Relay Server. Ngrok provides a public URL (e.g., `t-shirt-setback-scuba.ngrok-free.dev`).
2. **Firmware:** 
   - The ESP32 Wi-Fi credentials are changed to a mobile hotspot (or another network).
   - The `websockets_server_host` is updated to the Ngrok domain.
   - The connection logic is changed from `webSocket.begin(...)` to `webSocket.beginSSL(...)` to handle the encrypted connection required by Ngrok on port 443.
3. **HTML Client:** The browser can be opened from a phone or a different network, pointing its WebSocket connection to the secure `wss://` Ngrok URL.

## How it works
The flow is exactly the same as Test 2 (Registration -> Command Routing), but the data travels through Ngrok's encrypted tunnels across the public internet before hitting the local Node.js server.

## Files
- [ws_test3.ino](../../firmware/esp32_controller/sketch/ws_test3/ws_test3.ino)
- [wsTestPage.html](../../firmware/test/wsTestPage.html)
- [relay/index.ts](../../relay/index.ts)
