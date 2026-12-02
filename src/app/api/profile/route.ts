import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { updateProfileSchema } from "@/lib/iot/validation";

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

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: `Gagal memuat profil: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    profile: profile ?? {
      id: user.id,
      full_name:
        (user.user_metadata?.full_name as string | undefined) ||
        user.email?.split("@")[0] ||
        "Pendamping",
      email: user.email ?? null,
      phone: null,
      role: "pendamping",
      created_at: user.created_at,
      updated_at: user.created_at,
    },
  });
}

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

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data profil tidak valid.", details: parsed.error.flatten().fieldErrors },
      { status: 422 }
    );
  }

  const { data, error } = await supabase
    .from("profiles")
    .upsert(
      {
        id: user.id,
        full_name: parsed.data.full_name,
        phone: parsed.data.phone ?? null,
        email: user.email ?? null,
      },
      { onConflict: "id" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: `Gagal memperbarui profil: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ profile: data });
}
