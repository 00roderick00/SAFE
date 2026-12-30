import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Delete } from 'lucide-react';
import { MiniGameProps } from '../../types';
import { deriveLockSolution } from '../../game/lockSolutions';
import { api } from '../../services/api';
import { gameAudio } from '../../utils/gameFeedback';
import { haptics } from '../../utils/haptics';
import { MiniGameChrome } from './MiniGameChrome';

export const Keypad = ({ difficulty, seed, challenge, attackId, moduleIndex, peerCheck, onComplete }: MiniGameProps) => {
  const sequence = useMemo(() => seed ? deriveLockSolution('keypad', seed, difficulty).join('') : '', [seed, difficulty]);
  const codeLength = challenge?.length ?? sequence.length;
  const worn = useMemo(() => new Set(challenge?.worn ?? sequence.split('')), [challenge, sequence]);
  const timeLimit = difficulty < 0.35 ? 32 : Math.round(34 - 10 * difficulty);
  const [userInput, setUserInput] = useState('');
  const inputRef = useRef('');
  const triesRef = useRef(2);
  const [tries, setTries] = useState(2);
  const [timeLeft, setTimeLeft] = useState(timeLimit);
  const [started] = useState(() => Date.now());
  const [note, setNote] = useState('Worn keys are the digits.');
  const [statusTone, setStatusTone] = useState<'neutral' | 'warning' | 'success' | 'failure'>('neutral');
  const completedRef = useRef(false);

  const finish = useCallback((input: string, passed: boolean) => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete({
      moduleId: 'keypad',
      moduleType: 'keypad',
      score: passed ? 1 : 0,
      passed,
      timeSpent: Date.now() - started,
      answer: input,
    });
  }, [onComplete, started]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTimeLeft((time) => {
        if (time <= 1) {
          window.setTimeout(() => finish(inputRef.current, false), 0);
          return 0;
        }
        return time - 1;
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [finish]);

  const press = (key: string) => {
    if (triesRef.current <= 0 || completedRef.current) return;
    if (inputRef.current.length >= codeLength) return;
    gameAudio.play('click');
    haptics.selection();
    const next = inputRef.current + key;
    inputRef.current = next;
    setUserInput(next);
  };

  const undo = () => {
    if (completedRef.current || inputRef.current.length === 0) return;
    inputRef.current = inputRef.current.slice(0, -1);
    setUserInput(inputRef.current);
  };

  const submit = () => {
    const next = inputRef.current;
    if (next.length < codeLength || triesRef.current <= 0 || completedRef.current) return;
    const accept = (passed: boolean) => {
      if (!passed) return false;
      setNote('Code accepted. Keypad bolt released.');
      setStatusTone('success');
      finish(next, true);
      return true;
    };
    if (peerCheck || (!seed && attackId != null && moduleIndex != null)) {
      const pending = peerCheck ? peerCheck.check(next) : api.checkLockAnswer({ attackId: attackId!, moduleIndex: moduleIndex!, answer: next });
      void pending.then((result) => {
        if (accept(result.passed)) return;
        const left = triesRef.current - 1;
        triesRef.current = left;
        setTries(left);
        inputRef.current = '';
        setUserInput('');
        setNote(left > 0 ? 'Wrong order. One try left.' : 'The code held.');
        setStatusTone(left > 0 ? 'warning' : 'failure');
        if (left <= 0) finish(next, false);
      });
      return;
    }
    if (next === sequence) {
      setNote('Code accepted. Keypad bolt released.');
      setStatusTone('success');
      finish(next, true);
      return;
    }
    const left = triesRef.current - 1;
    triesRef.current = left;
    setTries(left);
    inputRef.current = '';
    setUserInput('');
    setNote(left > 0 ? 'Wrong order. One try left.' : 'The code held.');
    setStatusTone(left > 0 ? 'warning' : 'failure');
    if (left <= 0) finish(next, false);
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

  return (
    <MiniGameChrome
      name="Keypad"
      objective="Work out the worn-key order"
      timeLeft={timeLeft}
      progress={{ current: userInput.length, total: codeLength, label: 'Digits' }}
      status={`${note} ${tries} ${tries === 1 ? 'try' : 'tries'} left.`}
      statusTone={statusTone}
      controls={<>
        <button className="btn-secondary" onClick={undo} disabled={userInput.length === 0}>Undo</button>
        <button className="btn-neon" onClick={submit} disabled={userInput.length !== codeLength}>Check code</button>
      </>}
    >
      <div className="keypad-game">
        <div className="keypad-game__slots">
          {Array.from({ length: codeLength }).map((_, i) => (
            <div key={i} className="keypad-slot">
              {userInput[i] || '·'}
            </div>
          ))}
        </div>
        <div className="keypad-game__keys">
          {keys.slice(0, 9).map((key) => (
            <motion.button
              key={key}
              onClick={() => press(key)}
              className={worn.has(key) ? 'is-worn' : ''}
              whileTap={{ scale: 0.95 }}
              aria-label={worn.has(key) ? `Worn key ${key}` : `Key ${key}`}
            >
              {key}
            </motion.button>
          ))}
          <div />
          <motion.button onClick={() => press('0')} className={worn.has('0') ? 'is-worn' : ''} aria-label={worn.has('0') ? 'Worn key 0' : 'Key 0'}>0</motion.button>
          <motion.button onClick={undo} aria-label="Delete">
            <Delete size={24} />
          </motion.button>
        </div>
      </div>
    </MiniGameChrome>
  );
};
