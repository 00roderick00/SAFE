// SAFE Game - Economy Calculations
// All formulas from the design spec

import type { SecurityModule, SecurityLoadout, EconomyStats, InsurancePolicy } from './types.ts';
import { ECONOMY, MODULE_CONFIG, DIFFICULTY_BANDS, LOOT_RANGES } from './constants.ts';

/**
 * Calculate module strength: s_j = w_j * (exp(k_j * d_j) - 1)
 */
export function calculateModuleStrength(module: SecurityModule): number {
  const config = MODULE_CONFIG[module.type];
  const k = config.hardnessConstant;
  return module.weight * (Math.exp(k * module.difficulty) - 1);
}

/**
 * Calculate total security score: S = Σ s_j
 * Capped at maxSecurityScore
 */
export function calculateSecurityScore(loadout: SecurityLoadout): number {
  const rawScore = loadout.modules.reduce(
    (sum, module) => sum + calculateModuleStrength(module),
    0
  );
  // Normalize to 0-100 range
  const normalizedScore = Math.min(rawScore * 10, ECONOMY.maxSecurityScore);
  return Math.round(normalizedScore * 100) / 100;
}

/**
 * Calculate success probability using logistic function
 * p_success = σ((A - D) / τ)
 * where σ(x) = 1/(1+e^(-x))
 */
export function calculateSuccessProbability(
  attackerRating: number,
  defenderSecurityScore: number
): number {
  const A = attackerRating / 100; // normalize attacker rating
  const D = defenderSecurityScore;
  const tau = ECONOMY.skillCurveSharpness;

  const x = (A - D) / tau;
  const sigmoid = 1 / (1 + Math.exp(-x));

  // Clamp to min/max
  return Math.max(
    ECONOMY.successRateMin,
    Math.min(ECONOMY.successRateMax, sigmoid)
  );
}

/**
 * Calculate attack fee/stake
 * F = sqrt(V) * (a + b/(1+S))
 */
export function calculateAttackFee(
  safeValue: number,
  securityScore: number,
  attackerBalance?: number
): number {
  const { a, b } = ECONOMY.feeParams;
  const ease = 1 / (1 + securityScore);
  const vEff = Math.sqrt(safeValue);

  let fee = vEff * (a + b * ease);

  // Apply caps
  fee = Math.max(ECONOMY.feeMin, Math.min(ECONOMY.feeMax, fee));

  // If attacker balance provided, cap at percentage of balance
  if (attackerBalance !== undefined) {
    const maxByBalance = attackerBalance * ECONOMY.feeMaxPercentOfBalance;
    fee = Math.min(fee, maxByBalance);
  }

  return Math.round(fee);
}

/**
 * Calculate potential loot on successful heist
 * L = min(V * ℓ, L_cap)
 *
 * Stage 1 raids steal valuables via computeRaidLoot(); this helper
 * remains for legacy UI estimates and insurance math.
 */
export function calculateLoot(safeValue: number): number {
  const rawLoot = safeValue * ECONOMY.lootFraction;
  return Math.min(rawLoot, ECONOMY.lootCap);
}

export type SafeTier = 1 | 2 | 3 | 4;

export function clampSafeTier(tier: number | null | undefined): SafeTier {
  const n = Math.round(Number(tier) || 1);
  if (n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  return 4;
}

/** Per-raid loss rate for a safe tier. Higher tiers lose a smaller share. */
export function raidLossRate(tier: number | null | undefined): number {
  return ECONOMY.valuables.tierLossRates[clampSafeTier(tier)];
}

/**
 * Maximum valuables a defender can lose in one raid, before the daily cap.
 * Always the lower of the tier percentage and the flat 2,000-unit cap,
 * and never more than the stealable amount above the 10% protected floor.
 */
export function floorRateForTier(tier: number | null | undefined): number {
  return ECONOMY.progression.floorRateByTier[clampSafeTier(tier)];
}

export function lockSlotsForTier(tier: number | null | undefined): number {
  return ECONOMY.progression.lockSlotsByTier[clampSafeTier(tier)];
}

export function perRaidLossCap(valuables: number, tier: number | null | undefined): number {
  const vault = Math.max(0, Math.floor(valuables));
  const floor = Math.floor(vault * floorRateForTier(tier));
  const stealable = Math.max(0, vault - floor);
  const byTier = Math.floor(vault * raidLossRate(tier));
  return Math.max(0, Math.min(stealable, byTier, ECONOMY.valuables.perRaidFlatCap));
}

/**
 * Remaining loss budget in the rolling 24-hour window.
 */
export function remainingDailyLossCap(lostLast24h: number): number {
  return Math.max(0, ECONOMY.valuables.dailyLossCap - Math.max(0, Math.floor(lostLast24h)));
}

export interface RaidLootResult {
  stolen: number;
  destroyed: number;
  raiderReceives: number;
  defenderLoses: number;
  protectedFloor: number;
  perRaidCap: number;
  dailyRemaining: number;
}

/**
 * Stage 1 raid loot. Stolen valuables are capped, 25% are destroyed,
 * and the raider receives the remaining 75%. Tokens are not stolen.
 */
export function computeRaidLoot(input: {
  defenderValuables: number;
  safeTier?: number | null;
  lostLast24h?: number;
}): RaidLootResult {
  const vault = Math.max(0, Math.floor(input.defenderValuables));
  const protectedFloor = Math.floor(vault * floorRateForTier(input.safeTier));
  const perRaidCap = perRaidLossCap(vault, input.safeTier);
  const dailyRemaining = remainingDailyLossCap(input.lostLast24h ?? 0);
  const stolen = Math.max(0, Math.min(perRaidCap, dailyRemaining));
  const destroyed = Math.round(stolen * ECONOMY.valuables.destructionRate);
  const raiderReceives = stolen - destroyed;
  return {
    stolen,
    destroyed,
    raiderReceives,
    defenderLoses: stolen,
    protectedFloor,
    perRaidCap,
    dailyRemaining,
  };
}

/** True when upgrading from `fromTier` to `toTier` cannot raise max raid loss. */
export function upgradeDoesNotRaiseMaxLoss(
  valuables: number,
  fromTier: number,
  toTier: number,
): boolean {
  return perRaidLossCap(valuables, toTier) <= perRaidLossCap(valuables, fromTier);
}

/** Milliseconds remaining on the same-target raid cooldown, or 0 if ready. */
export function raidCooldownRemainingMs(
  lastAttackedAt: string | number | Date | null | undefined,
  nowMs: number = Date.now(),
  cooldownSeconds: number = ECONOMY.samTargetCooldown,
): number {
  if (lastAttackedAt == null) return 0;
  const last = lastAttackedAt instanceof Date
    ? lastAttackedAt.getTime()
    : typeof lastAttackedAt === 'number'
      ? lastAttackedAt
      : new Date(lastAttackedAt).getTime();
  if (!Number.isFinite(last)) return 0;
  return Math.max(0, cooldownSeconds * 1000 - (nowMs - last));
}

/**
 * Calculate loot distribution after platform cut
 */
export function calculateLootDistribution(loot: number): {
  attackerReceives: number;
  platformReceives: number;
  defenderLoses: number;
} {
  const platformReceives = Math.round(loot * ECONOMY.platformCut);
  const attackerReceives = loot - platformReceives;
  return {
    attackerReceives,
    platformReceives,
    defenderLoses: loot,
  };
}

/**
 * Calculate defender earnings when attack fails
 */
export function calculateDefenderEarnings(attackFee: number): {
  defenderReceives: number;
  platformReceives: number;
} {
  const platformReceives = Math.round(attackFee * ECONOMY.platformCutFail);
  const defenderReceives = attackFee - platformReceives;
  return {
    defenderReceives,
    platformReceives,
  };
}

/**
 * Calculate insurance premium
 * π = (EL * T) * (1 + margin) + fixed_fee
 * With security discount
 */
export function calculateInsurancePremium(
  safeValue: number,
  securityScore: number,
  duration: number,
  coverage: number,
  estimatedAttackRate: number = 0.1 // attacks per hour
): number {
  const { margin, fixedFee, securityDiscount } = ECONOMY.insurance;

  // Expected loss per hour
  const successProb = calculateSuccessProbability(1000, securityScore); // average attacker
  const loot = calculateLoot(safeValue) * coverage;
  const expectedLossPerHour = estimatedAttackRate * successProb * loot;

  // Duration in hours
  const durationHours = duration / 3600;

  // Base premium
  let premium = expectedLossPerHour * durationHours * (1 + margin) + fixedFee;

  // Security discount (higher security = lower premium)
  const normalizedSecurity = securityScore / ECONOMY.maxSecurityScore;
  premium *= 1 - securityDiscount * normalizedSecurity;

  return Math.round(Math.max(premium, fixedFee));
}

/**
 * Process insurance claim after breach
 */
export function processInsuranceClaim(
  policy: InsurancePolicy,
  lootLost: number
): {
  payout: number;
  claimsRemaining: number;
  policyValid: boolean;
} {
  const now = Date.now();

  // Check if policy is still valid
  if (now > policy.expiresAt || policy.claimsRemaining <= 0) {
    return { payout: 0, claimsRemaining: 0, policyValid: false };
  }

  const payout = Math.min(
    lootLost * policy.coverage,
    policy.maxPayout
  );

  return {
    payout: Math.round(payout),
    claimsRemaining: policy.claimsRemaining - 1,
    policyValid: true,
  };
}

/**
 * Apply principal floor protection
 * Ensures safe balance doesn't drop below minimum
 */
export function applyPrincipalFloor(
  currentBalance: number,
  lootLost: number
): {
  actualLoss: number;
  newBalance: number;
} {
  const potentialNewBalance = currentBalance - lootLost;

  if (potentialNewBalance < ECONOMY.principalFloor) {
    const actualLoss = currentBalance - ECONOMY.principalFloor;
    return {
      actualLoss: Math.max(0, actualLoss),
      newBalance: ECONOMY.principalFloor,
    };
  }

  return {
    actualLoss: lootLost,
    newBalance: potentialNewBalance,
  };
}

/**
 * Get difficulty band label
 */
export function getDifficultyBand(securityScore: number): 'soft' | 'tricky' | 'brutal' {
  if (securityScore <= DIFFICULTY_BANDS.soft.max) return 'soft';
  if (securityScore <= DIFFICULTY_BANDS.tricky.max) return 'tricky';
  return 'brutal';
}

/**
 * Get loot range label
 */
export function getLootRange(safeValue: number): 'small' | 'moderate' | 'rich' {
  if (safeValue <= LOOT_RANGES.small.max) return 'small';
  if (safeValue <= LOOT_RANGES.moderate.max) return 'moderate';
  return 'rich';
}

/**
 * Calculate comprehensive economy stats for a safe configuration
 */
export function calculateEconomyStats(
  safeValue: number,
  loadout: SecurityLoadout,
  attackerRating: number = 1000
): EconomyStats {
  const securityScore = calculateSecurityScore(loadout);
  const successProb = calculateSuccessProbability(attackerRating, securityScore);
  const attackFee = calculateAttackFee(safeValue, securityScore);
  const potentialLoot = computeRaidLoot({ defenderValuables: safeValue, safeTier: 1 }).stolen;

  // Estimate attacks per day based on attractiveness
  // Lower security = more attractive = more attacks
  const baseAttacksPerDay = 5;
  const attractiveness = 1 / (1 + securityScore / 50);
  const estimatedAttacksPerDay = Math.round(baseAttacksPerDay * attractiveness * 10) / 10;

  // Expected income from failed attacks
  const failRate = 1 - successProb;
  const { defenderReceives } = calculateDefenderEarnings(attackFee);
  const estimatedFailIncomePerDay = Math.round(
    estimatedAttacksPerDay * failRate * defenderReceives
  );

  // Expected loss from successful attacks
  const estimatedBreachRiskPerDay = Math.round(
    estimatedAttacksPerDay * successProb * potentialLoot
  );

  // Recommend insurance if breach risk exceeds fail income
  const recommendedInsurance = estimatedBreachRiskPerDay > estimatedFailIncomePerDay;

  return {
    securityScore,
    estimatedAttacksPerDay,
    estimatedFailIncomePerDay,
    estimatedBreachRiskPerDay,
    recommendedInsurance,
    attackFee,
    potentialLoot,
  };
}

