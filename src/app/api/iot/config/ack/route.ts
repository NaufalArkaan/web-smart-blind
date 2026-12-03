import { NextResponse, type NextRequest } from "next/server";
import { authenticateEsp32Device } from "@/lib/iot/device-auth";
import { computeDeviceOnline } from "@/lib/iot/domain";
import { configAckPayloadSchema } from "@/lib/iot/validation";

/**
 * Endpoint konfirmasi (ACK) dari ESP32 setelah perangkat benar-benar
 * menerima dan menerapkan batas jarak terbaru di memori/NVS perangkat.
 * Website baru menampilkan status "Tersinkronisasi ke ESP32" setelah ACK ini.
 */
export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Body request ACK harus berupa JSON yang valid." },
      { status: 400 }
    );
  }

  const parsed = configAckPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Payload konfirmasi konfigurasi tidak valid.",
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

  const currentVersion = settings?.config_version ?? 1;
  const previousSyncedVersion = settings?.synced_config_version ?? 0;

  // Tolak versi ACK yang melebihi versi konfigurasi server saat ini
  if (payload.config_version > currentVersion) {
    return NextResponse.json(
      {
        error: `config_version (${payload.config_version}) melebihi versi konfigurasi server saat ini (${currentVersion}).`,
      },
      { status: 422 }
    );
  }

  // Jangan pernah menurunkan synced_config_version bila ACK lama datang terlambat
  const nextSyncedVersion =
    payload.status === "synced"
      ? Math.max(previousSyncedVersion, payload.config_version)
      : previousSyncedVersion;

  const isUpToDate =
    payload.status === "synced" && nextSyncedVersion >= currentVersion;

  const nextSyncStatus =
    payload.status === "failed"
      ? "failed"
      : isUpToDate
      ? "synced"
      : "pending";

  const { error: updateSettingsError } = await admin
    .from("device_settings")
    .update({
      synced_config_version: nextSyncedVersion,
      sync_status: nextSyncStatus,
      last_synced_at:
        payload.status === "synced" ? nowIso : settings?.last_synced_at ?? null,
    })
    .eq("device_id", device.id);

  if (updateSettingsError) {
    return NextResponse.json(
      {
        error: `Gagal memperbarui status sinkronisasi: ${updateSettingsError.message}`,
      },
      { status: 500 }
    );
  }

  await admin
    .from("devices")
    .update({
      is_online: true,
      wifi_status: "connected",
      last_seen_at: nowIso,
    })
    .eq("id", device.id);

  const eventsToInsert: Array<{
    device_id: string;
    event_type: "device_online" | "config_synced" | "config_sync_failed";
    severity: "normal" | "warning";
    message: string;
    wifi_status: "connected";
    occurred_at: string;
  }> = [];

  if (!wasOnline) {
    eventsToInsert.push({
      device_id: device.id,
      event_type: "device_online",
      severity: "normal",
      message: `Perangkat ${device.name} (${device.device_code}) kembali online saat mengirim konfirmasi konfigurasi.`,
      wifi_status: "connected",
      occurred_at: nowIso,
    });
  }

  eventsToInsert.push({
    device_id: device.id,
    event_type:
      payload.status === "synced" ? "config_synced" : "config_sync_failed",
    severity: payload.status === "synced" ? "normal" : "warning",
    message:
      payload.status === "synced"
        ? `ESP32 mengonfirmasi konfigurasi versi #${payload.config_version} telah diterapkan.`
        : `ESP32 melaporkan gagal menerapkan konfigurasi versi #${payload.config_version}.`,
    wifi_status: "connected",
    occurred_at: nowIso,
  });

  const { error: eventErr } = await admin
    .from("device_events")
    .insert(eventsToInsert);
  if (eventErr) {
    console.error("[/api/iot/config/ack] Gagal mencatat event:", eventErr.message);
  }

  return NextResponse.json({
    ok: true,
    sync_status: nextSyncStatus,
    config_version: currentVersion,
    synced_config_version: nextSyncedVersion,
    server_time: nowIso,
  });
}
