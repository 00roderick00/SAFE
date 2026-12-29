-- M1 daily loop. Files only: do not apply this to the live project from
-- the agent. Tickets and the first-win day are server-owned columns.

alter table public.safes
  add column if not exists raid_tickets integer not null default 5,
  add column if not exists tickets_updated_at timestamptz not null default now(),
  add column if not exists last_first_win_on date,
  add column if not exists first_seen_at timestamptz not null default now(),
  add column if not exists first_defence_held boolean not null default false;

alter table public.attacks
  add column if not exists locks_cracked integer not null default 0,
  add column if not exists lock_count integer not null default 0;

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  event text not null,
  props jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.analytics_events enable row level security;

drop policy if exists "analytics_self_insert" on public.analytics_events;
create policy "analytics_self_insert"
  on public.analytics_events for insert
  with check (user_id = auth.uid());

drop policy if exists "analytics_self_select" on public.analytics_events;
create policy "analytics_self_select"
  on public.analytics_events for select
  using (user_id = auth.uid());

revoke all on public.analytics_events from anon, authenticated;
grant select, insert on public.analytics_events to authenticated;
