# Dokumen Spesifikasi Website Smart Blind Stick Berbasis IoT

Buatkan website Smart Blind Stick berbasis IoT yang terintegrasi dengan
perangkat ESP32. Website ini digunakan oleh keluarga atau pendamping
untuk memantau kondisi tongkat pintar dan aktivitas pengguna secara
real-time.

**PENTING:** Sesuaikan seluruh fitur dengan komponen hardware yang
benar-benar digunakan. Jangan menambahkan fitur yang membutuhkan
perangkat tambahan yang belum tersedia.

## 1. Komponen hardware yang digunakan

Perangkat Smart Blind Stick menggunakan komponen berikut:

-   ESP32 DevKit sebagai mikrokontroler utama.
-   Sensor ultrasonik HC-SR04 untuk mendeteksi jarak halangan.
-   Buzzer sebagai peringatan suara ketika terdapat halangan.
-   Transistor NPN 2N2222 sebagai pengendali buzzer jika diperlukan
    sesuai rangkaian.
-   Baterai 18650 3,7 V sebagai sumber daya utama.
-   TP4056 sebagai modul pengisian baterai.
-   Step-up converter 5 V untuk menyuplai ESP32 dan HC-SR04.

Perangkat tidak menggunakan motor getar, dioda 1N4007, maupun modul GPS.

Jangan menambahkan fitur monitoring motor getar, GPS tracking, atau
persentase baterai tanpa dukungan hardware yang sesuai.

## 2. Teknologi website

Gunakan teknologi berikut:

-   Next.js dan TypeScript.
-   Tailwind CSS.
-   Supabase untuk database dan autentikasi.
-   Supabase Realtime untuk pembaruan data.
-   Recharts untuk grafik monitoring.
-   Lucide React untuk ikon.

Gunakan struktur proyek yang sudah ada jika website dikembangkan dari
proyek sebelumnya.

## 3. Desain UI/UX

Buat website dengan desain modern, profesional, minimalis, dan
responsif.

Gunakan konsep dashboard IoT dengan warna utama biru navy, putih, dan
cyan.

Ketentuan desain:

-   Sidebar untuk navigasi pada desktop.
-   Navbar dengan nama aplikasi dan profil pengguna.
-   Card statistik yang rapi.
-   Grafik yang mudah dibaca.
-   Tampilan responsif untuk desktop dan smartphone.
-   Gunakan warna hijau untuk kondisi normal, kuning untuk peringatan,
    dan merah untuk kondisi bahaya.
-   Hindari terlalu banyak ikon, dekorasi, dan tombol yang tidak
    memiliki fungsi.

Website harus terlihat seperti produk IoT yang siap dikembangkan menjadi
aplikasi nyata.

## 4. Fitur website

### A. Dashboard utama

Buat dashboard yang menampilkan:

1.  Status koneksi ESP32: online atau offline.
2.  Jarak halangan terakhir yang terdeteksi HC-SR04.
3.  Status kondisi halangan: aman, waspada, atau bahaya.
4.  Status buzzer: aktif atau tidak aktif.
5.  Waktu pembaruan data terakhir.
6.  Grafik perubahan jarak halangan.
7.  Riwayat aktivitas terbaru.

Gunakan indikator visual yang jelas untuk membedakan kondisi normal dan
bahaya.

Jarak halangan harus berasal dari hasil pembacaan sensor HC-SR04 yang
dikirimkan oleh ESP32.

### B. Monitoring sensor HC-SR04

Buat halaman khusus untuk monitoring sensor ultrasonik.

Fitur:

-   Menampilkan jarak objek dalam satuan sentimeter.
-   Menampilkan grafik jarak objek secara real-time.
-   Menampilkan status sensor.
-   Menampilkan waktu pembacaan terakhir.
-   Menampilkan indikator ketika objek berada di bawah batas jarak aman.

Sediakan pengaturan batas jarak peringatan, misalnya 50 cm atau 100 cm.

Batas jarak dapat diubah oleh pendamping melalui website dan dikirimkan
ke ESP32 jika koneksi mendukung komunikasi dua arah.

Jika sensor tidak mendapatkan pembacaan yang valid, tampilkan status
sensor tidak tersedia. Jangan menampilkan nilai jarak palsu.

### C. Monitoring buzzer

Buat fitur monitoring buzzer yang menampilkan:

-   Status buzzer aktif atau tidak aktif.
-   Kondisi sensor ketika buzzer menyala.
-   Waktu buzzer aktif.
-   Riwayat peringatan suara.

Buzzer merupakan aktuator yang dikendalikan oleh ESP32. Buzzer harus
tetap bekerja secara lokal tanpa bergantung pada koneksi internet atau
website.

Website hanya menerima dan menampilkan status buzzer yang dikirimkan
oleh ESP32.

### D. Monitoring perangkat ESP32

Buat halaman monitoring perangkat dengan informasi:

-   Status ESP32 online atau offline.
-   Status koneksi Wi-Fi.
-   Waktu komunikasi terakhir.
-   Status sensor HC-SR04.
-   Status buzzer.
-   Informasi perangkat.

Jika ESP32 tidak mengirimkan data dalam waktu tertentu, tampilkan status
offline.

Jangan menganggap perangkat online hanya karena website berhasil
terhubung ke Supabase.

### E. Riwayat aktivitas

Buat halaman riwayat yang mencatat:

-   Waktu deteksi halangan.
-   Jarak halangan.
-   Status buzzer.
-   Perubahan status koneksi ESP32.
-   Waktu kejadian.

Sediakan filter tanggal, pencarian aktivitas, dan pagination jika
diperlukan.

### F. Pengaturan

Buat halaman pengaturan yang memungkinkan pendamping:

-   Mengubah nama perangkat.
-   Mengatur batas jarak peringatan.
-   Mengatur informasi pengguna.
-   Mengatur koneksi perangkat.
-   Melihat status konfigurasi.

## 5. Integrasi ESP32 dan Supabase

Buat sistem komunikasi antara ESP32 dan backend menggunakan HTTP API
melalui Wi-Fi.

ESP32 mengirimkan data hasil pembacaan HC-SR04 dan status buzzer ke
backend.

Contoh format data:

``` json
{
  "device_id": "ESP32-001",
  "distance_cm": 85,
  "buzzer_active": false,
  "sensor_status": "normal",
  "wifi_status": "connected"
}
```

Sesuaikan format data dengan implementasi firmware ESP32 yang
sebenarnya.

Buat endpoint backend untuk menerima data dari ESP32 dan menyimpannya ke
Supabase.

Gunakan Supabase Realtime agar website dapat menampilkan data terbaru
tanpa perlu memuat ulang halaman.

Pastikan data tidak dikirim terlalu sering sehingga membebani database.

Buat mekanisme validasi data dan autentikasi perangkat.

Jangan menaruh Supabase Service Role Key di frontend.

## 6. Struktur database

Buat tabel yang sesuai dengan kebutuhan sistem, minimal:

-   `profiles`: informasi akun pendamping.
-   `devices`: informasi perangkat ESP32.
-   `sensor_readings`: data pembacaan HC-SR04.
-   `device_events`: riwayat deteksi halangan dan status perangkat.
-   `device_settings`: konfigurasi jarak peringatan.

Terapkan relasi tabel dan Row Level Security (RLS) agar pengguna hanya
dapat mengakses perangkat dan data yang menjadi haknya.

## 7. Ketentuan implementasi

-   Jangan menggunakan data dummy sebagai data utama.
-   Jika perangkat belum terhubung, tampilkan empty state.
-   Buat loading state dan error state.
-   Gunakan TypeScript dengan tipe data yang jelas.
-   Pisahkan komponen UI, API, dan logika database.
-   Jangan membuat tombol yang tidak memiliki fungsi.
-   Jangan mengubah rangkaian hardware yang sudah ditentukan.
-   Pastikan website tetap berfungsi pada desktop dan smartphone.

Sebelum melakukan coding, jelaskan struktur halaman, arsitektur sistem,
dan alur data dari ESP32 hingga tampil di website.

Setelah itu, implementasikan website secara bertahap dan pastikan
seluruh fitur yang dibuat sesuai dengan hardware Smart Blind Stick yang
digunakan.
