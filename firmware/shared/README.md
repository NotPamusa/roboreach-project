# Shared Firmware Resources

This folder is intended for shared assets, structs, or logic that may be used by both the ESP32 main controller and the ESP32-CAM module.

## WebSocket Message Protocol

All messages exchanged between the firmware, the relay server, and the browser are JSON objects sent over WebSockets (video frames from the ESP32-CAM being the one binary exception).

The authoritative protocol spec lives at [documentation/ws-communication/protocol.md](../../documentation/ws-communication/protocol.md). It covers registration by token, commands, analog axes, telemetry, logs, ping/pong latency, video, and the safety failsafe rules the firmware must implement.

In practice students never touch the wire format directly: the RoboReach Arduino library (`firmware/RoboReachLIBRARY/RoboReach/`) implements the whole protocol behind a Serial-like API. See [documentation/ARDUINO_LIBRARY/RoboReachLibrary.md](../../documentation/ARDUINO_LIBRARY/RoboReachLibrary.md).
