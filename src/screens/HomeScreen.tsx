import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Crosshair,
  MoreHorizontal,
  Settings,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SafeGraphic, type VaultState } from '../components/SafeGraphic';
import { StateBadge } from '../components/game';
import { calculateEconomyStats } from '../game/economy';
import { useGameStore } from '../store/gameStore';
import { usePlayerStore } from '../store/playerStore';
import { haptics } from '../utils/haptics';
import { api } from '../services/api';
import { useSession } from '../services/useSession';
import { isDemoMode } from '../services/demoMode';
import { demoApi } from '../services/demoBackend';
import { ECONOMY } from '../game/constants';
import { InfoTip } from '../components/InfoTip';
import { STAT_HELP } from '../game/statHelp';

const formatTokens = (value: number) => `${Math.round(value).toLocaleString()} TK`;

export const HomeScreen = () => {
  const navigate = useNavigate();
  const session = useSession();
  const [now, setNow] = useState(() => Date.now());
  const [tickets, setTickets] = useState<number>(ECONOMY.daily.raidTickets);
  const [moreOpen, setMoreOpen] = useState(false);
  const {
    safeBalance,
    valuables,
    securityLoadout,
    heistModeActive,
    heistModeExpiresAt,
    exitHeistMode,
  } = usePlayerStore();
  const {
    addNotification,
    refreshBotSafes,
    botSafes,
    attackHistory,
    defenseHistory,
  } = useGameStore();

  const stats = calculateEconomyStats(valuables, securityLoadout);
  const latestDefense = defenseHistory[0];
  const latestDefenseAge = latestDefense ? now - latestDefense.timestamp : Infinity;
  const vaultState: VaultState = heistModeActive
    ? 'exposed'
    : latestDefense && !latestDefense.success && latestDefenseAge < 8_000
      ? 'breached'
      : latestDefense && !latestDefense.success && latestDefenseAge < 5 * 60_000
        ? 'recovering'
        : 'secure';
  const timeRemaining = heistModeActive && heistModeExpiresAt
    ? Math.max(0, heistModeExpiresAt - now)
    : 0;
  const timeLabel = `${Math.floor(timeRemaining / 60_000)}:${Math.floor((timeRemaining % 60_000) / 1_000).toString().padStart(2, '0')}`;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (heistModeActive && heistModeExpiresAt && now >= heistModeExpiresAt) {
      exitHeistMode();
      void api.setExposure(false).catch((err) => console.warn('[exposure] close on expiry failed', err));
      addNotification({
        type: 'heist_ended',
        title: 'Exposure ended',
        message: 'Your vault is secure again.',
      });
    }
  }, [heistModeActive, heistModeExpiresAt, now, exitHeistMode, addNotification]);

  useEffect(() => {
    if (botSafes.length === 0) refreshBotSafes(usePlayerStore.getState().riskRating);
  }, [botSafes.length, refreshBotSafes]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        if (isDemoMode()) {
          const daily = demoApi.getDaily();
          if (!cancelled) setTickets(daily.tickets);
          return;
        }
        const userId = session?.user?.id;
        if (!userId) return;
        const safe = await api.getSafe(userId);
        if (!cancelled && safe) setTickets(safe.raid_tickets ?? ECONOMY.daily.raidTickets);
      } catch {
        // Ticket display is informational.
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [attackHistory, defenseHistory.length, heistModeActive, session?.user?.id]);

  const handlePrimaryAction = () => {
    haptics.medium();
    navigate('/heist');
  };

  return (
    <div className={`home-vault ds-screen ${heistModeActive ? 'danger-mode' : ''}`}>
      <header className="ds-header tactical-header">
        <div>
          <h1>Home</h1>
        </div>
        <div className="ds-row">
          <button className="icon-button" onClick={() => setMoreOpen(true)} aria-label="More vault actions">
            <MoreHorizontal size={20} aria-hidden="true" />
          </button>
          <button className="icon-button" onClick={() => navigate('/profile')} aria-label="Account and settings">
            <Settings size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="ds-hero">
        <div className="chip-row">
          <StateBadge state={vaultState} />
          <span className="ds-chip">{tickets} raid tickets</span>
          {heistModeActive && <span className="exposure-clock"><AlertTriangle size={14} /> Exposure {timeLabel}</span>}
        </div>

        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
          <SafeGraphic
            size={280}
            state={vaultState}
            balance={safeBalance}
            locks={[]}
            insured={false}
          />
        </motion.div>

        <div className="vault-lock-row" aria-label="Equipped locks">
          {securityLoadout.modules.map((module, index) => (
            <button
              key={module.id}
              type="button"
              onClick={() => navigate(`/security/pick/${index}`)}
            >
              {module.name}
            </button>
          ))}
        </div>

        {isDemoMode() ? (
          <p className="vault-hero-caption">{formatTokens(safeBalance)} · {securityLoadout.modules.length} {securityLoadout.modules.length === 1 ? 'lock' : 'locks'}</p>
        ) : (
          <section className="vault-metrics" aria-label="Vault status details">
            <div><span>Balance<InfoTip label={STAT_HELP.balance.title} body={STAT_HELP.balance.body} align="start" /></span><strong>{formatTokens(safeBalance)}</strong></div>
            <div><span>Potential loss<InfoTip label={STAT_HELP.potentialLoss.title} body={STAT_HELP.potentialLoss.body} align="end" /></span><strong className="text-warning">{formatTokens(stats.potentialLoot)}</strong></div>
            <div><span>Security<InfoTip label={STAT_HELP.security.title} body={STAT_HELP.security.body} align="start" /></span><strong>{Math.round(stats.securityScore)}</strong></div>
            <div><span>Valuables<InfoTip label="Valuables" body="Kept in the safe. Successful raids steal these, then destroy 25% of what they take." align="end" /></span><strong>{formatTokens(valuables)}</strong></div>
          </section>
        )}

        {latestDefense && (
          <p className="ds-caption">
            {latestDefense.attackerName} · {latestDefense.success ? `+${latestDefense.feeEarned} TK earned` : `-${latestDefense.lootLost - latestDefense.insurancePayout} TK net loss`}
          </p>
        )}
        {attackHistory.length + defenseHistory.length <= 1 && (
          <p className="sr-only">No performance history yet</p>
        )}
      </main>

      <div className="action-bar" aria-label="Vault actions">
        {heistModeActive && (
          <button className="btn-secondary" onClick={() => {
            haptics.light();
            exitHeistMode();
            void api.setExposure(false).catch((err) => console.warn('[exposure] close failed', err));
          }}>
            Exit exposure
          </button>
        )}
        <button className={heistModeActive ? 'btn-danger' : 'btn-neon'} onClick={handlePrimaryAction}>
          <Crosshair size={18} aria-hidden="true" /> Raid next vault
        </button>
        <button className="btn-secondary" onClick={() => navigate('/duel')}>Duel a friend</button>
      </div>

      {moreOpen && (
        <div className="more-sheet" role="dialog" aria-label="More vault actions" onClick={() => setMoreOpen(false)}>
          <div className="more-sheet__panel" onClick={(event) => event.stopPropagation()}>
            <h2>Vault</h2>
            <button className="btn-secondary" onClick={() => navigate('/security?test=sequence')}>Test my vault</button>
            <button className="btn-secondary" onClick={() => navigate('/upgrade')}>Upgrade vault</button>
            <button className="btn-secondary" onClick={() => navigate('/friends')}>Friends</button>
            <button className="btn-secondary" onClick={() => navigate('/leaderboard')}>Leaderboard</button>
            <button className="text-button more-sheet__close" onClick={() => setMoreOpen(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
};
