#include <ArduinoJson.h>      // "ArduinoJson" Library
#include <WebSocketsClient.h> // "WebSockets" by Markus Sattler in Library Manager
#include <WiFi.h>

const char *ssid = "YourWiFiName";
const char *password = "YourWiFiPassword";

// TODO: Replace this with your computer's local IP address where the Relay
// Server is running
const char *websockets_server_host = "192.168.3.149";
const uint16_t websockets_server_port = 3001;

WebSocketsClient webSocket;

void webSocketEvent(WStype_t type, uint8_t *payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      Serial.printf("Disconnected! Reason: %s\n", (char*)payload);
      break;
    case WStype_ERROR:
      Serial.printf("Error! Reason: %s\n", (char*)payload);
      break;
    case WStype_CONNECTED: {
      Serial.println("Connected to relay!");

      // Create and send registration JSON
      // {"type": "register", "role": "rov", "token": "YOUR_16_CHAR_TOKEN"}
      JsonDocument doc;
      doc["type"] = "register";
      doc["role"] = "rov";
      doc["token"] = "c35b49aa2c3c4fa6";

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

  Serial.println("Testing relay connectivity...");
  WiFiClient testClient;
  if (testClient.connect("192.168.3.149", 3001)) {
    Serial.println("Successfully connected to relay port!");
    testClient.stop();
  } else {
    Serial.println("FAILED to connect to relay port!");
  }

  // Connect to the Relay Server
  webSocket.begin(websockets_server_host, websockets_server_port, "/");
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(5000); // auto-reconnect if connection is lost
}

void loop() { webSocket.loop(); }