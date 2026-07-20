/*
 * BasicControl.ino  (ESP8266 build)
 *
 * The ESP8266 version of the RoboReach BasicControl example, pointed at a
 * relay exposed through an ngrok tunnel instead of the public server. Use
 * this to drive a NodeMCU / Wemos D1 Mini ROV while a relay runs on your own
 * machine.
 *
 * It behaves exactly like the ESP32 BasicControl: the library handles WiFi,
 * the connection to the pilot website and all the safety plumbing, and your
 * job is the robotics. Commands arrive as simple words. The website buttons
 * send these seven by default: "forward", "backward", "left", "right", "up",
 * "down", "stop".
 *
 * Motor layout used in this example (adapt to your build):
 *   Motor A -- left horizontal thruster  (motor id "A")
 *   Motor B -- right horizontal thruster (motor id "B")
 *   Motor C -- vertical thruster         (motor id "C")
 *
 * The pilot can cap each motor's maximum power with the calibration sliders
 * on the HUD. When a slider moves, the website sends a motor_limit message
 * (protocol section 3.3). The library receives it automatically and stores
 * the new cap; you read it with RoboReach.maxThrust("A"). Always multiply
 * your raw motor power by the cap before writing PWM so the calibration
 * takes effect immediately.
 *
 * See the WHAT IS DIFFERENT ON THE ESP8266 notes at the bottom of this file.
 */

#include <RoboReach.h>

// --- CONFIGURATION ---
const char *WIFI_SSID = "YourWiFiName";
const char *WIFI_PASSWORD = "YourWiFiPassword";
// Use the SAME token as your motor board, from the RoboReach website:
const char *ROV_TOKEN = "YourRovTokenHere"; // the ROV's 16-character token, generated on the ROV settings page.
// ---------------------

// --- RELAY (ngrok tunnel) ---
// ngrok is forwarding https://t-shirt-setback-scuba.ngrok-free.dev to a relay
// running on your machine. We pass only the bare host here, no "https://" and
// no trailing slash. Port 443 tells the library to use TLS (wss://) and the
// "/ws" path, which is exactly what the ngrok HTTPS endpoint expects.
const char *RELAY_HOST = "t-shirt-setback-scuba.ngrok-free.dev";
const uint16_t RELAY_PORT = 443;
// -----------------------------

// --- MOTOR PINS (PWM) ---
// ESP8266 pin notes: GPIO16 has no PWM and GPIO17/18 do not exist, so we use
// the NodeMCU D5/D6/D7 pins, which are GPIO14/12/13 and all support PWM.
const int PIN_MOTOR_A = 14; // D5, left horizontal
const int PIN_MOTOR_B = 12; // D6, right horizontal
const int PIN_MOTOR_C = 13; // D7, vertical
// ---------------------------------

// Write a motor output in the range -1.0 (full reverse) to +1.0 (full ahead).
// This maps the value to a 16-bit duty cycle and writes it to the given pin.
// Replace this function body with the calls your ESC library expects.
void writePWM(int pin, float power) {
  // Clamp to the valid range so a stray value never over-drives an ESC.
  power = constrain(power, -1.0f, 1.0f);

  // Simple linear mapping: -1.0 -> 0, 0.0 -> 32768, +1.0 -> 65535.
  // Many ESCs expect a 1000-2000 us pulse instead -- adapt as needed.
  int duty = (int)((power + 1.0f) * 0.5f * 65535.0f);

  // The ESP8266 uses the classic analogWrite for PWM (the ESP32's ledcWrite
  // does not exist here).
  analogWrite(pin, duty);
}

void setup() {
  Serial.begin(115200);

  // Configure PWM. The ESP8266 cannot go below 100 Hz with analogWrite, so
  // ESCs that strictly need 50 Hz servo pulses are better driven with the
  // Servo library on this chip. We match the ESP32 example's 16-bit duty range.
  analogWriteFreq(100);
  analogWriteRange(65535);

  // Connect to WiFi and register with the relay through the ngrok tunnel.
  // This is the 5-argument begin() overload: same as begin(ssid, pass, token)
  // but with an explicit host and port instead of the public server.
  RoboReach.begin(WIFI_SSID, WIFI_PASSWORD, ROV_TOKEN, RELAY_HOST, RELAY_PORT);
}

void loop() {
  // Keep the connection alive. Call this every loop, always.
  RoboReach.update();

  // Read the pilot's motor thrust caps. The library updates these whenever
  // the pilot adjusts a calibration slider (protocol motor_limit, section 3.3).
  // All caps default to 1.0 (full power) until the pilot changes them.
  float capA = RoboReach.maxThrust("A"); // left horizontal -- 0.0 to 1.0
  float capB = RoboReach.maxThrust("B"); // right horizontal -- 0.0 to 1.0
  float capC = RoboReach.maxThrust("C"); // vertical         -- 0.0 to 1.0

  // available() is true when the pilot pressed or released a button.
  if (RoboReach.available()) {
    String command = RoboReach.read();
    Serial.println("Pilot says: " + command);

    // Apply the thrust cap when writing each motor. Multiply the raw power
    // value by the cap so the pilot's calibration slider takes immediate
    // effect.
    if (command == "forward") {
      writePWM(PIN_MOTOR_A, 1.0f * capA); // left motor ahead
      writePWM(PIN_MOTOR_B, 1.0f * capB); // right motor ahead
    }
    if (command == "backward") {
      writePWM(PIN_MOTOR_A, -1.0f * capA);
      writePWM(PIN_MOTOR_B, -1.0f * capB);
    }
    if (command == "left") {
      writePWM(PIN_MOTOR_A, -0.6f * capA); // reverse left, forward right
      writePWM(PIN_MOTOR_B, 0.6f * capB);
    }
    if (command == "right") {
      writePWM(PIN_MOTOR_A, 0.6f * capA);
      writePWM(PIN_MOTOR_B, -0.6f * capB);
    }
    if (command == "up") {
      writePWM(PIN_MOTOR_C, 1.0f * capC);
    }
    if (command == "down") {
      writePWM(PIN_MOTOR_C, -1.0f * capC);
    }

    // "stop" also arrives automatically if the connection is lost (failsafe).
    if (command == "stop") {
      writePWM(PIN_MOTOR_A, 0.0f);
      writePWM(PIN_MOTOR_B, 0.0f);
      writePWM(PIN_MOTOR_C, 0.0f);
    }
  }
}

/*
 * WHAT IS DIFFERENT ON THE ESP8266 (versus the ESP32 BasicControl example):
 *
 * 1. Board package. Install the "esp8266" boards package (ESP8266 Community)
 *    and select your board, e.g. NodeMCU 1.0 or LOLIN(WeMos) D1 mini.
 *
 * 2. Motor pins. GPIO16 has no PWM and GPIO17/18 do not exist on the ESP8266,
 *    so this sketch uses D5/D6/D7 (GPIO14/12/13). The ESP32 example's 16/17/18
 *    would not work here.
 *
 * 3. PWM API. PWM is analogWrite plus analogWriteFreq / analogWriteRange, not
 *    the ESP32's ledcAttach / ledcWrite. The minimum frequency is 100 Hz, so
 *    true 50 Hz servo-pulse ESCs want the Servo library instead.
 *
 * 4. TLS over ngrok. The ngrok endpoint is HTTPS, so port 443 makes the
 *    library open a wss:// connection (BearSSL on the ESP8266). BearSSL wants
 *    roughly 22 KB of heap for its buffers, which is tight on this chip. If it
 *    fails to connect, watch the free heap (Serial, or send it as telemetry
 *    with RoboReach.send("heap", ESP.getFreeHeap())). The library connects
 *    without pinning the ngrok certificate, which is fine for development.
 *
 * 5. ngrok free interstitial. On the free plan ngrok can inject a browser
 *    warning page. WebSocket upgrade requests normally pass straight through,
 *    but if the handshake is intercepted, run the relay behind a paid ngrok
 *    domain or connect over the LAN with plain ws:// (a non-443 port) instead.
 *
 * Everything the library does for you (registration, ping replies, failsafe,
 * heartbeat, telemetry) is identical to the ESP32 build. The camera role is
 * the only feature the ESP8266 cannot do, since it has no camera peripheral.
 */
