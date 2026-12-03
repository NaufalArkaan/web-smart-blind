"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Cpu,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  User,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import { useToast } from "@/components/ui/ToastProvider";
import {
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_TELEMETRY_INTERVAL_MS,
  DEFAULT_WARNING_DISTANCE_CM,
  getSyncStatusMeta,
} from "@/lib/iot/domain";
import { cn, formatDateTime } from "@/lib/utils";
import {
  EmptyDeviceState,
  ErrorState,
  LoadingState,
  StatusBadge,
  SupabaseSetupState,
} from "@/components/ui/States";

interface HealthStatus {
  supabasePublicConfigured: boolean;
  supabaseAdminConfigured: boolean;
}

type SettingsTab = "thresholds" | "device" | "profile" | "status";

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "thresholds", label: "Batas Jarak & Koneksi", icon: Sliders },
  { id: "device", label: "Perangkat & API Key", icon: Cpu },
  { id: "profile", label: "Profil Pendamping", icon: User },
  { id: "status", label: "Status Konfigurasi", icon: ShieldCheck },
];

export default function SettingsPage() {
  const {
    supabaseConfigured,
    demoMode,
    setDemoMode,
    demoUpdateProfile,
    demoUpdateDeviceName,
    demoUpdateSettings,
    demoRotateDeviceKey,
    demoDeleteDevice,
    loading,
    error,
    profile,
    selectedDevice,
    refreshAll,
    refreshProfile,
    openRegisterModal,
  } = useMonitoring();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTab>("thresholds");

  // State profil pendamping
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // State nama perangkat
  const [deviceName, setDeviceName] = useState("");
  const [savingDevice, setSavingDevice] = useState(false);

  // State pengaturan batas jarak & komunikasi
  const [warningDist, setWarningDist] = useState(String(DEFAULT_WARNING_DISTANCE_CM));
  const [dangerDist, setDangerDist] = useState(String(DEFAULT_DANGER_DISTANCE_CM));
  const [telemetryMs, setTelemetryMs] = useState(String(DEFAULT_TELEMETRY_INTERVAL_MS));
  const [timeoutSec, setTimeoutSec] = useState(
    String(DEFAULT_HEARTBEAT_TIMEOUT_SECONDS)
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // State rotasi API key & hapus perangkat
  const [rotatingKey, setRotatingKey] = useState(false);
  const [rotatedKey, setRotatedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // State health server
  const [health, setHealth] = useState<HealthStatus | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name ?? "");
      setPhone(profile.phone ?? "");
    }
  }, [profile]);

  const selectedDeviceId = selectedDevice?.id ?? null;
  const selectedDeviceName = selectedDevice?.name ?? "";
  const settingsObj = selectedDevice?.device_settings ?? null;
  const settingsVersion = settingsObj?.config_version ?? 0;
  const settingsWarning = settingsObj?.warning_distance_cm ?? DEFAULT_WARNING_DISTANCE_CM;
  const settingsDanger = settingsObj?.danger_distance_cm ?? DEFAULT_DANGER_DISTANCE_CM;
  const settingsInterval =
    settingsObj?.telemetry_interval_ms ?? DEFAULT_TELEMETRY_INTERVAL_MS;
  const settingsTimeout =
    settingsObj?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;

  // Reset state spesifik perangkat (rotatedKey, confirmDelete) HANYA saat ganti perangkat,
  // bukan setiap kali telemetri Realtime memperbarui selectedDevice.
  useEffect(() => {
    setRotatedKey(null);
    setConfirmDelete(false);
    setSettingsError(null);
  }, [selectedDeviceId]);

  useEffect(() => {
    if (selectedDeviceId) {
      setDeviceName(selectedDeviceName);
    }
  }, [selectedDeviceId, selectedDeviceName]);

  useEffect(() => {
    if (selectedDeviceId) {
      setWarningDist(String(settingsWarning));
      setDangerDist(String(settingsDanger));
      setTelemetryMs(String(settingsInterval));
      setTimeoutSec(String(settingsTimeout));
    }
  }, [
    selectedDeviceId,
    settingsVersion,
    settingsWarning,
    settingsDanger,
    settingsInterval,
    settingsTimeout,
  ]);

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((res) => res.json())
      .then((json: HealthStatus) => setHealth(json))
      .catch(() => null);
  }, []);

  if (!supabaseConfigured && !demoMode) {
    return <SupabaseSetupState onEnableDemo={() => setDemoMode(true)} />;
  }
  if (loading) return <LoadingState message="Memuat pengaturan perangkat & akun..." />;
  if (error) return <ErrorState message={error} onRetry={() => void refreshAll()} />;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (demoMode) {
      demoUpdateProfile(fullName.trim(), phone.trim() || null);
      showToast({
        title: "Profil diperbarui",
        description: "Informasi akun pendamping tersimpan (Mode Simulasi).",
        variant: "success",
      });
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: phone.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        showToast({
          title: "Gagal memperbarui profil",
          description: json.error || "Periksa data yang dimasukkan.",
          variant: "error",
        });
      } else {
        showToast({
          title: "Profil berhasil disimpan",
          variant: "success",
        });
        await refreshProfile();
      }
    } catch {
      showToast({ title: "Gagal terhubung ke server", variant: "error" });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveDeviceName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDevice) return;
    if (demoMode) {
      demoUpdateDeviceName(selectedDevice.id, deviceName.trim());
      showToast({
        title: "Nama perangkat diperbarui",
        description: deviceName.trim(),
        variant: "success",
      });
      return;
    }

    setSavingDevice(true);
    try {
      const res = await fetch(`/api/devices/${selectedDevice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: deviceName.trim() }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        showToast({
          title: "Gagal mengubah nama perangkat",
          description: json.error,
          variant: "error",
        });
      } else {
        showToast({ title: "Nama perangkat diperbarui", variant: "success" });
        await refreshAll();
      }
    } catch {
      showToast({ title: "Gagal terhubung ke server", variant: "error" });
    } finally {
      setSavingDevice(false);
    }
  };

  const handleSaveDeviceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDevice) return;
    setSettingsError(null);

    const w = Number(warningDist);
    const d = Number(dangerDist);
    const interval = Number(telemetryMs);
    const timeout = Number(timeoutSec);

    if (!Number.isInteger(w) || !Number.isInteger(d) || w < 20 || w > 400 || d < 10 || d > 300) {
      setSettingsError(
        "Batas waspada harus 20–400 cm dan batas bahaya harus 10–300 cm (bilangan bulat)."
      );
      return;
    }

    if (d >= w) {
      setSettingsError("Batas bahaya harus lebih kecil daripada batas peringatan.");
      return;
    }

    if (!Number.isInteger(interval) || interval < 500 || interval > 60000) {
      setSettingsError("Interval pengiriman harus antara 500 hingga 60000 ms.");
      return;
    }

    if (!Number.isInteger(timeout) || timeout < 10 || timeout > 300) {
      setSettingsError("Batas timeout offline harus antara 10 hingga 300 detik.");
      return;
    }

    if (demoMode) {
      const msg = demoUpdateSettings({
        device_id: selectedDevice.id,
        warning_distance_cm: w,
        danger_distance_cm: d,
        telemetry_interval_ms: interval,
        heartbeat_timeout_seconds: timeout,
      });
      showToast({
        title: "Pengaturan diperbarui",
        description: msg,
        variant: "info",
      });
      return;
    }

    setSavingSettings(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: selectedDevice.id,
          warning_distance_cm: w,
          danger_distance_cm: d,
          telemetry_interval_ms: interval,
          heartbeat_timeout_seconds: timeout,
        }),
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setSettingsError(json.error || "Gagal menyimpan pengaturan.");
      } else {
        showToast({
          title: "Konfigurasi tersimpan",
          description:
            json.message || "Menunggu konfirmasi sinkronisasi dari ESP32.",
          variant: "success",
        });
        await refreshAll();
      }
    } catch {
      setSettingsError("Gagal terhubung ke server.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRotateKey = async () => {
    if (!selectedDevice) return;
    if (demoMode) {
      setRotatedKey(demoRotateDeviceKey(selectedDevice.id));
      showToast({
        title: "API Key baru dibuat",
        description: "Salin dan perbarui pada firmware ESP32.",
        variant: "warning",
      });
      return;
    }
    setRotatingKey(true);
    setRotatedKey(null);
    try {
      const res = await fetch(`/api/devices/${selectedDevice.id}/rotate-key`, {
        method: "POST",
      });
      const json = (await res.json()) as { api_key?: string; error?: string };
      if (res.ok && json.api_key) {
        setRotatedKey(json.api_key);
        showToast({ title: "API Key baru dibuat", variant: "warning" });
        await refreshAll();
      } else {
        showToast({
          title: "Gagal membuat API Key",
          description: json.error,
          variant: "error",
        });
      }
    } finally {
      setRotatingKey(false);
    }
  };

  const handleDeleteDevice = async () => {
    if (!selectedDevice) return;
    if (demoMode) {
      demoDeleteDevice(selectedDevice.id);
      setConfirmDelete(false);
      showToast({ title: "Perangkat dihapus", variant: "info" });
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`/api/devices/${selectedDevice.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setConfirmDelete(false);
        showToast({ title: "Perangkat dihapus permanen", variant: "info" });
        await refreshAll();
      } else {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        showToast({
          title: "Gagal menghapus perangkat",
          description: errJson.error || "Terjadi kesalahan pada server.",
          variant: "error",
        });
      }
    } catch {
      showToast({
        title: "Gagal terhubung ke server",
        description: "Perangkat belum dihapus.",
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  const syncMeta = getSyncStatusMeta(
    selectedDevice?.device_settings?.sync_status ?? "pending"
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Pengaturan Perangkat & Pengguna
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Kelola batas jarak HC-SR04, autentikasi perangkat ESP32, profil
          pendamping, dan status sinkronisasi sistem.
        </p>
      </div>

      {/* Tab Navigation — scrollable halus di mobile */}
      <div
        role="tablist"
        aria-label="Kategori pengaturan"
        className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm",
                active
                  ? "bg-[#0b1f3a] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "text-cyan-400" : "text-slate-400")} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Batas Jarak & Parameter Koneksi */}
      {activeTab === "thresholds" &&
        (!selectedDevice ? (
          <EmptyDeviceState onRegister={openRegisterModal} />
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Batas Jarak Peringatan & Parameter Komunikasi
                </h2>
                <p className="mt-1 text-xs text-slate-500">{syncMeta.description}</p>
              </div>
              <StatusBadge label={syncMeta.label} className={syncMeta.badgeClass} />
            </div>

            <form onSubmit={handleSaveDeviceSettings} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="set-warning"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Batas Jarak Waspada (cm)
                  </label>
                  <input
                    id="set-warning"
                    type="number"
                    min={20}
                    max={400}
                    required
                    value={warningDist}
                    onChange={(e) => setWarningDist(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-cyan-600 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Rentang 20–400 cm. Peringatan muncul saat objek ≤ batas ini.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="set-danger"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Batas Jarak Bahaya (cm)
                  </label>
                  <input
                    id="set-danger"
                    type="number"
                    min={10}
                    max={300}
                    required
                    value={dangerDist}
                    onChange={(e) => setDangerDist(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-cyan-600 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Harus lebih kecil dari batas waspada (disarankan 40–60 cm).
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="set-interval"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Interval Minimum Pengiriman (ms)
                  </label>
                  <input
                    id="set-interval"
                    type="number"
                    min={500}
                    max={60000}
                    step={500}
                    required
                    value={telemetryMs}
                    onChange={(e) => setTelemetryMs(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-cyan-600 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Mencegah beban berlebih pada database (disarankan 1000–3000 ms).
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="set-timeout"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Batas Timeout Offline (detik)
                  </label>
                  <input
                    id="set-timeout"
                    type="number"
                    min={10}
                    max={300}
                    required
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-cyan-600 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    ESP32 ditandai offline jika tidak ada sinyal melebihi batas ini.
                  </p>
                </div>
              </div>

              {settingsError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  {settingsError}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0b1f3a] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#112d52] sm:w-auto disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {savingSettings ? "Menyimpan..." : "Simpan Pengaturan"}
                </button>
              </div>
            </form>
          </section>
        ))}

      {/* Tab 2: Perangkat & API Key */}
      {activeTab === "device" &&
        (!selectedDevice ? (
          <EmptyDeviceState onRegister={openRegisterModal} />
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <h2 className="text-base font-semibold text-slate-900">
              Identitas & Autentikasi Perangkat ESP32
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Ubah label perangkat, perbarui kunci autentikasi HTTP, atau hapus
              perangkat dari akun.
            </p>

            <form onSubmit={handleSaveDeviceName} className="mt-5 max-w-xl space-y-3">
              <label
                htmlFor="edit-device-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Nama Perangkat ({selectedDevice.device_code})
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="edit-device-name"
                  type="text"
                  required
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-cyan-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingDevice}
                  className="rounded-xl bg-[#0b1f3a] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#112d52] disabled:opacity-60"
                >
                  {savingDevice ? "Menyimpan..." : "Simpan Nama"}
                </button>
              </div>
            </form>

            <div className="mt-6 border-t border-slate-100 pt-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Device API Key
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-slate-500">
                    Prefix aktif: {selectedDevice.api_key_prefix}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRotateKey()}
                  disabled={rotatingKey}
                  className="inline-flex items-center justify-center gap-1.5 self-start rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", rotatingKey && "animate-spin")}
                  />
                  Buat Kunci Baru
                </button>
              </div>

              {rotatedKey && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <KeyRound className="h-3.5 w-3.5" />
                    Salin API Key Baru (hanya ditampilkan satu kali):
                  </p>
                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <code className="flex-1 overflow-x-auto rounded-lg bg-white px-3 py-2 font-mono text-xs text-slate-900">
                      {rotatedKey}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(rotatedKey);
                        setCopiedKey(true);
                        showToast({
                          title: "Device API Key disalin",
                          variant: "success",
                        });
                        window.setTimeout(() => setCopiedKey(false), 1800);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0b1f3a] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      {copiedKey ? (
                        <Check className="h-3.5 w-3.5 text-cyan-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedKey ? "Tersalin" : "Salin Kunci"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 border-t border-slate-100 pt-5">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 transition hover:text-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus perangkat ini dari akun
                </button>
              ) : (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
                  <p className="font-semibold">
                    Hapus perangkat {selectedDevice.name}?
                  </p>
                  <p className="mt-1">
                    Seluruh data pembacaan sensor dan riwayat aktivitas perangkat
                    ini akan ikut terhapus permanen.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDeleteDevice()}
                      disabled={deleting}
                      className="rounded-lg bg-red-600 px-3.5 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {deleting ? "Menghapus..." : "Ya, Hapus Permanen"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-red-200 bg-white px-3.5 py-2 font-semibold text-slate-700"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        ))}

      {/* Tab 3: Profil Pendamping */}
      {activeTab === "profile" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">
            Informasi Pengguna (Pendamping)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Data identitas keluarga atau pendamping yang memantau perangkat Smart
            Blind Stick.
          </p>

          <form
            onSubmit={handleSaveProfile}
            className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3"
          >
            <div>
              <label
                htmlFor="profile-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Nama Lengkap
              </label>
              <input
                id="profile-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-cyan-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="profile-phone"
                className="block text-xs font-semibold text-slate-700"
              >
                Nomor Telepon / Kontak
              </label>
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-cyan-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Email Akun
              </label>
              <input
                type="email"
                disabled
                value={profile?.email ?? ""}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-500"
              />
            </div>

            <div className="flex justify-end md:col-span-3">
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0b1f3a] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#112d52] sm:w-auto disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingProfile ? "Menyimpan..." : "Simpan Profil"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Tab 4: Status Konfigurasi Sistem */}
      {activeTab === "status" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">
            Status Konfigurasi & Sinkronisasi Sistem
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Ringkasan versi konfigurasi perangkat serta kesiapan integrasi backend
            Supabase.
          </p>

          <dl className="mt-4 divide-y divide-slate-100 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-slate-500">Mode Sumber Data</dt>
              <dd>
                <StatusBadge
                  label={demoMode ? "Mode Simulasi (Data Dummy)" : "Supabase Live"}
                  className={
                    demoMode
                      ? "bg-cyan-50 text-cyan-800 border-cyan-200"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                  }
                />
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-slate-500">Status Sinkronisasi ESP32</dt>
              <dd>
                <StatusBadge label={syncMeta.label} className={syncMeta.badgeClass} />
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-slate-500">Versi Konfigurasi Server</dt>
              <dd className="font-mono font-semibold text-slate-800">
                v{selectedDevice?.device_settings?.config_version ?? 1}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-slate-500">Versi Diterapkan ESP32 (ACK)</dt>
              <dd className="font-mono font-semibold text-slate-800">
                v{selectedDevice?.device_settings?.synced_config_version ?? 0}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-slate-500">Sinkronisasi Terakhir</dt>
              <dd className="text-xs text-slate-700 tabular-nums">
                {formatDateTime(
                  selectedDevice?.device_settings?.last_synced_at ?? null
                )}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="text-slate-500">Backend IoT (Service Role Key)</dt>
              <dd>
                <StatusBadge
                  label={
                    health?.supabaseAdminConfigured
                      ? "Siap Menerima ESP32"
                      : "Belum Dikonfigurasi"
                  }
                  className={
                    health?.supabaseAdminConfigured
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }
                />
              </dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
