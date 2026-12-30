// Public raid challenges. The attack row keeps the seed; the client
// only receives the board the player is meant to see.

import { deriveChessPuzzle } from './chess-puzzle.ts';
import {
  deriveLockSolution,
  isVerifiableLockType,
  lockSolutionLength,
} from './lock-solutions.ts';
import {
  createDialCode,
  derivePatternSolution,
  patternLockSpec,
  safeDialSpec,
} from './lock-puzzles.ts';
import type { AttackModuleSeed } from './attack-flow.ts';

export interface AttackChallenge {
  kind: 'keypad' | 'colorcode' | 'combination' | 'pattern' | 'safedial' | 'chesspuzzle' | 'dsl';
  length?: number;
  worn?: string[];
  pattern?: number[];
  gridSize?: number;
  steps?: { num: number; direction: 'cw' | 'ccw' }[];
  fen?: string;
  mateIn?: 1 | 2 | 3;
}

export function buildAttackChallenge(module: AttackModuleSeed): AttackChallenge | undefined {
  const type = module.baseEngine ?? module.moduleType;
  if (module.mode === 'dsl_program' || module.baseEngine) return undefined;
  if (type === 'keypad') {
    const code = deriveLockSolution('keypad', module.seed, module.difficulty);
    return { kind: 'keypad', length: code.length, worn: [...new Set(code.map(String))] };
  }
  if (type === 'colorcode' || type === 'combination') {
    return { kind: type, length: lockSolutionLength(type, module.difficulty) };
  }
  if (type === 'pattern') {
    const { gridSize } = patternLockSpec(module.difficulty);
    return { kind: 'pattern', gridSize, pattern: derivePatternSolution(module.seed, module.difficulty) };
  }
  if (type === 'safedial') {
    const { steps, dialNumbers } = safeDialSpec(module.difficulty);
    return { kind: 'safedial', steps: createDialCode(module.seed || 'dial-preview', steps, dialNumbers) };
  }
  if (type === 'chesspuzzle') {
    const puzzle = deriveChessPuzzle(module.seed, module.difficulty);
    return { kind: 'chesspuzzle', fen: puzzle.fen, mateIn: puzzle.mateIn };
  }
  if (isVerifiableLockType(type)) return { kind: type, length: lockSolutionLength(type, module.difficulty) };
  return undefined;
}

/** Strip seeds before a start-attack payload leaves the server. */
export function publicAttackModules(modules: AttackModuleSeed[]): AttackModuleSeed[] {
  return modules.map((module) => {
    const challenge = buildAttackChallenge(module);
    const hideSeed = Boolean(challenge);
    return {
      ...module,
      seed: hideSeed ? '' : module.seed,
      challenge,
    };
  });
}

export function colorCodeFeedback(code: number[], guess: number[]): Array<'correct' | 'wrong-position' | 'wrong'> {
  const feedback: Array<'correct' | 'wrong-position' | 'wrong'> = [];
  const codeUsed = new Array(code.length).fill(false);
  const guessUsed = new Array(code.length).fill(false);
  for (let i = 0; i < code.length; i++) {
    if (guess[i] === code[i]) {
      feedback[i] = 'correct';
      codeUsed[i] = true;
      guessUsed[i] = true;
    }
  }
  for (let i = 0; i < code.length; i++) {
    if (guessUsed[i]) continue;
    let found = false;
    for (let j = 0; j < code.length; j++) {
      if (!codeUsed[j] && guess[i] === code[j]) {
        feedback[i] = 'wrong-position';
        codeUsed[j] = true;
        found = true;
        break;
      }
    }
    if (!found) feedback[i] = 'wrong';
  }
  return feedback;
}

export function combinationFeedback(code: number[], guess: number[]): Array<'higher' | 'lower' | 'correct'> {
  return guess.map((n, i) => (n === code[i] ? 'correct' : code[i] > n ? 'higher' : 'lower'));
}
