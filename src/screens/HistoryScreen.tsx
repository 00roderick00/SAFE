import { Swords, Shield, Clock } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { StateBadge, type VisualState } from '../components/game';
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/gameStore';
import { AttackResult, DefenseEvent } from '../types';

type HistoryItem =
  | { type: 'attack'; data: AttackResult }
  | { type: 'defense'; data: DefenseEvent };

const formatTime = (timestamp: number) => formatDistanceToNow(timestamp, { addSuffix: true });

export const HistoryScreen = () => {
  const navigate = useNavigate();
  const { attackHistory, defenseHistory, notifications, markNotificationRead } = useGameStore();

  const allHistory: HistoryItem[] = [
    ...attackHistory.map((a) => ({ type: 'attack' as const, data: a })),
    ...defenseHistory.map((d) => ({ type: 'defense' as const, data: d })),
  ].sort((a, b) => b.data.timestamp - a.data.timestamp);

  const unread = notifications.filter((n) => !n.read);

  return (
    <div className="log-screen ds-screen">
      <header className="ds-header tactical-header">
        <div>
          <p className="ds-caption">Raids and defenses</p>
          <h1>History</h1>
        </div>
        <span className="ds-chip">{allHistory.length} logged</span>
      </header>

      <main className="ds-stack">
        {unread.slice(0, 2).map((n) => {
          const good = n.type.includes('success');
          return (
            <button key={n.id} className="ds-card card-clean list-row" onClick={() => markNotificationRead(n.id)}>
              <div>
                <strong>{n.title}</strong>
                <span>{n.message}</span>
              </div>
              <StateBadge state={good ? 'secure' : 'failed'} label={good ? 'Update' : 'Alert'} compact />
            </button>
          );
        })}

        {allHistory.length === 0 ? (
          <div className="honest-empty">
            <strong>No activity yet</strong>
            <span>Raid a vault to start the log.</span>
          </div>
        ) : allHistory.map((item) => {
          if (item.type === 'attack') {
            const a = item.data;
            const state: VisualState = a.success ? 'cracked' : 'failed';
            return (
              <div key={a.id} className="ds-card card-clean list-row">
                <div className="ds-row" style={{ gap: 12 }}>
                  <Swords size={18} aria-hidden="true" />
                  <div>
                    <strong>Attacked {a.targetName}</strong>
                    <span><Clock size={12} /> {formatTime(a.timestamp)}</span>
                  </div>
                </div>
                <b className={a.success ? 'log-amount log-amount--gain' : 'log-amount log-amount--loss'}>
                  {a.success ? `+${a.lootGained}` : `-${a.stakePaid}`}
                </b>
                <StateBadge state={state} label={a.success ? 'Won' : 'Failed'} compact />
              </div>
            );
          }
          const d = item.data;
          const state: VisualState = d.success ? 'secure' : 'breached';
          return (
            <div key={d.id} className="ds-card card-clean list-row">
              <div className="ds-row" style={{ gap: 12 }}>
                <Shield size={18} aria-hidden="true" />
                <div>
                  <strong>Defended from {d.attackerName}</strong>
                  <span><Clock size={12} /> {formatTime(d.timestamp)}</span>
                </div>
              </div>
              <b className={d.success ? 'log-amount log-amount--gain' : 'log-amount log-amount--loss'}>
                {d.success ? `+${d.feeEarned}` : `-${d.lootLost}`}
              </b>
              <StateBadge state={state} label={d.success ? 'Held' : 'Breached'} compact />
            </div>
          );
        })}
        <button className="btn-neon" onClick={() => navigate('/heist')}>Raid next vault</button>
      </main>
    </div>
  );
};
