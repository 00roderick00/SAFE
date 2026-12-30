import { describe, expect, it } from 'vitest';
import { buildAttackSeeds } from './attack-flow';
import { publicAttackModules } from './attack-challenge';
import type { SecurityLoadout } from './types';

const loadout: SecurityLoadout = {
  effectiveScore: 10,
  modules: [
    { id: 'a', type: 'keypad', difficulty: 0.4, weight: 1, name: 'Keypad', description: '' },
    { id: 'b', type: 'pattern', difficulty: 0.4, weight: 1, name: 'Pattern', description: '' },
    { id: 'c', type: 'colorcode', difficulty: 0.4, weight: 1, name: 'Color', description: '' },
  ],
};

describe('publicAttackModules', () => {
  it('keeps seeds on the server payload and sends only display challenges', () => {
    const seeds = buildAttackSeeds('attack-public', loadout);
    const published = publicAttackModules(seeds);
    expect(published.every((module) => module.seed === '')).toBe(true);
    expect(published[0].challenge?.worn?.length).toBeGreaterThan(0);
    expect(published[0].challenge).not.toHaveProperty('code');
    expect(published[1].challenge?.pattern).toBeUndefined();
    expect(published[1].challenge?.length).toBeGreaterThan(0);
    expect(published[2].challenge?.length).toBeGreaterThan(0);
    expect(JSON.stringify(published)).not.toContain(seeds[0].seed);
  });
});
