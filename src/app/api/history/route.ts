import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";

export async function GET(request: NextRequest) {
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

  const params = request.nextUrl.searchParams;
  const deviceId = params.get("deviceId")?.trim();
  const eventType = params.get("eventType")?.trim();
  const search = params.get("search")?.trim();
  const startDate = params.get("startDate")?.trim();
  const endDate = params.get("endDate")?.trim();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(
    50,
    Math.max(5, Number.parseInt(params.get("pageSize") ?? "15", 10) || 15)
  );

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("device_events")
    .select("*", { count: "exact" })
    .order("occurred_at", { ascending: false })
    .range(from, to);

  if (deviceId) {
    query = query.eq("device_id", deviceId);
  }

  if (eventType && eventType !== "all") {
    query = query.eq("event_type", eventType);
  }

  if (startDate) {
    const startIso = new Date(`${startDate}T00:00:00.000Z`).toISOString();
    query = query.gte("occurred_at", startIso);
  }

  if (endDate) {
    const endIso = new Date(`${endDate}T23:59:59.999Z`).toISOString();
    query = query.lte("occurred_at", endIso);
  }

  if (search) {
    query = query.ilike("message", `%${search}%`);
  }

  const { data, error, count } = await query;

  if (error) {
    return NextResponse.json(
      { error: `Gagal memuat riwayat aktivitas: ${error.message}` },
      { status: 500 }
    );
  }

  const total = count ?? 0;

  return NextResponse.json({
    events: data ?? [],
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}
