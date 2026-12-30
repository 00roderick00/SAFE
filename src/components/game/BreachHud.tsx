import type { ModuleType } from '../../types';

export type RailStatus = 'pending' | 'active' | 'cracked' | 'failed';

export interface BreachRailLock {
  id: string;
  name: string;
  type: ModuleType;
  status: RailStatus;
}

export const BreachHud = ({
  target,
  stake,
  netLoot,
  current,
  total,
  timeLeft,
  progress,
  locks,
}: {
  target: string;
  stake: number;
  netLoot: number;
  current: number;
  total: number;
  timeLeft: number;
  progress: number;
  locks: BreachRailLock[];
}) => (
  <aside className="breach-hud breach-hud--dots" aria-label="Breach status">
    <div className="breach-dots" role="progressbar" aria-label="Overall breach progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(0, Math.min(progress, 100)))}>
      {locks.map((lock, index) => (
        <span key={lock.id} className={`breach-dot breach-dot--${lock.status}`} aria-label={`Lock ${index + 1}, ${lock.name}, ${lock.status}`} />
      ))}
    </div>
    <p className="breach-hud__line">{Math.max(0, timeLeft)}s · risk {Math.round(stake)} · win {Math.round(netLoot)}</p>
    <span className="sr-only">{target}</span>
    <span className="sr-only">{Math.min(current, total)} / {total}</span>
  </aside>
);
