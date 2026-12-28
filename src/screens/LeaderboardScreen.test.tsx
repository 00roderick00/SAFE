import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayerStore } from '../store/playerStore';

const listLeaderboardSnapshots = vi.fn();

vi.mock('../services/useSession', () => ({
  useSession: () => ({ user: { id: 'me' } }),
}));
vi.mock('../services/supabaseClient', () => ({
  isSupabaseConfigured: () => true,
}));
vi.mock('../services/api', () => ({
  api: {
    listLeaderboardSnapshots: (...args: unknown[]) => listLeaderboardSnapshots(...args),
  },
}));

import { LeaderboardScreen } from './LeaderboardScreen';

beforeEach(() => {
  listLeaderboardSnapshots.mockReset();
  usePlayerStore.getState().resetPlayer();
  usePlayerStore.setState({ id: 'me', username: 'roderick', safeBalance: 900 });
});

describe('LeaderboardScreen', () => {
  it('shows real player handles from the server, not generated names', async () => {
    listLeaderboardSnapshots.mockResolvedValue([
      { ownerId: 'other', handle: 'trevor.mentis', balance: 1400 },
      { ownerId: 'me', handle: 'roderick', balance: 900 },
    ]);

    render(
      <MemoryRouter>
        <LeaderboardScreen />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('trevor.mentis')).toBeInTheDocument();
    });
    expect(screen.getByText(/roderick/)).toBeInTheDocument();
    expect(screen.queryByText('CryptoKing')).not.toBeInTheDocument();
    expect(screen.queryByText('SafeCracker99')).not.toBeInTheDocument();
  });
});
