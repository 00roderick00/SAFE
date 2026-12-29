-- M4 friends and alert preferences. File only.

create table if not exists public.friend_pairs (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  invitee_id uuid references public.profiles(id) on delete cascade,
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

alter table public.friend_pairs enable row level security;
drop policy if exists "friend_pairs_member_select" on public.friend_pairs;
create policy "friend_pairs_member_select"
  on public.friend_pairs for select
  using (inviter_id = auth.uid() or invitee_id = auth.uid());

revoke insert, update, delete on public.friend_pairs from anon, authenticated;
grant select on public.friend_pairs to authenticated;
