import { isSupabaseConfigured } from './supabaseClient';

/** Demo mode is the playable offline loop: no Supabase, no magic link. */
export function isDemoMode(): boolean {
  const flag = String(import.meta.env.VITE_DEMO_MODE ?? '').toLowerCase();
  if (flag === '1' || flag === 'true' || flag === 'yes') return true;
  // Vitest runs without Supabase env vars. Keep the existing auth tests
  // on the real gate; demo auto-start is for the playable app.
  if (import.meta.env.MODE === 'test') return false;
  return !isSupabaseConfigured();
}

export const DEMO_PLAYER_ID = 'demo-player';
export const DEMO_STORAGE_KEY = 'safe-demo-backend-v1';
export const DEMO_SESSION_KEY = 'safe-demo-session-v1';
