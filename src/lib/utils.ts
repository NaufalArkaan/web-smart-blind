import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Belum ada data";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Waktu tidak valid";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function formatRelativeTime(
  iso: string | null | undefined,
  nowMs: number = Date.now()
): string {
  if (!iso) return "Belum pernah terhubung";
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "Tidak diketahui";

  const diffSeconds = Math.max(0, Math.floor((nowMs - time) / 1000));
  if (diffSeconds < 5) return "Baru saja";
  if (diffSeconds < 60) return `${diffSeconds} detik lalu`;

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} menit lalu`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} hari lalu`;
}

export function formatDistance(distanceCm: number | null | undefined): string {
  if (distanceCm === null || distanceCm === undefined || Number.isNaN(Number(distanceCm))) {
    return "Tidak tersedia";
  }
  const num = Number(distanceCm);
  return `${Number.isInteger(num) ? num : num.toFixed(1)} cm`;
}
