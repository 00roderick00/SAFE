// In-browser Stage 1 backend for demo mode. Same rules as the Edge
// Functions: server-style lock verification, tokens vs valuables, caps,
// floor, destruction, cooldown, shield, revenge, and stake refund on win.

import { ECONOMY, MODULE_CONFIG } from '../game/constants';
import {
  calculateSecurityScore,
  raidCooldownRemainingMs,
} from '../game/economy';
import { computeStake, computeLootSplit, buildAttackSeeds, type AttackModuleSeed, type AttackStartPayload } from '../../supabase/functions/_shared/attack-flow';
import { verifyAttack, type SubmittedResultV } from '../../supabase/functions/_shared/verify';
import { isRaidReadyLoadout } from '../../supabase/functions/_shared/lock-solutions';
import { migratePracticeOnlyLoadout, migrateRetiredLoadout } from '../game/roster';
import type { SecurityLoadout, SecurityModule, ModuleType } from '../types';
import type { SettledAttackRow } from '../game/history';
import type {
  DefenseTickPayload,
  ExposurePayload,
  SubmitResultPayload,
  TargetCard,
  Profile,
} from './api';
import { DEMO_PLAYER_ID, DEMO_STORAGE_KEY, DEMO_SESSION_KEY } from './demoMode';
import { usePlayerStore } from '../store/playerStore';
import { firstWinBonusDue, refillTickets, spendTicket, utcDay } from '../game/daily';
import { track } from './analytics';
import { levelFromXp, lockSlotsForTier, tiersCanMeet, upgradeCheck, seasonIndex, cosmeticForRank } from '../game/progressionRules';
import { pushAlert } from './alerts';
import { addFriendPoints, listFriends } from './friends';

interface DemoVault {
  id: string;
  ownerId: string;
  handle: string;
  tokens: number;
  valuables: number;
  safeTier: number;
  xp: number;
  rankPoints: number;
  cosmetic: string | null;
  loadout: SecurityLoadout;
  lastAttackedAt: string | null;
  exposedUntil: string | null;
  shieldUntil: string | null;
  tagline: string;
}

interface DemoAttack {
  id: string;
  attackerId: string;
  attackerHandle: string;
  defenderSafeId: string;
  defenderOwnerId: string;
  stake: number;
  status: 'pending' | 'won' | 'lost';
  loot: number;
  platformFee: number;
  loadout: SecurityLoadout;
  seeds: AttackModuleSeed[];
  createdAt: string;
  resolvedAt: string | null;
  results: { moduleIndex: number; score: number; passed: boolean }[];
}

interface RevengeRight {
  id: string;
  defenderId: string;
  attackerId: string;
  expiresAt: string;
  usedAt: string | null;
}

interface LossRow {
  ownerId: string;
  amount: number;
  at: string;
}

interface DemoState {
  playerStarted: boolean;
  handle: string;
  vaults: DemoVault[];
  attacks: DemoAttack[];
  revenge: RevengeRight[];
  losses: LossRow[];
  incomingDueAt: number | null;
  tickets: number;
  ticketsUpdatedAt: string;
  lastFirstWinOn: string | null;
  firstRaidWon: boolean;
  firstDefenceHeld: boolean;
}

const nowIso = () => new Date().toISOString();

function moduleOf(type: ModuleType, difficulty: number, slot: number): SecurityModule {
  const config = MODULE_CONFIG[type];
  return {
    id: `demo-${type}-${slot}`,
    type,
    difficulty,
    weight: config.baseWeight,
    name: config.name,
    description: config.description,
  };
}

function loadoutOf(types: ModuleType[], difficulty: number): SecurityLoadout {
  const modules = types.map((type, index) => moduleOf(type, difficulty, index));
  return { modules, effectiveScore: calculateSecurityScore({ modules, effectiveScore: 0 }) };
}

function seedState(): DemoState {
  const player: DemoVault = {
    id: 'safe-demo-player',
    ownerId: DEMO_PLAYER_ID,
    handle: 'You',
    tokens: ECONOMY.startingBalance,
    valuables: ECONOMY.startingValuables,
    safeTier: 1,
    xp: 0,
    rankPoints: 0,
    cosmetic: null,
    loadout: loadoutOf(['keypad', 'pattern', 'safedial'], 0.28),
    lastAttackedAt: null,
    exposedUntil: null,
    shieldUntil: null,
    tagline: 'Your demo vault',
  };

  const bots: DemoVault[] = [
    { id: 'bot-soft', ownerId: 'bot-soft', handle: 'TinBox', tokens: 800, valuables: 900, safeTier: 1, xp: 0, rankPoints: 10, cosmetic: null, loadout: loadoutOf(['keypad', 'pattern', 'colorcode'], 0.18), lastAttackedAt: null, exposedUntil: new Date(Date.now() + 86_400_000).toISOString(), shieldUntil: null, tagline: 'Soft starter vault' },
    { id: 'bot-mid', ownerId: 'bot-mid', handle: 'BrassDoor', tokens: 1400, valuables: 2200, safeTier: 2, xp: 80, rankPoints: 40, cosmetic: null, loadout: loadoutOf(['colorcode', 'safedial', 'keypad'], 0.42), lastAttackedAt: null, exposedUntil: new Date(Date.now() + 86_400_000).toISOString(), shieldUntil: null, tagline: 'Mid-tier dials' },
    { id: 'bot-hard', ownerId: 'bot-hard', handle: 'NightVault', tokens: 2100, valuables: 4800, safeTier: 3, xp: 160, rankPoints: 90, cosmetic: null, loadout: loadoutOf(['safedial', 'chesspuzzle', 'pattern'], 0.62), lastAttackedAt: null, exposedUntil: new Date(Date.now() + 86_400_000).toISOString(), shieldUntil: null, tagline: 'Hard checkmate door' },
    { id: 'bot-elite', ownerId: 'bot-elite', handle: 'IronCrown', tokens: 3000, valuables: 9000, safeTier: 4, xp: 280, rankPoints: 160, cosmetic: null, loadout: loadoutOf(['chesspuzzle', 'safedial', 'pattern'], 0.78), lastAttackedAt: null, exposedUntil: new Date(Date.now() + 86_400_000).toISOString(), shieldUntil: null, tagline: 'Elite tier-4 vault' },
    { id: 'bot-rich', ownerId: 'bot-rich', handle: 'GoldRoom', tokens: 1800, valuables: 12000, safeTier: 2, xp: 70, rankPoints: 35, cosmetic: null, loadout: loadoutOf(['colorcode', 'pattern', 'keypad'], 0.35), lastAttackedAt: null, exposedUntil: new Date(Date.now() + 86_400_000).toISOString(), shieldUntil: null, tagline: 'Rich, lightly locked' },
    { id: 'bot-raider', ownerId: 'bot-raider', handle: 'RedSpecter', tokens: 1600, valuables: 2600, safeTier: 2, xp: 90, rankPoints: 55, cosmetic: null, loadout: loadoutOf(['keypad', 'safedial', 'pattern'], 0.4), lastAttackedAt: null, exposedUntil: new Date(Date.now() + 86_400_000).toISOString(), shieldUntil: null, tagline: 'Will raid you if you expose' },
  ];

  return {
    playerStarted: false,
    handle: 'You',
    vaults: [player, ...bots],
    attacks: [],
    revenge: [],
    losses: [],
    incomingDueAt: null,
    tickets: ECONOMY.daily.raidTickets,
    ticketsUpdatedAt: nowIso(),
    lastFirstWinOn: null,
    firstRaidWon: false,
    firstDefenceHeld: false,
  };
}

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return seedState();
    const parsed = JSON.parse(raw) as DemoState;
    if (!parsed?.vaults?.length) return seedState();
    const fresh = seedState();
    return {
      ...fresh,
      ...parsed,
      tickets: parsed.tickets ?? fresh.tickets,
      ticketsUpdatedAt: parsed.ticketsUpdatedAt ?? fresh.ticketsUpdatedAt,
      lastFirstWinOn: parsed.lastFirstWinOn ?? null,
      firstRaidWon: Boolean(parsed.firstRaidWon),
      firstDefenceHeld: Boolean(parsed.firstDefenceHeld),
      vaults: (parsed.vaults ?? fresh.vaults).map((vault) => ({
        ...vault,
        xp: vault.xp ?? 0,
        rankPoints: vault.rankPoints ?? 0,
        cosmetic: vault.cosmetic ?? null,
      })),
    };
  } catch {
    return seedState();
  }
}

function saveState(state: DemoState) {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
}

function playerVault(state: DemoState): DemoVault {
  return state.vaults.find((v) => v.ownerId === DEMO_PLAYER_ID)!;
}

function vaultById(state: DemoState, id: string): DemoVault | undefined {
  return state.vaults.find((v) => v.id === id);
}

function lostLast24h(state: DemoState, ownerId: string): number {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return state.losses
    .filter((row) => row.ownerId === ownerId && Date.parse(row.at) >= cutoff)
    .reduce((sum, row) => sum + row.amount, 0);
}

function playerRaidCount(state: DemoState): number {
  return state.attacks.filter((attack) => attack.attackerId === DEMO_PLAYER_ID).length;
}

function starterTinBox(state: DemoState, vaultId: string): boolean {
  return vaultId === 'bot-soft' && playerRaidCount(state) < ECONOMY.firstSession.botRaidsBeforeExposure;
}

function cardFor(vault: DemoVault, attackerTokens: number, firstRaidWon = true, starterSoft = !firstRaidWon): TargetCard {
  const loadout = starterSoft && vault.id === 'bot-soft' ? loadoutOf(['pattern'], ECONOMY.firstSession.starterDifficulty) : vault.loadout;
  const score = calculateSecurityScore(loadout);
  const cooldown = raidCooldownRemainingMs(vault.lastAttackedAt);
  const card: TargetCard = {
    id: vault.id,
    handle: vault.handle,
    balance: vault.valuables,
    securityScore: score,
    securityLoadout: loadout,
    difficultyBand: score >= 67 ? 'brutal' : score >= 34 ? 'tricky' : 'soft',
    lootRange: vault.valuables > 2000 ? 'rich' : vault.valuables > 500 ? 'moderate' : 'small',
    attackFee: computeStake(vault.valuables, score, attackerTokens),
    isBot: vault.ownerId !== DEMO_PLAYER_ID,
    tagline: vault.tagline,
    lastAttackedAt: vault.lastAttackedAt,
  };
  if (cooldown > 0) card.cooldownRemainingMs = cooldown;
  if (!isRaidReadyLoadout(vault.loadout)) card.unattackableReason = 'no_verifiable_lock';
  return card;
}

function settleIncomingIfDue(state: DemoState) {
  if (!state.incomingDueAt || Date.now() < state.incomingDueAt) return;
  const player = playerVault(state);
  const pending = state.attacks.find((a) => a.defenderOwnerId === DEMO_PLAYER_ID && a.status === 'pending');
  if (!pending) {
    state.incomingDueAt = null;
    return;
  }
  // The first defence is scripted to hold, so a new player sees their
  // locks repel a raid. Later raids follow lock difficulty.
  const avg = player.loadout.modules.reduce((s, m) => s + m.difficulty, 0) / Math.max(1, player.loadout.modules.length);
  const botWins = state.firstDefenceHeld ? avg < 0.55 : false;
  resolveAttack(state, pending, botWins, true);
  if (!botWins) {
    state.firstDefenceHeld = true;
    track('first_defence_held', { attacker: pending.attackerHandle });
  }
  state.incomingDueAt = null;
}

function startIncomingRaid(state: DemoState) {
  const player = playerVault(state);
  if (!player.exposedUntil || Date.parse(player.exposedUntil) <= Date.now()) return;
  if (!state.firstRaidWon) return;
  const started = Date.parse(state.ticketsUpdatedAt);
  let lockFitted = false;
  let sessionStarted = started;
  try {
    const session = JSON.parse(localStorage.getItem('safe-first-session-v1') || '{}') as { lockFitted?: boolean; startedAt?: number };
    lockFitted = Boolean(session.lockFitted);
    if (session.startedAt) sessionStarted = session.startedAt;
  } catch { /* no session yet */ }
  const shieldMs = ECONOMY.firstSession.newPlayerShieldHours * 3600_000;
  if (!lockFitted || Date.now() - sessionStarted < shieldMs) return;
  if (player.shieldUntil && Date.parse(player.shieldUntil) > Date.now()) return;
  if (state.attacks.some((a) => a.defenderOwnerId === DEMO_PLAYER_ID && a.status === 'pending')) return;
  const raider = state.vaults.find((v) => v.ownerId === 'bot-raider')!;
  const stake = Math.min(80, Math.max(ECONOMY.feeMin, Math.round(raider.tokens * 0.08)));
  if (raider.tokens < stake) return;
  raider.tokens -= stake;
  const attack: DemoAttack = {
    id: `in-${Date.now()}`,
    attackerId: raider.ownerId,
    attackerHandle: raider.handle,
    defenderSafeId: player.id,
    defenderOwnerId: player.ownerId,
    stake,
    status: 'pending',
    loot: 0,
    platformFee: 0,
    loadout: player.loadout,
    seeds: buildAttackSeeds(`in-${Date.now()}`, player.loadout),
    createdAt: nowIso(),
    resolvedAt: null,
    results: [],
  };
  state.attacks.unshift(attack);
  pushAlert('being_raided', 'Raid incoming', `${raider.handle} is cracking your vault.`);
  player.lastAttackedAt = nowIso();
  state.incomingDueAt = Date.now() + (state.firstDefenceHeld ? 12_000 : 6_000);
}

function resolveAttack(state: DemoState, attack: DemoAttack, won: boolean, simulatedDefense: boolean) {
  const attacker = state.vaults.find((v) => v.ownerId === attack.attackerId);
  const defender = vaultById(state, attack.defenderSafeId) ?? (attack.defenderSafeId.startsWith('friend-') ? {
    id: attack.defenderSafeId,
    ownerId: attack.defenderSafeId,
    handle: 'Friend',
    tokens: 0,
    valuables: 1000,
    safeTier: 1,
    xp: 0,
    rankPoints: 0,
    cosmetic: null,
    loadout: attack.loadout,
    lastAttackedAt: null,
    exposedUntil: null,
    shieldUntil: null,
    tagline: '',
  } : undefined);
  if (!defender) return;

  if (won) {
    const split = computeLootSplit(defender.valuables, defender.safeTier, lostLast24h(state, defender.ownerId));
    attack.status = 'won';
    attack.loot = split.potentialLoot;
    attack.platformFee = 0;
    defender.valuables = Math.max(0, defender.valuables - split.defenderLoses);
    if (split.defenderLoses > 0) {
      state.losses.push({ ownerId: defender.ownerId, amount: split.defenderLoses, at: nowIso() });
    }
    if (attacker) {
      if (attack.defenderSafeId.startsWith('friend-')) {
        attacker.rankPoints = (attacker.rankPoints ?? 0) + ECONOMY.friends.friendlyWinPoints;
        addFriendPoints(attack.defenderSafeId.replace('friend-', ''), ECONOMY.friends.friendlyWinPoints);
      } else {
        attacker.valuables += split.attackerReceives;
      }
      attacker.tokens += attack.stake; // winning raid returns the stake
      if (attacker.ownerId === DEMO_PLAYER_ID) {
        const wins = state.attacks.filter((row) => row.attackerId === DEMO_PLAYER_ID && row.status === 'won').length;
        const bonus = ECONOMY.firstSession.firstWinTokens * (wins <= ECONOMY.firstSession.doubleTokenWins ? 2 : 1);
        attacker.tokens += bonus;
        if (!state.firstRaidWon) attacker.valuables += ECONOMY.firstSession.firstWinValuable;
      }
      attacker.xp = (attacker.xp ?? 0) + ECONOMY.progression.xpPerWin;
      attacker.rankPoints = (attacker.rankPoints ?? 0) + ECONOMY.progression.rankPointsWin;
      if (attacker.ownerId === DEMO_PLAYER_ID && firstWinBonusDue(state.lastFirstWinOn)) {
        attacker.valuables += ECONOMY.daily.firstWinBonusValuables;
        state.lastFirstWinOn = utcDay();
      }
      if (attacker.ownerId === DEMO_PLAYER_ID) state.firstRaidWon = true;
    }
    defender.shieldUntil = new Date(Date.now() + ECONOMY.valuables.shieldSeconds * 1000).toISOString();
    if (defender.ownerId === DEMO_PLAYER_ID) {
      pushAlert('revenge_ready', 'Revenge ready', `${attack.attackerHandle} breached you. Raid their current vault.`, state.vaults.find((v) => v.ownerId === attack.attackerId)?.id);
      state.revenge.push({
        id: `rev-${attack.id}`,
        defenderId: DEMO_PLAYER_ID,
        attackerId: attack.attackerId,
        expiresAt: new Date(Date.now() + ECONOMY.valuables.revengeWindowSeconds * 1000).toISOString(),
        usedAt: null,
      });
    }
  } else {
    attack.status = 'lost';
    attack.loot = 0;
    if (defender.ownerId !== attack.attackerId) defender.tokens += attack.stake;
    defender.xp = (defender.xp ?? 0) + ECONOMY.progression.xpPerHold;
    defender.rankPoints = (defender.rankPoints ?? 0) + ECONOMY.progression.rankPointsHold;
  }
  attack.resolvedAt = nowIso();
  void simulatedDefense;
}

export function demoSessionActive(): boolean {
  return localStorage.getItem(DEMO_SESSION_KEY) === '1' && loadState().playerStarted;
}

export function startDemoSession(handle = 'You') {
  const state = loadState();
  state.playerStarted = true;
  state.handle = handle.trim() || 'You';
  playerVault(state).handle = state.handle;
  saveState(state);
  localStorage.setItem(DEMO_SESSION_KEY, '1');
  usePlayerStore.getState().setProgressionFromServer(5, 1);
  usePlayerStore.setState({ username: state.handle, onboardingCompleted: true });
  window.dispatchEvent(new Event('safe-demo-session'));
}

export function resetDemoSession() {
  localStorage.removeItem(DEMO_STORAGE_KEY);
  localStorage.removeItem(DEMO_SESSION_KEY);
  const fresh = seedState();
  saveState(fresh);
  window.dispatchEvent(new Event('safe-demo-session'));
}

export const demoApi = {
  startAttack(input: { defenderSafeId?: string }): AttackStartPayload {
    const state = loadState();
    settleIncomingIfDue(state);
    const player = playerVault(state);
    if (state.attacks.some((a) => a.attackerId === DEMO_PLAYER_ID && a.status === 'pending')) {
      throw new Error('start_attack: attack_already_in_progress');
    }
    const friend = listFriends().find((item) => `friend-${item.code}` === input.defenderSafeId);
    const target = friend ? {
      id: `friend-${friend.code}`,
      ownerId: `friend-${friend.code}`,
      handle: friend.handle,
      tokens: 1000,
      valuables: 1000,
      safeTier: 1,
      xp: 0,
      rankPoints: friend.points,
      cosmetic: null,
      loadout: loadoutOf(['keypad'], 0.15),
      lastAttackedAt: null,
      exposedUntil: new Date(Date.now() + 86_400_000).toISOString(),
      shieldUntil: null,
      tagline: 'Friendly raid',
    } : vaultById(state, input.defenderSafeId ?? '');
    if (!target || target.ownerId === DEMO_PLAYER_ID) throw new Error('start_attack: target_not_found');
    if (!isRaidReadyLoadout(target.loadout)) throw new Error('start_attack: loadout_not_raid_ready');
    if (!tiersCanMeet(player.safeTier, target.safeTier)) throw new Error('start_attack: tier_mismatch');

    const revenge = state.revenge.find((r) => r.defenderId === DEMO_PLAYER_ID && r.attackerId === target.ownerId && !r.usedAt && Date.parse(r.expiresAt) > Date.now());
    const friendly = target.id.startsWith('friend-');
    if (!revenge && !friendly) {
      if (target.shieldUntil && Date.parse(target.shieldUntil) > Date.now()) throw new Error('start_attack: target_shielded');
      if (!target.exposedUntil || Date.parse(target.exposedUntil) <= Date.now()) throw new Error('start_attack: target_not_exposed');
    }
    const cooldown = raidCooldownRemainingMs(target.lastAttackedAt);
    if (cooldown > 0) throw new Error('start_attack: target_on_cooldown');

    const raidLoadout = starterTinBox(state, target.id)
      ? loadoutOf(['pattern'], ECONOMY.firstSession.starterDifficulty)
      : target.loadout;
    const score = calculateSecurityScore(raidLoadout);
    const spent = spendTicket({ tickets: state.tickets, updatedAt: state.ticketsUpdatedAt });
    if (!spent) throw new Error('start_attack: no_raid_tickets');
    state.tickets = spent.tickets;
    state.ticketsUpdatedAt = spent.updatedAt;

    const rawStake = computeStake(target.valuables, score, player.tokens);
    const free = ECONOMY.firstSession.freeFirstRaid && !state.firstRaidWon;
    const stake = free ? 0 : friendly ? Math.max(ECONOMY.feeMin, Math.round(rawStake * ECONOMY.friends.friendlyStakeRate)) : rawStake;
    if (player.tokens < stake) throw new Error('start_attack: insufficient_balance');

    player.tokens -= stake;
    track(state.firstRaidWon ? 'raid_started' : 'first_raid_started', { target: target.handle });
    if (!friend) target.lastAttackedAt = nowIso();
    if (revenge) revenge.usedAt = nowIso();

    const attackId = `atk-${Date.now()}`;
    const seeds = buildAttackSeeds(attackId, raidLoadout);
    const split = computeLootSplit(target.valuables, target.safeTier, lostLast24h(state, target.ownerId));
    state.attacks.unshift({
      id: attackId,
      attackerId: DEMO_PLAYER_ID,
      attackerHandle: player.handle,
      defenderSafeId: target.id,
      defenderOwnerId: target.ownerId,
      stake,
      status: 'pending',
      loot: 0,
      platformFee: 0,
      loadout: raidLoadout,
      seeds,
      createdAt: nowIso(),
      resolvedAt: null,
      results: [],
    });
    saveState(state);
    const payload: AttackStartPayload = {
      attackId,
      defenderHandle: target.handle,
      isBotTarget: true,
      stake,
      potentialLoot: split.potentialLoot,
      modules: seeds,
    };
    return payload;
  },

  submitResult(input: { attackId: string; results: SubmittedResultV[] }): SubmitResultPayload {
    const state = loadState();
    const attack = state.attacks.find((a) => a.id === input.attackId);
    if (!attack) throw new Error('submit_result: attack_not_found');
    const player = playerVault(state);
    if (attack.status !== 'pending') {
      return {
        attackId: attack.id,
        status: attack.status,
        loot: attack.loot,
        platformFee: attack.platformFee,
        stake: attack.stake,
        newBalance: player.tokens,
        modules: attack.results,
      };
    }
    const verified = verifyAttack(attack.id, attack.loadout, attack.seeds, input.results);
    if (!verified.ok) throw new Error(`submit_result: ${verified.error}`);
    const won = verified.allPassed && verified.submittedCount === attack.loadout.modules.length && isRaidReadyLoadout(attack.loadout);
    attack.results = verified.rows.map((r) => ({ moduleIndex: r.module_index, score: r.score, passed: r.passed }));
    const firstWin = won && !state.firstRaidWon;
    resolveAttack(state, attack, won, false);
    track(firstWin ? 'first_raid_won' : 'raid_settled', { won, target: attack.defenderSafeId });
    if (won) startIncomingRaid(state);
    saveState(state);
    return {
      attackId: attack.id,
      status: won ? 'won' : 'lost',
      loot: attack.loot,
      platformFee: 0,
      stake: attack.stake,
      newBalance: player.tokens,
      modules: attack.results,
    };
  },

  resolveDefense(): DefenseTickPayload {
    const state = loadState();
    settleIncomingIfDue(state);
    saveState(state);
    const player = playerVault(state);
    const exposed = Boolean(player.exposedUntil && Date.parse(player.exposedUntil) > Date.now());
    const mine = state.attacks.filter((a) => a.defenderOwnerId === DEMO_PLAYER_ID);
    return {
      checkedAt: nowIso(),
      exposed,
      exposedUntil: player.exposedUntil,
      balance: player.tokens,
      inFlight: mine.filter((a) => a.status === 'pending').map((a) => ({
        attackId: a.id,
        attackerHandle: a.attackerHandle,
        startedAt: a.createdAt,
        elapsedSeconds: Math.round((Date.now() - Date.parse(a.createdAt)) / 1000),
        lockCount: a.loadout.modules.length,
      })),
      resolved: mine.filter((a) => a.status !== 'pending').slice(0, 8).map((a) => ({
        attackId: a.id,
        attackerHandle: a.attackerHandle,
        status: a.status,
        resolvedAt: a.resolvedAt ?? nowIso(),
        stake: a.stake,
        loot: a.loot,
        lootLost: a.status === 'won' ? a.loot : 0,
        feeEarned: a.status === 'lost' ? a.stake : 0,
        locksCracked: a.results.filter((r) => r.passed).length,
        lockCount: a.loadout.modules.length,
      })),
    };
  },

  setExposure(exposed: boolean): ExposurePayload {
    const state = loadState();
    const player = playerVault(state);
    player.exposedUntil = exposed ? new Date(Date.now() + ECONOMY.heistDuration * 1000).toISOString() : null;
    if (exposed) startIncomingRaid(state);
    saveState(state);
    return {
      exposed,
      exposedUntil: player.exposedUntil,
      inFlightAttacks: state.attacks.filter((a) => a.defenderOwnerId === DEMO_PLAYER_ID && a.status === 'pending').length,
    };
  },

  fetchTargetList(count = 15): TargetCard[] {
    const state = loadState();
    settleIncomingIfDue(state);
    saveState(state);
    const player = playerVault(state);
    return state.vaults
      .filter((v) => v.ownerId !== DEMO_PLAYER_ID && tiersCanMeet(player.safeTier, v.safeTier))
      .slice(0, count)
      .map((v) => cardFor(v, player.tokens, state.firstRaidWon, starterTinBox(state, v.id)))
      .concat(listFriends().map((friend) => ({
        id: `friend-${friend.code}`,
        handle: friend.handle,
        balance: 1000,
        securityScore: 10,
        securityLoadout: loadoutOf(['keypad'], 0.15),
        difficultyBand: 'soft' as const,
        lootRange: 'small' as const,
        attackFee: Math.max(ECONOMY.feeMin, Math.round(computeStake(1000, 10, player.tokens) * ECONOMY.friends.friendlyStakeRate)),
        isBot: true,
        tagline: 'Friendly raid — points only, no valuables',
        lastAttackedAt: null,
      })));
  },

  searchTargets(query: string): TargetCard[] {
    const q = query.trim().toLowerCase();
    return this.fetchTargetList(30).filter((card) => card.handle.toLowerCase().includes(q));
  },

  getProfile(): Profile {
    const state = loadState();
    return { id: DEMO_PLAYER_ID, handle: state.handle, mmr: 1000, migrated_from_local: true };
  },

  updateProfile(patch: Partial<Pick<Profile, 'handle' | 'mmr' | 'migrated_from_local'>>) {
    const state = loadState();
    if (patch.handle) {
      state.handle = patch.handle;
      playerVault(state).handle = patch.handle;
    }
    saveState(state);
  },

  getSafe() {
    const state = loadState();
    settleIncomingIfDue(state);
    saveState(state);
    const player = playerVault(state);
    return {
      id: player.id,
      balance: player.tokens,
      valuables: player.valuables,
      security_loadout: player.loadout,
      exposed_until: player.exposedUntil,
      raid_tickets: refillTickets({ tickets: state.tickets, updatedAt: state.ticketsUpdatedAt }).tickets,
      first_raid_won: state.firstRaidWon,
      first_defence_held: state.firstDefenceHeld,
      safe_tier: player.safeTier,
      xp: player.xp ?? 0,
      rank_points: player.rankPoints ?? 0,
      cosmetic: player.cosmetic,
      lock_slots: lockSlotsForTier(player.safeTier),
    };
  },

  upgradeSafe() {
    const state = loadState();
    const player = playerVault(state);
    const check = upgradeCheck({
      tier: player.safeTier,
      level: levelFromXp(player.xp ?? 0),
      valuables: player.valuables,
    });
    if (!check.ok) throw new Error(`upgrade_safe: ${check.reason}`);
    player.valuables -= check.cost;
    player.safeTier = check.nextTier;
    saveState(state);
    return { tier: player.safeTier, valuables: player.valuables, lockSlots: lockSlotsForTier(player.safeTier) };
  },

  seasonBoard() {
    const state = loadState();
    const ranked = [...state.vaults].sort((a, b) => (b.rankPoints ?? 0) - (a.rankPoints ?? 0));
    return {
      season: seasonIndex(),
      entries: ranked.map((vault, index) => ({
        handle: vault.handle,
        tier: vault.safeTier,
        rankPoints: vault.rankPoints ?? 0,
        cosmetic: cosmeticForRank(index + 1, ranked.length),
      })),
    };
  },

  getDaily() {
    const state = loadState();
    const filled = refillTickets({ tickets: state.tickets, updatedAt: state.ticketsUpdatedAt });
    state.tickets = filled.tickets;
    state.ticketsUpdatedAt = filled.updatedAt;
    saveState(state);
    return {
      tickets: filled.tickets,
      cap: ECONOMY.daily.raidTickets,
      firstWinBonusDue: firstWinBonusDue(state.lastFirstWinOn),
      firstRaidWon: state.firstRaidWon,
      firstDefenceHeld: state.firstDefenceHeld,
    };
  },

  /** Test helper: move the ticket clock forward without waiting. */
  advanceClock(ms: number) {
    const state = loadState();
    state.ticketsUpdatedAt = new Date(Date.parse(state.ticketsUpdatedAt) - ms).toISOString();
    saveState(state);
  },

  updateLoadout(loadout: SecurityLoadout) {
    const state = loadState();
    const cleaned = migratePracticeOnlyLoadout(migrateRetiredLoadout(loadout).loadout).loadout;
    playerVault(state).loadout = {
      ...cleaned,
      effectiveScore: calculateSecurityScore(cleaned),
    };
    saveState(state);
  },

  listLeaderboardSnapshots() {
    const state = loadState();
    return state.vaults.map((v) => ({ ownerId: v.ownerId, handle: v.handle, balance: v.valuables }));
  },

  listSettledAttacks() {
    const state = loadState();
    const asAttacker = state.attacks.filter((a) => a.attackerId === DEMO_PLAYER_ID && a.status !== 'pending');
    const asDefender = state.attacks.filter((a) => a.defenderOwnerId === DEMO_PLAYER_ID && a.status !== 'pending');
    const toRow = (a: DemoAttack): SettledAttackRow => ({
      id: a.id,
      attacker_id: a.attackerId,
      defender_safe_id: a.defenderSafeId,
      is_bot_target: a.defenderOwnerId !== DEMO_PLAYER_ID,
      bot_target: { handle: state.vaults.find((v) => v.id === a.defenderSafeId)?.handle ?? a.attackerHandle },
      stake: a.stake,
      status: a.status,
      loot: a.loot,
      platform_fee: a.platformFee,
      resolved_at: a.resolvedAt,
      created_at: a.createdAt,
    });
    const attackerHandles: Record<string, string> = {};
    const defenderHandles: Record<string, string> = {};
    for (const a of asDefender) attackerHandles[a.attackerId] = a.attackerHandle;
    for (const a of asAttacker) defenderHandles[a.defenderSafeId] = state.vaults.find((v) => v.id === a.defenderSafeId)?.handle ?? 'Vault';
    return {
      asAttacker: asAttacker.map(toRow),
      asDefender: asDefender.map(toRow),
      attackerHandles,
      defenderHandles,
    };
  },

  getAttackStats() {
    const state = loadState();
    const mine = state.attacks.filter((a) => a.attackerId === DEMO_PLAYER_ID && a.status !== 'pending');
    const defended = state.attacks.filter((a) => a.defenderOwnerId === DEMO_PLAYER_ID && a.status !== 'pending');
    return { completed: mine.length + defended.length, won: mine.filter((a) => a.status === 'won').length };
  },

  listPendingAttacks() {
    return loadState().attacks
      .filter((a) => a.attackerId === DEMO_PLAYER_ID && a.status === 'pending')
      .map((a) => ({ id: a.id, created_at: a.createdAt }));
  },

  revengeTargets(): TargetCard[] {
    const state = loadState();
    const player = playerVault(state);
    const open = state.revenge.filter((r) => r.defenderId === DEMO_PLAYER_ID && !r.usedAt && Date.parse(r.expiresAt) > Date.now());
    return open
      .map((r) => state.vaults.find((v) => v.ownerId === r.attackerId))
      .filter((v): v is DemoVault => Boolean(v))
      .map((v) => ({ ...cardFor(v, player.tokens), tagline: 'Revenge raid — loot comes from their current vault' }));
  },
};

export function getDemoRevengeCards(): TargetCard[] {
  return demoApi.revengeTargets();
}
