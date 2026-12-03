"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Radar,
  Save,
  ShieldAlert,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import { useToast } from "@/components/ui/ToastProvider";
import {
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_WARNING_DISTANCE_CM,
  evaluateObstacleLevel,
  getObstacleLevelMeta,
  getSensorStatusMeta,
  getSyncStatusMeta,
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

const PRESETS = [
  { label: "Dekat (50 / 25 cm)", warning: 50, danger: 25 },
  { label: "Standar (100 / 50 cm)", warning: 100, danger: 50 },
  { label: "Luas (150 / 75 cm)", warning: 150, danger: 75 },
];

export default function SensorMonitoringPage() {
  const {
    supabaseConfigured,
    demoMode,
    setDemoMode,
    demoUpdateSettings,
    loading,
    error,
    selectedDevice,
    selectedDeviceOnline,
    readings,
    nowMs,
    refreshAll,
    openRegisterModal,
  } = useMonitoring();
  const { showToast } = useToast();

  const settings = selectedDevice?.device_settings;
  const selectedDeviceId = selectedDevice?.id ?? null;
  const settingsVersion = settings?.config_version ?? 0;
  const settingsWarning = settings?.warning_distance_cm ?? DEFAULT_WARNING_DISTANCE_CM;
  const settingsDanger = settings?.danger_distance_cm ?? DEFAULT_DANGER_DISTANCE_CM;

  const [warningVal, setWarningVal] = useState<number>(settingsWarning);
  const [dangerVal, setDangerVal] = useState<number>(settingsDanger);
  const [warningDraft, setWarningDraft] = useState<string>(String(settingsWarning));
  const [dangerDraft, setDangerDraft] = useState<string>(String(settingsDanger));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "info" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (selectedDeviceId) {
      setWarningVal(settingsWarning);
      setDangerVal(settingsDanger);
      setWarningDraft(String(settingsWarning));
      setDangerDraft(String(settingsDanger));
    }
  }, [selectedDeviceId, settingsVersion, settingsWarning, settingsDanger]);

  if (!supabaseConfigured && !demoMode) {
    return <SupabaseSetupState onEnableDemo={() => setDemoMode(true)} />;
  }
  if (loading) return <LoadingState message="Memuat monitoring sensor HC-SR04..." />;
  if (error) return <ErrorState message={error} onRetry={() => void refreshAll()} />;
  if (!selectedDevice) return <EmptyDeviceState onRegister={openRegisterModal} />;

  const activeWarning = settings?.warning_distance_cm ?? DEFAULT_WARNING_DISTANCE_CM;
  const activeDanger = settings?.danger_distance_cm ?? DEFAULT_DANGER_DISTANCE_CM;
  const timeoutSec =
    settings?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;

  const hasUnsavedChanges =
    warningVal !== activeWarning || dangerVal !== activeDanger;

  const sensorValid = isSensorReadingValid(
    selectedDevice.last_distance_cm,
    selectedDevice.last_sensor_status
  );
  const obstacleLevel = evaluateObstacleLevel(
    selectedDevice.last_distance_cm,
    selectedDevice.last_sensor_status,
    activeWarning,
    activeDanger
  );
  const obstacleMeta = getObstacleLevelMeta(obstacleLevel);
  const sensorMeta = getSensorStatusMeta(selectedDevice.last_sensor_status);
  const syncMeta = getSyncStatusMeta(settings?.sync_status ?? "pending");
  const isBelowSafeLimit =
    sensorValid &&
    selectedDevice.last_distance_cm !== null &&
    Number(selectedDevice.last_distance_cm) <= activeWarning;

  const handleWarningChange = (nextW: number) => {
    const clamped = Math.max(20, Math.min(400, Math.round(nextW)));
    setWarningVal(clamped);
    setWarningDraft(String(clamped));
    if (dangerVal >= clamped) {
      const nextD = Math.max(10, clamped - 10);
      setDangerVal(nextD);
      setDangerDraft(String(nextD));
    }
  };

  const handleDangerChange = (nextD: number) => {
    const clamped = Math.max(10, Math.min(300, Math.round(nextD)));
    setDangerVal(clamped);
    setDangerDraft(String(clamped));
    if (clamped >= warningVal) {
      const nextW = Math.min(400, clamped + 10);
      setWarningVal(nextW);
      setWarningDraft(String(nextW));
    }
  };

  const handleSaveThreshold = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (dangerVal >= warningVal) {
      setFeedback({
        type: "error",
        text: "Batas bahaya harus lebih kecil daripada batas peringatan.",
      });
      return;
    }

    if (demoMode) {
      const msg = demoUpdateSettings({
        device_id: selectedDevice.id,
        warning_distance_cm: warningVal,
        danger_distance_cm: dangerVal,
      });
      setFeedback({ type: "info", text: msg });
      showToast({
        title: "Batas jarak diperbarui",
        description: `Waspada ≤ ${warningVal} cm · Bahaya ≤ ${dangerVal} cm`,
        variant: "info",
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_id: selectedDevice.id,
          warning_distance_cm: warningVal,
          danger_distance_cm: dangerVal,
        }),
      });
      const data = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Gagal menyimpan batas jarak.",
        });
      } else {
        const msg =
          data.message ||
          "Batas jarak tersimpan di server. Menunggu sinkronisasi dari ESP32.";
        setFeedback({ type: "info", text: msg });
        showToast({
          title: "Batas jarak tersimpan",
          description: "Menunggu konfirmasi sinkronisasi ESP32.",
          variant: "success",
        });
        await refreshAll();
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Gagal terhubung ke server untuk menyimpan pengaturan.",
      });
    } finally {
      setSaving(false);
    }
  };

  const recentReadingsDesc = [...readings].reverse().slice(0, 12);

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Monitoring Sensor Ultrasonik HC-SR04
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Pembacaan jarak objek real-time dalam sentimeter dan pengaturan batas
          jarak peringatan yang dapat disinkronkan ke ESP32.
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

      {/* Indikator Jarak Utama + Slider Pengaturan Batas Jarak */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div
          className={cn(
            "flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs sm:p-6 lg:col-span-7",
            obstacleMeta.borderClass
          )}
        >
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Jarak Objek Terdeteksi
                </span>
                {sensorValid ? (
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-4xl font-bold text-slate-900 tabular-nums sm:text-5xl">
                      {Number(selectedDevice.last_distance_cm).toFixed(
                        Number.isInteger(Number(selectedDevice.last_distance_cm)) ? 0 : 1
                      )}
                    </span>
                    <span className="text-lg font-semibold text-slate-500">cm</span>
                  </div>
                ) : (
                  <div className="mt-3 flex items-center gap-2.5 text-slate-600">
                    <AlertTriangle className="h-6 w-6 text-amber-500" />
                    <span className="text-xl font-bold text-slate-700">
                      Sensor Tidak Tersedia
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <StatusBadge
                  label={sensorMeta.label}
                  className={sensorMeta.badgeClass}
                />
                <StatusBadge
                  label={obstacleMeta.label}
                  className={obstacleMeta.badgeClass}
                  dotClassName={obstacleMeta.dotClass}
                />
              </div>
            </div>

            <div className="mt-6">
              <DistanceVisualGauge
                distanceCm={selectedDevice.last_distance_cm}
                sensorStatus={selectedDevice.last_sensor_status}
                warningDistanceCm={warningVal}
                dangerDistanceCm={dangerVal}
              />
              {hasUnsavedChanges && (
                <p className="mt-2 text-[11px] font-medium text-cyan-700">
                  Pratinjau batas baru aktif ({warningVal} cm / {dangerVal} cm) — klik
                  &ldquo;Simpan Batas Jarak&rdquo; untuk menerapkan.
                </p>
              )}
            </div>

            <div
              className={cn(
                "mt-5 flex items-start gap-3 rounded-xl border p-4 text-sm",
                !sensorValid
                  ? "border-slate-200 bg-slate-50 text-slate-700"
                  : obstacleLevel === "danger"
                  ? "border-red-200 bg-red-50 text-red-900"
                  : isBelowSafeLimit
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
              )}
            >
              {!sensorValid ? (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
              ) : isBelowSafeLimit ? (
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              )}
              <div>
                <p className="font-semibold">
                  {!sensorValid
                    ? "Pembacaan HC-SR04 tidak valid atau di luar jangkauan."
                    : isBelowSafeLimit
                    ? `Objek berada di bawah batas jarak aman (≤ ${activeWarning} cm).`
                    : `Jarak aman (> ${activeWarning} cm dari objek terdekat).`}
                </p>
                <p className="mt-0.5 text-xs opacity-85">
                  {!sensorValid
                    ? "Sistem tidak menampilkan nilai jarak palsu saat sensor tidak merespons."
                    : `Batas aktif saat ini: Waspada ≤ ${activeWarning} cm · Bahaya ≤ ${activeDanger} cm.`}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-cyan-600" />
              Pembacaan terakhir: {formatDateTime(selectedDevice.last_seen_at)}
            </span>
            <span>({formatRelativeTime(selectedDevice.last_seen_at, nowMs)})</span>
          </div>
        </div>

        {/* Form Interaktif Batas Jarak dengan Range Slider */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Atur Batas Jarak Peringatan
            </h2>
            <Radar className="h-4.5 w-4.5 text-cyan-600" />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Geser slider atau pilih preset untuk menyesuaikan sensitivitas deteksi.
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <StatusBadge label={syncMeta.label} className={syncMeta.badgeClass} />
            <span className="font-mono text-[11px] text-slate-500">
              v{settings?.config_version ?? 1} / ACK v{settings?.synced_config_version ?? 0}
            </span>
          </div>

          {/* Preset cepat */}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => {
              const selected =
                warningVal === preset.warning && dangerVal === preset.danger;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setWarningVal(preset.warning);
                    setDangerVal(preset.danger);
                    setWarningDraft(String(preset.warning));
                    setDangerDraft(String(preset.danger));
                  }}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95",
                    selected
                      ? "border-cyan-500 bg-cyan-50 text-cyan-900"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSaveThreshold} className="mt-5 space-y-4">
            {/* Slider Waspada */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="sensor-warning" className="font-semibold text-slate-700">
                  Batas Waspada
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="sensor-warning"
                    type="number"
                    min={20}
                    max={400}
                    value={warningDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setWarningDraft(raw);
                      const parsed = Number(raw);
                      if (raw !== "" && Number.isFinite(parsed) && parsed >= 20 && parsed <= 400) {
                        setWarningVal(Math.round(parsed));
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number(warningDraft);
                      handleWarningChange(Number.isFinite(parsed) ? parsed : activeWarning);
                    }}
                    className="w-18 rounded-md border border-slate-300 px-2 py-1 text-right font-mono text-xs font-semibold text-amber-800 focus:border-cyan-600 focus:outline-none"
                  />
                  <span className="text-slate-500">cm</span>
                </div>
              </div>
              <input
                type="range"
                aria-label="Slider batas jarak waspada"
                min={20}
                max={400}
                step={5}
                value={warningVal}
                onChange={(e) => handleWarningChange(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-amber-500"
              />
            </div>

            {/* Slider Bahaya */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="sensor-danger" className="font-semibold text-slate-700">
                  Batas Bahaya
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="sensor-danger"
                    type="number"
                    min={10}
                    max={300}
                    value={dangerDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setDangerDraft(raw);
                      const parsed = Number(raw);
                      if (raw !== "" && Number.isFinite(parsed) && parsed >= 10 && parsed <= 300) {
                        setDangerVal(Math.round(parsed));
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number(dangerDraft);
                      handleDangerChange(Number.isFinite(parsed) ? parsed : activeDanger);
                    }}
                    className="w-18 rounded-md border border-slate-300 px-2 py-1 text-right font-mono text-xs font-semibold text-red-700 focus:border-cyan-600 focus:outline-none"
                  />
                  <span className="text-slate-500">cm</span>
                </div>
              </div>
              <input
                type="range"
                aria-label="Slider batas jarak bahaya"
                min={10}
                max={300}
                step={5}
                value={dangerVal}
                onChange={(e) => handleDangerChange(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-red-600"
              />
            </div>

            {feedback && (
              <div
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-xs",
                  feedback.type === "error"
                    ? "border-red-200 bg-red-50 text-red-700"
                    : "border-cyan-200 bg-cyan-50 text-cyan-900"
                )}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0b1f3a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#112d52] active:scale-[0.99] disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? "Menyimpan..." : "Simpan Batas Jarak"}
            </button>
          </form>
        </div>
      </div>

      {/* Grafik Real-time */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Grafik Pembacaan Jarak Real-time
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          Pantau perubahan jarak objek terhadap batas waspada ({activeWarning} cm) dan
          bahaya ({activeDanger} cm).
        </p>
        <DistanceChart
          readings={readings}
          warningDistanceCm={activeWarning}
          dangerDistanceCm={activeDanger}
          height={310}
        />
      </section>

      {/* Log Pembacaan Terbaru: Card List di Mobile, Tabel di Tablet/Desktop */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <h2 className="text-base font-semibold text-slate-900">
          Log Pembacaan Sensor Terbaru
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          Menampilkan 12 data pembacaan HC-SR04 terakhir dari perangkat ini.
        </p>

        {recentReadingsDesc.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-8 text-center text-sm text-slate-500">
            Belum ada log pembacaan sensor yang tersimpan.
          </p>
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="space-y-2.5 sm:hidden">
              {recentReadingsDesc.map((r) => {
                const lvl = getObstacleLevelMeta(r.obstacle_level);
                const sns = getSensorStatusMeta(r.sensor_status);
                return (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                        {formatDistance(r.distance_cm)}
                      </span>
                      <StatusBadge label={lvl.label} className={lvl.badgeClass} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>{formatDateTime(r.recorded_at)}</span>
                      <div className="flex items-center gap-2">
                        <StatusBadge
                          label={sns.label}
                          className={cn(sns.badgeClass, "text-[10px]")}
                        />
                        <span className="font-medium text-slate-700">
                          Buzzer: {r.buzzer_active ? "Aktif" : "Nonaktif"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                    <th className="py-2.5 pr-4">Waktu</th>
                    <th className="py-2.5 pr-4">Jarak</th>
                    <th className="py-2.5 pr-4">Kondisi</th>
                    <th className="py-2.5 pr-4">Status Sensor</th>
                    <th className="py-2.5">Buzzer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentReadingsDesc.map((r) => {
                    const lvl = getObstacleLevelMeta(r.obstacle_level);
                    const sns = getSensorStatusMeta(r.sensor_status);
                    return (
                      <tr key={r.id} className="transition hover:bg-slate-50/80">
                        <td className="py-2.5 pr-4 text-xs text-slate-600 tabular-nums">
                          {formatDateTime(r.recorded_at)}
                        </td>
                        <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900 tabular-nums">
                          {formatDistance(r.distance_cm)}
                        </td>
                        <td className="py-2.5 pr-4">
                          <StatusBadge
                            label={lvl.label}
                            className={lvl.badgeClass}
                          />
                        </td>
                        <td className="py-2.5 pr-4">
                          <StatusBadge
                            label={sns.label}
                            className={sns.badgeClass}
                          />
                        </td>
                        <td className="py-2.5 text-xs font-medium text-slate-700">
                          {r.buzzer_active ? "Aktif" : "Tidak Aktif"}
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
  );
}
