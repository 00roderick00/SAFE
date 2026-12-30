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
        <img src="/art/vault-hero.webp" alt="" width={160} height={160} />
        <h2>Tier {tier}</h2>
        <p className="ds-caption">Level {level} · {lockSlotsForTier(tier)} locks · {valuables.toLocaleString()} valuables</p>
      </div>
      <div className="ds-stack upgrade-stack">
        {next && (
          <>
            <div className="ds-card card-clean upgrade-need">
              <strong>{check?.ok ? `Ready for tier ${next}` : `Next: tier ${next}`}</strong>
              <span>{lockSlotsForTier(next)} lock slots · floor rises with the new tier.</span>
              <ul className="upgrade-checklist">
                <li className={level >= ECONOMY.progression.upgradeMinLevel[next] ? 'is-met' : ''}>
                  <span>Level {ECONOMY.progression.upgradeMinLevel[next]}</span>
                  <b>{level >= ECONOMY.progression.upgradeMinLevel[next] ? 'Ready' : `Now ${level}`}</b>
                </li>
                <li className={valuables >= ECONOMY.progression.upgradeCostValuables[next] ? 'is-met' : ''}>
                  <span>{ECONOMY.progression.upgradeCostValuables[next]} valuables</span>
                  <b>{valuables >= ECONOMY.progression.upgradeCostValuables[next] ? 'Ready' : `${valuables.toLocaleString()} held`}</b>
                </li>
              </ul>
            </div>
            <div className="ds-card card-clean upgrade-need">
              <strong>What tier {next} adds</strong>
              <span>One more lock slot, a higher protected floor, and a stronger vault. Win raids to raise your level, then spend valuables here.</span>
            </div>
          </>
        )}
        {message && <p className="ds-caption">{message}</p>}
      </div>
      {next && (
        <div className="action-bar">
          <button className="btn-neon" onClick={() => void upgrade()} disabled={!check?.ok}>
            {check?.ok ? `Upgrade to tier ${next}` : 'Upgrade locked'}
          </button>
        </div>
      )}
    </div>
  );
};
