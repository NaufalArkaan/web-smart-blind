import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured,
} from "@/lib/supabase/env";

export async function GET() {
  const publicConfigured = isSupabasePublicConfigured();

  // Hanya tampilkan detail kesiapan Service Role Key kepada pengguna yang sudah login
  let adminConfigured: boolean | undefined = undefined;
  if (publicConfigured) {
    try {
      const supabase = await createServerSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        adminConfigured = isSupabaseAdminConfigured();
      }
    } catch {
      // Abaikan error sesi pada endpoint health publik
    }
  }

  return NextResponse.json({
    ok: true,
    supabasePublicConfigured: publicConfigured,
    ...(adminConfigured !== undefined
      ? { supabaseAdminConfigured: adminConfigured }
      : {}),
    timestamp: new Date().toISOString(),
  });
}
