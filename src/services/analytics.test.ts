import { beforeEach, describe, expect, it } from 'vitest';
import { getAnalyticsLog, track, trackReturnVisit } from './analytics';

describe('analytics event layer', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('records onboarding and raid events locally', () => {
    track('onboarding_step', { step: 'inspect' });
    track('first_raid_won', { target: 'TinBox' });
    expect(getAnalyticsLog().map((row) => row.event)).toEqual(['onboarding_step', 'first_raid_won']);
  });

  it('fires day-1 and day-7 return events once', () => {
    const start = Date.parse('2026-12-01T00:00:00.000Z');
    trackReturnVisit(start);
    trackReturnVisit(start + 86_400_000);
    trackReturnVisit(start + 7 * 86_400_000);
    trackReturnVisit(start + 8 * 86_400_000);
    const events = getAnalyticsLog().map((row) => row.event);
    expect(events.filter((event) => event === 'day1_return')).toHaveLength(1);
    expect(events.filter((event) => event === 'day7_return')).toHaveLength(1);
  });
});
