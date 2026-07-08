#include <ArduinoJson.h>      // "ArduinoJson" Library
#include <WebSocketsClient.h> // "WebSockets" by Markus Sattler in Library Manager
#include <WiFi.h>

const char *ssid = "FlipperZero";
const char *password = "ContrassenyaSegura";

// TODO: Replace this with your computer's local IP address where the Relay
// Server is running
const char *websockets_server_host = "t-shirt-setback-scuba.ngrok-free.dev";
const uint16_t websockets_server_port = 443;

WebSocketsClient webSocket;

void webSocketEvent(WStype_t type, uint8_t *payload, size_t length) {
  switch (type) {
  case WStype_CONNECTED: {
    Serial.println("Connected to relay!");

    // Create and send registration JSON
    // {"type": "register", "role": "rov", "rovId": "ROV_TEST"}
    JsonDocument doc;
    doc["type"] = "register";
    doc["role"] = "rov";
    doc["rovId"] = "ROV_TEST";

    String jsonString;
    serializeJson(doc, jsonString);
    webSocket.sendTXT(jsonString);
    Serial.println("Sent registration packet.");
    break;
  }
  case WStype_TEXT: {
    Serial.printf("Received: %s\n", payload);

    // Parse incoming JSON message
    JsonDocument doc;
    DeserializationError error = deserializeJson(doc, payload);

    if (error) {
      Serial.print("deserializeJson() failed: ");
      Serial.println(error.c_str());
      return;
    }

    const char *msgType = doc["type"];
    if (msgType && String(msgType) == "command") {
      const char *instruction = doc["instruction"];
      Serial.printf("==> EXECUTING COMMAND: %s <==\n", instruction);

      // Add your motor control logic here based on the instruction
      // e.g.
      // if (String(instruction) == "forward") { ... }
      // else if (String(instruction) == "stop") { ... }
    }
    break;
  }
  case WStype_DISCONNECTED:
    Serial.println("Disconnected!");
    break;
  }
}

void setup() {
  Serial.begin(115200);
  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi connected");

  // Connect to the Relay Server over the internet
  webSocket.beginSSL(websockets_server_host, websockets_server_port, "/");
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(5000); // auto-reconnect if connection is lost
}

void loop() { webSocket.loop(); }