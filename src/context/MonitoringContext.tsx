"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import {
  computeDeviceOnline,
  DEFAULT_DANGER_DISTANCE_CM,
  DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
  DEFAULT_TELEMETRY_INTERVAL_MS,
  DEFAULT_WARNING_DISTANCE_CM,
  evaluateObstacleLevel,
} from "@/lib/iot/domain";
import {
  createInitialDemoDevices,
  createInitialDemoEvents,
  createInitialDemoProfile,
  createInitialDemoReadings,
  DEMO_DEVICE_ID,
  DEMO_USER_ID,
  type DemoScenario,
} from "@/lib/demo/mock-data";
import type {
  Device,
  DeviceEvent,
  DeviceSettings,
  DeviceWithSettings,
  Profile,
  SensorReading,
  SensorStatus,
} from "@/types/database";

type RealtimeState =
  | "connecting"
  | "subscribed"
  | "disconnected"
  | "unconfigured"
  | "demo";

interface MonitoringContextValue {
  supabaseConfigured: boolean;
  demoMode: boolean;
  demoLive: boolean;
  setDemoMode: (enabled: boolean) => void;
  setDemoLive: (enabled: boolean) => void;
  triggerDemoScenario: (scenario: DemoScenario) => void;
  demoCreateDevice: (input: {
    device_code: string;
    name: string;
    warning_distance_cm: number;
    danger_distance_cm: number;
  }) => { api_key: string; device: DeviceWithSettings };
  demoUpdateDeviceName: (deviceId: string, name: string) => void;
  demoUpdateSettings: (input: {
    device_id: string;
    warning_distance_cm: number;
    danger_distance_cm: number;
    telemetry_interval_ms?: number;
    heartbeat_timeout_seconds?: number;
  }) => string;
  demoRotateDeviceKey: (deviceId: string) => string;
  demoDeleteDevice: (deviceId: string) => void;
  demoUpdateProfile: (fullName: string, phone: string | null) => void;
  loading: boolean;
  error: string | null;
  profile: Profile | null;
  devices: DeviceWithSettings[];
  selectedDeviceId: string | null;
  selectedDevice: DeviceWithSettings | null;
  selectedDeviceOnline: boolean;
  readings: SensorReading[];
  recentEvents: DeviceEvent[];
  allEvents: DeviceEvent[];
  realtimeState: RealtimeState;
  nowMs: number;
  selectDevice: (deviceId: string) => void;
  refreshAll: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  openRegisterModal: () => void;
  isRegisterModalOpen: boolean;
  closeRegisterModal: () => void;
}

const MonitoringContext = createContext<MonitoringContextValue | null>(null);

const MAX_CHART_READINGS = 50;
const MAX_RECENT_EVENTS = 30;
const SELECTED_DEVICE_STORAGE_KEY = "sbs_selected_device_id";

export function MonitoringProvider({ children }: { children: React.ReactNode }) {
  const supabaseConfigured = isSupabasePublicConfigured();

  // Jika Supabase belum dikonfigurasi, aktifkan Mode Simulasi agar UI dapat langsung dilihat
  const [demoMode, setDemoModeState] = useState<boolean>(!supabaseConfigured);
  const [demoLive, setDemoLive] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [devices, setDevices] = useState<DeviceWithSettings[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [readingsByDevice, setReadingsByDevice] = useState<
    Record<string, SensorReading[]>
  >({});
  const [eventsByDevice, setEventsByDevice] = useState<
    Record<string, DeviceEvent[]>
  >({});
  const [realtimeState, setRealtimeState] = useState<RealtimeState>(
    supabaseConfigured ? "connecting" : "demo"
  );
  const [nowMs, setNowMs] = useState<number>(0);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);

  // Inisialisasi data Mode Simulasi khusus di sisi client agar tidak terjadi hydration mismatch SSR vs Client
  useEffect(() => {
    const now = Date.now();
    setNowMs(now);
    if (!supabaseConfigured) {
      setProfile(createInitialDemoProfile());
      setDevices(createInitialDemoDevices(now));
      setSelectedDeviceId(DEMO_DEVICE_ID);
      setReadingsByDevice({ [DEMO_DEVICE_ID]: createInitialDemoReadings(now) });
      setEventsByDevice({ [DEMO_DEVICE_ID]: createInitialDemoEvents(now) });
      setLoading(false);
    }
  }, [supabaseConfigured]);

  const nextIdRef = useRef<number>(100);
  const selectedIdRef = useRef<string | null>(selectedDeviceId);
  selectedIdRef.current = selectedDeviceId;

  const isDemoActive = !supabaseConfigured && demoMode;

  const setDemoMode = useCallback(
    (enabled: boolean) => {
      if (supabaseConfigured) return;
      setDemoModeState(enabled);
      setRealtimeState(enabled ? "demo" : "unconfigured");
    },
    [supabaseConfigured]
  );

  // Fungsi internal untuk menambahkan data pembacaan & event simulasi pada perangkat terpilih
  const pushDemoReading = useCallback(
    (
      targetDeviceId: string,
      distanceCm: number | null,
      sensorStatus: SensorStatus,
      forceOffline: boolean = false
    ) => {
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      setNowMs(now);

      setDevices((prevDevices) =>
        prevDevices.map((dev) => {
          if (dev.id !== targetDeviceId) return dev;

          const settings = dev.device_settings;
          const warningDist =
            settings?.warning_distance_cm ?? DEFAULT_WARNING_DISTANCE_CM;
          const dangerDist =
            settings?.danger_distance_cm ?? DEFAULT_DANGER_DISTANCE_CM;
          const timeoutSec =
            settings?.heartbeat_timeout_seconds ?? DEFAULT_HEARTBEAT_TIMEOUT_SECONDS;

          if (forceOffline) {
            const staleIso = new Date(now - (timeoutSec + 15) * 1000).toISOString();
            const eventId = ++nextIdRef.current;
            setEventsByDevice((prev) => ({
              ...prev,
              [targetDeviceId]: [
                {
                  id: eventId,
                  device_id: targetDeviceId,
                  event_type: "device_offline",
                  severity: "warning",
                  message: `Perangkat ${dev.name} (${dev.device_code}) terdeteksi offline (simulasi heartbeat terhenti).`,
                  distance_cm: null,
                  buzzer_active: null,
                  sensor_status: null,
                  wifi_status: "disconnected",
                  occurred_at: nowIso,
                },
                ...(prev[targetDeviceId] ?? []),
              ],
            }));

            return {
              ...dev,
              is_online: false,
              wifi_status: "disconnected",
              last_seen_at: staleIso,
              updated_at: nowIso,
            };
          }

          const wasOnline = computeDeviceOnline(dev, settings, now);
          const sanitizedDist = sensorStatus === "normal" ? distanceCm : null;
          const obstacleLevel = evaluateObstacleLevel(
            sanitizedDist,
            sensorStatus,
            warningDist,
            dangerDist
          );
          const buzzerActive =
            sensorStatus === "normal" &&
            sanitizedDist !== null &&
            sanitizedDist <= warningDist;

          const readingId = ++nextIdRef.current;
          const newReading: SensorReading = {
            id: readingId,
            device_id: targetDeviceId,
            distance_cm: sanitizedDist,
            obstacle_level: obstacleLevel,
            buzzer_active: buzzerActive,
            sensor_status: sensorStatus,
            wifi_status: "connected",
            recorded_at: nowIso,
          };

          setReadingsByDevice((prev) => ({
            ...prev,
            [targetDeviceId]: [...(prev[targetDeviceId] ?? []), newReading].slice(
              -MAX_CHART_READINGS
            ),
          }));

          const newEvents: DeviceEvent[] = [];
          if (!wasOnline) {
            newEvents.push({
              id: ++nextIdRef.current,
              device_id: targetDeviceId,
              event_type: "device_online",
              severity: "normal",
              message: `Perangkat ${dev.name} (${dev.device_code}) kembali terhubung ke jaringan Wi-Fi.`,
              distance_cm: sanitizedDist,
              buzzer_active: buzzerActive,
              sensor_status: sensorStatus,
              wifi_status: "connected",
              occurred_at: nowIso,
            });
          }

          if (sensorStatus !== "normal" && dev.last_sensor_status === "normal") {
            newEvents.push({
              id: ++nextIdRef.current,
              device_id: targetDeviceId,
              event_type: "sensor_unavailable",
              severity: "warning",
              message: `Sensor HC-SR04 melaporkan status '${sensorStatus}' (pembacaan tidak valid).`,
              distance_cm: null,
              buzzer_active: false,
              sensor_status: sensorStatus,
              wifi_status: "connected",
              occurred_at: nowIso,
            });
          } else if (
            sensorStatus === "normal" &&
            dev.last_sensor_status !== "normal"
          ) {
            newEvents.push({
              id: ++nextIdRef.current,
              device_id: targetDeviceId,
              event_type: "sensor_recovered",
              severity: "normal",
              message: `Sensor HC-SR04 kembali normal (${sanitizedDist} cm).`,
              distance_cm: sanitizedDist,
              buzzer_active: buzzerActive,
              sensor_status: sensorStatus,
              wifi_status: "connected",
              occurred_at: nowIso,
            });
          }

          if (obstacleLevel === "danger" && dev.last_obstacle_level !== "danger") {
            newEvents.push({
              id: ++nextIdRef.current,
              device_id: targetDeviceId,
              event_type: "obstacle_danger",
              severity: "danger",
              message: `Halangan berbahaya terdeteksi pada jarak ${sanitizedDist} cm (batas bahaya ≤ ${dangerDist} cm).`,
              distance_cm: sanitizedDist,
              buzzer_active: buzzerActive,
              sensor_status: sensorStatus,
              wifi_status: "connected",
              occurred_at: nowIso,
            });
          } else if (
            obstacleLevel === "warning" &&
            dev.last_obstacle_level !== "warning"
          ) {
            newEvents.push({
              id: ++nextIdRef.current,
              device_id: targetDeviceId,
              event_type: "obstacle_warning",
              severity: "warning",
              message: `Halangan terdeteksi pada jarak ${sanitizedDist} cm (batas peringatan ≤ ${warningDist} cm).`,
              distance_cm: sanitizedDist,
              buzzer_active: buzzerActive,
              sensor_status: sensorStatus,
              wifi_status: "connected",
              occurred_at: nowIso,
            });
          }

          if (buzzerActive !== dev.last_buzzer_active) {
            newEvents.push({
              id: ++nextIdRef.current,
              device_id: targetDeviceId,
              event_type: buzzerActive ? "buzzer_activated" : "buzzer_deactivated",
              severity: buzzerActive
                ? obstacleLevel === "danger"
                  ? "danger"
                  : "warning"
                : "normal",
              message: buzzerActive
                ? `Buzzer aktif secara lokal oleh ESP32 pada jarak halangan ${sanitizedDist} cm.`
                : `Buzzer nonaktif (jarak terkini ${sanitizedDist ?? "-"} cm).`,
              distance_cm: sanitizedDist,
              buzzer_active: buzzerActive,
              sensor_status: sensorStatus,
              wifi_status: "connected",
              occurred_at: nowIso,
            });
          }

          if (newEvents.length > 0) {
            setEventsByDevice((prev) => ({
              ...prev,
              [targetDeviceId]: [...newEvents, ...(prev[targetDeviceId] ?? [])],
            }));
          }

          return {
            ...dev,
            is_online: true,
            wifi_status: "connected",
            last_distance_cm: sanitizedDist,
            last_sensor_status: sensorStatus,
            last_buzzer_active: buzzerActive,
            last_obstacle_level: obstacleLevel,
            last_seen_at: nowIso,
            updated_at: nowIso,
          };
        })
      );
    },
    []
  );

  const triggerDemoScenario = useCallback(
    (scenario: DemoScenario) => {
      if (!selectedIdRef.current) return;
      const targetId = selectedIdRef.current;

      if (scenario === "offline") {
        setDemoLive(false);
        pushDemoReading(targetId, null, "normal", true);
        return;
      }

      if (scenario === "sensor_unavailable") {
        setDemoLive(false);
        pushDemoReading(targetId, null, "unavailable", false);
        return;
      }

      const activeDev = devices.find((d) => d.id === targetId);
      const warn =
        activeDev?.device_settings?.warning_distance_cm ??
        DEFAULT_WARNING_DISTANCE_CM;
      const dang =
        activeDev?.device_settings?.danger_distance_cm ??
        DEFAULT_DANGER_DISTANCE_CM;

      if (scenario === "danger") {
        const dist = Math.max(12, Math.floor(dang * 0.6));
        pushDemoReading(targetId, dist, "normal", false);
      } else if (scenario === "warning") {
        const dist = Math.floor((warn + dang) / 2);
        pushDemoReading(targetId, dist, "normal", false);
      } else {
        const dist = Math.min(260, warn + 45);
        pushDemoReading(targetId, dist, "normal", false);
      }
    },
    [devices, pushDemoReading]
  );

  // Simulasi live otomatis setiap 3 detik ketika demoMode && demoLive aktif
  useEffect(() => {
    if (!isDemoActive || !demoLive || !selectedDeviceId) return;

    const timer = window.setInterval(() => {
      const currentDev = devices.find((d) => d.id === selectedDeviceId);
      if (!currentDev) return;

      const base = currentDev.last_distance_cm ?? 120;
      const delta = Math.round((Math.random() - 0.48) * 38);
      const nextDist = Math.max(22, Math.min(210, base + delta));
      pushDemoReading(selectedDeviceId, nextDist, "normal", false);
    }, 3000);

    return () => window.clearInterval(timer);
  }, [isDemoActive, demoLive, selectedDeviceId, devices, pushDemoReading]);

  // Aksi CRUD lokal khusus Mode Simulasi
  const demoCreateDevice = useCallback(
    (input: {
      device_code: string;
      name: string;
      warning_distance_cm: number;
      danger_distance_cm: number;
    }) => {
      const nowIso = new Date().toISOString();
      const id = `demo-dev-${Date.now()}`;
      const randomToken = Math.random().toString(36).slice(2, 14);
      const apiKey = `sbs_demo_${randomToken}9f2a1c`;
      const newDevice: DeviceWithSettings = {
        id,
        user_id: DEMO_USER_ID,
        device_code: input.device_code,
        name: input.name,
        api_key_prefix: `${apiKey.slice(0, 12)}...`,
        firmware_version: "1.0.0-sim",
        is_online: true,
        wifi_status: "connected",
        last_distance_cm: 130,
        last_sensor_status: "normal",
        last_buzzer_active: false,
        last_obstacle_level: evaluateObstacleLevel(
          130,
          "normal",
          input.warning_distance_cm,
          input.danger_distance_cm
        ),
        last_seen_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
        device_settings: {
          id: `demo-set-${Date.now()}`,
          device_id: id,
          warning_distance_cm: input.warning_distance_cm,
          danger_distance_cm: input.danger_distance_cm,
          telemetry_interval_ms: DEFAULT_TELEMETRY_INTERVAL_MS,
          heartbeat_timeout_seconds: DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
          config_version: 1,
          synced_config_version: 0,
          sync_status: "pending",
          last_synced_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
      };

      setDevices((prev) => [...prev, newDevice]);
      setReadingsByDevice((prev) => ({ ...prev, [id]: [] }));
      setEventsByDevice((prev) => ({
        ...prev,
        [id]: [
          {
            id: ++nextIdRef.current,
            device_id: id,
            event_type: "device_online",
            severity: "normal",
            message: `Perangkat simulasi ${input.name} (${input.device_code}) berhasil didaftarkan.`,
            distance_cm: 130,
            buzzer_active: false,
            sensor_status: "normal",
            wifi_status: "connected",
            occurred_at: nowIso,
          },
        ],
      }));
      setSelectedDeviceId(id);

      return { api_key: apiKey, device: newDevice };
    },
    []
  );

  const demoUpdateDeviceName = useCallback((deviceId: string, name: string) => {
    const nowIso = new Date().toISOString();
    setDevices((prev) =>
      prev.map((d) => (d.id === deviceId ? { ...d, name, updated_at: nowIso } : d))
    );
  }, []);

  const demoUpdateSettings = useCallback(
    (input: {
      device_id: string;
      warning_distance_cm: number;
      danger_distance_cm: number;
      telemetry_interval_ms?: number;
      heartbeat_timeout_seconds?: number;
    }) => {
      const nowIso = new Date().toISOString();
      let nextVersion = 2;
      let isCurrentlyOnline = false;

      setDevices((prev) =>
        prev.map((d) => {
          if (d.id !== input.device_id) return d;
          const prevSettings = d.device_settings;
          nextVersion = (prevSettings?.config_version ?? 1) + 1;
          isCurrentlyOnline = computeDeviceOnline(d, prevSettings, Date.now());

          const updatedSettings: DeviceSettings = {
            id: prevSettings?.id ?? `demo-set-${d.id}`,
            device_id: d.id,
            warning_distance_cm: input.warning_distance_cm,
            danger_distance_cm: input.danger_distance_cm,
            telemetry_interval_ms:
              input.telemetry_interval_ms ??
              prevSettings?.telemetry_interval_ms ??
              DEFAULT_TELEMETRY_INTERVAL_MS,
            heartbeat_timeout_seconds:
              input.heartbeat_timeout_seconds ??
              prevSettings?.heartbeat_timeout_seconds ??
              DEFAULT_HEARTBEAT_TIMEOUT_SECONDS,
            config_version: nextVersion,
            synced_config_version: prevSettings?.synced_config_version ?? 0,
            sync_status: "pending",
            last_synced_at: prevSettings?.last_synced_at ?? null,
            created_at: prevSettings?.created_at ?? nowIso,
            updated_at: nowIso,
          };

          return {
            ...d,
            last_obstacle_level: evaluateObstacleLevel(
              d.last_distance_cm,
              d.last_sensor_status,
              input.warning_distance_cm,
              input.danger_distance_cm
            ),
            device_settings: updatedSettings,
          };
        })
      );

      setEventsByDevice((prev) => ({
        ...prev,
        [input.device_id]: [
          {
            id: ++nextIdRef.current,
            device_id: input.device_id,
            event_type: "config_updated",
            severity: "info",
            message: `Pengaturan batas jarak diubah (Waspada ≤ ${input.warning_distance_cm} cm, Bahaya ≤ ${input.danger_distance_cm} cm). Menunggu sinkronisasi ESP32 (versi #${nextVersion}).`,
            distance_cm: null,
            buzzer_active: null,
            sensor_status: null,
            wifi_status: null,
            occurred_at: nowIso,
          },
          ...(prev[input.device_id] ?? []),
        ],
      }));

      // Jika perangkat simulasi sedang online, simulasikan ACK dari ESP32 setelah 1.5 detik
      if (isCurrentlyOnline) {
        const appliedVer = nextVersion;
        window.setTimeout(() => {
          const syncedIso = new Date().toISOString();
          setDevices((prev) =>
            prev.map((d) => {
              if (d.id !== input.device_id || !d.device_settings) return d;
              if (d.device_settings.config_version !== appliedVer) return d;
              return {
                ...d,
                device_settings: {
                  ...d.device_settings,
                  synced_config_version: appliedVer,
                  sync_status: "synced",
                  last_synced_at: syncedIso,
                },
              };
            })
          );
          setEventsByDevice((prev) => ({
            ...prev,
            [input.device_id]: [
              {
                id: ++nextIdRef.current,
                device_id: input.device_id,
                event_type: "config_synced",
                severity: "normal",
                message: `ESP32 (simulasi) mengonfirmasi konfigurasi versi #${appliedVer} telah diterapkan.`,
                distance_cm: null,
                buzzer_active: null,
                sensor_status: null,
                wifi_status: "connected",
                occurred_at: syncedIso,
              },
              ...(prev[input.device_id] ?? []),
            ],
          }));
        }, 1500);

        return "Pengaturan disimpan di simulasi. Menunggu konfirmasi (ACK) dari ESP32...";
      }

      return "Pengaturan disimpan di simulasi. Karena perangkat sedang offline, status tetap 'Menunggu Sinkronisasi ESP32'.";
    },
    []
  );

  const demoRotateDeviceKey = useCallback((deviceId: string) => {
    const newKey = `sbs_demo_${Math.random().toString(36).slice(2, 16)}7d4e`;
    const prefix = `${newKey.slice(0, 12)}...`;
    setDevices((prev) =>
      prev.map((d) => (d.id === deviceId ? { ...d, api_key_prefix: prefix } : d))
    );
    return newKey;
  }, []);

  const demoDeleteDevice = useCallback((deviceId: string) => {
    setDevices((prev) => {
      const remaining = prev.filter((d) => d.id !== deviceId);
      setSelectedDeviceId((curr) =>
        curr === deviceId ? remaining[0]?.id ?? null : curr
      );
      return remaining;
    });
  }, []);

  const demoUpdateProfile = useCallback(
    (fullName: string, phone: string | null) => {
      const nowIso = new Date().toISOString();
      setProfile((prev) =>
        prev
          ? { ...prev, full_name: fullName, phone, updated_at: nowIso }
          : createInitialDemoProfile()
      );
    },
    []
  );

  // ===================== MODE SUPABASE ASLI =====================
  const loadDeviceStreams = useCallback(
    async (deviceId: string) => {
      if (!supabaseConfigured) return;
      const supabase = createClient();

      const [readingsRes, eventsRes] = await Promise.all([
        supabase
          .from("sensor_readings")
          .select("*")
          .eq("device_id", deviceId)
          .order("recorded_at", { ascending: false })
          .limit(MAX_CHART_READINGS),
        supabase
          .from("device_events")
          .select("*")
          .eq("device_id", deviceId)
          .order("occurred_at", { ascending: false })
          .limit(MAX_RECENT_EVENTS),
      ]);

      if (readingsRes.error) {
        throw new Error(`Gagal memuat data sensor: ${readingsRes.error.message}`);
      }
      if (eventsRes.error) {
        throw new Error(`Gagal memuat riwayat aktivitas: ${eventsRes.error.message}`);
      }

      const orderedReadings = (
        (readingsRes.data as SensorReading[] | null) ?? []
      ).reverse();

      setReadingsByDevice((prev) => ({ ...prev, [deviceId]: orderedReadings }));
      setEventsByDevice((prev) => ({
        ...prev,
        [deviceId]: (eventsRes.data as DeviceEvent[] | null) ?? [],
      }));
    },
    [supabaseConfigured]
  );

  const refreshProfile = useCallback(async () => {
    if (!supabaseConfigured) return;
    const res = await fetch("/api/profile", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { profile: Profile | null };
      setProfile(json.profile);
    }
  }, [supabaseConfigured]);

  const refreshAll = useCallback(async () => {
    if (!supabaseConfigured) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await fetch("/api/devices/check-offline", { method: "POST" }).catch(
        () => null
      );

      const [profileRes, devicesRes] = await Promise.all([
        fetch("/api/profile", { cache: "no-store" }),
        fetch("/api/devices", { cache: "no-store" }),
      ]);

      if (profileRes.status === 401 || devicesRes.status === 401) {
        setError("Sesi login telah berakhir. Silakan masuk kembali.");
        setLoading(false);
        return;
      }

      if (!devicesRes.ok) {
        const errBody = await devicesRes.json().catch(() => ({}));
        throw new Error(
          (errBody as { error?: string }).error || "Gagal memuat data perangkat."
        );
      }

      if (profileRes.ok) {
        const profileJson = (await profileRes.json()) as {
          profile: Profile | null;
        };
        setProfile(profileJson.profile);
      }

      const devicesJson = (await devicesRes.json()) as {
        devices: DeviceWithSettings[];
      };
      const fetchedDevices = devicesJson.devices ?? [];
      setDevices(fetchedDevices);

      if (fetchedDevices.length === 0) {
        setSelectedDeviceId(null);
      } else {
        const storedId =
          typeof window !== "undefined"
            ? window.localStorage.getItem(SELECTED_DEVICE_STORAGE_KEY)
            : null;
        const preferred =
          fetchedDevices.find((d) => d.id === selectedIdRef.current) ||
          fetchedDevices.find((d) => d.id === storedId) ||
          fetchedDevices[0];

        setSelectedDeviceId(preferred.id);
        await loadDeviceStreams(preferred.id);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat berkomunikasi dengan server."
      );
    } finally {
      setLoading(false);
    }
  }, [supabaseConfigured, loadDeviceStreams]);

  useEffect(() => {
    if (supabaseConfigured) {
      void refreshAll();
    }
  }, [supabaseConfigured, refreshAll]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!supabaseConfigured || devices.length === 0) return;
    const checker = window.setInterval(() => {
      void fetch("/api/devices/check-offline", { method: "POST" }).catch(
        () => null
      );
    }, 15000);
    return () => window.clearInterval(checker);
  }, [supabaseConfigured, devices.length]);

  const selectDevice = useCallback(
    (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(SELECTED_DEVICE_STORAGE_KEY, deviceId);
      }
      if (supabaseConfigured) {
        void loadDeviceStreams(deviceId).catch((err) => {
          setError(
            err instanceof Error
              ? err.message
              : "Gagal memuat data perangkat terpilih."
          );
        });
      }
    },
    [supabaseConfigured, loadDeviceStreams]
  );

  // Langganan Supabase Realtime (hanya jika Supabase terkonfigurasi)
  useEffect(() => {
    if (!supabaseConfigured) {
      setRealtimeState(demoMode ? "demo" : "unconfigured");
      return;
    }

    if (!selectedDeviceId) {
      setRealtimeState("disconnected");
      return;
    }

    const supabase = createClient();
    setRealtimeState("connecting");

    const channel = supabase
      .channel(`sbs-device-${selectedDeviceId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "devices",
          filter: `id=eq.${selectedDeviceId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          const updated = payload.new as unknown as Device;
          setDevices((prev) =>
            prev.map((d) =>
              d.id === updated.id
                ? { ...d, ...updated, device_settings: d.device_settings }
                : d
            )
          );
          setNowMs(Date.now());
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "device_settings",
          filter: `device_id=eq.${selectedDeviceId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          const updatedSettings = payload.new as unknown as DeviceSettings;
          if (!updatedSettings?.device_id) return;
          setDevices((prev) =>
            prev.map((d) =>
              d.id === updatedSettings.device_id
                ? { ...d, device_settings: updatedSettings }
                : d
            )
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "sensor_readings",
          filter: `device_id=eq.${selectedDeviceId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          const reading = payload.new as unknown as SensorReading;
          setReadingsByDevice((prev) => {
            const list = prev[selectedDeviceId] ?? [];
            if (list.some((r) => r.id === reading.id)) return prev;
            return {
              ...prev,
              [selectedDeviceId]: [...list, reading].slice(-MAX_CHART_READINGS),
            };
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "device_events",
          filter: `device_id=eq.${selectedDeviceId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          const ev = payload.new as unknown as DeviceEvent;
          setEventsByDevice((prev) => {
            const list = prev[selectedDeviceId] ?? [];
            if (list.some((e) => e.id === ev.id)) return prev;
            return {
              ...prev,
              [selectedDeviceId]: [ev, ...list].slice(0, MAX_RECENT_EVENTS),
            };
          });
        }
      )
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") {
          setRealtimeState("subscribed");
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          setRealtimeState("disconnected");
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabaseConfigured, demoMode, selectedDeviceId]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? null,
    [devices, selectedDeviceId]
  );

  const selectedDeviceOnline = useMemo(
    () =>
      computeDeviceOnline(
        selectedDevice,
        selectedDevice?.device_settings,
        nowMs
      ),
    [selectedDevice, nowMs]
  );

  const readings = useMemo(
    () => (selectedDeviceId ? readingsByDevice[selectedDeviceId] ?? [] : []),
    [readingsByDevice, selectedDeviceId]
  );

  const allEvents = useMemo(
    () => (selectedDeviceId ? eventsByDevice[selectedDeviceId] ?? [] : []),
    [eventsByDevice, selectedDeviceId]
  );

  const recentEvents = useMemo(
    () => allEvents.slice(0, MAX_RECENT_EVENTS),
    [allEvents]
  );

  const value = useMemo<MonitoringContextValue>(
    () => ({
      supabaseConfigured,
      demoMode: isDemoActive,
      demoLive,
      setDemoMode,
      setDemoLive,
      triggerDemoScenario,
      demoCreateDevice,
      demoUpdateDeviceName,
      demoUpdateSettings,
      demoRotateDeviceKey,
      demoDeleteDevice,
      demoUpdateProfile,
      loading,
      error,
      profile,
      devices,
      selectedDeviceId,
      selectedDevice,
      selectedDeviceOnline,
      readings,
      recentEvents,
      allEvents,
      realtimeState,
      nowMs,
      selectDevice,
      refreshAll,
      refreshProfile,
      openRegisterModal: () => setIsRegisterModalOpen(true),
      isRegisterModalOpen,
      closeRegisterModal: () => setIsRegisterModalOpen(false),
    }),
    [
      supabaseConfigured,
      isDemoActive,
      demoLive,
      setDemoMode,
      triggerDemoScenario,
      demoCreateDevice,
      demoUpdateDeviceName,
      demoUpdateSettings,
      demoRotateDeviceKey,
      demoDeleteDevice,
      demoUpdateProfile,
      loading,
      error,
      profile,
      devices,
      selectedDeviceId,
      selectedDevice,
      selectedDeviceOnline,
      readings,
      recentEvents,
      allEvents,
      realtimeState,
      nowMs,
      selectDevice,
      refreshAll,
      refreshProfile,
      isRegisterModalOpen,
    ]
  );

  return (
    <MonitoringContext.Provider value={value}>
      {children}
    </MonitoringContext.Provider>
  );
}

export function useMonitoring() {
  const ctx = useContext(MonitoringContext);
  if (!ctx) {
    throw new Error("useMonitoring harus digunakan di dalam MonitoringProvider.");
  }
  return ctx;
}
