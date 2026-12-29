-- M3 lock workshop. File only. No photo locks.

create table if not exists public.player_locks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  lock_type text not null,
  name text not null,
  difficulty real not null,
  seed text not null,
  live boolean not null default false,
  rank integer not null default 0,
  holds integer not null default 0,
  raids integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.player_locks enable row level security;
drop policy if exists "player_locks_self_select" on public.player_locks;
create policy "player_locks_self_select" on public.player_locks for select using (owner_id = auth.uid());
revoke insert, update, delete on public.player_locks from anon, authenticated;
grant select on public.player_locks to authenticated;
