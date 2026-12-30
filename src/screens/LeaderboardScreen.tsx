import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import { useSession } from '../services/useSession';
import { api } from '../services/api';
import { isSupabaseConfigured } from '../services/supabaseClient';
import { isDemoMode } from '../services/demoMode';
import { demoApi } from '../services/demoBackend';
import { rankLeaderboardByBalance, type RankedLeaderboardEntry } from '../game/leaderboard';
import { ScreenHeader } from '../components/ui/Screen';

export const LeaderboardScreen = () => {
  const session = useSession();
  const { id, username, safeBalance } = usePlayerStore();
  const [entries, setEntries] = useState<RankedLeaderboardEntry[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const player = {
    id: session?.user?.id ?? id,
    username: username || 'You',
    safeBalance,
  };

  const load = useCallback(async () => {
    setIsRefreshing(true);
    setError(null);
    try {
      if (!isSupabaseConfigured() || !session?.user?.id) {
        setEntries(rankLeaderboardByBalance([], player));
        return;
      }
      const snapshots = await api.listLeaderboardSnapshots(50);
      setEntries(rankLeaderboardByBalance(snapshots, player));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the leaderboard.');
      setEntries(rankLeaderboardByBalance([], player));
    } finally {
      setLoaded(true);
      setIsRefreshing(false);
    }
  }, [session?.user?.id, player.id, player.username, player.safeBalance]);

  useEffect(() => {
    void load();
  }, [load]);

  const season = isDemoMode() ? demoApi.seasonBoard() : null;
  const seasonRank = season
    ? season.entries.findIndex((entry) => entry.handle === (username || 'You') || entry.handle === 'You') + 1
    : 0;
  const playerRank = seasonRank || entries.find((e) => e.isPlayer)?.rank || 0;

  return (
    <div className="log-screen leaderboard-screen ds-screen">
      <ScreenHeader
        title="Leaderboard"
        backTo="/"
        backLabel="Back to vault"
        action={(
          <button onClick={() => void load()} disabled={isRefreshing} className="icon-button" aria-label="Refresh leaderboard">
            <RefreshCw size={18} className={isRefreshing ? 'animate-spin' : ''} />
          </button>
        )}
      />
      <div className="ds-hero">
        <p className="ds-caption">Your rank</p>
        <h2>{playerRank ? `#${playerRank}` : '—'}</h2>
        <p className="ds-caption">{safeBalance.toLocaleString()} TK</p>
      </div>
      <div className="ds-stack">
        {season && season.entries.map((entry, index) => (
          <div key={entry.handle} className={`ds-card card-clean list-row ${entry.handle === 'You' || entry.handle === username ? 'is-you' : ''}`}>
            <strong><span className="rank-index">#{index + 1}</span> {entry.handle}</strong>
            <span>{entry.rankPoints} pts</span>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
        {!season && loaded && entries.length === 0 && <p className="ds-caption">No vaults to rank yet.</p>}
        {!season && entries.map((entry) => (
          <div key={entry.id} className="ds-card card-clean list-row">
            <strong>{entry.username}{entry.isPlayer ? ' (You)' : ''}</strong>
            <span>{entry.safeBalance.toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
