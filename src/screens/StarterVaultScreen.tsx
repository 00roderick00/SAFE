import { useNavigate } from 'react-router-dom';
import { SafeGraphic } from '../components/SafeGraphic';
import { usePlayerStore } from '../store/playerStore';
import { useHeistStore } from '../store/heistStore';
import { isDemoMode } from '../services/demoMode';
import { demoApi, startDemoSession, demoSessionActive } from '../services/demoBackend';
import { track } from '../services/analytics';
import { haptics } from '../utils/haptics';

export const StarterVaultScreen = () => {
  const navigate = useNavigate();
  const loadout = usePlayerStore((s) => s.securityLoadout);
  const balance = usePlayerStore((s) => s.safeBalance);

  const crack = async () => {
    haptics.medium();
    track('onboarding_step', { step: 'crack_this_vault' });
    track('first_raid_started', { starter: true });
    if (isDemoMode() && !demoSessionActive()) startDemoSession('You');
    try {
      if (isDemoMode()) {
        await useHeistStore.getState().startServerAttack({ defenderSafeId: 'bot-soft' });
      } else {
        await useHeistStore.getState().startServerAttack({ botDifficulty: 0.2 });
      }
      navigate('/attack');
    } catch (error) {
      track('onboarding_step', { step: 'starter_failed' });
      console.warn(error);
    }
    void demoApi;
  };

  return (
    <div className="starter-vault">
      <p className="starter-vault__tokens">{balance.toLocaleString()} tokens</p>
      <SafeGraphic size={280} state="secure" balance={balance} locks={loadout.modules} />
      <h1>A vault is waiting.</h1>
      <button className="btn-neon starter-vault__cta" onClick={() => void crack()}>Crack this vault</button>
    </div>
  );
};
