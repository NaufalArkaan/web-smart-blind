import { NextResponse, type NextRequest } from "next/server";
import { authenticateEsp32Device } from "@/lib/iot/device-auth";
import {
  computeDeviceOnline,
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_TELEMETRY_INTERVAL_MS,
  DEFAULT_WARNING_DISTANCE_CM,
} from "@/lib/iot/domain";
import { heartbeatPayloadSchema } from "@/lib/iot/validation";

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Body request heartbeat harus berupa JSON yang valid." },
      { status: 400 }
    );
  }

  const parsed = heartbeatPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Payload heartbeat tidak valid.",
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
  const now = new Date();
  const nowIso = now.toISOString();
  const wasOnline = computeDeviceOnline(device, settings, now.getTime());

  const sensorInvalidUpdate =
    payload.sensor_status && payload.sensor_status !== "normal"
      ? { last_distance_cm: null, last_obstacle_level: "unknown" as const }
      : {};

  const { error: updateError } = await admin
    .from("devices")
    .update({
      is_online: true,
      wifi_status: payload.wifi_status,
      last_seen_at: nowIso,
      ...(payload.sensor_status ? { last_sensor_status: payload.sensor_status } : {}),
      ...sensorInvalidUpdate,
      ...(payload.buzzer_active !== undefined
        ? { last_buzzer_active: payload.buzzer_active }
        : {}),
      ...(payload.firmware_version
        ? { firmware_version: payload.firmware_version }
        : {}),
    })
    .eq("id", device.id);

  if (updateError) {
    return NextResponse.json(
      { error: `Gagal memperbarui heartbeat perangkat: ${updateError.message}` },
      { status: 500 }
    );
  }

  if (!wasOnline) {
    const { error: eventErr } = await admin.from("device_events").insert({
      device_id: device.id,
      event_type: "device_online",
      severity: "normal",
      message: `Perangkat ${device.name} (${device.device_code}) online melalui sinyal heartbeat.`,
      distance_cm:
        payload.sensor_status && payload.sensor_status !== "normal"
          ? null
          : device.last_distance_cm,
      buzzer_active: payload.buzzer_active ?? device.last_buzzer_active,
      sensor_status: payload.sensor_status ?? device.last_sensor_status,
      wifi_status: payload.wifi_status,
      occurred_at: nowIso,
    });
    if (eventErr) {
      console.error("[/api/iot/heartbeat] Gagal mencatat event device_online:", eventErr.message);
    }
  }

  const configVersion = settings?.config_version ?? 1;
  const syncedVersion = settings?.synced_config_version ?? 0;

  return NextResponse.json({
    ok: true,
    server_time: nowIso,
    config_pending: configVersion > syncedVersion,
    config: {
      device_id: device.device_code,
      warning_distance_cm:
        settings?.warning_distance_cm ?? DEFAULT_WARNING_DISTANCE_CM,
      danger_distance_cm:
        settings?.danger_distance_cm ?? DEFAULT_DANGER_DISTANCE_CM,
      telemetry_interval_ms:
        settings?.telemetry_interval_ms ?? DEFAULT_TELEMETRY_INTERVAL_MS,
      heartbeat_timeout_seconds:
        settings?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
      config_version: configVersion,
      sync_status: settings?.sync_status ?? "pending",
    },
  });
}
