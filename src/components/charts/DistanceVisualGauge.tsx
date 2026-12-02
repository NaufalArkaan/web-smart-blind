"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import { evaluateObstacleLevel, isSensorReadingValid } from "@/lib/iot/domain";
import { cn } from "@/lib/utils";
import type { SensorStatus } from "@/types/database";

interface DistanceVisualGaugeProps {
  distanceCm: number | null;
  sensorStatus: SensorStatus;
  warningDistanceCm: number;
  dangerDistanceCm: number;
  compact?: boolean;
}

/**
 * Visualisasi rentang jarak HC-SR04 yang intuitif untuk keluarga & pendamping.
 * Memetakan jarak ke zona Bahaya (merah), Waspada (kuning), dan Aman (hijau).
 */
export function DistanceVisualGauge({
  distanceCm,
  sensorStatus,
  warningDistanceCm,
  dangerDistanceCm,
  compact = false,
}: DistanceVisualGaugeProps) {
  const valid = isSensorReadingValid(distanceCm, sensorStatus);
  const level = evaluateObstacleLevel(
    distanceCm,
    sensorStatus,
    warningDistanceCm,
    dangerDistanceCm
  );

  const maxScale = Math.max(220, warningDistanceCm + 100);
  const dangerPct = Math.min(90, (dangerDistanceCm / maxScale) * 100);
  const warningPct = Math.min(95, (warningDistanceCm / maxScale) * 100);
  const markerPct =
    valid && distanceCm !== null
      ? Math.max(2, Math.min(98, (Number(distanceCm) / maxScale) * 100))
      : null;

  return (
    <div className={cn("w-full", compact ? "space-y-2" : "space-y-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-600">
          Skala Jarak Sensor HC-SR04
        </span>
        {valid && distanceCm !== null ? (
          <span
            className={cn(
              "font-mono font-semibold tabular-nums",
              level === "danger"
                ? "text-red-600"
                : level === "warning"
                ? "text-amber-700"
                : "text-emerald-700"
            )}
          >
            {Number(distanceCm).toFixed(
              Number.isInteger(Number(distanceCm)) ? 0 : 1
            )}{" "}
            cm
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 font-medium text-slate-500">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            Sensor tidak tersedia
          </span>
        )}
      </div>

      {/* Track 3 zona warna */}
      <div className="relative pt-2 pb-1">
        <div className="relative flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/80">
          <div
            className="h-full bg-red-500/85 transition-all duration-300"
            style={{ width: `${dangerPct}%` }}
            title={`Zona Bahaya (0–${dangerDistanceCm} cm)`}
          />
          <div
            className="h-full bg-amber-400/90 transition-all duration-300"
            style={{ width: `${Math.max(0, warningPct - dangerPct)}%` }}
            title={`Zona Waspada (${dangerDistanceCm + 1}–${warningDistanceCm} cm)`}
          />
          <div
            className="h-full flex-1 bg-emerald-500/80 transition-all duration-300"
            title={`Zona Aman (> ${warningDistanceCm} cm)`}
          />
        </div>

        {/* Marker posisi objek saat ini */}
        {markerPct !== null && (
          <div
            className="pointer-events-none absolute top-0.5 -translate-x-1/2 transition-all duration-500 ease-out"
            style={{ left: `${markerPct}%` }}
          >
            <div
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full border-2 border-white shadow-md",
                level === "danger"
                  ? "bg-red-600 ring-4 ring-red-500/25"
                  : level === "warning"
                  ? "bg-amber-500 ring-4 ring-amber-400/25"
                  : "bg-[#0b1f3a] ring-4 ring-cyan-500/25"
              )}
            >
              <span className="h-2 w-2 rounded-full bg-white" />
            </div>
          </div>
        )}
      </div>

      {/* Legenda batas */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-500 tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-500" />
          Bahaya ≤ {dangerDistanceCm} cm
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-400" />
          Waspada ≤ {warningDistanceCm} cm
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Aman &gt; {warningDistanceCm} cm
        </span>
      </div>
    </div>
  );
}
