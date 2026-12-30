export type DuelPhase = 'setup' | 'countdown' | 'racing' | 'won' | 'lost' | 'lost-connection';

export interface SideProgress {
  cracked: number;
  total: number;
  finishedAt: number | null;
}

export interface DuelSnapshot {
  phase: DuelPhase;
  countdown: number;
  mine: SideProgress;
  theirs: SideProgress;
  startedAt: number | null;
}

export function createDuel(total: number): DuelSnapshot {
  return {
    phase: 'setup',
    countdown: 3,
    mine: { cracked: 0, total, finishedAt: null },
    theirs: { cracked: 0, total, finishedAt: null },
    startedAt: null,
  };
}

export function startCountdown(state: DuelSnapshot): DuelSnapshot {
  if (state.phase !== 'setup') return state;
  return { ...state, phase: 'countdown', countdown: 3 };
}

export function tickCountdown(state: DuelSnapshot, now: number): DuelSnapshot {
  if (state.phase !== 'countdown') return state;
  if (state.countdown > 1) return { ...state, countdown: state.countdown - 1 };
  return { ...state, phase: 'racing', countdown: 0, startedAt: now };
}

export function recordLocalCrack(state: DuelSnapshot, now: number): DuelSnapshot {
  if (state.phase !== 'racing') return state;
  const cracked = Math.min(state.mine.total, state.mine.cracked + 1);
  const finishedAt = cracked >= state.mine.total ? now : null;
  return settle({ ...state, mine: { ...state.mine, cracked, finishedAt } });
}

export function recordRemoteProgress(state: DuelSnapshot, cracked: number, finishedAt: number | null): DuelSnapshot {
  if (state.phase !== 'racing' && state.phase !== 'countdown') return state;
  return settle({
    ...state,
    theirs: { ...state.theirs, cracked: Math.min(state.theirs.total, cracked), finishedAt },
  });
}

export function markConnectionLost(state: DuelSnapshot): DuelSnapshot {
  if (state.phase === 'won' || state.phase === 'lost') return state;
  return { ...state, phase: 'lost-connection' };
}

function settle(state: DuelSnapshot): DuelSnapshot {
  const mineDone = state.mine.finishedAt;
  const theirsDone = state.theirs.finishedAt;
  if (mineDone != null && (theirsDone == null || mineDone <= theirsDone)) return { ...state, phase: 'won' };
  if (theirsDone != null && (mineDone == null || theirsDone < mineDone)) return { ...state, phase: 'lost' };
  return state;
}
