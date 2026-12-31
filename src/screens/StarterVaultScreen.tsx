import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlayerStore } from '../store/playerStore';
import { useHeistStore } from '../store/heistStore';
import { isDemoMode } from '../services/demoMode';
import { startDemoSession, demoSessionActive } from '../services/demoBackend';
import { getFirstSession, markStarterRaidFinished } from '../services/firstSession';
import { track } from '../services/analytics';
import { haptics } from '../utils/haptics';

export const StarterVaultScreen = () => {
  const navigate = useNavigate();
  const balance = usePlayerStore((s) => s.safeBalance);
  const [note, setNote] = useState('');

  const crack = async () => {
    haptics.medium();
    track('onboarding_step', { step: 'crack_this_vault' });
    track('first_raid_started', { starter: true });
    if (isDemoMode() && !demoSessionActive()) startDemoSession('You');
    if (getFirstSession().starterDone) {
      navigate('/');
      return;
    }
    try {
      if (isDemoMode()) {
        await useHeistStore.getState().startServerAttack({ defenderSafeId: 'bot-soft' });
      } else {
        await useHeistStore.getState().startServerAttack({ botDifficulty: 0.2 });
      }
      navigate('/attack');
    } catch (error) {
      track('onboarding_step', { step: 'starter_failed' });
      const message = error instanceof Error ? error.message : '';
      // A finished first raid leaves TinBox shielded or cooling down.
      // Sending the player home is the recovery; swallowing the error
      // left Crack this vault looking dead.
      if (/target_shielded|target_on_cooldown|attack_already_in_progress/.test(message)) {
        markStarterRaidFinished(false);
        navigate('/');
        return;
      }
      setNote('That vault could not be opened. Try again in a moment.');
      console.warn(error);
    }
  };

  return (
    <div className="starter-vault">
      <p className="starter-vault__tokens">{balance.toLocaleString()} TK</p>
      <img src="/art/vault-hero.webp" alt="Starter vault" width={200} height={200} />
      <h1>A vault is waiting.</h1>
      {note && <p className="ds-caption" role="status">{note}</p>}
      <button className="btn-neon starter-vault__cta" onClick={() => void crack()}>Crack this vault</button>
    </div>
  );
};
