// Real-player leaderboard helpers. Rankings come from public safe
// snapshots (handle + token balance). Fake names are never generated.

export interface LeaderboardSnapshot {
  ownerId: string;
  handle: string | null;
  balance: number;
}

export interface RankedLeaderboardEntry {
  id: string;
  username: string;
  score: number;
  rank: number;
  safeBalance: number;
  isPlayer?: boolean;
}

export function rankLeaderboardByBalance(
  snapshots: LeaderboardSnapshot[],
  player: { id: string; username: string; safeBalance: number } | null,
): RankedLeaderboardEntry[] {
  const byOwner = new Map<string, RankedLeaderboardEntry>();

  for (const row of snapshots) {
    if (!row.ownerId) continue;
    byOwner.set(row.ownerId, {
      id: row.ownerId,
      username: row.handle?.trim() || 'Player',
      score: row.balance,
      rank: 0,
      safeBalance: row.balance,
      isPlayer: player?.id === row.ownerId || player?.username === row.handle,
    });
  }

  if (player) {
    const existing = byOwner.get(player.id);
    byOwner.set(player.id, {
      id: player.id,
      username: player.username.trim() || existing?.username || 'You',
      score: player.safeBalance,
      rank: 0,
      safeBalance: player.safeBalance,
      isPlayer: true,
    });
  }

  return [...byOwner.values()]
    .sort((a, b) => b.safeBalance - a.safeBalance || a.username.localeCompare(b.username))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}
