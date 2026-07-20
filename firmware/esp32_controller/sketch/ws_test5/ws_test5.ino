/*
 * ws_test5.ino
 *
 * Full protocol v2 test client for the RoboReach relay.
 * Spec: documentation/ws-communication/protocol.md
 *
 * What this sketch implements (everything the future RoboReach library will
 * hide from students):
 *   - register with the ROV token, handle registered / error replies
 *   - echo every ping back as a pong with the same id (feeds the latency
 *     badge on the pilot page and proves the full end to end path)
 *   - parse command (open action string), axes and motor_limit
 *   - failsafe deadman: if no message arrives for FAILSAFE_MS while any
 *     motor is running, zero all motors
 *   - quiet heartbeat: a bare heartbeat every HEARTBEAT_MS, but only when
 *     nothing else has been sent in that window
 *   - telemetry every TELEMETRY_MS (rssi and uptime) and a log helper
 *
 * Motor drive is intentionally left as Serial prints (marked STUB below).
 * Wire in real PWM where those prints are.
 *
 * Libraries (Library Manager): "ArduinoJson", "WebSockets" by Markus Sattler.
 */

#include <ArduinoJson.h>
#include <WebSocketsClient.h>
#include <WiFi.h>

// ── Configuration ────────────────────────────────────────────────────────────

const char *ssid = "YourWiFiName";
const char *password = "YourWiFiPassword";

// The machine running the relay (relay/index.ts). LAN IP + port for local
// tests; switch to beginSSL with a wss host for internet tests.
const char *relay_host = "192.168.3.149";
const uint16_t relay_port = 3001;

// The ROV's 16 character token from the ROV settings page.
const char *rov_token = "YourRovTokenHere";

// Protocol version this sketch speaks (sent as "v" in register).
const int PROTOCOL_VERSION = 1;

// Safety: zero the motors when no message has arrived for this long while
// any motor is running. The browser pings every ~250 ms, so 1000 ms only
// trips when the pilot is genuinely gone (spec section 5.1).
const unsigned long FAILSAFE_MS = 1000;

// Liveness fallback: send a bare heartbeat when nothing else has gone out
// for this long (spec section 4.6).
const unsigned long HEARTBEAT_MS = 5000;

// How often to report telemetry. Keep modest: shared classroom WiFi.
const unsigned long TELEMETRY_MS = 2000;

// ── State ─────────────────────────────────────────────────────────────────────

WebSocketsClient webSocket;

bool registered = false;             // relay accepted our registration
unsigned long lastInboundMs = 0;     // when ANY message last arrived
unsigned long lastOutboundMs = 0;    // when we last sent anything
unsigned long lastTelemetryMs = 0;   // last telemetry batch

String currentAction = "stop";       // latest command action (edge-triggered)
float axX = 0, axY = 0, axZ = 0, axYaw = 0;  // latest axes values, -1..1
float motorLimit[3] = {1.0, 1.0, 1.0};       // calibration caps for A, B, C
bool motorsRunning = false;          // true while any motor should be spinning

// ── Send helpers ──────────────────────────────────────────────────────────────

// Serialize and send one JSON message, tracking the outbound timestamp so
// the quiet heartbeat knows when it is actually needed.
void sendJson(JsonDocument &doc) {
  String out;
  serializeJson(doc, out);
  webSocket.sendTXT(out);
  lastOutboundMs = millis();
}

// log: free text that shows up in the console area of the pilot page.
void sendLog(const char *text) {
  JsonDocument doc;
  doc["type"] = "log";
  doc["text"] = text;
  sendJson(doc);
}

// telemetry: one named numeric reading (spec section 4.1).
void sendTelemetry(const char *name, float value) {
  JsonDocument doc;
  doc["type"] = "telemetry";
  doc["name"] = name;
  doc["value"] = value;
  sendJson(doc);
}

// ── Motor control (STUBS) ─────────────────────────────────────────────────────

// STUB: bring every motor to a stop. Replace the print with real PWM writes.
void zeroMotors() {
  currentAction = "stop";
  axX = axY = axZ = axYaw = 0;
  motorsRunning = false;
  Serial.println("[motors] ALL STOP (stub)");
}

// STUB: act on the current command action. The action is an open string:
// handle the seven defaults here and add your own custom ones freely.
void applyAction(const String &action) {
  if (action == "stop") {
    zeroMotors();
    return;
  }

  motorsRunning = true;
  Serial.printf("[motors] action '%s' (stub)\n", action.c_str());
  // e.g.
  // if (action == "forward")  { left/right thrusters ahead, scaled by motorLimit }
  // if (action == "up")       { vertical thruster up, scaled by motorLimit[2] }
  // Unknown strings are yours to invent: a rebound button could send "climb".
}

// STUB: mix the analog axes into motor outputs for your motor layout.
void applyAxes() {
  bool anyInput = axX != 0 || axY != 0 || axZ != 0 || axYaw != 0;
  motorsRunning = anyInput;
  Serial.printf("[motors] axes x=%.2f y=%.2f z=%.2f yaw=%.2f (stub)\n",
                axX, axY, axZ, axYaw);
}

// ── Message handling ──────────────────────────────────────────────────────────

void handleMessage(uint8_t *payload) {
  lastInboundMs = millis();

  JsonDocument doc;
  DeserializationError error = deserializeJson(doc, payload);
  if (error) {
    Serial.printf("deserializeJson() failed: %s\n", error.c_str());
    return;
  }

  const char *rawType = doc["type"];
  if (!rawType) return;
  String msgType = rawType;

  if (msgType == "ping") {
    // Echo straight back with the same id. The relay forwards it to the
    // browser, which measures the full round trip. This runs on every
    // ping (~4x per second) so keep it lean.
    JsonDocument pong;
    pong["type"] = "pong";
    pong["id"] = doc["id"];
    sendJson(pong);

  } else if (msgType == "command") {
    const char *action = doc["action"];
    if (action) {
      currentAction = action;
      Serial.printf("==> COMMAND: %s <==\n", action);
      applyAction(currentAction);
    }

  } else if (msgType == "axes") {
    // Missing axes mean 0 (neutral), which the | 0.0f default handles.
    axX = doc["x"] | 0.0f;
    axY = doc["y"] | 0.0f;
    axZ = doc["z"] | 0.0f;
    axYaw = doc["yaw"] | 0.0f;
    applyAxes();

  } else if (msgType == "motor_limit") {
    // One motor per message: {"motor": "A", "limit": 0.8}
    const char *motor = doc["motor"];
    float limit = doc["limit"] | 1.0f;
    limit = constrain(limit, 0.0f, 1.0f);
    if (motor && motor[0] >= 'A' && motor[0] <= 'C' && motor[1] == '\0') {
      motorLimit[motor[0] - 'A'] = limit;
      Serial.printf("[calib] motor %s limit %.2f\n", motor, limit);
    }

  } else if (msgType == "registered") {
    registered = true;
    Serial.println("Relay accepted registration.");
    sendLog("firmware online");

  } else if (msgType == "error") {
    // The relay rejects and closes. invalid_token means the token above
    // does not match any ROV: fix the config, retrying won't help.
    const char *code = doc["code"];
    const char *message = doc["message"];
    Serial.printf("RELAY ERROR [%s]: %s\n",
                  code ? code : "?", message ? message : "");
  }
  // Unknown types are ignored on purpose (spec section 1).
}

// ── WebSocket events ──────────────────────────────────────────────────────────

void webSocketEvent(WStype_t type, uint8_t *payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      registered = false;
      Serial.println("Disconnected from relay.");
      break;
    case WStype_ERROR:
      Serial.printf("Socket error! Reason: %s\n", (char *)payload);
      break;
    case WStype_CONNECTED: {
      Serial.println("Connected to relay, registering...");
      JsonDocument doc;
      doc["type"] = "register";
      doc["role"] = "rov";
      doc["token"] = rov_token;
      doc["v"] = PROTOCOL_VERSION;
      sendJson(doc);
      break;
    }
    case WStype_TEXT:
      handleMessage(payload);
      break;
    default:
      break;
  }
}

// ── Arduino entry points ──────────────────────────────────────────────────────

void setup() {
  Serial.begin(115200);

  // Disable WiFi modem power save. With it on (the ESP32 default) the radio
  // dozes between access point beacons, so ping round trips alternate
  // between ~10 ms (radio awake) and 100 to 300 ms (waiting for the radio
  // to wake). A piloted ROV wants a steady low latency link; the extra
  // power draw is nothing next to the thrusters.
  WiFi.setSleep(false);

  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi connected");

  webSocket.begin(relay_host, relay_port, "/");
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(5000); // auto-reconnect if connection is lost
}

void loop() {
  webSocket.loop();

  unsigned long now = millis();

  // Failsafe deadman (spec section 5.1): the browser pings every ~250 ms,
  // so total silence for FAILSAFE_MS while driving means the pilot is gone.
  // Acts exactly as if a stop command had arrived.
  if (motorsRunning && now - lastInboundMs > FAILSAFE_MS) {
    Serial.println("FAILSAFE: no messages from pilot, stopping motors.");
    zeroMotors();
  }

  if (registered) {
    // Periodic telemetry: two flat readings the pilot page shows as chips.
    if (now - lastTelemetryMs > TELEMETRY_MS) {
      lastTelemetryMs = now;
      sendTelemetry("rssi", WiFi.RSSI());
      sendTelemetry("uptime", now / 1000);
    }

    // Quiet heartbeat: every send refreshes lastOutboundMs, so this only
    // fires when telemetry and pongs have genuinely gone silent.
    if (now - lastOutboundMs > HEARTBEAT_MS) {
      JsonDocument doc;
      doc["type"] = "heartbeat";
      sendJson(doc);
    }
  }
}
