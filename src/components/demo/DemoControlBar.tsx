"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Database,
  FlaskConical,
  Pause,
  Play,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import { useToast } from "@/components/ui/ToastProvider";
import { cn } from "@/lib/utils";
import type { DemoScenario } from "@/lib/demo/mock-data";

const SCENARIOS: Array<{
  id: DemoScenario;
  label: string;
  toastTitle: string;
  variant: "success" | "warning" | "error" | "info";
  className: string;
}> = [
  {
    id: "safe",
    label: "Aman",
    toastTitle: "Simulasi kondisi Aman diterapkan",
    variant: "success",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
  },
  {
    id: "warning",
    label: "Waspada",
    toastTitle: "Simulasi kondisi Waspada diterapkan",
    variant: "warning",
    className: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
  },
  {
    id: "danger",
    label: "Bahaya + Buzzer",
    toastTitle: "Simulasi kondisi Bahaya & Buzzer aktif",
    variant: "error",
    className: "border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
  },
  {
    id: "sensor_unavailable",
    label: "Sensor Error",
    toastTitle: "Simulasi sensor HC-SR04 tidak tersedia",
    variant: "warning",
    className: "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200",
  },
  {
    id: "offline",
    label: "ESP32 Offline",
    toastTitle: "Simulasi perangkat ESP32 Offline",
    variant: "info",
    className: "border-slate-300 bg-white text-slate-700 hover:bg-slate-100",
  },
];

export function DemoControlBar() {
  const {
    demoMode,
    demoLive,
    setDemoMode,
    setDemoLive,
    triggerDemoScenario,
  } = useMonitoring();
  const { showToast } = useToast();
  const [mobileExpanded, setMobileExpanded] = useState(false);

  if (!demoMode) return null;

  return (
    <div className="mb-5 rounded-2xl border border-cyan-200/80 bg-white px-3.5 py-3 shadow-xs sm:mb-6 sm:px-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0b1f3a] text-cyan-400">
              <FlaskConical className="h-4 w-4" />
            </div>
            <div className="text-xs">
              <p className="font-semibold text-slate-900">
                Mode Simulasi (Data Dummy)
              </p>
              <p className="hidden text-slate-500 sm:block">
                Uji kondisi perangkat secara interaktif tanpa database Supabase.
              </p>
            </div>
          </div>

          {/* Toggle ringkas di layar mobile agar tidak memakan tinggi layar */}
          <div className="flex items-center gap-1.5 xl:hidden">
            <button
              type="button"
              onClick={() => setDemoLive(!demoLive)}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition",
                demoLive
                  ? "border-cyan-300 bg-cyan-50 text-cyan-800"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              )}
            >
              {demoLive ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {demoLive ? "Live" : "Jeda"}
            </button>
            <button
              type="button"
              onClick={() => setMobileExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <span>Uji</span>
              {mobileExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <div
          className={cn(
            "flex-wrap items-center gap-1.5",
            mobileExpanded ? "flex border-t border-slate-100 pt-2.5 xl:border-t-0 xl:pt-0" : "hidden xl:flex"
          )}
        >
          {SCENARIOS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerDemoScenario(item.id);
                showToast({ title: item.toastTitle, variant: item.variant });
              }}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:scale-95",
                item.className
              )}
            >
              {item.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => {
              const next = !demoLive;
              setDemoLive(next);
              showToast({
                title: next ? "Simulasi otomatis aktif (tiap 3 detik)" : "Simulasi otomatis dijeda",
                variant: "info",
              });
            }}
            className={cn(
              "hidden items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition xl:inline-flex",
              demoLive
                ? "border-cyan-300 bg-cyan-50 text-cyan-800 hover:bg-cyan-100"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            )}
          >
            {demoLive ? (
              <>
                <Pause className="h-3 w-3" />
                Live ON
              </>
            ) : (
              <>
                <Play className="h-3 w-3" />
                Live OFF
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDemoMode(false)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0b1f3a] px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#112d52] active:scale-95"
          >
            <Database className="h-3 w-3 text-cyan-400" />
            Panduan Supabase
          </button>
        </div>
      </div>
    </div>
  );
}
