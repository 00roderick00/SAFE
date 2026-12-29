import { ECONOMY } from './constants.ts';
import { clampSafeTier, lockSlotsForTier } from './economy.ts';

export function levelFromXp(xp: number): number {
  return 1 + Math.floor(Math.max(0, xp) / ECONOMY.progression.xpPerLevel);
}

export function seasonIndex(nowMs = Date.now()): number {
  const epoch = Date.parse(ECONOMY.progression.seasonEpoch);
  const length = ECONOMY.progression.seasonDays * 86_400_000;
  return Math.max(0, Math.floor((nowMs - epoch) / length));
}

export function seasonEndsAt(nowMs = Date.now()): string {
  const epoch = Date.parse(ECONOMY.progression.seasonEpoch);
  const length = ECONOMY.progression.seasonDays * 86_400_000;
  const index = seasonIndex(nowMs);
  return new Date(epoch + (index + 1) * length).toISOString();
}

export function cosmeticForRank(rank: number, fieldSize: number): string {
  const seals = ECONOMY.progression.seasonCosmetics;
  if (fieldSize <= 1 || rank <= 1) return seals[3];
  const pct = rank / fieldSize;
  if (pct <= 0.1) return seals[2];
  if (pct <= 0.35) return seals[1];
  return seals[0];
}

export function tiersCanMeet(attackerTier: number, defenderTier: number): boolean {
  return Math.abs(clampSafeTier(attackerTier) - clampSafeTier(defenderTier)) <= ECONOMY.progression.matchmakingTierGap;
}

export function upgradeCheck(input: {
  tier: number;
  level: number;
  valuables: number;
}): { ok: true; nextTier: number; cost: number } | { ok: false; reason: string } {
  const tier = clampSafeTier(input.tier);
  if (tier >= 4) return { ok: false, reason: 'max_tier' };
  const nextTier = (tier + 1) as 2 | 3 | 4;
  const cost = ECONOMY.progression.upgradeCostValuables[nextTier];
  const minLevel = ECONOMY.progression.upgradeMinLevel[nextTier];
  if (input.level < minLevel) return { ok: false, reason: 'level_too_low' };
  if (input.valuables < cost) return { ok: false, reason: 'not_enough_valuables' };
  return { ok: true, nextTier, cost };
}

export { lockSlotsForTier };
