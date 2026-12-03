import { NextResponse, type NextRequest } from "next/server";
import { authenticateEsp32Device } from "@/lib/iot/device-auth";
import {
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_TELEMETRY_INTERVAL_MS,
  DEFAULT_WARNING_DISTANCE_CM,
} from "@/lib/iot/domain";

/**
 * Endpoint GET untuk ESP32 menarik konfigurasi terbaru (komunikasi dua arah).
 * Query: ?device_id=ESP32-001 (atau header x-device-id)
 * Header: x-device-key: <device_api_key>
 */
export async function GET(request: NextRequest) {
  const deviceCode =
    request.nextUrl.searchParams.get("device_id")?.trim() ||
    request.headers.get("x-device-id")?.trim();

  if (!deviceCode) {
    return NextResponse.json(
      { error: "Parameter device_id wajib disertakan pada query atau header x-device-id." },
      { status: 400 }
    );
  }

  const auth = await authenticateEsp32Device(request.headers, deviceCode);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { device } = auth;
  const settings = device.settings;
  const nowIso = new Date().toISOString();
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
