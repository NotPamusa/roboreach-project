# RoboReach WebSockets: General Overview

## The Goal
The primary objective of the WebSocket implementation in RoboReach is to achieve **low-latency, real-time, bi-directional communication** between a Pilot (web browser) and a Submarine (ESP32). WebSockets are preferred over standard HTTP requests because they keep the connection open, eliminating the overhead of establishing a new connection for every single joystick movement.

## The Architecture: The Relay Pattern
We utilize a **Central Relay Server** architecture rather than a direct connection.

*   **ESP32 (ROV):** Acts as a WebSocket Client.
*   **Browser (User):** Acts as a WebSocket Client.
*   **Node.js Server (Relay):** Acts as the WebSocket Server, bridging the two clients.

### Why the Relay Pattern?
1.  **NAT/Firewall Traversal:** An ESP32 connected to a 4G router underwater cannot be easily reached from the outside internet. By having the ESP32 connect *outwards* to a public relay server, we bypass firewall issues.
2.  **Scalability:** A central server can manage multiple ROVs and multiple students/teachers simultaneously.
3.  **Security/Auth:** The Node.js server can hook into the Supabase database to verify user credentials before forwarding commands to the ROV.

## The Data Protocol (JSON)
All communication relies on structured JSON payloads. This ensures extensibility (adding new features like telemetry is easy) and cross-platform compatibility between C++ (ESP32) and TypeScript (Browser/Server).

**1. Registration Phase**
Upon connecting, every client must identify itself to the relay.
```json
TO BE DECIDED
{
  "type": "register",
  "role": "rov",      // or "user"
  "rovId": "ROV_TEST" // The specific submarine to link to
}
```

**2. Command Phase**
The user sends instructions to control the ROV.
```json
TO BE DECIDED
{
  "type": "command",
  "instruction": "forward"
}
```

## Tools & Libraries Used
- **PM2**: Used to keep the Node.js `ws-relay` server running persistently in the background. It allows us to view logs (`npx pm2 logs ws-relay`) and restart the server easily.
- **ts-node**: Allows PM2 to execute the TypeScript relay code directly. We configured `tsconfig.json` to override Next.js module resolution specifically for `ts-node` to avoid `ERR_MODULE_NOT_FOUND` errors.
- **ArduinoJson (v7)**: Used on the ESP32 to serialize and deserialize the JSON strings efficiently in memory.
- **WebSocketsClient (Markus Sattler)**: The core C++ library used on the ESP32 to manage the WebSocket connection, including secure SSL/TLS connections (`beginSSL`) required for internet routing.
- **Ngrok**: Used during development to expose the local Node.js server to the public internet, simulating a cloud environment and allowing the ESP32 to connect from cellular hotspots.
