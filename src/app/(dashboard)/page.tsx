"use client";

import React from "react";
import Link from "next/link";
import {
  AlertOctagon,
  ArrowUpRight,
  Clock,
  Cpu,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import {
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_WARNING_DISTANCE_CM,
  evaluateObstacleLevel,
  getObstacleLevelMeta,
  getSensorStatusMeta,
  getWifiStatusMeta,
  isSensorReadingValid,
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
import { DistanceChart } from "@/components/charts/DistanceChart";
import { DistanceVisualGauge } from "@/components/charts/DistanceVisualGauge";
import { RecentActivityList } from "@/components/events/RecentActivityList";

export default function DashboardHomePage() {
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

  if (!supabaseConfigured && !demoMode) {
    return <SupabaseSetupState onEnableDemo={() => setDemoMode(true)} />;
  }

  if (loading) {
    return <LoadingState message="Memuat ringkasan monitoring Smart Blind Stick..." />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => void refreshAll()} />;
  }

  if (!selectedDevice) {
    return <EmptyDeviceState onRegister={openRegisterModal} />;
  }

  const settings = selectedDevice.device_settings;
  const warningDist = settings?.warning_distance_cm ?? DEFAULT_WARNING_DISTANCE_CM;
  const dangerDist = settings?.danger_distance_cm ?? DEFAULT_DANGER_DISTANCE_CM;
  const timeoutSec =
    settings?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;

  const sensorValid = isSensorReadingValid(
    selectedDevice.last_distance_cm,
    selectedDevice.last_sensor_status
  );
  const obstacleLevel = evaluateObstacleLevel(
    selectedDevice.last_distance_cm,
    selectedDevice.last_sensor_status,
    warningDist,
    dangerDist
  );
  const obstacleMeta = getObstacleLevelMeta(obstacleLevel);
  const sensorMeta = getSensorStatusMeta(selectedDevice.last_sensor_status);
  const wifiMeta = getWifiStatusMeta(selectedDevice.wifi_status, selectedDeviceOnline);

  const ObstacleIcon =
    obstacleLevel === "danger"
      ? AlertOctagon
      : obstacleLevel === "warning"
      ? ShieldAlert
      : ShieldCheck;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Banner Offline */}
      {!selectedDeviceOnline && (
        <OfflineBanner
          deviceName={selectedDevice.name}
          deviceCode={selectedDevice.device_code}
          lastSeenAt={selectedDevice.last_seen_at}
          timeoutSeconds={timeoutSec}
          nowMs={nowMs}
        />
      )}

      {/* Hero Status Banner + Visual Proximity Gauge */}
      <section
        className={cn(
          "overflow-hidden rounded-2xl border bg-white shadow-xs transition-colors",
          selectedDeviceOnline && obstacleLevel === "danger"
            ? "border-red-300 ring-2 ring-red-500/15"
            : selectedDeviceOnline && obstacleLevel === "warning"
            ? "border-amber-300"
            : "border-slate-200"
        )}
      >
        {/* Top Navy Strip */}
        <div
          className={cn(
            "px-4 py-4 text-white sm:px-6 sm:py-5",
            selectedDeviceOnline && obstacleLevel === "danger"
              ? "bg-gradient-to-r from-red-700 to-red-600"
              : "bg-gradient-to-r from-[#0b1f3a] via-[#112d52] to-[#0b1f3a]"
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-lg font-bold tracking-tight sm:text-2xl">
                  {selectedDevice.name}
                </h1>
                <code className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[11px] text-cyan-200">
                  {selectedDevice.device_code}
                </code>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-200/90">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-cyan-300" />
                  Diperbarui {formatRelativeTime(selectedDevice.last_seen_at, nowMs)}
                </span>
                <span className="hidden sm:inline">·</span>
                <span className="tabular-nums text-slate-300">
                  {formatDateTime(selectedDevice.last_seen_at)}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
                  selectedDeviceOnline
                    ? "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40"
                    : "bg-white/10 text-slate-200 ring-1 ring-white/20"
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    selectedDeviceOnline ? "bg-emerald-400" : "bg-slate-400"
                  )}
                />
                {selectedDeviceOnline ? "ESP32 Online" : "ESP32 Offline"}
              </span>

              {selectedDeviceOnline && selectedDevice.last_buzzer_active && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/25 px-3 py-1 text-xs font-semibold text-white ring-1 ring-red-300/50">
                  <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                  Buzzer Aktif
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Visual Proximity Gauge di bawah strip */}
        <div className="px-4 py-4 sm:px-6 sm:py-5">
          <DistanceVisualGauge
            distanceCm={selectedDevice.last_distance_cm}
            sensorStatus={selectedDevice.last_sensor_status}
            warningDistanceCm={warningDist}
            dangerDistanceCm={dangerDist}
          />
        </div>
      </section>

      {/* 4 Card Statistik Interaktif: 2 kolom di HP, 4 kolom di desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {/* 1. Status ESP32 */}
        <Link
          href="/device"
          className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md sm:p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              ESP32
            </span>
            <div
              className={cn(
                "rounded-xl p-2 transition",
                selectedDeviceOnline
                  ? "bg-emerald-50 text-emerald-600"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              {selectedDeviceOnline ? (
                <Wifi className="h-4 w-4" />
              ) : (
                <WifiOff className="h-4 w-4" />
              )}
            </div>
          </div>

          <p className="mt-2.5 text-lg font-bold text-slate-900 sm:text-2xl">
            {selectedDeviceOnline ? "Online" : "Offline"}
          </p>

          <div className="mt-2 flex items-center justify-between gap-1">
            <StatusBadge
              label={wifiMeta.label}
              className={cn(wifiMeta.badgeClass, "max-w-full truncate text-[10px] sm:text-xs")}
            />
            <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-cyan-600 sm:block" />
          </div>
        </Link>

        {/* 2. Jarak HC-SR04 */}
        <Link
          href="/sensor"
          className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md sm:p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              HC-SR04
            </span>
            <div className="rounded-xl bg-cyan-50 p-2 text-cyan-700">
              <Radar className="h-4 w-4" />
            </div>
          </div>

          <div className="mt-2.5">
            {sensorValid ? (
              <p className="font-mono text-lg font-bold text-slate-900 tabular-nums sm:text-2xl">
                {formatDistance(selectedDevice.last_distance_cm)}
              </p>
            ) : (
              <p className="text-sm font-bold text-slate-500 sm:text-base">
                Tidak Tersedia
              </p>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between gap-1">
            <StatusBadge
              label={sensorMeta.label}
              className={cn(sensorMeta.badgeClass, "max-w-full truncate text-[10px] sm:text-xs")}
            />
            <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-cyan-600 sm:block" />
          </div>
        </Link>

        {/* 3. Kondisi Halangan */}
        <Link
          href="/sensor"
          className={cn(
            "group rounded-2xl border bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md sm:p-5",
            obstacleMeta.borderClass
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              Halangan
            </span>
            <div
              className={cn(
                "rounded-xl p-2",
                obstacleLevel === "danger"
                  ? "bg-red-50 text-red-600"
                  : obstacleLevel === "warning"
                  ? "bg-amber-50 text-amber-600"
                  : obstacleLevel === "safe"
                  ? "bg-emerald-50 text-emerald-600"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              <ObstacleIcon className="h-4 w-4" />
            </div>
          </div>

          <p className="mt-2.5 text-lg font-bold text-slate-900 sm:text-2xl">
            {obstacleMeta.label}
          </p>

          <div className="mt-2 flex items-center justify-between gap-1">
            <StatusBadge
              label={
                obstacleLevel === "danger"
                  ? `≤ ${dangerDist} cm`
                  : obstacleLevel === "warning"
                  ? `≤ ${warningDist} cm`
                  : obstacleLevel === "safe"
                  ? `> ${warningDist} cm`
                  : "Menunggu"
              }
              className={cn(obstacleMeta.badgeClass, "text-[10px] sm:text-xs")}
              dotClassName={obstacleMeta.dotClass}
            />
            <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-cyan-600 sm:block" />
          </div>
        </Link>

        {/* 4. Status Buzzer */}
        <Link
          href="/buzzer"
          className={cn(
            "group rounded-2xl border bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md sm:p-5",
            selectedDeviceOnline && selectedDevice.last_buzzer_active
              ? "border-red-300"
              : "border-slate-200 hover:border-cyan-300"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              Buzzer
            </span>
            <div
              className={cn(
                "rounded-xl p-2",
                selectedDeviceOnline && selectedDevice.last_buzzer_active
                  ? "bg-red-50 text-red-600"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              {selectedDeviceOnline && selectedDevice.last_buzzer_active ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </div>
          </div>

          <p className="mt-2.5 text-lg font-bold text-slate-900 sm:text-2xl">
            {!selectedDeviceOnline
              ? "Offline"
              : selectedDevice.last_buzzer_active
              ? "Aktif"
              : "Siaga"}
          </p>

          <div className="mt-2 flex items-center justify-between gap-1">
            <StatusBadge
              label={
                !selectedDeviceOnline
                  ? `Terakhir: ${selectedDevice.last_buzzer_active ? "Aktif" : "Siaga"}`
                  : selectedDevice.last_buzzer_active
                  ? "Berbunyi"
                  : "Lokal ESP32"
              }
              className={cn(
                !selectedDeviceOnline
                  ? "bg-slate-100 text-slate-600 border-slate-200"
                  : selectedDevice.last_buzzer_active
                  ? "bg-red-50 text-red-700 border-red-200"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200",
                "text-[10px] sm:text-xs"
              )}
            />
            <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-cyan-600 sm:block" />
          </div>
        </Link>
      </div>

      {/* Grafik Perubahan Jarak + Riwayat Aktivitas Terbaru */}
      <div className="grid grid-cols-1 gap-5 sm:gap-6 xl:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 xl:col-span-2">
          <div className="mb-4 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Grafik Perubahan Jarak Halangan
              </h2>
              <p className="text-xs text-slate-500">
                Data sensor ultrasonik HC-SR04 secara real-time (cm)
              </p>
            </div>
            <Link
              href="/sensor"
              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-700 transition hover:text-[#0b1f3a]"
            >
              Buka detail sensor
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <DistanceChart
            readings={readings}
            warningDistanceCm={warningDist}
            dangerDistanceCm={dangerDist}
            height={280}
          />
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Riwayat Terbaru
              </h2>
              <p className="text-xs text-slate-500">
                Deteksi halangan, buzzer, & koneksi
              </p>
            </div>
            <Cpu className="h-4 w-4 text-slate-400" />
          </div>

          <RecentActivityList events={recentEvents} limit={6} showViewAll />
        </section>
      </div>
    </div>
  );
}
