export type WifiStatus = "connected" | "disconnected" | "reconnecting" | "unknown";

export type SensorStatus = "normal" | "out_of_range" | "unavailable" | "error";

export type ObstacleLevel = "safe" | "warning" | "danger" | "unknown";

export type SyncStatus = "pending" | "synced" | "failed";

export type EventType =
  | "obstacle_warning"
  | "obstacle_danger"
  | "buzzer_activated"
  | "buzzer_deactivated"
  | "device_online"
  | "device_offline"
  | "sensor_unavailable"
  | "sensor_recovered"
  | "config_updated"
  | "config_synced"
  | "config_sync_failed";

export type EventSeverity = "normal" | "warning" | "danger" | "info";

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: string;
  created_at: string;
  updated_at: string;
}

export interface Device {
  id: string;
  user_id: string;
  device_code: string;
  name: string;
  api_key_prefix: string;
  firmware_version: string | null;
  is_online: boolean;
  wifi_status: WifiStatus;
  last_distance_cm: number | null;
  last_sensor_status: SensorStatus;
  last_buzzer_active: boolean;
  last_obstacle_level: ObstacleLevel;
  last_seen_at: string | null;
  last_reading_saved_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeviceSettings {
  id: string;
  device_id: string;
  warning_distance_cm: number;
  danger_distance_cm: number;
  telemetry_interval_ms: number;
  heartbeat_timeout_seconds: number;
  config_version: number;
  synced_config_version: number;
  sync_status: SyncStatus;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SensorReading {
  id: number;
  device_id: string;
  distance_cm: number | null;
  obstacle_level: ObstacleLevel;
  buzzer_active: boolean;
  sensor_status: SensorStatus;
  wifi_status: WifiStatus;
  recorded_at: string;
}

export interface DeviceEvent {
  id: number;
  device_id: string;
  event_type: EventType;
  severity: EventSeverity;
  message: string;
  distance_cm: number | null;
  buzzer_active: boolean | null;
  sensor_status: SensorStatus | null;
  wifi_status: WifiStatus | null;
  occurred_at: string;
}

export interface DeviceWithSettings extends Device {
  device_settings: DeviceSettings | null;
}

export interface HistoryQueryResponse {
  events: DeviceEvent[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface Esp32ConfigPayload {
  device_id: string;
  warning_distance_cm: number;
  danger_distance_cm: number;
  telemetry_interval_ms: number;
  heartbeat_timeout_seconds: number;
  config_version: number;
  sync_status: SyncStatus;
}
