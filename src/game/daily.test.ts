import { describe, expect, it } from 'vitest';
import { ECONOMY } from './constants';
import { firstWinBonusDue, refillTickets, spendTicket, utcDay } from './daily';

describe('daily raid tickets', () => {
  it('starts a raid only when a ticket remains', () => {
    const start = { tickets: 1, updatedAt: '2026-12-29T00:00:00.000Z' };
    const spent = spendTicket(start, Date.parse('2026-12-29T00:10:00.000Z'));
    expect(spent?.tickets).toBe(0);
    expect(spendTicket(spent!, Date.parse('2026-12-29T00:11:00.000Z'))).toBeNull();
  });

  it('refills one ticket every two hours up to the daily cap', () => {
    const empty = { tickets: 0, updatedAt: '2026-12-29T00:00:00.000Z' };
    const later = refillTickets(empty, Date.parse('2026-12-29T04:00:00.000Z'));
    expect(later.tickets).toBe(2);
    const capped = refillTickets({ tickets: 4, updatedAt: '2026-12-29T00:00:00.000Z' }, Date.parse('2026-12-29T10:00:00.000Z'));
    expect(capped.tickets).toBe(ECONOMY.daily.raidTickets);
  });

  it('pays the first-win bonus once per UTC day', () => {
    const day = utcDay(Date.parse('2026-12-29T08:00:00.000Z'));
    expect(firstWinBonusDue(null, Date.parse('2026-12-29T08:00:00.000Z'))).toBe(true);
    expect(firstWinBonusDue(day, Date.parse('2026-12-29T22:00:00.000Z'))).toBe(false);
    expect(firstWinBonusDue(day, Date.parse('2026-12-30T01:00:00.000Z'))).toBe(true);
  });
});
