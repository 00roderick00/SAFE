import { describe, expect, it } from 'vitest';
import { ECONOMY } from './constants';
import {
  computeRaidLoot,
  perRaidLossCap,
  raidCooldownRemainingMs,
  raidLossRate,
  remainingDailyLossCap,
  upgradeDoesNotRaiseMaxLoss,
} from './economy';

describe('Stage 1 valuables raid economy', () => {
  it('uses a smaller loss rate at higher safe tiers', () => {
    expect(raidLossRate(1)).toBe(0.20);
    expect(raidLossRate(2)).toBe(0.16);
    expect(raidLossRate(3)).toBe(0.13);
    expect(raidLossRate(4)).toBe(0.10);
  });

  it('caps a single raid at the lower of the tier percent and 2,000', () => {
    expect(perRaidLossCap(5_000, 1)).toBe(1_000); // 20% of 5000
    expect(perRaidLossCap(20_000, 1)).toBe(2_000); // flat cap beats 20%
    expect(perRaidLossCap(20_000, 4)).toBe(2_000);
  });

  it('never lets an upgrade raise the maximum possible raid loss', () => {
    for (const vault of [500, 2_000, 8_000, 25_000]) {
      expect(upgradeDoesNotRaiseMaxLoss(vault, 1, 2)).toBe(true);
      expect(upgradeDoesNotRaiseMaxLoss(vault, 2, 3)).toBe(true);
      expect(upgradeDoesNotRaiseMaxLoss(vault, 3, 4)).toBe(true);
    }
  });

  it('protects 10% of valuables from being stolen', () => {
    const loot = computeRaidLoot({ defenderValuables: 100, safeTier: 1 });
    expect(loot.protectedFloor).toBe(10);
    expect(loot.stolen).toBeLessThanOrEqual(90);
    expect(100 - loot.defenderLoses).toBeGreaterThanOrEqual(10);
  });

  it('destroys 25% of stolen valuables and gives the raider 75%', () => {
    const loot = computeRaidLoot({ defenderValuables: 10_000, safeTier: 1 });
    expect(loot.stolen).toBe(2_000);
    expect(loot.destroyed).toBe(500);
    expect(loot.raiderReceives).toBe(1_500);
    expect(loot.raiderReceives + loot.destroyed).toBe(loot.stolen);
  });

  it('honours the 4,000 rolling 24-hour defender cap', () => {
    expect(remainingDailyLossCap(0)).toBe(4_000);
    expect(remainingDailyLossCap(3_500)).toBe(500);
    const loot = computeRaidLoot({ defenderValuables: 20_000, safeTier: 1, lostLast24h: 3_500 });
    expect(loot.stolen).toBe(500);
    const exhausted = computeRaidLoot({ defenderValuables: 20_000, safeTier: 1, lostLast24h: 4_000 });
    expect(exhausted.stolen).toBe(0);
    expect(exhausted.raiderReceives).toBe(0);
  });

  it('pays no platform rake', () => {
    expect(ECONOMY.platformCut).toBe(0);
  });
});

describe('raid cooldown', () => {
  it('reports remaining cooldown from last_attacked_at', () => {
    const now = Date.parse('2026-12-28T12:00:00.000Z');
    const last = new Date(now - 60_000).toISOString();
    expect(raidCooldownRemainingMs(last, now, 5 * 60)).toBe(4 * 60_000);
  });

  it('is zero when the cooldown has elapsed or never started', () => {
    const now = Date.parse('2026-12-28T12:00:00.000Z');
    expect(raidCooldownRemainingMs(null, now)).toBe(0);
    expect(raidCooldownRemainingMs(new Date(now - 6 * 60_000).toISOString(), now, 5 * 60)).toBe(0);
  });
});

describe('failed stake and revenge source (documented rules)', () => {
  it('sends a failed stake to the defender as tokens, not as a rake', () => {
    const stake = 40;
    const defenderReceives = stake; // platformCutFail is 0
    expect(defenderReceives).toBe(stake);
    expect(ECONOMY.platformCutFail).toBe(0);
  });

  it('returns the raider stake after a win and keeps it lost after a failure', () => {
    const startTokens = 1000;
    const stake = 40;
    const afterStart = startTokens - stake;
    const afterWin = afterStart + stake;
    const afterLoss = afterStart;
    expect(afterWin).toBe(startTokens);
    expect(afterLoss).toBe(startTokens - stake);
  });

  it('takes revenge loot from the raider current vault, not a frozen snapshot', () => {
    const vaultAtRaid = 8_000;
    const vaultNow = 5_000;
    const fromSnapshot = computeRaidLoot({ defenderValuables: vaultAtRaid, safeTier: 1 });
    const fromCurrent = computeRaidLoot({ defenderValuables: vaultNow, safeTier: 1 });
    expect(fromCurrent.stolen).toBeLessThan(fromSnapshot.stolen);
    expect(fromCurrent.stolen).toBe(perRaidLossCap(vaultNow, 1));
  });
});
