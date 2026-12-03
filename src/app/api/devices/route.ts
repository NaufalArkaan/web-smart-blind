import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured,
} from "@/lib/supabase/env";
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

  const admin = createAdminSupabaseClient();

  // Pastikan profil ada untuk foreign key devices.user_id -> profiles.id
  await admin.from("profiles").upsert(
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

  // Coba simpan tanpa api_key_hash pada tabel devices (sesuai migrasi 002)
  // lalu simpan hash secara aman pada tabel server-only device_credentials.
  let insertedId: string | null = null;
  let storedInCredentialsTable = false;

  const { data: inserted, error: insertError } = await admin
    .from("devices")
    .insert({
      user_id: user.id,
      device_code: parsed.data.device_code,
      name: parsed.data.name,
      api_key_hash: null,
      api_key_prefix: keyPrefix,
    })
    .select("id")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      return NextResponse.json(
        { error: `Kode perangkat '${parsed.data.device_code}' sudah terdaftar.` },
        { status: 409 }
      );
    }

    // Fallback jika migrasi 002 belum diterapkan (api_key_hash masih NOT NULL)
    if (insertError.code === "23502") {
      const { data: fallbackInserted, error: fallbackError } = await admin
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

      if (fallbackError) {
        const isDuplicate = fallbackError.code === "23505";
        return NextResponse.json(
          {
            error: isDuplicate
              ? `Kode perangkat '${parsed.data.device_code}' sudah terdaftar.`
              : `Gagal mendaftarkan perangkat: ${fallbackError.message}`,
          },
          { status: isDuplicate ? 409 : 500 }
        );
      }
      insertedId = fallbackInserted.id;
    } else {
      return NextResponse.json(
        { error: `Gagal mendaftarkan perangkat: ${insertError.message}` },
        { status: 500 }
      );
    }
  } else {
    insertedId = inserted.id;
    const { error: credError } = await admin
      .from("device_credentials")
      .insert({
        device_id: inserted.id,
        api_key_hash: keyHash,
      });

    if (credError) {
      // Rollback perangkat jika gagal menyimpan kredensial hash
      await admin.from("devices").delete().eq("id", inserted.id);
      return NextResponse.json(
        {
          error: `Gagal menyimpan kredensial API key perangkat: ${credError.message}`,
        },
        { status: 500 }
      );
    }
    storedInCredentialsTable = true;
  }

  void storedInCredentialsTable;

  // Update batas jarak awal pada device_settings yang dibuat trigger
  const { error: settingsErr } = await admin.from("device_settings").upsert(
    {
      device_id: insertedId,
      warning_distance_cm: parsed.data.warning_distance_cm,
      danger_distance_cm: parsed.data.danger_distance_cm,
      sync_status: "pending",
    },
    { onConflict: "device_id" }
  );

  if (settingsErr) {
    console.error("[POST /api/devices] Gagal inisialisasi device_settings:", settingsErr.message);
  }

  const { data: fullDevice } = await admin
    .from("devices")
    .select(SAFE_DEVICE_SELECT)
    .eq("id", insertedId)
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
