import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ECONOMY } from '../game/constants';
import { levelFromXp, lockSlotsForTier, upgradeCheck } from '../game/progressionRules';
import { api } from '../services/api';
import { isDemoMode } from '../services/demoMode';
import { demoApi } from '../services/demoBackend';
import { useSession } from '../services/useSession';
import { usePlayerStore } from '../store/playerStore';

export const UpgradeScreen = () => {
  const navigate = useNavigate();
  const session = useSession();
  const valuables = usePlayerStore((s) => s.valuables);
  const [tier, setTier] = useState(1);
  const [xp, setXp] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const reload = async () => {
    const safe = await api.getSafe(session?.user?.id ?? 'demo-player');
    if (!safe) return;
    setTier(safe.safe_tier ?? 1);
    setXp(safe.xp ?? 0);
    usePlayerStore.setState({ valuables: safe.valuables });
  };

  useEffect(() => { void reload(); }, [session?.user?.id]);

  const level = levelFromXp(xp);
  const next = tier < 4 ? ((tier + 1) as 2 | 3 | 4) : null;
  const check = next ? upgradeCheck({ tier, level, valuables }) : null;

  const upgrade = async () => {
    try {
      if (isDemoMode()) demoApi.upgradeSafe();
      else await api.upgradeSafe();
      setMessage('Vault upgraded.');
      await reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Upgrade failed.');
    }
  };

  return (
    <div className="log-screen">
      <header className="tactical-header">
        <button className="icon-button" onClick={() => navigate('/')} aria-label="Back to vault"><ArrowLeft size={21} /></button>
        <div><p className="eyebrow">VAULT TIER</p><h1>Upgrade</h1></div>
      </header>
      <main className="px-4 py-6">
        <div className="card-clean p-4 space-y-3">
          <p>Tier {tier} · Level {level} · {lockSlotsForTier(tier)} lock slots · floor {Math.round(ECONOMY.progression.floorRateByTier[tier as 1 | 2 | 3 | 4] * 100)}%</p>
          <p>{valuables.toLocaleString()} valuables. Upgrades cost valuables only. There is no wait timer.</p>
          {next && (
            <button className="btn-neon w-full" onClick={() => void upgrade()} disabled={!check?.ok} style={{ opacity: check?.ok ? 1 : 0.45 }}>
              Upgrade to tier {next} for {ECONOMY.progression.upgradeCostValuables[next]} valuables
            </button>
          )}
          {check && !check.ok && next && (
            <p>Level {level} of {ECONOMY.progression.upgradeMinLevel[next]} needed. {valuables.toLocaleString()} of {ECONOMY.progression.upgradeCostValuables[next]} valuables ready.</p>
          )}
          {message && <p>{message}</p>}
          <p>Season rewards are cosmetic seals only. Ranked points come from raid wins and held defences.</p>
        </div>
      </main>
    </div>
  );
};
