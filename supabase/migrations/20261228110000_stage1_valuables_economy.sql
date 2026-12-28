-- Stage 1 valuables economy.
--
-- Tokens (safes.balance) remain the stake wallet.
-- Valuables (safes.valuables) sit in the safe and are what raids steal.
-- Also records cooldown, post-raid shield, revenge rights, and daily loss.

begin;

alter table public.safes
  add column if not exists valuables integer not null default 0 check (valuables >= 0),
  add column if not exists safe_tier integer not null default 1 check (safe_tier between 1 and 4),
  add column if not exists shield_until timestamptz;

comment on column public.safes.balance is 'Tokens: earned stake wallet. Raiders spend these to attack.';
comment on column public.safes.valuables is 'Valuables kept in the safe. Successful raids steal these, not tokens.';
comment on column public.safes.safe_tier is 'Safe tier 1-4. Higher tiers have a lower per-raid loss percentage.';
comment on column public.safes.shield_until is 'After a successful raid the defender cannot be raided until this time.';

-- Existing vaults keep their token balance and receive matching valuables
-- so a playtest account still has something to defend.
update public.safes
  set valuables = balance
  where valuables = 0 and balance > 0;

create table if not exists public.valuables_ledger (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  delta       integer not null,
  reason      text not null,
  ref_type    text,
  ref_id      uuid,
  created_at  timestamptz not null default now()
);

create index if not exists valuables_ledger_user_created_idx
  on public.valuables_ledger (user_id, created_at desc);

alter table public.valuables_ledger enable row level security;
drop policy if exists "valuables_ledger_self_select" on public.valuables_ledger;
create policy "valuables_ledger_self_select"
  on public.valuables_ledger for select
  using (user_id = auth.uid());

create table if not exists public.revenge_rights (
  id               uuid primary key default gen_random_uuid(),
  defender_id      uuid not null references public.profiles(id) on delete cascade,
  attacker_id      uuid not null references public.profiles(id) on delete cascade,
  source_attack_id uuid not null references public.attacks(id) on delete cascade,
  expires_at       timestamptz not null,
  used_at          timestamptz,
  created_at       timestamptz not null default now()
);

create index if not exists revenge_rights_defender_idx
  on public.revenge_rights (defender_id, expires_at desc)
  where used_at is null;

alter table public.revenge_rights enable row level security;
drop policy if exists "revenge_rights_self_select" on public.revenge_rights;
create policy "revenge_rights_self_select"
  on public.revenge_rights for select
  using (defender_id = auth.uid() or attacker_id = auth.uid());

create or replace function public.insert_valuables_ledger(
  p_user_id  uuid,
  p_delta    integer,
  p_reason   text,
  p_ref_type text,
  p_ref_id   uuid
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id bigint;
begin
  insert into public.valuables_ledger (user_id, delta, reason, ref_type, ref_id)
    values (p_user_id, p_delta, p_reason, p_ref_type, p_ref_id)
    returning id into new_id;

  update public.safes
    set valuables = greatest(0, valuables + p_delta),
        updated_at = now()
    where owner_id = p_user_id;

  return new_id;
end $$;

revoke all on function public.insert_valuables_ledger(uuid, integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.insert_valuables_ledger(uuid, integer, text, text, uuid) to service_role;

-- Raid-legal starter defence: every lock is server-verifiable.
create or replace function public.default_security_loadout()
returns jsonb
language sql
immutable
as $$
  select '{
    "modules": [
      {"id":"starter-slot-0","type":"keypad","difficulty":0.3,"weight":1.0,
       "name":"Keypad","description":"Enter the code sequence"},
      {"id":"starter-slot-1","type":"pattern","difficulty":0.3,"weight":1.0,
       "name":"Pattern Lock","description":"Draw the correct pattern"},
      {"id":"starter-slot-2","type":"combination","difficulty":0.3,"weight":1.1,
       "name":"Combo Dial","description":"Spin left-right-left"}
    ],
    "effectiveScore": 27.68
  }'::jsonb;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  new_safe_id uuid;
begin
  insert into public.profiles (id, handle)
    values (new.id, coalesce(new.raw_user_meta_data->>'handle', split_part(new.email, '@', 1)))
    on conflict (id) do nothing;

  insert into public.safes (owner_id, balance, valuables, security_loadout)
    values (new.id, 1000, 1000, public.default_security_loadout())
    on conflict (owner_id) do nothing
    returning id into new_safe_id;

  if new_safe_id is not null then
    insert into public.ledger (user_id, delta, reason, ref_type, ref_id)
      values (new.id, 1000, 'initial_grant', 'signup', new.id);
    insert into public.valuables_ledger (user_id, delta, reason, ref_type, ref_id)
      values (new.id, 1000, 'initial_grant', 'signup', new.id);
  end if;

  return new;
end $$;

-- Backfill practice-only starter locks on existing safes.
update public.safes
  set security_loadout = public.default_security_loadout(),
      updated_at = now()
  where security_loadout = '{
    "modules": [
      {"id":"starter-slot-0","type":"keypad","difficulty":0.3,"weight":1.0,
       "name":"Keypad","description":"Enter the code sequence"},
      {"id":"starter-slot-1","type":"slider","difficulty":0.3,"weight":0.9,
       "name":"Slider","description":"Slide to unlock"},
      {"id":"starter-slot-2","type":"memorymatch","difficulty":0.3,"weight":1.1,
       "name":"Memory","description":"Match the pairs"}
    ],
    "effectiveScore": 27.68
  }'::jsonb
     or exists (
       select 1
       from jsonb_array_elements(security_loadout->'modules') m
       where coalesce(m#>>'{customConfig,mode}', '') <> 'dsl_program'
         and coalesce(m->>'type', '') not in ('keypad','colorcode','combination','pattern','safedial','chesspuzzle')
     );

-- Public snapshots now expose valuables (what a raid can steal) and shield.
drop view if exists public.public_safe_snapshots;
create or replace view public.public_safe_snapshots as
  select
    s.id,
    s.owner_id,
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

-- Extend settlement so cooldown, shield, valuables and revenge land
-- in the same transaction as the token ledger.
drop function if exists public.settle_attack(uuid, attack_status, integer, integer, jsonb, jsonb, uuid[], uuid, integer);

create or replace function public.settle_attack(
  p_attack_id            uuid,
  p_status               attack_status,
  p_loot                 integer,
  p_platform_fee         integer,
  p_result_rows          jsonb,
  p_ledger               jsonb,
  p_play_game_ids        uuid[],
  p_insurance_policy_id  uuid,
  p_insurance_new_claims integer,
  p_valuables_ledger     jsonb default '[]'::jsonb,
  p_mark_cooldown        boolean default false,
  p_shield_seconds       integer default 0,
  p_revenge_attacker     uuid default null,
  p_revenge_defender     uuid default null,
  p_revenge_seconds      integer default 0
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attacker uuid;
  v_defender_safe uuid;
  v_is_bot boolean;
  v_entry jsonb;
  v_gid uuid;
  v_balance integer;
begin
  select attacker_id, defender_safe_id, is_bot_target
    into v_attacker, v_defender_safe, v_is_bot
    from attacks
    where id = p_attack_id and status = 'pending'
    for update;
  if not found then
    raise exception 'attack_not_pending' using errcode = 'P0001';
  end if;

  if p_result_rows is not null then
    insert into attack_results (attack_id, module_index, module_type, score, passed, time_spent_ms)
    select p_attack_id,
           (r->>'module_index')::int,
           r->>'module_type',
           (r->>'score')::real,
           (r->>'passed')::boolean,
           (r->>'time_spent_ms')::int
    from jsonb_array_elements(p_result_rows) as r
    on conflict do nothing;
  end if;

  if p_ledger is not null then
    for v_entry in select * from jsonb_array_elements(p_ledger)
    loop
      perform insert_ledger(
        case when v_entry->>'user_id' is null then null
             else (v_entry->>'user_id')::uuid end,
        (v_entry->>'delta')::int,
        (v_entry->>'reason')::ledger_reason,
        v_entry->>'ref_type',
        case when v_entry->>'ref_id' is null then null
             else (v_entry->>'ref_id')::uuid end
      );
    end loop;
  end if;

  if p_valuables_ledger is not null then
    for v_entry in select * from jsonb_array_elements(p_valuables_ledger)
    loop
      perform insert_valuables_ledger(
        (v_entry->>'user_id')::uuid,
        (v_entry->>'delta')::int,
        v_entry->>'reason',
        v_entry->>'ref_type',
        case when v_entry->>'ref_id' is null then null
             else (v_entry->>'ref_id')::uuid end
      );
    end loop;
  end if;

  if p_insurance_policy_id is not null then
    update insurance_policies
      set claims_remaining = p_insurance_new_claims
      where id = p_insurance_policy_id;
  end if;

  if p_play_game_ids is not null then
    foreach v_gid in array p_play_game_ids
    loop
      update custom_games
        set plays = plays + 1, updated_at = now()
        where id = v_gid;
    end loop;
  end if;

  if p_mark_cooldown and v_defender_safe is not null and not v_is_bot then
    update safes
      set last_attacked_at = now(),
          updated_at = now()
      where id = v_defender_safe;
  end if;

  if p_status = 'won' and v_defender_safe is not null and not v_is_bot then
    if p_shield_seconds > 0 then
      update safes
        set shield_until = now() + make_interval(secs => p_shield_seconds),
            updated_at = now()
        where id = v_defender_safe;
    end if;
    if p_revenge_attacker is not null and p_revenge_defender is not null and p_revenge_seconds > 0 then
      insert into revenge_rights (defender_id, attacker_id, source_attack_id, expires_at)
        values (
          p_revenge_defender,
          p_revenge_attacker,
          p_attack_id,
          now() + make_interval(secs => p_revenge_seconds)
        );
    end if;
  end if;

  update attacks
    set status = p_status,
        loot = p_loot,
        platform_fee = p_platform_fee,
        resolved_at = now()
    where id = p_attack_id;

  select balance into v_balance from safes where owner_id = v_attacker;
  return v_balance;
end $$;

revoke all on function public.settle_attack(uuid, attack_status, integer, integer, jsonb, jsonb, uuid[], uuid, integer, jsonb, boolean, integer, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.settle_attack(uuid, attack_status, integer, integer, jsonb, jsonb, uuid[], uuid, integer, jsonb, boolean, integer, uuid, uuid, integer) to service_role;

commit;
