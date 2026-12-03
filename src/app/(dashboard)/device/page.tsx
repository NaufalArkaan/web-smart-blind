"use client";

import React, { useState } from "react";
import {
  Check,
  Clock,
  Copy,
  Cpu,
  Plus,
  Radar,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import { useToast } from "@/components/ui/ToastProvider";
import {
  computeDeviceOnline,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  getSensorStatusMeta,
  getWifiStatusMeta,
  HARDWARE_SPECIFICATIONS,
} from "@/lib/iot/domain";
import { cn, formatDateTime, formatRelativeTime } from "@/lib/utils";
import {
  EmptyDeviceState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  StatusBadge,
  SupabaseSetupState,
} from "@/components/ui/States";

export default function DeviceMonitoringPage() {
  const {
    supabaseConfigured,
    demoMode,
    setDemoMode,
    loading,
    error,
    devices,
    selectedDevice,
    selectedDeviceOnline,
    nowMs,
    selectDevice,
    refreshAll,
    openRegisterModal,
  } = useMonitoring();
  const { showToast } = useToast();

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!supabaseConfigured && !demoMode) {
    return <SupabaseSetupState onEnableDemo={() => setDemoMode(true)} />;
  }
  if (loading) return <LoadingState message="Memuat monitoring perangkat ESP32..." />;
  if (error) return <ErrorState message={error} onRetry={() => void refreshAll()} />;
  if (!selectedDevice) return <EmptyDeviceState onRegister={openRegisterModal} />;

  const settings = selectedDevice.device_settings;
  const timeoutSec =
    settings?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;
  const wifiMeta = getWifiStatusMeta(
    selectedDevice.wifi_status,
    selectedDeviceOnline
  );
  const sensorMeta = getSensorStatusMeta(selectedDevice.last_sensor_status);

  const appUrl =
    (typeof window !== "undefined" && window.location.origin) ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "http://localhost:3000";

  const copyText = async (id: string, label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(id);
    showToast({
      title: "Endpoint disalin",
      description: label,
      variant: "success",
    });
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Monitoring Perangkat ESP32
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Status koneksi Wi-Fi, heartbeat, kondisi komponen aktif, dan spesifikasi
            hardware Smart Blind Stick.
          </p>
        </div>

        <button
          type="button"
          onClick={openRegisterModal}
          className="inline-flex items-center justify-center gap-2 self-start rounded-xl bg-[#0b1f3a] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#112d52] active:scale-95"
        >
          <Plus className="h-4 w-4" />
          Tambah Perangkat
        </button>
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

      {/* Status Utama Perangkat: 2 kolom di mobile, 4 kolom di desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              Status ESP32
            </span>
            <Cpu className="h-4 w-4 text-cyan-600" />
          </div>
          <p className="mt-2.5 text-lg font-bold text-slate-900 sm:text-2xl">
            {selectedDeviceOnline ? "Online" : "Offline"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 sm:text-xs">
            Timeout {timeoutSec} detik
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              Koneksi Wi-Fi
            </span>
            {selectedDeviceOnline ? (
              <Wifi className="h-4 w-4 text-emerald-600" />
            ) : (
              <WifiOff className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <div className="mt-2.5">
            <StatusBadge
              label={wifiMeta.label}
              className={cn(wifiMeta.badgeClass, "text-[10px] sm:text-xs")}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-500 sm:text-xs">
            Modul Wi-Fi ESP32
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              HC-SR04
            </span>
            <Radar className="h-4 w-4 text-cyan-600" />
          </div>
          <div className="mt-2.5">
            <StatusBadge
              label={sensorMeta.label}
              className={cn(sensorMeta.badgeClass, "text-[10px] sm:text-xs")}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-500 sm:text-xs">
            Sensor ultrasonik
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">
              Buzzer
            </span>
            {selectedDeviceOnline && selectedDevice.last_buzzer_active ? (
              <Volume2 className="h-4 w-4 text-red-600" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <p className="mt-2.5 text-lg font-bold text-slate-900 sm:text-2xl">
            {!selectedDeviceOnline
              ? "Offline"
              : selectedDevice.last_buzzer_active
              ? "Aktif"
              : "Siaga"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 sm:text-xs">
            {!selectedDeviceOnline
              ? `Terakhir: ${selectedDevice.last_buzzer_active ? "Aktif" : "Siaga"}`
              : "Peringatan lokal (GPIO 17)"}
          </p>
        </div>
      </div>

      {/* Informasi Detail Perangkat & Spesifikasi Hardware */}
      <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Informasi Perangkat Terpilih
          </h2>
          <dl className="mt-4 divide-y divide-slate-100 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-slate-500">Nama Perangkat</dt>
              <dd className="font-semibold text-slate-900">{selectedDevice.name}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-slate-500">Kode Perangkat (device_id)</dt>
              <dd className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-900">
                {selectedDevice.device_code}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-slate-500">Prefix API Key</dt>
              <dd className="font-mono text-xs text-slate-700">
                {selectedDevice.api_key_prefix}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-slate-500">Versi Firmware</dt>
              <dd className="font-mono text-xs text-slate-700">
                {selectedDevice.firmware_version || "Belum dilaporkan oleh ESP32"}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="inline-flex items-center gap-1.5 text-slate-500">
                <Clock className="h-3.5 w-3.5" />
                Komunikasi Terakhir
              </dt>
              <dd className="text-right text-xs text-slate-800">
                <p className="font-medium tabular-nums">
                  {formatDateTime(selectedDevice.last_seen_at)}
                </p>
                <p className="text-slate-500">
                  {formatRelativeTime(selectedDevice.last_seen_at, nowMs)}
                </p>
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-slate-500">Terdaftar Sejak</dt>
              <dd className="text-xs text-slate-700 tabular-nums">
                {formatDateTime(selectedDevice.created_at)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Spesifikasi Hardware Smart Blind Stick
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Komponen aktual yang didukung sistem. Tidak menyertakan GPS, motor
            getar, dioda 1N4007, maupun sensor persentase baterai.
          </p>
          <ul className="mt-4 divide-y divide-slate-100 text-sm">
            {HARDWARE_SPECIFICATIONS.map((item) => (
              <li key={item.component} className="py-2.5">
                <p className="font-semibold text-slate-900">{item.component}</p>
                <p className="text-xs text-slate-500">{item.role}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Endpoint Integrasi ESP32 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Endpoint Integrasi HTTP ESP32
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Gunakan header <code className="font-mono">x-device-key</code> dengan
          Device API Key perangkat ini saat mengirim atau mengambil data.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {[
            {
              id: "telemetry",
              method: "POST",
              label: "Data Sensor HC-SR04 & Buzzer",
              url: `${appUrl}/api/iot/telemetry`,
            },
            {
              id: "heartbeat",
              method: "POST",
              label: "Heartbeat Status Online",
              url: `${appUrl}/api/iot/heartbeat`,
            },
            {
              id: "config",
              method: "GET",
              label: "Ambil Konfigurasi Batas Jarak",
              url: `${appUrl}/api/iot/config?device_id=${encodeURIComponent(selectedDevice.device_code)}`,
            },
            {
              id: "ack",
              method: "POST",
              label: "Konfirmasi Konfigurasi (ACK)",
              url: `${appUrl}/api/iot/config/ack`,
            },
          ].map((ep) => (
            <div
              key={ep.id}
              className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 transition hover:border-cyan-300"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs font-semibold text-slate-800">
                  <span className="mr-1.5 rounded bg-[#0b1f3a] px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                    {ep.method}
                  </span>
                  {ep.label}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(ep.id, ep.label, ep.url)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 active:scale-95"
                >
                  {copiedKey === ep.id ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Salin
                    </>
                  )}
                </button>
              </div>
              <p className="mt-2 truncate font-mono text-xs text-slate-600">
                {ep.url}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Daftar Semua Perangkat Terdaftar */}
      {devices.length > 1 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Perangkat Terdaftar pada Akun Ini
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {devices.map((dev) => {
              const online = computeDeviceOnline(dev, dev.device_settings, nowMs);
              const isSelected = dev.id === selectedDevice.id;
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => selectDevice(dev.id)}
                  className={cn(
                    "rounded-xl border p-4 text-left transition active:scale-[0.99]",
                    isSelected
                      ? "border-cyan-500 bg-cyan-50/40 ring-1 ring-cyan-500/30"
                      : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-semibold text-slate-900">
                      {dev.name}
                    </p>
                    <StatusBadge
                      label={online ? "Online" : "Offline"}
                      className={
                        online
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }
                    />
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {dev.device_code}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
