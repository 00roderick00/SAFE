import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  FlaskConical,
  MoreHorizontal,
  Play,
  Shield,
  Sparkles,
  Store,
  LockKeyhole,
  TestTube2,
  X,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { GameEmblem, GameIcon, StateBadge, StateFrame } from '../components/game';
import { MiniGameHost } from '../components/minigames';
import { getCatalogMeta, getDefenseMix } from '../game/catalog';
import { requirementFor } from '../game/progression';
import { InfoTip } from '../components/InfoTip';
import { STAT_HELP } from '../game/statHelp';
import { useSurfaceUnlocked } from '../store/useUnlockTier';
import { calculateEconomyStats } from '../game/economy';
import { isRaidReadyLoadout, isVerifiableModule } from '../game/lockSolutions';
import { api } from '../services/api';
import { isDemoMode } from '../services/demoMode';
import { supabase } from '../services/supabaseClient';
import { demoApi } from '../services/demoBackend';
import { lockSlotsForTier } from '../game/progressionRules';
import { usePlayerStore } from '../store/playerStore';
import type { MiniGameResult } from '../types';
import { haptics } from '../utils/haptics';

const LOCK_ROLES = [
  { label: 'Lock 1', description: 'First lock in the sequence.' },
  { label: 'Lock 2', description: 'Second lock in the sequence.' },
  { label: 'Lock 3', description: 'Last lock in the sequence.' },
];

export const SecurityScreen = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { securityLoadout, valuables, reorderSecurityModules } = usePlayerStore();
  const [testIndex, setTestIndex] = useState<number | null>(() => searchParams.get('test') === 'sequence' ? 0 : null);
  const [sequenceTest, setSequenceTest] = useState(() => searchParams.get('test') === 'sequence');
  const [testResults, setTestResults] = useState<MiniGameResult[]>([]);
  const [menuIndex, setMenuIndex] = useState<number | null>(null);
  const stats = calculateEconomyStats(valuables, securityLoadout);
  const marketUnlocked = useSurfaceUnlocked('marketplace');
  const createUnlocked = useSurfaceUnlocked('create');
  const mix = getDefenseMix(securityLoadout.modules.map((module) => module.type));
  // Composition guarantee: a safe with no server-verifiable lock cannot
  // defend real stakes — the server can't prove any lock was actually
  // beaten, so an attacker could only be stopped by forgeable checks. We
  // surface this and force such attacks to a loss server-side.
  const verifiableCount = securityLoadout.modules.filter((module) => isVerifiableModule(module)).length;
  const raidReady = isRaidReadyLoadout(securityLoadout);
  const currentTestModule = testIndex === null ? null : securityLoadout.modules[testIndex];

  const persistLoadout = async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session || isDemoMode()) await api.updateLoadout(data.session?.user.id ?? 'demo-player', usePlayerStore.getState().securityLoadout);
    } catch {
      // Reorder remains available for offline practice.
    }
  };

  const moveLock = (from: number, to: number) => {
    haptics.selection();
    reorderSecurityModules(from, to);
    void persistLoadout();
  };

  const startSingleTest = (index: number) => {
    setSequenceTest(false);
    setTestResults([]);
    setTestIndex(index);
  };

  const startSequenceTest = () => {
    setSequenceTest(true);
    setTestResults([]);
    setTestIndex(0);
  };

  const handleTestComplete = (result: MiniGameResult) => {
    setTestResults((items) => [...items, result]);
    haptics[result.passed ? 'success' : 'error']();
    if (sequenceTest && testIndex !== null && testIndex < securityLoadout.modules.length - 1) {
      setTestIndex(testIndex + 1);
    } else {
      window.setTimeout(() => setTestIndex(null), 650);
    }
  };

  return (
    <div className="defense-screen">
      <header className="ds-header tactical-header defense-header">
        <button className="icon-button" onClick={() => navigate('/')} aria-label="Back to vault"><ArrowLeft size={20} /></button>
        <h1>Security</h1>
        <StateBadge state={stats.securityScore >= 35 ? 'secure' : 'warning'} label={`${Math.round(stats.securityScore)}`} compact />
      </header>

      <main className="ds-stack">
        <section className="ds-metrics" aria-label="Security summary">
          <div className="ds-card ds-metric"><span>Strength{!isDemoMode() && <InfoTip label={STAT_HELP.securityStrength.title} body={STAT_HELP.securityStrength.body} align="start" />}</span><strong>{Math.round(stats.securityScore)}</strong></div>
          <div className="ds-card ds-metric"><span>Loss{!isDemoMode() && <InfoTip label={STAT_HELP.potentialBreachLoss.title} body={STAT_HELP.potentialBreachLoss.body} align="end" />}</span><strong>{Math.round(stats.potentialLoot).toLocaleString()}</strong></div>
          <div className="ds-card ds-metric"><span>Coverage{!isDemoMode() && <InfoTip label={STAT_HELP.skillCoverage.title} body={STAT_HELP.skillCoverage.body} align="start" />}</span><strong>{mix.covered.length} / 5</strong></div>
        </section>

        {!raidReady && (
          <StateFrame state="failed" className="verify-warning" label="Safe not defendable" aria-live="polite">
            <Shield size={22} />
            <div>
              <p className="ds-caption">Practice-only locks</p>
              <strong>This safe can't defend real stakes</strong>
              <span>Every raid lock must be checked by the server. Equip Keypad, Pattern, Color Code, Combo Dial, Safe Dial, Checkmate, or a player-made DSL game. Luck and timing games stay in practice. {verifiableCount} of {securityLoadout.modules.length} locks are raid-ready.</span>
            </div>
            <button className="text-button" onClick={() => navigate('/security/pick/2')}>Fix it <ChevronRight size={15} /></button>
          </StateFrame>
        )}

        <section className="defense-lock-list" aria-label="Equipped lock sequence">
          <div className="section-title-row"><h2>Locks</h2></div>
          {securityLoadout.modules.map((module, index) => {
            const meta = getCatalogMeta(module.type);
            const role = LOCK_ROLES[index];
            return (
              <motion.article key={module.id} className="equipped-lock" layout>
                <div className="equipped-lock__index"><span>0{index + 1}</span><i /></div>
                <GameEmblem type={module.type} />
                <div className="equipped-lock__copy"><p className="ds-caption">{role.label}</p><h3>{module.name}</h3><span className="ds-caption">{Math.round(module.difficulty * 100)}% · {meta.skills[0]}</span></div>
                <div className="equipped-lock__actions">
                  <button onClick={() => startSingleTest(index)} aria-label={`Test ${module.name}`}><Play size={17} /><span>Test</span></button>
                  <button onClick={() => setMenuIndex(menuIndex === index ? null : index)} aria-label={`More actions for ${module.name}`} aria-expanded={menuIndex === index}><MoreHorizontal size={17} /><span>More</span></button>
                </div>
                {menuIndex === index && (
                  <div className="lock-menu" role="menu" aria-label={`${module.name} actions`}>
                    <button role="menuitem" onClick={() => navigate(`/security/pick/${index}`)} aria-label={`Replace ${module.name}`}><GameIcon type={module.type} size={17} /><span>Replace</span></button>
                    <button role="menuitem" onClick={() => moveLock(index, index - 1)} disabled={index === 0} aria-label={`Move ${module.name} earlier`}><ArrowUp size={17} /><span>Move earlier</span></button>
                    <button role="menuitem" onClick={() => moveLock(index, index + 1)} disabled={index === securityLoadout.modules.length - 1} aria-label={`Move ${module.name} later`}><ArrowDown size={17} /><span>Move later</span></button>
                  </div>
                )}
              </motion.article>
            );
          })}
          {isDemoMode() && securityLoadout.modules.length < lockSlotsForTier(demoApi.getSafe().safe_tier ?? 1) && (
            <button className="btn-secondary" onClick={() => navigate(`/security/pick/${securityLoadout.modules.length}`)}>Add lock slot</button>
          )}
        </section>

        {!isDemoMode() && (
        <section className="defense-tools">
          {createUnlocked ? (
            <button onClick={() => navigate('/custom-games')}><span><Sparkles size={19} /><b>Build a game</b><small>Create a custom defense with the existing verified runtime.</small></span><ChevronRight /></button>
          ) : (
            <button className="opacity-45 cursor-not-allowed" aria-disabled="true" aria-label={`Build a game — locked. ${requirementFor('create')}.`}><span><Sparkles size={19} /><b>Build a game</b><small>{requirementFor('create')} to unlock.</small></span><LockKeyhole size={16} /></button>
          )}
          {marketUnlocked ? (
            <button onClick={() => navigate('/marketplace')}><span><Store size={19} /><b>Browse community games</b><small>Equip a calibrated creator game and preserve royalties.</small></span><ChevronRight /></button>
          ) : (
            <button className="opacity-45 cursor-not-allowed" aria-disabled="true" aria-label={`Community games — locked. ${requirementFor('marketplace')}.`}><span><Store size={19} /><b>Browse community games</b><small>{requirementFor('marketplace')} to unlock.</small></span><LockKeyhole size={16} /></button>
          )}
        </section>
        )}

      </main>

      <div className="action-bar">
        <button className="btn-neon" onClick={startSequenceTest}>
          <TestTube2 size={18} aria-hidden="true" /> Test full sequence
        </button>
      </div>

      <AnimatePresence>
        {currentTestModule && (
          <motion.div className="defense-test-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <section className="defense-test-modal" role="dialog" aria-modal="true" aria-labelledby="defense-test-title">
              <header><div><p className="ds-caption">{sequenceTest ? `Sequence ${testIndex! + 1} / ${securityLoadout.modules.length}` : 'Lock test'}</p><h2 id="defense-test-title">{currentTestModule.name}</h2></div><button className="icon-button" onClick={() => setTestIndex(null)} aria-label="Close defense test"><X size={20} /></button></header>
              {sequenceTest && <div className="test-sequence-rail">{securityLoadout.modules.map((module, index) => <span key={module.id} className={index < testResults.length ? testResults[index]?.passed ? 'passed' : 'failed' : index === testIndex ? 'active' : ''}><GameIcon type={module.type} size={16} /> Lock {index + 1}</span>)}</div>}
              <div className="defense-test-playfield"><MiniGameHost key={`${currentTestModule.id}-${testIndex}`} moduleType={currentTestModule.type} moduleId={`defense-test-${currentTestModule.id}`} difficulty={currentTestModule.difficulty} seed={`defense-test-${currentTestModule.id}`} config={currentTestModule.customConfig?.config} mode={currentTestModule.customConfig?.mode} onComplete={handleTestComplete} onFail={handleTestComplete} /></div>
              <p className="test-note"><FlaskConical size={15} /> Practice only. No stake, loot, or balance changes.</p>
            </section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
