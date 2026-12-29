import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { awardBlueprint, draftLock, getWorkshop, publishLock } from '../services/workshopStore';
import { workshopSolution } from '../game/lockWorkshop';
import type { VerifiableLockType } from '../game/lockSolutions';

export const WorkshopScreen = () => {
  const navigate = useNavigate();
  const [state, setState] = useState(getWorkshop);
  const [type, setType] = useState<VerifiableLockType>(state.blueprints[0] ?? 'keypad');
  const [name, setName] = useState('My lock');
  const [answer, setAnswer] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const refresh = () => setState(getWorkshop());

  return (
    <div className="log-screen">
      <header className="tactical-header">
        <button className="icon-button" onClick={() => navigate('/security')} aria-label="Back to security"><ArrowLeft size={21} /></button>
        <div><p className="eyebrow">LOCK WORKSHOP</p><h1>Blueprints</h1></div>
      </header>
      <main className="px-4 py-6 space-y-4">
        <p>Earned blueprints: {state.blueprints.join(', ')}. A lock goes live only after you solve it. The solution is checked before publish. No photo locks.</p>
        <div className="card-clean p-4 space-y-3">
          <select className="w-full rounded-xl bg-surface-light px-4 py-3 text-text" value={type} onChange={(event) => setType(event.target.value as VerifiableLockType)}>
            {state.blueprints.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <input className="w-full rounded-xl bg-surface-light px-4 py-3 text-text" value={name} onChange={(event) => setName(event.target.value)} aria-label="Lock name" />
          <button className="btn-secondary" onClick={() => { draftLock(type, name, 0.25); refresh(); }}>Save draft</button>
        </div>
        {state.locks.map((lock) => (
          <div key={lock.id} className="card-clean p-4 space-y-2">
            <strong>{lock.name}</strong>
            <span>{lock.type} · {lock.live ? 'Live' : 'Draft'} · rank {lock.rank} · held {lock.holds}/{lock.raids}</span>
            {!lock.live && (
              <>
                <p>Solve it to publish. For this demo check, the expected answer is shown only after you ask.</p>
                <button className="text-button" onClick={() => setMessage(`Practice answer: ${workshopSolution(lock).join('')}`)}>Show practice answer</button>
                <input className="w-full rounded-xl bg-surface-light px-4 py-3 text-text" value={answer} onChange={(event) => setAnswer(event.target.value)} aria-label={`Solution for ${lock.name}`} placeholder="Enter the solution" />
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
        {message && <p>{message}</p>}
        <button className="text-button" onClick={() => { awardBlueprint('colorcode'); refresh(); }}>Claim a cracked Color Code blueprint</button>
      </main>
    </div>
  );
};
