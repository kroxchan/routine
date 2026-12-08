let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let unlockBound = false;

const SOUND_STORAGE_KEY = 'routine_tactile_sound_v1';

export function isTactileSoundEnabled(): boolean {
  try {
    const val = window.localStorage.getItem(SOUND_STORAGE_KEY);
    return val === '1';
  } catch {
    return false;
  }
}

export function setTactileSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  return audioCtx;
}

function getClickNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.03);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    // Exponentially decaying micro-burst for realistic physical switch transient
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.16));
  }
  noiseBuffer = buffer;
  return buffer;
}

export function bindAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getSharedAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function vibrate(ms: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore unsupported environments
  }
}

export type TactileKind =
  | 'tap'
  | 'detent'
  | 'start'
  | 'complete'
  | 'soft'
  | 'ceremony'
  | 'ripple'
  | 'hold';

const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33];

/**
 * Audible, physical hardware clicks & Endel-inspired warm harmonic chimes.
 * Properly awaits AudioContext.resume() so first-tap audio never drops silently.
 */
export function playTactile(
  kind: TactileKind = 'tap',
  pitchNormalized?: number
): void {
  if (kind === 'tap' || kind === 'soft') {
    return;
  }
  if (kind === 'detent') {
    vibrate(5);
  } else if (kind === 'ripple') {
    vibrate(5);
  } else if (kind === 'hold') {
    vibrate(8);
  } else if (kind === 'start') {
    vibrate([12, 22, 16]);
  } else if (kind === 'complete') {
    vibrate([10, 28, 18]);
  } else if (kind === 'ceremony') {
    vibrate([14, 36, 16, 36, 22]);
  }

  if (!isTactileSoundEnabled()) return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;

  const trigger = () => {
    const now = ctx.currentTime;

    const playTransientClick = (cutoff: number, volume: number) => {
      const src = ctx.createBufferSource();
      src.buffer = getClickNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(cutoff, now);
      filter.Q.setValueAtTime(1.4, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.03);
    };

    const playTone = (
      freq: number,
      offset: number,
      duration: number,
      peak: number,
      opts?: {
        type?: OscillatorType;
        endFreq?: number;
        cutoff?: number;
        attack?: number;
      }
    ) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const t = now + offset;
      const attack = opts?.attack ?? 0.006;

      osc.type = opts?.type ?? 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (opts?.endFreq) {
        osc.frequency.exponentialRampToValueAtTime(
          opts.endFreq,
          t + duration * 0.72
        );
      }

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(opts?.cutoff ?? 1800, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.03);
    };

    if (kind === 'detent') {
      // Dry mechanical watch-crown / Leica aperture tick (every 15 min / rail notch)
      playTransientClick(2900, 0.24);
      playTone(880, 0, 0.022, 0.09, {
        type: 'triangle',
        endFreq: 420,
        cutoff: 2400,
        attack: 0.002,
      });
      return;
    }

    if (kind === 'hold') {
      // Gentle rising haptic hum tick during press-and-hold
      const norm = Math.max(0, Math.min(1, pitchNormalized ?? 0.5));
      const f = 220 + norm * 220;
      playTone(f, 0, 0.09, 0.08, { type: 'sine', cutoff: 1000, attack: 0.01 });
      return;
    }

    if (kind === 'ripple') {
      // Endel-like delicate pentatonic glass/kalimba touch harmonic
      const norm = Math.max(0, Math.min(1, pitchNormalized ?? Math.random()));
      const idx = Math.min(
        PENTATONIC_HZ.length - 1,
        Math.floor(norm * PENTATONIC_HZ.length)
      );
      const base = PENTATONIC_HZ[idx];
      playTone(base, 0, 0.42, 0.12, {
        type: 'sine',
        cutoff: 2200,
        attack: 0.01,
      });
      playTone(base * 2, 0.008, 0.22, 0.035, {
        type: 'sine',
        cutoff: 2400,
        attack: 0.01,
      });
      return;
    }

    if (kind === 'start') {
      // Tactile latch + warm open fifth bloom
      playTransientClick(2100, 0.18);
      playTone(293.66, 0, 0.34, 0.14, { type: 'sine', cutoff: 1600 });
      playTone(440.0, 0.055, 0.42, 0.15, { type: 'sine', cutoff: 1800 });
      playTone(587.33, 0.11, 0.52, 0.09, { type: 'triangle', cutoff: 1500 });
      return;
    }

    if (kind === 'complete') {
      // Deep rewarding major-9th resolution
      playTransientClick(1800, 0.14);
      playTone(392.0, 0, 0.36, 0.13, { type: 'sine' });
      playTone(493.88, 0.06, 0.44, 0.14, { type: 'sine' });
      playTone(587.33, 0.12, 0.54, 0.14, { type: 'sine' });
      playTone(783.99, 0.19, 0.65, 0.09, { type: 'triangle', cutoff: 1600 });
      return;
    }

    if (kind === 'ceremony') {
      // Spacious Endel ambient chord swell for Dawn / Nightfall
      playTone(261.63, 0, 1.1, 0.13, { attack: 0.08, cutoff: 1100 });
      playTone(329.63, 0.1, 1.15, 0.11, { attack: 0.1, cutoff: 1300 });
      playTone(392.0, 0.2, 1.25, 0.11, { attack: 0.12, cutoff: 1400 });
      playTone(523.25, 0.34, 1.35, 0.08, { attack: 0.14, cutoff: 1500 });
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(trigger);
  } else {
    trigger();
  }
}
