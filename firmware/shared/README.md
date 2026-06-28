# Shared Firmware Resources

This folder is intended for shared assets, structs, or logic that may be used by both the ESP32 main controller and the ESP32-CAM module (or documented protocols for communication with the Next.js web app).

## WebSocket Message Protocol

All messages are JSON format objects sent over WebSockets.

### 1. Registration (`register`)
Sent by both the user (browser client) and the ROV (ESP32 main) immediately upon connecting.

**From Browser:**
```json
{
  "type": "register",
  "role": "user",
  "rovId": "rov-1"
}
```

**From ROV:**
```json
{
  "type": "register",
  "role": "rov",
  "rovId": "rov-1"
}
```

### 2. Heartbeat (`ping`)
Sent periodically (e.g., every 5 seconds) to maintain connection state.

```json
{
  "type": "ping"
}
```

### 3. Command (`command`)
Sent by the user (browser) to command movement. The relay forwards this to the matching ROV.

```json
{
  "type": "command",
  "instruction": "forward" | "backward" | "left" | "right" | "up" | "down" | "stop"
}
```

