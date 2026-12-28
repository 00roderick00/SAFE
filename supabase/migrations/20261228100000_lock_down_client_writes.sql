-- Stage 1 safety: players cannot rewrite economy state from the browser.
--
-- Confirmed holes in the previous rulebook:
--   * safes_self_all let the owner UPDATE the whole vault row, including
--     balance and exposure.
--   * insert_ledger / settle_attack are SECURITY DEFINER and were
--     executable by PUBLIC, so a signed-in client could mint tokens.
--   * profiles_self_update let a player rewrite MMR.
--   * custom_games_owner_all let a creator flip status to live.
--
-- After this migration:
--   * Clients may SELECT their own safe and UPDATE only security_loadout.
--   * Economy columns are frozen for authenticated clients by trigger.
--   * Token-writing RPCs are service_role only.
--   * Profile updates are limited to handle + migrated_from_local.
--   * Custom-game writes from the client are revoked; Edge Functions own them.

begin;

-- ----- safes: read own row; write loadout only ----------------------
drop policy if exists "safes_self_all" on public.safes;
drop policy if exists "safes_self_select" on public.safes;
drop policy if exists "safes_self_update_loadout" on public.safes;

create policy "safes_self_select"
  on public.safes for select
  using (owner_id = auth.uid());

create policy "safes_self_update_loadout"
  on public.safes for update
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

revoke insert, update, delete on public.safes from anon, authenticated;
grant select on public.safes to authenticated;
grant update (security_loadout, updated_at) on public.safes to authenticated;

create or replace function public.enforce_safe_client_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Edge Functions use the service role and may settle raids / exposure.
  if auth.role() = 'service_role' or current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  if new.owner_id is distinct from old.owner_id
     or new.balance is distinct from old.balance
     or new.exposed_until is distinct from old.exposed_until
     or new.last_attacked_at is distinct from old.last_attacked_at
     or new.id is distinct from old.id then
    raise exception 'safe_economy_fields_are_server_owned';
  end if;

  -- valuables / tier / shield exist after the Stage 1 economy migration.
  if to_jsonb(new) ? 'valuables' and (to_jsonb(new)->'valuables') is distinct from (to_jsonb(old)->'valuables') then
    raise exception 'safe_economy_fields_are_server_owned';
  end if;
  if to_jsonb(new) ? 'safe_tier' and (to_jsonb(new)->'safe_tier') is distinct from (to_jsonb(old)->'safe_tier') then
    raise exception 'safe_economy_fields_are_server_owned';
  end if;
  if to_jsonb(new) ? 'shield_until' and (to_jsonb(new)->'shield_until') is distinct from (to_jsonb(old)->'shield_until') then
    raise exception 'safe_economy_fields_are_server_owned';
  end if;

  return new;
end $$;

drop trigger if exists safes_enforce_client_writes on public.safes;
create trigger safes_enforce_client_writes
  before update on public.safes
  for each row execute function public.enforce_safe_client_writes();

-- ----- profiles: handle only ----------------------------------------
drop policy if exists "profiles_self_update" on public.profiles;
create policy "profiles_self_update"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid());

revoke update on public.profiles from anon, authenticated;
grant update (handle, migrated_from_local, updated_at) on public.profiles to authenticated;

create or replace function public.enforce_profile_client_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if new.mmr is distinct from old.mmr or new.id is distinct from old.id then
    raise exception 'profile_mmr_is_server_owned';
  end if;
  return new;
end $$;

drop trigger if exists profiles_enforce_client_writes on public.profiles;
create trigger profiles_enforce_client_writes
  before update on public.profiles
  for each row execute function public.enforce_profile_client_writes();

-- ----- custom games: clients cannot publish themselves --------------
drop policy if exists "custom_games_owner_all" on public.custom_games;
drop policy if exists "custom_games_owner_select" on public.custom_games;
create policy "custom_games_owner_select"
  on public.custom_games for select
  using (creator_id = auth.uid());

revoke insert, update, delete on public.custom_games from anon, authenticated;
grant select on public.custom_games to authenticated;

-- ----- insurance: no client inserts --------------------------------
drop policy if exists "insurance_self_insert" on public.insurance_policies;
revoke insert, update, delete on public.insurance_policies from anon, authenticated;

-- ----- ledger / settlement RPCs: service role only ------------------
revoke all on function public.insert_ledger(uuid, integer, ledger_reason, text, uuid) from public, anon, authenticated;
grant execute on function public.insert_ledger(uuid, integer, ledger_reason, text, uuid) to service_role;

revoke all on function public.settle_attack(uuid, attack_status, integer, integer, jsonb, jsonb, uuid[], uuid, integer) from public, anon, authenticated;
grant execute on function public.settle_attack(uuid, attack_status, integer, integer, jsonb, jsonb, uuid[], uuid, integer) to service_role;

commit;
