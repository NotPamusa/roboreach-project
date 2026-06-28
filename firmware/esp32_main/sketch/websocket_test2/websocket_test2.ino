#include <WebSocketsClient.h>
#include <WiFi.h>

const char *ssid = "FlipperZero";
const char *password = "ContrassenyaSegura";

WebSocketsClient webSocket;

void webSocketEvent(WStype_t type, uint8_t *payload, size_t length) {
  switch (type) {
  case WStype_CONNECTED:
    Serial.println("Connected to relay!");
    webSocket.sendTXT("hello from ESP32");
    break;
  case WStype_TEXT:
    Serial.printf("Received: %s\n", payload);
    break;
  case WStype_DISCONNECTED:
    Serial.println("Disconnected!");
    break;
  }
}

void setup() {
  Serial.begin(115200);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED)
    delay(500);
  Serial.println("WiFi connected");

  webSocket.begin("your-server-ip-or-domain", 3001, "/");
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(5000); // auto-reconnect
}

void loop() { webSocket.loop(); }