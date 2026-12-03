import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured,
} from "@/lib/supabase/env";
import { generateDeviceApiKey } from "@/lib/iot/security";
import { uuidSchema } from "@/lib/iot/validation";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSupabasePublicConfigured() || !isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        error:
          "Konfigurasi Supabase (termasuk SUPABASE_SERVICE_ROLE_KEY) belum lengkap pada server.",
      },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { error: "Format ID perangkat tidak valid." },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Autentikasi diperlukan." }, { status: 401 });
  }

  // Pastikan perangkat dimiliki pengguna ini
  const { data: ownedDevice, error: ownedErr } = await supabase
    .from("devices")
    .select("id, device_code")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (ownedErr || !ownedDevice) {
    return NextResponse.json({ error: "Perangkat tidak ditemukan." }, { status: 404 });
  }

  const admin = createAdminSupabaseClient();
  const { plainKey, keyHash, keyPrefix } = generateDeviceApiKey();

  // Simpan hash di device_credentials (migrasi 002)
  const { error: credErr } = await admin.from("device_credentials").upsert(
    {
      device_id: ownedDevice.id,
      api_key_hash: keyHash,
    },
    { onConflict: "device_id" }
  );

  if (credErr) {
    // Fallback jika tabel device_credentials belum ada (migrasi 002 belum dijalankan)
    const { error: legacyErr } = await admin
      .from("devices")
      .update({
        api_key_hash: keyHash,
        api_key_prefix: keyPrefix,
      })
      .eq("id", ownedDevice.id);

    if (legacyErr) {
      return NextResponse.json(
        { error: `Gagal memperbarui kunci perangkat: ${legacyErr.message}` },
        { status: 500 }
      );
    }
  } else {
    const { error: prefixErr } = await admin
      .from("devices")
      .update({
        api_key_prefix: keyPrefix,
        api_key_hash: null,
      })
      .eq("id", ownedDevice.id);

    if (prefixErr) {
      return NextResponse.json(
        { error: `Gagal memperbarui prefix kunci perangkat: ${prefixErr.message}` },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({
    device_id: ownedDevice.id,
    device_code: ownedDevice.device_code,
    api_key_prefix: keyPrefix,
    api_key: plainKey,
    notice:
      "Device API Key baru telah dibuat. Perbarui kunci pada firmware ESP32 agar komunikasi tetap berjalan.",
  });
}
