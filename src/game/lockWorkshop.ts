import { deriveLockSolution, verifyLockAnswer, type VerifiableLockType } from './lockSolutions';
import { ECONOMY } from './constants';

export interface WorkshopLock {
  id: string;
  type: VerifiableLockType;
  name: string;
  difficulty: number;
  seed: string;
  live: boolean;
  rank: number;
  holds: number;
  raids: number;
}

export function canPublishLock(lock: WorkshopLock, answer: string | number[] | string[], timeSpentMs: number): { ok: boolean; reason?: string } {
  if (timeSpentMs < ECONOMY.solveFloorMs.keypad) return { ok: false, reason: 'below_solve_floor' };
  const floor = ECONOMY.solveFloorMs[lock.type] ?? ECONOMY.solveFloorMs.custom;
  if (timeSpentMs < floor) return { ok: false, reason: 'below_solve_floor' };
  if (!verifyLockAnswer(lock.type, lock.seed, lock.difficulty, answer)) return { ok: false, reason: 'creator_solution_mismatch' };
  return { ok: true };
}

export function workshopSolution(lock: WorkshopLock) {
  return deriveLockSolution(lock.type, lock.seed, lock.difficulty);
}
