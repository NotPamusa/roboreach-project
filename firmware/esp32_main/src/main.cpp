#include "config.h"
#include <Arduino.h>
#include <ArduinoJson.h>
#include <ArduinoWebsockets.h>
#include <WiFi.h>

using namespace websockets;

WebsocketsClient wsClient;
unsigned long lastPingTime = 0;
const unsigned long pingInterval = 5000; // 5 seconds
bool isRegistered = false;

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED)
    return;

  Serial.print("Connecting to WiFi: ");
  Serial.println(WIFI_SSID);

  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int retries = 0;
  while (WiFi.status() != WL_CONNECTED && retries < 20) {
    delay(500);
    Serial.print(".");
    retries++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi Connected!");
    Serial.print("IP Address: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\nWiFi Connection Failed! Retrying in loop...");
  }
}

void sendRegistration() {
  JsonDocument doc;
  doc["type"] = "register";
  doc["role"] = "rov";
  doc["rovId"] = ROV_ID;

  String jsonString;
  serializeJson(doc, jsonString);

  Serial.print("Sending registration: ");
  Serial.println(jsonString);
  wsClient.send(jsonString);
  isRegistered = true;
}

void onMessageCallback(WebsocketsMessage message) {
  Serial.print("Received WS Message: ");
  Serial.println(message.data());

  JsonDocument doc;
  DeserializationError error = deserializeJson(doc, message.data());

  if (error) {
    Serial.print("deserializeJson() failed: ");
    Serial.println(error.f_str());
    return;
  }

  const char *type = doc["type"];
  if (type && strcmp(type, "command") == 0) {
    const char *instruction = doc["instruction"];
    if (instruction) {
      Serial.print("Command received: ");
      Serial.println(instruction);

      // TODO: Map instruction to actual motor outputs
      // E.g., if strcmp(instruction, "forward") == 0 -> setMotors(...)
    }
  }
}

void onEventCallback(WebsocketsEvent event, String data) {
  if (event == WebsocketsEvent::ConnectionOpened) {
    Serial.println("WebSocket Connection Opened!");
    sendRegistration();
  } else if (event == WebsocketsEvent::ConnectionClosed) {
    Serial.println("WebSocket Connection Closed!");
    isRegistered = false;
  }
}

void connectWebSocket() {
  if (wsClient.available())
    return;

  Serial.print("Connecting to WS Relay Server: ");
  Serial.println(WS_SERVER_URL);

  wsClient.onMessage(onMessageCallback);
  wsClient.onEvent(onEventCallback);

  // Insecure connection for local/dev servers (no SSL cert check)
  wsClient.setInsecure();

  bool connected = wsClient.connect(WS_SERVER_URL);
  if (connected) {
    Serial.println("WebSocket connection initiated.");
  } else {
    Serial.println("WebSocket connection failed!");
  }
}

void setup() {
  Serial.begin(115200);
  delay(1000); // Give serial monitor time to connect
  Serial.println("\nRoboReach Main Controller Initializing...");

  connectWiFi();
  connectWebSocket();
}

void loop() {
  // 1. Maintain WiFi Connection
  if (WiFi.status() != WL_CONNECTED) {
    isRegistered = false;
    connectWiFi();
    return;
  }

  // 2. Maintain WebSocket Connection
  if (!wsClient.available()) {
    isRegistered = false;
    connectWebSocket();
    delay(2000); // Don't spam retries
    return;
  }

  // 3. Poll for messages and maintain connection heartbeat
  wsClient.poll();

  // 4. Send heartbeats (ping) every interval
  unsigned long now = millis();
  if (isRegistered && (now - lastPingTime >= pingInterval)) {
    lastPingTime = now;

    JsonDocument doc;
    doc["type"] = "ping";

    String jsonString;
    serializeJson(doc, jsonString);
    wsClient.send(jsonString);
  }
}
