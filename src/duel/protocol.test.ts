import { describe, expect, it } from 'vitest';
import { decodeMessage, encodeMessage, publicLocks } from './protocol';
import { packSignal, unpackSignal } from './signal';
import { createDuel, markConnectionLost, recordLocalCrack, recordRemoteProgress, startCountdown, tickCountdown } from './duelState';
import { duelPayout } from './settle';
import { checkAttempt, mintLocalLocks, revealFor } from './vault';

describe('duel protocol', () => {
  it('round-trips a progress message and rejects junk', () => {
    const raw = encodeMessage({ type: 'progress', cracked: 1, total: 3, elapsedMs: 1200, finishedAt: null });
    expect(decodeMessage(raw)).toEqual({ type: 'progress', cracked: 1, total: 3, elapsedMs: 1200, finishedAt: null });
    expect(decodeMessage('nope')).toBeNull();
  });

  it('strips lock secrets from the public vault card', () => {
    expect(publicLocks([{ type: 'keypad', difficulty: 0.3, name: 'Keypad' }])).toEqual([
      { type: 'keypad', difficulty: 0.3, name: 'Keypad' },
    ]);
  });

  it('packs and unpacks a session description', async () => {
    const packed = await packSignal({ type: 'offer', sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n' });
    expect(packed.startsWith('SAFE1.')).toBe(true);
    await expect(unpackSignal(packed)).resolves.toEqual({ type: 'offer', sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n' });
  });

  it('still reads an uncompressed duel code', async () => {
    const raw = btoa(JSON.stringify({ t: 'offer', s: 'v=0' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    await expect(unpackSignal(`SAFE1.${raw}`)).resolves.toEqual({ type: 'offer', sdp: 'v=0' });
  });
});

describe('duel state', () => {
  it('starts a countdown and awards the first finisher', () => {
    let state = startCountdown(createDuel(1));
    state = tickCountdown(state, 10);
    state = tickCountdown(state, 20);
    state = tickCountdown(state, 30);
    expect(state.phase).toBe('racing');
    state = recordRemoteProgress(state, 1, 50);
    expect(state.phase).toBe('lost');
  });

  it('keeps a local win when the local finish is earlier', () => {
    let state = tickCountdown(tickCountdown(tickCountdown(startCountdown(createDuel(1)), 1), 2), 3);
    state = recordLocalCrack(state, 40);
    state = recordRemoteProgress(state, 1, 80);
    expect(state.phase).toBe('won');
  });

  it('marks a dropped connection', () => {
    expect(markConnectionLost(createDuel(3)).phase).toBe('lost-connection');
  });
});

describe('duel vault checks', () => {
  it('checks a keypad locally and does not put the code on the public challenge', async () => {
    const [lock] = mintLocalLocks([{ id: 'a', type: 'keypad', name: 'Keypad', description: '', difficulty: 0.2, weight: 1 }], 'duel');
    const challenge = revealFor(lock);
    expect(challenge).toEqual({});
    const { deriveLockSolution } = await import('../game/lockSolutions');
    const code = deriveLockSolution('keypad', lock.seed, lock.difficulty).join('');
    expect(checkAttempt(lock, code).passed).toBe(true);
    expect(checkAttempt(lock, '0000').passed).toBe(code === '0000');
  });

  it('caps duel loot with the normal raid rules', () => {
    const payout = duelPayout(1000, 1);
    expect(payout.stolen).toBeGreaterThan(0);
    expect(payout.received).toBeLessThan(payout.stolen);
    expect(payout.stolen).toBeLessThan(1000);
  });
});
