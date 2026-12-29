import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayerStore } from './store/playerStore';

const sessionState = vi.hoisted(() => ({ value: null as undefined | null | { user: { id: string } } }));

vi.mock('./services/useSession', () => ({ useSession: () => sessionState.value }));
vi.mock('./services/useHydrateFromServer', () => ({ useHydrateFromServer: () => undefined }));

import App from './App';

beforeEach(() => {
  usePlayerStore.getState().resetPlayer();
  sessionState.value = null;
  window.history.replaceState({}, '', '/');
});

describe('application authentication boundary QA', () => {
  it('opens on the starter vault with one crack button', async () => {
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Crack this vault' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  });

  it('does not block a signed-out player behind a sign-in form', async () => {
    usePlayerStore.setState({ onboardingCompleted: true });
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Crack this vault' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  });

  it('keeps the loading boundary while session state is unresolved', () => {
    usePlayerStore.setState({ onboardingCompleted: true });
    sessionState.value = undefined;
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('Initializing secure channel');
  });

  it('limits credential-free visual QA access to the development-only query', async () => {
    window.history.replaceState({}, '', '/?visualQa=1');
    render(<App />);
    // Longer timeout: under full-suite load the HomeScreen heading can
    // take several seconds to settle through lazy loading and mount effects.
    expect(await screen.findByRole('heading', { name: 'Command vault' }, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  }, 15000);
});
