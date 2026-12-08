import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import dayjs from 'dayjs';
import { AnimatePresence, motion } from 'framer-motion';
import { Minus, Plus, X } from 'lucide-react';
import { useRoutine } from '../context/RoutineContext';
import {
  type DailyReview,
  type DayMode,
  type LearningPlan,
  type LifeDimension,
} from '../types/routine';
import {
  computeDaySummary,
  getDayMode,
  minutesToHHMM,
  parseHHMMToMinutes,
  todayStr,
} from '../utils/routineEngine';
import { playTactile } from '../utils/tactile';
import { MINERAL_TONE } from '../components/routine/DayDistributionBar';

interface ReconcileSheetProps {
  open: boolean;
  onClose: () => void;
  onSleepAfterSave?: () => void;
  date?: string;
}

const QUICK_SMILES: readonly string[] = [
  '喝到好喝的',
  '看到好风景',
  '按节奏完成',
];

export const ReconcileSheet: React.FC<ReconcileSheetProps> = ({
  open,
  onClose,
  onSleepAfterSave,
  date,
}) => {
  const { state, reconcileDayQuickly } = useRoutine();

  const targetDate = date || todayStr();
  const existingReview = state.dailyReviews.find(
    (r: DailyReview) => r.date === targetDate
  );

  const summary = useMemo(
    () => computeDaySummary(targetDate, state.timeEntries),
    [targetDate, state.timeEntries]
  );

  const activePlans = useMemo(
    () => state.learningPlans.filter((p: LearningPlan) => p.status === 'active'),
    [state.learningPlans]
  );

  const preselectedFromEntries = useMemo<string[]>(() => {
    const dayStart = dayjs(`${targetDate} 00:00:00`).valueOf();
    const dayEnd = dayjs(`${targetDate} 24:00:00`).valueOf();
    return state.timeEntries
      .filter((e) => {
        if (e.category !== 'life' || !e.lifeDimensionId) return false;
        const s = dayjs(e.startAt).valueOf();
        return s >= dayStart && s < dayEnd;
      })
      .map((e) => e.lifeDimensionId as string);
  }, [state.timeEntries, targetDate]);

  const [dayMode, setDayMode] = useState<DayMode>(() =>
    getDayMode(targetDate, state.settings)
  );
  const [sleepHours, setSleepHours] = useState<number>(8);
  const [wakeTime, setWakeTime] = useState<string>('07:30');
  const [workHours, setWorkHours] = useState<number>(8);
  const [workEndTime, setWorkEndTime] = useState<string>('18:00');
  const [learnMinutes, setLearnMinutes] = useState<number>(30);
  const [selectedLife, setSelectedLife] = useState<string[]>([]);
  const [showAllDims, setShowAllDims] = useState<boolean>(false);
  const [smile, setSmile] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    const mode = getDayMode(targetDate, state.settings);
    setDayMode(mode);

    const initSleepH =
      summary.sleepMinutes > 0
        ? Number((Math.round((summary.sleepMinutes / 60) * 2) / 2).toFixed(1))
        : state.settings.sleepTargetHours;
    setSleepHours(Math.min(11, Math.max(4, initSleepH)));

    const rawWake =
      summary.wakeTimeMinutes !== null
        ? minutesToHHMM(summary.wakeTimeMinutes)
        : state.settings.wakeTargetTime;
    setWakeTime(rawWake);

    const initWorkH =
      mode === 'holiday'
        ? 0
        : summary.workMinutes > 0
          ? Number((Math.round((summary.workMinutes / 60) * 2) / 2).toFixed(1))
          : state.settings.workTargetHours;
    setWorkHours(Math.min(12, Math.max(0, initWorkH)));

    setWorkEndTime(
      summary.workEndMinutes !== null
        ? minutesToHHMM(summary.workEndMinutes)
        : '18:00'
    );

    const initLearnM =
      summary.learnMinutes > 0
        ? Math.round(summary.learnMinutes / 15) * 15
        : activePlans[0]?.defaultMinutes
          ? Math.round(activePlans[0].defaultMinutes / 15) * 15
          : 30;
    setLearnMinutes(Math.min(180, Math.max(0, initLearnM)));

    const baseLife = existingReview ? existingReview.lifeDimensionIds : [];
    setSelectedLife(
      Array.from(new Set([...baseLife, ...preselectedFromEntries]))
    );
    setShowAllDims(false);
    setSmile(existingReview?.smile || '');
  }, [
    open,
    targetDate,
    state.settings,
    summary,
    existingReview,
    preselectedFromEntries,
    activePlans,
  ]);

  const effectiveWorkHours = dayMode === 'holiday' ? 0 : workHours;
  const autoLifeHours = Math.max(
    0,
    Number((24 - sleepHours - effectiveWorkHours - learnMinutes / 60).toFixed(1))
  );

  const focusedDims = state.lifeDimensions.filter((d) => d.focused);
  const otherDims = state.lifeDimensions.filter((d) => !d.focused);
  const visibleDims = showAllDims
    ? state.lifeDimensions
    : focusedDims.length > 0
      ? focusedDims
      : state.lifeDimensions.slice(0, 4);

  const toggleLife = (id: string) => {
    playTactile('detent');
    setSelectedLife((prev: string[]) =>
      prev.includes(id)
        ? prev.filter((item: string) => item !== id)
        : [...prev, id]
    );
  };

  const stepWakeTime = (deltaMin: number) => {
    playTactile('detent');
    const cur = parseHHMMToMinutes(wakeTime);
    const next = (((cur + deltaMin) % 1440) + 1440) % 1440;
    setWakeTime(minutesToHHMM(next));
  };

  const commitSave = (goToSleep: boolean) => {
    reconcileDayQuickly({
      date: targetDate,
      dayMode,
      sleepHours,
      wakeTime,
      workHours: effectiveWorkHours,
      workEndTime,
      learnMinutes,
      learnPlanId: activePlans[0]?.id,
      lifeDimensionIds: selectedLife,
      smile,
      mood: 4,
    });
    onClose();
    if (goToSleep && onSleepAfterSave) {
      onSleepAfterSave();
      return;
    }
    playTactile('complete');
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="收尾"
          data-scrollable="true"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 380, damping: 38 }}
          className="fixed inset-0 z-50 overflow-y-auto overscroll-contain"
          style={{
            backgroundColor: 'var(--c-bg)',
            color: 'var(--c-fg)',
          }}
        >
          <div className="max-w-[430px] mx-auto min-h-full flex flex-col justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.5rem))] gap-5">
            <div className="space-y-5">
              {/* Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="text-[20px] font-medium tracking-[-0.02em]">
                    收尾
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      playTactile('detent');
                      const next: DayMode =
                        dayMode === 'holiday' ? 'workday' : 'holiday';
                      setDayMode(next);
                      if (next === 'workday' && workHours === 0) {
                        setWorkHours(state.settings.workTargetHours);
                      }
                    }}
                    className="text-[13px] cursor-pointer"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    {dayjs(targetDate).format('M月D日')} ·{' '}
                    {dayMode === 'holiday' ? '休息日' : '工作日'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playTactile('soft');
                    onClose();
                  }}
                  aria-label="关闭"
                  className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 1. Unified 24h Bar + Matte Hardware Steppers */}
              <section className="well-tray rounded-[20px] p-4 space-y-3.5">
                <div className="space-y-1.5">
                  <div
                    className="flex items-center justify-end text-[11px]"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    <span className="font-chrono">24h</span>
                  </div>
                  <div
                    className="w-full h-[5px] rounded-full overflow-hidden flex gap-[1.5px]"
                    style={{ backgroundColor: 'var(--c-track)' }}
                  >
                    {sleepHours > 0 && (
                      <div
                        style={{
                          width: `${(sleepHours / 24) * 100}%`,
                          backgroundColor: MINERAL_TONE.sleep,
                        }}
                        className="h-full first:rounded-l-full"
                      />
                    )}
                    {effectiveWorkHours > 0 && (
                      <div
                        style={{
                          width: `${(effectiveWorkHours / 24) * 100}%`,
                          backgroundColor: MINERAL_TONE.work,
                        }}
                        className="h-full"
                      />
                    )}
                    {learnMinutes > 0 && (
                      <div
                        style={{
                          width: `${(learnMinutes / 1440) * 100}%`,
                          backgroundColor: MINERAL_TONE.learn,
                        }}
                        className="h-full"
                      />
                    )}
                    {autoLifeHours > 0 && (
                      <div
                        style={{
                          width: `${(autoLifeHours / 24) * 100}%`,
                          backgroundColor: MINERAL_TONE.life,
                        }}
                        className="h-full last:rounded-r-full"
                      />
                    )}
                  </div>
                </div>

                <div
                  className="divide-y"
                  style={{ borderColor: 'var(--c-line)' }}
                >
                  {/* Sleep */}
                  <div
                    className="py-3 flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-[6px] h-[6px] rounded-full"
                        style={{ backgroundColor: MINERAL_TONE.sleep }}
                      />
                      <span className="text-[15px] font-medium">睡眠</span>
                      <button
                        type="button"
                        onClick={() => stepWakeTime(30)}
                        className="px-2.5 py-0.5 rounded-full key-cap text-[11px] font-chrono cursor-pointer"
                      >
                        {wakeTime} 起
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          setSleepHours((h) =>
                            Math.max(4, Number((h - 0.5).toFixed(1)))
                          );
                        }}
                        className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-11 text-center text-[15px] font-chrono">
                        {sleepHours}h
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          setSleepHours((h) =>
                            Math.min(11, Number((h + 0.5).toFixed(1)))
                          );
                        }}
                        className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Work */}
                  <div
                    className="py-3 flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-[6px] h-[6px] rounded-full"
                        style={{ backgroundColor: MINERAL_TONE.work }}
                      />
                      <span className="text-[15px] font-medium">工作</span>
                    </div>
                    {dayMode === 'holiday' ? (
                      <span
                        className="text-[13px]"
                        style={{ color: 'var(--c-fg2)' }}
                      >
                        休息
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            playTactile('detent');
                            setWorkHours((h) =>
                              Math.max(0, Number((h - 0.5).toFixed(1)))
                            );
                          }}
                          className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-11 text-center text-[15px] font-chrono">
                          {workHours}h
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            playTactile('detent');
                            setWorkHours((h) =>
                              Math.min(12, Number((h + 0.5).toFixed(1)))
                            );
                          }}
                          className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Learn */}
                  <div
                    className="py-3 flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-[6px] h-[6px] rounded-full"
                        style={{ backgroundColor: MINERAL_TONE.learn }}
                      />
                      <span className="text-[15px] font-medium">学习</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          setLearnMinutes((m) => Math.max(0, m - 15));
                        }}
                        className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-11 text-center text-[15px] font-chrono">
                        {learnMinutes}m
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          setLearnMinutes((m) => Math.min(180, m + 15));
                        }}
                        className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Life */}
                  <div
                    className="pt-3 pb-0.5 flex items-center justify-between"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-[6px] h-[6px] rounded-full"
                        style={{ backgroundColor: MINERAL_TONE.life }}
                      />
                      <span className="text-[15px] font-medium">生活</span>
                      <span
                        className="text-[11px]"
                        style={{ color: 'var(--c-fg3)' }}
                      >
                        自动
                      </span>
                    </div>
                    <span className="text-[15px] font-chrono pr-2">
                      {autoLifeHours}h
                    </span>
                  </div>
                </div>
              </section>

              {/* 2. Optional Life Dimensions */}
              <section className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span
                    className="text-[13px]"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    生活分类
                  </span>
                  {otherDims.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        playTactile('soft');
                        setShowAllDims((v) => !v);
                      }}
                      className="text-[13px] cursor-pointer"
                      style={{ color: 'var(--c-fg2)' }}
                    >
                      {showAllDims ? '收起' : '全部'}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {visibleDims.map((dim: LifeDimension) => {
                    const on = selectedLife.includes(dim.id);
                    return (
                      <button
                        key={dim.id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => toggleLife(dim.id)}
                        className={`h-9 px-3.5 rounded-full text-[13px] font-medium cursor-pointer ${
                          on ? 'key-solid' : 'key-cap'
                        }`}
                      >
                        {dim.nameZh}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Optional Smile */}
              <section className="space-y-2">
                <div className="text-[13px] px-1" style={{ color: 'var(--c-fg2)' }}>
                  今天的好事
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_SMILES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        playTactile('detent');
                        setSmile(s);
                      }}
                      className={`px-3 py-1.5 rounded-full text-[13px] cursor-pointer ${
                        smile === s ? 'key-solid font-medium' : 'key-cap'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <input
                  value={smile}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSmile(e.target.value)
                  }
                  placeholder="写一句"
                  className="field-input h-10 px-3.5 text-[16px] md:text-[13px]"
                />
              </section>
            </div>

            {/* Bottom Actions */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => commitSave(true)}
                className="w-full h-12 rounded-full key-solid text-[15px] font-medium cursor-pointer"
              >
                去睡觉
              </button>
              <button
                type="button"
                onClick={() => commitSave(false)}
                className="w-full h-10 rounded-full text-[13px] cursor-pointer"
                style={{ color: 'var(--c-fg2)' }}
              >
                保存
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
