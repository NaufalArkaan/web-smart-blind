import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured,
} from "@/lib/supabase/env";
import { computeDeviceOnline } from "@/lib/iot/domain";
import type { DeviceSettings } from "@/types/database";

/**
 * Mengecek perangkat milik pengguna yang berstatus is_online = true di database
 * namun tidak mengirim data melewati heartbeat_timeout_seconds, lalu menandainya offline
 * dan mencatat event device_offline ke riwayat aktivitas.
 */
export async function POST() {
  if (!isSupabasePublicConfigured() || !isSupabaseAdminConfigured()) {
    return NextResponse.json({ checked: 0, markedOffline: [] });
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Autentikasi diperlukan." }, { status: 401 });
  }

  const { data: devices, error } = await supabase
    .from("devices")
    .select(
      "id, device_code, name, is_online, last_seen_at, device_settings(heartbeat_timeout_seconds)"
    )
    .eq("user_id", user.id)
    .eq("is_online", true);

  if (error || !devices) {
    return NextResponse.json(
      { error: error?.message ?? "Gagal memeriksa status perangkat." },
      { status: 500 }
    );
  }

  const admin = createAdminSupabaseClient();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const markedOffline: string[] = [];

  for (const device of devices) {
    const rawSettings = Array.isArray(device.device_settings)
      ? (device.device_settings[0] as
          | Pick<DeviceSettings, "heartbeat_timeout_seconds">
          | undefined)
      : (device.device_settings as Pick<
          DeviceSettings,
          "heartbeat_timeout_seconds"
        > | null);

    const stillOnline = computeDeviceOnline(device, rawSettings, nowMs);
    if (!stillOnline) {
      const { data: updated, error: updateErr } = await admin
        .from("devices")
        .update({
          is_online: false,
          wifi_status: "disconnected",
        })
        .eq("id", device.id)
        .eq("user_id", user.id)
        .eq("is_online", true)
        .select("id")
        .maybeSingle();

      if (!updateErr && updated) {
        markedOffline.push(device.id);
        await admin.from("device_events").insert({
          device_id: device.id,
          event_type: "device_offline",
          severity: "warning",
          message: `Perangkat ${device.name} (${device.device_code}) terdeteksi offline karena tidak ada sinyal heartbeat melebihi batas waktu.`,
          wifi_status: "disconnected",
          occurred_at: nowIso,
        });
      }
    }
  }

  return NextResponse.json({
    checked: devices.length,
    markedOffline,
  });
}
