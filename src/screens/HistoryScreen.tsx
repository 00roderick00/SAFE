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
    <div className="log-screen history-screen ds-screen">
      <header className="ds-header tactical-header">
        <div>
          <h1>History</h1>
        </div>
      </header>

      <main className="ds-stack">
        {unread.filter((n) => !n.type.includes('success')).slice(0, 2).map((n) => (
            <button key={n.id} className="ds-card card-clean list-row" onClick={() => markNotificationRead(n.id)}>
              <div>
                <strong>{n.title}</strong>
                <span>{n.message}</span>
              </div>
              <StateBadge state="failed" label="Alert" compact />
            </button>
        ))}

        {allHistory.length === 0 ? (
          <>
            <div className="honest-empty">
              <strong>No activity yet</strong>
              <span>Raid a vault to start the log.</span>
            </div>
            <div className="ds-card card-clean history-help">
              <strong>How the log works</strong>
              <span>Each raid stays here with the vault name, the result, and what you kept or lost. Raid a vault to add the first line.</span>
            </div>
          </>
        ) : (
          <>
          <div className="history-summary" aria-label="History summary">
            <span><strong>{attackHistory.filter((row) => row.success).length}</strong> wins</span>
            <span><strong>{attackHistory.filter((row) => !row.success).length}</strong> losses</span>
            <span><strong>{defenseHistory.length}</strong> defenses</span>
          </div>
          {allHistory.map((item) => {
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
                <div className="list-row__result">
                  <b className={a.success ? 'log-amount log-amount--gain' : 'log-amount log-amount--loss'}>
                    {a.success ? `+${a.lootGained}` : a.stakePaid > 0 ? `-${a.stakePaid}` : 'Free'}
                  </b>
                  <StateBadge state={state} label={a.success ? 'Won' : 'Failed'} compact />
                </div>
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
              <div className="list-row__result">
                <b className={d.success ? 'log-amount log-amount--gain' : 'log-amount log-amount--loss'}>
                  {d.success ? `+${d.feeEarned}` : `-${d.lootLost}`}
                </b>
                <StateBadge state={state} label={d.success ? 'Held' : 'Breached'} compact />
              </div>
            </div>
          );
          })}
          </>
        )}
        {allHistory.length > 0 && (
          <p className="history-note">Wins add valuables. A loss costs the stake.</p>
        )}
        {allHistory.length > 0 && (
          <div className="ds-card card-clean history-help">
            <strong>How the log works</strong>
            <span>Each raid stays here with the vault name, the result, and what you kept or lost. Raid again to add the next line.</span>
          </div>
        )}
      </main>
      <div className="action-bar">
        <button className="btn-neon" onClick={() => navigate('/heist')}>Raid next vault</button>
      </div>
    </div>
  );
};
