import { describe, expect, it } from 'vitest';
import { computeRaidLoot, perRaidLossCap } from './economy';
import { simulateSeason } from './seasonSim';
import { tiersCanMeet, upgradeCheck } from './progressionRules';

describe('30-day tier season', () => {
  it('moves players through tiers and never lets a much higher tier farm a lower one', () => {
    const result = simulateSeason(30);
    expect(result.raids).toBeGreaterThan(100);
    expect(result.players.some((player) => player.tier > 1)).toBe(true);
    expect(result.blockedHighOnLow).toBeGreaterThan(0);
    expect(tiersCanMeet(4, 1)).toBe(false);
    expect(tiersCanMeet(2, 1)).toBe(true);
  });

  it('keeps caps and the tier floor in the loot formula', () => {
    const tier1 = computeRaidLoot({ defenderValuables: 10_000, safeTier: 1 });
    const tier4 = computeRaidLoot({ defenderValuables: 10_000, safeTier: 4 });
    expect(tier1.protectedFloor).toBe(1_000);
    expect(tier4.protectedFloor).toBe(1_600);
    expect(tier4.stolen).toBeLessThanOrEqual(tier1.stolen);
    expect(perRaidLossCap(10_000, 4)).toBeLessThanOrEqual(perRaidLossCap(10_000, 1));
  });

  it('charges valuables for an upgrade and refuses a low level', () => {
    expect(upgradeCheck({ tier: 1, level: 1, valuables: 5_000 }).ok).toBe(false);
    const ready = upgradeCheck({ tier: 1, level: 2, valuables: 5_000 });
    expect(ready.ok).toBe(true);
    if (ready.ok) expect(ready.cost).toBe(400);
  });
});
