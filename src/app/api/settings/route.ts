import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { updateSettingsSchema } from "@/lib/iot/validation";

export async function PATCH(request: NextRequest) {
  if (!isSupabasePublicConfigured()) {
    return NextResponse.json(
      { error: "Konfigurasi Supabase belum tersedia." },
      { status: 503 }
    );
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Autentikasi diperlukan." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body request tidak valid." }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Nilai pengaturan tidak valid.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    );
  }

  const payload = parsed.data;

  // Pastikan perangkat dimiliki pengguna ini
  const { data: ownedDevice, error: deviceErr } = await supabase
    .from("devices")
    .select("id, name, device_code")
    .eq("id", payload.device_id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (deviceErr || !ownedDevice) {
    return NextResponse.json(
      { error: "Perangkat tidak ditemukan atau bukan milik akun ini." },
      { status: 404 }
    );
  }

  const { data: existingSettings } = await supabase
    .from("device_settings")
    .select("*")
    .eq("device_id", ownedDevice.id)
    .maybeSingle();

  const nextVersion = (existingSettings?.config_version ?? 0) + 1;

  const { data: updatedSettings, error: updateErr } = await supabase
    .from("device_settings")
    .upsert(
      {
        device_id: ownedDevice.id,
        warning_distance_cm: payload.warning_distance_cm,
        danger_distance_cm: payload.danger_distance_cm,
        telemetry_interval_ms:
          payload.telemetry_interval_ms ??
          existingSettings?.telemetry_interval_ms ??
          2000,
        heartbeat_timeout_seconds:
          payload.heartbeat_timeout_seconds ??
          existingSettings?.heartbeat_timeout_seconds ??
          30,
        config_version: nextVersion,
        sync_status: "pending",
      },
      { onConflict: "device_id" }
    )
    .select("*")
    .single();

  if (updateErr) {
    return NextResponse.json(
      { error: `Gagal menyimpan pengaturan perangkat: ${updateErr.message}` },
      { status: 500 }
    );
  }

  await supabase.from("device_events").insert({
    device_id: ownedDevice.id,
    event_type: "config_updated",
    severity: "info",
    message: `Pengaturan batas jarak diubah (Waspada ≤ ${payload.warning_distance_cm} cm, Bahaya ≤ ${payload.danger_distance_cm} cm). Menunggu sinkronisasi ke ESP32 (versi #${nextVersion}).`,
  });

  return NextResponse.json({
    settings: updatedSettings,
    message:
      "Pengaturan tersimpan di server. Status akan berubah menjadi Tersinkronisasi setelah ESP32 menerima dan mengonfirmasi konfigurasi ini.",
  });
}
