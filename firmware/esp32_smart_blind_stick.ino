/*
 * Smart Blind Stick - Firmware Integrasi ESP32 DevKit (Arduino Core 3.x)
 * ---------------------------------------------------------------------------
 * Baseline Hardware (sesuai rangkaian yang sudah teruji):
 * - ESP32 DevKit (Dual-Core FreeRTOS)
 * - 1x Sensor Ultrasonik HC-SR04:
 *     * TRIG  -> GPIO 5
 *     * ECHO  -> GPIO 4 (WAJIB melalui pembagi tegangan dari 5V ke <= 3.3V)
 * - 1x Buzzer -> GPIO 17 (dikendalikan dengan LEDC PWM: ledcAttach & ledcWriteTone)
 * - Daya: Baterai 18650 3.7V + TP4056 + Step-up Converter 5V
 * - Tanpa GPS, tanpa motor getar, tanpa sensor baterai, tanpa dioda 1N4007.
 *
 * PEMBARUAN v2.1.0:
 * - Default domain produksi HTTPS: https://iot.studenthub.my.id
 * - Web Portal Setup Wi-Fi Non-Blocking (AP Mode: "SmartBlindStick-Setup" -> http://192.168.4.1)
 *   * Otomatis aktif jika Wi-Fi gagal tersambung selama 15 detik, atau saat tombol BOOT (GPIO 0)
 *     bawaan ESP32 ditahan 3 detik.
 *   * Dapat mengatur SSID & Password Wi-Fi, URL Domain, Device ID, dan Device API Key langsung
 *     dari browser HP (tersimpan permanen di NVS Preferences).
 *   * Saat AP Setup menyala, sensor HC-SR04 dan buzzer di Core 1 TETAP bekerja lokal 100%.
 *
 * ARSITEKTUR KESELAMATAN (NON-BLOCKING DUAL-CORE):
 * - Core 1 (sensorBuzzerTask, prioritas tinggi):
 *     Membaca HC-SR04 (median 3 sampel + hysteresis) & mengendalikan buzzer
 *     secara 100% LOKAL via LEDC PWM. Tidak pernah terblokir oleh Wi-Fi / HTTP / Web Portal.
 * - Core 0 (networkSyncTask, prioritas normal):
 *     Menangani Wi-Fi STA, AP Captive Portal Setup, HTTPS POST telemetry/heartbeat,
 *     polling konfigurasi batas jarak dari website, penyimpanan NVS, dan retry ACK.
 *
 * Dependensi Library Arduino IDE / PlatformIO:
 * - Board package: esp32 by Espressif Systems versi 3.x
 * - WiFi.h, WiFiClientSecure.h, HTTPClient.h, WebServer.h, DNSServer.h, Preferences.h (bawaan ESP32 Core)
 * - ArduinoJson v7 (instal melalui Library Manager)
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <time.h>

// ===================== KONFIGURASI DEFAULT (FALLBACK NVS) =====================
// Digunakan saat pertama kali dinyalakan sebelum diatur lewat Web Setup Portal.
// Setelah disimpan melalui http://192.168.4.1, ESP32 memakai data dari memori NVS.
const char* DEFAULT_WIFI_SSID       = "ROBI";
const char* DEFAULT_WIFI_PASSWORD   = "33333333";
const char* DEFAULT_API_BASE_URL    = "https://iot.studenthub.my.id";
const char* DEFAULT_DEVICE_ID       = "ESP32-002";
const char* DEFAULT_DEVICE_API_KEY  = "sbs_64473466240ec2d9272af35d0e4df907211ff48d86c01943";
const char* FIRMWARE_VER            = "2.1.0";

// Nama Wi-Fi Setup Portal yang dipancarkan ESP32 saat gagal konek Wi-Fi
const char* SETUP_AP_SSID           = "SmartBlindStick-Setup";

// Jika menggunakan HTTPS tanpa pinning Root CA, biarkan true agar fleksibel terhadap rotasi SSL Vercel.
#define ALLOW_INSECURE_TLS true

// ===================== KONFIGURASI PIN HARDWARE (JANGAN DIUBAH) =====================
#define TRIG_PIN        5
#define ECHO_PIN        4
#define BUZZER_PIN      17
#define BOOT_BUTTON_PIN 0   // Tombol BOOT bawaan ESP32 DevKit (tahan 3 detik -> buka Wi-Fi Setup Portal)

// ===================== KONFIGURASI POLA & FREKUENSI BUZZER (TERPUSAT) =====================
const uint32_t BUZZER_FREQ_BASE       = 2000; // Frekuensi dasar LEDC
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
const unsigned long PULSE_TIMEOUT_US          = 30000; // 30 ms
const unsigned long HEARTBEAT_INTERVAL_MS     = 10000; // Heartbeat setiap 10 detik
const unsigned long WIFI_RETRY_INTERVAL_MS    = 15000; // Reconnect Wi-Fi setiap 15 detik
const unsigned long WIFI_PORTAL_TRIGGER_MS    = 15000; // Buka AP Setup jika 15 detik belum konek Wi-Fi
const unsigned long BOOT_HOLD_TRIGGER_MS      = 3000;  // Tahan tombol BOOT 3 detik untuk paksa buka portal
const unsigned long ACK_RETRY_INTERVAL_MS     = 5000;  // Retry ACK bila sebelumnya gagal
const unsigned long MIN_EVENT_TELEMETRY_MS    = 500;   // Cegah spam HTTP saat transisi cepat
const unsigned long SERIAL_LOG_INTERVAL_MS    = 1000;  // Cetak status ke Serial tiap 1 detik
const uint16_t      HTTP_TIMEOUT_MS           = 6000;  // Timeout HTTPS terukur untuk handshake TLS Vercel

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

struct NetworkConfig {
  String wifiSsid;
  String wifiPassword;
  String apiBaseUrl;
  String deviceId;
  String deviceApiKey;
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

NetworkConfig gNetConfig;

SensorSnapshot gSnapshot = {
  -1.0f,
  "unavailable",
  false,
  ZONE_SAFE,
  0
};

// State jaringan & portal (hanya diakses di Core 0 / networkSyncTask)
int  pendingAckVersion = 0;
char pendingAckStatus[12] = "synced";
unsigned long lastAckAttemptMs = 0;

WebServer portalServer(80);
DNSServer dnsServer;
const byte DNS_PORT = 53;
bool portalRunning = false;
bool portalForced = false;
bool restartPending = false;
unsigned long restartScheduledMs = 0;
String cachedWifiOptionsHtml = "";

Preferences prefs;

// ===================== UTILITAS STRING =====================
String normalizeBaseUrl(String url) {
  url.trim();
  while (url.endsWith("/")) {
    url.remove(url.length() - 1);
  }
  return url;
}

String htmlEscape(const String& input) {
  String out;
  out.reserve(input.length() + 16);
  for (size_t i = 0; i < input.length(); i++) {
    char c = input.charAt(i);
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else if (c == '\'') out += "&#39;";
    else out += c;
  }
  return out;
}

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

  Serial.printf("[NVS] Batas jarak dimuat: Waspada=%d cm, Bahaya=%d cm, Interval=%lu ms, Timeout=%d dtk, Ver=%d\n",
                loaded.warningDistanceCm,
                loaded.dangerDistanceCm,
                loaded.telemetryIntervalMs,
                loaded.heartbeatTimeoutSec,
                loaded.appliedConfigVersion);
}

void saveNetworkConfigToNvs(const NetworkConfig& net) {
  prefs.begin("sbs_net", false);
  prefs.putString("ssid", net.wifiSsid);
  prefs.putString("pass", net.wifiPassword);
  prefs.putString("url", normalizeBaseUrl(net.apiBaseUrl));
  prefs.putString("dev_id", net.deviceId);
  prefs.putString("api_key", net.deviceApiKey);
  prefs.end();
}

void loadNetworkConfigFromNvs() {
  prefs.begin("sbs_net", true);
  gNetConfig.wifiSsid     = prefs.getString("ssid", DEFAULT_WIFI_SSID);
  gNetConfig.wifiPassword = prefs.getString("pass", DEFAULT_WIFI_PASSWORD);
  gNetConfig.apiBaseUrl   = normalizeBaseUrl(prefs.getString("url", DEFAULT_API_BASE_URL));
  gNetConfig.deviceId     = prefs.getString("dev_id", DEFAULT_DEVICE_ID);
  gNetConfig.deviceApiKey = prefs.getString("api_key", DEFAULT_DEVICE_API_KEY);
  prefs.end();

  if (gNetConfig.apiBaseUrl.length() == 0) {
    gNetConfig.apiBaseUrl = normalizeBaseUrl(DEFAULT_API_BASE_URL);
  }
  if (gNetConfig.deviceId.length() == 0) {
    gNetConfig.deviceId = DEFAULT_DEVICE_ID;
  }

  Serial.printf("[NVS] Jaringan dimuat: SSID='%s' | Server='%s' | Device='%s'\n",
                gNetConfig.wifiSsid.c_str(),
                gNetConfig.apiBaseUrl.c_str(),
                gNetConfig.deviceId.c_str());
}

void resetNetworkConfigToDefaults() {
  prefs.begin("sbs_net", false);
  prefs.clear();
  prefs.end();
  loadNetworkConfigFromNvs();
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
float readSinglePingCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, PULSE_TIMEOUT_US);
  if (duration == 0) {
    return -1.0f;
  }

  float distance = (duration * 0.0343f) / 2.0f;
  if (distance < 2.0f || distance > 400.0f) {
    return -2.0f;
  }
  return distance;
}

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
      vTaskDelay(pdMS_TO_TICKS(12));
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
  if (validCount == 1) return samples[0];
  if (validCount == 2) return (samples[0] + samples[1]) * 0.5f;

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

  float critExit = criticalCm + (previousZone == ZONE_CRITICAL ? ZONE_HYSTERESIS_CM : 0.0f);
  float dangExit = dangerCm   + (previousZone >= ZONE_DANGER   ? ZONE_HYSTERESIS_CM : 0.0f);
  float warnExit = warningCm  + (previousZone >= ZONE_WARNING  ? ZONE_HYSTERESIS_CM : 0.0f);

  if (distanceCm <= critExit) return ZONE_CRITICAL;
  if (distanceCm <= dangExit) return ZONE_DANGER;
  if (distanceCm <= warnExit) return ZONE_WARNING;
  return ZONE_SAFE;
}

void driveBuzzerPwm(AlertZone zone, unsigned long nowMs) {
  static uint32_t currentToneHz = 0;
  uint32_t targetToneHz = 0;

  switch (zone) {
    case ZONE_CRITICAL:
      targetToneHz = BUZZER_FREQ_CRITICAL;
      break;

    case ZONE_DANGER: {
      unsigned long cycle = DANGER_BEEP_ON_MS + DANGER_BEEP_OFF_MS;
      bool onPhase = (nowMs % cycle) < DANGER_BEEP_ON_MS;
      targetToneHz = onPhase ? BUZZER_FREQ_DANGER : 0;
      break;
    }

    case ZONE_WARNING: {
      unsigned long cycle = WARNING_BEEP_ON_MS + WARNING_BEEP_OFF_MS;
      bool onPhase = (nowMs % cycle) < WARNING_BEEP_ON_MS;
      targetToneHz = onPhase ? BUZZER_FREQ_WARNING : 0;
      break;
    }

    case ZONE_SAFE:
    default:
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

    driveBuzzerPwm(currentZone, millis());
    vTaskDelay(pdMS_TO_TICKS(SENSOR_TASK_TICK_MS));
  }
}

// ===================== WEB PORTAL SETUP WI-FI (CORE 0, NON-BLOCKING) =====================
void scanNearbyWifiNetworks() {
  Serial.println("[PORTAL] Memindai jaringan Wi-Fi sekitar...");
  int n = WiFi.scanNetworks(false, false);
  String html = "";

  if (n <= 0) {
    html = "<p style='font-size:12px;color:#64748b'>Tidak ada jaringan Wi-Fi terdeteksi. Ketik SSID secara manual.</p>";
  } else {
    html += "<div style='display:flex;flex-wrap:wrap;gap:6px;margin-top:6px'>";
    int limit = min(n, 10);
    for (int i = 0; i < limit; i++) {
      String ssid = WiFi.SSID(i);
      if (ssid.length() == 0 || ssid == SETUP_AP_SSID) continue;
      int rssi = WiFi.RSSI(i);
      String esc = htmlEscape(ssid);
      html += "<button type='button' class='chip' onclick=\"pickSsid('" + esc + "')\">"
           + esc + " (" + String(rssi) + " dBm)</button>";
    }
    html += "</div>";
  }

  WiFi.scanDelete();
  cachedWifiOptionsHtml = html;
}

String buildSetupPortalHtml(const String& statusBanner = "") {
  String staStatus = (WiFi.status() == WL_CONNECTED)
    ? ("Terhubung ke " + htmlEscape(WiFi.SSID()) + " (" + WiFi.localIP().toString() + ")")
    : "Belum terhubung ke Wi-Fi";

  String keyHint = gNetConfig.deviceApiKey.length() > 10
    ? (gNetConfig.deviceApiKey.substring(0, 10) + "... (kosongkan jika tidak diubah)")
    : "Masukkan Device API Key dari website";

  String html;
  html.reserve(4200);
  html += "<!DOCTYPE html><html lang='id'><head><meta charset='utf-8'>";
  html += "<meta name='viewport' content='width=device-width,initial-scale=1'>";
  html += "<title>Pengaturan Wi-Fi — Smart Blind Stick</title>";
  html += "<style>";
  html += "*{box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif}";
  html += "body{margin:0;background:#f4f7fb;color:#0f172a;padding:16px}";
  html += ".card{max-width:460px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(11,31,58,.08)}";
  html += ".hdr{background:#0b1f3a;color:#fff;padding:18px 20px}";
  html += ".hdr h1{margin:0;font-size:18px}.hdr p{margin:4px 0 0;font-size:12px;color:#67e8f9}";
  html += ".body{padding:18px 20px}";
  html += ".badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:600;background:#ecfeff;color:#0e7490;border:1px solid #a5f3fc;margin-bottom:14px}";
  html += ".msg{padding:10px 12px;border-radius:10px;font-size:13px;margin-bottom:14px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0}";
  html += "label{display:block;font-size:12px;font-weight:600;color:#334155;margin:12px 0 5px}";
  html += "input{width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px}";
  html += "input:focus{outline:none;border-color:#0891b2}";
  html += ".row{display:flex;gap:8px;margin-top:16px}";
  html += ".btn{flex:1;padding:11px 14px;border:none;border-radius:10px;font-size:14px;font-weight:600;cursor:pointer}";
  html += ".btn-primary{background:#0b1f3a;color:#fff}.btn-sec{background:#e2e8f0;color:#0f172a;text-decoration:none;text-align:center}";
  html += ".chip{border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;border-radius:999px;padding:5px 10px;font-size:11px;cursor:pointer}";
  html += ".note{margin-top:14px;font-size:11px;color:#64748b;line-height:1.5}";
  html += "</style></head><body><div class='card'>";
  html += "<div class='hdr'><h1>Smart Blind Stick ESP32</h1><p>Pengaturan Wi-Fi &amp; Server (v" + String(FIRMWARE_VER) + ")</p></div>";
  html += "<div class='body'>";
  html += "<div class='badge'>Status: " + staStatus + "</div>";
  if (statusBanner.length() > 0) {
    html += "<div class='msg'>" + statusBanner + "</div>";
  }

  html += "<form method='POST' action='/save'>";
  html += "<label for='ssid'>Nama Wi-Fi (SSID)</label>";
  html += "<input id='ssid' name='ssid' required value='" + htmlEscape(gNetConfig.wifiSsid) + "' placeholder='Nama Wi-Fi / Hotspot'>";

  if (cachedWifiOptionsHtml.length() > 0) {
    html += cachedWifiOptionsHtml;
  }
  html += "<div style='margin-top:8px'><a href='/scan' style='font-size:12px;color:#0891b2;font-weight:600'>&#8635; Scan Ulang Wi-Fi Sekitar</a></div>";

  html += "<label for='pass'>Password Wi-Fi</label>";
  html += "<input id='pass' name='pass' type='password' value='" + htmlEscape(gNetConfig.wifiPassword) + "' placeholder='Password Wi-Fi'>";

  html += "<label for='url'>URL Domain Website</label>";
  html += "<input id='url' name='url' required value='" + htmlEscape(gNetConfig.apiBaseUrl) + "' placeholder='https://iot.studenthub.my.id'>";

  html += "<label for='dev_id'>Device ID (device_code)</label>";
  html += "<input id='dev_id' name='dev_id' required value='" + htmlEscape(gNetConfig.deviceId) + "' placeholder='ESP32-002'>";

  html += "<label for='api_key'>Device API Key</label>";
  html += "<input id='api_key' name='api_key' type='password' placeholder='" + htmlEscape(keyHint) + "'>";

  html += "<div class='row'>";
  html += "<button class='btn btn-primary' type='submit'>Simpan &amp; Hubungkan</button>";
  html += "</div></form>";

  html += "<form method='POST' action='/reset' style='margin-top:10px' onsubmit=\"return confirm('Kembalikan pengaturan jaringan ke default?')\">";
  html += "<button class='btn btn-sec' style='width:100%;font-size:12px' type='submit'>Reset ke Pengaturan Default</button>";
  html += "</form>";

  html += "<p class='note'>Sensor HC-SR04 dan buzzer tetap bekerja secara lokal selama halaman pengaturan ini dibuka.</p>";
  html += "</div></div>";
  html += "<script>function pickSsid(s){document.getElementById('ssid').value=s;document.getElementById('pass').focus();}</script>";
  html += "</body></html>";
  return html;
}

void setupPortalRoutes() {
  portalServer.on("/", HTTP_GET, []() {
    portalServer.send(200, "text/html", buildSetupPortalHtml());
  });

  portalServer.on("/scan", HTTP_GET, []() {
    scanNearbyWifiNetworks();
    portalServer.sendHeader("Location", "/", true);
    portalServer.send(302, "text/plain", "");
  });

  portalServer.on("/save", HTTP_POST, []() {
    String newSsid = portalServer.arg("ssid");
    String newPass = portalServer.arg("pass");
    String newUrl  = normalizeBaseUrl(portalServer.arg("url"));
    String newDev  = portalServer.arg("dev_id");
    String newKey  = portalServer.arg("api_key");

    newSsid.trim();
    newDev.trim();
    newKey.trim();

    if (newSsid.length() == 0 || newUrl.length() == 0 || newDev.length() == 0) {
      portalServer.send(400, "text/html",
        buildSetupPortalHtml("SSID, URL Domain, dan Device ID tidak boleh kosong."));
      return;
    }

    gNetConfig.wifiSsid     = newSsid;
    gNetConfig.wifiPassword = newPass;
    gNetConfig.apiBaseUrl   = newUrl;
    gNetConfig.deviceId     = newDev;
    if (newKey.length() > 0) {
      gNetConfig.deviceApiKey = newKey;
    }

    saveNetworkConfigToNvs(gNetConfig);
    Serial.printf("[PORTAL] Pengaturan disimpan! SSID='%s' | Server='%s' | Device='%s'. Restarting...\n",
                  gNetConfig.wifiSsid.c_str(),
                  gNetConfig.apiBaseUrl.c_str(),
                  gNetConfig.deviceId.c_str());

    portalServer.send(200, "text/html",
      buildSetupPortalHtml("Pengaturan berhasil disimpan! ESP32 sedang restart dan menghubungkan ke Wi-Fi '" + htmlEscape(newSsid) + "'..."));

    restartPending = true;
    restartScheduledMs = millis() + 1500;
  });

  portalServer.on("/reset", HTTP_POST, []() {
    resetNetworkConfigToDefaults();
    portalServer.send(200, "text/html",
      buildSetupPortalHtml("Pengaturan jaringan dikembalikan ke default. ESP32 sedang restart..."));
    restartPending = true;
    restartScheduledMs = millis() + 1500;
  });

  // Captive portal redirect untuk semua URL tak dikenal (Android / iOS / Windows)
  portalServer.onNotFound([]() {
    portalServer.sendHeader("Location", "http://192.168.4.1/", true);
    portalServer.send(302, "text/plain", "");
  });
}

void startSetupPortal(bool forced) {
  if (portalRunning) return;

  portalForced = forced;
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(SETUP_AP_SSID);
  IPAddress apIP = WiFi.softAPIP();

  scanNearbyWifiNetworks();
  dnsServer.start(DNS_PORT, "*", apIP);
  setupPortalRoutes();
  portalServer.begin();
  portalRunning = true;

  Serial.println("----------------------------------------------------");
  Serial.printf("[PORTAL] Wi-Fi Setup Portal AKTIF!\n");
  Serial.printf("[PORTAL] Hubungkan HP ke Wi-Fi : %s\n", SETUP_AP_SSID);
  Serial.printf("[PORTAL] Buka browser ke       : http://%s\n", apIP.toString().c_str());
  Serial.println("----------------------------------------------------");
}

void stopSetupPortal() {
  if (!portalRunning) return;

  dnsServer.stop();
  portalServer.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  portalRunning = false;
  portalForced = false;
  Serial.println("[PORTAL] Wi-Fi tersambung. AP Setup Portal dimatikan.");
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

  String fullUrl = gNetConfig.apiBaseUrl + path;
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
  http.addHeader("x-device-key", gNetConfig.deviceApiKey);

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
  doc["device_id"] = gNetConfig.deviceId;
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
  String path = String("/api/iot/config?device_id=") + gNetConfig.deviceId;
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
  doc["device_id"] = gNetConfig.deviceId;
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
    Serial.printf("[TELEMETRY] Gagal kirim ke %s (HTTP %d)\n",
                  gNetConfig.apiBaseUrl.c_str(), code);
  }
}

void sendHeartbeat(const SensorSnapshot& snap) {
  JsonDocument doc;
  doc["device_id"]        = gNetConfig.deviceId;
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

// ===================== TASK CORE 0: WI-FI, PORTAL SETUP, TELEMETRI, SYNC =====================
void networkSyncTask(void* pvParameters) {
  (void)pvParameters;

  bool wasWifiConnected = false;
  bool ntpStarted = false;
  unsigned long disconnectedSinceMs = millis();
  unsigned long lastWifiRetryMs = millis();
  unsigned long lastTelemetryMs = 0;
  unsigned long lastHeartbeatMs = 0;
  unsigned long bootPressedSinceMs = 0;
  uint32_t lastSentTransition = 0;

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);

  if (gNetConfig.wifiSsid.length() > 0) {
    WiFi.begin(gNetConfig.wifiSsid.c_str(), gNetConfig.wifiPassword.c_str());
    Serial.printf("[WIFI] Menghubungkan ke SSID: %s ...\n", gNetConfig.wifiSsid.c_str());
  } else {
    startSetupPortal(false);
  }

  for (;;) {
    unsigned long nowMs = millis();

    // Restart terjadwal setelah user klik Simpan di Web Setup Portal
    if (restartPending && nowMs >= restartScheduledMs) {
      ESP.restart();
    }

    // Cek tombol BOOT (GPIO 0) ditahan 3 detik untuk membuka Setup Portal kapan saja
    if (digitalRead(BOOT_BUTTON_PIN) == LOW) {
      if (bootPressedSinceMs == 0) {
        bootPressedSinceMs = nowMs;
      } else if (!portalRunning && (nowMs - bootPressedSinceMs >= BOOT_HOLD_TRIGGER_MS)) {
        Serial.println("[PORTAL] Tombol BOOT ditahan 3 detik -> Membuka Wi-Fi Setup Portal...");
        startSetupPortal(true);
      }
    } else {
      bootPressedSinceMs = 0;
    }

    // Layani permintaan DNS & Web Portal bila sedang aktif
    if (portalRunning) {
      dnsServer.processNextRequest();
      portalServer.handleClient();
    }

    bool wifiConnected = (WiFi.status() == WL_CONNECTED);

    if (wifiConnected && !wasWifiConnected) {
      wasWifiConnected = true;
      Serial.printf("[WIFI] Terhubung! IP: %s | RSSI: %d dBm | Target: %s\n",
                    WiFi.localIP().toString().c_str(),
                    WiFi.RSSI(),
                    gNetConfig.apiBaseUrl.c_str());

      // Jika portal terbuka otomatis karena offline, tutup otomatis saat Wi-Fi kembali tersambung
      if (portalRunning && !portalForced) {
        stopSetupPortal();
      }

      if (!ntpStarted) {
        configTime(0, 0, "pool.ntp.org", "time.nist.gov");
        ntpStarted = true;
      }
      fetchInitialConfig();
      lastHeartbeatMs = nowMs;
    } else if (!wifiConnected && wasWifiConnected) {
      wasWifiConnected = false;
      disconnectedSinceMs = nowMs;
      Serial.println("[WIFI] Koneksi terputus. Sensor & buzzer tetap bekerja secara lokal.");
    }

    if (!wifiConnected) {
      // Jika belum tersambung melewati 15 detik, aktifkan AP Wi-Fi Setup Portal otomatis
      if (!portalRunning && (nowMs - disconnectedSinceMs >= WIFI_PORTAL_TRIGGER_MS)) {
        startSetupPortal(false);
      }

      // Tetap coba reconnect berkala selama tidak ada client terhubung ke AP portal
      bool apHasClient = portalRunning && (WiFi.softAPgetStationNum() > 0);
      if (!apHasClient &&
          gNetConfig.wifiSsid.length() > 0 &&
          (nowMs - lastWifiRetryMs >= WIFI_RETRY_INTERVAL_MS)) {
        lastWifiRetryMs = nowMs;
        Serial.printf("[WIFI] Mencoba menghubungkan ulang ke '%s'...\n",
                      gNetConfig.wifiSsid.c_str());
        WiFi.begin(gNetConfig.wifiSsid.c_str(), gNetConfig.wifiPassword.c_str());
      }

      vTaskDelay(pdMS_TO_TICKS(20));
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

    // 3. Heartbeat berkala
    unsigned long safeHeartbeatMs = min(
      HEARTBEAT_INTERVAL_MS,
      max(3000UL, (unsigned long)cfg.heartbeatTimeoutSec * 1000UL / 3UL)
    );
    if (nowMs - lastHeartbeatMs >= safeHeartbeatMs) {
      lastHeartbeatMs = nowMs;
      sendHeartbeat(snap);
    }

    vTaskDelay(pdMS_TO_TICKS(25));
  }
}

// ===================== SETUP & LOOP =====================
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n====================================================");
  Serial.printf(" Smart Blind Stick ESP32 v%s (Core 3.x LEDC PWM)\n", FIRMWARE_VER);
  Serial.println(" Pin: TRIG=GPIO5, ECHO=GPIO4, BUZZER=GPIO17");
  Serial.println(" Portal Setup Wi-Fi: SmartBlindStick-Setup (192.168.4.1)");
  Serial.println("====================================================");

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(BOOT_BUTTON_PIN, INPUT_PULLUP);
  digitalWrite(TRIG_PIN, LOW);

  // Inisialisasi PWM buzzer sesuai baseline hardware (ESP32 Core 3.x)
  ledcAttach(BUZZER_PIN, BUZZER_FREQ_BASE, 8);
  ledcWriteTone(BUZZER_PIN, 0);

  // Muat konfigurasi batas jarak & jaringan dari NVS
  loadConfigFromNvs();
  loadNetworkConfigFromNvs();

  // Jalankan task sensor + buzzer pada Core 1 (prioritas lebih tinggi, bebas blocking)
  xTaskCreatePinnedToCore(
    sensorBuzzerTask,
    "SensorBuzzerTask",
    4096,
    nullptr,
    2,
    nullptr,
    1
  );

  // Jalankan task Wi-Fi + Setup Portal + HTTPS + Sinkronisasi pada Core 0
  xTaskCreatePinnedToCore(
    networkSyncTask,
    "NetworkSyncTask",
    16384,
    nullptr,
    1,
    nullptr,
    0
  );
}

void loop() {
  vTaskDelay(pdMS_TO_TICKS(1000));
}
