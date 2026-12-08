import React, { useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { Check, Clock, Plus, X } from 'lucide-react';
import { useRoutine } from '../context/RoutineContext';
import {
  MODULE_META,
  type Adjustment,
  type AdjustmentCheck,
  type DailyReview,
  type LifeDimension,
  type ModuleKey,
} from '../types/routine';
import {
  computeDaySummary,
  computeWeeklyMetrics,
  formatDuration,
  generateRecommendations,
  getAdjustmentStats,
  getDayTargets,
  minutesToHHMM,
  parseHHMMToMinutes,
  todayStr,
} from '../utils/routineEngine';
import { playTactile } from '../utils/tactile';
import { ambientAudio } from '../utils/ambientAudio';
import { BackfillSheet } from '../components/routine/BackfillSheet';
import { BottomSheet } from '../components/routine/BottomSheet';
import { ENDEL_MODULE, RhythmDial } from '../components/routine/RhythmDial';
import { ModuleRail, type RailItem } from '../components/routine/ModuleRail';
import {
  CeremonyOverlay,
  type CeremonyState,
} from '../components/routine/CeremonyOverlay';
import { ReconcileSheet } from './ReconcileSheet';

interface TodayPageProps {
  onGoAdjust?: () => void;
  onOpenModelSettings?: () => void;
  externalOpenReconcileSignal?: number;
  externalOpenBackfillSignal?: number;
}

function formatTimerClock(totalSeconds: number): string {
  const abs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatCompactHours(minutes: number): string {
  if (minutes <= 0) return '0m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Number((minutes / 60).toFixed(1));
  return `${h}h`;
}

const WEEKDAY_NAMES: readonly string[] = [
  '周日',
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
];

export const TodayPage: React.FC<TodayPageProps> = ({
  onGoAdjust,
  onOpenModelSettings,
  externalOpenReconcileSignal = 0,
  externalOpenBackfillSignal = 0,
}) => {
  const {
    state,
    activeEntry,
    setDayMode,
    updateSettings,
    addLifeDimension,
    deleteLifeDimension,
    startCheckIn,
    endCheckIn,
    resolveStaleEntry,
    toggleManualAdjustmentCheck,
  } = useRoutine();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showElapsed, setShowElapsed] = useState<boolean>(true);
  const [reconcileOpen, setReconcileOpen] = useState<boolean>(false);
  const [backfillOpen, setBackfillOpen] = useState<boolean>(false);
  const [lifePickerOpen, setLifePickerOpen] = useState<boolean>(false);
  const [customLifeTag, setCustomLifeTag] = useState<string>('');
  const [staleEndHHMM, setStaleEndHHMM] = useState<string>('18:30');
  const [ceremony, setCeremony] = useState<CeremonyState | null>(null);
  const [ambientOn, setAmbientOn] = useState<boolean>(() =>
    ambientAudio.isEnabled()
  );

  const pullStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (externalOpenReconcileSignal > 0) {
      setReconcileOpen(true);
    }
  }, [externalOpenReconcileSignal]);

  useEffect(() => {
    if (externalOpenBackfillSignal > 0) {
      setBackfillOpen(true);
    }
  }, [externalOpenBackfillSignal]);

  useEffect(() => {
    return ambientAudio.subscribe(setAmbientOn);
  }, []);

  useEffect(() => {
    const interval = activeEntry ? 1000 : 15000;
    const id = window.setInterval(() => setNowMs(Date.now()), interval);
    return () => window.clearInterval(id);
  }, [activeEntry]);

  const today = todayStr();
  const weekdayLabel = WEEKDAY_NAMES[dayjs(today).day()];

  const targets = useMemo(
    () => getDayTargets(today, state.settings),
    [today, state.settings]
  );
  const isHoliday = targets.mode === 'holiday';

  const summary = useMemo(
    () =>
      computeDaySummary(
        today,
        state.timeEntries,
        new Date(nowMs).toISOString()
      ),
    [today, state.timeEntries, nowMs]
  );

  const weeklyMetrics = useMemo(
    () => computeWeeklyMetrics(today, state),
    [today, state]
  );
  const topRecommendation = useMemo(
    () => generateRecommendations(weeklyMetrics, state)[0] ?? null,
    [weeklyMetrics, state]
  );

  const todayReview = state.dailyReviews.find(
    (r: DailyReview) => r.date === today
  );

  const nowD = dayjs(nowMs);
  const nowMinOfDay = nowD.hour() * 60 + nowD.minute();
  const eveningStartMin = parseHHMMToMinutes(state.settings.eveningStartTime);
  const isEvening = nowMinOfDay >= eveningStartMin || nowMinOfDay < 4 * 60;

  const practicingAdjustments = state.adjustments.filter(
    (a: Adjustment) => a.status === 'practicing'
  );

  const focusAdjustment = useMemo(() => {
    if (practicingAdjustments.length === 0) return null;
    const undone = practicingAdjustments.find(
      (a) =>
        !state.adjustmentChecks.some(
          (c: AdjustmentCheck) =>
            c.adjustmentId === a.id && c.date === today && c.done
        )
    );
    return undone ?? practicingAdjustments[0];
  }, [practicingAdjustments, state.adjustmentChecks, today]);

  const focusStats = useMemo(
    () =>
      focusAdjustment ? getAdjustmentStats(focusAdjustment, today, state) : null,
    [focusAdjustment, today, state]
  );

  const focusDoneToday = Boolean(
    focusAdjustment &&
      state.adjustmentChecks.some(
        (c: AdjustmentCheck) =>
          c.adjustmentId === focusAdjustment.id && c.date === today && c.done
      )
  );

  const isStaleEntry =
    activeEntry !== null &&
    nowMs - dayjs(activeEntry.startAt).valueOf() > 16 * 3600 * 1000;

  const currentModule: ModuleKey =
    activeEntry && !isStaleEntry ? activeEntry.category : 'life';
  const isExplicitActive = activeEntry !== null && !isStaleEntry;

  const activeElapsedSec = activeEntry
    ? Math.max(
        0,
        Math.floor((nowMs - dayjs(activeEntry.startAt).valueOf()) / 1000)
      )
    : 0;
  const activePlannedTotalSec =
    activeEntry && activeEntry.plannedEndAt
      ? Math.max(
          60,
          Math.floor(
            (dayjs(activeEntry.plannedEndAt).valueOf() -
              dayjs(activeEntry.startAt).valueOf()) /
              1000
          )
        )
      : 3600;
  const activeRemainingSec = activePlannedTotalSec - activeElapsedSec;
  const isOvertime = isExplicitActive && activeRemainingSec < 0;

  const activeLifeDim =
    activeEntry && activeEntry.lifeDimensionId
      ? state.lifeDimensions.find(
          (d: LifeDimension) => d.id === activeEntry.lifeDimensionId
        )
      : null;

  const handleToggleAmbient = () => {
    const next = ambientAudio.toggle(currentModule);
    playTactile(next ? 'start' : 'soft');
  };

  const handleWakeUp = () => {
    if (!activeEntry) return;
    const durMin = Math.max(1, Math.round(activeElapsedSec / 60));
    playTactile('ceremony');
    endCheckIn(new Date(nowMs).toISOString());

    const baseline = weeklyMetrics.medianWakeMinutes;
    let comparison = `目标 ${state.settings.wakeTargetTime} 起床`;
    if (baseline !== null) {
      const diff = Math.round(baseline - nowMinOfDay);
      if (diff > 3) {
        comparison = `比近 7 天早 ${diff} 分钟`;
      } else if (diff < -3) {
        comparison = `近 7 天平均 ${minutesToHHMM(baseline)}`;
      } else {
        comparison = `和近 7 天一致`;
      }
    }

    setCeremony({
      kind: 'sunrise',
      title: '早安',
      headline: `${nowD.format('HH:mm')} 起床 · 睡了 ${formatDuration(durMin)}`,
      comparison,
    });
  };

  const handleEndSession = () => {
    playTactile('complete');
    endCheckIn();
  };

  const handleModuleSelect = (category: ModuleKey) => {
    if (isExplicitActive && activeEntry.category === category) {
      if (category === 'sleep') {
        handleWakeUp();
      } else if (category === 'life') {
        playTactile('tap');
        setLifePickerOpen(true);
      } else {
        handleEndSession();
      }
      return;
    }

    if (category === 'life') {
      if (isExplicitActive) {
        handleEndSession();
        return;
      }
      playTactile('start');
      setShowElapsed(true);
      startCheckIn('life');
      return;
    }

    playTactile('start');
    setShowElapsed(true);
    startCheckIn(category);
  };

  const handleDialConfirm = () => {
    if (isExplicitActive) {
      if (activeEntry.category === 'sleep') {
        handleWakeUp();
      } else if (activeEntry.category === 'life') {
        playTactile('tap');
        setLifePickerOpen(true);
      } else {
        handleEndSession();
      }
      return;
    }
    if (isEvening && !todayReview) {
      playTactile('complete');
      setReconcileOpen(true);
      return;
    }
    playTactile('complete');
    setLifePickerOpen(true);
  };

  const handleSleepWindowChange = (
    bedHHMM: string,
    wakeHHMM: string,
    sleepHours: number
  ) => {
    updateSettings({
      bedTargetTime: bedHHMM,
      wakeTargetTime: wakeHHMM,
      sleepTargetHours: Math.max(
        6,
        Math.min(10, Math.round(sleepHours * 2) / 2)
      ),
    });
  };

  const handleSleepAfterReconcile = () => {
    playTactile('ceremony');
    startCheckIn('sleep');
    const expectedWake = dayjs(nowMs)
      .add(state.settings.sleepTargetHours, 'hour')
      .format('HH:mm');
    setCeremony({
      kind: 'nightfall',
      title: '晚安',
      headline: '',
      comparison: `目标 ${state.settings.wakeTargetTime} 起床`,
    });
  };

  const handleResolveStale = () => {
    if (!activeEntry) return;
    const baseDate = dayjs(activeEntry.startAt).format('YYYY-MM-DD');
    let endCandidate = dayjs(`${baseDate} ${staleEndHHMM}:00`);
    if (!endCandidate.isAfter(dayjs(activeEntry.startAt))) {
      endCandidate = endCandidate.add(1, 'day');
    }
    playTactile('complete');
    resolveStaleEntry(activeEntry.id, endCandidate.toISOString());
  };

  const lifeMinutesActual = summary.lifeMinutes ?? summary.autoLifeMinutes;

  const dialProps = useMemo(() => {
    if (isExplicitActive && activeEntry) {
      const mod = ENDEL_MODULE[activeEntry.category];
      const primary =
        activeEntry.category === 'sleep' || showElapsed
          ? formatTimerClock(activeElapsedSec)
          : isOvertime
            ? `+${formatTimerClock(Math.abs(activeRemainingSec))}`
            : formatTimerClock(activeRemainingSec);

      const prefix = activeLifeDim ? `${activeLifeDim.nameZh} · ` : '';

      const secondary =
        activeEntry.category === 'sleep'
          ? `目标起床 ${state.settings.wakeTargetTime}`
          : showElapsed
            ? `${prefix}${dayjs(activeEntry.startAt).format('HH:mm')} 开始`
            : `${prefix}预计 ${dayjs(activeEntry.plannedEndAt).format('HH:mm')}`;

      return {
        statusLabel:
          activeEntry.category === 'sleep'
            ? '睡眠中'
            : isOvertime
              ? `${mod.label}超时`
              : `正在${mod.label}`,
        primaryText: primary,
        secondaryText: secondary,
        actionLabel:
          activeEntry.category === 'sleep'
            ? '长按起床'
            : activeEntry.category === 'life'
              ? '长按切换'
              : `长按结束${mod.label}`,
        onPrimaryTextTap:
          activeEntry.category === 'sleep'
            ? undefined
            : () => {
                playTactile('detent');
                setShowElapsed((v) => !v);
              },
      };
    }

    return {
      statusLabel: '此刻生活',
      primaryText: nowD.format('HH:mm'),
      secondaryText:
        lifeMinutesActual > 0
          ? `今日生活 ${formatCompactHours(lifeMinutesActual)}`
          : `作息 ${state.settings.bedTargetTime}–${state.settings.wakeTargetTime}`,
      actionLabel: isEvening && !todayReview ? '长按收尾' : '长按记生活',
      onPrimaryTextTap: undefined,
    };
  }, [
    isExplicitActive,
    activeEntry,
    showElapsed,
    activeElapsedSec,
    isOvertime,
    activeRemainingSec,
    activeLifeDim,
    state.settings.wakeTargetTime,
    state.settings.bedTargetTime,
    nowD,
    lifeMinutesActual,
    isEvening,
    todayReview,
  ]);

  const railItems: RailItem[] = [
    {
      key: 'sleep',
      valueText: formatCompactHours(summary.sleepMinutes),
    },
    {
      key: 'work',
      valueText:
        isHoliday && summary.workMinutes === 0
          ? '休息'
          : formatCompactHours(summary.workMinutes),
      muted: isHoliday && currentModule !== 'work' && summary.workMinutes === 0,
    },
    {
      key: 'learn',
      valueText: formatCompactHours(summary.learnMinutes),
    },
    {
      key: 'life',
      valueText: formatCompactHours(lifeMinutesActual),
    },
  ];

  const onPullDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pullStartYRef.current = e.clientY;
  };
  const onPullUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null) return;
    const dy = e.clientY - pullStartYRef.current;
    pullStartYRef.current = null;
    if (dy < -24) {
      playTactile('tap');
      setReconcileOpen(true);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col justify-between gap-2">
      {/* Layer 1: Quiet Editorial Header (2 items only) */}
      <header className="shrink-0 flex items-center justify-between pt-0.5">
        <div className="flex items-baseline gap-2.5">
          <h1
            className="text-[20px] font-medium tracking-[-0.02em] leading-none"
            style={{ color: 'var(--c-fg)' }}
          >
            {dayjs(today).format('M月D日')}
          </h1>
          <button
            type="button"
            onClick={() => {
              playTactile('detent');
              setDayMode(today, isHoliday ? 'workday' : 'holiday');
            }}
            className="text-[13px] cursor-pointer active:opacity-60 transition-opacity"
            style={{ color: 'var(--c-fg2)' }}
          >
            {weekdayLabel} · {isHoliday ? '休息日' : '工作日'}
          </button>
        </div>

        <button
          type="button"
          onClick={handleToggleAmbient}
          aria-pressed={ambientOn}
          className="h-7 px-1 text-[13px] cursor-pointer flex items-center gap-1.5 active:opacity-60 transition-opacity"
          style={{
            color: ambientOn ? 'var(--c-fg)' : 'var(--c-fg2)',
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full transition-colors"
            style={{
              backgroundColor: ambientOn ? 'var(--c-signal)' : 'var(--c-fg3)',
            }}
          />
          <span>白噪音</span>
        </button>
      </header>

      {/* Layer 2: Hero 24h Horological Instrument */}
      <RhythmDial
        todayDate={today}
        nowMs={nowMs}
        entries={state.timeEntries}
        activeCategory={currentModule}
        isExplicitActive={isExplicitActive}
        bedTargetTime={state.settings.bedTargetTime}
        wakeTargetTime={state.settings.wakeTargetTime}
        statusLabel={dialProps.statusLabel}
        primaryText={dialProps.primaryText}
        secondaryText={dialProps.secondaryText}
        actionLabel={dialProps.actionLabel}
        onPrimaryTextTap={dialProps.onPrimaryTextTap}
        onActionConfirm={handleDialConfirm}
        onChangeSleepWindow={handleSleepWindowChange}
      />

      {/* Layer 3: Unified 24h Rhythm Dock (Distribution Bar + 4 Tactile Chambers) */}
      <ModuleRail
        nowMs={nowMs}
        sleepMinutes={summary.sleepMinutes}
        workMinutes={summary.workMinutes}
        learnMinutes={summary.learnMinutes}
        lifeMinutes={lifeMinutesActual}
        items={railItems}
        activeKey={currentModule}
        onSelect={handleModuleSelect}
      />

      {/* Layer 4: Quiet Footer Strip (Active Routine + Wrap-Up Trigger, also swipeable up) */}
      <div
        onPointerDown={onPullDown}
        onPointerUp={onPullUp}
        className="shrink-0 flex items-center justify-between gap-2.5 pt-0.5 touch-pan-y"
      >
        <div className="min-w-0 flex-1 flex items-center gap-2">
          {focusAdjustment && focusAdjustment.checkType === 'manual' ? (
            <button
              type="button"
              onClick={() => {
                playTactile(focusDoneToday ? 'soft' : 'complete');
                toggleManualAdjustmentCheck(focusAdjustment.id, today);
              }}
              aria-label={focusDoneToday ? '取消今日打卡' : '今日打卡'}
              className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center cursor-pointer transition-colors ${
                focusDoneToday ? 'key-solid' : 'key-cap'
              }`}
            >
              {focusDoneToday && <Check className="w-3 h-3" />}
            </button>
          ) : (
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: focusDoneToday
                  ? 'var(--c-signal)'
                  : 'var(--c-fg3)',
              }}
            />
          )}

          <button
            type="button"
            onClick={() => {
              playTactile('tap');
              onGoAdjust?.();
            }}
            className="min-w-0 flex-1 flex items-center justify-between gap-2 text-left cursor-pointer active:opacity-65"
          >
            <span
              className="text-[13px] truncate"
              style={{ color: 'var(--c-fg)' }}
            >
              {focusAdjustment
                ? focusAdjustment.title
                : topRecommendation
                  ? topRecommendation.title
                  : '添加习惯'}
            </span>
            {focusStats && (
              <div
                className="flex items-center gap-1 shrink-0"
                aria-label="近7天进度"
              >
                {focusStats.last7Dots.map((done: boolean, i: number) => (
                  <span
                    key={i}
                    className="w-[5px] h-[5px] rounded-full"
                    style={{
                      backgroundColor: done
                        ? 'var(--c-signal)'
                        : 'var(--c-track)',
                    }}
                  />
                ))}
              </div>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              playTactile('tap');
              setBackfillOpen(true);
            }}
            className="h-8 px-1.5 text-[13px] cursor-pointer active:opacity-60"
            style={{ color: 'var(--c-fg2)' }}
          >
            补记
          </button>
          <button
            type="button"
            onClick={() => {
              playTactile('tap');
              setReconcileOpen(true);
            }}
            className="h-8 px-3.5 rounded-full key-cap text-[13px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            {isEvening && !todayReview && (
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: 'var(--c-signal)' }}
              />
            )}
            <span>{todayReview ? '已收尾' : '收尾'}</span>
          </button>
        </div>
      </div>

      {/* Bottom Sheet: Optional Life Dimension & Custom Tag Picker */}
      <BottomSheet
        open={lifePickerOpen}
        onOpenChange={setLifePickerOpen}
        title="在做什么"
      >
        <div className="space-y-3 pt-1">
          <button
            type="button"
            onClick={() => {
              playTactile('start');
              setShowElapsed(true);
              startCheckIn('life');
              setLifePickerOpen(false);
            }}
            className="w-full h-10 rounded-full key-solid text-[13px] font-medium cursor-pointer"
          >
            跳过
          </button>

          <div className="grid grid-cols-3 gap-2">
            {state.lifeDimensions.map((dim: LifeDimension) => (
              <div key={dim.id} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    playTactile('start');
                    setShowElapsed(true);
                    startCheckIn('life', { lifeDimensionId: dim.id });
                    setLifePickerOpen(false);
                  }}
                  className="w-full py-2.5 px-2 rounded-[14px] key-cap text-[13px] font-medium cursor-pointer truncate"
                >
                  {dim.nameZh}
                </button>
                {dim.isCustom && (
                  <button
                    type="button"
                    aria-label={`删除${dim.nameZh}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      playTactile('soft');
                      deleteLifeDimension(dim.id);
                    }}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full key-cap flex items-center justify-center cursor-pointer"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex gap-2 pt-1">
            <input
              type="text"
              value={customLifeTag}
              onChange={(e) => setCustomLifeTag(e.target.value)}
              placeholder="自定义"
              className="field-input h-9 px-3 text-[13px] flex-1"
            />
            <button
              type="button"
              disabled={!customLifeTag.trim()}
              onClick={() => {
                const name = customLifeTag.trim();
                if (!name) return;
                const created = addLifeDimension(name);
                setCustomLifeTag('');
                playTactile('start');
                setShowElapsed(true);
                startCheckIn('life', { lifeDimensionId: created.id });
                setLifePickerOpen(false);
              }}
              className="h-9 px-3.5 rounded-[12px] key-cap text-[13px] font-medium flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>添加</span>
            </button>
          </div>
        </div>
      </BottomSheet>

      <BackfillSheet
        open={backfillOpen}
        onOpenChange={setBackfillOpen}
        onOpenAIConfig={onOpenModelSettings}
      />

      {/* Bottom Sheet: Stale (>16h) Entry Recovery */}
      <BottomSheet
        open={isStaleEntry}
        onOpenChange={() => {
          // Keep open until resolved
        }}
        title={`补填「${activeEntry ? MODULE_META[activeEntry.category].label : ''}」结束时间`}
      >
        <div className="space-y-3 pt-1">
          <div
            className="flex items-center gap-2 text-[13px]"
            style={{ color: 'var(--c-fg2)' }}
          >
            <Clock className="w-4 h-4" />
            <span className="font-chrono">
              从{' '}
              {activeEntry
                ? dayjs(activeEntry.startAt).format('M月D日 HH:mm')
                : ''}{' '}
              开始
            </span>
          </div>
          <input
            value={staleEndHHMM}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setStaleEndHHMM(e.target.value)
            }
            placeholder="例如 18:30"
            className="field-input h-11 px-3.5 text-[15px] font-chrono"
          />
          <button
            type="button"
            onClick={handleResolveStale}
            className="w-full h-11 rounded-full key-solid text-[15px] font-medium cursor-pointer"
          >
            确认结束
          </button>
        </div>
      </BottomSheet>

      {/* Full-Screen Evening Reconcile / Wrap-up Sheet */}
      <ReconcileSheet
        open={reconcileOpen}
        onClose={() => setReconcileOpen(false)}
        onSleepAfterSave={handleSleepAfterReconcile}
      />

      {/* Dawn / Nightfall Ceremony */}
      <CeremonyOverlay
        ceremony={ceremony}
        onDismiss={() => {
          playTactile('soft');
          setCeremony(null);
        }}
      />
    </div>
  );
};
