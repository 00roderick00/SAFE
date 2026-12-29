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
    usePlayerStore.getState().updateSecurityModule(0, {
      id: `fit-${picked}`,
      type: picked,
      difficulty: 0.25,
      weight: config.baseWeight,
      name: config.name,
      description: config.description,
    });
    patchFirstSession({ lockFitted: true });
    track('onboarding_step', { step: 'lock_fitted' });
    if (isDemoMode()) await api.updateLoadout('demo-player', usePlayerStore.getState().securityLoadout);
    navigate('/');
  };

  return (
    <div className="starter-vault">
      <h1>Your valuable is in the vault.</h1>
      <p>Pick one lock to put on the door.</p>
      <div className="fit-lock-choices">
        {CHOICES.map((choice) => (
          <button key={choice.type} className={picked === choice.type ? 'btn-neon' : 'btn-secondary'} onClick={() => setPicked(choice.type)}>
            {choice.label}
          </button>
        ))}
      </div>
      <button className="btn-neon" onClick={() => void fit()}>Put it on the vault</button>
    </div>
  );
};
