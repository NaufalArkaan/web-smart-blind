"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Radar } from "lucide-react";
import { cn, formatTimeShort } from "@/lib/utils";
import type { SensorReading } from "@/types/database";

interface DistanceChartProps {
  readings: SensorReading[];
  warningDistanceCm: number;
  dangerDistanceCm: number;
  height?: number;
  showControls?: boolean;
}

const RANGE_OPTIONS = [15, 30, 50] as const;

export function DistanceChart({
  readings,
  warningDistanceCm,
  dangerDistanceCm,
  height = 290,
  showControls = true,
}: DistanceChartProps) {
  const [pointLimit, setPointLimit] = useState<(typeof RANGE_OPTIONS)[number]>(30);

  const visibleReadings = useMemo(
    () => readings.slice(-pointLimit),
    [readings, pointLimit]
  );

  const chartData = useMemo(
    () =>
      visibleReadings.map((r) => ({
        time: formatTimeShort(r.recorded_at),
        distance: r.distance_cm !== null ? Number(r.distance_cm) : null,
        buzzer: r.buzzer_active ? "Aktif" : "Tidak Aktif",
        sensorStatus: r.sensor_status,
      })),
    [visibleReadings]
  );

  const stats = useMemo(() => {
    const validNums = chartData
      .map((d) => d.distance)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    if (validNums.length === 0) return null;
    const min = Math.min(...validNums);
    const max = Math.max(...validNums);
    const avg = validNums.reduce((a, b) => a + b, 0) / validNums.length;
    return { min, max, avg };
  }, [chartData]);

  const hasValidPoint = stats !== null;

  if (chartData.length === 0 || !hasValidPoint) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center"
        style={{ height }}
      >
        <Radar className="h-7 w-7 text-slate-400" />
        <p className="mt-2 text-sm font-medium text-slate-700">
          Belum ada data pembacaan jarak HC-SR04 yang valid
        </p>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          Grafik akan terisi otomatis secara real-time saat ESP32 mengirimkan hasil
          pengukuran sensor ultrasonik.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {showControls && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          {/* Ringkasan Min / Rata-rata / Max */}
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
              Terdekat:{" "}
              <strong className="font-mono text-slate-900">
                {stats.min.toFixed(0)} cm
              </strong>
            </span>
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
              Rata-rata:{" "}
              <strong className="font-mono text-slate-900">
                {stats.avg.toFixed(1)} cm
              </strong>
            </span>
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
              Terjauh:{" "}
              <strong className="font-mono text-slate-900">
                {stats.max.toFixed(0)} cm
              </strong>
            </span>
          </div>

          {/* Pemilih jumlah titik data */}
          <div
            className="inline-flex self-start rounded-lg border border-slate-200 bg-slate-50 p-0.5 sm:self-auto"
            role="group"
            aria-label="Rentang titik grafik"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setPointLimit(opt)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition",
                  pointLimit === opt
                    ? "bg-[#0b1f3a] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                {opt} data
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chartData}
            margin={{ top: 10, right: 12, left: -8, bottom: 2 }}
          >
            <defs>
              <linearGradient id="distanceGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis
              dataKey="time"
              tick={{ fontSize: 11, fill: "#64748b" }}
              tickLine={false}
              axisLine={{ stroke: "#cbd5e1" }}
              minTickGap={28}
            />
            <YAxis
              unit=" cm"
              tick={{ fontSize: 11, fill: "#64748b" }}
              tickLine={false}
              axisLine={{ stroke: "#cbd5e1" }}
              width={54}
              domain={[
                0,
                (dataMax: number) =>
                  Math.max(Math.ceil(dataMax / 20) * 20 + 20, warningDistanceCm + 30),
              ]}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0b1f3a",
                borderColor: "#1a3f6f",
                borderRadius: "10px",
                color: "#f8fafc",
                fontSize: "12px",
                boxShadow: "0 10px 25px -5px rgba(11,31,58,0.35)",
              }}
              formatter={(value: unknown) => {
                if (value === null || value === undefined) {
                  return ["Sensor tidak tersedia", "Jarak"];
                }
                return [`${value} cm`, "Jarak Halangan"];
              }}
              labelFormatter={(label) => `Waktu: ${label}`}
            />
            <ReferenceLine
              y={warningDistanceCm}
              stroke="#d97706"
              strokeDasharray="5 5"
              strokeWidth={1.5}
            />
            <ReferenceLine
              y={dangerDistanceCm}
              stroke="#dc2626"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
            <Area
              type="monotone"
              dataKey="distance"
              stroke="#0891b2"
              strokeWidth={2.5}
              fill="url(#distanceGradient)"
              connectNulls={false}
              isAnimationActive={false}
              dot={{ r: 2.5, fill: "#0b1f3a", stroke: "#06b6d4", strokeWidth: 1.5 }}
              activeDot={{ r: 5.5, fill: "#06b6d4", stroke: "#0b1f3a", strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Legenda garis referensi yang selalu terbaca rapi di mobile & desktop */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-cyan-600" />
          Pembacaan HC-SR04
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-600" />
          Batas Waspada ({warningDistanceCm} cm)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-red-600" />
          Batas Bahaya ({dangerDistanceCm} cm)
        </span>
      </div>
    </div>
  );
}
