import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { MiniGameResult, type MiniGameProps } from '../../types';
import { deriveLockSolution } from '../../game/lockSolutions';
import { api } from '../../services/api';
import { MiniGameChrome } from './MiniGameChrome';

interface ColorCodeLockProps {
  difficulty: number;
  seed?: string;
  onComplete: (result: MiniGameResult) => void;
}

const COLORS = [
  { name: 'Red', hex: '#ff4444', shape: '●' },
  { name: 'Orange', hex: '#ff8800', shape: '▲' },
  { name: 'Yellow', hex: '#ffcc00', shape: '■' },
  { name: 'Green', hex: '#00d67a', shape: '◆' },
  { name: 'Blue', hex: '#00ccff', shape: '✚' },
  { name: 'Purple', hex: '#a855f7', shape: '★' },
];

export const ColorCodeLock = ({ difficulty, seed, challenge, attackId, moduleIndex, peerCheck, onComplete }: ColorCodeLockProps & { challenge?: { length?: number }; attackId?: string; moduleIndex?: number; peerCheck?: MiniGameProps['peerCheck'] }) => {
  // Demo and practice still derive the secret locally. A live raid only
  // receives the code length and asks the server to score each guess.
  const code = useMemo(() => seed ? deriveLockSolution('colorcode', seed, difficulty) : [], [seed, difficulty]);
  const codeLength = challenge?.length ?? code.length;
  const [guess, setGuess] = useState<number[]>([]);
  const [, setFeedback] = useState<Array<'correct' | 'wrong-position' | 'wrong'>>([]);
  const [attempts, setAttempts] = useState<Array<{ guess: number[]; feedback: Array<'correct' | 'wrong-position' | 'wrong'> }>>([]);
  const [won, setWon] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [timeLeft, setTimeLeft] = useState(35);
  const startTime = useRef<number>(0);
  useEffect(() => { startTime.current = Date.now(); }, []);

  const maxAttempts = Math.floor(8 - difficulty * 2);

  const handleGameEnd = useCallback((success: boolean, answer: number[] = []) => {
    if (gameOver) return;
    setGameOver(true);
    setWon(success);
    const timeSpent = Date.now() - startTime.current;
    onComplete({
      moduleId: 'colorcode',
      moduleType: 'colorcode',
      score: success ? 1 : attempts.length / maxAttempts,
      passed: success,
      timeSpent,
      // The player's cracked code — server-verified against the
      // seed-derived secret (client score is not trusted).
      answer,
    });
  }, [gameOver, attempts.length, maxAttempts, onComplete]);

  // Timer
  useEffect(() => {
    if (gameOver) return;
    const timer = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          handleGameEnd(false);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [gameOver, handleGameEnd]);

  const addColor = (colorIndex: number) => {
    if (gameOver || guess.length >= codeLength) return;
    setGuess([...guess, colorIndex]);
  };

  const removeLastColor = () => {
    if (gameOver || guess.length === 0) return;
    setGuess(guess.slice(0, -1));
  };

  const submitGuess = () => {
    if (gameOver || guess.length !== codeLength) return;
    if (peerCheck || (!seed && attackId != null && moduleIndex != null)) {
      const pending = peerCheck ? peerCheck.check(guess) : api.checkLockAnswer({ attackId: attackId!, moduleIndex: moduleIndex!, answer: guess });
      void pending.then((result) => {
        const newFeedback = (result.feedback ?? []) as Array<'correct' | 'wrong-position' | 'wrong'>;
        setFeedback(newFeedback);
        if (result.passed) {
          handleGameEnd(true, [...guess]);
          return;
        }
        const newAttempts = [...attempts, { guess: [...guess], feedback: newFeedback }];
        setAttempts(newAttempts);
        if (newAttempts.length >= maxAttempts) handleGameEnd(false, [...guess]);
        setGuess([]);
        setFeedback([]);
      });
      return;
    }

    // Calculate feedback
    const newFeedback: Array<'correct' | 'wrong-position' | 'wrong'> = [];
    const codeUsed = new Array(codeLength).fill(false);
    const guessUsed = new Array(codeLength).fill(false);

    // First pass: find exact matches
    for (let i = 0; i < codeLength; i++) {
      if (guess[i] === code[i]) {
        newFeedback[i] = 'correct';
        codeUsed[i] = true;
        guessUsed[i] = true;
      }
    }

    // Second pass: find wrong position
    for (let i = 0; i < codeLength; i++) {
      if (guessUsed[i]) continue;

      let found = false;
      for (let j = 0; j < codeLength; j++) {
        if (!codeUsed[j] && guess[i] === code[j]) {
          newFeedback[i] = 'wrong-position';
          codeUsed[j] = true;
          found = true;
          break;
        }
      }

      if (!found) {
        newFeedback[i] = 'wrong';
      }
    }

    setFeedback(newFeedback);

    // Check if won — submit the cracked code as the answer.
    if (newFeedback.every(f => f === 'correct')) {
      handleGameEnd(true, [...guess]);
      return;
    }

    // Record attempt
    const newAttempts = [...attempts, { guess: [...guess], feedback: newFeedback }];
    setAttempts(newAttempts);

    if (newAttempts.length >= maxAttempts) {
      handleGameEnd(false, [...guess]);
    }

    // Reset for next guess
    setGuess([]);
    setFeedback([]);
  };

  const status = gameOver
    ? (won ? 'Code accepted. Color bolt released.' : 'Code held. Color bolt stayed locked.')
    : 'Green: right slot. Yellow: right color, wrong slot.';

  return (
    <MiniGameChrome
      name="Color Code"
      objective="Match the hidden colors"
      timeLeft={timeLeft}
      progress={{ current: attempts.length, total: maxAttempts, label: 'Guesses' }}
      status={status}
      statusTone={gameOver ? (won ? 'success' : 'failure') : 'neutral'}
      controls={<>
        <button className="btn-secondary" onClick={removeLastColor} disabled={guess.length === 0 || gameOver}>Undo</button>
        <button className="btn-neon" onClick={submitGuess} disabled={guess.length !== codeLength || gameOver}>Submit</button>
      </>}
    >
      <div className="color-code-game">
        <div className="color-code-game__history" aria-label="Previous guesses">
          {Array.from({ length: maxAttempts }).map((_, idx) => {
            const attempt = attempts[idx];
            return (
              <div key={idx} className={`color-code-game__attempt ${attempt ? '' : 'is-empty'}`}>
                <div className="color-code-game__pegs">
                  {Array.from({ length: codeLength }).map((_, i) => (
                    <i key={i} style={attempt ? { backgroundColor: COLORS[attempt.guess[i]].hex } : undefined} />
                  ))}
                </div>
                <div className="color-code-game__marks">
                  {Array.from({ length: codeLength }).map((_, i) => {
                    const fb = attempt?.feedback[i];
                    return <b key={i} className={fb === 'correct' ? 'is-hit' : fb === 'wrong-position' ? 'is-near' : ''} />;
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="color-code-game__guess">
          {Array.from({ length: codeLength }).map((_, i) => (
            <span
              key={i}
              className={guess[i] !== undefined ? 'is-filled' : ''}
              style={{ backgroundColor: guess[i] !== undefined ? COLORS[guess[i]].hex : undefined }}
            >{guess[i] !== undefined ? COLORS[guess[i]].shape : ''}</span>
          ))}
        </div>

        <div className="color-code-game__palette">
          {COLORS.map((color, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => addColor(idx)}
              disabled={gameOver}
              style={{ backgroundColor: color.hex }}
              aria-label={`${color.name} ${color.shape}`}
            >{color.shape}</button>
          ))}
        </div>
      </div>
    </MiniGameChrome>
  );
};
