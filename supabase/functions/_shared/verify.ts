// Server-side outcome verification for a submitted attack.
//
// The exploit this closes: a client POSTing `{passed:true, score:0.85}`
// for every module WITHOUT playing anything was accepted as a win. The
// old path only ran plausibility sanity checks — it never confirmed the
// game was actually beaten. Any non-DSL safe could be forged.
//
// Verification classes per module (see PROGRESS-SECURITY.md):
//   - DSL games (mode='dsl_program'): DETERMINISTIC REPLAY of the
//     client's recorded input trace from the issued seed. `passed` iff
//     the replay wins.
//   - Answer locks (keypad, colorcode, sequence, combination): the
//     server recomputes the seed-derived secret and compares the
//     player's SUBMITTED answer. `passed` iff they match exactly.
//   - Everything else (skill/arcade games, luck/timing locks, engine_config
//     customs): NOT raid-legal. If one appears in a submitted raid it is
//     recorded as failed — plausibility is no longer enough to pass.
//
// For DSL + answer locks the client's self-reported passed/score is
// IGNORED — only the server's recomputation decides.

import type { SecurityLoadout } from './types.ts';
import type { AttackModuleSeed } from './attack-flow.ts';
import { replayDslTrace, type Direction } from './dsl-runtime.ts';
import { validateDsl, type DslGame } from './dsl.ts';
import {
  countVerifiableModules,
  isVerifiableLockType,
  verifyLockAnswer,
} from './lock-solutions.ts';
import { verifyChessAnswer } from './chess-puzzle.ts';
import { SUPPORTED_MODULE_TYPES, renderableType } from './roster.ts';
import { ECONOMY } from './constants.ts';

const SUPPORTED = new Set<string>(SUPPORTED_MODULE_TYPES);

export type VerificationMethod = 'replay' | 'answer' | 'plausibility' | 'missing' | 'unsupported';

export interface SubmittedResultV {
  moduleType: string;
  moduleIndex: number;
  score: number;
  passed: boolean;
  timeSpent: number;
  /** Ordered per-tick player directions, required to verify DSL wins. */
  inputTrace?: Direction[];
  /** Player's actual answer for a seed-answer lock (digits string or
   *  int array). Recomputed + compared server-side. */
  answer?: unknown;
}

export interface VerifiedRow {
  attack_id: string;
  module_index: number;
  module_type: string;
  score: number;
  passed: boolean;
  time_spent_ms: number;
  /** How `passed` was decided (internal; not persisted to attack_results). */
  method: VerificationMethod;
  reason?: string;
}

export type VerifyResult =
  | {
      ok: true;
      rows: VerifiedRow[];
      allPassed: boolean;
      submittedCount: number;
      verifiableCount: number;
      /** Modules whose type the shipped client cannot render (server /
       *  client version skew). Non-zero means the attack must be VOIDED
       *  and the stake refunded — the player could not have played it.
       *  See submit_result and PROGRESS-TACTILE.md §7. */
      unsupportedCount: number;
      unsupportedTypes: string[];
    }
  | { ok: false; error: string; at: number; reason?: string };

const MAX_TIME_MS = 180_000;
const clampTime = (t: number): number =>
  Number.isFinite(t) ? Math.min(MAX_TIME_MS, Math.max(0, Math.round(t))) : 0;

function coerceDsl(config: unknown): DslGame | null {
  const v = validateDsl(config);
  return v.ok ? v.program : null;
}

function isDslModule(mod: { customConfig?: { mode?: string } }, seed?: AttackModuleSeed): boolean {
  return mod.customConfig?.mode === 'dsl_program' || seed?.mode === 'dsl_program';
}

/**
 * Recompute the true per-module outcome for an attack, server-side.
 * Returns the rows to persist, whether every module passed, and how many
 * modules were independently verifiable (for the composition guarantee).
 * Missing results are recorded as failed. A non-verifiable result that is
 * physically implausible is rejected outright (the caller returns 422).
 */
export function verifyAttack(
  attackId: string,
  loadout: SecurityLoadout,
  moduleSeeds: AttackModuleSeed[],
  submitted: SubmittedResultV[]
): VerifyResult {
  const expected = loadout.modules.length;
  const rows: VerifiedRow[] = [];
  const unsupported: string[] = [];
  let allPassed = expected > 0;
  let submittedCount = 0;

  for (let i = 0; i < expected; i++) {
    const mod = loadout.modules[i];
    const seed = moduleSeeds[i];

    // --- Unrenderable module (version skew) -------------------------
    // The server dealt a lock this client build has no component for,
    // so the player was shown an error instead of a game. Record it as
    // NOT passed (it must never be a free pass toward a breach) and
    // report it so submit_result can void the attack and refund the
    // stake instead of charging the player for our deploy skew.
    const rType = renderableType(mod);
    if (rType !== null && !SUPPORTED.has(rType)) {
      rows.push({
        attack_id: attackId,
        module_index: i,
        module_type: mod.type,
        score: 0,
        passed: false,
        time_spent_ms: 0,
        method: 'unsupported',
        reason: 'unsupported_module_type',
      });
      unsupported.push(rType);
      allPassed = false;
      continue;
    }

    if (i >= submitted.length) {
      // No result for this module → failed (early exit / abandon).
      rows.push({
        attack_id: attackId,
        module_index: i,
        module_type: mod.type,
        score: 0,
        passed: false,
        time_spent_ms: 0,
        method: 'missing',
      });
      allPassed = false;
      continue;
    }

    const r = submitted[i];
    if (r.moduleIndex !== i) return { ok: false, error: 'module_index_out_of_order', at: i };
    if (r.moduleType !== mod.type) return { ok: false, error: 'module_type_mismatch', at: i };

    // --- DSL custom game: deterministic replay ---------------------
    if (isDslModule(mod, seed)) {
      const program = coerceDsl(seed?.config ?? mod.customConfig?.config);
      const trace = Array.isArray(r.inputTrace) ? r.inputTrace : [];
      let passed = false;
      let reason: string | undefined;
      if (!program) {
        reason = 'dsl_config_invalid';
      } else if (trace.length === 0) {
        reason = 'no_input_trace';
      } else {
        const res = replayDslTrace(program, seed!.seed, trace);
        passed = res.won;
        reason = res.won ? undefined : res.reason ?? 'replay_lost';
      }
      rows.push({
        attack_id: attackId,
        module_index: i,
        module_type: mod.type,
        score: passed ? 1 : 0,
        passed,
        time_spent_ms: clampTime(r.timeSpent),
        method: 'replay',
        reason,
      });
      submittedCount++;
      if (!passed) allPassed = false;
      continue;
    }

    // --- Chess puzzle: replay the submitted mating line ------------
    // Class 1a: the position derives from (seed, difficulty); the
    // server replays the player's white moves against the deterministic
    // best defense and passes iff mate lands within the move budget.
    if (mod.type === 'chesspuzzle') {
      const difficulty = seed?.difficulty ?? mod.difficulty;
      const seedStr = seed?.seed ?? '';
      const passed = verifyChessAnswer(seedStr, difficulty, r.answer);
      rows.push({
        attack_id: attackId,
        module_index: i,
        module_type: mod.type,
        score: passed ? 1 : 0,
        passed,
        time_spent_ms: clampTime(r.timeSpent),
        method: 'answer',
        reason: passed ? undefined : (r.answer === undefined ? 'no_answer' : 'answer_mismatch'),
      });
      submittedCount++;
      if (!passed) allPassed = false;
      continue;
    }

    // --- Seed-answer lock: recompute + compare ---------------------
    if (isVerifiableLockType(mod.type)) {
      // The issued seed carries the same difficulty the client rendered.
      const difficulty = seed?.difficulty ?? mod.difficulty;
      const seedStr = seed?.seed ?? '';
      const passed = verifyLockAnswer(mod.type, seedStr, difficulty, r.answer);
      rows.push({
        attack_id: attackId,
        module_index: i,
        module_type: mod.type,
        score: passed ? 1 : 0,
        passed,
        time_spent_ms: clampTime(r.timeSpent),
        method: 'answer',
        reason: passed ? undefined : (r.answer === undefined ? 'no_answer' : 'answer_mismatch'),
      });
      submittedCount++;
      if (!passed) allPassed = false;
      continue;
    }

    // --- Not raid-verifiable: never a pass -------------------------
    // Luck/timing/arcade/engine_config locks cannot be proven server-
    // side, so a submitted "win" is recorded as a failure. Practice
    // play still uses the client; raids never trust these results.
    rows.push({
      attack_id: attackId,
      module_index: i,
      module_type: mod.type,
      score: 0,
      passed: false,
      time_spent_ms: clampTime(r.timeSpent),
      method: 'unsupported',
      reason: 'practice_only_lock',
    });
    submittedCount++;
    allPassed = false;
  }

  for (const row of rows) {
    if (!row.passed) continue;
    const floor = ECONOMY.solveFloorMs[row.module_type as keyof typeof ECONOMY.solveFloorMs]
      ?? ECONOMY.solveFloorMs.custom;
    if (row.time_spent_ms < floor) {
      row.passed = false;
      row.score = 0;
      row.reason = 'below_solve_floor';
      allPassed = false;
    }
  }

  if (expected === 0) allPassed = false;
  return {
    ok: true,
    rows,
    allPassed,
    submittedCount,
    verifiableCount: countVerifiableModules(loadout),
    unsupportedCount: unsupported.length,
    unsupportedTypes: [...new Set(unsupported)],
  };
}
