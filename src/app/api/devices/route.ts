import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { createDeviceSchema } from "@/lib/iot/validation";
import { generateDeviceApiKey } from "@/lib/iot/security";

const SAFE_DEVICE_SELECT =
  "id, user_id, device_code, name, api_key_prefix, firmware_version, is_online, wifi_status, last_distance_cm, last_sensor_status, last_buzzer_active, last_obstacle_level, last_seen_at, created_at, updated_at, device_settings(*)";

export async function GET() {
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

  const { data, error } = await supabase
    .from("devices")
    .select(SAFE_DEVICE_SELECT)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: `Gagal memuat daftar perangkat: ${error.message}` },
      { status: 500 }
    );
  }

  const devices = (data ?? []).map((row) => {
    const rawSettings = Array.isArray(row.device_settings)
      ? row.device_settings[0] ?? null
      : row.device_settings ?? null;
    return {
      ...row,
      device_settings: rawSettings,
    };
  });

  return NextResponse.json({ devices });
}

export async function POST(request: NextRequest) {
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
    return NextResponse.json(
      { error: "Body request tidak valid." },
      { status: 400 }
    );
  }

  const parsed = createDeviceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Data perangkat tidak valid.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    );
  }

  // Pastikan profil ada untuk foreign key devices.user_id -> profiles.id
  await supabase.from("profiles").upsert(
    {
      id: user.id,
      full_name:
        (user.user_metadata?.full_name as string | undefined) ||
        user.email?.split("@")[0] ||
        "Pendamping",
      email: user.email ?? null,
    },
    { onConflict: "id", ignoreDuplicates: true }
  );

  const { plainKey, keyHash, keyPrefix } = generateDeviceApiKey();

  const { data: inserted, error: insertError } = await supabase
    .from("devices")
    .insert({
      user_id: user.id,
      device_code: parsed.data.device_code,
      name: parsed.data.name,
      api_key_hash: keyHash,
      api_key_prefix: keyPrefix,
    })
    .select("id")
    .single();

  if (insertError) {
    const isDuplicate = insertError.code === "23505";
    return NextResponse.json(
      {
        error: isDuplicate
          ? `Kode perangkat '${parsed.data.device_code}' sudah terdaftar.`
          : `Gagal mendaftarkan perangkat: ${insertError.message}`,
      },
      { status: isDuplicate ? 409 : 500 }
    );
  }

  // Update batas jarak awal pada device_settings yang dibuat trigger
  await supabase
    .from("device_settings")
    .upsert(
      {
        device_id: inserted.id,
        warning_distance_cm: parsed.data.warning_distance_cm,
        danger_distance_cm: parsed.data.danger_distance_cm,
        sync_status: "pending",
      },
      { onConflict: "device_id" }
    );

  const { data: fullDevice } = await supabase
    .from("devices")
    .select(SAFE_DEVICE_SELECT)
    .eq("id", inserted.id)
    .single();

  const rawSettings = fullDevice
    ? Array.isArray(fullDevice.device_settings)
      ? fullDevice.device_settings[0] ?? null
      : fullDevice.device_settings ?? null
    : null;

  return NextResponse.json(
    {
      device: fullDevice ? { ...fullDevice, device_settings: rawSettings } : null,
      api_key: plainKey,
      notice:
        "Simpan Device API Key ini untuk dimasukkan ke firmware ESP32. Kunci ini hanya ditampilkan satu kali.",
    },
    { status: 201 }
  );
}
