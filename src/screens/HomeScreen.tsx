import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Crosshair,
  History,
  Settings,
  Shield,
  TestTube2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ActivityFeed } from '../components/ActivityFeed';
import { EarningsGraph, TimeRangePills } from '../components/EarningsGraph';
import type { TimeRange } from '../components/earningsData';
import { filterDataByRange } from '../components/earningsData';
import { SafeGraphic, type VaultState } from '../components/SafeGraphic';
import { StateBadge, StateFrame } from '../components/game';
import { calculateEconomyStats } from '../game/economy';
import { buildBalanceHistory } from '../game/presentation';
import { useGameStore } from '../store/gameStore';
import { usePlayerStore } from '../store/playerStore';
import { InfoTip } from '../components/InfoTip';
import { STAT_HELP } from '../game/statHelp';
import { useSurfaceUnlocked } from '../store/useUnlockTier';
import { haptics } from '../utils/haptics';
import { api } from '../services/api';
import { useSession } from '../services/useSession';
import { isDemoMode } from '../services/demoMode';
import { demoApi } from '../services/demoBackend';
import { ECONOMY } from '../game/constants';
import { listAlerts } from '../services/alerts';
import { inviteCode, listFriends } from '../services/friends';

const formatTokens = (value: number) => `${Math.round(value).toLocaleString()} TK`;
const usernameOrYou = () => usePlayerStore.getState().username || 'You';

export const HomeScreen = () => {
  const navigate = useNavigate();
  const session = useSession();
  const [now, setNow] = useState(() => Date.now());
  const [tickets, setTickets] = useState<number>(ECONOMY.daily.raidTickets);
  const completedHeists = usePlayerStore((s) => s.completedHeists);
  const [firstRaidWon, setFirstRaidWon] = useState(completedHeists > 0);
  const [timeRange, setTimeRange] = useState<TimeRange>('1W');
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
  const securityUnlocked = useSurfaceUnlocked('security');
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

  const balanceHistory = useMemo(
    () => buildBalanceHistory(safeBalance, attackHistory, defenseHistory),
    [safeBalance, attackHistory, defenseHistory],
  );
  const filteredHistory = useMemo(
    () => filterDataByRange(balanceHistory, timeRange),
    [balanceHistory, timeRange],
  );
  const periodDelta = filteredHistory.length > 1
    ? filteredHistory[filteredHistory.length - 1].value - filteredHistory[0].value
    : 0;

  const securityLabel = stats.securityScore >= 65 ? 'Hardened' : stats.securityScore >= 35 ? 'Operational' : 'Vulnerable';
  const recommendation = securityLoadout.modules.length < 3
    ? 'Fill every lock slot before exposing your vault.'
    : stats.securityScore < 35
      ? 'Raise one lock difficulty or add a logic game to strengthen your mix.'
      : 'Defense ready. Test the sequence, then choose a target.';

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (heistModeActive && heistModeExpiresAt && now >= heistModeExpiresAt) {
      exitHeistMode();
      // Local timer expiry must also close the server window. Leaving
      // exposed_until set would keep the vault listed as a target.
      void api.setExposure(false).catch((err) => console.warn('[exposure] close on expiry failed', err));
      addNotification({
        type: 'heist_ended',
        title: 'Exposure ended',
        message: 'Your vault is secure again.',
      });
    }
  }, [heistModeActive, heistModeExpiresAt, now, exitHeistMode, addNotification]);

  // Defence is watched by useDefenseWatch (Layout) against REAL attack
  // rows. The old tick here fabricated raids with Math.random() and
  // wrote ledger entries for them; it is gone.

  useEffect(() => {
    if (botSafes.length === 0) refreshBotSafes(usePlayerStore.getState().riskRating);
  }, [botSafes.length, refreshBotSafes]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        if (isDemoMode()) {
          const daily = demoApi.getDaily();
          if (!cancelled) {
            setTickets(daily.tickets);
            setFirstRaidWon(daily.firstRaidWon || completedHeists > 0);
          }
          return;
        }
        const userId = session?.user?.id;
        if (!userId) return;
        const safe = await api.getSafe(userId);
        if (!cancelled && safe) {
          setTickets(safe.raid_tickets ?? ECONOMY.daily.raidTickets);
          setFirstRaidWon(Boolean(safe.first_defence_held) || attackHistory.some((row) => row.success));
        }
      } catch {
        // Ticket display is informational; a failed read leaves the last known count.
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [attackHistory, defenseHistory.length, heistModeActive, session?.user?.id]);

  useEffect(() => {
    if (!heistModeActive || !firstRaidWon || isDemoMode()) return;
    void api.practiceDefence().catch(() => undefined);
  }, [heistModeActive, firstRaidWon]);

  const setRange = useCallback((range: TimeRange) => {
    haptics.selection();
    setTimeRange(range);
  }, []);

  const needsDefenseWork = securityLoadout.modules.length < 3 || stats.securityScore < 35;
  // Security stays locked until the first heist. Sending a brand-new
  // player to /security from the vault CTA lands on the locked screen.
  const sendToSecurity = needsDefenseWork && securityUnlocked;

  const handlePrimaryAction = () => {
    haptics.medium();
    if (heistModeActive || !firstRaidWon) {
      navigate('/heist');
    } else if (sendToSecurity) {
      navigate('/security');
    } else {
      navigate('/heist');
    }
  };

  const primaryLabel = heistModeActive
    ? 'Continue heist'
    : !firstRaidWon
      ? 'Start first raid'
      : sendToSecurity
        ? 'Strengthen defenses'
        : 'Enter heist mode';

  return (
    <div className={`home-vault ${heistModeActive ? 'danger-mode' : ''}`}>
      <header className="tactical-header">
        <div>
          <p className="eyebrow">SAFE // VAULT 01</p>
          <h1>Command vault</h1>
        </div>
        <button className="icon-button" onClick={() => navigate('/profile')} aria-label="Account and settings">
          <Settings size={21} aria-hidden="true" />
        </button>
      </header>

      <main>
        <StateFrame state="secure" className="next-action-panel" label="Raid tickets">
          <div>
            <p className="eyebrow">RAID TICKETS</p>
            <strong>{tickets} of {ECONOMY.daily.raidTickets}</strong>
            <span>One ticket per raid. +1 every 2 hours, up to {ECONOMY.daily.raidTickets}.</span>
          </div>
        </StateFrame>

        {!firstRaidWon && (
          <StateFrame state="warning" className="next-action-panel" label="First raid">
            <div>
              <p className="eyebrow">FIRST RAID</p>
              <strong>Raid TinBox</strong>
              <span>Tap Start first raid, expose, then crack TinBox’s one keypad. The first win of the day also adds {ECONOMY.daily.firstWinBonusValuables} valuables.</span>
            </div>
          </StateFrame>
        )}

        <div className="vault-status-row">
          <StateBadge state={vaultState} />
          {heistModeActive && <span className="exposure-clock"><AlertTriangle size={15} /> Exposure {timeLabel}</span>}
        </div>

        <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }}>
          <SafeGraphic
            size={330}
            state={vaultState}
            balance={valuables}
            locks={securityLoadout.modules}
            insured={false}
            onLockSelect={(index) => navigate(`/security/pick/${index}`)}
          />
        </motion.div>

        <section className="vault-metrics" aria-label="Vault status details">
          <div><span>Tokens<InfoTip label={STAT_HELP.balance.title} body={STAT_HELP.balance.body} align="start" /></span><strong>{formatTokens(safeBalance)}</strong></div>
          <div><span>Potential loss<InfoTip label={STAT_HELP.potentialLoss.title} body={STAT_HELP.potentialLoss.body} align="end" /></span><strong className="text-warning">{formatTokens(stats.potentialLoot)}</strong></div>
          <div><span>Security<InfoTip label={STAT_HELP.security.title} body={STAT_HELP.security.body} align="start" /></span><strong>{securityLabel} · {Math.round(stats.securityScore)}</strong></div>
          <div><span>Valuables<InfoTip label="Valuables" body="Kept in the safe. Successful raids steal these, then destroy 25% of what they take." align="end" /></span><strong>{formatTokens(valuables)}</strong></div>
        </section>

        <StateFrame state={stats.securityScore < 35 ? 'warning' : 'secure'} className="next-action-panel" label="Recommended next action">
          <div>
            <p className="eyebrow">NEXT ACTION</p>
            <strong>{recommendation}</strong>
          </div>
          <ArrowRight size={20} aria-hidden="true" />
        </StateFrame>

        {listAlerts().length > 0 && (
          <section className="home-section" aria-label="Raid alerts">
            <div className="section-title-row"><div><p className="eyebrow">ALERTS</p><h2>Today</h2></div></div>
            {listAlerts().slice(0, 3).map((alert) => (
              <StateFrame key={alert.id} state={alert.kind === 'revenge_ready' ? 'warning' : 'secure'} className="next-action-panel" label={alert.title}>
                <div>
                  <strong>{alert.title}</strong>
                  <span>{alert.body}</span>
                  {alert.kind === 'revenge_ready' && (
                    <button className="btn-secondary" onClick={() => navigate('/heist')}>Revenge raid</button>
                  )}
                </div>
              </StateFrame>
            ))}
          </section>
        )}

        <StateFrame state="secure" className="next-action-panel" label="Friends">
          <div>
            <p className="eyebrow">FRIENDS</p>
            <strong>{listFriends().length} paired</strong>
            <span>Invite link: {`${window.location.origin}/?invite=${inviteCode(usernameOrYou())}`}</span>
            {listFriends().map((friend) => <span key={friend.code}>{friend.handle} · {friend.points} pts</span>)}
          </div>
        </StateFrame>

        <div className="vault-quick-actions">
          <button className="btn-secondary" onClick={() => navigate('/security?test=sequence')}>
            <TestTube2 size={18} aria-hidden="true" /> Test my vault
          </button>
          <button className="btn-secondary" onClick={() => navigate('/upgrade')}>
            Upgrade vault
          </button>
        </div>

        <section className="home-section">
          <div className="section-title-row">
            <div><p className="eyebrow">DEFENSE LOG</p><h2>Latest contact</h2></div>
            <button onClick={() => navigate('/history')} className="text-button"><History size={16} /> Full log</button>
          </div>
          {latestDefense ? (
            <StateFrame state={latestDefense.success ? 'secure' : 'breached'} className="recent-defense" label="Recent defensive result">
              <Shield size={22} aria-hidden="true" />
              <div>
                <strong>{latestDefense.success ? 'Attack repelled' : 'Vault breached'}</strong>
                <span>{latestDefense.attackerName} · {latestDefense.success ? `+${latestDefense.feeEarned} TK earned` : `-${latestDefense.lootLost - latestDefense.insurancePayout} TK net loss`}</span>
              </div>
            </StateFrame>
          ) : (
            <div className="honest-empty"><Activity size={24} /><div><strong>No defensive contacts</strong><span>Expose your vault to begin recording real results.</span></div></div>
          )}
        </section>

        <details className="stats-disclosure home-section">
          <summary><span><Activity size={18} /> Vault statistics</span><span>Secondary</span></summary>
          {balanceHistory.length > 1 ? (
            <div className="stats-content">
              <div className="section-title-row"><span className="eyebrow">SETTLED BALANCE HISTORY</span><strong className={periodDelta >= 0 ? 'text-profit' : 'text-loss'}>{periodDelta >= 0 ? '+' : ''}{Math.round(periodDelta)} TK</strong></div>
              <EarningsGraph data={filteredHistory} height={128} />
              <TimeRangePills selected={timeRange} onChange={setRange} />
            </div>
          ) : (
            <div className="honest-empty"><Activity size={24} /><div><strong>No performance history yet</strong><span>The chart appears after real settled attacks or defenses.</span></div></div>
          )}
        </details>

        <section className="home-section activity-section">
          <div className="section-title-row"><div><p className="eyebrow">ACTIVITY</p><h2>Operations log</h2></div></div>
          <ActivityFeed />
        </section>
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
          <Crosshair size={18} aria-hidden="true" /> {primaryLabel}
        </button>
      </div>
    </div>
  );
};
