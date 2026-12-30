import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import { resetLocalState } from '../services/localState';
import { supabase } from '../services/supabaseClient';
import { isDemoMode } from '../services/demoMode';
import { ScreenHeader } from '../components/ui/Screen';

export const ProfileScreen = () => {
  const navigate = useNavigate();
  const { username, setUsername, safeBalance, valuables, securityLoadout, successfulHeists } = usePlayerStore();
  const [editing, setEditing] = useState(false);
  const [tempUsername, setTempUsername] = useState('');
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const demo = isDemoMode();

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // Clear local state even if the network call fails.
    }
    resetLocalState();
    setConfirmSignOut(false);
    navigate('/');
  };

  const handleRestartOnboarding = () => {
    usePlayerStore.setState({ onboardingCompleted: false });
    navigate('/');
  };

  return (
    <div className="log-screen profile-screen ds-screen">
      <ScreenHeader title="Profile" backTo="/" backLabel="Back to vault" />
      <div className="ds-hero">
        <div className="profile-mark" aria-hidden="true"><Shield size={22} /></div>
        {editing ? (
          <div className="ds-row">
            <input value={tempUsername} onChange={(e) => setTempUsername(e.target.value)} maxLength={20} aria-label="Callsign" />
            <button className="btn-neon" onClick={() => { if (tempUsername.trim()) setUsername(tempUsername.trim()); setEditing(false); }}>Save</button>
          </div>
        ) : (
          <button className="text-button" onClick={() => { setTempUsername(username); setEditing(true); }} aria-label="Edit callsign">
            <h2>{username || 'You'}</h2>
          </button>
        )}
        <p className="ds-caption">{safeBalance.toLocaleString()} TK</p>
        {demo && <p className="ds-caption">Demo stays on this device. No account needed.</p>}
      </div>
      <div className="ds-stack">
        <section className="ds-metrics profile-metrics" aria-label="Vault summary">
          <div className="ds-card ds-metric"><span>Valuables</span><strong>{valuables.toLocaleString()}</strong></div>
          <div className="ds-card ds-metric"><span>Locks</span><strong>{securityLoadout.modules.length}</strong></div>
          <div className="ds-card ds-metric"><span>Raids won</span><strong>{successfulHeists}</strong></div>
        </section>
        <div className="ds-card card-clean profile-locks">
          <strong>On the vault</strong>
          <div className="vault-lock-row" aria-label="Equipped locks">
            {securityLoadout.modules.map((module) => (
              <span key={module.id}>{module.name}</span>
            ))}
          </div>
        </div>
        {!demo && (
          <>
            <button className="btn-secondary" onClick={() => navigate('/friends')}>Friends</button>
            <button className="btn-secondary" onClick={() => navigate('/leaderboard')}>Leaderboard</button>
            <button className="btn-secondary" onClick={() => navigate('/workshop')}>Lock workshop</button>
            <button className="btn-secondary" onClick={() => setConfirmSignOut(true)}>Sign out</button>
          </>
        )}
        <button className="text-button" onClick={handleRestartOnboarding}>Restart onboarding</button>
      </div>
      <div className="action-bar">
        <button className="btn-neon" onClick={() => navigate('/upgrade')}>Upgrade vault</button>
      </div>
      {confirmSignOut && (
        <div className="locked-sheet-backdrop" role="dialog" aria-label="Confirm sign out" onClick={() => setConfirmSignOut(false)}>
          <div className="locked-sheet" onClick={(event) => event.stopPropagation()}>
            <h2>Sign out of SAFE?</h2>
            <p className="ds-caption">Your vault stays on the server.</p>
            <div className="ds-row">
              <button className="btn-secondary" onClick={() => setConfirmSignOut(false)}>Stay signed in</button>
              <button className="btn-danger" onClick={() => void handleSignOut()}>Sign out</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
