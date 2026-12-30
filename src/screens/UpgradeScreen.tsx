import { useEffect, useState } from 'react';
import { ECONOMY } from '../game/constants';
import { levelFromXp, lockSlotsForTier, upgradeCheck } from '../game/progressionRules';
import { api } from '../services/api';
import { isDemoMode } from '../services/demoMode';
import { demoApi } from '../services/demoBackend';
import { useSession } from '../services/useSession';
import { usePlayerStore } from '../store/playerStore';
import { ScreenHeader } from '../components/ui/Screen';

export const UpgradeScreen = () => {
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
    <div className="log-screen ds-screen">
      <ScreenHeader title="Upgrade" backTo="/" backLabel="Back to vault" />
      <div className="ds-hero">
        <img src="/art/vault-hero.webp" alt="" width={140} height={140} />
        <h2>Tier {tier}</h2>
        <p className="ds-caption">Level {level} · {lockSlotsForTier(tier)} locks · {valuables.toLocaleString()} valuables</p>
      </div>
      <div className="ds-stack">
        {check && !check.ok && next && (
          <div className="ds-card card-clean upgrade-need">
            <strong>Not ready yet</strong>
            <span>Need level {ECONOMY.progression.upgradeMinLevel[next]} and {ECONOMY.progression.upgradeCostValuables[next]} valuables.</span>
          </div>
        )}
        {next && check?.ok && (
          <div className="ds-card card-clean upgrade-need">
            <strong>Ready to upgrade</strong>
            <span>Costs {ECONOMY.progression.upgradeCostValuables[next]} valuables.</span>
          </div>
        )}
        {message && <p className="ds-caption">{message}</p>}
      </div>
      {next && (
        <div className="action-bar">
          <button className="btn-neon" onClick={() => void upgrade()} disabled={!check?.ok}>
            Upgrade to tier {next}
          </button>
        </div>
      )}
    </div>
  );
};
