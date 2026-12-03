-- ============================================================================
-- Smart Blind Stick IoT - Migration 002: Security Hardening, RLS, & Atomic Sync
-- ============================================================================
-- Jalankan setelah 001_initial_schema.sql.
-- Bersifat idempoten (aman dijalankan ulang).
--
-- Perubahan utama:
-- 1. Mengunci kolom `profiles.role` agar tidak dapat dimanipulasi user (anti privilege escalation).
-- 2. Memisahkan penyimpanan `api_key_hash` ke tabel khusus server `device_credentials`
--    (RLS aktif tanpa policy client) agar hash API key tidak terekspos lewat SELECT maupun Realtime.
-- 3. Mengunci kolom server-managed pada `devices` & `device_settings` dari modifikasi langsung browser,
--    serta mencabut izin INSERT langsung browser ke `device_events`.
-- 4. Menambahkan kolom `devices.last_reading_saved_at` untuk mencegah bug starvation throttling telemetri.
-- 5. Menambahkan event_type `config_sync_failed` pada `device_events`.
-- 6. Menyediakan fungsi transaksional atomik `update_device_settings_atomic` untuk konsistensi
--    `config_version`, `sync_status`, evaluasi ulang level halangan, dan pencatatan event.
-- 7. Mengamankan `search_path` pada `set_updated_at()` dan menghapus index redundan.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Amankan search_path pada helper trigger set_updated_at()
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Hapus index redundan (sudah otomatis dibuat oleh constraint UNIQUE)
-- ----------------------------------------------------------------------------
drop index if exists public.idx_devices_device_code;
drop index if exists public.idx_device_settings_device_id;

-- ----------------------------------------------------------------------------
-- 3. Tambahkan kolom last_reading_saved_at pada devices untuk throttling akurat
-- ----------------------------------------------------------------------------
alter table public.devices
  add column if not exists last_reading_saved_at timestamptz;

-- ----------------------------------------------------------------------------
-- 4. Pisahkan api_key_hash ke tabel server-only device_credentials
--    agar tidak pernah bocor via SELECT maupun Supabase Realtime WAL
-- ----------------------------------------------------------------------------
create table if not exists public.device_credentials (
  device_id uuid primary key references public.devices (id) on delete cascade,
  api_key_hash text not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_device_credentials_updated_at on public.device_credentials;
create trigger trg_device_credentials_updated_at
  before update on public.device_credentials
  for each row execute function public.set_updated_at();

alter table public.device_credentials enable row level security;

-- Tidak ada policy untuk anon/authenticated -> hanya service_role (backend server) yang dapat mengakses
revoke all on table public.device_credentials from public, anon, authenticated;

-- Migrasi hash yang sudah ada dari devices.api_key_hash ke device_credentials
insert into public.device_credentials (device_id, api_key_hash)
select id, api_key_hash
from public.devices
where api_key_hash is not null and length(trim(api_key_hash)) > 0
on conflict (device_id) do update
  set api_key_hash = excluded.api_key_hash;

-- Jadikan devices.api_key_hash nullable & bersihkan nilainya agar tidak tersiar via Realtime
alter table public.devices
  alter column api_key_hash drop not null;

update public.devices
set api_key_hash = null
where api_key_hash is not null;

revoke select (api_key_hash), insert (api_key_hash), update (api_key_hash)
  on public.devices from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Tambahkan event_type 'config_sync_failed' pada device_events
-- ----------------------------------------------------------------------------
do $$
declare
  constraint_name text;
begin
  select c.conname into constraint_name
  from pg_constraint c
  join pg_class t on c.conrelid = t.oid
  join pg_namespace n on t.relnamespace = n.oid
  where n.nspname = 'public'
    and t.relname = 'device_events'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%event_type%';

  if constraint_name is not null then
    execute format('alter table public.device_events drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.device_events
  add constraint device_events_event_type_check check (
    event_type in (
      'obstacle_warning',
      'obstacle_danger',
      'buzzer_activated',
      'buzzer_deactivated',
      'device_online',
      'device_offline',
      'sensor_unavailable',
      'sensor_recovered',
      'config_updated',
      'config_synced',
      'config_sync_failed'
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Hardening RLS & Trigger Guard untuk profiles (anti manipulasi role)
-- ----------------------------------------------------------------------------
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id and role = 'pendamping');

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), current_user) in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.role := 'pendamping';
    elsif tg_op = 'UPDATE' and new.role is distinct from old.role then
      raise exception 'Perubahan kolom role tidak diizinkan oleh pengguna.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before insert or update on public.profiles
  for each row execute function public.guard_profile_role();

-- ----------------------------------------------------------------------------
-- 7. Hardening RLS & Trigger Guard untuk kolom server-managed pada devices
-- ----------------------------------------------------------------------------
-- Pengguna terautentikasi hanya boleh mengubah `name` pada perangkat miliknya.
-- Status online, telemetri, API key, dan registrasi dikelola melalui backend server.
create or replace function public.guard_device_server_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), current_user) in ('authenticated', 'anon') then
    if new.user_id is distinct from old.user_id
       or new.device_code is distinct from old.device_code
       or new.api_key_hash is distinct from old.api_key_hash
       or new.api_key_prefix is distinct from old.api_key_prefix
       or new.firmware_version is distinct from old.firmware_version
       or new.is_online is distinct from old.is_online
       or new.wifi_status is distinct from old.wifi_status
       or new.last_distance_cm is distinct from old.last_distance_cm
       or new.last_sensor_status is distinct from old.last_sensor_status
       or new.last_buzzer_active is distinct from old.last_buzzer_active
       or new.last_obstacle_level is distinct from old.last_obstacle_level
       or new.last_seen_at is distinct from old.last_seen_at
       or new.last_reading_saved_at is distinct from old.last_reading_saved_at then
      raise exception 'Kolom status/telemetri/kredensial perangkat hanya dapat diperbarui oleh backend server.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_device_server_columns on public.devices;
create trigger trg_guard_device_server_columns
  before update on public.devices
  for each row execute function public.guard_device_server_columns();

-- ----------------------------------------------------------------------------
-- 8. Hardening RLS & Trigger Guard untuk device_settings & device_events
-- ----------------------------------------------------------------------------
-- Cegah manipulasi langsung status sinkronisasi & versi konfigurasi dari browser
drop policy if exists "device_settings_insert_own" on public.device_settings;
drop policy if exists "device_settings_update_own" on public.device_settings;

-- Cegah pemalsuan riwayat kejadian langsung dari browser
drop policy if exists "device_events_insert_own" on public.device_events;

-- Cegah insert perangkat langsung dari browser tanpa alur pembuatan API key di backend
drop policy if exists "devices_insert_own" on public.devices;

-- ----------------------------------------------------------------------------
-- 9. Fungsi Transaksional Atomik untuk Pembaruan Konfigurasi Batas Jarak
--    Dipanggil secara eksklusif oleh backend (service_role) setelah verifikasi
--    kepemilikan perangkat.
-- ----------------------------------------------------------------------------
create or replace function public.update_device_settings_atomic(
  p_device_id uuid,
  p_warning_distance_cm integer,
  p_danger_distance_cm integer,
  p_telemetry_interval_ms integer default null,
  p_heartbeat_timeout_seconds integer default null
)
returns public.device_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.device_settings;
  v_updated public.device_settings;
  v_device public.devices;
  v_next_interval integer;
  v_next_timeout integer;
  v_next_level text;
begin
  if p_danger_distance_cm >= p_warning_distance_cm then
    raise exception 'Batas jarak bahaya harus lebih kecil dari batas jarak peringatan.';
  end if;

  -- Kunci baris perangkat selama transaksi agar tidak terjadi race condition config_version
  select * into v_device
  from public.devices
  where id = p_device_id
  for update;

  if not found then
    raise exception 'Perangkat tidak ditemukan.';
  end if;

  select * into v_existing
  from public.device_settings
  where device_id = p_device_id
  for update;

  v_next_interval := coalesce(p_telemetry_interval_ms, v_existing.telemetry_interval_ms, 2000);
  v_next_timeout := coalesce(p_heartbeat_timeout_seconds, v_existing.heartbeat_timeout_seconds, 30);

  if v_existing.id is null then
    insert into public.device_settings (
      device_id,
      warning_distance_cm,
      danger_distance_cm,
      telemetry_interval_ms,
      heartbeat_timeout_seconds,
      config_version,
      synced_config_version,
      sync_status
    )
    values (
      p_device_id,
      p_warning_distance_cm,
      p_danger_distance_cm,
      v_next_interval,
      v_next_timeout,
      1,
      0,
      'pending'
    )
    returning * into v_updated;
  else
    update public.device_settings
    set
      warning_distance_cm = p_warning_distance_cm,
      danger_distance_cm = p_danger_distance_cm,
      telemetry_interval_ms = v_next_interval,
      heartbeat_timeout_seconds = v_next_timeout,
      config_version = v_existing.config_version + 1,
      sync_status = 'pending'
    where id = v_existing.id
    returning * into v_updated;
  end if;

  -- Evaluasi ulang last_obstacle_level pada devices secara konsisten
  if v_device.last_sensor_status = 'normal'
     and v_device.last_distance_cm is not null
     and v_device.last_distance_cm >= 2
     and v_device.last_distance_cm <= 400 then
    if v_device.last_distance_cm <= p_danger_distance_cm then
      v_next_level := 'danger';
    elsif v_device.last_distance_cm <= p_warning_distance_cm then
      v_next_level := 'warning';
    else
      v_next_level := 'safe';
    end if;
  else
    v_next_level := 'unknown';
  end if;

  if v_next_level is distinct from v_device.last_obstacle_level then
    update public.devices
    set last_obstacle_level = v_next_level
    where id = p_device_id;
  end if;

  -- Catat riwayat perubahan konfigurasi di transaksi yang sama
  insert into public.device_events (
    device_id,
    event_type,
    severity,
    message
  )
  values (
    p_device_id,
    'config_updated',
    'info',
    format(
      'Pengaturan batas jarak diubah (Waspada ≤ %s cm, Bahaya ≤ %s cm, Interval %s ms, Timeout %s dtk). Menunggu sinkronisasi ke ESP32 (versi #%s).',
      v_updated.warning_distance_cm,
      v_updated.danger_distance_cm,
      v_updated.telemetry_interval_ms,
      v_updated.heartbeat_timeout_seconds,
      v_updated.config_version
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.update_device_settings_atomic(uuid, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.update_device_settings_atomic(uuid, integer, integer, integer, integer)
  to service_role;
