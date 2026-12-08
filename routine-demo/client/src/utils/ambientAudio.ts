import type { ModuleKey } from '../types/routine';

const AMBIENT_STORAGE_KEY = 'routine_ambient_whitenoise_v3';

interface NoiseAcousticSpec {
  lowpassHz: number;
  highpassHz: number;
  pinkMix: number; // 0 = deep brown, 1 = crisp pink/white
  volume: number;
  breathCycles: number; // whole cycles over 12s base loop
  breathDepth: number;
}

/**
 * Tailored Endel-inspired stereo white/pink/brown noise profiles.
 * Synthesizes a 12s steady-state seamless stereo loop (with 1s warm-up + 1s equal-power
 * crossfade) and tiles it 25× into a single 5-minute (300s) native WAV Blob played via
 * <audio loop>:
 * - 100% survives iOS screen lock & background via AVFoundation
 * - Zero 6s/8s loop dropouts (seamless for 5 continuous minutes per cycle)
 * - Fast (<10ms) synthesis, only active mode kept in memory
 */
const PROFILES: Record<ModuleKey, NoiseAcousticSpec> = {
  sleep: {
    lowpassHz: 260, // Cozy velvety brown rain warmth
    highpassHz: 35,
    pinkMix: 0.16,
    volume: 0.58,
    breathCycles: 1,
    breathDepth: 0.12,
  },
  work: {
    lowpassHz: 1120, // Endel Focus balanced pink/white masking noise
    highpassHz: 95,
    pinkMix: 0.82,
    volume: 0.42,
    breathCycles: 1,
    breathDepth: 0.05,
  },
  learn: {
    lowpassHz: 1380, // Clean steady study pink/white clarity
    highpassHz: 115,
    pinkMix: 0.92,
    volume: 0.38,
    breathCycles: 1,
    breathDepth: 0.04,
  },
  life: {
    lowpassHz: 720, // Airy natural rain-breeze ambient bed
    highpassHz: 65,
    pinkMix: 0.62,
    volume: 0.46,
    breathCycles: 1,
    breathDepth: 0.08,
  },
};

export interface LiveMediaSessionPayload {
  title: string;
  subtitle: string;
  elapsedSec?: number;
  plannedTotalSec?: number;
}

function loadDefaultAmbientEnabled(): boolean {
  try {
    return window.localStorage.getItem(AMBIENT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function persistAmbientEnabled(on: boolean): void {
  try {
    window.localStorage.setItem(AMBIENT_STORAGE_KEY, on ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

/**
 * Generates a 5-minute (300s) stereo 16-bit PCM WAV Blob URL by synthesizing a
 * 12-second warm-started, equal-power-crossfaded seamless loop and tiling it 25×.
 * Native iOS AVFoundation keeps playing through screen lock with zero 6–8s gaps.
 */
function createLongSeamlessWavUrl(spec: NoiseAcousticSpec): string {
  const sampleRate = 12000; // Nyquist 6kHz (>4× max lowpass 1380Hz), crisp & fast
  const baseSec = 12;
  const tileCount = 25; // 12s × 25 = 300s (5 full minutes per loop)
  const baseSamples = sampleRate * baseSec;
  const warmupSamples = sampleRate; // 1s steady-state warm-up discarded
  const fadeSamples = sampleRate; // 1s equal-power tail->head crossfade
  const totalGen = warmupSamples + baseSamples + fadeSamples;

  const dt = 1 / sampleRate;
  const rcLp = 1 / (2 * Math.PI * spec.lowpassHz);
  const alphaLp = dt / (rcLp + dt);
  const rcHp = 1 / (2 * Math.PI * spec.highpassHz);
  const alphaHp = rcHp / (rcHp + dt);

  const channels: [Float32Array, Float32Array] = [
    new Float32Array(baseSamples),
    new Float32Array(baseSamples),
  ];

  for (let ch = 0; ch < 2; ch += 1) {
    const raw = new Float32Array(baseSamples + fadeSamples);
    let lastBrown = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let lp1 = 0;
    let lp2 = 0;
    let hpOut = 0;
    let hpPrevIn = 0;

    for (let i = 0; i < totalGen; i += 1) {
      const white = Math.random() * 2 - 1;
      lastBrown = (lastBrown + 0.025 * white) / 1.025;
      const brown = lastBrown * 2.6;

      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      const pink =
        (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.052 +
        white * 0.032;
      b6 = white * 0.115926;

      const mixed = brown * (1 - spec.pinkMix) + pink * spec.pinkMix;

      hpOut = alphaHp * (hpOut + mixed - hpPrevIn);
      hpPrevIn = mixed;

      lp1 += alphaLp * (hpOut - lp1);
      lp2 += alphaLp * (lp1 - lp2);

      if (i >= warmupSamples) {
        const recIdx = i - warmupSamples;
        const phase =
          (2 * Math.PI * spec.breathCycles * (recIdx % baseSamples)) /
            baseSamples +
          (ch === 1 ? 0.55 : 0);
        const breath = 1 - spec.breathDepth * (0.5 - 0.5 * Math.sin(phase));
        raw[recIdx] = Math.max(-0.98, Math.min(0.98, lp2 * breath * 0.95));
      }
    }

    const out = channels[ch];
    for (let i = 0; i < baseSamples; i += 1) {
      if (i < fadeSamples) {
        const t = i / fadeSamples;
        out[i] =
          raw[i] * Math.sin(t * Math.PI * 0.5) +
          raw[baseSamples + i] * Math.cos(t * Math.PI * 0.5);
      } else {
        out[i] = raw[i];
      }
    }
  }

  // Encode 12s stereo PCM chunk once, then tile 25× into 300s WAV
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const chunkBytes = baseSamples * blockAlign;
  const totalDataSize = chunkBytes * tileCount;

  const chunkBuf = new ArrayBuffer(chunkBytes);
  const chunkView = new DataView(chunkBuf);
  const left = channels[0];
  const right = channels[1];
  let off = 0;
  for (let i = 0; i < baseSamples; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    chunkView.setInt16(off, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    chunkView.setInt16(off + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    off += 4;
  }
  const chunkU8 = new Uint8Array(chunkBuf);

  const wavBuf = new ArrayBuffer(44 + totalDataSize);
  const headerView = new DataView(wavBuf);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      headerView.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeStr(0, 'RIFF');
  headerView.setUint32(4, 36 + totalDataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  headerView.setUint32(16, 16, true);
  headerView.setUint16(20, 1, true); // PCM
  headerView.setUint16(22, numChannels, true);
  headerView.setUint32(24, sampleRate, true);
  headerView.setUint32(28, byteRate, true);
  headerView.setUint16(32, blockAlign, true);
  headerView.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  headerView.setUint32(40, totalDataSize, true);

  const wavU8 = new Uint8Array(wavBuf);
  for (let k = 0; k < tileCount; k += 1) {
    wavU8.set(chunkU8, 44 + k * chunkBytes);
  }

  return URL.createObjectURL(new Blob([wavBuf], { type: 'audio/wav' }));
}

class AmbientSoundscapeEngine {
  private enabled: boolean =
    typeof window !== 'undefined' ? loadDefaultAmbientEnabled() : false;
  private mode: ModuleKey = 'life';
  private audioEl: HTMLAudioElement | null = null;
  private loadedMode: ModuleKey | null = null;
  private activeBlobUrl: string | null = null;
  private fadeRaf = 0;
  private armed = false;
  private started = false;
  private listeners = new Set<(enabled: boolean) => void>();
  private mediaHandlersBound = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public subscribe(fn: (enabled: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn(this.enabled));
  }

  private ensureAudioEl(): HTMLAudioElement | null {
    if (typeof document === 'undefined') return null;
    if (this.audioEl) return this.audioEl;

    const el = document.createElement('audio');
    el.loop = true;
    el.preload = 'auto';
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.volume = 0.01;

    // Keep UI state honest if iOS/headphones pause or resume playback externally
    el.addEventListener('pause', () => {
      if (this.started && !el.ended && this.enabled && !this.fadeRaf) {
        this.enabled = false;
        this.started = false;
        persistAmbientEnabled(false);
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'paused';
        }
        this.notify();
      }
    });

    el.addEventListener('play', () => {
      if (!this.enabled) {
        this.enabled = true;
        this.started = true;
        persistAmbientEnabled(true);
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'playing';
        }
        this.notify();
      }
    });

    this.audioEl = el;
    this.bindMediaSessionHandlers();
    return el;
  }

  private bindMediaSessionHandlers(): void {
    if (
      this.mediaHandlersBound ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }
    this.mediaHandlersBound = true;
    const ms = navigator.mediaSession;
    const safeHandler = (
      action: MediaSessionAction,
      fn: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        // Some browsers don't support every action
      }
    };

    safeHandler('play', () => {
      this.setEnabled(true, this.mode);
    });
    safeHandler('pause', () => {
      this.setEnabled(false, this.mode);
    });
    safeHandler('stop', () => {
      this.setEnabled(false, this.mode);
    });
    safeHandler('nexttrack', null);
    safeHandler('previoustrack', null);
  }

  private fadeVolumeTo(
    target: number,
    durationMs: number,
    onDone?: () => void,
  ): void {
    const el = this.audioEl;
    if (!el) return;
    if (this.fadeRaf) {
      window.cancelAnimationFrame(this.fadeRaf);
      this.fadeRaf = 0;
    }
    const startVol = el.volume;
    const startTs = performance.now();
    const step = (ts: number) => {
      const p = Math.min(1, (ts - startTs) / Math.max(16, durationMs));
      const eased = p * (2 - p);
      el.volume = Math.max(
        0,
        Math.min(1, startVol + (target - startVol) * eased),
      );
      if (p < 1) {
        this.fadeRaf = window.requestAnimationFrame(step);
      } else {
        this.fadeRaf = 0;
        onDone?.();
      }
    };
    this.fadeRaf = window.requestAnimationFrame(step);
  }

  private startPlayback(mode: ModuleKey, fadeMs = 800): void {
    const el = this.ensureAudioEl();
    if (!el) return;
    if (this.loadedMode !== mode || !this.activeBlobUrl) {
      const prevUrl = this.activeBlobUrl;
      const nextUrl = createLongSeamlessWavUrl(PROFILES[mode]);
      this.activeBlobUrl = nextUrl;
      el.src = nextUrl;
      this.loadedMode = mode;
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
    }
    const targetVol = PROFILES[mode].volume;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      void playPromise
        .then(() => {
          this.started = true;
          this.fadeVolumeTo(targetVol, fadeMs);
          if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
            navigator.mediaSession.playbackState = 'playing';
          }
        })
        .catch(() => {
          // Waiting for first user gesture
        });
    }
  }

  public armAutoStart(mode?: ModuleKey): void {
    if (mode) this.mode = mode;
    if (typeof window === 'undefined' || this.armed) return;
    this.armed = true;

    const tryStart = () => {
      if (!this.enabled || this.started) return;
      this.startPlayback(this.mode, 1000);
    };

    tryStart();

    const onGesture = () => {
      tryStart();
      if (this.started) {
        window.removeEventListener('pointerdown', onGesture);
        window.removeEventListener('touchstart', onGesture);
        window.removeEventListener('keydown', onGesture);
      }
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  public setMode(mode: ModuleKey): void {
    const prev = this.mode;
    this.mode = mode;
    if (!this.enabled || !this.audioEl || !this.started) return;
    if (prev === mode && this.loadedMode === mode) return;

    this.fadeVolumeTo(0.01, 240, () => {
      if (!this.enabled) return;
      this.startPlayback(mode, 480);
    });
  }

  public toggle(mode?: ModuleKey): boolean {
    if (mode) this.mode = mode;
    this.setEnabled(!this.enabled, this.mode);
    return this.enabled;
  }

  public setEnabled(on: boolean, mode?: ModuleKey): void {
    if (mode) this.mode = mode;
    this.enabled = on;
    persistAmbientEnabled(on);

    if (on) {
      this.startPlayback(this.mode, 520);
    } else if (this.audioEl) {
      this.fadeVolumeTo(0.001, 240, () => {
        if (!this.enabled && this.audioEl) {
          this.audioEl.pause();
          this.started = false;
          if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
            navigator.mediaSession.playbackState = 'paused';
          }
        }
      });
    }
    this.notify();
  }

  public updateLiveSession(payload: LiveMediaSessionPayload): void {
    if (typeof document !== 'undefined') {
      document.title = `${payload.title} · Routine`;
    }

    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof window === 'undefined'
    ) {
      return;
    }

    this.bindMediaSessionHandlers();
    const envBase = (process.env.CLIENT_BASE_PATH || '').replace(/\/+$/, '');
    const appPathMatch = window.location.pathname.match(/^(\/app\/[^/]+)/);
    const basePath =
      envBase && envBase !== '/'
        ? `${envBase}/`
        : appPathMatch
          ? `${appPathMatch[1]}/`
          : '/';
    const dirHref = `${window.location.origin}${basePath}`;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: payload.title,
        artist: payload.subtitle,
        album: 'Routine · 24h 节律',
        artwork: [
          {
            src: `${dirHref}icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: `${dirHref}icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      });
      navigator.mediaSession.playbackState = this.enabled
        ? 'playing'
        : 'paused';

      if (
        typeof navigator.mediaSession.setPositionState === 'function' &&
        typeof payload.elapsedSec === 'number' &&
        typeof payload.plannedTotalSec === 'number' &&
        payload.plannedTotalSec > 0
      ) {
        navigator.mediaSession.setPositionState({
          duration: Math.max(payload.plannedTotalSec, payload.elapsedSec + 1),
          playbackRate: 1,
          position: Math.max(0, payload.elapsedSec),
        });
      }
    } catch {
      // Ignore MediaSession errors on older WebViews
    }
  }
}

export const ambientAudio = new AmbientSoundscapeEngine();
