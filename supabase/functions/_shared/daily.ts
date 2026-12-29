// Daily raid tickets and the first-win bonus. Shared by Edge Functions
// and the in-browser demo backend so both modes refill the same way.

import { ECONOMY } from './constants.ts';

export interface TicketState {
  tickets: number;
  updatedAt: string;
}

export function refillTickets(state: TicketState, nowMs = Date.now()): TicketState {
  const cap = ECONOMY.daily.raidTickets;
  const stepMs = ECONOMY.daily.ticketRefillSeconds * 1000;
  const updated = Date.parse(state.updatedAt);
  if (!Number.isFinite(updated) || state.tickets >= cap) {
    return { tickets: Math.min(cap, Math.max(0, state.tickets)), updatedAt: new Date(nowMs).toISOString() };
  }
  const gained = Math.floor(Math.max(0, nowMs - updated) / stepMs);
  if (gained <= 0) return { tickets: Math.max(0, state.tickets), updatedAt: state.updatedAt };
  const tickets = Math.min(cap, state.tickets + gained);
  const consumedMs = gained * stepMs;
  return {
    tickets,
    updatedAt: tickets >= cap ? new Date(nowMs).toISOString() : new Date(updated + consumedMs).toISOString(),
  };
}

export function spendTicket(state: TicketState, nowMs = Date.now()): TicketState | null {
  const filled = refillTickets(state, nowMs);
  if (filled.tickets < 1) return null;
  return { tickets: filled.tickets - 1, updatedAt: filled.updatedAt };
}

export function utcDay(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function firstWinBonusDue(lastBonusDay: string | null | undefined, nowMs = Date.now()): boolean {
  return lastBonusDay !== utcDay(nowMs);
}
