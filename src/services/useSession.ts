import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { isDemoMode, DEMO_PLAYER_ID } from './demoMode';
import { demoSessionActive } from './demoBackend';

let cachedDemoSession: Session | null = null;

const demoSession = (): Session => {
  if (cachedDemoSession) return cachedDemoSession;
  cachedDemoSession = {
    access_token: 'demo',
    refresh_token: 'demo',
    expires_in: 3600,
    token_type: 'bearer',
    user: {
      id: DEMO_PLAYER_ID,
      email: 'demo@local',
      app_metadata: {},
      user_metadata: {},
      aud: 'demo',
      created_at: new Date().toISOString(),
    },
  } as Session;
  return cachedDemoSession;
};

/**
 * React hook that tracks the current Supabase auth session. Returns
 * `undefined` while the initial fetch is in flight (so callers can
 * distinguish "loading" from "signed out"), then `null` for signed
 * out, or a Session object.
 */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [demoTick, setDemoTick] = useState(0);

  useEffect(() => {
    if (!isDemoMode()) return;
    const sync = () => setDemoTick((n) => n + 1);
    window.addEventListener('safe-demo-session', sync);
    return () => window.removeEventListener('safe-demo-session', sync);
  }, []);

  useEffect(() => {
    if (isDemoMode()) return;
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!mounted) return;
      setSession(s ?? null);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  if (isDemoMode()) {
    void demoTick;
    return demoSessionActive() ? demoSession() : null;
  }
  return session;
}
