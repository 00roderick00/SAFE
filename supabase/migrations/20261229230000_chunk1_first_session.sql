-- Chunk 1 first-session tuning. Files only; do not apply to the live project from this change.
-- Free first raid is enforced in start_attack when the attacker has no prior wins.
-- New-player shield and reward taper live in ECONOMY.firstSession.

alter table public.safes
  add column if not exists first_lock_fitted boolean not null default false;
