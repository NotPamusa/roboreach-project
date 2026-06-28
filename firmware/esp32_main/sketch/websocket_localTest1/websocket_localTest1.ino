#include <WebSocketsServer.h> // "WebSockets" by Markus Sattler in Library Manager
#include <WiFi.h>

// Replace with your network credentials
const char *ssid = "FlipperZero";
const char *password = "ContrassenyaSegura";

// Start a WebSocket server on port 81
WebSocketsServer webSocket = WebSocketsServer(81);

void webSocketEvent(uint8_t num, WStype_t type, uint8_t *payload,
                    size_t length) {
  switch (type) {
  case WStype_DISCONNECTED:
    Serial.printf("[%u] Disconnected!\n", num);
    break;
  case WStype_CONNECTED: {
    IPAddress ip = webSocket.remoteIP(num);
    Serial.printf("[%u] Connected from %d.%d.%d.%d url: %s\n", num, ip[0],
                  ip[1], ip[2], ip[3], payload);

    // Send message to client
    webSocket.sendTXT(num, "Hello from ESP32!");
    break;
  }
  case WStype_TEXT:
    Serial.printf("[%u] Received Text: %s\n", num, payload);

    // Echo the message back to the client
    webSocket.sendTXT(num, payload);
    break;
  case WStype_BIN:
    Serial.printf("[%u] Received binary length: %u\n", num, length);
    break;
  default:
    break;
  }
}

void setup() {
  Serial.begin(115200);

  // Connect to Wi-Fi
  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }

  Serial.println("\nWiFi connected!");
  Serial.print("ESP32 IP Address: ");
  Serial.println(WiFi.localIP());

  // Start the WebSocket server
  webSocket.begin();
  webSocket.onEvent(webSocketEvent);
}

void loop() {
  // Constantly check for WebSocket events
  webSocket.loop();
}
