/*
 * Smart Blind Stick - Referensi Firmware ESP32 DevKit
 * ---------------------------------------------------------------------------
 * Hardware sesuai dokumen_spesifikasi_smart_blind_stick.md:
 * - ESP32 DevKit
 * - Sensor Ultrasonik HC-SR04 (TRIG_PIN, ECHO_PIN)
 * - Buzzer (BUZZER_PIN, opsional melalui transistor NPN 2N2222)
 * - Daya: Baterai 18650 3.7V + TP4056 + Step-up Converter 5V
 *
 * CATATAN KESELAMATAN:
 * Buzzer dikendalikan 100% secara LOKAL oleh ESP32 berdasarkan pembacaan
 * HC-SR04, tanpa ketergantungan pada koneksi Wi-Fi maupun website.
 *
 * Dependensi Library Arduino IDE / PlatformIO:
 * - WiFi.h (bawaan ESP32)
 * - HTTPClient.h (bawaan ESP32)
 * - Preferences.h (bawaan ESP32)
 * - ArduinoJson (v7)
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>

// ===================== KONFIGURASI PENGGUNA =====================
const char* WIFI_SSID       = "NAMA_WIFI_ANDA";
const char* WIFI_PASSWORD   = "PASSWORD_WIFI_ANDA";
const char* API_BASE_URL    = "http://ALAMAT_SERVER_ANDA:3000"; // Ganti dengan domain HTTPS produksi
const char* DEVICE_ID       = "ESP32-001";                      // Harus sama dengan device_code di website
const char* DEVICE_API_KEY  = "sbs_ganti_dengan_api_key_anda";  // Didapat saat mendaftarkan perangkat di website
const char* FIRMWARE_VER    = "1.0.0";

// ===================== KONFIGURASI PIN HARDWARE =====================
const int TRIG_PIN   = 5;
const int ECHO_PIN   = 18;
const int BUZZER_PIN = 19; // Terhubung langsung ke buzzer aktif atau basis NPN 2N2222 via resistor

// ===================== PARAMETER DEFAULT =====================
int warningDistanceCm            = 100;
int dangerDistanceCm             = 50;
unsigned long telemetryIntervalMs = 2000;
const unsigned long HEARTBEAT_INTERVAL_MS = 10000;
const unsigned long SENSOR_READ_INTERVAL_MS = 100;
const unsigned long WIFI_RETRY_INTERVAL_MS  = 10000;

int appliedConfigVersion = 0;

unsigned long lastSensorReadMs = 0;
unsigned long lastTelemetryMs  = 0;
unsigned long lastHeartbeatMs  = 0;
unsigned long lastWifiRetryMs  = 0;

bool lastBuzzerActive = false;
String lastSensorStatus = "unavailable";

Preferences prefs;

// Membaca jarak HC-SR04 dalam cm. Mengembalikan -1 jika timeout / tidak valid.
float readDistanceCm(String& statusOut) {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  // Timeout 25 ms (~430 cm maksimum efektif HC-SR04)
  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 25000);
  if (duration == 0) {
    statusOut = "unavailable";
    return -1.0f;
  }

  float distance = (duration * 0.0343f) / 2.0f;
  if (distance < 2.0f || distance > 400.0f) {
    statusOut = "out_of_range";
    return -1.0f;
  }

  statusOut = "normal";
  return distance;
}

// Kendali lokal buzzer (TIDAK bergantung pada Wi-Fi / internet)
bool updateLocalBuzzer(float distanceCm, const String& sensorStatus) {
  bool shouldBuzz = false;
  if (sensorStatus == "normal" && distanceCm > 0.0f && distanceCm <= warningDistanceCm) {
    shouldBuzz = true;
  }
  digitalWrite(BUZZER_PIN, shouldBuzz ? HIGH : LOW);
  return shouldBuzz;
}

void saveConfigToNvs() {
  prefs.begin("sbs_cfg", false);
  prefs.putInt("warn_cm", warningDistanceCm);
  prefs.putInt("dang_cm", dangerDistanceCm);
  prefs.putULong("tel_ms", telemetryIntervalMs);
  prefs.putInt("cfg_ver", appliedConfigVersion);
  prefs.end();
}

void loadConfigFromNvs() {
  prefs.begin("sbs_cfg", true);
  warningDistanceCm   = prefs.getInt("warn_cm", 100);
  dangerDistanceCm    = prefs.getInt("dang_cm", 50);
  telemetryIntervalMs = prefs.getULong("tel_ms", 2000);
  appliedConfigVersion = prefs.getInt("cfg_ver", 0);
  prefs.end();
}

void sendConfigAck(int configVersion, const char* status) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/iot/config/ack";
  http.begin(url);
  http.setTimeout(4000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_API_KEY);

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["config_version"] = configVersion;
  doc["status"] = status;

  String body;
  serializeJson(doc, body);
  http.POST(body);
  http.end();
}

void applyConfigFromResponse(const String& responseBody) {
  JsonDocument resp;
  if (deserializeJson(resp, responseBody) != DeserializationError::Ok) {
    return;
  }

  JsonObject cfg = resp["config"];
  if (cfg.isNull()) return;

  int serverVersion = cfg["config_version"] | 0;
  if (serverVersion <= appliedConfigVersion) return;

  int newWarning = cfg["warning_distance_cm"] | warningDistanceCm;
  int newDanger  = cfg["danger_distance_cm"] | dangerDistanceCm;
  unsigned long newInterval = cfg["telemetry_interval_ms"] | telemetryIntervalMs;

  if (newDanger >= 10 && newWarning <= 400 && newDanger < newWarning) {
    warningDistanceCm = newWarning;
    dangerDistanceCm = newDanger;
    telemetryIntervalMs = constrain(newInterval, 500UL, 60000UL);
    appliedConfigVersion = serverVersion;
    saveConfigToNvs();
    sendConfigAck(appliedConfigVersion, "synced");
  } else {
    sendConfigAck(serverVersion, "failed");
  }
}

void sendTelemetry(float distanceCm, const String& sensorStatus, bool buzzerActive) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/iot/telemetry";
  http.begin(url);
  http.setTimeout(4000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_API_KEY);

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  if (sensorStatus == "normal" && distanceCm >= 0.0f) {
    doc["distance_cm"] = roundf(distanceCm * 10.0f) / 10.0f;
  } else {
    doc["distance_cm"] = nullptr;
  }
  doc["buzzer_active"] = buzzerActive;
  doc["sensor_status"] = sensorStatus;
  doc["wifi_status"] = "connected";
  doc["firmware_version"] = FIRMWARE_VER;

  String body;
  serializeJson(doc, body);
  int code = http.POST(body);
  if (code == 200) {
    String respBody = http.getString();
    applyConfigFromResponse(respBody);
  }
  http.end();
}

void sendHeartbeat(const String& sensorStatus, bool buzzerActive) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/iot/heartbeat";
  http.begin(url);
  http.setTimeout(4000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_API_KEY);

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["wifi_status"] = "connected";
  doc["sensor_status"] = sensorStatus;
  doc["buzzer_active"] = buzzerActive;
  doc["firmware_version"] = FIRMWARE_VER;

  String body;
  serializeJson(doc, body);
  int code = http.POST(body);
  if (code == 200) {
    String respBody = http.getString();
    applyConfigFromResponse(respBody);
  }
  http.end();
}

void ensureWifiConnectedNonBlocking(unsigned long now) {
  if (WiFi.status() == WL_CONNECTED) return;
  if (now - lastWifiRetryMs < WIFI_RETRY_INTERVAL_MS) return;

  lastWifiRetryMs = now;
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  loadConfigFromNvs();

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void loop() {
  unsigned long now = millis();

  // 1. Pembacaan HC-SR04 & kendali buzzer LOKAL (prioritas utama, real-time)
  if (now - lastSensorReadMs >= SENSOR_READ_INTERVAL_MS) {
    lastSensorReadMs = now;

    String sensorStatus;
    float distanceCm = readDistanceCm(sensorStatus);
    bool buzzerActive = updateLocalBuzzer(distanceCm, sensorStatus);

    bool stateChanged =
      (buzzerActive != lastBuzzerActive) || (sensorStatus != lastSensorStatus);

    lastBuzzerActive = buzzerActive;
    lastSensorStatus = sensorStatus;

    // 2. Pengiriman telemetri ke server (terjadwal atau saat perubahan penting)
    if (WiFi.status() == WL_CONNECTED &&
        (stateChanged || (now - lastTelemetryMs >= telemetryIntervalMs))) {
      lastTelemetryMs = now;
      lastHeartbeatMs = now;
      sendTelemetry(distanceCm, sensorStatus, buzzerActive);
    }
  }

  // 3. Heartbeat berkala saat tidak ada pengiriman telemetri
  if (WiFi.status() == WL_CONNECTED && (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS)) {
    lastHeartbeatMs = now;
    sendHeartbeat(lastSensorStatus, lastBuzzerActive);
  }

  // 4. Reconnect Wi-Fi non-blocking
  ensureWifiConnectedNonBlocking(now);
}
