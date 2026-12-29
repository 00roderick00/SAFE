import { beforeEach, describe, expect, it } from 'vitest';
import { deriveLockSolution } from '../game/lockSolutions';
import { demoApi, resetDemoSession, startDemoSession } from './demoBackend';
import { ECONOMY } from '../game/constants';

describe('demo backend Stage 1 rules', () => {
  beforeEach(() => {
    resetDemoSession();
    startDemoSession('Tester');
  });

  it('starts with earned tokens and valuables', () => {
    const safe = demoApi.getSafe();
    expect(safe.balance).toBe(ECONOMY.startingBalance);
    expect(safe.valuables).toBe(ECONOMY.startingValuables);
  });

  it('lists raid-ready bot vaults across tiers', () => {
    const targets = demoApi.fetchTargetList();
    expect(targets.length).toBeGreaterThanOrEqual(3);
    expect(targets.every((t) => t.handle !== 'IronCrown' && t.handle !== 'NightVault')).toBe(true);
    expect(targets.find((t) => t.handle === 'TinBox')?.securityLoadout.modules[0]?.type).toBe('pattern');
    expect(targets.filter((t) => t.handle !== 'TinBox').every((t) => t.securityLoadout.modules.length === 3)).toBe(true);
  });

  it('returns the stake on a verified win and moves valuables', () => {
    const target = demoApi.fetchTargetList().find((t) => t.handle === 'TinBox')!;
    const before = demoApi.getSafe();
    const start = demoApi.startAttack({ defenderSafeId: target.id });
    expect(start.stake).toBe(0);
    expect(demoApi.getSafe().balance).toBe(before.balance);

    const results = start.modules.map((mod) => ({
      moduleIndex: mod.index,
      moduleType: mod.moduleType,
      score: 1,
      passed: true,
      timeSpent: 4000,
      answer: mod.moduleType === 'keypad'
        ? deriveLockSolution('keypad', mod.seed, mod.difficulty).join('')
        : deriveLockSolution(mod.moduleType as 'pattern' | 'colorcode' | 'combination' | 'safedial', mod.seed, mod.difficulty),
    }));
    const settled = demoApi.submitResult({ attackId: start.attackId, results });
    expect(settled.status).toBe('won');
    expect(demoApi.getSafe().balance).toBeGreaterThan(before.balance);
    expect(demoApi.getSafe().valuables).toBeGreaterThan(before.valuables);
  });

  it('gives a failed stake to the defender and does not refund the raider', () => {
    const target = demoApi.fetchTargetList().find((t) => t.handle === 'TinBox')!;
    const before = demoApi.getSafe();
    const start = demoApi.startAttack({ defenderSafeId: target.id });
    const settled = demoApi.submitResult({
      attackId: start.attackId,
      results: start.modules.map((mod) => ({
        moduleIndex: mod.index,
        moduleType: mod.moduleType,
        score: 0,
        passed: false,
        timeSpent: 4000,
        answer: [],
      })),
    });
    expect(settled.status).toBe('lost');
    expect(demoApi.getSafe().balance).toBe(before.balance);
  });

  it('spends a raid ticket and refills one after two simulated hours', () => {
    const target = demoApi.fetchTargetList().find((t) => t.handle === 'TinBox')!;
    expect(demoApi.getDaily().tickets).toBe(ECONOMY.daily.raidTickets);
    demoApi.startAttack({ defenderSafeId: target.id });
    expect(demoApi.getDaily().tickets).toBe(ECONOMY.daily.raidTickets - 1);
    demoApi.advanceClock(ECONOMY.daily.ticketRefillSeconds * 1000);
    expect(demoApi.getDaily().tickets).toBe(ECONOMY.daily.raidTickets);
  });
});
