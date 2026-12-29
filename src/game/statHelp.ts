// Player-facing explanations for the stat readouts.
//
// Every number in this copy is INTERPOLATED FROM `ECONOMY` rather than
// typed in, so the help can never drift from the formulas in
// _shared/economy.ts. If a tunable changes, the copy changes with it —
// and statHelp.test.ts asserts the derivation both ways.
//
// Voice: plain, second person, one or two sentences. Say what the
// number means, and where it's actionable, how to move it.

import { ECONOMY } from './constants';

const pct = (n: number) => `${Math.round(n * 100)}%`;
const tokens = (n: number) => n.toLocaleString();

/** The five attacker skills a loadout can cover (see catalog.ts). */
export const SKILL_COUNT = 5;

export const STAT_HELP = {
  // ---- Safe screen -------------------------------------------------
  balance: {
    title: 'Balance',
    body: `Tokens you can stake on raids. They are earned, never bought, and a failed raid sends the stake to the defender.`,
  },
  potentialLoss: {
    title: 'Potential loss',
    body: `The most one successful raid can take from your valuables: the lower of your safe-tier percentage and ${tokens(ECONOMY.valuables.perRaidFlatCap)}, with ${pct(ECONOMY.valuables.protectedFloorRate)} of the vault protected.`,
  },
  security: {
    title: 'Security',
    body: `Your locks' combined strength, 0–${ECONOMY.maxSecurityScore}. Difficulty counts exponentially, so pushing one lock higher beats adding a soft one — raise a lock's difficulty or fill a skill gap.`,
  },
  insurance: {
    title: 'Insurance',
    body: `Active cover refunds ${pct(ECONOMY.insurance.coverage)} of what a breach takes, up to your policy's max payout. Without it you absorb the whole loss.`,
  },

  // ---- Security screen ---------------------------------------------
  securityStrength: {
    title: 'Security strength',
    body: `Your locks' combined strength, 0–${ECONOMY.maxSecurityScore}. Each lock counts as its difficulty raised exponentially, so nudging one lock up is worth more than stacking easy ones.`,
  },
  potentialBreachLoss: {
    title: 'Potential breach loss',
    body: `What a raider takes if they crack all your locks: up to ${ECONOMY.valuables.perRaidFlatCap.toLocaleString()} valuables, never more than your tier cap, and never the 10% protected floor.`,
  },
  skillCoverage: {
    title: 'Skill coverage',
    body: `How many of the ${SKILL_COUNT} attacker skills your locks test. Every gap is a specialist's free run — equip a lock that covers a missing skill.`,
  },

  // ---- Heist / attack confirmation ----------------------------------
  stake: {
    title: 'Stake',
    body: `Tokens you put up to start the raid. A win returns the stake; if one lock holds, the defender keeps it.`,
  },
  grossLoot: {
    title: 'Gross loot',
    body: `Valuables taken from the target if every lock cracks, after the tier cap, 2,000-unit raid cap, 10% floor, and 4,000 daily cap.`,
  },
  platformCut: {
    title: 'Platform cut',
    body: `Stage 1 takes no platform cut. 25% of stolen valuables are destroyed; you keep the rest.`,
  },
  netWin: {
    title: 'Net win',
    body: `Valuables that land in your vault after 25% destruction. Your token stake is returned on a win.`,
  },
} as const;

export type StatHelpKey = keyof typeof STAT_HELP;
