export type DuelRole = 'host' | 'guest';

export interface PublicLock {
  type: string;
  difficulty: number;
  name: string;
}

export interface DuelHello {
  type: 'hello';
  handle: string;
  valuables: number;
  safeTier: number;
  locks: PublicLock[];
}

export interface DuelChallengeRequest {
  type: 'challenge';
  index: number;
}

export interface DuelChallenge {
  type: 'challenge-data';
  index: number;
  challenge: {
    kind: string;
    length?: number;
    worn?: string[];
    gridSize?: number;
  };
}

export interface DuelAttempt {
  type: 'attempt';
  index: number;
  answer: unknown;
}

export interface DuelAttemptResult {
  type: 'attempt-result';
  index: number;
  passed: boolean;
  feedback?: string[];
}

export interface DuelReveal {
  type: 'reveal';
  index: number;
}

export interface DuelRevealData {
  type: 'reveal-data';
  index: number;
  pattern?: number[];
  gridSize?: number;
  current?: { direction: 'cw' | 'ccw'; num: number } | null;
  step?: number;
  total?: number;
}

export interface DuelDialTurn {
  type: 'dial';
  index: number;
  position: number;
  direction: 'cw' | 'ccw';
}

export interface DuelDialResult {
  type: 'dial-result';
  index: number;
  hit: boolean;
  done: boolean;
  step: number;
  total: number;
  current: { direction: 'cw' | 'ccw'; num: number } | null;
}

export interface DuelProgress {
  type: 'progress';
  cracked: number;
  total: number;
  elapsedMs: number;
  finishedAt: number | null;
}

export interface DuelRematch {
  type: 'rematch';
}

export type DuelMessage =
  | DuelHello
  | DuelChallengeRequest
  | DuelChallenge
  | DuelAttempt
  | DuelAttemptResult
  | DuelReveal
  | DuelRevealData
  | DuelDialTurn
  | DuelDialResult
  | DuelProgress
  | DuelRematch;

export function encodeMessage(message: DuelMessage): string {
  return JSON.stringify(message);
}

export function decodeMessage(raw: string): DuelMessage | null {
  try {
    const value = JSON.parse(raw) as DuelMessage;
    if (!value || typeof value !== 'object' || typeof value.type !== 'string') return null;
    return value;
  } catch {
    return null;
  }
}

export function publicLocks(locks: { type: string; difficulty: number; name: string }[]): PublicLock[] {
  return locks.map((lock) => ({ type: lock.type, difficulty: lock.difficulty, name: lock.name }));
}
