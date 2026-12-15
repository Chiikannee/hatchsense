#pragma once

#define WIFI_SSID "GFiber_211E9"
#define WIFI_PASSWORD "724AF454"

#define MQTT_HOST "i3272f12.ala.asia-southeast1.emqxsl.com"
#define MQTT_PORT 8883
#define MQTT_USERNAME "group01"
#define MQTT_PASSWORD "12345"
#define MQTT_DEVICE_CODE "ESP32-INC-XXXX"
#define MQTT_TOPIC_PREFIX "hatchsense"

// Set to true for mqtts:// brokers. For production, provide the broker CA
// certificate and leave MQTT_ALLOW_INSECURE_TLS false.
#define MQTT_USE_TLS true
#define MQTT_ALLOW_INSECURE_TLS false
static const char MQTT_CA_CERT[] = R"EOF(
-----BEGIN CERTIFICATE-----
PASTE_YOUR_EMQX_CA_OR_SERVER_CERTIFICATE_HERE
-----END CERTIFICATE-----
)EOF";
