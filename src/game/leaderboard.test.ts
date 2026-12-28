import { describe, expect, it } from 'vitest';
import { rankLeaderboardByBalance } from './leaderboard';

describe('rankLeaderboardByBalance', () => {
  it('ranks real handles by vault balance and marks the signed-in player', () => {
    const ranked = rankLeaderboardByBalance(
      [
        { ownerId: 'a', handle: 'low-vault', balance: 200 },
        { ownerId: 'b', handle: 'high-vault', balance: 1800 },
      ],
      { id: 'me', username: 'roderick', safeBalance: 900 },
    );

    expect(ranked.map((row) => row.username)).toEqual(['high-vault', 'roderick', 'low-vault']);
    expect(ranked[1].isPlayer).toBe(true);
    expect(ranked[1].rank).toBe(2);
  });

  it('does not invent placeholder rivals when the snapshot list is empty', () => {
    const ranked = rankLeaderboardByBalance([], { id: 'me', username: 'solo', safeBalance: 1000 });
    expect(ranked).toHaveLength(1);
    expect(ranked[0].username).toBe('solo');
  });
});
