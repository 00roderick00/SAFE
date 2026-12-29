import { describe, expect, it } from 'vitest';
import { canPublishLock, workshopSolution, type WorkshopLock } from './lockWorkshop';
import { ECONOMY } from './constants';

const lock: WorkshopLock = {
  id: 'w1',
  type: 'keypad',
  name: 'Starter keypad',
  difficulty: 0.2,
  seed: 'workshop-seed',
  live: false,
  rank: 0,
  holds: 0,
  raids: 0,
};

describe('lock workshop publish gate', () => {
  it('refuses a lock the creator has not solved', () => {
    const result = canPublishLock(lock, '0000', 5000);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('creator_solution_mismatch');
  });

  it('refuses a correct solution that arrives faster than the human floor', () => {
    const answer = workshopSolution(lock).join('');
    const result = canPublishLock(lock, answer, ECONOMY.solveFloorMs.keypad - 1);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('below_solve_floor');
  });

  it('publishes only after a checked solution at or above the floor', () => {
    const answer = workshopSolution(lock).join('');
    expect(canPublishLock(lock, answer, ECONOMY.solveFloorMs.keypad).ok).toBe(true);
  });
});
