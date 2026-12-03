/*
 * Smart Blind Stick - Firmware Integrasi ESP32 DevKit (Arduino Core 3.x)
 * ---------------------------------------------------------------------------
 * Baseline Hardware (sesuai firmware/code_stick.ino yang sudah teruji):
 * - ESP32 DevKit (Dual-Core FreeRTOS)
 * - 1x Sensor Ultrasonik HC-SR04:
 *     * TRIG  -> GPIO 5
 *     * ECHO  -> GPIO 4 (WAJIB melalui pembagi tegangan dari 5V ke <= 3.3V)
 * - 1x Buzzer -> GPIO 17 (dikendalikan dengan LEDC PWM: ledcAttach & ledcWriteTone)
 * - Daya: Baterai 18650 3.7V + TP4056 + Step-up Converter 5V
 * - Tanpa GPS, tanpa motor getar, tanpa sensor baterai, tanpa dioda 1N4007.
 *
 * ARSITEKTUR KESELAMATAN (NON-BLOCKING DUAL-CORE):
 * - Core 1 (sensorBuzzerTask, prioritas tinggi):
 *     Membaca HC-SR04 (median 3 sampel + hysteresis) & mengendalikan buzzer
 *     secara 100% LOKAL via LEDC PWM. Tidak pernah terblokir oleh Wi-Fi / HTTP.
 * - Core 0 (networkSyncTask, prioritas normal):
 *     Menangani reconnect Wi-Fi, HTTP POST telemetry/heartbeat, polling konfigurasi
 *     batas jarak dari website, penyimpanan NVS (Preferences), dan retry ACK.
 *
 * Dependensi Library Arduino IDE / PlatformIO:
 * - Board package: esp32 by Espressif Systems versi 3.x
 * - WiFi.h, WiFiClientSecure.h, HTTPClient.h, Preferences.h (bawaan ESP32 Core)
 * - ArduinoJson v7 (instal melalui Library Manager)
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <time.h>

// ===================== KONFIGURASI PENGGUNA =====================
// Ganti sesuai jaringan Wi-Fi dan kredensial perangkat dari website:
const char* WIFI_SSID       = "ROBI";
const char* WIFI_PASSWORD   = "33333333";

// Untuk pengujian lokal gunakan IP LAN komputer (BUKAN localhost), contoh: "http://192.168.1.10:3000"
// Untuk produksi gunakan domain HTTPS, contoh: "https://smart-blind.domainanda.com"
const char* API_BASE_URL    = "http://192.168.100.10:3000";

const char* DEVICE_ID       = "ESP32-002";                      // Harus sama dengan device_code di website
const char* DEVICE_API_KEY  = "sbs_64473466240ec2d9272af35d0e4df907211ff48d86c01943";  // Didapat saat mendaftarkan perangkat di website
const char* FIRMWARE_VER    = "2.0.0";

// Jika menggunakan HTTPS tanpa pinning Root CA saat tahap pengujian, biarkan true.
// Untuk produksi ketat, set false dan isi ROOT_CA_CERT dengan sertifikat CA server Anda.
#define ALLOW_INSECURE_TLS true

// ===================== KONFIGURASI PIN HARDWARE (JANGAN DIUBAH) =====================
#define TRIG_PIN    5
#define ECHO_PIN    4
#define BUZZER_PIN  17

// ===================== KONFIGURASI POLA & FREKUENSI BUZZER (TERPUSAT) =====================
const uint32_t BUZZER_FREQ_BASE       = 2000; // Frekuensi dasar LEDC (sesuai code_stick.ino)
const uint32_t BUZZER_FREQ_WARNING    = 1800; // Zona Waspada: nada lebih lembut, beep lambat
const uint32_t BUZZER_FREQ_DANGER     = 2200; // Zona Bahaya: nada lebih tegas, beep cepat
const uint32_t BUZZER_FREQ_CRITICAL   = 2500; // Zona Sangat Dekat: bunyi terus-menerus

const unsigned long WARNING_BEEP_ON_MS   = 120;
const unsigned long WARNING_BEEP_OFF_MS  = 480;
const unsigned long DANGER_BEEP_ON_MS    = 100;
const unsigned long DANGER_BEEP_OFF_MS   = 120;

// Rasio batas "Sangat Dekat" terhadap dangerDistanceCm (mis. 50 cm * 0.5 = 25 cm)
const float CRITICAL_DISTANCE_RATIO   = 0.5f;
const int   CRITICAL_DISTANCE_MIN_CM  = 10;

// Hysteresis (cm) agar suara tidak berkedip cepat di perbatasan ambang
const float ZONE_HYSTERESIS_CM        = 3.0f;

// ===================== PARAMETER TIMING =====================
const unsigned long SENSOR_TASK_TICK_MS       = 20;    // Tick kendali pola beep buzzer
const unsigned long SENSOR_READ_INTERVAL_MS   = 100;   // Interval pembacaan HC-SR04
const unsigned long PULSE_TIMEOUT_US          = 30000; // 30 ms (sesuai code_stick.ino)
const unsigned long HEARTBEAT_INTERVAL_MS     = 10000; // Heartbeat setiap 10 detik
const unsigned long WIFI_RETRY_INTERVAL_MS    = 10000; // Reconnect Wi-Fi setiap 10 detik
const unsigned long ACK_RETRY_INTERVAL_MS     = 5000;  // Retry ACK bila sebelumnya gagal
const unsigned long MIN_EVENT_TELEMETRY_MS    = 500;   // Cegah spam HTTP saat transisi cepat
const unsigned long SERIAL_LOG_INTERVAL_MS    = 1000;  // Cetak status ke Serial tiap 1 detik
const uint16_t      HTTP_TIMEOUT_MS           = 3500;  // Timeout HTTP terukur di Core 0

// ===================== TIPE DATA BERSAMA (THREAD-SAFE) =====================
enum AlertZone : uint8_t {
  ZONE_SAFE = 0,
  ZONE_WARNING = 1,
  ZONE_DANGER = 2,
  ZONE_CRITICAL = 3
};

struct DeviceConfig {
  int warningDistanceCm;
  int dangerDistanceCm;
  unsigned long telemetryIntervalMs;
  int heartbeatTimeoutSec;
  int appliedConfigVersion;
};

struct SensorSnapshot {
  float distanceCm;           // -1 jika tidak valid
  char sensorStatus[16];      // "normal" | "out_of_range" | "unavailable"
  bool buzzerActive;          // true bila berada di zona peringatan/bahaya/sangat dekat
  AlertZone alertZone;
  uint32_t transitionCounter; // Bertambah saat perubahan state penting terjadi
};

portMUX_TYPE stateMux = portMUX_INITIALIZER_UNLOCKED;

DeviceConfig gConfig = {
  100,   // warningDistanceCm default
  50,    // dangerDistanceCm default
  2000,  // telemetryIntervalMs default
  30,    // heartbeatTimeoutSec default
  0      // appliedConfigVersion
};

SensorSnapshot gSnapshot = {
  -1.0f,
  "unavailable",
  false,
  ZONE_SAFE,
  0
};

// State sinkronisasi ACK (hanya diakses di networkSyncTask / Core 0)
int  pendingAckVersion = 0;
char pendingAckStatus[12] = "synced";
unsigned long lastAckAttemptMs = 0;

Preferences prefs;

// ===================== PENYIMPANAN KONFIGURASI LOKAL (NVS) =====================
void saveConfigToNvs(const DeviceConfig& cfg) {
  prefs.begin("sbs_cfg", false);
  prefs.putInt("warn_cm", cfg.warningDistanceCm);
  prefs.putInt("dang_cm", cfg.dangerDistanceCm);
  prefs.putULong("tel_ms", cfg.telemetryIntervalMs);
  prefs.putInt("hb_sec", cfg.heartbeatTimeoutSec);
  prefs.putInt("cfg_ver", cfg.appliedConfigVersion);
  prefs.end();
}

void loadConfigFromNvs() {
  DeviceConfig loaded;
  prefs.begin("sbs_cfg", true);
  loaded.warningDistanceCm    = prefs.getInt("warn_cm", 100);
  loaded.dangerDistanceCm     = prefs.getInt("dang_cm", 50);
  loaded.telemetryIntervalMs  = prefs.getULong("tel_ms", 2000);
  loaded.heartbeatTimeoutSec  = prefs.getInt("hb_sec", 30);
  loaded.appliedConfigVersion = prefs.getInt("cfg_ver", 0);
  prefs.end();

  // Validasi integritas konfigurasi dari NVS
  if (loaded.warningDistanceCm < 20 || loaded.warningDistanceCm > 400 ||
      loaded.dangerDistanceCm < 10 || loaded.dangerDistanceCm > 300 ||
      loaded.dangerDistanceCm >= loaded.warningDistanceCm) {
    loaded.warningDistanceCm = 100;
    loaded.dangerDistanceCm  = 50;
  }
  loaded.telemetryIntervalMs = constrain(loaded.telemetryIntervalMs, 500UL, 60000UL);
  loaded.heartbeatTimeoutSec = constrain(loaded.heartbeatTimeoutSec, 10, 300);

  portENTER_CRITICAL(&stateMux);
  gConfig = loaded;
  portEXIT_CRITICAL(&stateMux);

  Serial.printf("[NVS] Konfigurasi dimuat: Waspada=%d cm, Bahaya=%d cm, Interval=%lu ms, Timeout=%d dtk, Ver=%d\n",
                loaded.warningDistanceCm,
                loaded.dangerDistanceCm,
                loaded.telemetryIntervalMs,
                loaded.heartbeatTimeoutSec,
                loaded.appliedConfigVersion);
}

DeviceConfig getConfigCopy() {
  DeviceConfig copy;
  portENTER_CRITICAL(&stateMux);
  copy = gConfig;
  portEXIT_CRITICAL(&stateMux);
  return copy;
}

SensorSnapshot getSnapshotCopy() {
  SensorSnapshot copy;
  portENTER_CRITICAL(&stateMux);
  copy = gSnapshot;
  portEXIT_CRITICAL(&stateMux);
  return copy;
}

// ===================== PEMBACAAN HC-SR04 (SINGLE SENSOR, GPIO 5/4) =====================
// Mengembalikan jarak valid (2.0..400.0 cm), -1.0f jika timeout, -2.0f jika out_of_range
float readSinglePingCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, PULSE_TIMEOUT_US);
  if (duration == 0) {
    return -1.0f; // Timeout / sensor tidak merespons
  }

  float distance = (duration * 0.0343f) / 2.0f;
  if (distance < 2.0f || distance > 400.0f) {
    return -2.0f; // Di luar jangkauan HC-SR04
  }
  return distance;
}

// Median 3 sampel agar stabil terhadap pantulan liar/noise
float readFilteredDistanceCm(char* statusOut, size_t statusLen) {
  float samples[3];
  int validCount = 0;
  int outOfRangeCount = 0;

  for (int i = 0; i < 3; i++) {
    float d = readSinglePingCm();
    if (d >= 2.0f) {
      samples[validCount++] = d;
    } else if (d == -2.0f) {
      outOfRangeCount++;
    }
    if (i < 2) {
      vTaskDelay(pdMS_TO_TICKS(12)); // Jeda singkat agar gema pantulan sebelumnya reda
    }
  }

  if (validCount == 0) {
    if (outOfRangeCount > 0) {
      snprintf(statusOut, statusLen, "out_of_range");
    } else {
      snprintf(statusOut, statusLen, "unavailable");
    }
    return -1.0f;
  }

  snprintf(statusOut, statusLen, "normal");
  if (validCount == 1) {
    return samples[0];
  }
  if (validCount == 2) {
    return (samples[0] + samples[1]) * 0.5f;
  }

  // Urutkan 3 sampel untuk mengambil nilai median
  if (samples[0] > samples[1]) { float t = samples[0]; samples[0] = samples[1]; samples[1] = t; }
  if (samples[1] > samples[2]) { float t = samples[1]; samples[1] = samples[2]; samples[2] = t; }
  if (samples[0] > samples[1]) { float t = samples[0]; samples[0] = samples[1]; samples[1] = t; }
  return samples[1];
}

// ===================== EVALUASI ZONA & KENDALI BUZZER LEDC PWM =====================
AlertZone evaluateZoneWithHysteresis(
  float distanceCm,
  const char* sensorStatus,
  int warningCm,
  int dangerCm,
  AlertZone previousZone
) {
  if (strcmp(sensorStatus, "normal") != 0 || distanceCm < 2.0f) {
    return ZONE_SAFE;
  }

  int criticalCm = max(CRITICAL_DISTANCE_MIN_CM, (int)roundf(dangerCm * CRITICAL_DISTANCE_RATIO));
  if (criticalCm >= dangerCm) {
    criticalCm = max(5, dangerCm - 5);
  }

  // Terapkan hysteresis ketika objek menjauh agar buzzer tidak berkedip di ambang batas
  float critExit = criticalCm + (previousZone == ZONE_CRITICAL ? ZONE_HYSTERESIS_CM : 0.0f);
  float dangExit = dangerCm   + (previousZone >= ZONE_DANGER   ? ZONE_HYSTERESIS_CM : 0.0f);
  float warnExit = warningCm  + (previousZone >= ZONE_WARNING  ? ZONE_HYSTERESIS_CM : 0.0f);

  if (distanceCm <= critExit) {
    return ZONE_CRITICAL;
  }
  if (distanceCm <= dangExit) {
    return ZONE_DANGER;
  }
  if (distanceCm <= warnExit) {
    return ZONE_WARNING;
  }
  return ZONE_SAFE;
}

void driveBuzzerPwm(AlertZone zone, unsigned long nowMs) {
  static uint32_t currentToneHz = 0;
  uint32_t targetToneHz = 0;

  switch (zone) {
    case ZONE_CRITICAL:
      // Jarak sangat dekat -> bunyi terus-menerus
      targetToneHz = BUZZER_FREQ_CRITICAL;
      break;

    case ZONE_DANGER: {
      // Jarak bahaya -> beep cepat
      unsigned long cycle = DANGER_BEEP_ON_MS + DANGER_BEEP_OFF_MS;
      bool onPhase = (nowMs % cycle) < DANGER_BEEP_ON_MS;
      targetToneHz = onPhase ? BUZZER_FREQ_DANGER : 0;
      break;
    }

    case ZONE_WARNING: {
      // Jarak waspada -> beep lambat
      unsigned long cycle = WARNING_BEEP_ON_MS + WARNING_BEEP_OFF_MS;
      bool onPhase = (nowMs % cycle) < WARNING_BEEP_ON_MS;
      targetToneHz = onPhase ? BUZZER_FREQ_WARNING : 0;
      break;
    }

    case ZONE_SAFE:
    default:
      // Jarak aman -> buzzer mati
      targetToneHz = 0;
      break;
  }

  if (targetToneHz != currentToneHz) {
    ledcWriteTone(BUZZER_PIN, targetToneHz);
    currentToneHz = targetToneHz;
  }
}

// ===================== TASK CORE 1: SENSOR & BUZZER (PRIORITAS UTAMA) =====================
void sensorBuzzerTask(void* pvParameters) {
  (void)pvParameters;

  unsigned long lastReadMs = 0;
  unsigned long lastSerialMs = 0;
  AlertZone currentZone = ZONE_SAFE;
  bool lastBuzzerActive = false;
  char lastStatus[16] = "unavailable";

  for (;;) {
    unsigned long nowMs = millis();
    DeviceConfig cfg = getConfigCopy();

    if (nowMs - lastReadMs >= SENSOR_READ_INTERVAL_MS) {
      lastReadMs = nowMs;

      char sensorStatus[16];
      float distanceCm = readFilteredDistanceCm(sensorStatus, sizeof(sensorStatus));
      AlertZone nextZone = evaluateZoneWithHysteresis(
        distanceCm,
        sensorStatus,
        cfg.warningDistanceCm,
        cfg.dangerDistanceCm,
        currentZone
      );
      bool buzzerActive = (nextZone != ZONE_SAFE);

      bool significantChange =
        (buzzerActive != lastBuzzerActive) ||
        (nextZone != currentZone) ||
        (strcmp(sensorStatus, lastStatus) != 0);

      currentZone = nextZone;
      lastBuzzerActive = buzzerActive;
      strncpy(lastStatus, sensorStatus, sizeof(lastStatus) - 1);
      lastStatus[sizeof(lastStatus) - 1] = '\0';

      portENTER_CRITICAL(&stateMux);
      gSnapshot.distanceCm = distanceCm;
      strncpy(gSnapshot.sensorStatus, sensorStatus, sizeof(gSnapshot.sensorStatus) - 1);
      gSnapshot.sensorStatus[sizeof(gSnapshot.sensorStatus) - 1] = '\0';
      gSnapshot.buzzerActive = buzzerActive;
      gSnapshot.alertZone = currentZone;
      if (significantChange) {
        gSnapshot.transitionCounter++;
      }
      portEXIT_CRITICAL(&stateMux);

      if (nowMs - lastSerialMs >= SERIAL_LOG_INTERVAL_MS) {
        lastSerialMs = nowMs;
        if (strcmp(sensorStatus, "normal") == 0) {
          Serial.printf("[SENSOR] Jarak: %.1f cm | Zona: %u | Buzzer: %s | Batas: W<=%d / D<=%d\n",
                        distanceCm,
                        (unsigned)currentZone,
                        buzzerActive ? "AKTIF" : "MATI",
                        cfg.warningDistanceCm,
                        cfg.dangerDistanceCm);
        } else {
          Serial.printf("[SENSOR] Status: %s | Buzzer: MATI\n", sensorStatus);
        }
      }
    }

    // Perbarui output PWM LEDC buzzer setiap 20 ms agar pola beep presisi
    driveBuzzerPwm(currentZone, millis());
    vTaskDelay(pdMS_TO_TICKS(SENSOR_TASK_TICK_MS));
  }
}

// ===================== HELPER HTTP / HTTPS (CORE 0) =====================
bool isHttpsUrl(const String& url) {
  return url.startsWith("https://");
}

String buildDeviceTimestamp() {
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 10)) {
    char buf[32];
    strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &timeinfo);
    return String(buf);
  }
  return String(millis());
}

int performHttpRequest(
  const char* method,
  const String& path,
  const String& jsonBody,
  String& responseOut
) {
  if (WiFi.status() != WL_CONNECTED) return -1;

  String fullUrl = String(API_BASE_URL) + path;
  HTTPClient http;
  WiFiClient plainClient;
  WiFiClientSecure secureClient;

  bool begun = false;
  if (isHttpsUrl(fullUrl)) {
#if ALLOW_INSECURE_TLS
    secureClient.setInsecure();
#endif
    begun = http.begin(secureClient, fullUrl);
  } else {
    begun = http.begin(plainClient, fullUrl);
  }

  if (!begun) {
    return -2;
  }

  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("x-device-key", DEVICE_API_KEY);

  int statusCode = -1;
  if (strcmp(method, "GET") == 0) {
    statusCode = http.GET();
  } else {
    http.addHeader("Content-Type", "application/json");
    statusCode = http.POST(jsonBody);
  }

  if (statusCode > 0) {
    responseOut = http.getString();
  }
  http.end();
  return statusCode;
}

// ===================== SINKRONISASI KONFIGURASI & RETRY ACK =====================
bool sendConfigAckNow(int configVersion, const char* status) {
  if (WiFi.status() != WL_CONNECTED || configVersion < 1) return false;

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["config_version"] = configVersion;
  doc["status"] = status;

  String body;
  serializeJson(doc, body);

  String respBody;
  int code = performHttpRequest("POST", "/api/iot/config/ack", body, respBody);
  if (code == 200) {
    Serial.printf("[CONFIG] ACK versi #%d (%s) dikonfirmasi server (HTTP 200).\n",
                  configVersion, status);
    return true;
  }

  Serial.printf("[CONFIG] Gagal mengirim ACK versi #%d (HTTP %d). Akan dicoba ulang.\n",
                configVersion, code);
  return false;
}

void applyConfigFromResponse(const String& responseBody) {
  JsonDocument resp;
  if (deserializeJson(resp, responseBody) != DeserializationError::Ok) {
    return;
  }

  JsonObject cfgObj = resp["config"];
  if (cfgObj.isNull()) return;

  bool configPending = resp["config_pending"] | false;
  int serverVersion = cfgObj["config_version"] | 0;
  if (serverVersion < 1) return;

  DeviceConfig current = getConfigCopy();

  int newWarning = cfgObj["warning_distance_cm"] | current.warningDistanceCm;
  int newDanger  = cfgObj["danger_distance_cm"]  | current.dangerDistanceCm;
  unsigned long newInterval = cfgObj["telemetry_interval_ms"] | current.telemetryIntervalMs;
  int newTimeout = cfgObj["heartbeat_timeout_seconds"] | current.heartbeatTimeoutSec;

  bool valuesDiffer =
    (newWarning != current.warningDistanceCm) ||
    (newDanger != current.dangerDistanceCm) ||
    (newInterval != current.telemetryIntervalMs) ||
    (newTimeout != current.heartbeatTimeoutSec);

  bool versionDiffers = (serverVersion != current.appliedConfigVersion);

  // Terapkan jika versi berubah, nilai berubah, atau server masih menandai config_pending
  if (!versionDiffers && !valuesDiffer && !configPending) {
    return;
  }

  bool isValid =
    (newWarning >= 20 && newWarning <= 400) &&
    (newDanger >= 10 && newDanger <= 300) &&
    (newDanger < newWarning) &&
    (newInterval >= 500 && newInterval <= 60000) &&
    (newTimeout >= 10 && newTimeout <= 300);

  if (isValid) {
    DeviceConfig nextCfg;
    nextCfg.warningDistanceCm    = newWarning;
    nextCfg.dangerDistanceCm     = newDanger;
    nextCfg.telemetryIntervalMs  = newInterval;
    nextCfg.heartbeatTimeoutSec  = newTimeout;
    nextCfg.appliedConfigVersion = serverVersion;

    portENTER_CRITICAL(&stateMux);
    gConfig = nextCfg;
    portEXIT_CRITICAL(&stateMux);

    saveConfigToNvs(nextCfg);
    Serial.printf("[CONFIG] Diterapkan v#%d -> Waspada<=%d cm, Bahaya<=%d cm, Interval=%lu ms, Timeout=%d dtk\n",
                  serverVersion, newWarning, newDanger, newInterval, newTimeout);

    // Kirim ACK; jika gagal, simpan ke antrean retry agar website tidak stuck pending
    if (sendConfigAckNow(serverVersion, "synced")) {
      pendingAckVersion = 0;
    } else {
      pendingAckVersion = serverVersion;
      snprintf(pendingAckStatus, sizeof(pendingAckStatus), "synced");
      lastAckAttemptMs = millis();
    }
  } else {
    Serial.printf("[CONFIG] Konfigurasi server v#%d ditolak (nilai tidak valid: W=%d, D=%d).\n",
                  serverVersion, newWarning, newDanger);
    if (sendConfigAckNow(serverVersion, "failed")) {
      pendingAckVersion = 0;
    } else {
      pendingAckVersion = serverVersion;
      snprintf(pendingAckStatus, sizeof(pendingAckStatus), "failed");
      lastAckAttemptMs = millis();
    }
  }
}

void fetchInitialConfig() {
  String respBody;
  String path = String("/api/iot/config?device_id=") + DEVICE_ID;
  int code = performHttpRequest("GET", path, "", respBody);
  if (code == 200) {
    Serial.println("[CONFIG] Konfigurasi awal berhasil ditarik dari server.");
    applyConfigFromResponse(respBody);
  } else {
    Serial.printf("[CONFIG] Gagal menarik konfigurasi awal (HTTP %d), memakai NVS lokal.\n", code);
  }
}

void sendTelemetry(const SensorSnapshot& snap) {
  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  if (strcmp(snap.sensorStatus, "normal") == 0 && snap.distanceCm >= 2.0f) {
    doc["distance_cm"] = roundf(snap.distanceCm * 10.0f) / 10.0f;
  } else {
    doc["distance_cm"] = nullptr;
  }
  doc["buzzer_active"]    = snap.buzzerActive;
  doc["sensor_status"]    = snap.sensorStatus;
  doc["wifi_status"]      = "connected";
  doc["firmware_version"] = FIRMWARE_VER;
  doc["timestamp"]        = buildDeviceTimestamp();

  String body;
  serializeJson(doc, body);

  String respBody;
  int code = performHttpRequest("POST", "/api/iot/telemetry", body, respBody);
  if (code == 200) {
    applyConfigFromResponse(respBody);
  } else {
    Serial.printf("[TELEMETRY] Gagal kirim (HTTP %d)\n", code);
  }
}

void sendHeartbeat(const SensorSnapshot& snap) {
  JsonDocument doc;
  doc["device_id"]        = DEVICE_ID;
  doc["wifi_status"]      = "connected";
  doc["sensor_status"]    = snap.sensorStatus;
  doc["buzzer_active"]    = snap.buzzerActive;
  doc["firmware_version"] = FIRMWARE_VER;

  String body;
  serializeJson(doc, body);

  String respBody;
  int code = performHttpRequest("POST", "/api/iot/heartbeat", body, respBody);
  if (code == 200) {
    applyConfigFromResponse(respBody);
  } else {
    Serial.printf("[HEARTBEAT] Gagal kirim (HTTP %d)\n", code);
  }
}

// ===================== TASK CORE 0: WI-FI, TELEMETRI, HEARTBEAT, SYNC =====================
void networkSyncTask(void* pvParameters) {
  (void)pvParameters;

  bool wasWifiConnected = false;
  bool ntpStarted = false;
  unsigned long lastWifiRetryMs = 0;
  unsigned long lastTelemetryMs = 0;
  unsigned long lastHeartbeatMs = 0;
  uint32_t lastSentTransition = 0;

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("[WIFI] Menghubungkan ke SSID: %s ...\n", WIFI_SSID);

  for (;;) {
    unsigned long nowMs = millis();
    bool wifiConnected = (WiFi.status() == WL_CONNECTED);

    if (wifiConnected && !wasWifiConnected) {
      wasWifiConnected = true;
      Serial.printf("[WIFI] Terhubung! IP: %s | RSSI: %d dBm\n",
                    WiFi.localIP().toString().c_str(), WiFi.RSSI());
      if (!ntpStarted) {
        configTime(0, 0, "pool.ntp.org", "time.nist.gov");
        ntpStarted = true;
      }
      // Tarik konfigurasi terbaru saat pertama kali/kembali terhubung ke Wi-Fi
      fetchInitialConfig();
      lastHeartbeatMs = nowMs;
    } else if (!wifiConnected && wasWifiConnected) {
      wasWifiConnected = false;
      Serial.println("[WIFI] Koneksi terputus. Sensor & buzzer tetap bekerja secara lokal.");
    }

    if (!wifiConnected) {
      if (nowMs - lastWifiRetryMs >= WIFI_RETRY_INTERVAL_MS) {
        lastWifiRetryMs = nowMs;
        Serial.println("[WIFI] Mencoba menghubungkan ulang Wi-Fi...");
        WiFi.disconnect(false, false);
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      }
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }

    // 1. Retry ACK konfigurasi jika sebelumnya gagal terkirim
    if (pendingAckVersion > 0 && (nowMs - lastAckAttemptMs >= ACK_RETRY_INTERVAL_MS)) {
      lastAckAttemptMs = nowMs;
      if (sendConfigAckNow(pendingAckVersion, pendingAckStatus)) {
        pendingAckVersion = 0;
      }
    }

    // 2. Pengiriman telemetri (berkala sesuai telemetryIntervalMs atau saat transisi penting)
    DeviceConfig cfg = getConfigCopy();
    SensorSnapshot snap = getSnapshotCopy();

    bool hasTransition = (snap.transitionCounter != lastSentTransition) &&
                         (nowMs - lastTelemetryMs >= MIN_EVENT_TELEMETRY_MS);
    bool intervalDue = (nowMs - lastTelemetryMs >= cfg.telemetryIntervalMs);

    if (hasTransition || intervalDue) {
      lastTelemetryMs = nowMs;
      lastHeartbeatMs = nowMs;
      lastSentTransition = snap.transitionCounter;
      sendTelemetry(snap);
    }

    // 3. Heartbeat berkala (menjaga status online jika interval telemetri diatur besar)
    unsigned long safeHeartbeatMs = min(
      HEARTBEAT_INTERVAL_MS,
      max(3000UL, (unsigned long)cfg.heartbeatTimeoutSec * 1000UL / 3UL)
    );
    if (nowMs - lastHeartbeatMs >= safeHeartbeatMs) {
      lastHeartbeatMs = nowMs;
      sendHeartbeat(snap);
    }

    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// ===================== SETUP & LOOP =====================
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n====================================================");
  Serial.printf(" Smart Blind Stick ESP32 v%s (Core 3.x LEDC PWM)\n", FIRMWARE_VER);
  Serial.println(" Pin: TRIG=GPIO5, ECHO=GPIO4, BUZZER=GPIO17");
  Serial.println("====================================================");

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);

  // Inisialisasi PWM buzzer sesuai baseline hardware code_stick.ino (ESP32 Core 3.x)
  ledcAttach(BUZZER_PIN, BUZZER_FREQ_BASE, 8);
  ledcWriteTone(BUZZER_PIN, 0);

  // Muat konfigurasi terakhir yang tersimpan di NVS agar langsung berlaku tanpa internet
  loadConfigFromNvs();

  // Jalankan task sensor + buzzer pada Core 1 (prioritas lebih tinggi, bebas blocking HTTP)
  xTaskCreatePinnedToCore(
    sensorBuzzerTask,
    "SensorBuzzerTask",
    4096,
    nullptr,
    2,
    nullptr,
    1
  );

  // Jalankan task Wi-Fi + HTTP + Sinkronisasi pada Core 0
  xTaskCreatePinnedToCore(
    networkSyncTask,
    "NetworkSyncTask",
    10240,
    nullptr,
    1,
    nullptr,
    0
  );
}

void loop() {
  // Semua pekerjaan ditangani oleh FreeRTOS task di Core 1 dan Core 0
  vTaskDelay(pdMS_TO_TICKS(1000));
}
