import { beforeEach, describe, expect, it } from 'vitest';
import { getFirstSession, markStarterRaidFinished } from './firstSession';

describe('first session', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('unlocks Home after a finished starter raid', () => {
    expect(getFirstSession().starterDone).toBe(false);
    markStarterRaidFinished(false);
    expect(getFirstSession().starterDone).toBe(true);
    expect(getFirstSession().raidsWon).toBe(0);
  });

  it('records a starter win', () => {
    markStarterRaidFinished(true);
    expect(getFirstSession()).toMatchObject({ starterDone: true, raidsWon: 1, valuablesSeen: true });
  });
});
