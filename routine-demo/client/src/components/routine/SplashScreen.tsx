import React, { useEffect, useMemo } from 'react';
import dayjs from 'dayjs';
import { AnimatePresence, motion } from 'framer-motion';
import type { CircadianTokens } from '../../utils/circadianTheme';

interface SplashScreenProps {
  visible: boolean;
  tokens: CircadianTokens;
  onDismiss: () => void;
}

const SPLASH_TICKS = Array.from({ length: 48 }, (_, i: number) => {
  const deg = i * 7.5;
  const rad = ((deg - 90) * Math.PI) / 180;
  const isCardinal = i % 12 === 0;
  const isHour = i % 2 === 0;
  const rOut = 92;
  const rIn = isCardinal ? 81 : isHour ? 86 : 88.5;
  return {
    i,
    isCardinal,
    isHour,
    x1: 110 + rOut * Math.cos(rad),
    y1: 110 + rOut * Math.sin(rad),
    x2: 110 + rIn * Math.cos(rad),
    y2: 110 + rIn * Math.sin(rad),
  };
});

const PHASE_WHISPER: Record<CircadianTokens['phase'], string> = {
  dawn: '晨光渐亮 · 开启今日节律',
  day: '此刻节律 · 从容推进',
  dusk: '日暮降落 · 慢慢收拢',
  night: '夜深静息 · 交给睡眠',
};

export const SplashScreen: React.FC<SplashScreenProps> = ({
  visible,
  tokens,
  onDismiss,
}) => {
  const nowInfo = useMemo(() => {
    const now = dayjs();
    const min = now.hour() * 60 + now.minute();
    const deg = (min / 1440) * 360;
    return {
      deg,
      hhmm: now.format('HH:mm'),
    };
  }, []);

  // Auto-complete cleanly once the horological sweep finishes (~1.25s)
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 1260);
    return () => window.clearTimeout(timer);
  }, [visible, onDismiss]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="routine-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          onClick={onDismiss}
          className="fixed inset-0 z-[70] flex items-center justify-center overflow-hidden select-none cursor-pointer"
          style={{
            backgroundColor: tokens.outerBg,
          }}
          aria-label="Routine 启动动画"
        >
          <div
            className="w-full max-w-[430px] h-full md:h-[min(844px,96dvh)] md:rounded-[38px] border-0 md:border relative flex flex-col items-center justify-center overflow-hidden"
            style={{
              background: tokens.canvasGradient,
              color: tokens.fg,
              borderColor: tokens.line,
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 matte-grain"
            />

            {/* Horological Dial Choreography */}
            <div className="relative z-10 flex flex-col items-center">
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className="w-[220px] h-[220px] relative flex items-center justify-center"
              >
                <svg
                  viewBox="0 0 220 220"
                  className="w-full h-full overflow-visible"
                >
                  <defs>
                    <linearGradient
                      id="splashCircadianArc"
                      x1="15%"
                      y1="15%"
                      x2="88%"
                      y2="60%"
                    >
                      <stop
                        offset="0%"
                        stopColor="#6B74AD"
                        stopOpacity="0.28"
                      />
                      <stop
                        offset="55%"
                        stopColor="#7B86C4"
                        stopOpacity="0.85"
                      />
                      <stop
                        offset="100%"
                        stopColor={tokens.signal}
                        stopOpacity="1"
                      />
                    </linearGradient>
                  </defs>

                  {/* 48 Precision Ticks Blooming in a Subtle Wave */}
                  {SPLASH_TICKS.map((t) => (
                    <motion.line
                      key={t.i}
                      x1={t.x1.toFixed(2)}
                      y1={t.y1.toFixed(2)}
                      x2={t.x2.toFixed(2)}
                      y2={t.y2.toFixed(2)}
                      stroke={tokens.fg}
                      strokeWidth={t.isCardinal ? 2 : t.isHour ? 1.15 : 0.8}
                      strokeLinecap="round"
                      initial={{ strokeOpacity: 0 }}
                      animate={{
                        strokeOpacity: t.isCardinal
                          ? 0.72
                          : t.isHour
                            ? 0.28
                            : 0.14,
                      }}
                      transition={{
                        duration: 0.35,
                        delay: t.i * 0.008,
                        ease: 'easeOut',
                      }}
                    />
                  ))}

                  {/* Base 24h Ring */}
                  <circle
                    cx={110}
                    cy={110}
                    r={66}
                    fill="none"
                    stroke={tokens.track}
                    strokeWidth={6}
                  />

                  {/* Circadian Twilight-to-Dawn Sweep Arc */}
                  <motion.path
                    d="M 84.7 49.0 A 66 66 0 0 1 171.0 135.3"
                    fill="none"
                    stroke="url(#splashCircadianArc)"
                    strokeWidth={6}
                    strokeLinecap="round"
                    initial={{ pathLength: 0, opacity: 0.2 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{
                      duration: 0.78,
                      delay: 0.12,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  />

                  {/* Recessed Matte Inner Plate */}
                  <circle
                    cx={110}
                    cy={110}
                    r={52}
                    fill={tokens.dialFace}
                    stroke={tokens.line}
                    strokeWidth={0.9}
                  />

                  {/* Chronograph Hand Sweeping Smoothly to Current Real Time */}
                  <motion.g
                    style={{ originX: '110px', originY: '110px' }}
                    initial={{ rotate: nowInfo.deg - 120, opacity: 0 }}
                    animate={{ rotate: nowInfo.deg, opacity: 1 }}
                    transition={{
                      duration: 0.82,
                      delay: 0.16,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  >
                    <line
                      x1={110}
                      y1={122}
                      x2={110}
                      y2={42}
                      stroke={tokens.signal}
                      strokeWidth={2.6}
                      strokeLinecap="round"
                    />
                  </motion.g>

                  {/* Machined Center Pivot Crown */}
                  <motion.g
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    style={{ originX: '110px', originY: '110px' }}
                    transition={{ duration: 0.4, delay: 0.12 }}
                  >
                    <circle cx={110} cy={110} r={8.5} fill={tokens.solidBg} />
                    <circle cx={110} cy={110} r={4.5} fill={tokens.bgSolid} />
                    <circle cx={110} cy={110} r={2.3} fill={tokens.signal} />
                  </motion.g>
                </svg>
              </motion.div>

              {/* Wordmark + Live Chrono Readout */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.5,
                  delay: 0.28,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="mt-7 flex flex-col items-center gap-1.5"
              >
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[22px] font-light tracking-[0.14em]">
                    Routine
                  </span>
                  <span
                    className="text-[13px] font-chrono"
                    style={{ color: tokens.signal }}
                  >
                    {nowInfo.hhmm}
                  </span>
                </div>
                <span
                  className="text-[11.5px] tracking-[0.08em]"
                  style={{ color: tokens.fg2 }}
                >
                  {PHASE_WHISPER[tokens.phase]}
                </span>
              </motion.div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
