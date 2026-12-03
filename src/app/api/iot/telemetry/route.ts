import { NextResponse, type NextRequest } from "next/server";
import { authenticateEsp32Device } from "@/lib/iot/device-auth";
import {
  computeDeviceOnline,
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_TELEMETRY_INTERVAL_MS,
  DEFAULT_WARNING_DISTANCE_CM,
  evaluateObstacleLevel,
  isSensorReadingValid,
} from "@/lib/iot/domain";
import { telemetryPayloadSchema } from "@/lib/iot/validation";
import type { EventSeverity, EventType } from "@/types/database";

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Body request harus berupa JSON yang valid." },
      { status: 400 }
    );
  }

  const parsed = telemetryPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Payload telemetri tidak valid.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    );
  }

  const payload = parsed.data;
  const auth = await authenticateEsp32Device(request.headers, payload.device_id);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { device, admin } = auth;
  const settings = device.settings;
  const warningDist = settings?.warning_distance_cm ?? DEFAULT_WARNING_DISTANCE_CM;
  const dangerDist = settings?.danger_distance_cm ?? DEFAULT_DANGER_DISTANCE_CM;
  const minIntervalMs = settings?.telemetry_interval_ms ?? DEFAULT_TELEMETRY_INTERVAL_MS;
  const heartbeatTimeoutSec =
    settings?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;

  const now = new Date();
  const nowIso = now.toISOString();
  const wasOnline = computeDeviceOnline(device, settings, now.getTime());

  // Jika status sensor bukan 'normal', jangan simpan angka jarak palsu
  const validReading = isSensorReadingValid(payload.distance_cm, payload.sensor_status);
  const sanitizedDistance = validReading ? Number(payload.distance_cm) : null;
  const obstacleLevel = evaluateObstacleLevel(
    sanitizedDistance,
    payload.sensor_status,
    warningDist,
    dangerDist
  );

  // Cek apakah perubahan penting terjadi (untuk mengabaikan throttling bila event kritis)
  const buzzerChanged = device.last_buzzer_active !== payload.buzzer_active;
  const sensorStatusChanged = device.last_sensor_status !== payload.sensor_status;
  const levelChanged = device.last_obstacle_level !== obstacleLevel;
  const isCriticalTransition =
    !wasOnline || buzzerChanged || sensorStatusChanged || levelChanged;

  // Perlindungan agar database tidak dibebani jika ESP32 mengirim terlalu sering.
  // Bandingkan terhadap waktu penyimpanan reading terakhir (last_reading_saved_at),
  // BUKAN last_seen_at agar tidak terjadi starvation ketika request di-throttle atau heartbeat masuk.
  const lastSavedMs = device.last_reading_saved_at
    ? new Date(device.last_reading_saved_at).getTime()
    : 0;
  const elapsedSinceSavedMs = lastSavedMs ? now.getTime() - lastSavedMs : Infinity;
  const shouldThrottleReading =
    !isCriticalTransition &&
    elapsedSinceSavedMs < Math.max(500, minIntervalMs - 150);

  // Update ringkasan perangkat saat ini
  const { error: updateDeviceError } = await admin
    .from("devices")
    .update({
      is_online: true,
      wifi_status: payload.wifi_status,
      last_distance_cm: sanitizedDistance,
      last_sensor_status: payload.sensor_status,
      last_buzzer_active: payload.buzzer_active,
      last_obstacle_level: obstacleLevel,
      last_seen_at: nowIso,
      ...(!shouldThrottleReading ? { last_reading_saved_at: nowIso } : {}),
      ...(payload.firmware_version
        ? { firmware_version: payload.firmware_version }
        : {}),
    })
    .eq("id", device.id);

  if (updateDeviceError) {
    return NextResponse.json(
      { error: `Gagal memperbarui status perangkat: ${updateDeviceError.message}` },
      { status: 500 }
    );
  }

  let readingSaved = false;
  if (!shouldThrottleReading) {
    const { error: insertReadingError } = await admin
      .from("sensor_readings")
      .insert({
        device_id: device.id,
        distance_cm: sanitizedDistance,
        obstacle_level: obstacleLevel,
        buzzer_active: payload.buzzer_active,
        sensor_status: payload.sensor_status,
        wifi_status: payload.wifi_status,
        recorded_at: nowIso,
      });

    if (insertReadingError) {
      return NextResponse.json(
        { error: `Gagal menyimpan pembacaan sensor: ${insertReadingError.message}` },
        { status: 500 }
      );
    }
    readingSaved = true;
  }

  // Catat riwayat kejadian (device_events) hanya pada transisi atau kondisi bermakna
  const eventsToInsert: Array<{
    device_id: string;
    event_type: EventType;
    severity: EventSeverity;
    message: string;
    distance_cm: number | null;
    buzzer_active: boolean;
    sensor_status: string;
    wifi_status: string;
    occurred_at: string;
  }> = [];

  if (!wasOnline) {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "device_online",
      severity: "normal",
      message: `Perangkat ${device.name} (${device.device_code}) kembali terhubung ke jaringan Wi-Fi.`,
      distance_cm: sanitizedDistance,
      buzzer_active: payload.buzzer_active,
      sensor_status: payload.sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
  }

  if (sensorStatusChanged && payload.sensor_status !== "normal") {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "sensor_unavailable",
      severity: "warning",
      message: `Sensor HC-SR04 melaporkan status '${payload.sensor_status}' (pembacaan tidak valid).`,
      distance_cm: null,
      buzzer_active: payload.buzzer_active,
      sensor_status: payload.sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
  } else if (
    sensorStatusChanged &&
    device.last_sensor_status !== "normal" &&
    payload.sensor_status === "normal"
  ) {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "sensor_recovered",
      severity: "normal",
      message: `Sensor HC-SR04 kembali normal (${sanitizedDistance ?? "-"} cm).`,
      distance_cm: sanitizedDistance,
      buzzer_active: payload.buzzer_active,
      sensor_status: payload.sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
  }

  if (levelChanged && obstacleLevel === "danger") {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "obstacle_danger",
      severity: "danger",
      message: `Halangan berbahaya terdeteksi pada jarak ${sanitizedDistance} cm (batas bahaya ≤ ${dangerDist} cm).`,
      distance_cm: sanitizedDistance,
      buzzer_active: payload.buzzer_active,
      sensor_status: payload.sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
  } else if (levelChanged && obstacleLevel === "warning") {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "obstacle_warning",
      severity: "warning",
      message: `Halangan terdeteksi pada jarak ${sanitizedDistance} cm (batas peringatan ≤ ${warningDist} cm).`,
      distance_cm: sanitizedDistance,
      buzzer_active: payload.buzzer_active,
      sensor_status: payload.sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
  }

  if (buzzerChanged && payload.buzzer_active) {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "buzzer_activated",
      severity: obstacleLevel === "danger" ? "danger" : "warning",
      message:
        sanitizedDistance !== null
          ? `Buzzer aktif secara lokal oleh ESP32 pada jarak halangan ${sanitizedDistance} cm.`
          : "Buzzer aktif secara lokal oleh ESP32.",
      distance_cm: sanitizedDistance,
      buzzer_active: true,
      sensor_status: payload.sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
  } else if (buzzerChanged && !payload.buzzer_active) {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "buzzer_deactivated",
      severity: "normal",
      message:
        sanitizedDistance !== null
          ? `Buzzer nonaktif (jarak terkini ${sanitizedDistance} cm).`
          : "Buzzer nonaktif.",
      distance_cm: sanitizedDistance,
      buzzer_active: false,
      sensor_status: payload.sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
  }

  if (eventsToInsert.length > 0) {
    const { error: eventsError } = await admin
      .from("device_events")
      .insert(eventsToInsert);
    if (eventsError) {
      console.error("[/api/iot/telemetry] Gagal mencatat device_events:", eventsError.message);
    }
  }

  // Sertakan konfigurasi terbaru agar ESP32 dapat melakukan sinkronisasi dua arah
  const configVersion = settings?.config_version ?? 1;
  const syncedVersion = settings?.synced_config_version ?? 0;

  return NextResponse.json({
    ok: true,
    throttled: shouldThrottleReading,
    reading_saved: readingSaved,
    obstacle_level: obstacleLevel,
    server_time: nowIso,
    config_pending: configVersion > syncedVersion,
    config: {
      device_id: device.device_code,
      warning_distance_cm: warningDist,
      danger_distance_cm: dangerDist,
      telemetry_interval_ms: minIntervalMs,
      heartbeat_timeout_seconds: heartbeatTimeoutSec,
      config_version: configVersion,
      sync_status: settings?.sync_status ?? "pending",
    },
  });
}
