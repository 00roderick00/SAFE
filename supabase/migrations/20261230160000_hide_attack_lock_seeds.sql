-- Raiders can read their own attack rows, but not the lock seeds that
-- would let them compute every answer without playing.

alter table public.attacks
  add column if not exists lock_progress jsonb not null default '{}'::jsonb;

revoke select on public.attacks from anon, authenticated;
grant select (
  id,
  attacker_id,
  defender_safe_id,
  is_bot_target,
  bot_target,
  stake,
  status,
  loot,
  platform_fee,
  loadout_snapshot,
  created_at,
  resolved_at,
  locks_cracked,
  lock_count
) on public.attacks to authenticated;
