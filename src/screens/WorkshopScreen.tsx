import { useState } from 'react';
import { ScreenHeader } from '../components/ui/Screen';
import { awardBlueprint, draftLock, getWorkshop, publishLock } from '../services/workshopStore';
import { workshopSolution } from '../game/lockWorkshop';
import type { VerifiableLockType } from '../game/lockSolutions';

export const WorkshopScreen = () => {
  const [state, setState] = useState(getWorkshop);
  const [type, setType] = useState<VerifiableLockType>(state.blueprints[0] ?? 'keypad');
  const [name, setName] = useState('My lock');
  const [answer, setAnswer] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const refresh = () => setState(getWorkshop());
  const labels: Record<string, string> = { keypad: 'Keypad', pattern: 'Pattern', combination: 'Combination', colorcode: 'Color Code', safedial: 'Safe Dial' };

  return (
    <div className="log-screen ds-screen">
      <ScreenHeader title="Workshop" backTo="/security" backLabel="Back to security" />
      <div className="ds-hero">
        <h2>Blueprints</h2>
        <p className="ds-caption">{state.blueprints.map((item) => labels[item] ?? item).join(' · ')}</p>
      </div>
      <div className="ds-stack">
        <div className="ds-card card-clean ds-stack" style={{ padding: 16 }}>
          <select value={type} onChange={(event) => setType(event.target.value as VerifiableLockType)} aria-label="Blueprint">
            {state.blueprints.map((item) => <option key={item} value={item}>{labels[item] ?? item}</option>)}
          </select>
          <input type="text" value={name} onChange={(event) => setName(event.target.value)} aria-label="Lock name" />
          <button className="btn-neon" onClick={() => { draftLock(type, name, 0.25); refresh(); }}>Save draft</button>
        </div>
        {state.locks.map((lock) => (
          <div key={lock.id} className="ds-card card-clean" style={{ padding: 16, display: 'grid', gap: 8 }}>
            <strong>{lock.name}</strong>
            <span className="ds-caption">{labels[lock.type] ?? lock.type} · {lock.live ? 'Live' : 'Draft'}</span>
            {!lock.live && (
              <>
                <button className="text-button" onClick={() => setMessage(`Practice answer: ${workshopSolution(lock).join('')}`)}>Show practice answer</button>
                <input value={answer} onChange={(event) => setAnswer(event.target.value)} aria-label={`Solution for ${lock.name}`} placeholder="Enter the solution" />
                <button className="btn-neon" onClick={() => {
                  try {
                    publishLock(lock.id, answer, 4000);
                    setMessage('Lock is live.');
                    refresh();
                  } catch (error) {
                    const reason = error instanceof Error ? error.message : 'Publish failed';
                    setMessage(reason === 'creator_solution_mismatch' ? 'That solution is wrong. The lock stays a draft.' : reason === 'below_solve_floor' ? 'That solve was too fast to count.' : reason);
                  }
                }}>Publish lock</button>
              </>
            )}
          </div>
        ))}
        {message && <p className="ds-caption">{message}</p>}
        <button className="btn-secondary" onClick={() => { awardBlueprint('colorcode'); refresh(); }}>Claim Color Code blueprint</button>
      </div>
    </div>
  );
};
