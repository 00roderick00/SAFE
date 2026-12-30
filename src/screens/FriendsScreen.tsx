import { useNavigate } from 'react-router-dom';
import { ScreenHeader } from '../components/ui/Screen';
import { inviteCode, listFriends } from '../services/friends';
import { usePlayerStore } from '../store/playerStore';

export const FriendsScreen = () => {
  const navigate = useNavigate();
  const username = usePlayerStore((s) => s.username) || 'You';
  const friends = listFriends();
  const link = `${window.location.origin}/?invite=${inviteCode(username)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Clipboard can be blocked; the link stays visible.
    }
  };

  return (
    <div className="log-screen ds-screen">
      <ScreenHeader title="Friends" backTo="/" backLabel="Back to vault" />
      <div className="ds-hero">
        <img src="/art/vault-hero.webp" alt="" width={120} height={120} />
        <p className="ds-caption">{friends.length} paired</p>
      </div>
      <div className="ds-stack">
        <div className="ds-card card-clean list-row">
          <div>
            <strong>Invite link</strong>
            <span className="invite-link">{link}</span>
          </div>
        </div>
        {friends.length === 0 ? (
          <>
            <div className="honest-empty"><strong>No friends yet</strong><span>Share the invite link to pair a vault.</span></div>
            <div className="ds-card card-clean friends-help">
              <strong>How pairing works</strong>
              <span>Send the invite link. When they open it, their vault shows up here and you can raid each other.</span>
            </div>
          </>
        ) : friends.map((friend) => (
          <div key={friend.code} className="ds-card card-clean list-row">
            <strong>{friend.handle}</strong>
            <span>{friend.points} pts</span>
          </div>
        ))}
      </div>
      <div className="action-bar">
        <button className="btn-neon" onClick={() => void copy()}>Copy invite link</button>
        {friends.length > 0 && (
          <button className="btn-secondary" onClick={() => navigate('/heist')}>Raid a friend</button>
        )}
      </div>
    </div>
  );
};
