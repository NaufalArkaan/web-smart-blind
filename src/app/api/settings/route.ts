import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured,
} from "@/lib/supabase/env";
import { updateSettingsSchema } from "@/lib/iot/validation";

export async function PATCH(request: NextRequest) {
  if (!isSupabasePublicConfigured() || !isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        error:
          "Konfigurasi Supabase (termasuk SUPABASE_SERVICE_ROLE_KEY) belum lengkap pada server.",
      },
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

  // Verifikasi kepemilikan perangkat menggunakan sesi pengguna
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

  const admin = createAdminSupabaseClient();

  // Jalankan pembaruan konfigurasi secara transaksional atomik (migrasi 002)
  const { data: rpcSettings, error: rpcError } = await admin.rpc(
    "update_device_settings_atomic",
    {
      p_device_id: ownedDevice.id,
      p_warning_distance_cm: payload.warning_distance_cm,
      p_danger_distance_cm: payload.danger_distance_cm,
      p_telemetry_interval_ms: payload.telemetry_interval_ms ?? null,
      p_heartbeat_timeout_seconds: payload.heartbeat_timeout_seconds ?? null,
    }
  );

  if (!rpcError && rpcSettings) {
    return NextResponse.json({
      settings: rpcSettings,
      message:
        "Pengaturan tersimpan di server. Status akan berubah menjadi Tersinkronisasi setelah ESP32 menerima dan mengonfirmasi konfigurasi ini.",
    });
  }

  // Fallback jika migrasi 002 belum diterapkan pada proyek Supabase
  const isMissingFunction =
    rpcError?.code === "PGRST202" ||
    rpcError?.message?.includes("update_device_settings_atomic");

  if (!isMissingFunction && rpcError) {
    return NextResponse.json(
      { error: `Gagal menyimpan pengaturan perangkat: ${rpcError.message}` },
      { status: 500 }
    );
  }

  const { data: existingSettings } = await admin
    .from("device_settings")
    .select("*")
    .eq("device_id", ownedDevice.id)
    .maybeSingle();

  const nextVersion = (existingSettings?.config_version ?? 0) + 1;

  const { data: updatedSettings, error: updateErr } = await admin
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

  await admin.from("device_events").insert({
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
