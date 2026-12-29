// Provider-agnostic event layer. Events stay on this device (and, in
// real mode, in the player's own analytics_events rows). No third-party
// account and no network call to an outside analytics vendor.

import { isDemoMode } from './demoMode';
import { supabase, isSupabaseConfigured } from './supabaseClient';

export type AnalyticsEvent =
  | 'onboarding_step'
  | 'demo_started'
  | 'first_raid_started'
  | 'first_raid_won'
  | 'first_defence_held'
  | 'raid_started'
  | 'raid_settled'
  | 'day1_return'
  | 'day7_return';

export interface AnalyticsRecord {
  event: AnalyticsEvent;
  at: string;
  props?: Record<string, string | number | boolean | null>;
}

const STORAGE_KEY = 'safe-analytics-v1';
const FIRST_SEEN_KEY = 'safe-first-seen-v1';

function readLog(): AnalyticsRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) as AnalyticsRecord[] : [];
  } catch {
    return [];
  }
}

export function getAnalyticsLog(): AnalyticsRecord[] {
  return readLog();
}

export function track(event: AnalyticsEvent, props?: AnalyticsRecord['props']): void {
  const record: AnalyticsRecord = { event, at: new Date().toISOString(), props };
  const next = [...readLog(), record].slice(-200);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable; the in-memory call still happened.
  }
  if (!isDemoMode() && isSupabaseConfigured()) {
    void supabase.auth.getUser().then(({ data }) => {
      if (!data.user?.id) return;
      return supabase.from('analytics_events').insert({
        user_id: data.user.id,
        event,
        props: props ?? {},
      });
    }).catch(() => undefined);
  }
}

/** Record day-1 and day-7 returns from the first time this device saw the player. */
export function trackReturnVisit(nowMs = Date.now()): void {
  let first = Number(localStorage.getItem(FIRST_SEEN_KEY));
  if (!Number.isFinite(first) || first <= 0) {
    first = nowMs;
    localStorage.setItem(FIRST_SEEN_KEY, String(first));
    return;
  }
  const days = Math.floor((nowMs - first) / 86_400_000);
  const seen = new Set(readLog().map((row) => row.event));
  if (days >= 1 && !seen.has('day1_return')) track('day1_return', { days });
  if (days >= 7 && !seen.has('day7_return')) track('day7_return', { days });
}
