<div align="center">

# Smart Blind Stick — IoT Monitoring Platform

**Sistem monitoring dan konfigurasi jarak jauh berbasis web untuk tongkat pintar tunanetra menggunakan ESP32, sensor ultrasonik HC-SR04, dan buzzer.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-iot.studenthub.my.id-0891b2?style=for-the-badge&logo=vercel&logoColor=white)](https://iot.studenthub.my.id)
[![Next.js](https://img.shields.io/badge/Next.js-15-0b1f3a?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-1d4ed8?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20Realtime-059669?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![ESP32](https://img.shields.io/badge/ESP32-FreeRTOS%20Dual--Core-dc2626?style=for-the-badge&logo=espressif&logoColor=white)](./firmware/esp32_smart_blind_stick.ino)

<br />

<img src="./docs/screenshots/dashboard-desktop.png" alt="Dashboard Utama Smart Blind Stick" width="100%" />

</div>

---

## Pratinjau Antarmuka

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/sensor-desktop.png" alt="Monitoring Sensor HC-SR04" /><br />
      <sub><b>Monitoring Sensor HC-SR04</b> — Grafik real-time &amp; slider batas jarak</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/buzzer-desktop.png" alt="Monitoring Buzzer" /><br />
      <sub><b>Monitoring Buzzer</b> — Status peringatan suara lokal &amp; riwayat aktivasi</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/device-desktop.png" alt="Monitoring Perangkat ESP32" /><br />
      <sub><b>Perangkat ESP32</b> — Status Wi-Fi, heartbeat, spesifikasi &amp; endpoint API</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/history-desktop.png" alt="Riwayat Aktivitas" /><br />
      <sub><b>Riwayat Aktivitas</b> — Filter cepat, rentang tanggal, pencarian &amp; pagination</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/settings-desktop.png" alt="Pengaturan Perangkat" /><br />
      <sub><b>Pengaturan</b> — Batas jarak, rotasi Device API Key &amp; status sinkronisasi</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/dashboard-mobile.png" alt="Tampilan Mobile Responsif" width="240" /><br />
      <sub><b>Responsif Mobile</b> — Bottom navigation &amp; tampilan adaptif smartphone</sub>
    </td>
  </tr>
</table>

---

## Fitur Utama

- **Monitoring Real-time:** Jarak halangan HC-SR04 (cm), zona kondisi (*Aman / Waspada / Bahaya*), status buzzer, dan status *online/offline* diperbarui otomatis melalui **Supabase Realtime**.
- **Peringatan Lokal Independen:** Pembacaan HC-SR04 dan kendali pola bunyi buzzer (LEDC PWM) berjalan pada **Core 1** ESP32 secara lokal — tetap berfungsi penuh meskipun koneksi Wi-Fi terputus.
- **Konfigurasi Dua Arah & ACK:** Perubahan batas jarak dari website dikirim ke ESP32 dan baru berstatus *Tersinkronisasi* setelah perangkat mengirim konfirmasi (`ACK`).
- **Wi-Fi Configuration Portal:** Pengaturan SSID, password Wi-Fi, URL server, dan API Key langsung melalui browser HP (`SmartBlindStick-Setup` → `http://192.168.4.1`) tanpa unggah ulang firmware.
- **Keamanan Berlapis:** Autentikasi pendamping via Supabase Auth, isolasi data menggunakan **Row Level Security (RLS)**, dan autentikasi perangkat ESP32 berbasis *hash* **SHA-256** (`x-device-key`).
- **Penanganan Kondisi Lengkap:** Mendukung *offline timeout detection*, *sensor unavailable* tanpa angka jarak palsu, serta *Mode Simulasi* otomatis apabila variabel Supabase belum dikonfigurasi.

---

## Arsitektur Sistem

```mermaid
flowchart LR
  subgraph EDGE["ESP32 DevKit (Dual-Core FreeRTOS)"]
    direction TB
    C1["Core 1 (Lokal)<br/>HC-SR04 + LEDC PWM Buzzer"]
    C0["Core 0 (Jaringan)<br/>Wi-Fi STA · HTTPS · AP Portal 192.168.4.1"]
    C1 <-->|Mutex & NVS| C0
  end

  API["Next.js Backend API<br/>Zod Validation · SHA-256 Key Auth"]
  DB[("Supabase Cloud<br/>PostgreSQL + RLS + Realtime")]
  WEB["Website Monitoring<br/>Desktop & Mobile Dashboard"]

  C0 -->|HTTPS POST telemetry / heartbeat / ack| API
  API -.->|Config batas jarak terbaru| C0
  API -->|Service Role Key server-only| DB
  DB -->|WebSocket Realtime| WEB
  WEB -->|Session Auth + RLS| API
```

---

## Spesifikasi Hardware & Pinout

Seluruh fitur aplikasi dibatasi secara ketat pada komponen hardware aktual berikut *(tanpa GPS, motor getar, dioda 1N4007, maupun sensor persentase baterai)*:

| Komponen | Pin ESP32 | Fungsi |
| :--- | :---: | :--- |
| **ESP32 DevKit** | — | Mikrokontroler utama & konektivitas Wi-Fi 2,4 GHz |
| **Sensor Ultrasonik HC-SR04** | `GPIO 5` (TRIG), `GPIO 4` (ECHO) | Pengukuran jarak rintangan 2–400 cm (filter median 3 sampel) |
| **Buzzer** *(+ opsional NPN 2N2222)* | `GPIO 17` | Peringatan suara lokal berbasis LEDC PWM |
| **Tombol BOOT Bawaan** | `GPIO 0` | Tahan 3 detik untuk membuka *Wi-Fi Configuration Portal* |
| **Baterai 18650 3,7 V + TP4056 + Step-up 5 V** | Jalur Daya 5 V | Catu daya portabel & pengisian daya |

---

## Quick Start

### 1. Instalasi & Konfigurasi Website

```bash
pnpm install
cp .env.example .env.local
```

Lengkapi variabel lingkungan di `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<supabase-service-role-key>
NEXT_PUBLIC_APP_URL=https://iot.studenthub.my.id
```

### 2. Migrasi Basis Data Supabase

Jalankan berkas [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql) pada **Supabase SQL Editor** untuk membuat tabel `profiles`, `devices`, `device_settings`, `sensor_readings`, dan `device_events` beserta kebijakan RLS dan publikasi Realtime.

### 3. Jalankan Aplikasi & Hubungkan ESP32

```bash
pnpm dev
```

1. Buka website, daftar akun pendamping di `/register`, lalu daftarkan perangkat ESP32 untuk memperoleh **Device API Key**.
2. Unggah [`firmware/esp32_smart_blind_stick.ino`](./firmware/esp32_smart_blind_stick.ino) ke ESP32 melalui Arduino IDE *(ESP32 Core 3.x + library `ArduinoJson` v7)*.
3. Untuk mengatur Wi-Fi lewat HP, tahan tombol **`BOOT`** 3 detik (atau tunggu 15 detik saat offline) → sambungkan ke Wi-Fi **`SmartBlindStick-Setup`** → buka **`http://192.168.4.1`** → simpan SSID, password, URL domain, dan API Key.

---

## Endpoint HTTP/HTTPS IoT

Semua endpoint IoT memerlukan header `x-device-key: <DEVICE_API_KEY>`.

| Metode | Endpoint | Keterangan |
| :---: | :--- | :--- |
| `POST` | `/api/iot/telemetry` | Kirim pembacaan HC-SR04 & status buzzer; membalas konfigurasi terbaru |
| `POST` | `/api/iot/heartbeat` | Perbarui status *online* (`last_seen_at`) perangkat |
| `GET` | `/api/iot/config?device_id=ESP32-002` | Ambil batas jarak waspada/bahaya & versi konfigurasi |
| `POST` | `/api/iot/config/ack` | Konfirmasi penerapan konfigurasi oleh ESP32 (`synced` / `failed`) |

<details>
<summary><b>Contoh Payload Telemetri JSON</b></summary>

```json
{
  "device_id": "ESP32-002",
  "distance_cm": 85.4,
  "buzzer_active": true,
  "sensor_status": "normal",
  "wifi_status": "connected",
  "firmware_version": "2.1.0"
}
```

</details>

---

## Struktur Proyek

```text
├── docs/screenshots/        # Tangkapan layar UI (desktop & mobile)
├── firmware/                # Firmware ESP32 Dual-Core + Wi-Fi Setup Portal (.ino)
├── supabase/migrations/     # Skema PostgreSQL, trigger, RLS & Realtime (.sql)
└── src/
    ├── app/
    │   ├── (auth)/          # Halaman /login dan /register
    │   ├── (dashboard)/     # Halaman /, /sensor, /buzzer, /device, /history, /settings
    │   └── api/             # Route Handlers IoT (/api/iot/*) & Web User
    ├── components/          # AppShell, grafik Recharts, gauge jarak & state UI
    ├── context/             # MonitoringContext (Supabase Realtime & offline watcher)
    └── lib/                 # Klien Supabase, domain IoT, validasi Zod & keamanan SHA-256
```

---

## Tim Pengembang

Proyek Mata Kuliah **Piranti Cerdas** — Program Studi Informatika, Universitas Muhammadiyah Malang:

- **Muhamad Robi Ardita** (`202410370110002`)
- **Naufal Arkaan** (`202410370110020`)
