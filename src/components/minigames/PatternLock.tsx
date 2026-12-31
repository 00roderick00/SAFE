import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { RotateCcw } from 'lucide-react';
import type { MiniGameProps } from '../../types';
import { scorePatternAttempt } from '../../game/modules';
import { gameAudio } from '../../utils/gameFeedback';
import { haptics } from '../../utils/haptics';
import { MiniGameChrome } from './MiniGameChrome';
import { createSeededPattern, patternLockSpec } from './verticalSliceConfig';
import { api } from '../../services/api';

const VIEW_SIZE = 300;

export const PatternLock = ({ difficulty, seed, challenge, attackId, moduleIndex, peerCheck, onComplete }: MiniGameProps) => {
  const reducedMotion = useReducedMotion();
  const [livePattern, setLivePattern] = useState<number[] | null>(challenge?.pattern ?? null);
  const config = useMemo(() => {
    const { gridSize, requiredLength } = patternLockSpec(difficulty);
    const timeLimit = difficulty < 0.35 ? 18 : Math.round(20 - 12 * difficulty);
    const pattern = livePattern ?? (seed ? createSeededPattern(seed || 'pattern-preview', gridSize, requiredLength) : []);
    return { gridSize: challenge?.gridSize ?? gridSize, requiredLength, timeLimit, pattern };
  }, [difficulty, seed, challenge, livePattern]);

  useEffect(() => {
    if (seed || (!peerCheck?.revealPattern && (!attackId || moduleIndex == null))) return;
    let cancelled = false;
    const pending = peerCheck?.revealPattern ? peerCheck.revealPattern() : api.playLock({ attackId: attackId!, moduleIndex: moduleIndex! }).then((result) => result.pattern ?? []);
    void pending.then((pattern) => {
      if (!cancelled && pattern.length) setLivePattern(pattern);
    });
    return () => { cancelled = true; };
  }, [attackId, moduleIndex, peerCheck, seed]);
  const [userPattern, setUserPattern] = useState<number[]>([]);
  const patternRef = useRef<number[]>([]);
  const [showPattern, setShowPattern] = useState(true);
  const [isDrawing, setIsDrawing] = useState(false);
  const [timeLeft, setTimeLeft] = useState(config.timeLimit);
  const [status, setStatus] = useState('Watch the route.');
  const [statusTone, setStatusTone] = useState<'neutral' | 'warning' | 'success' | 'failure'>('neutral');
  const startTimeRef = useRef(0);
  const completedRef = useRef(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cellSize = VIEW_SIZE / config.gridSize;

  const finish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    const timeSpent = (startTimeRef.current ? Date.now() - startTimeRef.current : 0) + 3_200;
    const score = scorePatternAttempt(config, patternRef.current, timeSpent);
    const finishWith = (passed: boolean) => {
      setStatus(passed ? 'Route accepted. Pattern bolt released.' : score >= .5 ? 'Near miss. The route was only partially matched.' : 'Route rejected. Pattern bolt held.');
      setStatusTone(passed ? 'success' : score >= .5 ? 'warning' : 'failure');
      haptics[passed ? 'success' : 'error']();
      gameAudio.play(passed ? 'crack' : 'fail');
      window.setTimeout(() => onComplete({ moduleId: 'pattern', moduleType: 'pattern', score: passed ? 1 : score, passed, timeSpent, answer: [...patternRef.current] }), 240);
    };
    if (peerCheck || (!seed && attackId && moduleIndex != null)) {
      const pending = peerCheck ? peerCheck.check([...patternRef.current]) : api.checkLockAnswer({ attackId: attackId!, moduleIndex: moduleIndex!, answer: [...patternRef.current] });
      void pending.then((result) => finishWith(result.passed));
      return;
    }
    const passed = patternRef.current.length === config.pattern.length
      && patternRef.current.every((cell, index) => cell === config.pattern[index]);
    finishWith(passed);
  }, [attackId, config, moduleIndex, onComplete, peerCheck, seed]);

  useEffect(() => {
    if (config.pattern.length === 0) return;
    const timer = window.setTimeout(() => {
      setShowPattern(false);
      startTimeRef.current = Date.now();
      setStatus('Draw or tap the route in the same order.');
      gameAudio.play('ready');
      if (!seed && attackId) setLivePattern([]);
    }, reducedMotion ? 1_400 : 3_200);
    return () => window.clearTimeout(timer);
  }, [attackId, config.pattern.length, reducedMotion, seed]);

  useEffect(() => {
    if (showPattern || completedRef.current) return;
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - startTimeRef.current) / 1_000;
      const remaining = Math.max(0, config.timeLimit - elapsed);
      setTimeLeft(remaining);
      if (remaining <= 0) finish();
    }, 100);
    return () => window.clearInterval(timer);
  }, [showPattern, config.timeLimit, finish]);

  const center = (index: number) => ({
    x: (index % config.gridSize) * cellSize + cellSize / 2,
    y: Math.floor(index / config.gridSize) * cellSize + cellSize / 2,
  });

  const addNode = (index: number) => {
    if (showPattern || completedRef.current || patternRef.current.includes(index)) return;
    const next = [...patternRef.current, index];
    patternRef.current = next;
    setUserPattern(next);
    setStatus(next.length >= config.requiredLength ? 'Route ready. Submit to test the lock.' : `${next.length} of ${config.requiredLength} nodes connected.`);
    haptics.selection();
    gameAudio.play('click');
    gameAudio.play('tick');
  };

  const closestNode = (clientX: number, clientY: number) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return -1;
    const x = ((clientX - rect.left) / rect.width) * VIEW_SIZE;
    const y = ((clientY - rect.top) / rect.height) * VIEW_SIZE;
    const column = Math.floor(x / cellSize);
    const row = Math.floor(y / cellSize);
    if (column < 0 || column >= config.gridSize || row < 0 || row >= config.gridSize) return -1;
    const index = row * config.gridSize + column;
    const point = center(index);
    return Math.hypot(x - point.x, y - point.y) <= cellSize * .43 ? index : -1;
  };

  const pathFor = (points: number[]) => points.map((point, index) => {
    const position = center(point);
    return `${index === 0 ? 'M' : 'L'} ${position.x} ${position.y}`;
  }).join(' ');

  const resetAttempt = () => {
    patternRef.current = [];
    setUserPattern([]);
    setStatus('Route cleared. Start again at the first node.');
    setStatusTone('neutral');
  };

  return (
    <MiniGameChrome
      name="Pattern Lock"
      objective={`Repeat ${config.requiredLength} nodes in order`}
      timeLeft={showPattern ? config.timeLimit : timeLeft}
      progress={{ current: userPattern.length, total: config.requiredLength, label: 'Nodes' }}
      status={status}
      statusTone={statusTone}
      controls={<>
        <button className="btn-secondary" onClick={resetAttempt} disabled={showPattern || userPattern.length === 0}><RotateCcw size={18} /><span>Clear route</span></button>
        <button className="btn-neon" onClick={finish} disabled={showPattern || userPattern.length !== config.requiredLength}>Submit</button>
      </>}
    >
      <div
        ref={boardRef}
        className={`pattern-board ${showPattern ? 'pattern-board--memorize' : ''}`}
        onKeyDown={(event) => { if (event.key === 'Escape') resetAttempt(); }}
      >
        <div
          ref={gridRef}
          className="pattern-board__grid"
          onPointerDown={(event) => { setIsDrawing(true); addNode(closestNode(event.clientX, event.clientY)); event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={(event) => { if (isDrawing) addNode(closestNode(event.clientX, event.clientY)); }}
          onPointerUp={() => setIsDrawing(false)}
        >
          <svg viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`} preserveAspectRatio="none" aria-hidden="true">
            <motion.path d={pathFor(showPattern ? config.pattern : userPattern)} fill="none" stroke={showPattern ? '#E2B354' : '#F5CF7B'} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" initial={reducedMotion ? undefined : { pathLength: 0 }} animate={{ pathLength: 1 }} />
          </svg>
          {Array.from({ length: config.gridSize * config.gridSize }, (_, index) => {
            const position = center(index);
            const shownIndex = showPattern ? config.pattern.indexOf(index) : userPattern.indexOf(index);
            const active = shownIndex >= 0;
            return (
              <button
                key={index}
                type="button"
                className={`pattern-node ${active ? 'active' : ''}`}
                style={{ left: `${position.x / VIEW_SIZE * 100}%`, top: `${position.y / VIEW_SIZE * 100}%` }}
                onClick={(event) => { event.stopPropagation(); addNode(index); }}
                disabled={showPattern}
                aria-label={`Pattern node ${index + 1}${active ? `, route position ${shownIndex + 1}` : ''}`}
              >
                <span>{active ? shownIndex + 1 : ''}</span>
              </button>
            );
          })}
        </div>
      </div>
    </MiniGameChrome>
  );
};
