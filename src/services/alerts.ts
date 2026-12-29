import { ECONOMY } from '../game/constants';

export type AlertKind = 'being_raided' | 'revenge_ready' | 'shield_ending';

export interface RaidAlert {
  id: string;
  kind: AlertKind;
  title: string;
  body: string;
  at: string;
  revengeTargetId?: string;
}

const KEY = 'safe-alerts-v1';

function today() {
  return new Date().toISOString().slice(0, 10);
}

function load(): { day: string; sent: number; items: RaidAlert[] } {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { day: string; sent: number; items: RaidAlert[] };
      if (parsed.day === today()) return parsed;
    }
  } catch { /* fresh day */ }
  return { day: today(), sent: 0, items: [] };
}

function save(state: { day: string; sent: number; items: RaidAlert[] }) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function listAlerts(): RaidAlert[] {
  return load().items;
}

export function pushAlert(kind: AlertKind, title: string, body: string, revengeTargetId?: string): RaidAlert | null {
  const state = load();
  if (state.sent >= ECONOMY.daily.maxPushAlerts) return null;
  const alert: RaidAlert = { id: `alert-${Date.now()}`, kind, title, body, at: new Date().toISOString(), revengeTargetId };
  state.sent += 1;
  state.items.unshift(alert);
  save(state);
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
  return alert;
}

export function alertsSentToday(): number {
  return load().sent;
}
