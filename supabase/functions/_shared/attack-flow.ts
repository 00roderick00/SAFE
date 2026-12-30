// Pure helpers that build the payloads Edge Functions exchange with
// the client. Extracted here so unit tests can exercise them without
// booting Deno.serve or the Supabase client.

import { calculateAttackFee, computeRaidLoot } from './economy.ts';
import { ECONOMY, MODULE_CONFIG } from './constants.ts';
import { newSeed, createRng } from './rng.ts';
import { RAID_MODULE_TYPES } from './lock-solutions.ts';
import type { ModuleType, SecurityLoadout, SecurityModule } from './types.ts';

export interface AttackModuleSeed {
  index: number;
  moduleType: ModuleType;
  difficulty: number;
  seed: string;
  /** For custom-game slots: the AI-generated engine config or DSL
   *  program (see `mode`). Sent to the client so the minigame can
   *  render with the same tuned parameters the creator built. */
  config?: unknown;
  /** For custom-game slots: the underlying engine to render. */
  baseEngine?: ModuleType;
  /** For custom-game slots: which renderer to use. Absent = built-in. */
  mode?: 'engine_config' | 'dsl_program';
  /** Display-only puzzle for the attacker. Never includes the seed. */
  challenge?: {
    kind: string;
    length?: number;
    worn?: string[];
    pattern?: number[];
    gridSize?: number;
    steps?: { num: number; direction: 'cw' | 'ccw' }[];
    fen?: string;
    mateIn?: 1 | 2 | 3;
  };
}

export interface AttackStartPayload {
  attackId: string;
  defenderHandle: string;
  isBotTarget: boolean;
  stake: number;
  potentialLoot: number;
  modules: AttackModuleSeed[];
}

/**
 * Build the per-module seed list for an attack. The seeds are
 * strings so we can log/inspect them; the game-side RNG hashes them
 * to a mulberry32 stream (see rng.ts).
 */
export function buildAttackSeeds(
  attackId: string,
  loadout: SecurityLoadout
): AttackModuleSeed[] {
  return loadout.modules.map((mod, index) => {
    const seed: AttackModuleSeed = {
      index,
      moduleType: mod.type,
      difficulty: mod.difficulty,
      seed: newSeed(`${attackId}-${index}-${mod.type}`),
    };
    if (mod.customConfig) {
      seed.config = mod.customConfig.config;
      seed.baseEngine = mod.customConfig.baseEngine;
      seed.mode = mod.customConfig.mode;
    }
    return seed;
  });
}

/**
 * Resolve the stake for an attack from safe balance + loadout score.
 * Applied by start_attack before deducting from the attacker.
 */
export function computeStake(
  defenderBalance: number,
  defenderScore: number,
  attackerBalance: number
): number {
  return calculateAttackFee(defenderBalance, defenderScore, attackerBalance);
}

/**
 * Loot on a successful all-or-nothing breach. Split reported here so
 * ledger writes are unambiguous.
 */
export function computeLootSplit(
  defenderValuables: number,
  safeTier: number = 1,
  lostLast24h: number = 0,
): {
  potentialLoot: number;
  attackerReceives: number;
  platformReceives: number;
  defenderLoses: number;
  destroyed: number;
} {
  const raid = computeRaidLoot({
    defenderValuables,
    safeTier,
    lostLast24h,
  });
  return {
    potentialLoot: raid.stolen,
    attackerReceives: raid.raiderReceives,
    platformReceives: 0,
    defenderLoses: raid.defenderLoses,
    destroyed: raid.destroyed,
  };
}

/**
 * Creator-royalty math for custom-game modules in a defender's
 * loadout. On both win and loss the creators earn a small cut,
 * paid from the platform side so attacker/defender economics stay
 * intact:
 *
 *   Win  → 20% of platformReceives, split equally among custom
 *          modules in the loadout. Platform keeps the remainder.
 *   Loss → floor(stake * 0.02) per custom module (defense bonus),
 *          drawn from platform revenue (bot targets) or from the
 *          defender's fee (real targets). We MODEL it as coming
 *          from the platform so the defender's fee stays whole;
 *          against a bot the platform absorbs it too. That keeps
 *          the per-user ledger easier to reason about.
 *
 * `distinctCreators` is the caller-controlled distinct-creator
 * count. Passing 0 disables royalties (no custom modules).
 */
export function computeCreatorRoyalty(input: {
  outcome: 'won' | 'lost';
  stake: number;
  platformReceivesOnWin: number;
  distinctCreators: number;
}): { perCreator: number; totalRoyalty: number } {
  if (input.distinctCreators <= 0) {
    return { perCreator: 0, totalRoyalty: 0 };
  }
  const floor = ECONOMY.creatorMinRoyalty;
  if (input.outcome === 'won') {
    const pool = Math.round(input.platformReceivesOnWin * ECONOMY.creatorWinShare);
    // Never round a real play down to zero — creators earn at least the
    // per-play floor on every attack that hits their game.
    const per = Math.max(floor, Math.floor(pool / input.distinctCreators));
    return { perCreator: per, totalRoyalty: per * input.distinctCreators };
  }
  // Loss / abandon: 2% of stake per creator, floored so small stakes
  // (16–35 tokens, where 2% < 1) still pay a whole-token micro-royalty.
  const per = Math.max(floor, Math.floor(input.stake * ECONOMY.creatorLossRoyaltyRate));
  return { perCreator: per, totalRoyalty: per * input.distinctCreators };
}

/**
 * Deterministic bot loadout for backfilling the target list when
 * player density is low. Seed makes it reproducible for a given bot
 * id, so opening the target list twice does not shuffle bots.
 */
export function generateBotLoadout(seed: string, difficultyBias: number = 0.5): SecurityLoadout {
  const rng = createRng(seed);
  const modules: SecurityModule[] = [];
  const usedTypes = new Set<ModuleType>();

  // Composition guarantee: every bot has at least one server-verifiable
  // lock, so a forged result can never breach it (and honest play always
  // has something real to beat). Seed the first slot with one.
  const firstVerifiable = RAID_MODULE_TYPES[Math.floor(rng() * RAID_MODULE_TYPES.length)] as ModuleType;
  usedTypes.add(firstVerifiable);

  while (modules.length < ECONOMY.maxModules) {
    const pick = modules.length === 0
      ? firstVerifiable
      : RAID_MODULE_TYPES[Math.floor(rng() * RAID_MODULE_TYPES.length)] as ModuleType;
    if (modules.length > 0 && usedTypes.has(pick)) continue;
    usedTypes.add(pick);

    const jitter = (rng() - 0.5) * 0.3;
    const difficulty = Math.max(0.1, Math.min(0.95, difficultyBias + jitter));
    const config = MODULE_CONFIG[pick];
    modules.push({
      id: `${seed}-${pick}`,
      type: pick,
      difficulty,
      weight: config.baseWeight,
      name: config.name,
      description: config.description,
    });
  }

  return { modules, effectiveScore: 0 };
}
