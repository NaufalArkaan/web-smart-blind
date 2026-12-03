import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { uuidSchema } from "@/lib/iot/validation";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function parseDateBoundary(
  isoParam: string | null,
  dateOnlyParam: string | null,
  isEndOfDay: boolean
): { iso: string | null; invalid: boolean } {
  if (isoParam) {
    const dt = new Date(isoParam);
    if (Number.isNaN(dt.getTime())) {
      return { iso: null, invalid: true };
    }
    return { iso: dt.toISOString(), invalid: false };
  }

  if (dateOnlyParam) {
    if (!DATE_ONLY_REGEX.test(dateOnlyParam)) {
      return { iso: null, invalid: true };
    }
    const suffix = isEndOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
    const dt = new Date(`${dateOnlyParam}${suffix}`);
    if (Number.isNaN(dt.getTime())) {
      return { iso: null, invalid: true };
    }
    return { iso: dt.toISOString(), invalid: false };
  }

  return { iso: null, invalid: false };
}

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
  const startDate = params.get("startDate")?.trim() || null;
  const endDate = params.get("endDate")?.trim() || null;
  const startIsoParam = params.get("startIso")?.trim() || null;
  const endIsoParam = params.get("endIso")?.trim() || null;

  if (deviceId && !uuidSchema.safeParse(deviceId).success) {
    return NextResponse.json(
      { error: "Format deviceId tidak valid." },
      { status: 400 }
    );
  }

  const startBoundary = parseDateBoundary(startIsoParam, startDate, false);
  const endBoundary = parseDateBoundary(endIsoParam, endDate, true);

  if (startBoundary.invalid || endBoundary.invalid) {
    return NextResponse.json(
      { error: "Format tanggal filter tidak valid (gunakan YYYY-MM-DD atau ISO-8601)." },
      { status: 400 }
    );
  }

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
    const types = eventType
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    if (types.length === 1) {
      query = query.eq("event_type", types[0]);
    } else if (types.length > 1) {
      query = query.in("event_type", types);
    }
  }

  if (startBoundary.iso) {
    query = query.gte("occurred_at", startBoundary.iso);
  }

  if (endBoundary.iso) {
    query = query.lte("occurred_at", endBoundary.iso);
  }

  if (search) {
    const escaped = search.replace(/[%_]/g, "\\$&");
    query = query.ilike("message", `%${escaped}%`);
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
