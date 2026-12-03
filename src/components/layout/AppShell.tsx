"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Cpu,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Radar,
  RefreshCw,
  Settings,
  Volume2,
  X,
} from "lucide-react";
import { useMonitoring } from "@/context/MonitoringContext";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { RegisterDeviceModal } from "@/components/devices/RegisterDeviceModal";
import { DemoControlBar } from "@/components/demo/DemoControlBar";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard Utama", shortLabel: "Beranda", icon: LayoutDashboard },
  { href: "/sensor", label: "Sensor HC-SR04", shortLabel: "Sensor", icon: Radar },
  { href: "/buzzer", label: "Monitoring Buzzer", shortLabel: "Buzzer", icon: Volume2 },
  { href: "/device", label: "Perangkat ESP32", shortLabel: "ESP32", icon: Cpu },
  { href: "/history", label: "Riwayat Aktivitas", shortLabel: "Riwayat", icon: History },
  { href: "/settings", label: "Pengaturan", shortLabel: "Atur", icon: Settings },
] as const;

const MOBILE_BOTTOM_NAV = NAV_ITEMS.slice(0, 5);

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const {
    supabaseConfigured,
    demoMode,
    profile,
    devices,
    selectedDeviceId,
    selectedDeviceOnline,
    realtimeState,
    selectDevice,
    refreshAll,
    openRegisterModal,
    isRegisterModalOpen,
    closeRegisterModal,
  } = useMonitoring();

  const handleSignOut = async () => {
    if (!supabaseConfigured) return;
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const realtimeIndicator = {
    subscribed: {
      label: "Realtime Aktif",
      shortLabel: "Live",
      dot: "bg-emerald-500",
      text: "text-emerald-700 bg-emerald-50 border-emerald-200",
    },
    connecting: {
      label: "Menghubungkan...",
      shortLabel: "Sync",
      dot: "bg-amber-400 animate-pulse",
      text: "text-amber-700 bg-amber-50 border-amber-200",
    },
    disconnected: {
      label: "Realtime Terputus",
      shortLabel: "Putus",
      dot: "bg-slate-400",
      text: "text-slate-600 bg-slate-100 border-slate-200",
    },
    unconfigured: {
      label: "Supabase Belum Diatur",
      shortLabel: "Setup",
      dot: "bg-amber-400",
      text: "text-amber-800 bg-amber-50 border-amber-200",
    },
    demo: {
      label: "Mode Simulasi",
      shortLabel: "Simulasi",
      dot: "bg-cyan-500 animate-pulse",
      text: "text-cyan-800 bg-cyan-50 border-cyan-200",
    },
  }[realtimeState];

  const activeNav =
    NAV_ITEMS.find((n) =>
      n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)
    ) ?? NAV_ITEMS[0];

  const renderSidebarContent = (collapsed: boolean, isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col bg-[#0b1f3a] text-slate-100">
      <div
        className={cn(
          "flex h-16 items-center border-b border-white/10",
          collapsed ? "justify-center px-2" : "justify-between px-4 sm:px-5"
        )}
      >
        <Link
          href="/"
          onClick={() => isMobileDrawer && setMobileMenuOpen(false)}
          className="flex min-w-0 items-center gap-3"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-400/30">
            <Activity className="h-5 w-5" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-white">
                Smart Blind Stick
              </p>
              <p className="truncate text-[11px] text-cyan-300/80">
                IoT Monitoring ESP32
              </p>
            </div>
          )}
        </Link>

        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10"
            aria-label="Tutup menu navigasi"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-4" aria-label="Navigasi utama">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? item.label : undefined}
              onClick={() => isMobileDrawer && setMobileMenuOpen(false)}
              className={cn(
                "group flex items-center rounded-xl text-sm font-medium transition-all",
                collapsed ? "justify-center p-2.5" : "gap-3 px-3.5 py-2.5",
                active
                  ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/30 shadow-xs"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              )}
            >
              <Icon
                className={cn(
                  "h-5 w-5 shrink-0 transition-transform group-hover:scale-105",
                  active ? "text-cyan-400" : "text-slate-400 group-hover:text-slate-200"
                )}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-2.5 border-t border-white/10 p-3">
        {(supabaseConfigured || demoMode) && (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              openRegisterModal();
            }}
            title={collapsed ? "Tambah Perangkat ESP32" : undefined}
            className={cn(
              "flex w-full items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/20",
              collapsed ? "p-2.5" : "gap-2 px-3 py-2.5"
            )}
          >
            <Plus className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Tambah Perangkat ESP32</span>}
          </button>
        )}

        {!collapsed && (
          <div className="rounded-xl bg-white/5 px-3 py-2.5 text-[11px] leading-relaxed text-slate-300">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-white">Hardware Aktif</p>
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                  demoMode
                    ? "bg-cyan-500/20 text-cyan-200"
                    : supabaseConfigured
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "bg-amber-500/20 text-amber-200"
                )}
              >
                {demoMode ? "Simulasi" : supabaseConfigured ? "Live" : "Setup"}
              </span>
            </div>
            <p className="mt-0.5 text-slate-400">
              ESP32 DevKit · HC-SR04 · Buzzer
            </p>
          </div>
        )}

        {isMobileDrawer && profile && supabaseConfigured && (
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="truncate text-xs font-semibold text-white">
              {profile.full_name || "Pendamping"}
            </p>
            <p className="truncate text-[11px] text-slate-400">
              {profile.email || "Akun Pendamping"}
            </p>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                void handleSignOut();
              }}
              disabled={signingOut}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-400/30 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200 transition hover:bg-red-500/25 disabled:opacity-60"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{signingOut ? "Keluar..." : "Keluar Akun"}</span>
            </button>
          </div>
        )}

        {!isMobileDrawer && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="hidden w-full items-center justify-center gap-2 rounded-lg py-1.5 text-xs text-slate-400 transition hover:bg-white/5 hover:text-white lg:flex"
            aria-label={collapsed ? "Perluas sidebar" : "Perkecil sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>Ringkas Sidebar</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f4f7fb]">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 transition-all duration-200 lg:fixed lg:inset-y-0 lg:block",
          sidebarCollapsed ? "lg:w-20" : "lg:w-64"
        )}
      >
        {renderSidebarContent(sidebarCollapsed, false)}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[84vw] shadow-2xl">
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col transition-all duration-200",
          sidebarCollapsed ? "lg:pl-20" : "lg:pl-64"
        )}
      >
        <header className="sticky top-0 z-30 flex h-15 items-center justify-between gap-2 border-b border-slate-200/90 bg-white/95 px-3.5 backdrop-blur-md sm:h-16 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50 active:scale-95 lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-bold text-slate-900 sm:text-base">
                  {activeNav.label}
                </p>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold sm:text-[11px]",
                    realtimeIndicator.text
                  )}
                >
                  <span
                    className={cn("h-1.5 w-1.5 rounded-full", realtimeIndicator.dot)}
                  />
                  <span className="sm:hidden">{realtimeIndicator.shortLabel}</span>
                  <span className="hidden sm:inline">{realtimeIndicator.label}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {devices.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-2.5 w-2.5 shrink-0 rounded-full",
                    selectedDeviceOnline
                      ? "bg-emerald-500 ring-4 ring-emerald-500/15"
                      : "bg-slate-400"
                  )}
                  title={selectedDeviceOnline ? "ESP32 Online" : "ESP32 Offline"}
                />
                <select
                  aria-label="Pilih perangkat ESP32"
                  value={selectedDeviceId ?? ""}
                  onChange={(e) => selectDevice(e.target.value)}
                  className="max-w-[125px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-800 transition focus:border-cyan-600 focus:bg-white focus:outline-none sm:max-w-[210px] sm:px-2.5 sm:text-sm"
                >
                  {devices.map((device) => (
                    <option key={device.id} value={device.id}>
                      {device.name} ({device.device_code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {supabaseConfigured && (
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 active:scale-95"
                title="Muat ulang data"
                aria-label="Muat ulang data"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}

            {/* Akses cepat Pengaturan di mobile (karena bottom nav menampilkan 5 menu utama) */}
            <Link
              href="/settings"
              className={cn(
                "rounded-lg border p-2 transition lg:hidden",
                pathname.startsWith("/settings")
                  ? "border-cyan-300 bg-cyan-50 text-cyan-800"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
              )}
              aria-label="Pengaturan"
              title="Pengaturan"
            >
              <Settings className="h-4 w-4" />
            </Link>

            {profile && (
              <div className="hidden items-center gap-2.5 border-l border-slate-200 pl-3 md:flex">
                <div className="text-right">
                  <p className="text-xs font-semibold text-slate-900">
                    {profile.full_name || "Pendamping"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {profile.email || "Akun Pendamping"}
                  </p>
                </div>
                {supabaseConfigured && (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={signingOut}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-60"
                    title="Keluar dari akun"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Keluar</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-3.5 pt-4 pb-24 sm:px-6 sm:pt-6 lg:px-8 lg:py-8">
          <DemoControlBar />
          {children}
        </main>
      </div>

      {/* Bottom Navigation Bar Khusus Mobile & Tablet Kecil */}
      <nav
        aria-label="Navigasi cepat mobile"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 px-1 pt-1.5">
          {MOBILE_BOTTOM_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition",
                  active
                    ? "text-[#0b1f3a]"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-11 items-center justify-center rounded-full transition",
                    active ? "bg-cyan-500/15 text-cyan-700" : "bg-transparent"
                  )}
                >
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <span className={cn("truncate", active && "font-semibold")}>
                  {item.shortLabel}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      <RegisterDeviceModal
        open={isRegisterModalOpen}
        onClose={closeRegisterModal}
        onCreated={refreshAll}
      />
    </div>
  );
}
