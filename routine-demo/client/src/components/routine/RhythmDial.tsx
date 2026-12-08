import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import type { ModuleKey, TimeEntry } from '../../types/routine';
import { minutesToHHMM, parseHHMMToMinutes } from '../../utils/routineEngine';
import { playTactile } from '../../utils/tactile';
import { MINERAL_TONE } from './DayDistributionBar';

export const ENDEL_MODULE: Record<
  ModuleKey,
  {
    label: string;
    short: string;
  }
> = {
  sleep: { label: '睡眠', short: '睡' },
  work: { label: '工作', short: '工' },
  learn: { label: '学习', short: '学' },
  life: { label: '生活', short: '生' },
};

interface RhythmDialProps {
  todayDate: string;
  nowMs: number;
  entries: TimeEntry[];
  activeCategory: ModuleKey;
  isExplicitActive: boolean;
  bedTargetTime: string;
  wakeTargetTime: string;
  statusLabel: string;
  primaryText: string;
  secondaryText: string;
  actionLabel: string;
  onPrimaryTextTap?: () => void;
  onActionConfirm: () => void;
  onChangeSleepWindow?: (
    bedHHMM: string,
    wakeHHMM: string,
    sleepHours: number
  ) => void;
}

const SIZE = 300;
const CX = 150;
const CY = 150;
const TICK_OUTER = 132;
const RING_R = 114;
const FACE_R = 92;
const CHARGE_R = 102;
const HOLD_DURATION_MS = 460;

function polar(r: number, deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [CX + r * Math.cos(rad), CY + r * Math.sin(rad)];
}

function arcPath(r: number, startDeg: number, endDeg: number): string {
  const span = endDeg - startDeg;
  if (span <= 0.3) return '';
  const safeEnd = span >= 359.6 ? startDeg + 359.6 : endDeg;
  const [x0, y0] = polar(r, startDeg);
  const [x1, y1] = polar(r, safeEnd);
  const large = safeEnd - startDeg > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function minToDeg(min: number): number {
  return ((((min % 1440) + 1440) % 1440) / 1440) * 360;
}

function calcSleepSpanMinutes(bedMin: number, wakeMin: number): number {
  let diff = wakeMin - bedMin;
  if (diff <= 0) diff += 1440;
  return diff;
}

// 96 precision quarter-hour ticks (Braun / Apple Watch Chrono geometry)
const TICKS = Array.from({ length: 96 }, (_, i) => {
  const deg = i * 3.75;
  const isCardinal = i % 24 === 0;
  const isHour = i % 4 === 0;
  const len = isCardinal ? 8.5 : isHour ? 5 : 2.5;
  const [x1, y1] = polar(TICK_OUTER, deg);
  const [x2, y2] = polar(TICK_OUTER - len, deg);
  return { i, deg, isCardinal, isHour, x1, y1, x2, y2 };
});

export const RhythmDial: React.FC<RhythmDialProps> = ({
  todayDate,
  nowMs,
  entries,
  activeCategory,
  isExplicitActive,
  bedTargetTime,
  wakeTargetTime,
  statusLabel,
  primaryText,
  secondaryText,
  actionLabel,
  onPrimaryTextTap,
  onActionConfirm,
  onChangeSleepWindow,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Rotary drag state for bedtime / wake handles
  const [draggingHandle, setDraggingHandle] = useState<'bed' | 'wake' | null>(
    null
  );
  const [draftBedMin, setDraftBedMin] = useState<number>(() =>
    parseHHMMToMinutes(bedTargetTime)
  );
  const [draftWakeMin, setDraftWakeMin] = useState<number>(() =>
    parseHHMMToMinutes(wakeTargetTime)
  );
  const lastDetentRef = useRef<number>(-1);

  useEffect(() => {
    if (!draggingHandle) {
      setDraftBedMin(parseHHMMToMinutes(bedTargetTime));
      setDraftWakeMin(parseHHMMToMinutes(wakeTargetTime));
    }
  }, [bedTargetTime, wakeTargetTime, draggingHandle]);

  // Press-and-hold 0.46s charge & lock on the recessed watch face itself
  const [holdProgress, setHoldProgress] = useState<number>(0);
  const [holdHint, setHoldHint] = useState<boolean>(false);
  const holdRafRef = useRef<number>(0);
  const holdStartRef = useRef<number>(0);
  const holdFiredRef = useRef<boolean>(false);
  const holdTickBucketRef = useRef<number>(0);
  const hintTimerRef = useRef<number>(0);

  const cancelHold = useCallback(
    (allowShortTapAction: boolean) => {
      if (holdRafRef.current) {
        window.cancelAnimationFrame(holdRafRef.current);
        holdRafRef.current = 0;
      }
      const elapsed = holdStartRef.current
        ? performance.now() - holdStartRef.current
        : 0;
      const wasCharging = holdStartRef.current > 0 && !holdFiredRef.current;
      holdStartRef.current = 0;
      setHoldProgress(0);

      if (allowShortTapAction && wasCharging) {
        if (onPrimaryTextTap && elapsed < 220) {
          onPrimaryTextTap();
          return;
        }
        playTactile('soft');
        setHoldHint(true);
        window.clearTimeout(hintTimerRef.current);
        hintTimerRef.current = window.setTimeout(() => setHoldHint(false), 1400);
      }
    },
    [onPrimaryTextTap]
  );

  useEffect(() => {
    return () => {
      if (holdRafRef.current) window.cancelAnimationFrame(holdRafRef.current);
      window.clearTimeout(hintTimerRef.current);
    };
  }, []);

  const beginHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setHoldHint(false);
    holdFiredRef.current = false;
    holdTickBucketRef.current = 0;
    holdStartRef.current = performance.now();
    playTactile('detent');

    const step = (ts: number) => {
      if (!holdStartRef.current) return;
      const elapsed = ts - holdStartRef.current;
      const p = Math.min(1, elapsed / HOLD_DURATION_MS);
      setHoldProgress(p);

      const bucket = Math.floor(p * 4);
      if (bucket > holdTickBucketRef.current && bucket < 4) {
        holdTickBucketRef.current = bucket;
        playTactile('hold', p);
      }

      if (p >= 1) {
        holdFiredRef.current = true;
        holdStartRef.current = 0;
        holdRafRef.current = 0;
        setHoldProgress(0);
        onActionConfirm();
        return;
      }
      holdRafRef.current = window.requestAnimationFrame(step);
    };
    holdRafRef.current = window.requestAnimationFrame(step);
  };

  const pointerToSnappedMin = useCallback(
    (clientX: number, clientY: number): number => {
      const svg = svgRef.current;
      if (!svg) return 0;
      const rect = svg.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const angleRad = Math.atan2(clientY - cy, clientX - cx);
      let deg = (angleRad * 180) / Math.PI + 90;
      if (deg < 0) deg += 360;
      const rawMin = (deg / 360) * 1440;
      return (Math.round(rawMin / 15) * 15) % 1440;
    },
    []
  );

  const handleKnobPointerDown =
    (which: 'bed' | 'wake') => (e: React.PointerEvent<SVGGElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingHandle(which);
      lastDetentRef.current = which === 'bed' ? draftBedMin : draftWakeMin;
      playTactile('tap');
    };

  const handleKnobPointerMove =
    (which: 'bed' | 'wake') => (e: React.PointerEvent<SVGGElement>) => {
      if (draggingHandle !== which) return;
      e.stopPropagation();
      const snapped = pointerToSnappedMin(e.clientX, e.clientY);
      if (snapped === lastDetentRef.current) return;

      const other = which === 'bed' ? draftWakeMin : draftBedMin;
      const span =
        which === 'bed'
          ? calcSleepSpanMinutes(snapped, other)
          : calcSleepSpanMinutes(other, snapped);
      if (span < 240 || span > 720) return;

      lastDetentRef.current = snapped;
      playTactile('detent');
      if (which === 'bed') setDraftBedMin(snapped);
      else setDraftWakeMin(snapped);
    };

  const handleKnobPointerUp =
    (which: 'bed' | 'wake') => (e: React.PointerEvent<SVGGElement>) => {
      if (draggingHandle !== which) return;
      e.stopPropagation();
      setDraggingHandle(null);
      const spanHours = Number(
        (calcSleepSpanMinutes(draftBedMin, draftWakeMin) / 60).toFixed(1)
      );
      playTactile('complete');
      onChangeSleepWindow?.(
        minutesToHHMM(draftBedMin),
        minutesToHHMM(draftWakeMin),
        spanHours
      );
    };

  const dayStart = useMemo(
    () => dayjs(`${todayDate} 00:00:00`).valueOf(),
    [todayDate]
  );
  const dayEnd = useMemo(
    () => dayjs(`${todayDate} 24:00:00`).valueOf(),
    [todayDate]
  );

  const nowD = dayjs(nowMs);
  const nowMin = nowD.hour() * 60 + nowD.minute() + nowD.second() / 60;
  const nowDeg = minToDeg(nowMin);
  const [needleOutX, needleOutY] = polar(TICK_OUTER + 2, nowDeg);
  const [needleInX, needleInY] = polar(RING_R - 7, nowDeg);

  const segments = useMemo(() => {
    const out: {
      id: string;
      category: ModuleKey;
      startMin: number;
      endMin: number;
      live: boolean;
    }[] = [];
    entries.forEach((entry) => {
      const s = Math.max(dayjs(entry.startAt).valueOf(), dayStart);
      const rawEnd = entry.endAt ? dayjs(entry.endAt).valueOf() : nowMs;
      const e = Math.min(rawEnd, dayEnd);
      if (e - s < 60_000) return;
      out.push({
        id: entry.id,
        category: entry.category,
        startMin: (s - dayStart) / 60_000,
        endMin: (e - dayStart) / 60_000,
        live: entry.endAt === null,
      });
    });
    return out;
  }, [entries, dayStart, dayEnd, nowMs]);

  const sleepArcs = useMemo(() => {
    const bDeg = minToDeg(draftBedMin);
    const wDeg = minToDeg(draftWakeMin);
    const arcs: string[] = [];
    if (bDeg > wDeg) {
      arcs.push(arcPath(RING_R, bDeg, 360));
      arcs.push(arcPath(RING_R, 0, wDeg));
    } else {
      arcs.push(arcPath(RING_R, bDeg, wDeg));
    }
    return arcs.filter(Boolean);
  }, [draftBedMin, draftWakeMin]);

  const [bedX, bedY] = polar(RING_R, minToDeg(draftBedMin));
  const [wakeX, wakeY] = polar(RING_R, minToDeg(draftWakeMin));
  const sleepSpanHours = (
    calcSleepSpanMinutes(draftBedMin, draftWakeMin) / 60
  ).toFixed(1);

  const chargeDeg = holdProgress * 360;
  const chargeArcPath =
    holdProgress > 0.005 ? arcPath(CHARGE_R, 0, chargeDeg) : '';

  return (
    <div className="today-kb-collapse relative flex-1 min-h-0 flex items-center justify-center w-full">
      <div className="relative aspect-square h-full max-h-[316px] max-w-[316px] w-auto flex items-center justify-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="w-full h-full overflow-visible touch-none"
          aria-label="24小时节律表盘"
        >
          {/* 96 Horological Quarter-Hour Ticks */}
          {TICKS.map((t) => {
            const litByCharge = holdProgress > 0 && t.deg <= chargeDeg;
            return (
              <line
                key={t.i}
                x1={t.x1.toFixed(2)}
                y1={t.y1.toFixed(2)}
                x2={t.x2.toFixed(2)}
                y2={t.y2.toFixed(2)}
                stroke={litByCharge ? 'var(--c-signal)' : 'var(--c-fg)'}
                strokeOpacity={
                  litByCharge
                    ? 0.95
                    : t.isCardinal
                      ? 0.5
                      : t.isHour
                        ? 0.25
                        : 0.11
                }
                strokeWidth={t.isCardinal ? 1.35 : t.isHour ? 0.95 : 0.7}
                strokeLinecap="round"
              />
            );
          })}

          {/* 4 Cardinal Hour Numerals (00, 06, 12, 18) */}
          {[
            { h: 0, label: '00' },
            { h: 6, label: '06' },
            { h: 12, label: '12' },
            { h: 18, label: '18' },
          ].map(({ h, label }) => {
            const [tx, ty] = polar(TICK_OUTER + 12, h * 15);
            return (
              <text
                key={h}
                x={tx}
                y={ty + 3}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="500"
                letterSpacing="0.06em"
                fill="var(--c-fg3)"
                className="font-chrono"
              >
                {label}
              </text>
            );
          })}

          {/* Recessed Matte Inner Dial Face */}
          <circle
            cx={CX}
            cy={CY}
            r={FACE_R}
            fill="var(--c-dial-face)"
            stroke="var(--c-line)"
            strokeWidth={0.9}
          />

          {/* Base precision track */}
          <circle
            cx={CX}
            cy={CY}
            r={RING_R}
            fill="none"
            stroke="var(--c-track)"
            strokeWidth={4}
          />

          {/* Recorded today segments (mineral tones) */}
          {segments.map((seg) => {
            const d = arcPath(
              RING_R,
              minToDeg(seg.startMin),
              minToDeg(seg.endMin)
            );
            if (!d) return null;
            return (
              <path
                key={seg.id}
                d={d}
                fill="none"
                stroke={MINERAL_TONE[seg.category]}
                strokeOpacity={seg.live ? 1 : 0.85}
                strokeWidth={seg.live ? 5.5 : 4.2}
                strokeLinecap="round"
              />
            );
          })}

          {/* Draggable Sleep Window Arc */}
          {sleepArcs.map((d, idx) => (
            <path
              key={`sleep_arc_${idx}`}
              d={d}
              fill="none"
              stroke={draggingHandle ? 'var(--c-signal)' : 'var(--c-fg)'}
              strokeOpacity={draggingHandle ? 0.88 : 0.28}
              strokeWidth={draggingHandle ? 3 : 1.4}
              strokeDasharray={draggingHandle ? undefined : '2 3.5'}
            />
          ))}

          {/* Press-and-Hold Charge Sweep Arc */}
          {chargeArcPath && (
            <path
              d={chargeArcPath}
              fill="none"
              stroke="var(--c-signal)"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          )}

          {/* Single Signal-Orange "Now" Needle */}
          <line
            x1={needleInX.toFixed(2)}
            y1={needleInY.toFixed(2)}
            x2={needleOutX.toFixed(2)}
            y2={needleOutY.toFixed(2)}
            stroke="var(--c-signal)"
            strokeWidth={2}
            strokeLinecap="round"
          />
          <circle cx={needleInX} cy={needleInY} r={2.2} fill="var(--c-signal)" />

          {/* Self-Evident Draggable Crown 1: Bedtime (Crescent Moon Glyph) */}
          <g
            transform={`translate(${bedX.toFixed(2)}, ${bedY.toFixed(2)})`}
            onPointerDown={handleKnobPointerDown('bed')}
            onPointerMove={handleKnobPointerMove('bed')}
            onPointerUp={handleKnobPointerUp('bed')}
            onPointerCancel={() => setDraggingHandle(null)}
            className="cursor-grab active:cursor-grabbing"
            role="slider"
            aria-label="拖动调整目标入睡时间"
          >
            <circle cx={0} cy={0} r={20} fill="transparent" />
            <circle
              cx={0}
              cy={0}
              r={draggingHandle === 'bed' ? 10 : 8.5}
              fill="var(--c-bg)"
              stroke={
                draggingHandle === 'bed' ? 'var(--c-signal)' : 'var(--c-fg)'
              }
              strokeWidth={1.6}
            />
            <path
              d="M 1.6 -3.3 A 3.6 3.6 0 1 0 1.6 3.3 A 2.7 2.7 0 1 1 1.6 -3.3 Z"
              fill={
                draggingHandle === 'bed' ? 'var(--c-signal)' : 'var(--c-fg)'
              }
            />
          </g>

          {/* Self-Evident Draggable Crown 2: Wake (Sun Glyph) */}
          <g
            transform={`translate(${wakeX.toFixed(2)}, ${wakeY.toFixed(2)})`}
            onPointerDown={handleKnobPointerDown('wake')}
            onPointerMove={handleKnobPointerMove('wake')}
            onPointerUp={handleKnobPointerUp('wake')}
            onPointerCancel={() => setDraggingHandle(null)}
            className="cursor-grab active:cursor-grabbing"
            role="slider"
            aria-label="拖动调整目标起床时间"
          >
            <circle cx={0} cy={0} r={20} fill="transparent" />
            <circle
              cx={0}
              cy={0}
              r={draggingHandle === 'wake' ? 10 : 8.5}
              fill={
                draggingHandle === 'wake'
                  ? 'var(--c-signal)'
                  : 'var(--c-solid-bg)'
              }
              stroke={
                draggingHandle === 'wake'
                  ? 'var(--c-signal)'
                  : 'var(--c-solid-bg)'
              }
              strokeWidth={1.5}
            />
            <circle cx={0} cy={0} r={2.3} fill="var(--c-solid-fg)" />
            <circle
              cx={0}
              cy={0}
              r={4.5}
              fill="none"
              stroke="var(--c-solid-fg)"
              strokeWidth={0.9}
              strokeDasharray="1.1 1.6"
            />
          </g>
        </svg>

        {/* Physical Press-and-Hold Inner Watch Face (No Floating HTML Pill Button) */}
        <button
          type="button"
          onPointerDown={draggingHandle ? undefined : beginHold}
          onPointerUp={() => cancelHold(true)}
          onPointerCancel={() => cancelHold(false)}
          onContextMenu={(e) => e.preventDefault()}
          aria-label={`${statusLabel}，${actionLabel}`}
          className="absolute inset-[19.5%] rounded-full flex flex-col items-center justify-center text-center cursor-pointer touch-none select-none outline-none"
          style={{
            transform:
              holdProgress > 0
                ? `scale(${(1 - holdProgress * 0.045).toFixed(3)})`
                : 'scale(1)',
            transition:
              holdProgress > 0
                ? 'none'
                : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {draggingHandle ? (
            <>
              <span
                className="text-[11px] font-medium tracking-[0.06em]"
                style={{ color: 'var(--c-signal)' }}
              >
                {draggingHandle === 'bed' ? '入睡时间' : '起床时间'}
              </span>
              <span
                className="mt-1.5 text-[32px] leading-none font-chrono tracking-[-0.02em]"
                style={{ color: 'var(--c-fg)' }}
              >
                {minutesToHHMM(draftBedMin)}–{minutesToHHMM(draftWakeMin)}
              </span>
              <span
                className="mt-2 text-[13px] font-chrono"
                style={{ color: 'var(--c-fg2)' }}
              >
                睡眠 {sleepSpanHours} 小时
              </span>
            </>
          ) : (
            <>
              <span
                className="text-[11px] tracking-[0.04em] flex items-center gap-1.5"
                style={{ color: 'var(--c-fg2)' }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: isExplicitActive
                      ? MINERAL_TONE[activeCategory]
                      : 'var(--c-fg3)',
                  }}
                />
                {statusLabel}
              </span>

              <span
                className="mt-2 text-[48px] leading-none font-chrono tracking-[-0.025em]"
                style={{ color: 'var(--c-fg)' }}
              >
                {primaryText}
              </span>

              <span
                className="mt-2 text-[11px] font-chrono max-w-[162px] truncate"
                style={{
                  color: holdHint ? 'var(--c-signal)' : 'var(--c-fg2)',
                }}
              >
                {holdHint
                  ? '继续按住'
                  : holdProgress > 0
                    ? `${Math.round(holdProgress * 100)}%`
                    : secondaryText}
              </span>

              <span
                className="mt-4 inline-flex items-center gap-1.5 text-[11px] tracking-[0.04em]"
                style={{
                  color:
                    holdProgress > 0
                      ? 'var(--c-signal)'
                      : isExplicitActive
                        ? 'var(--c-fg)'
                        : 'var(--c-fg3)',
                }}
              >
                <span
                  className="w-1 h-1 rounded-full transition-colors"
                  style={{
                    backgroundColor:
                      holdProgress > 0 || isExplicitActive
                        ? 'var(--c-signal)'
                        : 'var(--c-fg3)',
                  }}
                />
                {actionLabel}
              </span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
