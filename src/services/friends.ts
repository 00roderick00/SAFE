const KEY = 'safe-friends-v1';

export interface FriendPair {
  code: string;
  handle: string;
  points: number;
}

function load(): FriendPair[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) as FriendPair[] : [];
  } catch {
    return [];
  }
}

function save(friends: FriendPair[]) {
  localStorage.setItem(KEY, JSON.stringify(friends));
}

export function listFriends(): FriendPair[] {
  return load();
}

export function inviteCode(handle: string): string {
  return `safe-${handle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '') || 'friend'}`;
}

export function acceptInvite(code: string, handle?: string): FriendPair {
  const derived = code.replace(/^safe-/, '').replace(/-/g, ' ');
  handle = handle ?? (derived ? derived.replace(/\b\w/g, (ch) => ch.toUpperCase()) : 'Invite Friend');
  const friends = load();
  const existing = friends.find((friend) => friend.code === code);
  if (existing) return existing;
  const pair = { code, handle, points: 0 };
  friends.push(pair);
  save(friends);
  return pair;
}

export function addFriendPoints(code: string, points: number) {
  const friends = load().map((friend) => friend.code === code ? { ...friend, points: friend.points + points } : friend);
  save(friends);
}

export function isFriendTarget(targetId: string): boolean {
  return targetId.startsWith('friend-') || load().some((friend) => targetId.includes(friend.code));
}
