import { computeRaidLoot } from '../game/economy';

export interface DuelPayout {
  stolen: number;
  received: number;
  destroyed: number;
}

export function duelPayout(loserValuables: number, loserTier: number): DuelPayout {
  const loot = computeRaidLoot({ defenderValuables: loserValuables, safeTier: loserTier, lostLast24h: 0 });
  return { stolen: loot.stolen, received: loot.raiderReceives, destroyed: loot.destroyed };
}
