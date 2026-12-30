import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlayerStore } from '../store/playerStore';
import { patchFirstSession } from '../services/firstSession';
import { api } from '../services/api';
import { isDemoMode } from '../services/demoMode';
import { track } from '../services/analytics';
import type { ModuleType } from '../types';
import { MODULE_CONFIG } from '../game/constants';

const CHOICES: { type: ModuleType; label: string }[] = [
  { type: 'safedial', label: 'Safe Dial' },
  { type: 'pattern', label: 'Pattern' },
  { type: 'keypad', label: 'Keypad' },
];

export const FitLockScreen = () => {
  const navigate = useNavigate();
  const [picked, setPicked] = useState<ModuleType>('safedial');

  const fit = async () => {
    const config = MODULE_CONFIG[picked];
    const store = usePlayerStore.getState();
    const existing = store.securityLoadout.modules.findIndex((module) => module.type === picked);
    if (existing > 0) {
      store.reorderSecurityModules(existing, 0);
    } else if (existing !== 0) {
      store.updateSecurityModule(0, {
        id: `fit-${picked}`,
        type: picked,
        difficulty: 0.25,
        weight: config.baseWeight,
        name: config.name,
        description: config.description,
      });
    }
    patchFirstSession({ lockFitted: true });
    track('onboarding_step', { step: 'lock_fitted' });
    if (isDemoMode()) await api.updateLoadout('demo-player', usePlayerStore.getState().securityLoadout);
    navigate('/');
  };

  return (
    <div className="starter-vault">
      <img src="/art/vault-hero.webp" alt="" width={160} height={160} />
      <h1>Fit a lock</h1>
      <p className="ds-caption">Pick a lock to guard your new haul.</p>
      <div className="fit-lock-choices">
        {CHOICES.map((choice) => (
          <button key={choice.type} className={`btn-secondary ${picked === choice.type ? 'is-selected' : ''}`} onClick={() => setPicked(choice.type)}>
            {choice.label}
          </button>
        ))}
      </div>
      <button className="btn-neon" onClick={() => void fit()}>Put it on the vault</button>
    </div>
  );
};
