export type CircadianPhase = 'dawn' | 'day' | 'dusk' | 'night';
export type PhaseOverride = CircadianPhase | 'auto';

export interface CircadianTokens {
  phase: CircadianPhase;
  label: string;
  isDark: boolean;
  outerBg: string;
  canvasGradient: string;
  bgSolid: string;
  sheetBg: string;
  fg: string;
  fg2: string;
  fg3: string;
  line: string;
  track: string;
  surface: string;
  well: string;
  wellShadow: string;
  keyBg: string;
  keyRim: string;
  keyShadow: string;
  dialFace: string;
  solidBg: string;
  solidFg: string;
  signal: string; // Single warm-orange horological accent
}

export const CIRCADIAN_THEMES: Record<CircadianPhase, CircadianTokens> = {
  dawn: {
    phase: 'dawn',
    label: '黎明',
    isDark: false,
    outerBg: '#DDD4C6',
    canvasGradient: 'linear-gradient(180deg, #F6F0E7 0%, #EAE0D1 100%)',
    bgSolid: '#EFE7DA',
    sheetBg: '#F4EDE3',
    fg: '#1D1814',
    fg2: 'rgba(29, 24, 20, 0.58)',
    fg3: 'rgba(29, 24, 20, 0.36)',
    line: 'rgba(29, 24, 20, 0.11)',
    track: 'rgba(29, 24, 20, 0.085)',
    surface: 'rgba(29, 24, 20, 0.04)',
    well: 'rgba(29, 24, 20, 0.048)',
    wellShadow: 'inset 0 1px 2px rgba(29, 24, 20, 0.06)',
    keyBg: 'rgba(255, 252, 247, 0.84)',
    keyRim: 'rgba(29, 24, 20, 0.09)',
    keyShadow: '0 1px 1px rgba(29, 24, 20, 0.035), inset 0 1px 0 rgba(255, 255, 255, 0.4)',
    dialFace: 'rgba(255, 251, 245, 0.42)',
    solidBg: '#1D1814',
    solidFg: '#F6F0E7',
    signal: '#D8511C',
  },
  day: {
    phase: 'day',
    label: '白天',
    isDark: false,
    outerBg: '#E0E0DC',
    canvasGradient: 'linear-gradient(180deg, #F7F7F4 0%, #EBEBE6 100%)',
    bgSolid: '#F1F1EC',
    sheetBg: '#F5F5F1',
    fg: '#111112',
    fg2: 'rgba(17, 17, 18, 0.56)',
    fg3: 'rgba(17, 17, 18, 0.34)',
    line: 'rgba(17, 17, 18, 0.1)',
    track: 'rgba(17, 17, 18, 0.08)',
    surface: 'rgba(17, 17, 18, 0.038)',
    well: 'rgba(17, 17, 18, 0.045)',
    wellShadow: 'inset 0 1px 2px rgba(17, 17, 18, 0.055)',
    keyBg: 'rgba(255, 255, 255, 0.88)',
    keyRim: 'rgba(17, 17, 18, 0.085)',
    keyShadow: '0 1px 1px rgba(17, 17, 18, 0.035), inset 0 1px 0 rgba(255, 255, 255, 0.45)',
    dialFace: 'rgba(255, 255, 255, 0.5)',
    solidBg: '#111112',
    solidFg: '#F7F7F4',
    signal: '#DE4E1A',
  },
  dusk: {
    phase: 'dusk',
    label: '黄昏',
    isDark: true,
    outerBg: '#0E0B0A',
    canvasGradient: 'linear-gradient(180deg, #251E1B 0%, #14100E 100%)',
    bgSolid: '#1B1513',
    sheetBg: '#1D1715',
    fg: '#F2EAE2',
    fg2: 'rgba(242, 234, 226, 0.58)',
    fg3: 'rgba(242, 234, 226, 0.34)',
    line: 'rgba(242, 234, 226, 0.11)',
    track: 'rgba(242, 234, 226, 0.085)',
    surface: 'rgba(242, 234, 226, 0.045)',
    well: 'rgba(0, 0, 0, 0.28)',
    wellShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.45)',
    keyBg: 'rgba(255, 244, 234, 0.075)',
    keyRim: 'rgba(242, 234, 226, 0.11)',
    keyShadow: '0 1px 2px rgba(0, 0, 0, 0.18), inset 0 1px 0 rgba(255, 245, 235, 0.04)',
    dialFace: 'rgba(255, 245, 236, 0.032)',
    solidBg: '#F2EAE2',
    solidFg: '#171210',
    signal: '#EE6C36',
  },
  night: {
    phase: 'night',
    label: '深夜',
    isDark: true,
    outerBg: '#000000',
    canvasGradient: 'linear-gradient(180deg, #000000 0%, #0A0A0E 36%, #030305 100%)',
    bgSolid: '#000000',
    sheetBg: '#0E0E12',
    fg: '#ECECF0',
    fg2: 'rgba(236, 236, 240, 0.56)',
    fg3: 'rgba(236, 236, 240, 0.32)',
    line: 'rgba(236, 236, 240, 0.105)',
    track: 'rgba(236, 236, 240, 0.08)',
    surface: 'rgba(236, 236, 240, 0.042)',
    well: 'rgba(255, 255, 255, 0.04)',
    wellShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.65)',
    keyBg: 'rgba(255, 255, 255, 0.075)',
    keyRim: 'rgba(236, 236, 240, 0.11)',
    keyShadow: '0 1px 2px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.04)',
    dialFace: 'rgba(255, 255, 255, 0.028)',
    solidBg: '#ECECF0',
    solidFg: '#08080B',
    signal: '#EE6830',
  },
};

export const PHASE_CYCLE: readonly PhaseOverride[] = [
  'auto',
  'dawn',
  'day',
  'dusk',
  'night',
];

export function resolveCircadianPhase(
  hour: number,
  minute: number,
  isSleeping: boolean,
  override: PhaseOverride
): CircadianPhase {
  if (override !== 'auto') return override;
  if (isSleeping) return 'night';
  const m = hour * 60 + minute;
  if (m >= 5 * 60 + 30 && m < 8 * 60 + 30) return 'dawn';
  if (m >= 8 * 60 + 30 && m < 17 * 60 + 30) return 'day';
  if (m >= 17 * 60 + 30 && m < 21 * 60) return 'dusk';
  return 'night';
}

export function applyCircadianCssVars(tokens: CircadianTokens): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--c-bg-grad', tokens.canvasGradient);
  root.setProperty('--c-bg', tokens.bgSolid);
  root.setProperty('--c-sheet', tokens.sheetBg);
  root.setProperty('--c-outer', tokens.outerBg);
  root.setProperty('--c-fg', tokens.fg);
  root.setProperty('--c-fg2', tokens.fg2);
  root.setProperty('--c-fg3', tokens.fg3);
  root.setProperty('--c-line', tokens.line);
  root.setProperty('--c-track', tokens.track);
  root.setProperty('--c-surface', tokens.surface);
  root.setProperty('--c-well', tokens.well);
  root.setProperty('--c-well-shadow', tokens.wellShadow);
  root.setProperty('--c-key-bg', tokens.keyBg);
  root.setProperty('--c-key-rim', tokens.keyRim);
  root.setProperty('--c-key-shadow', tokens.keyShadow);
  root.setProperty('--c-dial-face', tokens.dialFace);
  root.setProperty('--c-solid-bg', tokens.solidBg);
  root.setProperty('--c-solid-fg', tokens.solidFg);
  root.setProperty('--c-signal', tokens.signal);

  const skyTopColor: Record<CircadianPhase, string> = {
    dawn: '#F6F0E7',
    day: '#F7F7F4',
    dusk: '#251E1B',
    night: '#000000',
  };
  const themeMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (themeMeta) {
    themeMeta.content = skyTopColor[tokens.phase];
  }
}
