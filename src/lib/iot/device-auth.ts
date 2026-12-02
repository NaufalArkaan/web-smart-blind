import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import {
  extractDeviceKeyFromRequest,
  verifyDeviceApiKey,
} from "@/lib/iot/security";
import type { DeviceSettings, ObstacleLevel, SensorStatus, WifiStatus } from "@/types/database";

export interface AuthenticatedDeviceRecord {
  id: string;
  user_id: string;
  device_code: string;
  name: string;
  api_key_hash: string;
  firmware_version: string | null;
  is_online: boolean;
  wifi_status: WifiStatus;
  last_distance_cm: number | null;
  last_sensor_status: SensorStatus;
  last_buzzer_active: boolean;
  last_obstacle_level: ObstacleLevel;
  last_seen_at: string | null;
  settings: DeviceSettings | null;
}

export type DeviceAuthResult =
  | {
      ok: true;
      device: AuthenticatedDeviceRecord;
      admin: ReturnType<typeof createAdminSupabaseClient>;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export async function authenticateEsp32Device(
  headers: Headers,
  deviceCode: string
): Promise<DeviceAuthResult> {
  if (!isSupabaseAdminConfigured()) {
    return {
      ok: false,
      status: 503,
      error:
        "Backend Supabase belum dikonfigurasi. Lengkapi NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, dan SUPABASE_SERVICE_ROLE_KEY.",
    };
  }

  const plainKey = extractDeviceKeyFromRequest(headers);
  if (!plainKey) {
    return {
      ok: false,
      status: 401,
      error:
        "Autentikasi perangkat diperlukan. Kirimkan header x-device-key atau Authorization: Bearer <device_key>.",
    };
  }

  const admin = createAdminSupabaseClient();

  const { data: device, error: deviceError } = await admin
    .from("devices")
    .select(
      "id, user_id, device_code, name, api_key_hash, firmware_version, is_online, wifi_status, last_distance_cm, last_sensor_status, last_buzzer_active, last_obstacle_level, last_seen_at"
    )
    .eq("device_code", deviceCode)
    .maybeSingle();

  if (deviceError) {
    return {
      ok: false,
      status: 500,
      error: `Gagal memeriksa perangkat di database: ${deviceError.message}`,
    };
  }

  if (!device) {
    return {
      ok: false,
      status: 404,
      error: `Perangkat dengan device_id '${deviceCode}' belum terdaftar.`,
    };
  }

  if (!verifyDeviceApiKey(plainKey, device.api_key_hash)) {
    return {
      ok: false,
      status: 401,
      error: "Kunci autentikasi perangkat (device key) tidak valid.",
    };
  }

  const { data: settings } = await admin
    .from("device_settings")
    .select("*")
    .eq("device_id", device.id)
    .maybeSingle();

  return {
    ok: true,
    admin,
    device: {
      ...(device as Omit<AuthenticatedDeviceRecord, "settings">),
      settings: (settings as DeviceSettings | null) ?? null,
    },
  };
}
