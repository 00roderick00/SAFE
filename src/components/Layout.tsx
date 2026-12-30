import { ReactNode, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Vault,
  Crosshair,
  Shield,
  Gamepad2,
  History,
  Lock,
} from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import { useSession } from '../services/useSession';
import { useDefenseWatch } from '../services/useDefenseWatch';
import { UnderAttackAlert } from './UnderAttackAlert';
import { LockedSurfaceSheet } from './LockedSurface';
import { isDemoMode } from '../services/demoMode';
import { resetDemoSession } from '../services/demoBackend';
import { resetLocalState } from '../services/localState';
import {
  getUnlockTier,
  isSurfaceUnlocked,
  requirementFor,
  TIER_UNLOCKS,
  type GatedSurface,
  type UnlockTier,
} from '../game/progression';
interface LayoutProps {
  children: ReactNode;
}

const navItems: { path: string; icon: typeof Vault; label: string; surface?: GatedSurface }[] = [
  { path: '/', icon: Vault, label: 'Safe' },
  { path: '/security', icon: Shield, label: 'Security', surface: 'security' },
  { path: '/heist', icon: Crosshair, label: 'Heist' },
  { path: '/custom-games', icon: Gamepad2, label: 'Create', surface: 'create' },
  { path: '/history', icon: History, label: 'History', surface: 'history' },
];

const UnlockAnnouncement = ({ fromTier, toTier, onDismiss }: { fromTier: number; toTier: UnlockTier; onDismiss: () => void }) => {
  const crossed = ([1, 2, 3] as const).filter((t) => t > fromTier && t <= toTier);
  if (crossed.length === 0) return null;
  return (
    <div
      className="unlock-announce-backdrop"
      role="dialog"
      aria-label="New features unlocked"
      onClick={onDismiss}
    >
      <div className="unlock-announce max-w-sm w-full p-6 text-center rounded-xl border border-primary/40 bg-background shadow-2xl">
        {crossed.map((t) => (
          <div key={t} className="mb-4 last:mb-0">
            <p className="ds-title">{TIER_UNLOCKS[t].title}</p>
            <p className="ds-caption">{TIER_UNLOCKS[t].details}</p>
          </div>
        ))}
        <button className="btn-neon mt-4 w-full" onClick={onDismiss}>
          Continue
        </button>
      </div>
    </div>
  );
};

export const Layout = ({ children }: LayoutProps) => {
  const location = useLocation();
  const completedHeists = usePlayerStore((s) => s.completedHeists);
  const successfulHeists = usePlayerStore((s) => s.successfulHeists);
  const lastAnnouncedTier = usePlayerStore((s) => s.lastAnnouncedTier);
  const markTierAnnounced = usePlayerStore((s) => s.markTierAnnounced);
  const tier = getUnlockTier({ completedHeists, successfulHeists });
  const [lockedSheet, setLockedSheet] = useState<GatedSurface | null>(null);
  const demo = isDemoMode();
  const items = demo ? navItems.filter((item) => item.path !== '/custom-games') : navItems;

  const session = useSession();
  const { inFlight } = useDefenseWatch(session ?? null);

  const hideNav = location.pathname.startsWith('/attack') || location.pathname.startsWith('/duel');

  return (
    <div className="app-shell bg-background">
      {demo && (
        <div className="demo-badge-bar">
          <span className="demo-badge">Practice vault</span>
          <button
            type="button"
            className="demo-reset"
            onClick={() => {
              resetDemoSession();
              resetLocalState();
              window.location.reload();
            }}
          >
            Reset
          </button>
        </div>
      )}
      <main className="app-main" id="main-content">
        <div className="app-canvas">{children}</div>
      </main>

      <AnimatePresence>
        {lockedSheet && (
          <LockedSurfaceSheet surface={lockedSheet} onClose={() => setLockedSheet(null)} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {tier > lastAnnouncedTier && (
          <UnlockAnnouncement
            fromTier={lastAnnouncedTier}
            toTier={tier}
            onDismiss={() => markTierAnnounced(tier)}
          />
        )}
      </AnimatePresence>

      {!hideNav && <UnderAttackAlert attacks={inFlight} />}

      {!hideNav && (
        <nav className="app-nav" aria-label="Primary navigation">
          <div className={`app-nav__inner ${items.length === 5 ? 'is-five' : ''}`}>
            {items.map((item) => {
              const isActive = location.pathname === item.path;
              const Icon = item.icon;

              if (item.surface && !isSurfaceUnlocked(item.surface, tier)) {
                const surface = item.surface;
                return (
                  <button
                    key={item.path}
                    type="button"
                    className="app-nav__item app-nav__item--locked"
                    aria-haspopup="dialog"
                    aria-label={`${item.label} — locked. ${requirementFor(surface)}. Tap to see how to unlock.`}
                    onClick={() => setLockedSheet(surface)}
                  >
                    <div className="flex flex-col items-center justify-center text-text-dim">
                      <span className="relative">
                        <Icon size={22} aria-hidden="true" />
                        <Lock size={11} aria-hidden="true" className="absolute -right-1.5 -bottom-0.5" />
                      </span>
                      <span className="text-xs mt-1 font-medium">{item.label}</span>
                    </div>
                  </button>
                );
              }

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  aria-label={item.label}
                  className="app-nav__item"
                >
                  <motion.div
                    className={`
                      flex flex-col items-center justify-center
                      ${isActive ? 'text-primary' : 'text-text-dim'}
                    `}
                    whileTap={{ scale: 0.9 }}
                  >
                    <Icon
                      size={22}
                      aria-hidden="true"
                    />
                    <span className="text-xs mt-1 font-medium">
                      {item.label}
                    </span>
                    {isActive && (
                      <motion.div
                        className="app-nav__indicator"
                        layoutId="nav-indicator"
                        transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                      />
                    )}
                  </motion.div>
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export const PageHeader = ({ title, subtitle, action }: PageHeaderProps) => {
  return (
    <header className="ds-header">
      <div>
        <h1>{title}</h1>
        {subtitle && (
          <p className="ds-caption">{subtitle}</p>
        )}
      </div>
      {action && <div>{action}</div>}
    </header>
  );
};
