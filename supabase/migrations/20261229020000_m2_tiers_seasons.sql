-- M2 tiers, levels, and seasons. File only; do not apply to the live project.

alter table public.safes
  add column if not exists xp integer not null default 0,
  add column if not exists rank_points integer not null default 0,
  add column if not exists season_cosmetic text;

-- Clients still cannot write these columns. The existing safe-write trigger
-- already rejects economy changes from authenticated clients.
