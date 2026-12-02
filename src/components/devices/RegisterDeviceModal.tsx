"use client";

import React, { useState } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";

interface RegisterDeviceModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

export function RegisterDeviceModal({
  open,
  onClose,
  onCreated,
}: RegisterDeviceModalProps) {
  const { demoMode, demoCreateDevice } = useMonitoring();
  const [deviceCode, setDeviceCode] = useState("ESP32-002");
  const [name, setName] = useState("Tongkat Cadangan");
  const [warningDistance, setWarningDistance] = useState("100");
  const [dangerDistance, setDangerDistance] = useState("50");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleClose = () => {
    setError(null);
    setCreatedKey(null);
    setCreatedCode(null);
    setCopied(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const w = Number(warningDistance);
    const d = Number(dangerDistance);
    if (!Number.isInteger(w) || !Number.isInteger(d) || d >= w) {
      setError("Batas bahaya harus lebih kecil daripada batas waspada.");
      return;
    }

    if (demoMode) {
      const created = demoCreateDevice({
        device_code: deviceCode.trim(),
        name: name.trim(),
        warning_distance_cm: w,
        danger_distance_cm: d,
      });
      setCreatedKey(created.api_key);
      setCreatedCode(created.device.device_code);
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch("/api/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_code: deviceCode.trim(),
          name: name.trim(),
          warning_distance_cm: Number(warningDistance),
          danger_distance_cm: Number(dangerDistance),
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        api_key?: string;
        device?: { device_code: string };
      };

      if (!res.ok) {
        setError(data.error || "Gagal mendaftarkan perangkat.");
        setSubmitting(false);
        return;
      }

      setCreatedKey(data.api_key ?? null);
      setCreatedCode(data.device?.device_code ?? deviceCode.trim());
      await onCreated();
    } catch {
      setError("Gagal terhubung ke server. Periksa koneksi Anda.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyKey = async () => {
    if (!createdKey) return;
    await navigator.clipboard.writeText(createdKey);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-900">
            {createdKey ? "Perangkat Berhasil Didaftarkan" : "Daftarkan Perangkat ESP32"}
          </h3>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {createdKey ? (
          <div className="space-y-4 p-6">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-semibold">
                Perangkat <code className="font-mono">{createdCode}</code> siap
                dihubungkan.
              </p>
              <p className="mt-1 text-emerald-800">
                Salin <strong>Device API Key</strong> di bawah ini dan masukkan ke
                firmware ESP32 Anda pada header{" "}
                <code className="font-mono text-xs">x-device-key</code>. Kunci ini
                hanya ditampilkan satu kali demi keamanan.
              </p>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <KeyRound className="h-3.5 w-3.5" />
                Device API Key
              </label>
              <div className="flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-xs text-slate-900">
                  {createdKey}
                </code>
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0b1f3a] px-3.5 py-2.5 text-xs font-medium text-white transition hover:bg-[#112d52]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-cyan-400" />
                      Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Salin
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg bg-[#0b1f3a] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#112d52]"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="device-code"
                className="block text-sm font-medium text-slate-700"
              >
                Kode Perangkat (device_id ESP32)
              </label>
              <input
                id="device-code"
                type="text"
                required
                value={deviceCode}
                onChange={(e) => setDeviceCode(e.target.value)}
                placeholder="Contoh: ESP32-001"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                Harus sama dengan field <code className="font-mono">device_id</code>{" "}
                yang dikirimkan firmware ESP32.
              </p>
            </div>

            <div>
              <label
                htmlFor="device-name"
                className="block text-sm font-medium text-slate-700"
              >
                Nama Perangkat
              </label>
              <input
                id="device-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Tongkat Ayah"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="warning-cm"
                  className="block text-sm font-medium text-slate-700"
                >
                  Batas Waspada (cm)
                </label>
                <input
                  id="warning-cm"
                  type="number"
                  min={20}
                  max={400}
                  required
                  value={warningDistance}
                  onChange={(e) => setWarningDistance(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="danger-cm"
                  className="block text-sm font-medium text-slate-700"
                >
                  Batas Bahaya (cm)
                </label>
                <input
                  id="danger-cm"
                  type="number"
                  min={10}
                  max={300}
                  required
                  value={dangerDistance}
                  onChange={(e) => setDangerDistance(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0b1f3a] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#112d52] disabled:opacity-60"
              >
                {submitting ? "Menyimpan..." : "Daftarkan Perangkat"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
