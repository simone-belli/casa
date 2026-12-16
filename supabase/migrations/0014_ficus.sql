-- Casa: where we live (a Casa setting) and Ficus, the indoor plants section.
-- Run once in the Supabase SQL editor after 0013_recipe_favourites.sql.
-- Safe to run again.

-- ---------------------------------------------------------------------------
-- Where we live: shared by every section. Ficus uses the hemisphere for the
-- seasons and the climate for the plants' care.
-- ---------------------------------------------------------------------------

alter table public.household_settings
  add column if not exists location_name text not null default 'Sydney, Australia',
  add column if not exists hemisphere text not null default 'south' check (hemisphere in ('north', 'south')),
  add column if not exists climate text not null default 'Humid subtropical: hot, humid summers and mild winters',
  add column if not exists time_zone text not null default 'Australia/Sydney';

-- ---------------------------------------------------------------------------
-- Plants.
-- ---------------------------------------------------------------------------

create table if not exists public.plants (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (length(trim(nickname)) > 0),
  species text,
  common_name text,
  room text not null default '',
  -- How much light its spot gets.
  window_direction text not null default 'none'
    check (window_direction in ('north', 'east', 'south', 'west', 'none')),
  window_distance text not null default 'near' check (window_distance in ('sill', 'near', 'far')),
  direct_sun boolean not null default false,
  pot_size text not null default 'medium' check (pot_size in ('small', 'medium', 'large')),
  has_drainage boolean not null default true,
  -- Claude's care profile (see src/lib/ficus/types.ts).
  care_profile jsonb,
  -- Watering intervals changed by hand or learned, by season:
  -- {"summer": {"days": 10, "source": "ours"}, ...}.
  water_overrides jsonb not null default '{}'::jsonb,
  -- The last time each job was done (dates in the household's time zone).
  last_watered_on date,
  last_moist_on date,
  last_fed_on date,
  last_repotted_on date,
  last_rotated_on date,
  -- Answers in a row, for adjusting the watering interval.
  moist_streak smallint not null default 0,
  dry_streak smallint not null default 0,
  -- The latest photo, shown in the lists.
  cover_photo text,
  archived_at timestamptz,
  created_on date not null default current_date,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.touch_plant_updated()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  new.updated_by = coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

drop trigger if exists plants_touch_updated on public.plants;
create trigger plants_touch_updated
  before update on public.plants
  for each row execute function public.touch_plant_updated();

-- ---------------------------------------------------------------------------
-- Plant doctor visits: a conversation about a plant that looks unwell.
-- ---------------------------------------------------------------------------

create table if not exists public.plant_doctor_visits (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null references public.plants (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'resolved')),
  -- The conversation: [{"role": "user" | "doctor", "text": ..., "photos": [...], "at": ...}].
  messages jsonb not null default '[]'::jsonb,
  -- The latest diagnosis (see src/lib/ficus/types.ts).
  diagnosis jsonb,
  -- When to look again, and what for; cleared once the follow-up is done.
  follow_up_on date,
  follow_up_note text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists plant_doctor_visits_plant_idx on public.plant_doctor_visits (plant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Photos: each plant's dated timeline.
-- ---------------------------------------------------------------------------

create table if not exists public.plant_photos (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null references public.plants (id) on delete cascade,
  -- Object path in the plant-photos bucket.
  path text not null,
  taken_on date not null default current_date,
  doctor_visit_id uuid references public.plant_doctor_visits (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists plant_photos_plant_idx on public.plant_photos (plant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- History: everything that happened to a plant.
-- ---------------------------------------------------------------------------

create table if not exists public.plant_events (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null references public.plants (id) on delete cascade,
  kind text not null check (kind in (
    'watered', 'very_dry', 'still_moist', 'fed', 'repotted', 'rotated',
    'follow_up', 'moved', 'interval_changed', 'note'
  )),
  -- The round the job was on, if any.
  round_date date,
  -- The date it happened (household's time zone).
  done_on date not null default current_date,
  detail jsonb,
  done_by uuid references auth.users (id) on delete set null default auth.uid(),
  done_at timestamptz not null default now()
);

create index if not exists plant_events_plant_idx on public.plant_events (plant_id, done_at desc);
create index if not exists plant_events_round_idx on public.plant_events (round_date);

-- ---------------------------------------------------------------------------
-- Rounds: which Agenda task each round has.
-- ---------------------------------------------------------------------------

create table if not exists public.ficus_rounds (
  round_date date primary key,
  agenda_item_id uuid not null,
  -- Set once every job on the round is done (in Ficus or by ticking the task).
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Settings (shared, a single row).
-- ---------------------------------------------------------------------------

create table if not exists public.ficus_settings (
  id smallint primary key default 1 check (id = 1),
  -- 0 = Sunday … 6 = Saturday.
  round_weekday smallint not null default 6 check (round_weekday between 0 and 6),
  round_time text not null default '09:00' check (round_time ~ '^\d{2}:\d{2}$'),
  midweek_weekday smallint not null default 3 check (midweek_weekday between 0 and 6),
  reminders boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.ficus_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Security: both members read and change everything.
-- ---------------------------------------------------------------------------

alter table public.plants enable row level security;
alter table public.plant_doctor_visits enable row level security;
alter table public.plant_photos enable row level security;
alter table public.plant_events enable row level security;
alter table public.ficus_rounds enable row level security;
alter table public.ficus_settings enable row level security;

drop policy if exists "members manage plants" on public.plants;
create policy "members manage plants" on public.plants
  for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists "members manage plant_doctor_visits" on public.plant_doctor_visits;
create policy "members manage plant_doctor_visits" on public.plant_doctor_visits
  for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists "members manage plant_photos" on public.plant_photos;
create policy "members manage plant_photos" on public.plant_photos
  for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists "members manage plant_events" on public.plant_events;
create policy "members manage plant_events" on public.plant_events
  for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists "members manage ficus_rounds" on public.ficus_rounds;
create policy "members manage ficus_rounds" on public.ficus_rounds
  for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists "members read ficus_settings" on public.ficus_settings;
create policy "members read ficus_settings" on public.ficus_settings
  for select to authenticated using (public.is_member());
drop policy if exists "members update ficus_settings" on public.ficus_settings;
create policy "members update ficus_settings" on public.ficus_settings
  for update to authenticated using (public.is_member()) with check (public.is_member());

-- Live updates on both phones.
do $$
declare
  t text;
begin
  foreach t in array array['plants', 'plant_events', 'plant_doctor_visits', 'plant_photos', 'ficus_rounds', 'ficus_settings'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Plant photos (private bucket).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('plant-photos', 'plant-photos', false)
on conflict (id) do nothing;

drop policy if exists "members read plant photos" on storage.objects;
create policy "members read plant photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'plant-photos' and public.is_member());
drop policy if exists "members upload plant photos" on storage.objects;
create policy "members upload plant photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'plant-photos' and public.is_member());
drop policy if exists "members delete plant photos" on storage.objects;
create policy "members delete plant photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'plant-photos' and public.is_member());
