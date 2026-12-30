import { Howl } from 'howler';

type SoundCue = 'ready' | 'tick' | 'crack' | 'fail' | 'breach' | 'settled' | 'click' | 'clunk' | 'thud' | 'coin';

const MUTE_KEY = 'safe-sound-muted';

let enabled = typeof localStorage === 'undefined' ? true : localStorage.getItem(MUTE_KEY) !== '1';

const files: Record<SoundCue, string> = {
  ready: '/sfx/click.wav',
  tick: '/sfx/click.wav',
  click: '/sfx/click.wav',
  crack: '/sfx/crack.wav',
  fail: '/sfx/fail.wav',
  breach: '/sfx/thud.wav',
  settled: '/sfx/coin.wav',
  clunk: '/sfx/clunk.wav',
  thud: '/sfx/thud.wav',
  coin: '/sfx/coin.wav',
};

const howls = new Map<SoundCue, Howl>();

function sound(cue: SoundCue) {
  const existing = howls.get(cue);
  if (existing) return existing;
  const created = new Howl({ src: [files[cue]], volume: 0.45, html5: false });
  howls.set(cue, created);
  return created;
}

export const gameAudio = {
  isEnabled: () => enabled,
  setEnabled: (value: boolean) => {
    enabled = value;
    localStorage.setItem(MUTE_KEY, value ? '0' : '1');
    if (value) gameAudio.play('ready');
  },
  play: (cue: SoundCue) => {
    if (!enabled) return;
    try {
      sound(cue).play();
    } catch {
      // Autoplay can wait for the first tap.
    }
  },
};
