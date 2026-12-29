import { beforeEach, describe, expect, it } from 'vitest';
import { alertsSentToday, pushAlert } from './alerts';
import { acceptInvite, listFriends } from './friends';
import { ECONOMY } from '../game/constants';

describe('alerts and invites', () => {
  beforeEach(() => localStorage.clear());

  it('caps push alerts at the daily maximum', () => {
    for (let i = 0; i < ECONOMY.daily.maxPushAlerts + 2; i++) {
      pushAlert('being_raided', 'Raid incoming', 'A raider is here.');
    }
    expect(alertsSentToday()).toBe(ECONOMY.daily.maxPushAlerts);
  });

  it('turns an invite code into a friend pair', () => {
    acceptInvite('safe-mina', 'Mina');
    acceptInvite('safe-mina', 'Mina');
    expect(listFriends()).toHaveLength(1);
    expect(listFriends()[0].handle).toBe('Mina');
  });
});
