import React, { useMemo } from 'react';
import dayjs from 'dayjs';
import { LogIn, RefreshCw } from 'lucide-react';
import { playTactile } from '../../utils/tactile';

interface FeishuLoginGateProps {
  loading?: boolean;
  errorMessage?: string | null;
  onLogin: () => void;
  onRetry?: () => void;
}

const MINI_TICKS = Array.from({ length: 48 }, (_, i: number) => {
  const deg = i * 7.5;
  const rad = ((deg - 90) * Math.PI) / 180;
  const isCardinal = i % 12 === 0;
  const outer = 52;
  const inner = isCardinal ? 44 : i % 4 === 0 ? 47 : 49;
  return {
    i,
    isCardinal,
    x1: 60 + outer * Math.cos(rad),
    y1: 60 + outer * Math.sin(rad),
    x2: 60 + inner * Math.cos(rad),
    y2: 60 + inner * Math.sin(rad),
  };
});

export const FeishuLoginGate: React.FC<FeishuLoginGateProps> = ({
  loading = false,
  errorMessage = null,
  onLogin,
  onRetry,
}) => {
  const needle = useMemo(() => {
    const now = dayjs();
    const min = now.hour() * 60 + now.minute();
    const deg = (min / 1440) * 360;
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x1: 60 + 36 * Math.cos(rad),
      y1: 60 + 36 * Math.sin(rad),
      x2: 60 + 53 * Math.cos(rad),
      y2: 60 + 53 * Math.sin(rad),
      hhmm: now.format('HH:mm'),
    };
  }, []);

  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden"
      style={{ backgroundColor: 'var(--c-outer)' }}
    >
      <div
        className="w-full max-w-[430px] h-full md:h-[min(844px,96dvh)] md:rounded-[38px] border-0 md:border flex flex-col justify-between px-7 pt-[max(2.5rem,calc(env(safe-area-inset-top)+1rem))] pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+0.75rem))] relative overflow-hidden"
        style={{
          background: 'var(--c-bg-grad)',
          color: 'var(--c-fg)',
          borderColor: 'var(--c-line)',
        }}
      >
        {/* Top: Horological Emblem & Title */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center">
          <div className="w-[120px] h-[120px] relative flex items-center justify-center mb-6">
            <svg viewBox="0 0 120 120" className="w-full h-full">
              {MINI_TICKS.map((t) => (
                <line
                  key={t.i}
                  x1={t.x1.toFixed(2)}
                  y1={t.y1.toFixed(2)}
                  x2={t.x2.toFixed(2)}
                  y2={t.y2.toFixed(2)}
                  stroke="var(--c-fg)"
                  strokeOpacity={t.isCardinal ? 0.55 : 0.18}
                  strokeWidth={t.isCardinal ? 1.4 : 0.8}
                  strokeLinecap="round"
                />
              ))}
              <circle
                cx={60}
                cy={60}
                r={36}
                fill="var(--c-dial-face)"
                stroke="var(--c-line)"
                strokeWidth={0.8}
              />
              <line
                x1={needle.x1.toFixed(2)}
                y1={needle.y1.toFixed(2)}
                x2={needle.x2.toFixed(2)}
                y2={needle.y2.toFixed(2)}
                stroke="var(--c-signal)"
                strokeWidth={2}
                strokeLinecap="round"
              />
            </svg>
            <span
              className="absolute text-[17px] font-chrono"
              style={{ color: 'var(--c-fg)' }}
            >
              {needle.hhmm}
            </span>
          </div>

          <h1 className="text-[20px] font-light tracking-[-0.02em] leading-[1.35]">
            把作息找回来
          </h1>
        </div>

        {/* Bottom: Feishu Login Action */}
        <div className="relative z-10 space-y-2.5">
          {loading ? (
            <div
              className="h-12 rounded-full well-tray flex items-center justify-center text-[13px]"
              style={{ color: 'var(--c-fg2)' }}
            >
              登录中…
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  playTactile('start');
                  onLogin();
                }}
                className="w-full h-12 rounded-full key-solid text-[15px] font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>使用飞书登录</span>
              </button>

              {errorMessage && onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    playTactile('tap');
                    onRetry();
                  }}
                  className="w-full h-9 rounded-full text-[13px] flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ color: 'var(--c-fg2)' }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{errorMessage} · 点击重试</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
