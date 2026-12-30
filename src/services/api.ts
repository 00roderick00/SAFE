// Typed wrapper around every server-side call. Stores go through
// this file so payout/balance logic can NEVER be forged client-side —
// the Edge Functions are the source of truth.

import { supabase } from './supabaseClient';
import { isDemoMode } from './demoMode';
import { demoApi } from './demoBackend';
import { clientSupportedModuleTypes } from '../components/minigames/registry';
import { migratePracticeOnlyLoadout, migrateRetiredLoadout } from '../game/roster';
import type { SettledAttackRow } from '../game/history';
import type { LeaderboardSnapshot } from '../game/leaderboard';
import type {
  ModuleType,
  SecurityLoadout,
  SecurityModule,
} from '../types';

// ---------------------------------------------------------------
// Types shared with Edge Functions (kept in sync manually — the
// canonical definition is in supabase/functions/_shared/*.ts).
// ---------------------------------------------------------------

export interface AttackModuleSeed {
  index: number;
  moduleType: ModuleType;
  difficulty: number;
  seed: string;
  /** For custom-game slots: base engine + validated config for the
   *  minigame to consume. */
  baseEngine?: ModuleType;
  config?: unknown;
  mode?: 'engine_config' | 'dsl_program';
  challenge?: import('../types').MiniGameChallenge;
}

export interface AttackStartPayload {
  attackId: string;
  defenderHandle: string;
  isBotTarget: boolean;
  stake: number;
  potentialLoot: number;
  modules: AttackModuleSeed[];
}

export interface SubmitResultPayload {
  attackId: string;
  /** 'voided' = the attack contained a lock this build can't render
   *  (version skew); the stake is refunded and no loot moves. */
  status: 'won' | 'lost' | 'voided';
  loot: number;
  platformFee: number;
  stake: number;
  /** Present on a voided attack: tokens returned to the attacker. */
  stakeRefunded?: number;
  newBalance: number | null;
  modules: { moduleIndex: number; score: number; passed: boolean }[];
}

/** A raid currently running against your safe. */
export interface InFlightAttack {
  attackId: string;
  attackerHandle: string;
  startedAt: string;
  /** Elapsed seconds. COSMETIC — see resolve_defense/index.ts. */
  elapsedSeconds: number;
  lockCount: number;
}

/** A raid against your safe that submit_result has already settled. */
export interface ResolvedAttack {
  attackId: string;
  attackerHandle: string;
  status: string;
  resolvedAt: string;
  stake: number;
  loot: number;
  lootLost: number;
  feeEarned: number;
  locksCracked?: number;
  lockCount?: number;
}

export interface DefenseTickPayload {
  checkedAt: string;
  exposed: boolean;
  exposedUntil: string | null;
  balance: number;
  inFlight: InFlightAttack[];
  resolved: ResolvedAttack[];
}

export interface ExposurePayload {
  exposed: boolean;
  exposedUntil: string | null;
  /** Raids that keep running even though the window is closed. */
  inFlightAttacks: number;
}

export interface SafeSnapshot {
  id: string;
  owner_id: string;
  balance: number;
  security_loadout: SecurityLoadout;
  handle: string | null;
  last_attacked_at: string | null;
}

/**
 * Row returned by the `list_targets` Edge Function. Real safes and
 * seeded bots share this shape; the client should treat the id as
 * an opaque token and always pass it back verbatim to start_attack.
 */
export interface TargetCard {
  id: string;
  handle: string;
  balance: number;
  securityScore: number;
  securityLoadout: SecurityLoadout;
  difficultyBand: 'soft' | 'tricky' | 'brutal';
  lootRange: 'small' | 'moderate' | 'rich';
  attackFee: number;
  isBot: boolean;
  tagline: string | null;
  lastAttackedAt: string | null;
  /** Present on searched targets that are still cooling down — shown
   *  with time remaining instead of being hidden. */
  cooldownRemainingMs?: number;
  /** Present when the safe has no server-verifiable lock, so the
   *  composition rule would force any attack on it to a loss. */
  unattackableReason?: 'no_verifiable_lock';
}

export interface Profile {
  id: string;
  handle: string | null;
  mmr: number;
  migrated_from_local: boolean;
}

export interface CustomGame {
  id: string;
  creator_id: string;
  name: string;
  description: string;
  prompt: string;
  base_engine: string;
  mode: 'engine_config' | 'dsl_program';
  config: Record<string, unknown>;
  dsl_program: Record<string, unknown> | null;
  stated_difficulty: number;
  calibrated_difficulty: number | null;
  calibration_stats: {
    passes: boolean;
    solveRate?: number;
    iterations?: number;
    aiSkill?: number;
    band?: { min: number; max: number };
    reason?: string;
    /** Creator-facing "try this" nudge when the game missed the band. */
    suggestion?: string;
  } | null;
  status: 'draft' | 'calibrating' | 'live' | 'rejected';
  plays: number;
  created_at: string;
}

export interface PublicCustomGame extends CustomGame {
  creator_handle: string | null;
}

export interface GenerateGameResponse {
  /** Null on a dry-run (preview) — nothing is persisted. */
  customGame: CustomGame | null;
  calibration: CustomGame['calibration_stats'];
  moderation?: { safe: boolean; category: string; reason?: string; source: string };
  aiRaw?: string;
  /** True when this was a dry-run difficulty preview, not a publish. */
  preview?: boolean;
}

// ---------------------------------------------------------------
// Function invocations. supabase.functions.invoke wraps the JWT and
// URL for us — no manual fetch/Authorization header needed.
// ---------------------------------------------------------------

async function callFunction<T>(name: string, body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body: body as Record<string, unknown> });
  if (error) throw new Error(`${name}: ${error.message}`);
  if (data && typeof data === 'object' && 'error' in data) {
    throw new Error(`${name}: ${(data as { error: string }).error}`);
  }
  return data as T;
}

export const api = {
  async startAttack(input: { defenderSafeId?: string; botDifficulty?: number }): Promise<AttackStartPayload> {
    if (isDemoMode()) return demoApi.startAttack(input);
    // Declare what THIS build can actually render. start_attack refuses
    // (pre-stake) to deal a loadout containing anything we'd have to
    // show an error for, so a stale frontend can never be charged for
    // an unplayable lock. See PROGRESS-TACTILE.md §7.
    return callFunction<AttackStartPayload>('start_attack', {
      ...input,
      supportedModuleTypes: clientSupportedModuleTypes(),
    });
  },

  async checkLockAnswer(input: { attackId: string; moduleIndex: number; answer: unknown }): Promise<{ passed: boolean; triesLeft?: number; feedback?: string[] }> {
    if (isDemoMode()) return { passed: false };
    return callFunction('check_lock_answer', input);
  },

  async playLock(input: { attackId: string; moduleIndex: number; position?: number; direction?: 'cw' | 'ccw' }): Promise<{
    gridSize?: number;
    pattern?: number[];
    hit?: boolean;
    done?: boolean;
    step?: number;
    total?: number;
    current?: { direction: 'cw' | 'ccw'; num: number } | null;
  }> {
    if (isDemoMode()) return {};
    return callFunction('play_lock', input);
  },

  async submitResult(input: {
    attackId: string;
    results: {
      moduleIndex: number;
      moduleType: string;
      score: number;
      passed: boolean;
      timeSpent: number;
      /** DSL-only: per-tick player directions for server-side replay. */
      inputTrace?: ('up' | 'down' | 'left' | 'right' | 'idle')[];
      /** Seed-answer locks: the player's actual answer (digits string or
       *  int array), server-verified against the seed-derived secret. */
      answer?: string | number[] | string[];
    }[];
  }): Promise<SubmitResultPayload> {
    if (isDemoMode()) return demoApi.submitResult(input);
    return callFunction<SubmitResultPayload>('submit_result', input);
  },

  /** Report-only: never adjudicates, never moves tokens. */
  async resolveDefense(since?: string): Promise<DefenseTickPayload> {
    if (isDemoMode()) return demoApi.resolveDefense();
    return callFunction<DefenseTickPayload>('resolve_defense', since ? { since } : {});
  },

  /**
   * Open or close this safe's exposure window. The DURATION is derived
   * server-side from ECONOMY.heistDuration — the client only says
   * whether it wants to be exposed.
   *
   * Closing stops NEW attacks; it never cancels raids already in
   * flight, and the response says how many are still underway.
   */
  async upgradeSafe(): Promise<{ tier: number; valuables: number; lockSlots: number }> {
    if (isDemoMode()) return demoApi.upgradeSafe();
    return callFunction('upgrade_safe', {});
  },

  async practiceDefence(): Promise<{ alreadyHeld: boolean }> {
    if (isDemoMode()) return { alreadyHeld: demoApi.getDaily().firstDefenceHeld };
    return callFunction('practice_defence', {});
  },

  async setExposure(exposed: boolean): Promise<ExposurePayload> {
    if (isDemoMode()) return demoApi.setExposure(exposed);
    return callFunction<ExposurePayload>('set_exposure', { exposed });
  },

  /**
   * Server-authoritative target list. Every entry — real safe or
   * seeded bot — carries an `id` the client must round-trip
   * verbatim to `startAttack` so the target actually attacked
   * matches the one displayed.
   */
  /**
   * Find a specific player by handle. Goes through the search_targets
   * Edge Function (service client, rate-limited) — the browser never
   * queries `profiles` directly. Returns the same TargetCard shape as
   * fetchTargetList, so a searched target flows into the existing
   * confirm-and-attack path unchanged.
   */
  async searchTargets(query: string): Promise<TargetCard[]> {
    if (isDemoMode()) return demoApi.searchTargets(query);
    const res = await callFunction<{ targets: TargetCard[] }>('search_targets', { query });
    return res.targets ?? [];
  },

  async fetchTargetList(count = 15): Promise<TargetCard[]> {
    if (isDemoMode()) return demoApi.fetchTargetList(count);
    const res = await callFunction<{ targets: TargetCard[] }>('list_targets', { count });
    return res.targets ?? [];
  },

  // ------- Phase 3A: custom games ---------------------------------

  async generateGame(input: {
    prompt: string;
    name: string;
    statedDifficulty?: number;
    /** Which builder to use. `engine_config` (default) tunes an
     *  existing engine; `dsl_program` produces a full DSL game
     *  interpreted at runtime — see MiniGameHost + DslRunner. */
    mode?: 'engine_config' | 'dsl_program';
    /** Required when mode = engine_config. */
    baseEngine?: string;
    /** When true, calibrate + return the estimate WITHOUT publishing. */
    dryRun?: boolean;
  }): Promise<GenerateGameResponse> {
    return callFunction<GenerateGameResponse>('generate_game', input);
  },

  async listOwnCustomGames(userId: string): Promise<CustomGame[]> {
    const { data, error } = await supabase
      .from('custom_games')
      .select('*')
      .eq('creator_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as CustomGame[];
  },

  async listMarketplaceGames(limit = 30): Promise<PublicCustomGame[]> {
    const { data, error } = await supabase
      .from('public_custom_games')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as PublicCustomGame[];
  },

  // ------- CRUD over user data -------

  async getProfile(userId: string): Promise<Profile | null> {
    if (isDemoMode()) return demoApi.getProfile();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, handle, mmr, migrated_from_local')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async updateProfile(userId: string, patch: Partial<Pick<Profile, 'handle' | 'mmr' | 'migrated_from_local'>>): Promise<void> {
    if (isDemoMode()) {
      demoApi.updateProfile(patch);
      return;
    }
    const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
    if (error) throw error;
  },

  async getSafe(userId: string): Promise<{
    id: string;
    balance: number;
    valuables: number;
    security_loadout: SecurityLoadout;
    exposed_until: string | null;
    raid_tickets?: number;
    first_raid_won?: boolean;
    first_defence_held?: boolean;
    safe_tier?: number;
    xp?: number;
    rank_points?: number;
    cosmetic?: string | null;
    lock_slots?: number;
  } | null> {
    if (isDemoMode()) return demoApi.getSafe();
    const { data, error } = await supabase
      .from('safes')
      .select('id, balance, valuables, security_loadout, exposed_until, raid_tickets, last_first_win_on, first_defence_held')
      .eq('owner_id', userId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  /** Public handle + balance rows for the leaderboard. Reads the
   *  snapshot view the target list already uses — no fake names. */
  async listLeaderboardSnapshots(limit = 50): Promise<LeaderboardSnapshot[]> {
    if (isDemoMode()) return demoApi.listLeaderboardSnapshots().slice(0, limit);
    const { data, error } = await supabase
      .from('public_safe_snapshots')
      .select('id, handle, balance')
      .order('balance', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []).map((row) => ({
      ownerId: row.id as string,
      handle: (row.handle as string | null) ?? null,
      balance: (row.balance as number) ?? 0,
    }));
  },

  /** Settled attacks this user fought, as attacker or defender.
   *  RLS already limits `attacks` to rows the caller took part in. */
  async listSettledAttacks(userId: string): Promise<{
    asAttacker: SettledAttackRow[];
    asDefender: SettledAttackRow[];
    attackerHandles: Record<string, string>;
    defenderHandles: Record<string, string>;
  }> {
    if (isDemoMode()) return demoApi.listSettledAttacks();
    const safe = await api.getSafe(userId);
    const attackSelect =
      'id, attacker_id, defender_safe_id, is_bot_target, bot_target, stake, status, loot, platform_fee, resolved_at, created_at';

    const { data: attackerRows, error: attackerErr } = await supabase
      .from('attacks')
      .select(attackSelect)
      .eq('attacker_id', userId)
      .neq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(50);
    if (attackerErr) throw attackerErr;

    let defenderRows: SettledAttackRow[] = [];
    if (safe?.id) {
      const { data, error } = await supabase
        .from('attacks')
        .select(attackSelect)
        .eq('defender_safe_id', safe.id)
        .neq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      defenderRows = (data ?? []) as SettledAttackRow[];
    }

    const asAttacker = (attackerRows ?? []) as SettledAttackRow[];
    const attackerIds = [...new Set(defenderRows.map((row) => row.attacker_id).filter(Boolean))];
    const defenderSafeIds = [
      ...new Set(asAttacker.map((row) => row.defender_safe_id).filter((id): id is string => Boolean(id))),
    ];

    const attackerHandles: Record<string, string> = {};
    if (attackerIds.length > 0) {
      const { data: profiles } = await supabase
        .from('public_profiles')
        .select('id, handle')
        .in('id', attackerIds);
      for (const profile of profiles ?? []) {
        attackerHandles[profile.id as string] = ((profile.handle as string | null) ?? 'Raider');
      }
    }

    const defenderHandles: Record<string, string> = {};
    if (defenderSafeIds.length > 0) {
      const { data: snapshots } = await supabase
        .from('public_safe_snapshots')
        .select('id, handle')
        .in('id', defenderSafeIds);
      for (const snapshot of snapshots ?? []) {
        defenderHandles[snapshot.id as string] = ((snapshot.handle as string | null) ?? 'Player');
      }
    }

    return { asAttacker, asDefender: defenderRows, attackerHandles, defenderHandles };
  },

  /**
   * WRITE-PATH INVARIANT: no safe may ever store a retired module type.
   * Every loadout write funnels through here, so normalizing at this
   * single point means a stale tab, an un-migrated localStorage blob or
   * an old equip path can't reintroduce one. (The DB has a trigger that
   * enforces the same rule server-side for clients that bypass this.)
   */
  async updateLoadout(userId: string, loadout: SecurityLoadout): Promise<void> {
    if (isDemoMode()) {
      demoApi.updateLoadout(loadout);
      return;
    }
    const safeLoadout = migratePracticeOnlyLoadout(migrateRetiredLoadout(loadout).loadout).loadout;
    const { error } = await supabase
      .from('safes')
      .update({ security_loadout: safeLoadout, updated_at: new Date().toISOString() })
      .eq('owner_id', userId);
    if (error) throw error;
  },

  async listTargets(userId: string, limit = 15): Promise<SafeSnapshot[]> {
    const { data, error } = await supabase
      .from('public_safe_snapshots')
      .select('id, balance, security_loadout, handle, last_attacked_at')
      .order('updated_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as SafeSnapshot[];
  },

  async getInsurancePolicy(userId: string) {
    const { data, error } = await supabase
      .from('insurance_policies')
      .select('*')
      .eq('owner_id', userId)
      .gt('expires_at', new Date().toISOString())
      .gt('claims_remaining', 0)
      .order('purchased_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  /** Progression counters derived from the server's attack ledger —
   *  the durable source of truth for the unlock ladder (§3). */
  async getAttackStats(userId: string): Promise<{ completed: number; won: number }> {
    if (isDemoMode()) return demoApi.getAttackStats();
    const { count: completed, error: completedErr } = await supabase
      .from('attacks')
      .select('id', { count: 'exact', head: true })
      .eq('attacker_id', userId)
      .neq('status', 'pending');
    if (completedErr) throw completedErr;
    const { count: won, error: wonErr } = await supabase
      .from('attacks')
      .select('id', { count: 'exact', head: true })
      .eq('attacker_id', userId)
      .eq('status', 'won');
    if (wonErr) throw wonErr;

    // A player who has only defended still needs History (and the rest
    // of tier 1) so they can review the raid that just hit them.
    let defended = 0;
    const safe = await api.getSafe(userId);
    if (safe?.id) {
      const { count: defenseCount, error: defenseErr } = await supabase
        .from('attacks')
        .select('id', { count: 'exact', head: true })
        .eq('defender_safe_id', safe.id)
        .neq('status', 'pending');
      if (defenseErr) throw defenseErr;
      defended = defenseCount ?? 0;
    }
    return { completed: (completed ?? 0) + defended, won: won ?? 0 };
  },

  async listPendingAttacks(userId: string): Promise<{ id: string; created_at: string }[]> {
    if (isDemoMode()) return demoApi.listPendingAttacks();
    const { data, error } = await supabase
      .from('attacks')
      .select('id, created_at')
      .eq('attacker_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data ?? [];
  },

  async purchaseInsurance(userId: string, plan: {
    tier: string;
    coverage: number;
    premium: number;
    maxPayout: number;
    durationSeconds: number;
  }) {
    // Note: this bypasses the ledger flow and would ideally be a
    // dedicated Edge Function so the premium debit is atomic with
    // the policy insert. For MVP we make two calls and accept the
    // (small) risk. TODO: extract to buy_insurance edge fn.
    const now = new Date();
    const expiresAt = new Date(now.getTime() + plan.durationSeconds * 1000);
    const { error: insertErr } = await supabase.from('insurance_policies').insert({
      owner_id: userId,
      tier: plan.tier,
      coverage: plan.coverage,
      premium: plan.premium,
      max_payout: plan.maxPayout,
      claims_remaining: 3,
      purchased_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
    });
    if (insertErr) throw insertErr;
    // Balance is mutated by the DB via a matching ledger row through
    // a separate rpc call — for MVP we accept a temporary two-step.
    const { error: ledgerErr } = await supabase.rpc('insert_ledger', {
      p_user_id: userId,
      p_delta: -plan.premium,
      p_reason: 'insurance_premium',
      p_ref_type: 'policy',
      p_ref_id: null,
    });
    if (ledgerErr) throw ledgerErr;
  },
};

// ---------------------------------------------------------------
// First-login migration: copy the localStorage-backed player state
// into the DB once, then mark the profile as migrated.
// ---------------------------------------------------------------

export interface LocalMigrationInput {
  userId: string;
  safeBalance: number;
  securityLoadout: SecurityLoadout;
}

export async function migrateLocalIfNeeded(input: LocalMigrationInput): Promise<'migrated' | 'skipped'> {
  if (isDemoMode()) return 'skipped';
  const profile = await api.getProfile(input.userId);
  if (!profile) return 'skipped';
  if (profile.migrated_from_local) return 'skipped';

  // Token and valuables balances are server-owned. The browser must
  // never call insert_ledger — that RPC is service_role only.

  // Copy the loadout if the user has one configured.
  if (input.securityLoadout.modules.length > 0) {
    // Strip any generated-in-memory ids so DB rows are consistent
    // (loadout is stored as JSONB so this isn't strictly necessary,
    // but keeps the shape clean).
    const cleanedLoadout: SecurityLoadout = {
      effectiveScore: input.securityLoadout.effectiveScore,
      modules: input.securityLoadout.modules.map(
        (m): SecurityModule => ({
          id: m.id,
          type: m.type,
          difficulty: m.difficulty,
          weight: m.weight,
          name: m.name,
          description: m.description,
        })
      ),
    };
    await api.updateLoadout(input.userId, cleanedLoadout);
  }

  await api.updateProfile(input.userId, { migrated_from_local: true });
  return 'migrated';
}
