import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { useHydrateFromServer } from './services/useHydrateFromServer';
import { useSession } from './services/useSession';
import { usePlayerStore } from './store/playerStore';
import { StarterVaultScreen } from './screens/StarterVaultScreen';
import { FitLockScreen } from './screens/FitLockScreen';
import { getFirstSession } from './services/firstSession';
import { startDemoSession, demoSessionActive as demoActive } from './services/demoBackend';
import { supabase, isSupabaseConfigured } from './services/supabaseClient';
import { LockedSurfaceScreen } from './components/LockedSurface';
import { useSurfaceUnlocked } from './store/useUnlockTier';
import type { GatedSurface } from './game/progression';
import { isDemoMode } from './services/demoMode';
import { trackReturnVisit } from './services/analytics';
import { acceptInvite } from './services/friends';
import { gameAudio } from './utils/gameFeedback';

const HomeScreen = lazy(() => import('./screens/HomeScreen').then((module) => ({ default: module.HomeScreen })));
const SecurityScreen = lazy(() => import('./screens/SecurityScreen').then((module) => ({ default: module.SecurityScreen })));
const GamePickerScreen = lazy(() => import('./screens/GamePickerScreen').then((module) => ({ default: module.GamePickerScreen })));
const HeistScreen = lazy(() => import('./screens/HeistScreen').then((module) => ({ default: module.HeistScreen })));
const AttackScreen = lazy(() => import('./screens/AttackScreen').then((module) => ({ default: module.AttackScreen })));
const HistoryScreen = lazy(() => import('./screens/HistoryScreen').then((module) => ({ default: module.HistoryScreen })));
const CustomGameScreen = lazy(() => import('./screens/CustomGameScreen').then((module) => ({ default: module.CustomGameScreen })));
const MarketplaceScreen = lazy(() => import('./screens/MarketplaceScreen').then((module) => ({ default: module.MarketplaceScreen })));
const LeaderboardScreen = lazy(() => import('./screens/LeaderboardScreen').then((module) => ({ default: module.LeaderboardScreen })));
const ProfileScreen = lazy(() => import('./screens/ProfileScreen').then((module) => ({ default: module.ProfileScreen })));
const UpgradeScreen = lazy(() => import('./screens/UpgradeScreen').then((module) => ({ default: module.UpgradeScreen })));
const WorkshopScreen = lazy(() => import('./screens/WorkshopScreen').then((module) => ({ default: module.WorkshopScreen })));
const FriendsScreen = lazy(() => import('./screens/FriendsScreen').then((module) => ({ default: module.FriendsScreen })));
const DuelScreen = lazy(() => import('./screens/DuelScreen').then((module) => ({ default: module.DuelScreen })));

const RouteFallback = () => <div className="route-loading" role="status"><span />Loading…</div>;

/** Read first-session state on each visit so a finished starter raid opens Home. */
const HomeRoute = ({ visualQa }: { visualQa: boolean }) => {
  const first = getFirstSession();
  return first.starterDone || visualQa ? <Layout><HomeScreen /></Layout> : <StarterVaultScreen />;
};

/**
 * Route-level progressive disclosure (§3). Hiding a nav item is not
 * gating: a tier-0 player who deep-links /security (bookmark, shared
 * link, back button) would otherwise land on the full screen. Renders
 * the locked explainer instead, so the route stays reachable and
 * self-explanatory rather than 404-ing or silently bouncing.
 *
 * PRESENTATION ONLY — no server capability consults the tier, and a
 * determined API caller can still hit every endpoint. The security
 * model never depends on the UI hiding things.
 */
const RequireTier = ({ surface, children }: { surface: GatedSurface; children: React.ReactNode }) => {
  const unlocked = useSurfaceUnlocked(surface);
  if (!unlocked) return <LockedSurfaceScreen surface={surface} />;
  return <>{children}</>;
};

function App() {
  const { onboardingCompleted, completeOnboarding } = usePlayerStore();
  const session = useSession();
  useHydrateFromServer(session ?? null);
  // Development-only route access supports responsive visual QA without weakening
  // the production authentication boundary or requiring test credentials.
  const visualQa = import.meta.env.DEV
    && new URLSearchParams(window.location.search).get('visualQa') === '1';
  const demo = isDemoMode();
  useEffect(() => { trackReturnVisit(); }, []);
  useEffect(() => {
    const unlock = () => { if (gameAudio.isEnabled()) gameAudio.play('ready'); };
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('invite');
    if (code) acceptInvite(code);
  }, []);
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      (window as Window & { safeInstallPrompt?: Event }).safeInstallPrompt = event;
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);
  useEffect(() => {
    if (!onboardingCompleted) completeOnboarding();
    if (demo && !demoActive()) {
      startDemoSession('You');
    }
  }, [demo, onboardingCompleted, completeOnboarding]);
  useEffect(() => {
    if (demo || visualQa || session) return;
    if (!isSupabaseConfigured()) return;
    void supabase.auth.signInAnonymously();
  }, [demo, visualQa, session]);
  if (!demo && !visualQa && session === undefined) return <RouteFallback />;
  if (!demo && !visualQa && isSupabaseConfigured() && session === null) return <RouteFallback />;
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/attack" element={<AttackScreen />} />
          <Route path="/duel" element={<DuelScreen />} />
          <Route path="/fit-lock" element={<FitLockScreen />} />
          <Route path="/start" element={<StarterVaultScreen />} />
          <Route path="/security/pick/:slotIndex" element={<Layout><RequireTier surface="security"><GamePickerScreen /></RequireTier></Layout>} />
          <Route path="/custom-games" element={demo ? <Layout><HomeScreen /></Layout> : <RequireTier surface="create"><CustomGameScreen /></RequireTier>} />
          <Route path="/marketplace" element={demo ? <Layout><HomeScreen /></Layout> : <RequireTier surface="marketplace"><MarketplaceScreen /></RequireTier>} />
          <Route path="/leaderboard" element={<Layout><LeaderboardScreen /></Layout>} />
          <Route path="/profile" element={<Layout><ProfileScreen /></Layout>} />
          <Route path="/upgrade" element={<Layout><UpgradeScreen /></Layout>} />
          <Route path="/workshop" element={demo ? <Layout><HomeScreen /></Layout> : <Layout><WorkshopScreen /></Layout>} />
          <Route path="/friends" element={<Layout><FriendsScreen /></Layout>} />
          <Route path="/" element={<HomeRoute visualQa={visualQa} />} />
          <Route path="*" element={<Layout><Routes><Route path="/" element={<HomeScreen />} /><Route path="/security" element={<RequireTier surface="security"><SecurityScreen /></RequireTier>} /><Route path="/insurance" element={<LockedSurfaceScreen surface="insurance" />} /><Route path="/heist" element={<HeistScreen />} /><Route path="/history" element={<RequireTier surface="history"><HistoryScreen /></RequireTier>} /></Routes></Layout>} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
