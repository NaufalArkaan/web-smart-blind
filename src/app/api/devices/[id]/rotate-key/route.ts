import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { generateDeviceApiKey } from "@/lib/iot/security";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSupabasePublicConfigured()) {
    return NextResponse.json(
      { error: "Konfigurasi Supabase belum tersedia." },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Autentikasi diperlukan." }, { status: 401 });
  }

  const { plainKey, keyHash, keyPrefix } = generateDeviceApiKey();

  const { data, error } = await supabase
    .from("devices")
    .update({
      api_key_hash: keyHash,
      api_key_prefix: keyPrefix,
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("id, device_code, api_key_prefix")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: `Gagal memperbarui kunci perangkat: ${error.message}` },
      { status: 500 }
    );
  }

  if (!data) {
    return NextResponse.json({ error: "Perangkat tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({
    device_id: data.id,
    device_code: data.device_code,
    api_key_prefix: data.api_key_prefix,
    api_key: plainKey,
    notice:
      "Device API Key baru telah dibuat. Perbarui kunci pada firmware ESP32 agar komunikasi tetap berjalan.",
  });
}
