import { canPublishLock, type WorkshopLock } from '../game/lockWorkshop';
import type { VerifiableLockType } from '../game/lockSolutions';

const KEY = 'safe-workshop-v1';

interface WorkshopState {
  blueprints: VerifiableLockType[];
  locks: WorkshopLock[];
}

function load(): WorkshopState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as WorkshopState;
  } catch { /* fresh */ }
  return { blueprints: ['keypad', 'pattern', 'combination'], locks: [] };
}

function save(state: WorkshopState) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function getWorkshop(): WorkshopState {
  return load();
}

export function awardBlueprint(type: string) {
  const allowed: VerifiableLockType[] = ['keypad', 'pattern', 'combination', 'colorcode', 'safedial'];
  if (!allowed.includes(type as VerifiableLockType)) return;
  const state = load();
  if (!state.blueprints.includes(type as VerifiableLockType)) state.blueprints.push(type as VerifiableLockType);
  save(state);
}

export function draftLock(type: VerifiableLockType, name: string, difficulty: number): WorkshopLock {
  const state = load();
  if (!state.blueprints.includes(type)) throw new Error('blueprint_missing');
  const lock: WorkshopLock = {
    id: `lock-${Date.now()}`,
    type,
    name: name.trim() || type,
    difficulty: Math.min(1, Math.max(0.1, difficulty)),
    seed: `ws-${Date.now()}`,
    live: false,
    rank: 0,
    holds: 0,
    raids: 0,
  };
  state.locks.unshift(lock);
  save(state);
  return lock;
}

export function publishLock(id: string, answer: string, timeSpentMs: number) {
  const state = load();
  const lock = state.locks.find((item) => item.id === id);
  if (!lock) throw new Error('lock_missing');
  const parsed = lock.type === 'keypad' || lock.type === 'colorcode' || lock.type === 'combination'
    ? answer
    : answer.split(',').map((part) => Number(part.trim()));
  const check = canPublishLock(lock, parsed, timeSpentMs);
  if (!check.ok) throw new Error(check.reason);
  lock.live = true;
  save(state);
  return lock;
}

export function recordLockHold(live: boolean) {
  if (!live) return;
  const state = load();
  for (const lock of state.locks.filter((item) => item.live)) {
    lock.raids += 1;
    lock.holds += 1;
    lock.rank = lock.holds;
  }
  save(state);
}
