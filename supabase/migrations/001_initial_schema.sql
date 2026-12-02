-- ============================================================================
-- Smart Blind Stick IoT - Initial Database Schema & RLS Policies
-- Hardware scope: ESP32 DevKit, HC-SR04, Buzzer (+ optional NPN 2N2222),
--                 18650 3.7V Battery + TP4056 + Step-up 5V (no battery sensor,
--                 no GPS, no vibration motor, no 1N4007 diode).
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- Helper trigger function: auto-update updated_at
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles: informasi akun pendamping / keluarga
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text,
  phone text,
  role text not null default 'pendamping',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Auto-create profile when a new user registers via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, 'Pendamping'), '@', 1)),
    new.email,
    new.raw_user_meta_data ->> 'phone'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. devices: informasi perangkat ESP32 Smart Blind Stick
-- ----------------------------------------------------------------------------
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  device_code text not null unique,
  name text not null,
  api_key_hash text not null,
  api_key_prefix text not null,
  firmware_version text,
  is_online boolean not null default false,
  wifi_status text not null default 'unknown'
    check (wifi_status in ('connected', 'disconnected', 'reconnecting', 'unknown')),
  last_distance_cm numeric(6, 2)
    check (last_distance_cm is null or (last_distance_cm >= 0 and last_distance_cm <= 500)),
  last_sensor_status text not null default 'unavailable'
    check (last_sensor_status in ('normal', 'out_of_range', 'unavailable', 'error')),
  last_buzzer_active boolean not null default false,
  last_obstacle_level text not null default 'unknown'
    check (last_obstacle_level in ('safe', 'warning', 'danger', 'unknown')),
  last_seen_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_devices_user_id on public.devices (user_id);
create index if not exists idx_devices_device_code on public.devices (device_code);

drop trigger if exists trg_devices_updated_at on public.devices;
create trigger trg_devices_updated_at
  before update on public.devices
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. device_settings: konfigurasi batas jarak peringatan & sinkronisasi ESP32
-- ----------------------------------------------------------------------------
create table if not exists public.device_settings (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null unique references public.devices (id) on delete cascade,
  warning_distance_cm integer not null default 100
    check (warning_distance_cm between 20 and 400),
  danger_distance_cm integer not null default 50
    check (danger_distance_cm between 10 and 300 and danger_distance_cm < warning_distance_cm),
  telemetry_interval_ms integer not null default 2000
    check (telemetry_interval_ms between 500 and 60000),
  heartbeat_timeout_seconds integer not null default 30
    check (heartbeat_timeout_seconds between 10 and 300),
  config_version integer not null default 1 check (config_version >= 1),
  synced_config_version integer not null default 0 check (synced_config_version >= 0),
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'failed')),
  last_synced_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_device_settings_device_id on public.device_settings (device_id);

drop trigger if exists trg_device_settings_updated_at on public.device_settings;
create trigger trg_device_settings_updated_at
  before update on public.device_settings
  for each row execute function public.set_updated_at();

-- Auto-create default device_settings row when a device is inserted
create or replace function public.handle_new_device_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.device_settings (device_id)
  values (new.id)
  on conflict (device_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_device_created on public.devices;
create trigger on_device_created
  after insert on public.devices
  for each row execute function public.handle_new_device_settings();

-- ----------------------------------------------------------------------------
-- 4. sensor_readings: data pembacaan sensor ultrasonik HC-SR04
-- ----------------------------------------------------------------------------
create table if not exists public.sensor_readings (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices (id) on delete cascade,
  distance_cm numeric(6, 2)
    check (distance_cm is null or (distance_cm >= 0 and distance_cm <= 500)),
  obstacle_level text not null
    check (obstacle_level in ('safe', 'warning', 'danger', 'unknown')),
  buzzer_active boolean not null default false,
  sensor_status text not null
    check (sensor_status in ('normal', 'out_of_range', 'unavailable', 'error')),
  wifi_status text not null default 'connected'
    check (wifi_status in ('connected', 'disconnected', 'reconnecting', 'unknown')),
  recorded_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_sensor_readings_device_time
  on public.sensor_readings (device_id, recorded_at desc);

-- ----------------------------------------------------------------------------
-- 5. device_events: riwayat deteksi halangan, buzzer, koneksi, & konfigurasi
-- ----------------------------------------------------------------------------
create table if not exists public.device_events (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices (id) on delete cascade,
  event_type text not null check (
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
      'config_synced'
    )
  ),
  severity text not null default 'info'
    check (severity in ('normal', 'warning', 'danger', 'info')),
  message text not null,
  distance_cm numeric(6, 2)
    check (distance_cm is null or (distance_cm >= 0 and distance_cm <= 500)),
  buzzer_active boolean,
  sensor_status text
    check (sensor_status is null or sensor_status in ('normal', 'out_of_range', 'unavailable', 'error')),
  wifi_status text
    check (wifi_status is null or wifi_status in ('connected', 'disconnected', 'reconnecting', 'unknown')),
  occurred_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_device_events_device_time
  on public.device_events (device_id, occurred_at desc);
create index if not exists idx_device_events_type
  on public.device_events (device_id, event_type, occurred_at desc);

-- ----------------------------------------------------------------------------
-- Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.devices enable row level security;
alter table public.device_settings enable row level security;
alter table public.sensor_readings enable row level security;
alter table public.device_events enable row level security;

-- profiles policies
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- devices policies
drop policy if exists "devices_select_own" on public.devices;
create policy "devices_select_own"
  on public.devices for select
  using (auth.uid() = user_id);

drop policy if exists "devices_insert_own" on public.devices;
create policy "devices_insert_own"
  on public.devices for insert
  with check (auth.uid() = user_id);

drop policy if exists "devices_update_own" on public.devices;
create policy "devices_update_own"
  on public.devices for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "devices_delete_own" on public.devices;
create policy "devices_delete_own"
  on public.devices for delete
  using (auth.uid() = user_id);

-- device_settings policies
drop policy if exists "device_settings_select_own" on public.device_settings;
create policy "device_settings_select_own"
  on public.device_settings for select
  using (
    exists (
      select 1 from public.devices d
      where d.id = device_settings.device_id
        and d.user_id = auth.uid()
    )
  );

drop policy if exists "device_settings_insert_own" on public.device_settings;
create policy "device_settings_insert_own"
  on public.device_settings for insert
  with check (
    exists (
      select 1 from public.devices d
      where d.id = device_settings.device_id
        and d.user_id = auth.uid()
    )
  );

drop policy if exists "device_settings_update_own" on public.device_settings;
create policy "device_settings_update_own"
  on public.device_settings for update
  using (
    exists (
      select 1 from public.devices d
      where d.id = device_settings.device_id
        and d.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.devices d
      where d.id = device_settings.device_id
        and d.user_id = auth.uid()
    )
  );

-- sensor_readings policies (users read own device readings; ESP32 writes via server API)
drop policy if exists "sensor_readings_select_own" on public.sensor_readings;
create policy "sensor_readings_select_own"
  on public.sensor_readings for select
  using (
    exists (
      select 1 from public.devices d
      where d.id = sensor_readings.device_id
        and d.user_id = auth.uid()
    )
  );

-- device_events policies (users read own events; insert allowed for config_updated / offline checks on own device)
drop policy if exists "device_events_select_own" on public.device_events;
create policy "device_events_select_own"
  on public.device_events for select
  using (
    exists (
      select 1 from public.devices d
      where d.id = device_events.device_id
        and d.user_id = auth.uid()
    )
  );

drop policy if exists "device_events_insert_own" on public.device_events;
create policy "device_events_insert_own"
  on public.device_events for insert
  with check (
    exists (
      select 1 from public.devices d
      where d.id = device_events.device_id
        and d.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- Supabase Realtime Publication
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'devices'
  ) then
    alter publication supabase_realtime add table public.devices;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'device_settings'
  ) then
    alter publication supabase_realtime add table public.device_settings;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sensor_readings'
  ) then
    alter publication supabase_realtime add table public.sensor_readings;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'device_events'
  ) then
    alter publication supabase_realtime add table public.device_events;
  end if;
end $$;
