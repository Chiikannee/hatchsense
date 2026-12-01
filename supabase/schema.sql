-- HatchSense.io database schema (run in Supabase: SQL Editor > New query > Run)
create extension if not exists pgcrypto;

-- 1. Profiles (one per Supabase Auth user) ---------------------------------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text not null default 'Operator',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', 'Operator'))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Devices (ESP32 incubators) ---------------------------------------------
create table public.devices (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references auth.users(id) on delete cascade,
  device_code    text not null unique,
  name           text not null default 'Smart Egg Incubator',
  api_key        text not null unique default encode(gen_random_bytes(24), 'hex'),
  operating_mode text not null default 'AUTO' check (operating_mode in ('AUTO','MANUAL')),
  simulated      boolean not null default true,  -- true until real telemetry arrives
  last_seen      timestamptz,
  created_at     timestamptz not null default now()
);
create index devices_owner_idx on public.devices(owner_id);

-- 3. Control setpoints & actuator state (1 row per device) -------------------
create table public.setpoints (
  device_id            uuid primary key references public.devices(id) on delete cascade,
  temp_min             numeric(4,1) not null default 37.2,
  temp_max             numeric(4,1) not null default 37.8,
  humid_min            numeric(4,1) not null default 50,
  humid_max            numeric(4,1) not null default 60,
  turn_interval_hours  int not null default 2 check (turn_interval_hours between 1 and 12),
  check (temp_min < temp_max),
  check (humid_min < humid_max)
);

create table public.actuator_states (
  device_id   uuid primary key references public.devices(id) on delete cascade,
  heater      boolean not null default false,
  fan         boolean not null default false,
  humidifier  boolean not null default false,
  servo_angle int not null default 0 check (servo_angle between -90 and 90),
  updated_at  timestamptz not null default now()
);

-- 4. Incubation batches --------------------------------------------------------
create table public.batches (
  id         uuid primary key default gen_random_uuid(),
  device_id  uuid not null references public.devices(id) on delete cascade,
  batch_no   int  not null default 1,
  species    text not null default 'Chicken',
  egg_count  int  not null default 6 check (egg_count between 1 and 24),
  total_days int  not null default 21 check (total_days between 1 and 60),
  started_at date not null default current_date,
  status     text not null default 'ACTIVE' check (status in ('ACTIVE','COMPLETED')),
  created_at timestamptz not null default now()
);
create index batches_device_idx on public.batches(device_id, created_at desc);

-- 5. Telemetry, events and alerts ----------------------------------------------
create table public.readings (
  id          bigint generated always as identity primary key,
  device_id   uuid not null references public.devices(id) on delete cascade,
  temperature numeric(5,2) not null,
  humidity    numeric(5,2) not null,
  water_level numeric(5,1),
  created_at  timestamptz not null default now()
);
create index readings_device_time_idx on public.readings(device_id, created_at desc);

create table public.device_events (
  id         bigint generated always as identity primary key,
  device_id  uuid not null references public.devices(id) on delete cascade,
  event_type text not null,
  message    text not null,
  source     text not null default 'SYSTEM' check (source in ('AUTO','MANUAL','DEVICE','SYSTEM')),
  created_at timestamptz not null default now()
);
create index events_device_time_idx on public.device_events(device_id, created_at desc);

create table public.alerts (
  id          uuid primary key default gen_random_uuid(),
  device_id   uuid not null references public.devices(id) on delete cascade,
  severity    text not null check (severity in ('INFO','WARNING','CRITICAL')),
  category    text not null,
  title       text not null,
  status      text not null default 'ACTIVE' check (status in ('ACTIVE','RESOLVED')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index alerts_device_idx on public.alerts(device_id, created_at desc);
-- only one ACTIVE alert per category per device (prevents duplicates)
create unique index alerts_one_active_idx on public.alerts(device_id, category) where status = 'ACTIVE';

-- 6. Row Level Security ---------------------------------------------------------
-- The Express API uses the service-role key (bypasses RLS). These policies protect
-- the data if someone ever queries Supabase directly with a user token.
create or replace function public.owns_device(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.devices where id = d and owner_id = auth.uid())
$$;

alter table public.profiles        enable row level security;
alter table public.devices         enable row level security;
alter table public.setpoints       enable row level security;
alter table public.actuator_states enable row level security;
alter table public.batches         enable row level security;
alter table public.readings        enable row level security;
alter table public.device_events   enable row level security;
alter table public.alerts          enable row level security;

create policy "own profile"   on public.profiles        for select using (id = auth.uid());
create policy "own devices"   on public.devices         for select using (owner_id = auth.uid());
create policy "own setpoints" on public.setpoints       for select using (public.owns_device(device_id));
create policy "own actuators" on public.actuator_states for select using (public.owns_device(device_id));
create policy "own batches"   on public.batches         for select using (public.owns_device(device_id));
create policy "own readings"  on public.readings        for select using (public.owns_device(device_id));
create policy "own events"    on public.device_events   for select using (public.owns_device(device_id));
create policy "own alerts"    on public.alerts          for select using (public.owns_device(device_id));
