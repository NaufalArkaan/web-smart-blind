# Panduan Singkat Menyalakan & Mematikan Sistem Smart Blind Stick

Dokumen ini berisi langkah praktis untuk **menyalakan**, **mengoperasikan**, dan **mematikan (menyelesaikan)** sistem IoT **Smart Blind Stick** (ESP32 + HC-SR04 + Buzzer + Website Next.js + Supabase).

---

## 1. Ringkasan Hardware & Pin

| Komponen | Koneksi | Catatan |
|---|---|---|
| **ESP32 DevKit** | Suplai 5V dari Step-up Converter | Arduino ESP32 Core **3.x** |
| **HC-SR04 (TRIG)** | **GPIO 5** | Suplai HC-SR04: 5V |
| **HC-SR04 (ECHO)** | **GPIO 4** | **Wajib** melalui pembagi tegangan (5V → ≤ 3,3V) |
| **Buzzer** | **GPIO 17** | Dikendalikan PWM LEDC (`ledcAttach` & `ledcWriteTone`) |
| **Daya** | Baterai 18650 3,7V + TP4056 + Step-up 5V | Tanpa sensor baterai, GPS, motor getar, atau dioda 1N4007 |

---

## 2. Persiapan Awal (Cukup Dilakukan Sekali)

Pastikan langkah berikut sudah selesai sebelum menjalankan sistem harian:

1. **Database Supabase:**
   - Jalankan `supabase/migrations/001_initial_schema.sql` di **Supabase → SQL Editor**.
   - Jalankan `supabase/migrations/002_security_hardening_and_sync.sql` di **Supabase → SQL Editor**.
2. **Environment Website (`.env.local`):**
   - Berisi `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, dan `NEXT_PUBLIC_APP_URL`.
3. **Firmware ESP32 (`firmware/esp32_smart_blind_stick.ino`):**
   - Library **ArduinoJson v7** terpasang di Arduino IDE.
   - `WIFI_SSID` (jaringan **2,4 GHz**), `WIFI_PASSWORD`, `API_BASE_URL`, `DEVICE_ID`, dan `DEVICE_API_KEY` sudah sesuai dan ter-upload ke ESP32.

---

## 3. Cara Menyalakan Sistem (Urutan Harian)

### Langkah 1 — Pastikan Laptop & ESP32 di Wi-Fi yang Sama
1. Sambungkan laptop ke Wi-Fi **2,4 GHz** yang sama dengan `WIFI_SSID` di firmware ESP32.
2. Cek IP Wi-Fi laptop jika perlu (pastikan sama dengan `API_BASE_URL` di firmware):
   ```powershell
   ipconfig
   ```
   *(Lihat bagian **Wireless LAN adapter Wi-Fi → IPv4 Address**, misalnya `192.168.100.10`.)*

### Langkah 2 — Jalankan Server Website
Buka PowerShell di folder `D:\web-smart-blind`, lalu jalankan salah satu perintah berikut:

- Jika memakai **npm**:
  ```powershell
  npm run dev -- -H 0.0.0.0
  ```
- Jika memakai **pnpm**:
  ```powershell
  pnpm dev -H 0.0.0.0
  ```
Tunggu hingga muncul:
```text
✓ Ready in ...
- Local:   http://localhost:3000
- Network: http://0.0.0.0:3000
```

### Langkah 3 — Buka Dashboard Website
1. Buka browser ke `http://localhost:3000` (atau `http://<IP_WIFI_LAPTOP>:3000` dari HP di Wi-Fi yang sama).
2. Login dengan akun pendamping Anda.

### Langkah 4 — Nyalakan Perangkat Smart Blind Stick (ESP32)
1. Nyalakan saklar daya baterai 18650 (atau hubungkan kabel USB ESP32 untuk pemantauan Serial).
2. ESP32 otomatis:
   - Memuat konfigurasi jarak terakhir dari memori lokal (**NVS**).
   - Langsung mengaktifkan deteksi HC-SR04 & buzzer lokal (Core 1).
   - Menghubungkan ke Wi-Fi dan mengirim telemetri/heartbeat ke server (Core 0).
3. Di website, status perangkat akan berubah menjadi **ESP32 Online** dan jarak sensor HC-SR04 tampil secara real-time.

---

## 4. Cara Mengubah Batas Jarak & Pola Bunyi Buzzer

1. Buka menu **Pengaturan → Batas Jarak & Koneksi** (atau slider cepat di menu **Sensor HC-SR04**).
2. Atur **Batas Jarak Waspada** (default `100 cm`), **Batas Jarak Bahaya** (default `50 cm`), **Interval Pengiriman** (default `2000 ms`), dan **Timeout Offline** (default `30 detik`).
3. Klik **Simpan Pengaturan**:
   - Status berubah sementara menjadi **Menunggu Sinkronisasi ESP32** (`pending`).
   - Dalam beberapa detik saat ESP32 online, ESP32 menerima konfigurasi, menyimpannya ke NVS, dan mengirim ACK.
   - Status di website otomatis berubah menjadi **Tersinkronisasi ke ESP32** (`synced`).

### Pola Bunyi Buzzer Lokal (Tetap Aktif Meski Wi-Fi Putus)

| Kondisi Jarak | Pola Bunyi Buzzer (GPIO 17) |
|---|---|
| **Aman** (`> Batas Waspada` atau sensor invalid) | Mati |
| **Waspada** (`Batas Bahaya < jarak ≤ Batas Waspada`) | Beep lambat (`1800 Hz`) |
| **Bahaya** (`Sangat Dekat < jarak ≤ Batas Bahaya`) | Beep cepat (`2200 Hz`) |
| **Sangat Dekat** (`≤ 50% × Batas Bahaya`, min. `10 cm`) | Bunyi terus-menerus (`2500 Hz`) |

---

## 5. Cara Mematikan / Menyelesaikan Sistem dengan Aman

Ikuti urutan ini setelah selesai menggunakan atau menguji sistem:

1. **Matikan Perangkat ESP32:**
   - Matikan saklar daya baterai 18650 (atau cabut kabel USB ESP32).
   - Dalam waktu sesuai **Timeout Offline** (default `30 detik`), status di dashboard otomatis berubah menjadi **ESP32 Offline** dan tercatat di **Riwayat Aktivitas**.
   - *(Konfigurasi batas jarak terakhir sudah tersimpan permanen di NVS ESP32, tidak hilang saat daya dimatikan.)*
2. **Keluar dari Website (Opsional):**
   - Klik tombol **Keluar** di pojok kanan atas (desktop) atau di dalam menu sidebar (mobile), lalu tutup tab browser.
3. **Hentikan Server Next.js:**
   - Kembali ke jendela PowerShell tempat server berjalan.
   - Tekan **`Ctrl + C`** (jika muncul konfirmasi `Terminate batch job (Y/N)?`, ketik **`Y`** lalu **Enter**).
4. **Pengisian Baterai (Jika Perlu):**
   - Isi ulang baterai 18650 melalui port modul **TP4056** dalam kondisi saklar perangkat mati.

---

## 6. Troubleshooting Cepat

| Gejala | Penyebab Umum | Solusi |
|---|---|---|
| Serial Monitor menampilkan `HTTP -1` | IP Wi-Fi laptop berubah atau Windows Firewall memblokir port `3000` | Cek `ipconfig`, sesuaikan `API_BASE_URL` jika IP berubah; izinkan Node.js pada Windows Firewall (Private Network); pastikan server dijalankan dengan `-H 0.0.0.0`. |
| Serial Monitor menampilkan `HTTP 401` | `DEVICE_ID` atau `DEVICE_API_KEY` tidak cocok | Samakan `DEVICE_ID` dengan kode di menu **Perangkat ESP32**; bila perlu buat key baru via **Pengaturan → Perangkat & API Key → Buat Kunci Baru**. |
| ESP32 gagal konek Wi-Fi | Router/hotspot memakai frekuensi 5 GHz atau password salah | Pastikan Wi-Fi **2,4 GHz** aktif dan `WIFI_SSID`/`WIFI_PASSWORD` persis (huruf besar/kecil berpengaruh). |
| Sensor tampil `Tidak Tersedia` | Kabel TRIG/ECHO longgar atau HC-SR04 tidak mendapat 5V | Cek kabel `TRIG -> GPIO 5`, `ECHO -> pembagi tegangan -> GPIO 4`, VCC 5V, dan GND bersama (*common ground*). |
| Status konfigurasi tetap `pending` | ESP32 sedang offline saat pengaturan disimpan | Biarkan saja — begitu ESP32 kembali online, konfigurasi otomatis ditarik dan status berubah menjadi `Tersinkronisasi ke ESP32`. |

---

## 7. Catatan Keamanan Sebelum Push ke Git

- File `.env.local` sudah diabaikan oleh `.gitignore` (jangan pernah dibagikan atau di-commit).
- **Jangan commit** `WIFI_SSID`, `WIFI_PASSWORD`, dan `DEVICE_API_KEY` asli di dalam `firmware/esp32_smart_blind_stick.ino` ke repository publik. Ganti kembali ke placeholder sebelum `git push`, atau rotasi **Device API Key** di halaman **Pengaturan** jika kunci sempat terpublikasi.
