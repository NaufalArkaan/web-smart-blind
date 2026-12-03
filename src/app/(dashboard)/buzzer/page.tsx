"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Clock,
  Info,
  Radar,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import {
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  getSensorStatusMeta,
} from "@/lib/iot/domain";
import { cn, formatDateTime, formatDistance, formatRelativeTime } from "@/lib/utils";
import {
  EmptyDeviceState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  StatusBadge,
  SupabaseSetupState,
} from "@/components/ui/States";
import { RecentActivityList } from "@/components/events/RecentActivityList";
import type { DeviceEvent, HistoryQueryResponse } from "@/types/database";

export default function BuzzerMonitoringPage() {
  const {
    supabaseConfigured,
    demoMode,
    setDemoMode,
    loading,
    error,
    selectedDevice,
    selectedDeviceOnline,
    readings,
    recentEvents,
    nowMs,
    refreshAll,
    openRegisterModal,
  } = useMonitoring();

  const [remoteBuzzerEvents, setRemoteBuzzerEvents] = useState<DeviceEvent[] | null>(
    null
  );

  const realtimeBuzzerEvents = useMemo(
    () =>
      recentEvents.filter(
        (ev) =>
          ev.event_type === "buzzer_activated" ||
          ev.event_type === "buzzer_deactivated"
      ),
    [recentEvents]
  );

  const latestRealtimeBuzzerId = realtimeBuzzerEvents[0]?.id ?? null;

  // Pada mode Supabase nyata, muat riwayat khusus buzzer dari /api/history agar
  // tidak terpotong oleh batas 30 event global di MonitoringContext.
  useEffect(() => {
    if (demoMode || !supabaseConfigured || !selectedDevice) {
      setRemoteBuzzerEvents(null);
      return;
    }

    let cancelled = false;
    const params = new URLSearchParams({
      deviceId: selectedDevice.id,
      eventType: "buzzer_activated,buzzer_deactivated",
      page: "1",
      pageSize: "20",
    });

    fetch(`/api/history?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<HistoryQueryResponse>) : null))
      .then((json) => {
        if (!cancelled && json?.events) {
          setRemoteBuzzerEvents(json.events);
        }
      })
      .catch(() => null);

    return () => {
      cancelled = true;
    };
  }, [demoMode, supabaseConfigured, selectedDevice?.id, latestRealtimeBuzzerId]);

  const buzzerEvents = useMemo(() => {
    if (demoMode || remoteBuzzerEvents === null) {
      return realtimeBuzzerEvents;
    }
    const merged = new Map<number, DeviceEvent>();
    for (const ev of realtimeBuzzerEvents) merged.set(ev.id, ev);
    for (const ev of remoteBuzzerEvents) {
      if (!merged.has(ev.id)) merged.set(ev.id, ev);
    }
    return Array.from(merged.values()).sort(
      (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime()
    );
  }, [demoMode, remoteBuzzerEvents, realtimeBuzzerEvents]);

  const lastActivationEvent = useMemo(
    () => buzzerEvents.find((ev) => ev.event_type === "buzzer_activated") ?? null,
    [buzzerEvents]
  );

  const activeReadings = useMemo(
    () => [...readings].reverse().filter((r) => r.buzzer_active).slice(0, 10),
    [readings]
  );

  if (!supabaseConfigured && !demoMode) {
    return <SupabaseSetupState onEnableDemo={() => setDemoMode(true)} />;
  }
  if (loading) return <LoadingState message="Memuat monitoring buzzer..." />;
  if (error) return <ErrorState message={error} onRetry={() => void refreshAll()} />;
  if (!selectedDevice) return <EmptyDeviceState onRegister={openRegisterModal} />;

  const timeoutSec =
    selectedDevice.device_settings?.heartbeat_timeout_seconds ??
    DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;
  const buzzerReportedActive = selectedDevice.last_buzzer_active;
  const buzzerActiveLive = selectedDeviceOnline && buzzerReportedActive;
  const sensorMeta = getSensorStatusMeta(selectedDevice.last_sensor_status);

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Monitoring Buzzer Peringatan
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Pemantauan status peringatan suara dan riwayat aktivasi buzzer yang
          dikirimkan oleh ESP32.
        </p>
      </div>

      {!selectedDeviceOnline && (
        <OfflineBanner
          deviceName={selectedDevice.name}
          deviceCode={selectedDevice.device_code}
          lastSeenAt={selectedDevice.last_seen_at}
          timeoutSeconds={timeoutSec}
          nowMs={nowMs}
        />
      )}

      {/* Hero Status Buzzer Visual */}
      <section
        className={cn(
          "rounded-2xl border p-5 shadow-xs transition-colors sm:p-6",
          buzzerActiveLive
            ? "border-red-300 bg-gradient-to-r from-red-50 via-white to-white"
            : "border-slate-200 bg-white"
        )}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
              {buzzerActiveLive && (
                <span className="absolute inset-0 animate-ping rounded-2xl bg-red-400/35" />
              )}
              <div
                className={cn(
                  "relative flex h-14 w-14 items-center justify-center rounded-2xl",
                  !selectedDeviceOnline
                    ? "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
                    : buzzerActiveLive
                    ? "bg-red-600 text-white shadow-md shadow-red-600/25"
                    : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                )}
              >
                {buzzerActiveLive ? (
                  <Volume2 className="h-7 w-7" />
                ) : (
                  <VolumeX className="h-7 w-7" />
                )}
              </div>
            </div>

            <div>
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Status Aktuator Buzzer
              </span>
              <h2 className="mt-0.5 text-2xl font-bold text-slate-900">
                {!selectedDeviceOnline
                  ? `Offline (Terakhir: ${buzzerReportedActive ? "Aktif" : "Siaga"})`
                  : buzzerActiveLive
                  ? "Aktif (Berbunyi)"
                  : "Tidak Aktif (Siaga)"}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Terakhir diperbarui{" "}
                {formatRelativeTime(selectedDevice.last_seen_at, nowMs)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center sm:gap-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5">
              <p className="text-[11px] font-medium text-slate-500">
                Jarak Saat Aktif
              </p>
              <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                {buzzerActiveLive
                  ? formatDistance(selectedDevice.last_distance_cm)
                  : lastActivationEvent?.distance_cm !== null &&
                    lastActivationEvent?.distance_cm !== undefined
                  ? formatDistance(lastActivationEvent.distance_cm)
                  : "Belum ada"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5">
              <p className="text-[11px] font-medium text-slate-500">
                Status HC-SR04
              </p>
              <div className="mt-1">
                <StatusBadge
                  label={sensorMeta.label}
                  className={sensorMeta.badgeClass}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-cyan-950">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700" />
            <p>
              <strong>Kendali Lokal ESP32:</strong> Buzzer tetap menyala otomatis
              saat halangan terdeteksi meski koneksi Wi-Fi atau website terputus.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 text-xs text-slate-500">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <span>
              Aktif terakhir:{" "}
              <strong className="text-slate-700">
                {lastActivationEvent
                  ? formatDateTime(lastActivationEvent.occurred_at)
                  : "Belum tercatat"}
              </strong>
            </span>
          </div>
        </div>
      </section>

      {/* Riwayat Peringatan Suara & Data Sensor Saat Buzzer Menyala */}
      <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Riwayat Peringatan Suara
          </h2>
          <p className="mb-4 text-xs text-slate-500">
            Catatan perubahan status buzzer aktif dan nonaktif dari perangkat.
          </p>
          <RecentActivityList
            events={buzzerEvents}
            limit={12}
            showViewAll
            emptyMessage="Belum ada riwayat aktivasi buzzer yang tercatat."
          />
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Pembacaan Sensor Ketika Buzzer Menyala
              </h2>
              <p className="text-xs text-slate-500">
                Data HC-SR04 terbaru saat ESP32 melaporkan buzzer aktif.
              </p>
            </div>
            <Radar className="h-4.5 w-4.5 text-cyan-600" />
          </div>

          {activeReadings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center text-sm text-slate-500">
              Belum ada pembacaan sensor dengan kondisi buzzer aktif.
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="space-y-2 sm:hidden">
                {activeReadings.map((r) => {
                  const sns = getSensorStatusMeta(r.sensor_status);
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-xl border border-red-100 bg-red-50/40 px-3.5 py-2.5"
                    >
                      <div>
                        <p className="font-mono text-sm font-bold text-red-700 tabular-nums">
                          {formatDistance(r.distance_cm)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatDateTime(r.recorded_at)}
                        </p>
                      </div>
                      <StatusBadge label={sns.label} className={sns.badgeClass} />
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                      <th className="py-2 pr-3">Waktu</th>
                      <th className="py-2 pr-3">Jarak</th>
                      <th className="py-2">Status Sensor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeReadings.map((r) => {
                      const sns = getSensorStatusMeta(r.sensor_status);
                      return (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pr-3 text-xs text-slate-600 tabular-nums">
                            {formatDateTime(r.recorded_at)}
                          </td>
                          <td className="py-2.5 pr-3 font-mono font-semibold text-red-700 tabular-nums">
                            {formatDistance(r.distance_cm)}
                          </td>
                          <td className="py-2.5">
                            <StatusBadge
                              label={sns.label}
                              className={sns.badgeClass}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
