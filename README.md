# Website Smart Blind Stick Berbasis IoT

Aplikasi web monitoring real-time untuk perangkat **Smart Blind Stick** berbasis **ESP32**, **sensor ultrasonik HC-SR04**, dan **buzzer**, dibangun menggunakan **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Supabase (Auth, PostgreSQL, RLS, Realtime)**, **Recharts**, dan **Lucide React**.

## Ruang Lingkup Hardware (Aturan Spesifikasi)

Sesuai `dokumen_spesifikasi_smart_blind_stick.md`, perangkat Smart Blind Stick hanya menggunakan:
- **ESP32 DevKit** (mikrokontroler & Wi-Fi, Arduino Core 3.x)
- **Sensor Ultrasonik HC-SR04 (1 unit)** — TRIG `GPIO 5`, ECHO `GPIO 4` (dengan pembagi tegangan)
- **Buzzer (1 unit)** — `GPIO 17` (dikendalikan via PWM LEDC `ledcAttach()` & `ledcWriteTone()`)
- **Baterai 18650 3,7 V**, **TP4056**, dan **Step-up Converter 5 V**

Aplikasi **tidak** menyertakan fitur GPS tracking, motor getar, dioda 1N4007, ataupun indikator persentase baterai. Buzzer dikendalikan secara lokal pada firmware ESP32 agar tetap bekerja tanpa bergantung pada koneksi Wi-Fi atau website.

## Fitur Utama

1. **Dashboard Utama (`/`)**: Status ESP32 (online/offline berbasis heartbeat timeout), jarak HC-SR04 terakhir, kondisi halangan (Aman/Waspada/Bahaya), status buzzer, waktu pembaruan terakhir, grafik jarak real-time, dan riwayat aktivitas terbaru.
2. **Monitoring Sensor HC-SR04 (`/sensor`)**: Pembacaan jarak objek (cm), indikator batas aman, status *Sensor Tidak Tersedia* tanpa nilai palsu saat pembacaan tidak valid, grafik real-time, log pembacaan terbaru, dan pengaturan cepat batas jarak peringatan.
3. **Monitoring Buzzer (`/buzzer`)**: Status buzzer aktif/tidak aktif, kondisi sensor ketika buzzer menyala, waktu aktif terakhir, dan riwayat peringatan suara.
4. **Monitoring Perangkat ESP32 (`/device`)**: Status koneksi ESP32 & Wi-Fi, waktu komunikasi terakhir, kondisi sensor & buzzer, spesifikasi hardware aktual, daftar perangkat, serta endpoint integrasi HTTP.
5. **Riwayat Aktivitas (`/history`)**: Catatan deteksi halangan, jarak, status buzzer, perubahan online/offline, serta filter tanggal, jenis kejadian, pencarian, dan pagination.
6. **Pengaturan (`/settings`)**: Pengaturan profil pendamping, ubah/hapus perangkat, rotasi Device API Key, pengaturan batas jarak peringatan/bahaya, interval minimum telemetri, timeout offline, dan status sinkronisasi dua arah dengan ESP32.

## Prasyarat & Instalasi

1. Pastikan Node.js 20+ dan `pnpm` terpasang.
2. Instal dependensi:
   ```bash
   pnpm install
   ```
3. Salin file `.env.example` menjadi `.env.local` dan lengkapi kredensial proyek Supabase Anda:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-key>
   SUPABASE_SERVICE_ROLE_KEY=<supabase-service-role-key>
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   ```
   > **Keamanan:** `SUPABASE_SERVICE_ROLE_KEY` hanya dipakai di sisi server pada endpoint IoT (`/api/iot/*`) dan tidak pernah dikirim ke browser.

## Migrasi Database Supabase

Buka **Supabase Dashboard → SQL Editor**, lalu jalankan secara berurutan isi file:
- `supabase/migrations/001_initial_schema.sql`
- `supabase/migrations/002_security_hardening_and_sync.sql`

Migrasi tersebut akan membuat:
- Tabel `profiles`, `devices`, `device_settings`, `sensor_readings`, dan `device_events`
- Relasi foreign key, indeks query, dan trigger otomatis (`handle_new_user`, `handle_new_device_settings`)
- Kebijakan **Row Level Security (RLS)** sehingga setiap pengguna hanya bisa mengakses perangkat miliknya
- Publikasi **Supabase Realtime** untuk tabel `devices`, `device_settings`, `sensor_readings`, dan `device_events`

## Menjalankan Aplikasi

Panduan lengkap menyalakan, menguji, dan mematikan sistem tersedia di `PANDUAN_MENJALANKAN.md`.

```bash
pnpm dev -H 0.0.0.0
# atau jika menggunakan npm:
npm run dev -- -H 0.0.0.0
```

Buka `http://localhost:3000`, daftar akun pendamping pada `/register`, lalu daftarkan perangkat ESP32 (misalnya kode `ESP32-001`) untuk memperoleh **Device API Key**.

## Endpoint HTTP API untuk ESP32

Semua endpoint IoT memerlukan header autentikasi:
- `x-device-key: <DEVICE_API_KEY>` (atau `Authorization: Bearer <DEVICE_API_KEY>`)

| Method | Endpoint | Fungsi |
| --- | --- | --- |
| `POST` | `/api/iot/telemetry` | Menerima pembacaan HC-SR04 & status buzzer, memperbarui status online, menyimpan histori, dan mengembalikan konfigurasi terbaru |
| `POST` | `/api/iot/heartbeat` | Memperbarui sinyal online (`last_seen_at`) tanpa menyimpan pembacaan jarak baru |
| `GET` | `/api/iot/config?device_id=ESP32-001` | Mengambil batas jarak peringatan/bahaya & versi konfigurasi terbaru |
| `POST` | `/api/iot/config/ack` | Konfirmasi dari ESP32 bahwa `config_version` tertentu sudah diterapkan (mengubah status menjadi *Tersinkronisasi*) |

### Contoh Pengujian Endpoint dengan `curl`

```bash
curl -X POST http://localhost:3000/api/iot/telemetry \
  -H "Content-Type: application/json" \
  -H "x-device-key: sbs_isi_api_key_perangkat" \
  -d '{
    "device_id": "ESP32-001",
    "distance_cm": 85,
    "buzzer_active": false,
    "sensor_status": "normal",
    "wifi_status": "connected"
  }'
```

Sketsa firmware referensi tersedia di `firmware/esp32_smart_blind_stick.ino`.

## Catatan Pengujian Eksternal

Bagian berikut memerlukan lingkungan/perangkat nyata di luar workspace lokal sebelum verifikasi end-to-end penuh:
1. Kredensial proyek Supabase aktif pada `.env.local` dan eksekusi migrasi SQL `001_initial_schema.sql`.
2. Perangkat fisik ESP32 DevKit + HC-SR04 + Buzzer yang telah di-flash dengan firmware dan terhubung ke jaringan Wi-Fi yang dapat menjangkau server aplikasi.
