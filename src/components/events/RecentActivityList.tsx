"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Clock } from "lucide-react";
import { getEventTypeLabel } from "@/lib/iot/domain";
import { cn, formatDateTime, formatDistance } from "@/lib/utils";
import type { DeviceEvent } from "@/types/database";

const SEVERITY_DOT: Record<DeviceEvent["severity"], string> = {
  normal: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  info: "bg-cyan-500",
};

const SEVERITY_BADGE: Record<DeviceEvent["severity"], string> = {
  normal: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  danger: "bg-red-50 text-red-700 border-red-200",
  info: "bg-cyan-50 text-cyan-800 border-cyan-200",
};

export function RecentActivityList({
  events,
  limit = 6,
  showViewAll = true,
  emptyMessage = "Belum ada riwayat aktivitas yang tercatat dari perangkat ini.",
}: {
  events: DeviceEvent[];
  limit?: number;
  showViewAll?: boolean;
  emptyMessage?: string;
}) {
  const items = events.slice(0, limit);

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center">
        <Clock className="h-6 w-6 text-slate-400" />
        <p className="mt-2 text-sm text-slate-600">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-slate-100">
        {items.map((ev) => (
          <li key={ev.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
            <span
              className={cn(
                "mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full",
                SEVERITY_DOT[ev.severity] ?? "bg-slate-400"
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold",
                    SEVERITY_BADGE[ev.severity] ?? "bg-slate-100 text-slate-700 border-slate-200"
                  )}
                >
                  {getEventTypeLabel(ev.event_type)}
                </span>
                {ev.distance_cm !== null && (
                  <span className="font-mono text-xs text-slate-600">
                    {formatDistance(ev.distance_cm)}
                  </span>
                )}
                {ev.buzzer_active !== null && (
                  <span className="text-xs text-slate-500">
                    Buzzer: {ev.buzzer_active ? "Aktif" : "Nonaktif"}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-700">{ev.message}</p>
              <p className="mt-0.5 text-xs text-slate-400">
                {formatDateTime(ev.occurred_at)}
              </p>
            </div>
          </li>
        ))}
      </ul>

      {showViewAll && (
        <div className="border-t border-slate-100 pt-3">
          <Link
            href="/history"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-700 transition hover:text-[#0b1f3a]"
          >
            Lihat seluruh riwayat aktivitas
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
