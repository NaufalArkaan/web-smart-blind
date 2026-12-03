"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  History,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import { getEventTypeLabel } from "@/lib/iot/domain";
import { cn, formatDateTime, formatDistance } from "@/lib/utils";
import {
  EmptyDeviceState,
  ErrorState,
  LoadingState,
  StatusBadge,
  SupabaseSetupState,
} from "@/components/ui/States";
import type { DeviceEvent, EventType, HistoryQueryResponse } from "@/types/database";

const EVENT_FILTER_OPTIONS: Array<{ value: "all" | EventType; label: string }> = [
  { value: "all", label: "Semua Aktivitas" },
  { value: "obstacle_danger", label: "Bahaya Halangan Dekat" },
  { value: "obstacle_warning", label: "Peringatan Halangan" },
  { value: "buzzer_activated", label: "Buzzer Aktif" },
  { value: "buzzer_deactivated", label: "Buzzer Nonaktif" },
  { value: "device_online", label: "ESP32 Online" },
  { value: "device_offline", label: "ESP32 Offline" },
  { value: "sensor_unavailable", label: "Sensor Tidak Tersedia" },
  { value: "sensor_recovered", label: "Sensor Pulih" },
  { value: "config_updated", label: "Konfigurasi Diubah" },
  { value: "config_synced", label: "Konfigurasi Diterima ESP32" },
  { value: "config_sync_failed", label: "Sinkronisasi Konfigurasi Gagal" },
];

const QUICK_CHIPS: Array<{ value: "all" | EventType; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "obstacle_danger", label: "Bahaya" },
  { value: "obstacle_warning", label: "Waspada" },
  { value: "buzzer_activated", label: "Buzzer Aktif" },
  { value: "device_offline", label: "Offline" },
  { value: "device_online", label: "Online" },
];

const SEVERITY_BADGE: Record<DeviceEvent["severity"], string> = {
  normal: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  danger: "bg-red-50 text-red-700 border-red-200",
  info: "bg-cyan-50 text-cyan-800 border-cyan-200",
};

const SEVERITY_BORDER: Record<DeviceEvent["severity"], string> = {
  normal: "border-l-emerald-500",
  warning: "border-l-amber-500",
  danger: "border-l-red-500",
  info: "border-l-cyan-500",
};

export default function ActivityHistoryPage() {
  const {
    supabaseConfigured,
    demoMode,
    setDemoMode,
    loading: contextLoading,
    error: contextError,
    selectedDevice,
    recentEvents,
    allEvents,
    refreshAll,
    openRegisterModal,
  } = useMonitoring();

  const [eventType, setEventType] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [page, setPage] = useState(1);
  const [showAdvancedMobile, setShowAdvancedMobile] = useState(false);

  const [data, setData] = useState<HistoryQueryResponse | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const lastSeenRealtimeIdRef = useRef<number | undefined>(undefined);
  const selectedDeviceId = selectedDevice?.id ?? null;

  // Reset pagination ke halaman 1 saat pengguna mengganti perangkat
  useEffect(() => {
    setPage(1);
    lastSeenRealtimeIdRef.current = undefined;
  }, [selectedDeviceId]);

  const fetchHistory = useCallback(async () => {
    if (!selectedDevice) return;

    // Gunakan batas tanggal berdasarkan zona waktu lokal browser (mis. WIB UTC+7)
    const localStartIso = startDate
      ? new Date(`${startDate}T00:00:00`).toISOString()
      : null;
    const localEndIso = endDate
      ? new Date(`${endDate}T23:59:59.999`).toISOString()
      : null;

    if (demoMode) {
      const pageSize = 15;
      const filtered = allEvents.filter((ev) => {
        if (eventType !== "all" && ev.event_type !== eventType) return false;
        if (
          appliedSearch &&
          !ev.message.toLowerCase().includes(appliedSearch.toLowerCase())
        ) {
          return false;
        }
        const evTime = new Date(ev.occurred_at).getTime();
        if (localStartIso) {
          if (evTime < new Date(localStartIso).getTime()) return false;
        }
        if (localEndIso) {
          if (evTime > new Date(localEndIso).getTime()) return false;
        }
        return true;
      });

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const startIdx = (safePage - 1) * pageSize;

      setData({
        events: filtered.slice(startIdx, startIdx + pageSize),
        total,
        page: safePage,
        pageSize,
        totalPages,
      });
      setFetchError(null);
      return;
    }

    if (!supabaseConfigured) return;
    setFetching(true);
    setFetchError(null);

    try {
      const params = new URLSearchParams({
        deviceId: selectedDevice.id,
        page: String(page),
        pageSize: "15",
      });
      if (eventType !== "all") params.set("eventType", eventType);
      if (appliedSearch) params.set("search", appliedSearch);
      if (localStartIso) params.set("startIso", localStartIso);
      if (localEndIso) params.set("endIso", localEndIso);

      const res = await fetch(`/api/history?${params.toString()}`, {
        cache: "no-store",
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Gagal memuat riwayat aktivitas.");
      }

      const json = (await res.json()) as HistoryQueryResponse;
      setData(json);
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : "Gagal memuat riwayat aktivitas."
      );
    } finally {
      setFetching(false);
    }
  }, [
    supabaseConfigured,
    demoMode,
    allEvents,
    selectedDevice,
    page,
    eventType,
    appliedSearch,
    startDate,
    endDate,
  ]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  const latestRealtimeEventId = recentEvents[0]?.id;
  useEffect(() => {
    if (latestRealtimeEventId === undefined) return;
    if (lastSeenRealtimeIdRef.current === undefined) {
      // Hindari double fetch pada render pertama
      lastSeenRealtimeIdRef.current = latestRealtimeEventId;
      return;
    }
    if (latestRealtimeEventId !== lastSeenRealtimeIdRef.current) {
      lastSeenRealtimeIdRef.current = latestRealtimeEventId;
      if (page === 1) {
        void fetchHistory();
      }
    }
  }, [latestRealtimeEventId, page, fetchHistory]);

  if (!supabaseConfigured && !demoMode) {
    return <SupabaseSetupState onEnableDemo={() => setDemoMode(true)} />;
  }
  if (contextLoading) return <LoadingState message="Memuat riwayat aktivitas..." />;
  if (contextError) {
    return <ErrorState message={contextError} onRetry={() => void refreshAll()} />;
  }
  if (!selectedDevice) return <EmptyDeviceState onRegister={openRegisterModal} />;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(search.trim());
  };

  const handleResetFilters = () => {
    setEventType("all");
    setSearch("");
    setAppliedSearch("");
    setStartDate("");
    setEndDate("");
    setPage(1);
  };

  const hasActiveFilters =
    eventType !== "all" || Boolean(appliedSearch || startDate || endDate);

  const events = data?.events ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Riwayat Aktivitas Perangkat
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Log kronologis deteksi halangan, jarak sensor HC-SR04, status buzzer,
          serta perubahan koneksi ESP32.
        </p>
      </div>

      {/* Quick Filter Chips (horizontal scroll nyaman di HP) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {QUICK_CHIPS.map((chip) => {
          const active = eventType === chip.value;
          return (
            <button
              key={chip.value}
              type="button"
              onClick={() => {
                setEventType(chip.value);
                setPage(1);
              }}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95",
                active
                  ? "border-[#0b1f3a] bg-[#0b1f3a] text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-600 hover:border-cyan-400 hover:text-slate-900"
              )}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Filter & Pencarian */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <form onSubmit={handleSearchSubmit} className="space-y-3">
          {/* Baris utama: Pencarian + tombol filter lanjutan di mobile */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="history-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari pesan kejadian (mis. jarak, buzzer, offline)..."
                className="w-full rounded-xl border border-slate-300 py-2.5 pr-3 pl-9 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAdvancedMobile((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition md:hidden",
                showAdvancedMobile
                  ? "border-cyan-400 bg-cyan-50 text-cyan-900"
                  : "border-slate-300 bg-white text-slate-700"
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filter
            </button>

            <button
              type="submit"
              className="hidden items-center gap-1.5 rounded-xl bg-[#0b1f3a] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#112d52] md:inline-flex"
            >
              <Filter className="h-4 w-4" />
              Terapkan
            </button>
          </div>

          {/* Filter Lanjutan: selalu tampil di tablet/desktop, collapsible di mobile */}
          <div
            className={cn(
              "grid-cols-1 gap-3 md:grid md:grid-cols-3",
              showAdvancedMobile ? "grid pt-1" : "hidden"
            )}
          >
            <div>
              <label
                htmlFor="history-type"
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                Jenis Kejadian
              </label>
              <select
                id="history-type"
                value={eventType}
                onChange={(e) => {
                  setEventType(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none"
              >
                {EVENT_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="history-start"
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                Dari Tanggal
              </label>
              <input
                id="history-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="history-end"
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                Sampai Tanggal
              </label>
              <input
                id="history-end"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 md:hidden">
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[#0b1f3a] py-2 text-xs font-semibold text-white"
              >
                Terapkan Filter
              </button>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {hasActiveFilters && (
            <div className="hidden justify-end md:flex">
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-900"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset semua filter
              </button>
            </div>
          )}
        </form>
      </section>

      {fetchError && (
        <ErrorState message={fetchError} onRetry={() => void fetchHistory()} />
      )}

      {/* Daftar Riwayat: Card Timeline di Mobile, Tabel di Tablet/Desktop */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5">
          <p className="text-sm font-semibold text-slate-900 tabular-nums">
            Total {total} kejadian tercatat
          </p>
          {fetching && (
            <span className="text-xs text-cyan-700">Memperbarui data...</span>
          )}
        </div>

        {events.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <History className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              Tidak ada aktivitas yang cocok dengan filter
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Riwayat akan terisi otomatis saat ESP32 mengirim deteksi halangan,
              perubahan buzzer, atau status koneksi.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card Timeline */}
            <div className="space-y-3 p-3.5 md:hidden">
              {events.map((ev) => (
                <article
                  key={ev.id}
                  className={cn(
                    "rounded-xl border border-slate-200 border-l-4 bg-white p-3.5 shadow-2xs",
                    SEVERITY_BORDER[ev.severity] ?? "border-l-slate-300"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge
                      label={getEventTypeLabel(ev.event_type)}
                      className={
                        SEVERITY_BADGE[ev.severity] ??
                        "bg-slate-100 text-slate-700 border-slate-200"
                      }
                    />
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {formatDateTime(ev.occurred_at)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-800">
                    {ev.message}
                  </p>
                  {(ev.distance_cm !== null || ev.buzzer_active !== null) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-xs">
                      {ev.distance_cm !== null && (
                        <span className="font-mono font-semibold text-slate-800 tabular-nums">
                          Jarak: {formatDistance(ev.distance_cm)}
                        </span>
                      )}
                      {ev.buzzer_active !== null && (
                        <span
                          className={cn(
                            "font-medium",
                            ev.buzzer_active ? "text-red-700" : "text-slate-600"
                          )}
                        >
                          Buzzer: {ev.buzzer_active ? "Aktif" : "Tidak Aktif"}
                        </span>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                    <th className="px-5 py-3">Waktu Kejadian</th>
                    <th className="px-4 py-3">Jenis Aktivitas</th>
                    <th className="px-4 py-3">Keterangan</th>
                    <th className="px-4 py-3">Jarak</th>
                    <th className="px-4 py-3">Buzzer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {events.map((ev) => (
                    <tr key={ev.id} className="transition hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-5 py-3 text-xs text-slate-600 tabular-nums">
                        {formatDateTime(ev.occurred_at)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusBadge
                          label={getEventTypeLabel(ev.event_type)}
                          className={
                            SEVERITY_BADGE[ev.severity] ??
                            "bg-slate-100 text-slate-700 border-slate-200"
                          }
                        />
                      </td>
                      <td className="max-w-md px-4 py-3 text-sm text-slate-800">
                        {ev.message}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                        {ev.distance_cm !== null
                          ? formatDistance(ev.distance_cm)
                          : "-"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs">
                        {ev.buzzer_active === null ? (
                          <span className="text-slate-400">-</span>
                        ) : (
                          <span
                            className={cn(
                              "font-medium",
                              ev.buzzer_active ? "text-red-700" : "text-slate-600"
                            )}
                          >
                            {ev.buzzer_active ? "Aktif" : "Tidak Aktif"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Pagination */}
        {total > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200 px-4 py-3.5 sm:flex-row sm:px-5">
            <p className="text-xs text-slate-500 tabular-nums">
              Halaman <span className="font-semibold text-slate-800">{page}</span>{" "}
              dari <span className="font-semibold text-slate-800">{totalPages}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || fetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page >= totalPages || fetching}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Berikutnya
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
