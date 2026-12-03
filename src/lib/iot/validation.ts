import { z } from "zod";

export const wifiStatusSchema = z.enum([
  "connected",
  "disconnected",
  "reconnecting",
  "unknown",
]);

export const sensorStatusSchema = z.enum([
  "normal",
  "out_of_range",
  "unavailable",
  "error",
]);

export const uuidSchema = z.string().uuid("ID perangkat tidak valid");

export const telemetryPayloadSchema = z.object({
  device_id: z
    .string()
    .trim()
    .min(2, "device_id minimal 2 karakter")
    .max(64, "device_id maksimal 64 karakter"),
  distance_cm: z
    .number()
    .min(0, "distance_cm tidak boleh negatif")
    .max(500, "distance_cm melebihi batas maksimum sensor HC-SR04 (500 cm)")
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? null : v)),
  buzzer_active: z.boolean(),
  sensor_status: sensorStatusSchema,
  wifi_status: wifiStatusSchema.default("connected"),
  firmware_version: z.string().trim().max(32).optional(),
  timestamp: z.union([z.string().trim().max(64), z.number().nonnegative()]).optional(),
});

export type TelemetryPayload = z.infer<typeof telemetryPayloadSchema>;

export const heartbeatPayloadSchema = z.object({
  device_id: z.string().trim().min(2).max(64),
  wifi_status: wifiStatusSchema.default("connected"),
  sensor_status: sensorStatusSchema.optional(),
  buzzer_active: z.boolean().optional(),
  firmware_version: z.string().trim().max(32).optional(),
});

export type HeartbeatPayload = z.infer<typeof heartbeatPayloadSchema>;

export const configAckPayloadSchema = z.object({
  device_id: z.string().trim().min(2).max(64),
  config_version: z.number().int().min(1),
  status: z.enum(["synced", "failed"]).default("synced"),
});

export type ConfigAckPayload = z.infer<typeof configAckPayloadSchema>;

export const createDeviceSchema = z.object({
  device_code: z
    .string()
    .trim()
    .min(3, "Kode perangkat minimal 3 karakter")
    .max(48, "Kode perangkat maksimal 48 karakter")
    .regex(
      /^[A-Za-z0-9_-]+$/,
      "Kode perangkat hanya boleh huruf, angka, tanda hubung (-), atau garis bawah (_)"
    ),
  name: z
    .string()
    .trim()
    .min(2, "Nama perangkat minimal 2 karakter")
    .max(80, "Nama perangkat maksimal 80 karakter"),
  warning_distance_cm: z.number().int().min(20).max(400).default(100),
  danger_distance_cm: z.number().int().min(10).max(300).default(50),
}).refine((data) => data.danger_distance_cm < data.warning_distance_cm, {
  message: "Batas bahaya harus lebih kecil daripada batas peringatan",
  path: ["danger_distance_cm"],
});

export const updateDeviceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama perangkat minimal 2 karakter")
    .max(80, "Nama perangkat maksimal 80 karakter"),
});

export const updateSettingsSchema = z
  .object({
    device_id: z.string().uuid("ID perangkat tidak valid"),
    warning_distance_cm: z.number().int().min(20).max(400),
    danger_distance_cm: z.number().int().min(10).max(300),
    telemetry_interval_ms: z.number().int().min(500).max(60000).optional(),
    heartbeat_timeout_seconds: z.number().int().min(10).max(300).optional(),
  })
  .refine((data) => data.danger_distance_cm < data.warning_distance_cm, {
    message: "Batas jarak bahaya harus lebih kecil dari batas jarak peringatan",
    path: ["danger_distance_cm"],
  });

export const updateProfileSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, "Nama lengkap minimal 2 karakter")
    .max(100, "Nama lengkap maksimal 100 karakter"),
  phone: z
    .string()
    .trim()
    .max(30, "Nomor telepon maksimal 30 karakter")
    .optional()
    .nullable(),
});
