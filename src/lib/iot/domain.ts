import type {
  Device,
  DeviceSettings,
  EventType,
  ObstacleLevel,
  SensorStatus,
  SyncStatus,
  WifiStatus,
} from "@/types/database";

export const DEFAULT_WARNING_DISTANCE_CM = 100;
export const DEFAULT_DANGER_DISTANCE_CM = 50;
export const DEFAULT_TELEMETRY_INTERVAL_MS = 2000;
export const DEFAULT_HEARTBEAT_TIMEOUT_SECONDS = 30;

/**
 * Spesifikasi hardware aktual sesuai dokumen_spesifikasi_smart_blind_stick.md.
 * TIDAK menyertakan motor getar, GPS, dioda 1N4007, maupun sensor persentase baterai.
 */
export const HARDWARE_SPECIFICATIONS = [
  {
    component: "ESP32 DevKit",
    role: "Mikrokontroler utama & konektivitas Wi-Fi (Arduino Core 3.x)",
  },
  {
    component: "Sensor Ultrasonik HC-SR04 (1 Unit)",
    role: "Deteksi jarak halangan 2–400 cm (TRIG GPIO 5, ECHO GPIO 4 + pembagi tegangan)",
  },
  {
    component: "Buzzer (1 Unit)",
    role: "Peringatan suara lokal berbasis PWM LEDC pada GPIO 17 (tetap aktif tanpa Wi-Fi)",
  },
  {
    component: "Baterai 18650 3,7 V",
    role: "Sumber daya utama (tanpa sensor pembacaan persentase)",
  },
  {
    component: "Modul TP4056",
    role: "Pengisian ulang baterai 18650",
  },
  {
    component: "Step-up Converter 5 V",
    role: "Penyuplai tegangan 5 V untuk ESP32 dan HC-SR04",
  },
] as const;

export function isSensorReadingValid(
  distanceCm: number | null | undefined,
  sensorStatus: SensorStatus
): boolean {
  if (sensorStatus !== "normal") return false;
  if (distanceCm === null || distanceCm === undefined) return false;
  const numeric = Number(distanceCm);
  return Number.isFinite(numeric) && numeric >= 2 && numeric <= 400;
}

export function evaluateObstacleLevel(
  distanceCm: number | null | undefined,
  sensorStatus: SensorStatus,
  warningDistanceCm: number = DEFAULT_WARNING_DISTANCE_CM,
  dangerDistanceCm: number = DEFAULT_DANGER_DISTANCE_CM
): ObstacleLevel {
  if (!isSensorReadingValid(distanceCm, sensorStatus)) {
    return "unknown";
  }

  const dist = Number(distanceCm);
  if (dist <= dangerDistanceCm) {
    return "danger";
  }
  if (dist <= warningDistanceCm) {
    return "warning";
  }
  return "safe";
}

/**
 * Menentukan apakah perangkat ESP32 benar-benar online berdasarkan last_seen_at
 * dan heartbeat_timeout_seconds. Tidak pernah menganggap online hanya karena
 * website terhubung ke Supabase.
 */
export function computeDeviceOnline(
  device: Pick<Device, "is_online" | "last_seen_at"> | null | undefined,
  settings?: Pick<DeviceSettings, "heartbeat_timeout_seconds"> | null,
  nowMs: number = Date.now()
): boolean {
  if (!device || !device.last_seen_at) return false;
  const lastSeenMs = new Date(device.last_seen_at).getTime();
  if (Number.isNaN(lastSeenMs)) return false;

  const timeoutSec =
    settings?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;
  return nowMs - lastSeenMs <= timeoutSec * 1000;
}

export function getObstacleLevelMeta(level: ObstacleLevel): {
  label: string;
  description: string;
  badgeClass: string;
  dotClass: string;
  borderClass: string;
} {
  switch (level) {
    case "safe":
      return {
        label: "Aman",
        description: "Tidak ada halangan di bawah batas jarak peringatan.",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dotClass: "bg-emerald-500",
        borderClass: "border-emerald-200",
      };
    case "warning":
      return {
        label: "Waspada",
        description: "Objek terdeteksi di dalam batas jarak peringatan.",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
        dotClass: "bg-amber-500",
        borderClass: "border-amber-300",
      };
    case "danger":
      return {
        label: "Bahaya",
        description: "Halangan sangat dekat. Peringatan suara aktif di tongkat.",
        badgeClass: "bg-red-50 text-red-700 border-red-200",
        dotClass: "bg-red-500",
        borderClass: "border-red-300",
      };
    default:
      return {
        label: "Tidak Tersedia",
        description: "Sensor HC-SR04 belum memberikan pembacaan yang valid.",
        badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
        dotClass: "bg-slate-400",
        borderClass: "border-slate-200",
      };
  }
}

export function getSensorStatusMeta(status: SensorStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case "normal":
      return {
        label: "Normal",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    case "out_of_range":
      return {
        label: "Di Luar Jangkauan",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "error":
      return {
        label: "Gangguan Sensor",
        badgeClass: "bg-red-50 text-red-700 border-red-200",
      };
    default:
      return {
        label: "Sensor Tidak Tersedia",
        badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
      };
  }
}

export function getWifiStatusMeta(status: WifiStatus, isOnline: boolean): {
  label: string;
  badgeClass: string;
} {
  if (!isOnline) {
    return {
      label: "Terputus / Tidak Ada Sinyal",
      badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
    };
  }
  switch (status) {
    case "connected":
      return {
        label: "Terhubung",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    case "reconnecting":
      return {
        label: "Menghubungkan Ulang",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "disconnected":
      return {
        label: "Terputus",
        badgeClass: "bg-red-50 text-red-700 border-red-200",
      };
    default:
      return {
        label: "Tidak Diketahui",
        badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
      };
  }
}

export function getSyncStatusMeta(status: SyncStatus): {
  label: string;
  description: string;
  badgeClass: string;
} {
  switch (status) {
    case "synced":
      return {
        label: "Tersinkronisasi ke ESP32",
        description: "ESP32 telah mengonfirmasi penerimaan konfigurasi terbaru.",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    case "failed":
      return {
        label: "Gagal Sinkronisasi",
        description: "Perangkat melaporkan kegagalan menerapkan konfigurasi.",
        badgeClass: "bg-red-50 text-red-700 border-red-200",
      };
    default:
      return {
        label: "Menunggu Sinkronisasi ESP32",
        description:
          "Konfigurasi tersimpan di server dan akan diterapkan saat ESP32 melakukan sinkronisasi.",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
      };
  }
}

export function getEventTypeLabel(type: EventType): string {
  const labels: Record<EventType, string> = {
    obstacle_warning: "Peringatan Halangan",
    obstacle_danger: "Bahaya Halangan Dekat",
    buzzer_activated: "Buzzer Aktif",
    buzzer_deactivated: "Buzzer Nonaktif",
    device_online: "ESP32 Online",
    device_offline: "ESP32 Offline",
    sensor_unavailable: "Sensor HC-SR04 Tidak Tersedia",
    sensor_recovered: "Sensor HC-SR04 Pulih",
    config_updated: "Konfigurasi Diubah",
    config_synced: "Konfigurasi Diterima ESP32",
    config_sync_failed: "Sinkronisasi Konfigurasi Gagal",
  };
  return labels[type] ?? type;
}
