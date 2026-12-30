-- Public target and leaderboard reads should not expose account ids.
-- Safe ids stay, because raids already address a vault by that opaque id.

drop view if exists public.public_safe_snapshots;
create view public.public_safe_snapshots as
  select
    s.id,
    s.balance,
    s.valuables,
    s.safe_tier,
    s.security_loadout,
    s.last_attacked_at,
    s.updated_at,
    s.exposed_until,
    s.shield_until,
    p.handle
  from safes s
  join profiles p on p.id = s.owner_id
  where s.valuables > 0 or s.balance > 0;

grant select on public.public_safe_snapshots to authenticated;

drop view if exists public.public_profiles;
create view public.public_profiles as
  select id, handle, mmr from profiles;

grant select on public.public_profiles to authenticated;
revoke select on public.public_profiles from anon;
