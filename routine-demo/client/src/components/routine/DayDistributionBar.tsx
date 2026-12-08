import React from 'react';
import dayjs from 'dayjs';
import type { ModuleKey } from '../../types/routine';

/**
 * Restrained architectural mineral tones for instant 24h readability
 * across Dawn / Day / Dusk / Night.
 */
export const MINERAL_TONE: Record<ModuleKey, string> = {
  sleep: '#6E76A8',
  work: '#7B828D',
  learn: '#C88A3B',
  life: '#4F8B72',
};

interface DayDistributionBarProps {
  nowMs: number;
  sleepMinutes: number;
  workMinutes: number;
  learnMinutes: number;
  lifeMinutes: number;
}

export const DayDistributionBar: React.FC<DayDistributionBarProps> = ({
  nowMs,
  sleepMinutes,
  workMinutes,
  learnMinutes,
  lifeMinutes,
}) => {
  const nowD = dayjs(nowMs);
  const nowMin = nowD.hour() * 60 + nowD.minute();
  const nowPct = Math.min(100, Math.max(0, (nowMin / 1440) * 100));

  const pct = (mins: number) =>
    Math.min(100, Math.max(0, Number(((mins / 1440) * 100).toFixed(2))));

  const segments: { key: ModuleKey; w: number }[] = [
    { key: 'sleep', w: pct(sleepMinutes) },
    { key: 'work', w: pct(workMinutes) },
    { key: 'learn', w: pct(learnMinutes) },
    { key: 'life', w: pct(lifeMinutes) },
  ];

  return (
    <div className="shrink-0 space-y-1">
      <div
        className="relative w-full h-[5px] rounded-full overflow-hidden flex gap-[1.5px]"
        style={{ backgroundColor: 'var(--c-track)' }}
        aria-label="今日 24 小时分布"
      >
        {segments.map(
          (seg) =>
            seg.w > 0 && (
              <div
                key={seg.key}
                style={{
                  width: `${seg.w}%`,
                  backgroundColor: MINERAL_TONE[seg.key],
                }}
                className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-500"
              />
            )
        )}

        {/* Current-time hairline marker */}
        <span
          aria-hidden="true"
          className="absolute top-0 bottom-0 w-[1.5px] pointer-events-none"
          style={{
            left: `${nowPct}%`,
            backgroundColor: 'var(--c-signal)',
          }}
        />
      </div>

      <div
        className="flex items-center justify-between text-[9px] font-chrono tracking-[0.04em]"
        style={{ color: 'var(--c-fg3)' }}
      >
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
    </div>
  );
};
