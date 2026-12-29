// Mappers that turn server settlement payloads into the client-side
// history records the History screen renders.
//
// Server-resolved attacks (submit_result) and defenses (resolve_defense)
// previously only produced a transient notification, so a real 31 TK
// loss never showed up in History (UX-FINDINGS P1.1). These pure helpers
// build the same AttackResult / DefenseEvent shapes the local path uses,
// so both sides of a fight land in the persisted activity log.

import type { ResolvedAttack } from '../services/api';
import type { AttackResult, DefenseEvent } from '../types';
import type { SubmitResultPayload } from '../services/api';
import { ECONOMY } from './constants';

/** Settled attack row as stored in `attacks` (pending rows are excluded
 *  by the History fetch). Used to rebuild the activity log from the
 *  server after a refresh, sign-in on another device, or a missed poll. */
export interface SettledAttackRow {
  id: string;
  attacker_id: string;
  defender_safe_id: string | null;
  is_bot_target: boolean;
  bot_target: { handle?: string | null } | null;
  stake: number;
  status: string;
  loot: number;
  platform_fee: number;
  resolved_at: string | null;
  created_at: string;
}

export interface ServerAttackContext {
  /** Opaque id for the resolved attack (used as the history row key). */
  attackId: string;
  targetName: string;
}

/** Build a History AttackResult from a server submit_result payload. */
export function buildServerAttackResult(
  payload: SubmitResultPayload,
  ctx: ServerAttackContext,
  timestamp: number
): AttackResult {
  const success = payload.status === 'won';
  const destroyed = success ? Math.round(payload.loot * ECONOMY.valuables.destructionRate) : 0;
  const netLoot = success ? Math.max(0, payload.loot - destroyed) : 0;
  const modules = payload.modules ?? [];
  const totalScore = modules.length
    ? modules.reduce((sum, m) => sum + m.score, 0) / modules.length
    : 0;
  return {
    id: `attack-${ctx.attackId}`,
    timestamp,
    // Namespaced so it can't collide with a client bot id.
    targetId: `server:${ctx.attackId}`,
    targetName: ctx.targetName,
    success,
    moduleScores: modules.map((m) => ({
      moduleId: `${ctx.attackId}-${m.moduleIndex}`,
      score: m.score,
      passed: m.passed,
    })),
    totalScore,
    threshold: 1,
    stakePaid: payload.stake,
    lootGained: netLoot,
    platformFee: payload.platformFee,
  };
}

/** Build a History DefenseEvent from a server resolve_defense payload. */
/**
 * Turn a settled attack against this safe into a History row.
 *
 * The outcome is read straight from the attack row that submit_result
 * already decided — nothing here re-adjudicates. `success` is from the
 * DEFENDER's point of view: the attack row stores 'won' when the
 * attacker breached, which is a loss for us.
 */
export function buildDefenseEventFromAttack(
  attack: ResolvedAttack,
  insurancePayout = 0
): DefenseEvent {
  const attackerBreached = attack.status === 'won';
  return {
    // Stable id: re-reporting the same attack must not duplicate it.
    id: `defense-${attack.attackId}`,
    timestamp: new Date(attack.resolvedAt).getTime(),
    attackerName: attack.attackerHandle,
    success: !attackerBreached,
    moduleResults: [],
    feeEarned: attack.feeEarned,
    lootLost: attack.lootLost,
    insurancePayout,
    locksCracked: attack.locksCracked,
    lockCount: attack.lockCount,
  };
}

export function settledAttackTimestamp(row: SettledAttackRow): number {
  return new Date(row.resolved_at ?? row.created_at).getTime();
}

/** Rebuild an attacker-side History row from a settled `attacks` record. */
export function buildAttackResultFromSettledRow(
  row: SettledAttackRow,
  targetName: string,
): AttackResult {
  const success = row.status === 'won';
  const platformFee = row.platform_fee ?? 0;
  const loot = row.loot ?? 0;
  return {
    id: `attack-${row.id}`,
    timestamp: settledAttackTimestamp(row),
    targetId: `server:${row.id}`,
    targetName,
    success,
    moduleScores: [],
    totalScore: success ? 1 : 0,
    threshold: 1,
    stakePaid: row.stake ?? 0,
    lootGained: success ? Math.max(0, loot - Math.round(loot * ECONOMY.valuables.destructionRate)) : 0,
    platformFee,
  };
}

/** Rebuild a defender-side History row from a settled `attacks` record. */
export function buildDefenseEventFromSettledRow(
  row: SettledAttackRow,
  attackerHandle: string,
): DefenseEvent {
  const attackerWon = row.status === 'won';
  return buildDefenseEventFromAttack({
    attackId: row.id,
    attackerHandle,
    status: row.status,
    resolvedAt: row.resolved_at ?? row.created_at,
    stake: row.stake ?? 0,
    loot: row.loot ?? 0,
    lootLost: attackerWon ? (row.loot ?? 0) : 0,
    feeEarned: attackerWon ? 0 : (row.stake ?? 0),
  });
}

/** Keep one row per id; later lists win so a fresh server fetch replaces
 *  a stale local copy of the same fight. Newest first, capped at 50. */
export function mergeHistoryById<T extends { id: string; timestamp: number }>(
  existing: T[],
  incoming: T[],
  limit = 50,
): T[] {
  const byId = new Map<string, T>();
  for (const row of existing) byId.set(row.id, row);
  for (const row of incoming) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => b.timestamp - a.timestamp).slice(0, limit);
}

