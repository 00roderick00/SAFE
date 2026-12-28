import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const LOCKDOWN = readFileSync(join(here, '../../migrations/20261228100000_lock_down_client_writes.sql'), 'utf8');
const ECONOMY = readFileSync(join(here, '../../migrations/20261228110000_stage1_valuables_economy.sql'), 'utf8');

describe('client write lockdown migration', () => {
  it('drops the owner-all safe policy and freezes economy columns', () => {
    expect(LOCKDOWN).toContain('drop policy if exists "safes_self_all"');
    expect(LOCKDOWN).toContain('safes_self_update_loadout');
    expect(LOCKDOWN).toContain('grant update (security_loadout, updated_at)');
    expect(LOCKDOWN).toContain('safe_economy_fields_are_server_owned');
  });

  it('revokes token-writing RPCs from browser roles', () => {
    expect(LOCKDOWN).toMatch(/revoke all on function public\.insert_ledger/);
    expect(LOCKDOWN).toMatch(/revoke all on function public\.settle_attack/);
    expect(LOCKDOWN).toContain('to service_role');
  });
});

describe('stage 1 valuables migration', () => {
  it('adds valuables, shield, revenge and a working cooldown write', () => {
    expect(ECONOMY).toContain('add column if not exists valuables');
    expect(ECONOMY).toContain('shield_until');
    expect(ECONOMY).toContain('revenge_rights');
    expect(ECONOMY).toContain('last_attacked_at = now()');
    expect(ECONOMY).toContain('insert_valuables_ledger');
  });
});
