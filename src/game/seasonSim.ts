import { computeRaidLoot, clampSafeTier } from './economy';
import { ECONOMY } from './constants';
import { levelFromXp, tiersCanMeet, upgradeCheck } from './progressionRules';

export interface SimPlayer {
  id: string;
  tier: number;
  valuables: number;
  xp: number;
  rankPoints: number;
}

export interface SimResult {
  players: SimPlayer[];
  blockedHighOnLow: number;
  raids: number;
}

/** Scripted 30-day season. Higher tiers cannot raid more than one tier away. */
export function simulateSeason(days = 30): SimResult {
  const players: SimPlayer[] = Array.from({ length: 12 }, (_, i) => ({
    id: `p${i}`,
    tier: 1 + (i % 4),
    valuables: 1200 + i * 350,
    xp: i * 15,
    rankPoints: 0,
  }));
  let blockedHighOnLow = 0;
  let raids = 0;

  for (let day = 0; day < days; day++) {
    for (const attacker of players) {
      const targets = players.filter((defender) => defender.id !== attacker.id);
      const legal = targets.filter((defender) => tiersCanMeet(attacker.tier, defender.tier));
      const illegal = targets.find((defender) => attacker.tier >= defender.tier + 2);
      if (illegal) blockedHighOnLow += 1;
      const target = legal[day % Math.max(1, legal.length)];
      if (!target) continue;
      raids += 1;
      const loot = computeRaidLoot({ defenderValuables: target.valuables, safeTier: target.tier });
      // Alternate wins so both sides of the economy move.
      const won = (day + attacker.tier + target.tier) % 3 !== 0;
      if (won && loot.stolen > 0) {
        target.valuables = Math.max(0, target.valuables - loot.defenderLoses);
        attacker.valuables += loot.raiderReceives;
        attacker.xp += ECONOMY.progression.xpPerWin;
        attacker.rankPoints += ECONOMY.progression.rankPointsWin;
      } else {
        target.xp += ECONOMY.progression.xpPerHold;
        target.rankPoints += ECONOMY.progression.rankPointsHold;
      }
    }
    for (const player of players) {
      const check = upgradeCheck({
        tier: player.tier,
        level: levelFromXp(player.xp),
        valuables: player.valuables,
      });
      if (check.ok) {
        player.valuables -= check.cost;
        player.tier = check.nextTier;
      }
      player.tier = clampSafeTier(player.tier);
    }
  }

  return { players, blockedHighOnLow, raids };
}
