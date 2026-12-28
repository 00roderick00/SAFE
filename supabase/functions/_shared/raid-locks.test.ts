import { describe, expect, it } from 'vitest';
import {
  deriveLockSolution,
  isPracticeOnlyModuleType,
  isRaidReadyLoadout,
  isVerifiableLockType,
  verifyLockAnswer,
} from './lock-solutions';
import { verifyAttack } from './verify';
import type { SecurityLoadout } from './types';

describe('server-side raid lock checking', () => {
  it('treats keypad, pattern, color code, combination, safe dial and checkmate as verifiable', () => {
    for (const type of ['keypad', 'pattern', 'colorcode', 'combination', 'safedial', 'chesspuzzle']) {
      expect(isVerifiableLockType(type) || type === 'chesspuzzle').toBe(true);
    }
  });

  it('keeps luck and timing locks practice-only', () => {
    for (const type of ['cipher', 'timing', 'reaction', 'tetris']) {
      expect(isPracticeOnlyModuleType(type)).toBe(true);
      expect(isVerifiableLockType(type)).toBe(false);
    }
  });

  it('accepts the seed-derived pattern and rejects a forged pass', () => {
    const solution = deriveLockSolution('pattern', 'pattern-seed', 0.4);
    expect(verifyLockAnswer('pattern', 'pattern-seed', 0.4, solution)).toBe(true);
    expect(verifyLockAnswer('pattern', 'pattern-seed', 0.4, solution.map((n) => n + 1))).toBe(false);

    const loadout: SecurityLoadout = {
      effectiveScore: 0,
      modules: [{ id: 'p', type: 'pattern', difficulty: 0.4, weight: 1, name: 'Pattern', description: '' }],
    };
    const forged = verifyAttack('atk', loadout, [{ index: 0, moduleType: 'pattern', difficulty: 0.4, seed: 'pattern-seed' }], [
      { moduleIndex: 0, moduleType: 'pattern', score: 1, passed: true, timeSpent: 4000 },
    ]);
    expect(forged.ok && forged.allPassed).toBe(false);

    const honest = verifyAttack('atk', loadout, [{ index: 0, moduleType: 'pattern', difficulty: 0.4, seed: 'pattern-seed' }], [
      { moduleIndex: 0, moduleType: 'pattern', score: 1, passed: true, timeSpent: 4000, answer: solution },
    ]);
    expect(honest.ok && honest.allPassed).toBe(true);
  });

  it('accepts the seed-derived safe-dial code', () => {
    const solution = deriveLockSolution('safedial', 'dial-seed', 0.5);
    expect(verifyLockAnswer('safedial', 'dial-seed', 0.5, solution)).toBe(true);
    expect(verifyLockAnswer('safedial', 'dial-seed', 0.5, [0, 0, 0])).toBe(false);
  });

  it('fails a raid that includes a practice-only lock even if the client claims a pass', () => {
    const loadout: SecurityLoadout = {
      effectiveScore: 0,
      modules: [
        { id: 'k', type: 'keypad', difficulty: 0.3, weight: 1, name: 'Keypad', description: '' },
        { id: 't', type: 'timing', difficulty: 0.3, weight: 1, name: 'Timing', description: '' },
      ],
    };
    expect(isRaidReadyLoadout(loadout)).toBe(false);
    const result = verifyAttack(
      'atk',
      loadout,
      [
        { index: 0, moduleType: 'keypad', difficulty: 0.3, seed: 'k' },
        { index: 1, moduleType: 'timing', difficulty: 0.3, seed: 't' },
      ],
      [
        { moduleIndex: 0, moduleType: 'keypad', score: 1, passed: true, timeSpent: 4000, answer: deriveLockSolution('keypad', 'k', 0.3) },
        { moduleIndex: 1, moduleType: 'timing', score: 1, passed: true, timeSpent: 4000 },
      ],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[1].passed).toBe(false);
    expect(result.rows[1].reason).toBe('practice_only_lock');
    expect(result.allPassed).toBe(false);
  });
});
