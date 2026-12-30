import { deriveLockSolution, isVerifiableLockType, verifyLockAnswer } from '../game/lockSolutions';
import { createDialCode, derivePatternSolution, patternLockSpec, safeDialSpec } from '../components/minigames/verticalSliceConfig';
import { colorCodeFeedback, combinationFeedback } from './feedback';
import type { SecurityModule } from '../types';

export interface LocalLock extends SecurityModule {
  seed: string;
}

export function mintLocalLocks(modules: SecurityModule[], duelId: string): LocalLock[] {
  return modules.map((module, index) => ({
    ...module,
    seed: `${duelId}:${index}:${module.type}`,
  }));
}

export function challengeFor(lock: LocalLock) {
  if (lock.type === 'keypad') {
    const code = deriveLockSolution('keypad', lock.seed, lock.difficulty);
    return { kind: 'keypad', length: code.length, worn: [...new Set(code.map(String))] };
  }
  if (lock.type === 'pattern') {
    const { gridSize, requiredLength } = patternLockSpec(lock.difficulty);
    return { kind: 'pattern', gridSize, length: requiredLength };
  }
  if (lock.type === 'safedial') {
    return { kind: 'safedial', length: safeDialSpec(lock.difficulty).steps };
  }
  if (lock.type === 'colorcode' || lock.type === 'combination') {
    return { kind: lock.type, length: deriveLockSolution(lock.type, lock.seed, lock.difficulty).length };
  }
  return { kind: lock.type, length: 1 };
}

export function revealFor(lock: LocalLock, step = 0) {
  if (lock.type === 'pattern') {
    const { gridSize } = patternLockSpec(lock.difficulty);
    return { pattern: derivePatternSolution(lock.seed, lock.difficulty), gridSize };
  }
  if (lock.type === 'safedial') {
    const { steps, dialNumbers } = safeDialSpec(lock.difficulty);
    const code = createDialCode(lock.seed || 'dial-preview', steps, dialNumbers);
    return { current: code[step] ?? null, step, total: steps };
  }
  return {};
}

export function checkAttempt(lock: LocalLock, answer: unknown): { passed: boolean; feedback?: string[] } {
  if (!isVerifiableLockType(lock.type)) return { passed: false };
  const passed = verifyLockAnswer(lock.type, lock.seed, lock.difficulty, answer);
  const expected = deriveLockSolution(lock.type, lock.seed, lock.difficulty);
  const guess = Array.isArray(answer) ? answer.map(Number) : [];
  if (lock.type === 'colorcode') return { passed, feedback: colorCodeFeedback(expected, guess) };
  if (lock.type === 'combination') return { passed, feedback: combinationFeedback(expected, guess) };
  return { passed };
}

export function advanceDial(lock: LocalLock, step: number, position: number, direction: 'cw' | 'ccw') {
  const { steps, dialNumbers } = safeDialSpec(lock.difficulty);
  const code = createDialCode(lock.seed || 'dial-preview', steps, dialNumbers);
  const target = code[step];
  const hit = Boolean(target && target.direction === direction && target.num === position);
  const nextStep = hit ? step + 1 : step;
  return {
    hit,
    done: nextStep >= steps,
    step: nextStep,
    total: steps,
    current: code[nextStep] ?? null,
    answer: code.map((item) => item.num),
  };
}
