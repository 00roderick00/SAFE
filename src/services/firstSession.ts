const KEY = 'safe-first-session-v1';

export interface FirstSessionState {
  starterDone: boolean;
  lockFitted: boolean;
  raidsWon: number;
  valuablesSeen: boolean;
  startedAt: number;
}

const fresh = (): FirstSessionState => ({
  starterDone: false,
  lockFitted: false,
  raidsWon: 0,
  valuablesSeen: false,
  startedAt: Date.now(),
});

export function getFirstSession(): FirstSessionState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...fresh(), ...JSON.parse(raw) as FirstSessionState };
  } catch { /* fresh */ }
  return fresh();
}

export function patchFirstSession(patch: Partial<FirstSessionState>): FirstSessionState {
  const next = { ...getFirstSession(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function newPlayerShieldActive(now = Date.now()): boolean {
  const state = getFirstSession();
  const shieldMs = 24 * 60 * 60 * 1000;
  const withinDay = now - state.startedAt < shieldMs;
  return withinDay || !state.lockFitted;
}
