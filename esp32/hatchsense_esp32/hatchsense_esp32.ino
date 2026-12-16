#include <ArduinoJson.h>
#include <DHT.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <Wire.h>
#include <hd44780.h>
#include <hd44780ioClass/hd44780_I2Cexp.h>

#include "config.h"

constexpr int HEATER_RELAY_PIN = 26;
constexpr int FAN_RELAY_PIN = 27;
constexpr int HUMIDIFIER_RELAY_PIN = 14;
constexpr int SPARE_RELAY_PIN = 12;
constexpr int HEATER_BUTTON_PIN = 17;
constexpr int FAN_BUTTON_PIN = 33;
constexpr int HUMIDIFIER_BUTTON_PIN = 13;
constexpr int MODE_BUTTON_PIN = 16;
constexpr int FLOAT_PIN = 25;
constexpr int DHT_PIN = 4;
constexpr int STATUS_LED_PIN = 2;

constexpr bool RELAY_ACTIVE_LOW = true;
constexpr bool FLOAT_SWITCH_LOW_MEANS_WATER_OK = true;

constexpr unsigned long SENSOR_INTERVAL_MS = 2500;
constexpr unsigned long TELEMETRY_INTERVAL_MS = 10000;
constexpr unsigned long LCD_INTERVAL_MS = 500;
constexpr unsigned long WIFI_RETRY_MS = 5000;
constexpr unsigned long MQTT_RETRY_MS = 5000;
constexpr unsigned long COMMAND_TIMEOUT_MS = 30000;
constexpr unsigned long BUTTON_DEBOUNCE_MS = 50;
constexpr unsigned long STARTUP_DELAY_MS = 5000;
constexpr int MQTT_BUFFER_SIZE = 512;

DHT dht(DHT_PIN, DHT11);
hd44780_I2Cexp lcd;
WiFiClient plainClient;
WiFiClientSecure secureClient;
WiFiClientSecure apiClient;
PubSubClient mqtt(MQTT_USE_TLS ? secureClient : plainClient);

const String topicTelemetry =
  String(MQTT_TOPIC_PREFIX) + "/" + MQTT_DEVICE_CODE + "/telemetry";
const String topicCommands =
  String(MQTT_TOPIC_PREFIX) + "/" + MQTT_DEVICE_CODE + "/commands";
const String topicStatus =
  String(MQTT_TOPIC_PREFIX) + "/" + MQTT_DEVICE_CODE + "/status";

unsigned long lastSensorRead = 0;
unsigned long lastTelemetryPublish = 0;
unsigned long lastLcdUpdate = 0;
unsigned long lastWifiAttempt = 0;
unsigned long lastMqttAttempt = 0;
unsigned long lastCommandAt = 0;

float temperatureC = NAN;
float humidityPercent = NAN;
bool sensorOk = false;
bool heaterOn = false;
bool fanOn = false;
bool humidifierOn = false;
String operatingMode = "AUTO";
bool offlineManualMode = false;
bool pendingStateSync = false;
float localTempMin = 37.2;
float localTempMax = 37.8;
float localHumMin = 50;
float localHumMax = 60;
unsigned long lastLocalControlChange = 0;

const int buttonPins[] = {
  HEATER_BUTTON_PIN,
  FAN_BUTTON_PIN,
  HUMIDIFIER_BUTTON_PIN,
  MODE_BUTTON_PIN
};
int lastButtonRaw[4] = {HIGH, HIGH, HIGH, HIGH};
int buttonStable[4] = {HIGH, HIGH, HIGH, HIGH};
unsigned long lastButtonChange[4] = {0, 0, 0, 0};

void writeRelay(int pin, bool on) {
  digitalWrite(pin, RELAY_ACTIVE_LOW ? (on ? LOW : HIGH) : (on ? HIGH : LOW));
}

void applyActuators(bool heater, bool fan, bool humidifier) {
  heaterOn = heater;
  fanOn = fan;
  humidifierOn = humidifier;

  writeRelay(HEATER_RELAY_PIN, heaterOn);
  writeRelay(FAN_RELAY_PIN, fanOn);
  writeRelay(HUMIDIFIER_RELAY_PIN, humidifierOn);
  writeRelay(SPARE_RELAY_PIN, false);
}

void allActuatorsOff() {
  applyActuators(false, false, false);
}

bool hasUsableCommands() {
  return lastCommandAt != 0 && millis() - lastCommandAt < COMMAND_TIMEOUT_MS;
}

void applyLocalAutomaticControl() {
  if (!sensorOk || !isfinite(temperatureC) || !isfinite(humidityPercent)) {
    allActuatorsOff();
    return;
  }

  const float midTemp = (localTempMin + localTempMax) / 2;
  const float midHumidity = (localHumMin + localHumMax) / 2;
  const bool heaterWanted = temperatureC <= localTempMin;
  const bool circulationWanted =
    !heaterWanted &&
    temperatureC >= localTempMin &&
    (millis() / 1000) % 60 < 20;
  const bool holdActive =
    lastLocalControlChange != 0 &&
    millis() - lastLocalControlChange < 30000;

  bool nextHeater = heaterOn;
  bool nextFan = fanOn;
  bool nextHumidifier = humidifierOn;

  if (!holdActive) {
    if (heaterWanted) {
      nextHeater = true;
      nextFan = false;
    } else if (temperatureC >= midTemp) {
      nextHeater = false;
    }

    if (!heaterWanted &&
        (temperatureC >= localTempMax ||
         humidityPercent >= localHumMax ||
         circulationWanted)) {
      nextFan = true;
      nextHeater = false;
    } else if (temperatureC <= midTemp && humidityPercent <= midHumidity) {
      nextFan = false;
    }

    if (humidityPercent <= localHumMin && waterIsAvailable()) {
      nextHumidifier = true;
    } else if (humidityPercent >= midHumidity || !waterIsAvailable()) {
      nextHumidifier = false;
    }
  }

  if (nextHeater != heaterOn ||
      nextFan != fanOn ||
      nextHumidifier != humidifierOn) {
    applyActuators(nextHeater, nextFan, nextHumidifier);
    lastLocalControlChange = millis();
  }
}

bool sendJsonRequest(const char* path, const JsonDocument& request) {
  HTTPClient http;
  const String url = String(API_BASE_URL) + path;
  apiClient.setInsecure();
  http.begin(apiClient, url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", DEVICE_API_KEY);

  String payload;
  serializeJson(request, payload);
  const int status = http.PUT(payload);
  const String response = http.getString();
  http.end();

  if (status < 200 || status >= 300) {
    Serial.printf("State sync failed: HTTP %d, %s\n", status, response.c_str());
    return false;
  }
  return true;
}

void syncOfflineState() {
  if (!pendingStateSync || WiFi.status() != WL_CONNECTED) {
    return;
  }

  JsonDocument modeRequest;
  modeRequest["mode"] = operatingMode;
  if (!sendJsonRequest("/device/mode", modeRequest)) {
    return;
  }

  if (operatingMode == "MANUAL") {
    JsonDocument actuatorRequest;
    actuatorRequest["heater"] = heaterOn;
    actuatorRequest["fan"] = fanOn;
    actuatorRequest["humidifier"] = humidifierOn;
    if (!sendJsonRequest("/device/actuators", actuatorRequest)) {
      return;
    }
  }

  pendingStateSync = false;
  offlineManualMode = false;
  Serial.println("Offline state synchronized");
}

void sendActuatorButtonRequest(const char* field, bool value) {
  if (WiFi.status() != WL_CONNECTED) {
    offlineManualMode = true;
    operatingMode = "MANUAL";
    if (strcmp(field, "heater") == 0) {
      heaterOn = value;
    } else if (strcmp(field, "fan") == 0) {
      fanOn = value;
    } else if (strcmp(field, "humidifier") == 0) {
      humidifierOn = value;
    }
    applyActuators(heaterOn, fanOn, humidifierOn);
    pendingStateSync = true;
    Serial.println("Offline manual control applied");
    return;
  }

  HTTPClient http;
  const String url = String(API_BASE_URL) + "/device/actuators";
  apiClient.setInsecure();
  http.begin(apiClient, url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", DEVICE_API_KEY);

  JsonDocument request;
  request[field] = value;
  String payload;
  serializeJson(request, payload);

  const int status = http.PUT(payload);
  if (status >= 200 && status < 300) {
    Serial.printf("Button request accepted: %s=%s\n", field, value ? "true" : "false");
  } else {
    Serial.printf("Button request failed: HTTP %d, %s\n", status, http.getString().c_str());
  }
  http.end();
}

void sendModeButtonRequest() {
  if (WiFi.status() != WL_CONNECTED) {
    offlineManualMode = !offlineManualMode;
    operatingMode = offlineManualMode ? "MANUAL" : "AUTO";
    if (!offlineManualMode) {
      allActuatorsOff();
    }
    pendingStateSync = true;
    Serial.printf("Offline mode: %s\n", operatingMode.c_str());
    return;
  }

  const String nextMode = operatingMode == "MANUAL" ? "AUTO" : "MANUAL";
  HTTPClient http;
  const String url = String(API_BASE_URL) + "/device/mode";
  apiClient.setInsecure();
  http.begin(apiClient, url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", DEVICE_API_KEY);

  JsonDocument request;
  request["mode"] = nextMode;
  String payload;
  serializeJson(request, payload);

  const int status = http.PUT(payload);
  if (status >= 200 && status < 300) {
    Serial.printf("Mode request accepted: %s\n", nextMode.c_str());
  } else {
    Serial.printf("Mode request failed: HTTP %d, %s\n", status, http.getString().c_str());
  }
  http.end();
}

void handleButtonPress(int buttonIndex) {
  if (buttonIndex == 3) {
    sendModeButtonRequest();
    return;
  }

  if (operatingMode == "AUTO" && WiFi.status() == WL_CONNECTED) {
    Serial.println("Switch to MANUAL in the HatchSense website before using buttons");
    return;
  }

  if (buttonIndex == 0) {
    sendActuatorButtonRequest("heater", !heaterOn);
  } else if (buttonIndex == 1) {
    sendActuatorButtonRequest("fan", !fanOn);
  } else if (buttonIndex == 2) {
    sendActuatorButtonRequest("humidifier", !humidifierOn);
  }
}

void readButtons(unsigned long now) {
  for (int i = 0; i < 4; i++) {
    const int reading = digitalRead(buttonPins[i]);

    if (reading != lastButtonRaw[i]) {
      lastButtonChange[i] = now;
    }

    if (now - lastButtonChange[i] >= BUTTON_DEBOUNCE_MS &&
        reading != buttonStable[i]) {
      buttonStable[i] = reading;
      if (buttonStable[i] == LOW) {
        handleButtonPress(i);
      }
    }

    lastButtonRaw[i] = reading;
  }
}

void handleCommands(char* topic, byte* payload, unsigned int length) {
  if (String(topic) != topicCommands) {
    return;
  }

  JsonDocument command;
  const DeserializationError error = deserializeJson(command, payload, length);
  if (error) {
    Serial.printf("Invalid command JSON: %s\n", error.c_str());
    allActuatorsOff();
    return;
  }

  if (!command["actuators"].is<JsonObject>() ||
      !command["mode"].is<const char*>()) {
    Serial.println("Command is missing mode or actuators");
    allActuatorsOff();
    return;
  }

  const JsonObject actuators = command["actuators"];
  const JsonObject setpoints = command["setpoints"];
  operatingMode = command["mode"].as<const char*>();
  localTempMin = setpoints["temp_min"] | localTempMin;
  localTempMax = setpoints["temp_max"] | localTempMax;
  localHumMin = setpoints["humid_min"] | localHumMin;
  localHumMax = setpoints["humid_max"] | localHumMax;
  if (command["lockdown"] | false) {
    localHumMin = 65;
    localHumMax = 70;
  }
  offlineManualMode = operatingMode == "MANUAL";
  applyActuators(
    actuators["heater"] | false,
    actuators["fan"] | false,
    actuators["humidifier"] | false
  );
  lastCommandAt = millis();

  Serial.printf(
    "Applied %s: heater=%s fan=%s humidifier=%s\n",
    operatingMode.c_str(),
    heaterOn ? "ON" : "OFF",
    fanOn ? "ON" : "OFF",
    humidifierOn ? "ON" : "OFF"
  );
}

void connectWiFi(unsigned long now) {
  if (WiFi.status() == WL_CONNECTED || now - lastWifiAttempt < WIFI_RETRY_MS) {
    return;
  }

  lastWifiAttempt = now;
  Serial.printf("Connecting to Wi-Fi %s\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void connectMqtt(unsigned long now) {
  if (WiFi.status() != WL_CONNECTED ||
      mqtt.connected() ||
      now - lastMqttAttempt < MQTT_RETRY_MS) {
    return;
  }

  lastMqttAttempt = now;
  const String clientId =
    "hatchsense-" + String((uint32_t)ESP.getEfuseMac(), HEX);

  Serial.printf("Connecting to MQTT as %s\n", clientId.c_str());
  const bool connected = mqtt.connect(
    clientId.c_str(),
    MQTT_USERNAME,
    MQTT_PASSWORD,
    topicStatus.c_str(),
    1,
    true,
    "offline"
  );

  if (!connected) {
    Serial.printf("MQTT connection failed, state=%d\n", mqtt.state());
    return;
  }

  mqtt.publish(topicStatus.c_str(), "online", true);
  mqtt.subscribe(topicCommands.c_str(), 1);
  Serial.printf("Subscribed to %s\n", topicCommands.c_str());
}

void readSensors() {
  const float humidity = dht.readHumidity();
  const float temperature = dht.readTemperature();

  sensorOk = !isnan(temperature) && !isnan(humidity);
  if (sensorOk) {
    temperatureC = temperature;
    humidityPercent = humidity;
  } else {
    temperatureC = NAN;
    humidityPercent = NAN;
  }
}

bool waterIsAvailable() {
  const int level = digitalRead(FLOAT_PIN);
  return FLOAT_SWITCH_LOW_MEANS_WATER_OK ? level == LOW : level == HIGH;
}

int waterLevelPercent() {
  return waterIsAvailable() ? 100 : 0;
}

void publishTelemetry() {
  if (!mqtt.connected()) {
    return;
  }

  JsonDocument telemetry;
  if (sensorOk) {
    telemetry["temperature"] = temperatureC;
    telemetry["humidity"] = humidityPercent;
  } else {
    telemetry["temperature"] = nullptr;
    telemetry["humidity"] = nullptr;
  }
  telemetry["water_level"] = waterLevelPercent();

  String payload;
  serializeJson(telemetry, payload);

  if (mqtt.publish(topicTelemetry.c_str(), payload.c_str(), false)) {
    Serial.printf("Telemetry: %s\n", payload.c_str());
  } else {
    Serial.println("Telemetry publish failed");
  }
}

void updateLcd() {
  char firstLine[17];
  char secondLine[17];

  if (sensorOk) {
    snprintf(
      firstLine,
      sizeof(firstLine),
      "%s %4.1fC %2.0f%%",
      operatingMode.c_str(),
      temperatureC,
      humidityPercent
    );
  } else {
    snprintf(firstLine, sizeof(firstLine), "%s SENSOR FAULT", operatingMode.c_str());
  }

  snprintf(
    secondLine,
    sizeof(secondLine),
    "B:%d F:%d H:%d W:%d",
    heaterOn,
    fanOn,
    humidifierOn,
    waterLevelPercent()
  );

  lcd.setCursor(0, 0);
  lcd.print(firstLine);
  lcd.setCursor(0, 1);
  lcd.print(secondLine);
}

void setup() {
  Serial.begin(115200);

  // Set the output latches before enabling outputs so active-low relays are
  // released during ESP32 reset and boot.
  digitalWrite(HEATER_RELAY_PIN, HIGH);
  digitalWrite(FAN_RELAY_PIN, HIGH);
  digitalWrite(HUMIDIFIER_RELAY_PIN, HIGH);
  digitalWrite(SPARE_RELAY_PIN, HIGH);

  pinMode(HEATER_RELAY_PIN, OUTPUT);
  pinMode(FAN_RELAY_PIN, OUTPUT);
  pinMode(HUMIDIFIER_RELAY_PIN, OUTPUT);
  pinMode(SPARE_RELAY_PIN, OUTPUT);
  for (int i = 0; i < 4; i++) {
    pinMode(buttonPins[i], INPUT_PULLUP);
    const int initialState = digitalRead(buttonPins[i]);
    lastButtonRaw[i] = initialState;
    buttonStable[i] = initialState;
  }
  pinMode(FLOAT_PIN, INPUT_PULLUP);
  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, LOW);
  allActuatorsOff();

  Serial.println("Startup stabilization: relays held OFF for 5 seconds");
  delay(STARTUP_DELAY_MS);

  Wire.begin(21, 22);
  const int lcdStatus = lcd.begin(16, 2);
  if (lcdStatus != 0) {
    Serial.printf("LCD initialization failed: %d\n", lcdStatus);
  } else {
    lcd.backlight();
    lcd.clear();
    lcd.print("HatchSense");
    lcd.setCursor(0, 1);
    lcd.print("Relays OFF");
  }

  dht.begin();
  readSensors();

#if MQTT_USE_TLS
  if (MQTT_ALLOW_INSECURE_TLS) {
    secureClient.setInsecure();
  } else {
    secureClient.setCACert(MQTT_CA_CERT);
  }
#endif

  apiClient.setInsecure();

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(MQTT_BUFFER_SIZE);
  mqtt.setCallback(handleCommands);

  WiFi.mode(WIFI_STA);
  connectWiFi(millis());
  lastSensorRead = millis();
  lastTelemetryPublish = millis();
  lastLcdUpdate = millis();

  Serial.printf("Device code: %s\n", MQTT_DEVICE_CODE);
  Serial.printf("Telemetry topic: %s\n", topicTelemetry.c_str());
  Serial.printf("Commands topic: %s\n", topicCommands.c_str());
}

void loop() {
  const unsigned long now = millis();

  readButtons(now);
  connectWiFi(now);
  syncOfflineState();
  connectMqtt(now);

  if (mqtt.connected()) {
    mqtt.loop();
    digitalWrite(STATUS_LED_PIN, HIGH);
  } else {
    digitalWrite(STATUS_LED_PIN, LOW);
  }

  if (now - lastSensorRead >= SENSOR_INTERVAL_MS) {
    lastSensorRead = now;
    readSensors();
  }

  if (now - lastTelemetryPublish >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryPublish = now;
    publishTelemetry();
  }

  if (!hasUsableCommands()) {
    if (!offlineManualMode) {
      applyLocalAutomaticControl();
    }
  }

  if (now - lastLcdUpdate >= LCD_INTERVAL_MS) {
    lastLcdUpdate = now;
    updateLcd();
  }
}
