import {
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_TELEMETRY_INTERVAL_MS,
  DEFAULT_WARNING_DISTANCE_CM,
  evaluateObstacleLevel,
} from "@/lib/iot/domain";
import type {
  DeviceEvent,
  DeviceWithSettings,
  Profile,
  SensorReading,
} from "@/types/database";

export type DemoScenario =
  | "safe"
  | "warning"
  | "danger"
  | "sensor_unavailable"
  | "offline";

export const DEMO_DEVICE_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_SETTINGS_ID = "00000000-0000-4000-8000-000000000011";
export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000099";

export function createInitialDemoProfile(): Profile {
  const now = new Date().toISOString();
  return {
    id: DEMO_USER_ID,
    full_name: "Naufal (Mode Simulasi)",
    email: "pendamping.simulasi@smartblind.local",
    phone: "0812-3456-7890",
    role: "pendamping",
    created_at: now,
    updated_at: now,
  };
}

export function createInitialDemoDevices(nowMs: number = Date.now()): DeviceWithSettings[] {
  const createdIso = new Date(nowMs - 1000 * 60 * 60 * 24 * 3).toISOString();
  const lastSeenIso = new Date(nowMs - 3000).toISOString();

  return [
    {
      id: DEMO_DEVICE_ID,
      user_id: DEMO_USER_ID,
      device_code: "ESP32-001",
      name: "Tongkat Pintar Utama",
      api_key_prefix: "sbs_demo8f3a...",
      firmware_version: "1.0.0-sim",
      is_online: true,
      wifi_status: "connected",
      last_distance_cm: 128,
      last_sensor_status: "normal",
      last_buzzer_active: false,
      last_obstacle_level: "safe",
      last_seen_at: lastSeenIso,
      created_at: createdIso,
      updated_at: lastSeenIso,
      device_settings: {
        id: DEMO_SETTINGS_ID,
        device_id: DEMO_DEVICE_ID,
        warning_distance_cm: DEFAULT_WARNING_DISTANCE_CM,
        danger_distance_cm: DEFAULT_DANGER_DISTANCE_CM,
        telemetry_interval_ms: DEFAULT_TELEMETRY_INTERVAL_MS,
        heartbeat_timeout_seconds: DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
        config_version: 2,
        synced_config_version: 2,
        sync_status: "synced",
        last_synced_at: new Date(nowMs - 1000 * 60 * 12).toISOString(),
        created_at: createdIso,
        updated_at: new Date(nowMs - 1000 * 60 * 12).toISOString(),
      },
    },
  ];
}

export function createInitialDemoReadings(nowMs: number = Date.now()): SensorReading[] {
  // Urutan kronologis (lama -> baru) dengan variasi kondisi aman, waspada, dan bahaya
  const sampleDistances: Array<number | null> = [
    185, 172, 160, 145, 118, 92, 76, 48, 36, 42, 68, 95, 124, 152, 166, 140,
    112, 84, 58, 44, 72, 108, 135, 128,
  ];

  return sampleDistances.map((dist, idx) => {
    const offsetSec = (sampleDistances.length - idx) * 6;
    const recordedAt = new Date(nowMs - offsetSec * 1000).toISOString();
    const sensorStatus = dist === null ? "unavailable" : "normal";
    const level = evaluateObstacleLevel(
      dist,
      sensorStatus,
      DEFAULT_WARNING_DISTANCE_CM,
      DEFAULT_DANGER_DISTANCE_CM
    );
    const buzzerActive = dist !== null && dist <= DEFAULT_WARNING_DISTANCE_CM;

    return {
      id: idx + 1,
      device_id: DEMO_DEVICE_ID,
      distance_cm: dist,
      obstacle_level: level,
      buzzer_active: buzzerActive,
      sensor_status: sensorStatus,
      wifi_status: "connected",
      recorded_at: recordedAt,
    };
  });
}

export function createInitialDemoEvents(nowMs: number = Date.now()): DeviceEvent[] {
  const minsAgo = (m: number) => new Date(nowMs - m * 60 * 1000).toISOString();

  return [
    {
      id: 18,
      device_id: DEMO_DEVICE_ID,
      event_type: "buzzer_deactivated",
      severity: "normal",
      message: "Buzzer nonaktif (jarak terkini 128 cm).",
      distance_cm: 128,
      buzzer_active: false,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(1),
    },
    {
      id: 17,
      device_id: DEMO_DEVICE_ID,
      event_type: "obstacle_danger",
      severity: "danger",
      message:
        "Halangan berbahaya terdeteksi pada jarak 44 cm (batas bahaya ≤ 50 cm).",
      distance_cm: 44,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(2),
    },
    {
      id: 16,
      device_id: DEMO_DEVICE_ID,
      event_type: "buzzer_activated",
      severity: "danger",
      message: "Buzzer aktif secara lokal oleh ESP32 pada jarak halangan 44 cm.",
      distance_cm: 44,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(2),
    },
    {
      id: 15,
      device_id: DEMO_DEVICE_ID,
      event_type: "obstacle_warning",
      severity: "warning",
      message:
        "Halangan terdeteksi pada jarak 84 cm (batas peringatan ≤ 100 cm).",
      distance_cm: 84,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(4),
    },
    {
      id: 14,
      device_id: DEMO_DEVICE_ID,
      event_type: "buzzer_deactivated",
      severity: "normal",
      message: "Buzzer nonaktif (jarak terkini 124 cm).",
      distance_cm: 124,
      buzzer_active: false,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(7),
    },
    {
      id: 13,
      device_id: DEMO_DEVICE_ID,
      event_type: "obstacle_danger",
      severity: "danger",
      message:
        "Halangan berbahaya terdeteksi pada jarak 36 cm (batas bahaya ≤ 50 cm).",
      distance_cm: 36,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(9),
    },
    {
      id: 12,
      device_id: DEMO_DEVICE_ID,
      event_type: "buzzer_activated",
      severity: "warning",
      message: "Buzzer aktif secara lokal oleh ESP32 pada jarak halangan 76 cm.",
      distance_cm: 76,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(10),
    },
    {
      id: 11,
      device_id: DEMO_DEVICE_ID,
      event_type: "config_synced",
      severity: "normal",
      message:
        "ESP32 mengonfirmasi konfigurasi versi #2 telah diterapkan (Waspada ≤ 100 cm, Bahaya ≤ 50 cm).",
      distance_cm: null,
      buzzer_active: null,
      sensor_status: null,
      wifi_status: "connected",
      occurred_at: minsAgo(12),
    },
    {
      id: 10,
      device_id: DEMO_DEVICE_ID,
      event_type: "config_updated",
      severity: "info",
      message:
        "Pengaturan batas jarak diubah (Waspada ≤ 100 cm, Bahaya ≤ 50 cm). Menunggu sinkronisasi ke ESP32 (versi #2).",
      distance_cm: null,
      buzzer_active: null,
      sensor_status: null,
      wifi_status: null,
      occurred_at: minsAgo(13),
    },
    {
      id: 9,
      device_id: DEMO_DEVICE_ID,
      event_type: "sensor_recovered",
      severity: "normal",
      message: "Sensor HC-SR04 kembali normal (160 cm).",
      distance_cm: 160,
      buzzer_active: false,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(22),
    },
    {
      id: 8,
      device_id: DEMO_DEVICE_ID,
      event_type: "sensor_unavailable",
      severity: "warning",
      message:
        "Sensor HC-SR04 melaporkan status 'out_of_range' (pembacaan tidak valid).",
      distance_cm: null,
      buzzer_active: false,
      sensor_status: "out_of_range",
      wifi_status: "connected",
      occurred_at: minsAgo(23),
    },
    {
      id: 7,
      device_id: DEMO_DEVICE_ID,
      event_type: "device_online",
      severity: "normal",
      message:
        "Perangkat Tongkat Pintar Utama (ESP32-001) kembali terhubung ke jaringan Wi-Fi.",
      distance_cm: 175,
      buzzer_active: false,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(35),
    },
    {
      id: 6,
      device_id: DEMO_DEVICE_ID,
      event_type: "device_offline",
      severity: "warning",
      message:
        "Perangkat Tongkat Pintar Utama (ESP32-001) terdeteksi offline karena tidak ada sinyal heartbeat melebihi batas waktu.",
      distance_cm: null,
      buzzer_active: null,
      sensor_status: null,
      wifi_status: "disconnected",
      occurred_at: minsAgo(42),
    },
    {
      id: 5,
      device_id: DEMO_DEVICE_ID,
      event_type: "buzzer_deactivated",
      severity: "normal",
      message: "Buzzer nonaktif (jarak terkini 142 cm).",
      distance_cm: 142,
      buzzer_active: false,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(55),
    },
    {
      id: 4,
      device_id: DEMO_DEVICE_ID,
      event_type: "obstacle_warning",
      severity: "warning",
      message:
        "Halangan terdeteksi pada jarak 68 cm (batas peringatan ≤ 100 cm).",
      distance_cm: 68,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(57),
    },
    {
      id: 3,
      device_id: DEMO_DEVICE_ID,
      event_type: "buzzer_activated",
      severity: "warning",
      message: "Buzzer aktif secara lokal oleh ESP32 pada jarak halangan 68 cm.",
      distance_cm: 68,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(57),
    },
    {
      id: 2,
      device_id: DEMO_DEVICE_ID,
      event_type: "obstacle_danger",
      severity: "danger",
      message:
        "Halangan berbahaya terdeteksi pada jarak 32 cm (batas bahaya ≤ 50 cm).",
      distance_cm: 32,
      buzzer_active: true,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(75),
    },
    {
      id: 1,
      device_id: DEMO_DEVICE_ID,
      event_type: "device_online",
      severity: "normal",
      message:
        "Perangkat Tongkat Pintar Utama (ESP32-001) online melalui sinyal heartbeat.",
      distance_cm: 190,
      buzzer_active: false,
      sensor_status: "normal",
      wifi_status: "connected",
      occurred_at: minsAgo(90),
    },
  ];
}
