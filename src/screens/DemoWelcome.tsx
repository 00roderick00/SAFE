import { useState } from 'react';
import { Lock, Play } from 'lucide-react';
import { startDemoSession } from '../services/demoBackend';
import { ECONOMY } from '../game/constants';
import { track } from '../services/analytics';

export const DemoWelcome = ({ onStart }: { onStart: () => void }) => {
  const [handle, setHandle] = useState('Roderick');

  const play = () => {
    startDemoSession(handle);
    track('demo_started');
    onStart();
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm text-center">
        <div className="w-16 h-16 rounded-2xl bg-primary/20 flex items-center justify-center mb-4 mx-auto">
          <Lock size={28} className="text-primary" />
        </div>
        <p className="eyebrow">DEMO MODE</p>
        <h1 className="font-display text-3xl font-bold text-text mt-1">SAFE</h1>
        <p className="text-sm text-text-dim mt-2">
          Play the full raid loop on this device. No account, no live server.
          You start with {ECONOMY.startingBalance.toLocaleString()} tokens and {ECONOMY.startingValuables.toLocaleString()} valuables.
        </p>
        <label className="block text-left text-xs uppercase tracking-wide text-text-dim mt-6 mb-2" htmlFor="demo-handle">
          Callsign
        </label>
        <input
          id="demo-handle"
          value={handle}
          onChange={(event) => setHandle(event.target.value)}
          maxLength={20}
          className="w-full rounded-xl bg-surface-light px-4 py-3 text-text placeholder-text-dim focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
        <button className="btn-neon w-full mt-4 flex items-center justify-center gap-2" onClick={play}>
          <Play size={18} /> Play demo
        </button>
      </div>
    </div>
  );
};
