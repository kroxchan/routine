import React, { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useRoutine } from '../context/RoutineContext';
import {
  type Adjustment,
  type LifeDimension,
  type ModuleKey,
} from '../types/routine';
import {
  computeDaySummary,
  computeWeeklyMetrics,
  formatDuration,
  minutesToHHMM,
  parseHHMMToMinutes,
  todayStr,
} from '../utils/routineEngine';
import { playTactile } from '../utils/tactile';
import { ENDEL_MODULE } from '../components/routine/RhythmDial';
import { MINERAL_TONE } from '../components/routine/DayDistributionBar';

interface ReviewPageProps {
  onAskCoach?: (prompt?: string) => void;
  onGoHabits?: () => void;
}

const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

export const ReviewPage: React.FC<ReviewPageProps> = ({
  onAskCoach,
  onGoHabits,
}) => {
  const { state } = useRoutine();

  const today = todayStr();
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const anchorDate = useMemo(
    () =>
      weekOffset === 0
        ? today
        : dayjs(today).add(weekOffset * 7, 'day').format('YYYY-MM-DD'),
    [today, weekOffset]
  );

  const metrics = useMemo(
    () => computeWeeklyMetrics(anchorDate, state),
    [anchorDate, state]
  );
  const practicing = state.adjustments.filter(
    (a: Adjustment) => a.status === 'practicing'
  );
  const stabilized = state.adjustments.filter(
    (a: Adjustment) => a.status === 'stabilized'
  );

  const [lifeDetailOpen, setLifeDetailOpen] = useState<boolean>(false);

  const wakeSeries = useMemo(() => {
    return metrics.dates.map((d: string) => {
      const s = computeDaySummary(d, state.timeEntries);
      return {
        date: d,
        weekday: WEEKDAY_SHORT[dayjs(d).day()],
        wakeMin: s.wakeTimeMinutes,
      };
    });
  }, [metrics.dates, state.timeEntries]);

  const targetWakeMin = parseHHMMToMinutes(state.settings.wakeTargetTime);

  const chartGeom = useMemo(() => {
    const valid = wakeSeries
      .map((p) => p.wakeMin)
      .filter((v): v is number => v !== null);
    const all = [...valid, targetWakeMin];
    const minVal = Math.min(...all);
    const maxVal = Math.max(...all);
    const yMin = Math.floor((minVal - 35) / 30) * 30;
    const yMax = Math.ceil((maxVal + 35) / 30) * 30;
    const safeSpan = Math.max(90, yMax - yMin);

    const W = 320;
    const H = 122;
    const padL = 34;
    const padR = 14;
    const padT = 12;
    const padB = 20;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const toX = (i: number) =>
      padL +
      (wakeSeries.length > 1
        ? (i / (wakeSeries.length - 1)) * plotW
        : plotW / 2);
    const toY = (min: number) => padT + ((min - yMin) / safeSpan) * plotH;

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      yMin,
      yMax: yMin + safeSpan,
      toX,
      toY,
    };
  }, [wakeSeries, targetWakeMin]);

  const polylinePoints = useMemo(() => {
    return wakeSeries
      .map((p, i) =>
        p.wakeMin !== null
          ? `${chartGeom.toX(i).toFixed(1)},${chartGeom.toY(p.wakeMin).toFixed(1)}`
          : null
      )
      .filter(Boolean)
      .join(' ');
  }, [wakeSeries, chartGeom]);

  const handleRunAiCoach = () => {
    const rangeLabel = `${dayjs(metrics.dates[0]).format('M/D')}–${dayjs(anchorDate).format('M/D')}`;
    onAskCoach?.(
      `请结合我 ${rangeLabel} 这 7 天的真实作息、起床波动和当前在练习惯，用反愿景与高杠杆视角给我一次深入诊断，并直接帮我调整目标或习惯。`
    );
  };

  const weeklyAvgItems: { key: ModuleKey; value: string }[] = [
    { key: 'sleep', value: `${metrics.avgSleepHours}h` },
    { key: 'work', value: `${metrics.avgWorkHours}h` },
    {
      key: 'learn',
      value:
        metrics.avgLearnMinutes >= 60
          ? `${(metrics.avgLearnMinutes / 60).toFixed(1)}h`
          : `${metrics.avgLearnMinutes}m`,
    },
    { key: 'life', value: `${metrics.avgLifeHours}h` },
  ];

  const lifeDimensionRows = useMemo(() => {
    return state.lifeDimensions
      .map((dim: LifeDimension) => ({
        id: dim.id,
        nameZh: dim.nameZh,
        count: metrics.lifeDimensionCounts[dim.id] ?? 0,
      }))
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [state.lifeDimensions, metrics.lifeDimensionCounts]);

  const yTicks = [
    chartGeom.yMin,
    Math.round((chartGeom.yMin + chartGeom.yMax) / 2),
    chartGeom.yMax,
  ];

  return (
    <div
      className="flex-1 min-h-0 flex flex-col justify-between gap-3"
      style={{ color: 'var(--c-fg)' }}
    >
      {/* 1. Quiet Header with Historical Week Switcher */}
      <header className="shrink-0 flex items-center justify-between pt-0.5 gap-2">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-none shrink-0">
            节律
          </h1>
          <span
            className="text-[13px] font-chrono truncate"
            style={{ color: 'var(--c-fg2)' }}
          >
            {dayjs(metrics.dates[0]).format('M/D')}–{dayjs(anchorDate).format('M/D')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {weekOffset < 0 && (
            <button
              type="button"
              onClick={() => {
                playTactile('detent');
                setWeekOffset(0);
              }}
              className="h-7 px-2.5 rounded-full key-cap text-[11px] cursor-pointer active:opacity-70"
              style={{ color: 'var(--c-fg2)' }}
            >
              回本周
            </button>
          )}
          <button
            type="button"
            aria-label="上一周"
            onClick={() => {
              playTactile('detent');
              setWeekOffset((w) => Math.max(-52, w - 1));
            }}
            className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer active:opacity-70"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="下一周"
            disabled={weekOffset >= 0}
            onClick={() => {
              playTactile('detent');
              setWeekOffset((w) => Math.min(0, w + 1));
            }}
            className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer disabled:opacity-35"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* 2. Wake Convergence Instrument Chart */}
      <section className="flex-1 min-h-0 flex flex-col justify-center">
        <div className="flex items-end justify-between mb-1.5">
          <div>
            <div className="text-[11px]" style={{ color: 'var(--c-fg3)' }}>
              平均起床
            </div>
            <div className="flex items-baseline gap-2.5 mt-1">
              <span className="text-[34px] font-chrono tracking-[-0.02em] leading-none">
                {metrics.medianWakeMinutes !== null
                  ? minutesToHHMM(metrics.medianWakeMinutes)
                  : '--:--'}
              </span>
              <span
                className="text-[13px] font-chrono"
                style={{ color: 'var(--c-fg2)' }}
              >
                {metrics.wakeTimeStdMinutes > 0
                  ? `波动 ±${formatDuration(metrics.wakeTimeStdMinutes)}`
                  : `已记 ${metrics.recordedDays}/7 天`}
              </span>
            </div>
          </div>

          <div className="text-right">
            <div className="text-[11px]" style={{ color: 'var(--c-fg3)' }}>
              目标
            </div>
            <div
              className="text-[15px] font-chrono"
              style={{ color: 'var(--c-signal)' }}
            >
              {state.settings.wakeTargetTime}
            </div>
          </div>
        </div>

        <div className="w-full flex-1 min-h-[96px] max-h-[140px] flex items-center">
          <svg
            viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-full"
            role="img"
            aria-label="近7天起床时间趋势"
          >
            {yTicks.map((tickMin) => {
              const y = chartGeom.toY(tickMin);
              return (
                <g key={tickMin}>
                  <line
                    x1={chartGeom.padL}
                    x2={chartGeom.W - chartGeom.padR}
                    y1={y}
                    y2={y}
                    stroke="var(--c-line)"
                    strokeWidth={1}
                  />
                  <text
                    x={chartGeom.padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="9.5"
                    fill="var(--c-fg3)"
                    className="font-chrono"
                  >
                    {minutesToHHMM(tickMin)}
                  </text>
                </g>
              );
            })}

            <line
              x1={chartGeom.padL}
              x2={chartGeom.W - chartGeom.padR}
              y1={chartGeom.toY(targetWakeMin)}
              y2={chartGeom.toY(targetWakeMin)}
              stroke="var(--c-signal)"
              strokeOpacity={0.65}
              strokeWidth={1}
              strokeDasharray="3 4"
            />

            {polylinePoints && (
              <polyline
                points={polylinePoints}
                fill="none"
                stroke="var(--c-fg)"
                strokeOpacity={0.42}
                strokeWidth={1.35}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {wakeSeries.map((pt, i) => {
              const cx = chartGeom.toX(i);
              const isLatest = i === wakeSeries.length - 1;
              return (
                <g key={pt.date}>
                  {pt.wakeMin !== null && (
                    <circle
                      cx={cx}
                      cy={chartGeom.toY(pt.wakeMin)}
                      r={isLatest ? 4.2 : 3}
                      fill={isLatest ? 'var(--c-signal)' : 'var(--c-bg)'}
                      stroke={isLatest ? 'var(--c-signal)' : 'var(--c-fg)'}
                      strokeWidth={1.5}
                    />
                  )}
                  <text
                    x={cx}
                    y={chartGeom.H - 4}
                    textAnchor="middle"
                    fontSize="10"
                    fill={isLatest ? 'var(--c-fg)' : 'var(--c-fg3)'}
                  >
                    {pt.weekday}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* 3. Matte 4-Module Weekly Average Tray (Color-Matched to Home) */}
      <section
        aria-label="近7天日均"
        className="shrink-0 well-tray rounded-[18px] py-2.5 px-2 space-y-2.5"
      >
        <div className="grid grid-cols-4">
          {weeklyAvgItems.map((item) => {
            const mod = ENDEL_MODULE[item.key];
            if (item.key === 'life') {
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setLifeDetailOpen((v) => !v)}
                  aria-expanded={lifeDetailOpen}
                  className="flex flex-col items-center gap-1 cursor-pointer active:opacity-65"
                >
                  <span
                    className="text-[11px] flex items-center gap-1 leading-none"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    <span
                      className="w-[5px] h-[5px] rounded-full"
                      style={{ backgroundColor: MINERAL_TONE[item.key] }}
                    />
                    {mod.label}
                    <ChevronDown
                      className={`w-3 h-3 transition-transform ${
                        lifeDetailOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </span>
                  <span className="text-[15px] font-chrono leading-none">
                    {item.value}
                  </span>
                </button>
              );
            }
            return (
              <div
                key={item.key}
                className="flex flex-col items-center gap-1"
              >
                <span
                  className="text-[11px] flex items-center gap-1 leading-none"
                  style={{ color: 'var(--c-fg2)' }}
                >
                  <span
                    className="w-[5px] h-[5px] rounded-full"
                    style={{ backgroundColor: MINERAL_TONE[item.key] }}
                  />
                  {mod.label}
                </span>
                <span className="text-[15px] font-chrono leading-none">
                  {item.value}
                </span>
              </div>
            );
          })}
        </div>

        {lifeDetailOpen && (
          <div
            className="pt-2 border-t px-1.5 space-y-1.5"
            style={{ borderColor: 'var(--c-line)' }}
          >
            {lifeDimensionRows.length > 0 ? (
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                {lifeDimensionRows.map((row) => (
                  <span key={row.id} style={{ color: 'var(--c-fg2)' }}>
                    {row.nameZh}{' '}
                    <span className="font-chrono" style={{ color: 'var(--c-fg)' }}>
                      {row.count}次
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <div className="text-[11px]" style={{ color: 'var(--c-fg3)' }}>
                本周暂无生活分类记录
              </div>
            )}

            {metrics.smiles.length > 0 && (
              <div className="space-y-0.5 text-[11px]" style={{ color: 'var(--c-fg2)' }}>
                {metrics.smiles
                  .slice(-3)
                  .reverse()
                  .map((s: { date: string; text: string }) => (
                    <div key={s.date} className="truncate">
                      <span className="font-chrono mr-1.5" style={{ color: 'var(--c-fg3)' }}>
                        {dayjs(s.date).format('M/D')}
                      </span>
                      {s.text}
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Compact Habits Bridge + Coach Diagnosis */}
      <section className="shrink-0 well-tray rounded-[20px] p-3.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            playTactile('detent');
            onGoHabits?.();
          }}
          className="min-w-0 flex-1 text-left cursor-pointer active:opacity-70"
        >
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium">我的习惯</span>
            <span
              className="text-[11px] font-chrono"
              style={{ color: 'var(--c-fg2)' }}
            >
              在练 {practicing.length} · 已养成 {stabilized.length}
            </span>
          </div>
          <div
            className="text-[12px] truncate mt-1"
            style={{ color: 'var(--c-fg2)' }}
          >
            {practicing.length > 0
              ? practicing.map((a: Adjustment) => a.title).join(' · ')
              : '去「习惯」页添加第一条在练习惯'}
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleRunAiCoach}
            className="h-8 px-3 rounded-full key-cap text-[12px] font-medium cursor-pointer active:opacity-70"
          >
            教练诊断
          </button>
          <button
            type="button"
            aria-label="进入习惯页"
            onClick={() => {
              playTactile('detent');
              onGoHabits?.();
            }}
            className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer active:opacity-70"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
