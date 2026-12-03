"use client";

import React from "react";
import {
  AlertTriangle,
  Cpu,
  Database,
  Plus,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { cn, formatDateTime, formatRelativeTime } from "@/lib/utils";

export function StatusBadge({
  label,
  className,
  dotClassName,
}: {
  label: string;
  className?: string;
  dotClassName?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        className
      )}
    >
      {dotClassName && (
        <span className={cn("h-2 w-2 rounded-full", dotClassName)} />
      )}
      {label}
    </span>
  );
}

export function LoadingState({ message = "Memuat data monitoring..." }: { message?: string }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="h-3.5 w-24 rounded bg-slate-200" />
            <div className="mt-4 h-7 w-32 rounded bg-slate-200" />
            <div className="mt-3 h-3 w-40 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-cyan-600" />
        {message}
      </div>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-xl border border-red-200 bg-white p-6 shadow-xs">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-red-50 p-2.5 text-red-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Gagal Memuat Data
            </h3>
            <p className="mt-1 text-sm text-slate-600">{message}</p>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0b1f3a] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#112d52]"
          >
            <RefreshCw className="h-4 w-4" />
            Coba Lagi
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyDeviceState({
  onRegister,
}: {
  onRegister: () => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0b1f3a]/5 text-[#0b1f3a]">
        <Cpu className="h-7 w-7" />
      </div>
      <h2 className="mt-4 text-lg font-semibold text-slate-900">
        Belum Ada Perangkat ESP32 Terdaftar
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
        Daftarkan perangkat Smart Blind Stick berbasis ESP32 Anda terlebih dahulu
        untuk mendapatkan kunci autentikasi API dan mulai menerima data sensor
        HC-SR04 serta status buzzer secara real-time.
      </p>
      <div className="mt-6">
        <button
          type="button"
          onClick={onRegister}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0b1f3a] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#112d52]"
        >
          <Plus className="h-4 w-4" />
          Daftarkan Perangkat ESP32
        </button>
      </div>
    </div>
  );
}

export function OfflineBanner({
  deviceName,
  deviceCode,
  lastSeenAt,
  timeoutSeconds,
  nowMs,
}: {
  deviceName: string;
  deviceCode: string;
  lastSeenAt: string | null;
  timeoutSeconds: number;
  nowMs: number;
}) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3.5 text-amber-950">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-semibold">
              Perangkat {deviceName} ({deviceCode}) sedang Offline
            </p>
            <p className="mt-0.5 text-amber-900/80">
              {lastSeenAt
                ? `Komunikasi terakhir ${formatRelativeTime(lastSeenAt, nowMs)} (${formatDateTime(lastSeenAt)}). Tidak ada data masuk melebihi batas ${timeoutSeconds} detik.`
                : "Perangkat belum pernah mengirimkan data sensor atau sinyal heartbeat ke server."}
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center rounded-md bg-white/80 px-2.5 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
          Buzzer tetap bekerja lokal di ESP32
        </span>
      </div>
    </div>
  );
}

export function SupabaseSetupState({
  onEnableDemo,
}: {
  onEnableDemo?: () => void;
}) {
  return (
    <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
      <div className="flex items-start gap-4">
        <div className="rounded-xl bg-[#0b1f3a] p-3 text-cyan-400">
          <Database className="h-6 w-6" />
        </div>
        <div>
          <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
            Konfigurasi Diperlukan
          </span>
          <h2 className="mt-2 text-xl font-bold text-slate-900">
            Kredensial Supabase Belum Dikonfigurasi
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Untuk mengaktifkan autentikasi pendamping, penyimpanan data sensor
            HC-SR04 asli dari ESP32, riwayat buzzer, dan pembaruan real-time,
            lengkapi environment variables Supabase di bawah ini.
          </p>
        </div>
      </div>

      {onEnableDemo && (
        <div className="mt-5 flex flex-col gap-3 rounded-xl border border-cyan-200 bg-cyan-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-cyan-950">
            Ingin melihat seluruh tampilan dashboard terlebih dahulu tanpa membuat
            database Supabase?
          </p>
          <button
            type="button"
            onClick={onEnableDemo}
            className="shrink-0 rounded-lg bg-[#0b1f3a] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#112d52]"
          >
            Aktifkan Mode Simulasi
          </button>
        </div>
      )}

      <div className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
        <div>
          <p className="font-semibold text-slate-900">
            1. Salin file <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs">.env.example</code> menjadi{" "}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs">.env.local</code>
          </p>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0b1f3a] p-3 font-mono text-xs text-slate-100">
{`NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<supabase-service-role-key>
NEXT_PUBLIC_APP_URL=http://localhost:3000`}
          </pre>
        </div>

        <div>
          <p className="font-semibold text-slate-900">
            2. Jalankan migrasi SQL pada Supabase SQL Editor
          </p>
          <p className="mt-1 text-slate-600">
            Jalankan berkas{" "}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs">
              supabase/migrations/001_initial_schema.sql
            </code>{" "}
            diikuti{" "}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs">
              supabase/migrations/002_security_hardening_and_sync.sql
            </code>{" "}
            untuk membuat tabel{" "}
            <code className="font-mono text-xs">profiles</code>,{" "}
            <code className="font-mono text-xs">devices</code>,{" "}
            <code className="font-mono text-xs">device_settings</code>,{" "}
            <code className="font-mono text-xs">sensor_readings</code>, dan{" "}
            <code className="font-mono text-xs">device_events</code> beserta
            kebijakan RLS dan Realtime.
          </p>
        </div>

        <div>
          <p className="font-semibold text-slate-900">
            3. Mulai ulang server Next.js
          </p>
          <p className="mt-1 text-slate-600">
            Setelah variabel lingkungan terisi, jalankan kembali{" "}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs">
              pnpm dev
            </code>{" "}
            lalu daftar akun pendamping dan hubungkan ESP32 Anda.
          </p>
        </div>
      </div>
    </div>
  );
}
