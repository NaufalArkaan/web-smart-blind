import { NextResponse, type NextRequest } from "next/server";
import { authenticateEsp32Device } from "@/lib/iot/device-auth";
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
  const nowIso = new Date().toISOString();

  const currentVersion = settings?.config_version ?? 1;
  const isUpToDate =
    payload.status === "synced" && payload.config_version >= currentVersion;
  const nextSyncStatus =
    payload.status === "failed"
      ? "failed"
      : isUpToDate
      ? "synced"
      : "pending";

  const { error: updateSettingsError } = await admin
    .from("device_settings")
    .update({
      synced_config_version:
        payload.status === "synced"
          ? payload.config_version
          : settings?.synced_config_version ?? 0,
      sync_status: nextSyncStatus,
      last_synced_at: payload.status === "synced" ? nowIso : settings?.last_synced_at ?? null,
    })
    .eq("device_id", device.id);

  if (updateSettingsError) {
    return NextResponse.json(
      { error: `Gagal memperbarui status sinkronisasi: ${updateSettingsError.message}` },
      { status: 500 }
    );
  }

  await admin
    .from("devices")
    .update({ is_online: true, last_seen_at: nowIso })
    .eq("id", device.id);

  await admin.from("device_events").insert({
    device_id: device.id,
    event_type: "config_synced",
    severity: payload.status === "synced" ? "normal" : "warning",
    message:
      payload.status === "synced"
        ? `ESP32 mengonfirmasi konfigurasi versi #${payload.config_version} telah diterapkan.`
        : `ESP32 melaporkan gagal menerapkan konfigurasi versi #${payload.config_version}.`,
    occurred_at: nowIso,
  });

  return NextResponse.json({
    ok: true,
    sync_status: nextSyncStatus,
    synced_config_version: payload.config_version,
    server_time: nowIso,
  });
}
