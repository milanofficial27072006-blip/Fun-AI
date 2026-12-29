export type GameSfxType =
  | 'click'
  | 'move'
  | 'score'
  | 'merge'
  | 'flip'
  | 'match'
  | 'mismatch'
  | 'win'
  | 'lose';

const MUTE_STORAGE_KEY = 'funai_games_muted_v1';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function loadMutedPreference(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMutedPreference(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0,
  endFreq?: number
) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Synthesizes crisp, subtle UI/arcade sound effects with zero external audio files. */
export function playGameSfx(sfx: GameSfxType, muted: boolean): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (sfx) {
      case 'click':
        playTone(ctx, 520, 0.05, 'triangle', 0.06, 0, 380);
        break;
      case 'move':
        playTone(ctx, 320, 0.045, 'sine', 0.05, 0, 400);
        break;
      case 'flip':
        playTone(ctx, 420, 0.07, 'triangle', 0.055, 0, 620);
        break;
      case 'score':
        playTone(ctx, 587, 0.08, 'sine', 0.07, 0);
        playTone(ctx, 880, 0.11, 'sine', 0.07, 0.06);
        break;
      case 'merge':
        playTone(ctx, 392, 0.07, 'triangle', 0.06, 0, 523);
        break;
      case 'match':
        playTone(ctx, 523, 0.09, 'sine', 0.07, 0);
        playTone(ctx, 659, 0.09, 'sine', 0.07, 0.06);
        playTone(ctx, 784, 0.14, 'sine', 0.07, 0.12);
        break;
      case 'mismatch':
        playTone(ctx, 260, 0.12, 'sawtooth', 0.035, 0, 190);
        break;
      case 'win':
        playTone(ctx, 523, 0.11, 'triangle', 0.08, 0);
        playTone(ctx, 659, 0.11, 'triangle', 0.08, 0.08);
        playTone(ctx, 784, 0.11, 'triangle', 0.08, 0.16);
        playTone(ctx, 1046, 0.24, 'triangle', 0.09, 0.24);
        break;
      case 'lose':
        playTone(ctx, 330, 0.14, 'sawtooth', 0.045, 0, 260);
        playTone(ctx, 240, 0.24, 'sawtooth', 0.04, 0.12, 160);
        break;
    }
  } catch {
    // Ignore autoplay/device audio restrictions
  }
}
