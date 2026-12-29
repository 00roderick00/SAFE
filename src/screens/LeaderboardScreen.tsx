import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, Medal, RefreshCw, Trophy } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import { useSession } from '../services/useSession';
import { api } from '../services/api';
import { isSupabaseConfigured } from '../services/supabaseClient';
import { isDemoMode } from '../services/demoMode';
import { demoApi } from '../services/demoBackend';
import { rankLeaderboardByBalance, type RankedLeaderboardEntry } from '../game/leaderboard';

export const LeaderboardScreen = () => {
  const navigate = useNavigate();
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

  const seasonRank = isDemoMode()
    ? demoApi.seasonBoard().entries.findIndex((entry) => entry.handle === (username || 'You') || entry.handle === 'You') + 1
    : 0;
  const playerRank = seasonRank || entries.find((e) => e.isPlayer)?.rank || 0;

  const getRankStyle = (rank: number) => {
    if (rank === 1) return 'bg-yellow-500/20 text-yellow-500';
    if (rank === 2) return 'bg-gray-400/20 text-gray-400';
    if (rank === 3) return 'bg-orange-600/20 text-orange-600';
    return 'bg-surface-light text-text-dim';
  };

  const getRankIcon = (rank: number) => {
    if (rank <= 3) return <Medal size={19} aria-hidden="true" />;
    return null;
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="sticky top-0 z-10 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center">
            <button
              onClick={() => navigate('/')}
              className="p-2 -ml-2 text-text-dim hover:text-text"
              aria-label="Back to vault"
            >
              <ArrowLeft size={24} />
            </button>
            <h1 className="ml-2 text-lg font-semibold">Leaderboard</h1>
          </div>
          <button
            onClick={() => void load()}
            disabled={isRefreshing}
            className="p-2 text-text-dim hover:text-text"
            aria-label="Refresh leaderboard"
          >
            <RefreshCw size={20} className={isRefreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </header>

      <div className="px-4 py-6">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="card-clean p-4 mb-6"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-text-dim text-sm">Your Rank</p>
              <p className="text-3xl font-display font-bold text-primary">
                {playerRank ? `#${playerRank}` : '—'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-text-dim text-sm">Balance</p>
              <p className="text-xl font-semibold">{safeBalance.toLocaleString()}</p>
            </div>
          </div>
        </motion.div>

        <div className="flex items-center gap-2 mb-4 text-text-dim">
          <Trophy size={16} />
          <p className="text-sm">{isDemoMode() ? `Season ${demoApi.seasonBoard().season + 1} · ranked by season points · cosmetic seals only` : 'Ranked by tokens in each vault'}</p>
        </div>
        {isDemoMode() && (
          <div className="space-y-2 mb-4">
            {demoApi.seasonBoard().entries.map((entry, index) => (
              <div key={entry.handle} className="card-clean p-3 flex justify-between">
                <span>#{index + 1} {entry.handle} · tier {entry.tier}</span>
                <span>{entry.rankPoints} pts · {entry.cosmetic}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 mb-4 text-text-dim" hidden>
        </div>

        {error && (
          <p className="text-sm text-warning mb-4" role="alert">
            {error}
          </p>
        )}

        {loaded && entries.length === 0 ? (
          <p className="text-sm text-text-dim">No vaults to rank yet.</p>
        ) : (
          <div className="space-y-2">
            {entries.map((entry, idx) => (
              <motion.div
                key={entry.id}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.03 }}
                className={`flex items-center gap-3 p-3 rounded-xl ${
                  entry.isPlayer
                    ? 'bg-primary/10 border border-primary/30'
                    : 'bg-surface border border-border'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold ${getRankStyle(
                    entry.rank
                  )}`}
                >
                  {getRankIcon(entry.rank) || entry.rank}
                </div>

                <div className="flex-1 min-w-0">
                  <p className={`font-medium truncate ${entry.isPlayer ? 'text-primary' : ''}`}>
                    {entry.username}
                    {entry.isPlayer && ' (You)'}
                  </p>
                  <p className="text-xs text-text-dim">Vault balance</p>
                </div>

                <div className="text-right">
                  <p className="font-semibold font-mono">{entry.safeBalance.toLocaleString()}</p>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
