import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Delete } from 'lucide-react';
import { MiniGameProps } from '../../types';
import { deriveLockSolution } from '../../game/lockSolutions';
import { gameAudio } from '../../utils/gameFeedback';
import { haptics } from '../../utils/haptics';

export const Keypad = ({ difficulty, seed, onComplete }: MiniGameProps) => {
  const sequence = useMemo(() => deriveLockSolution('keypad', seed ?? '', difficulty).join(''), [seed, difficulty]);
  const worn = useMemo(() => new Set(sequence.split('')), [sequence]);
  const [userInput, setUserInput] = useState('');
  const inputRef = useRef('');
  const triesRef = useRef(2);
  const [tries, setTries] = useState(2);
  const [started] = useState(() => Date.now());
  const [note, setNote] = useState('Worn keys are in the code. Work out the order.');

  const finish = (input: string, passed: boolean) => {
    onComplete({
      moduleId: 'keypad',
      moduleType: 'keypad',
      score: passed ? 1 : 0,
      passed,
      timeSpent: Date.now() - started,
      answer: input,
    });
  };

  const press = (key: string) => {
    if (triesRef.current <= 0) return;
    gameAudio.play('click');
    haptics.selection();
    const next = inputRef.current + key;
    inputRef.current = next;
    setUserInput(next);
    if (next.length < sequence.length) return;
  };

  const submit = () => {
    const slots = [...document.querySelectorAll('.keypad-slot')].map((node) => node.textContent ?? '').join('');
    const next = slots || inputRef.current;
    if (next.length < sequence.length || triesRef.current <= 0) return;
    if (next === sequence) {
      finish(next, true);
      return;
    }
    const left = triesRef.current - 1;
    triesRef.current = left;
    setTries(left);
    inputRef.current = '';
    setUserInput('');
    setNote(left > 0 ? 'Wrong order. One try left.' : 'The code held.');
    if (left <= 0) finish(next, false);
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

  return (
    <div className="keypad-game">
      <p className="ds-caption">Smudge code · {tries} {tries === 1 ? 'try' : 'tries'} left</p>
      <p className="keypad-game__note">{note}</p>
      <div className="keypad-game__slots">
        {Array.from({ length: sequence.length }).map((_, i) => (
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
        <motion.button onClick={() => { inputRef.current = inputRef.current.slice(0, -1); setUserInput(inputRef.current); }} aria-label="Delete">
          <Delete size={24} />
        </motion.button>
      </div>
      <button className="btn-neon" onClick={submit}>Check code</button>
    </div>
  );
};
