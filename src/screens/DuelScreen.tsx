import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniGameHost } from '../components/minigames';
import { QrCode } from '../components/duel/QrCode';
import { QrScanner } from '../components/duel/QrScanner';
import { DuelPeer } from '../duel/peer';
import { publicLocks, type DuelMessage, type PublicLock } from '../duel/protocol';
import {
  createDuel,
  markConnectionLost,
  recordLocalCrack,
  recordRemoteProgress,
  startCountdown,
  tickCountdown,
  type DuelSnapshot,
} from '../duel/duelState';
import { duelPayout } from '../duel/settle';
import { advanceDial, challengeFor, checkAttempt, mintLocalLocks, revealFor, type LocalLock } from '../duel/vault';
import { deriveLockSolution } from '../game/lockSolutions';
import { createDialCode, derivePatternSolution, safeDialSpec } from '../components/minigames/verticalSliceConfig';
import { usePlayerStore } from '../store/playerStore';
import type { MiniGameResult, ModuleType } from '../types';

type Stage = 'choose' | 'host-offer' | 'host-scan' | 'guest-scan' | 'guest-answer' | 'live';

export const DuelScreen = () => {
  const navigate = useNavigate();
  const { username, valuables, securityLoadout } = usePlayerStore();
  const safeTier = 1;
  const [stage, setStage] = useState<Stage>('choose');
  const [code, setCode] = useState('');
  const [paste, setPaste] = useState('');
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState('Show a code, or scan your friend’s.');
  const [opponent, setOpponent] = useState<{ handle: string; locks: PublicLock[]; valuables: number; safeTier: number } | null>(null);
  const [duel, setDuel] = useState<DuelSnapshot>(() => createDuel(securityLoadout.modules.length));
  const [lockIndex, setLockIndex] = useState(0);
  const [challenge, setChallenge] = useState<{ kind: string; length?: number; worn?: string[]; gridSize?: number } | null>(null);
  const peerRef = useRef<DuelPeer | null>(null);
  const locksRef = useRef<LocalLock[]>([]);
  const dialStepRef = useRef<Record<number, number>>({});
  const settledRef = useRef(false);
  const onMessageRef = useRef<(message: DuelMessage) => void>(() => undefined);
  const waitersRef = useRef<Array<{ match: (message: DuelMessage) => boolean; resolve: (message: DuelMessage | null) => void }>>([]);

  const waitFor = (match: (message: DuelMessage) => boolean) => new Promise<DuelMessage | null>((resolve) => {
    const timer = window.setTimeout(() => {
      waitersRef.current = waitersRef.current.filter((waiter) => waiter.resolve !== resolveOnce);
      resolve(null);
    }, 8000);
    const resolveOnce = (message: DuelMessage | null) => {
      window.clearTimeout(timer);
      resolve(message);
    };
    waitersRef.current.push({ match, resolve: resolveOnce });
  });

  const publishLockHook = () => {
    if (!import.meta.env.DEV) return;
    (window as Window & { __safeDuel?: unknown }).__safeDuel = {
      locks: locksRef.current.map((lock) => ({
        type: lock.type,
        seed: lock.seed,
        difficulty: lock.difficulty,
        answer: lock.type === 'pattern'
          ? derivePatternSolution(lock.seed, lock.difficulty)
          : lock.type === 'safedial'
            ? createDialCode(lock.seed, safeDialSpec(lock.difficulty).steps, 40)
            : lock.type === 'keypad' || lock.type === 'colorcode' || lock.type === 'combination'
              ? deriveLockSolution(lock.type, lock.seed, lock.difficulty)
              : [],
      })),
    };
  };

  const resetRound = useCallback((remint: boolean) => {
    settledRef.current = false;
    dialStepRef.current = {};
    if (remint) locksRef.current = mintLocalLocks(securityLoadout.modules, `${Date.now()}`);
    publishLockHook();
    setLockIndex(0);
    setChallenge(null);
    setDuel(startCountdown(createDuel(locksRef.current.length || securityLoadout.modules.length)));
  }, [securityLoadout.modules]);

  const locks = opponent?.locks ?? [];
  const current = locks[lockIndex];

  const publishProgress = useCallback((snapshot: DuelSnapshot) => {
    peerRef.current?.send({
      type: 'progress',
      cracked: snapshot.mine.cracked,
      total: snapshot.mine.total,
      elapsedMs: snapshot.startedAt ? Date.now() - snapshot.startedAt : 0,
      finishedAt: snapshot.mine.finishedAt,
    });
  }, []);

  const applySettlement = useCallback((snapshot: DuelSnapshot) => {
    if (settledRef.current || (snapshot.phase !== 'won' && snapshot.phase !== 'lost')) return;
    settledRef.current = true;
    const store = usePlayerStore.getState();
    if (snapshot.phase === 'won' && opponent) {
      const payout = duelPayout(opponent.valuables, opponent.safeTier);
      usePlayerStore.setState({ valuables: store.valuables + payout.received });
    } else if (snapshot.phase === 'lost') {
      const payout = duelPayout(store.valuables, safeTier ?? 1);
      usePlayerStore.setState({ valuables: Math.max(0, store.valuables - payout.stolen) });
    }
  }, [opponent, safeTier]);

  const onMessage = useCallback((message: DuelMessage) => {
    if (message.type === 'hello') {
      setOpponent({ handle: message.handle, locks: message.locks, valuables: message.valuables, safeTier: message.safeTier });
      setDuel(startCountdown(createDuel(message.locks.length)));
      setStage('live');
      setNote('Get ready.');
      return;
    }
    if (message.type === 'challenge') {
      const lock = locksRef.current[message.index];
      if (!lock) return;
      peerRef.current?.send({ type: 'challenge-data', index: message.index, challenge: challengeFor(lock) });
      return;
    }
    if (message.type === 'challenge-data') {
      setChallenge(message.challenge);
      return;
    }
    if (message.type === 'reveal') {
      const lock = locksRef.current[message.index];
      if (!lock) return;
      const revealed = revealFor(lock, dialStepRef.current[message.index] ?? 0);
      peerRef.current?.send({ type: 'reveal-data', index: message.index, ...revealed });
      return;
    }
    if (message.type === 'attempt') {
      const lock = locksRef.current[message.index];
      if (!lock) return;
      const result = checkAttempt(lock, message.answer);
      peerRef.current?.send({ type: 'attempt-result', index: message.index, passed: result.passed, feedback: result.feedback });
      return;
    }
    if (message.type === 'dial') {
      const lock = locksRef.current[message.index];
      if (!lock) return;
      const step = dialStepRef.current[message.index] ?? 0;
      const result = advanceDial(lock, step, message.position, message.direction);
      dialStepRef.current[message.index] = result.step;
      peerRef.current?.send({ type: 'dial-result', index: message.index, hit: result.hit, done: result.done, step: result.step, total: result.total, current: result.current });
      return;
    }
    if (message.type === 'progress') {
      setDuel((currentState) => recordRemoteProgress(currentState, message.cracked, message.finishedAt));
      return;
    }
    if (message.type === 'rematch') {
      resetRound(true);
      setNote('Rematch. Get ready.');
    }
  }, [resetRound]);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    applySettlement(duel);
  }, [duel, applySettlement]);

  const connectPeer = useCallback(() => {
    peerRef.current?.close();
    const peer = new DuelPeer();
    peerRef.current = peer;
    peer.onMessage = (message) => {
      const index = waitersRef.current.findIndex((waiter) => waiter.match(message));
      if (index >= 0) {
        const [waiter] = waitersRef.current.splice(index, 1);
        waiter.resolve(message);
        return;
      }
      onMessageRef.current(message);
    };
    peer.onOpen = () => {
      locksRef.current = mintLocalLocks(securityLoadout.modules, `${Date.now()}`);
      publishLockHook();
      peer.send({
        type: 'hello',
        handle: username || 'You',
        valuables,
        safeTier: safeTier ?? 1,
        locks: publicLocks(securityLoadout.modules),
      });
    };
    peer.onClose = () => setDuel((currentState) => markConnectionLost(currentState));
    return peer;
  }, [safeTier, securityLoadout.modules, username, valuables]);

  useEffect(() => () => {
    const peer = peerRef.current;
    if (!peer) return;
    peer.onClose = null;
    peer.onMessage = null;
    peer.close();
  }, []);

  useEffect(() => {
    if (duel.phase !== 'countdown') return;
    const timer = window.setTimeout(() => setDuel((currentState) => tickCountdown(currentState, Date.now())), 1000);
    return () => window.clearTimeout(timer);
  }, [duel.phase, duel.countdown]);

  useEffect(() => {
    if (duel.phase !== 'racing' || !current) return;
    setChallenge(null);
    peerRef.current?.send({ type: 'challenge', index: lockIndex });
  }, [duel.phase, lockIndex, current]);

  useEffect(() => {
    publishLockHook();
  }, [duel.phase, lockIndex]);

  const peerCheck = useMemo(() => ({
    check: async (answer: unknown) => {
      const peer = peerRef.current;
      if (!peer) return { passed: false };
      const pending = waitFor((message) => message.type === 'attempt-result' && message.index === lockIndex);
      peer.send({ type: 'attempt', index: lockIndex, answer });
      const message = await pending;
      if (!message || message.type !== 'attempt-result') return { passed: false };
      return { passed: message.passed, feedback: message.feedback };
    },
    revealPattern: async () => {
      const peer = peerRef.current;
      if (!peer) return [];
      const pending = waitFor((message) => message.type === 'reveal-data' && message.index === lockIndex);
      peer.send({ type: 'reveal', index: lockIndex });
      const message = await pending;
      return message?.type === 'reveal-data' ? message.pattern ?? [] : [];
    },
    dialStart: async () => {
      const peer = peerRef.current;
      if (!peer) return null;
      const pending = waitFor((message) => message.type === 'reveal-data' && message.index === lockIndex);
      peer.send({ type: 'reveal', index: lockIndex });
      const message = await pending;
      return message?.type === 'reveal-data' ? message.current ?? null : null;
    },
    dialTurn: async (position: number, direction: 'cw' | 'ccw') => {
      const peer = peerRef.current;
      if (!peer) return { hit: false, done: false, step: 0, current: null };
      const pending = waitFor((message) => message.type === 'dial-result' && message.index === lockIndex);
      peer.send({ type: 'dial', index: lockIndex, position, direction });
      const message = await pending;
      if (!message || message.type !== 'dial-result') return { hit: false, done: false, step: 0, current: null };
      return message;
    },
  }), [lockIndex]);

  const startHost = async () => {
    setNote('Creating a duel code…');
    try {
      const peer = connectPeer();
      const offer = await peer.createOffer();
      setCode(offer);
      setStage('host-offer');
      setNote('Show this code, then scan the reply.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not create a duel code.');
      setStage('choose');
    }
  };

  const startGuest = () => {
    setStage('guest-scan');
    setNote('Scan the host code, or paste it.');
  };

  const acceptOffer = async (offer: string) => {
    setScanning(false);
    try {
      const peer = connectPeer();
      const answer = await peer.acceptOffer(offer);
      setCode(answer);
      setStage('guest-answer');
      setNote('Show this reply code to the host.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'That code could not be read.');
      setStage('guest-scan');
    }
  };

  const acceptAnswer = async (answer: string) => {
    setScanning(false);
    try {
      await peerRef.current?.acceptAnswer(answer);
      setNote('Connecting…');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'That reply could not be read.');
    }
  };

  const onLockComplete = (result: MiniGameResult) => {
    if (!result.passed) {
      setNote('That lock held. Try again.');
      setChallenge(null);
      peerRef.current?.send({ type: 'challenge', index: lockIndex });
      return;
    }
    setDuel((currentState) => {
      const next = recordLocalCrack(currentState, Date.now());
      publishProgress(next);
      return next;
    });
    setLockIndex((index) => index + 1);
  };

  const rematch = () => {
    resetRound(true);
    setNote('Rematch. Get ready.');
    peerRef.current?.send({ type: 'rematch' });
  };

  const startAgain = () => {
    const peer = peerRef.current;
    if (peer) {
      peer.onClose = null;
      peer.close();
    }
    peerRef.current = null;
    settledRef.current = false;
    setOpponent(null);
    setChallenge(null);
    setLockIndex(0);
    setCode('');
    setPaste('');
    setDuel(createDuel(securityLoadout.modules.length));
    setStage('choose');
    setNote('Show a code, or scan your friend’s.');
  };

  return (
    <div className="duel-screen ds-screen">
      <header className="ds-header tactical-header">
        <button className="icon-button" onClick={() => navigate('/')} aria-label="Back to vault">←</button>
        <h1>Duel</h1>
        <span className="icon-button" aria-hidden="true" />
      </header>

      {stage === 'choose' && (
        <main className="duel-panel">
          <p>Play a friend in the same room. No account needed.</p>
          <button className="btn-neon" onClick={() => void startHost()}>Show my code</button>
          <button className="btn-secondary" onClick={startGuest}>Scan a friend’s code</button>
        </main>
      )}

      {(stage === 'host-offer' || stage === 'guest-answer') && (
        <main className="duel-panel">
          <p>{note}</p>
          <QrCode value={code} label="Duel code" />
          <details className="duel-code-wrap" data-duel-code={code}><summary>Show code to paste</summary><p className="duel-code">{code}</p></details>
          {stage === 'host-offer' && <button className="btn-neon" onClick={() => setScanning(true)}>Scan reply</button>}
          <label className="duel-paste">Paste code<input value={paste} onChange={(event) => setPaste(event.target.value)} /></label>
          {stage === 'host-offer' && <button className="btn-secondary" onClick={() => void acceptAnswer(paste)}>Use pasted reply</button>}
        </main>
      )}

      {stage === 'guest-scan' && (
        <main className="duel-panel">
          <p>{note}</p>
          <p className="ds-caption">The camera is only used to read the duel code. Nothing is uploaded.</p>
          <button className="btn-neon" onClick={() => setScanning(true)}>Open camera</button>
          <label className="duel-paste">Paste code<input value={paste} onChange={(event) => setPaste(event.target.value)} /></label>
          <button className="btn-secondary" onClick={() => void acceptOffer(paste)}>Use pasted code</button>
        </main>
      )}

      {scanning && <QrScanner onCode={(value) => { if (stage === 'guest-scan') void acceptOffer(value); else void acceptAnswer(value); }} onCancel={() => setScanning(false)} />}

      {stage === 'live' && (
        <main className="duel-live">
          {duel.phase === 'lost-connection' && (
            <div className="duel-panel">
              <p className="duel-banner" role="status">Connection lost. Stay on the same Wi-Fi and start again.</p>
              <button className="btn-neon" onClick={startAgain}>Start again</button>
              <button className="btn-secondary" onClick={() => navigate('/')}>Back to vault</button>
            </div>
          )}
          {duel.phase === 'countdown' && <p className="duel-count">{duel.countdown}</p>}
          <div className="duel-score">
            <span>You {duel.mine.cracked}/{duel.mine.total}</span>
            <span>Them {duel.theirs.cracked}/{duel.theirs.total}</span>
          </div>
          {duel.phase === 'racing' && current && challenge && (
            <MiniGameHost
              key={`${lockIndex}-${challenge.kind}`}
              moduleType={current.type as ModuleType}
              moduleId={`duel-${lockIndex}`}
              difficulty={current.difficulty}
              seed=""
              challenge={challenge}
              peerCheck={peerCheck}
              onComplete={onLockComplete}
              onFail={onLockComplete}
            />
          )}
          {(duel.phase === 'won' || duel.phase === 'lost') && (
            <div className="duel-panel">
              <h2>{duel.phase === 'won' ? 'You won the duel' : 'Your friend cracked first'}</h2>
              <button className="btn-neon" onClick={rematch}>Rematch</button>
              <button className="btn-secondary" onClick={() => navigate('/')}>Back to vault</button>
            </div>
          )}
        </main>
      )}
    </div>
  );
};
