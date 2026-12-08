import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, Minus, Plus } from 'lucide-react';
import { useCurrentUserProfile } from '@lark-apaas/client-toolkit/hooks/useCurrentUserProfile';
import { useRoutine } from '../context/RoutineContext';
import type { LifeDimension, ModuleKey } from '../types/routine';
import {
  calcBedTimeFromWake,
  minutesToHHMM,
  parseHHMMToMinutes,
} from '../utils/routineEngine';
import { playTactile } from '../utils/tactile';
import { MINERAL_TONE } from '../components/routine/DayDistributionBar';

interface OnboardingFlowProps {
  mode?: 'initial' | 'replay';
  onCloseReplay?: () => void;
}

const CURRENT_WAKE_CHOICES: readonly string[] = [
  '07:00',
  '08:00',
  '09:00',
  '10:00',
  '12:00',
  '14:00',
];

const DEMO_MODULES: readonly { key: ModuleKey; label: string }[] = [
  { key: 'sleep', label: '睡眠' },
  { key: 'work', label: '工作' },
  { key: 'learn', label: '学习' },
  { key: 'life', label: '生活' },
];

const HOLD_MS = 460;

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  mode = 'initial',
  onCloseReplay,
}) => {
  const { state, sessionUser, completeOnboarding } = useRoutine();
  const userProfile = useCurrentUserProfile();

  const displayName =
    userProfile?.name || sessionUser?.userName || '';

  const [step, setStep] = useState<number>(mode === 'replay' ? 2 : 0);
  const [currentWake, setCurrentWake] = useState<string>('09:00');
  const [sleepHours, setSleepHours] = useState<number>(
    state.settings.sleepTargetHours || 8
  );
  const [workHours, setWorkHours] = useState<number>(
    state.settings.workTargetHours || 8
  );
  const [focusedIds, setFocusedIds] = useState<string[]>(() => {
    const existing = state.lifeDimensions
      .filter((d: LifeDimension) => d.focused)
      .map((d: LifeDimension) => d.id);
    return existing.length > 0
      ? existing
      : ['dim_family', 'dim_friends', 'dim_health', 'dim_hobbies'];
  });
  const [addStarterRoutine, setAddStarterRoutine] = useState<boolean>(true);

  // Interactive gesture practice state (Step 2)
  const [holdMastered, setHoldMastered] = useState<boolean>(false);
  const [holdProgress, setHoldProgress] = useState<number>(0);
  const [railMastered, setRailMastered] = useState<boolean>(false);
  const [demoModule, setDemoModule] = useState<ModuleKey>('life');
  const demoRailRef = useRef<HTMLDivElement | null>(null);
  const demoScrubbingRef = useRef<boolean>(false);
  const demoLastIdxRef = useRef<number>(-1);

  const holdRafRef = useRef<number>(0);
  const holdStartRef = useRef<number>(0);
  const holdFiredRef = useRef<boolean>(false);
  const holdBucketRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (holdRafRef.current) window.cancelAnimationFrame(holdRafRef.current);
    };
  }, []);

  const curMin = parseHHMMToMinutes(currentWake);
  // Gently shift 30m earlier if waking past 08:30 (or extreme inverted past midnight 00:00–04:30)
  const shouldNudgeEarlier = curMin > 8 * 60 + 30 || curMin < 4 * 60 + 30;
  const firstTargetMin = shouldNudgeEarlier
    ? (curMin - 30 + 1440) % 1440
    : curMin;
  const firstTargetWake = minutesToHHMM(firstTargetMin);
  const bedTime = calcBedTimeFromWake(firstTargetWake, sleepHours);

  const stepCurrentWake = (deltaMin: number) => {
    playTactile('detent');
    const next = (((curMin + deltaMin) % 1440) + 1440) % 1440;
    setCurrentWake(minutesToHHMM(next));
  };

  const cancelMiniHold = useCallback(() => {
    if (holdRafRef.current) {
      window.cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = 0;
    }
    holdStartRef.current = 0;
    setHoldProgress(0);
  }, []);

  const startMiniHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    holdFiredRef.current = false;
    holdBucketRef.current = 0;
    holdStartRef.current = performance.now();
    playTactile('detent');

    const tick = (ts: number) => {
      if (!holdStartRef.current) return;
      const p = Math.min(1, (ts - holdStartRef.current) / HOLD_MS);
      setHoldProgress(p);
      const b = Math.floor(p * 4);
      if (b > holdBucketRef.current && b < 4) {
        holdBucketRef.current = b;
        playTactile('hold', p);
      }
      if (p >= 1) {
        holdFiredRef.current = true;
        holdStartRef.current = 0;
        holdRafRef.current = 0;
        setHoldProgress(0);
        setHoldMastered(true);
        playTactile('complete');
        return;
      }
      holdRafRef.current = window.requestAnimationFrame(tick);
    };
    holdRafRef.current = window.requestAnimationFrame(tick);
  };

  const railIndexFromX = (clientX: number): number => {
    const rect = demoRailRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const rel = Math.max(
      0,
      Math.min(0.9999, (clientX - rect.left) / rect.width)
    );
    return Math.floor(rel * DEMO_MODULES.length);
  };

  const handleDemoRailDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    demoScrubbingRef.current = true;
    const idx = railIndexFromX(e.clientX);
    demoLastIdxRef.current = idx;
    setDemoModule(DEMO_MODULES[idx].key);
    setRailMastered(true);
    playTactile('detent');
  };

  const handleDemoRailMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!demoScrubbingRef.current) return;
    const idx = railIndexFromX(e.clientX);
    if (idx !== demoLastIdxRef.current) {
      demoLastIdxRef.current = idx;
      setDemoModule(DEMO_MODULES[idx].key);
      setRailMastered(true);
      playTactile('detent');
    }
  };

  const handleDemoRailUp = () => {
    demoScrubbingRef.current = false;
    demoLastIdxRef.current = -1;
  };

  const toggleDim = (id: string) => {
    playTactile('detent');
    setFocusedIds((prev: string[]) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((item: string) => item !== id)
          : prev
        : [...prev, id]
    );
  };

  const handleFinish = () => {
    playTactile('ceremony');
    if (mode === 'replay') {
      onCloseReplay?.();
      return;
    }

    const targets: Record<string, number> = {};
    focusedIds.forEach((id: string) => {
      targets[id] = 2;
    });

    completeOnboarding(
      {
        sleepTargetHours: sleepHours,
        wakeTargetTime: firstTargetWake,
        bedTargetTime: bedTime,
        workTargetHours: workHours,
        learnMinMinutes: 30,
        learnMaxMinutes: 90,
      },
      focusedIds,
      targets,
      [],
      addStarterRoutine
        ? {
            title: `每天 ${firstTargetWake} 前起床`,
            module: 'sleep',
            checkType: 'wakeBefore',
            targetValue: firstTargetWake,
            cueWhen: `当 ${firstTargetWake} 闹钟响起`,
            actionThen: '不刷手机，立刻起身拉开窗帘',
          }
        : undefined
    );
  };

  const focusedNames = state.lifeDimensions
    .filter((d: LifeDimension) => focusedIds.includes(d.id))
    .map((d: LifeDimension) => d.nameZh)
    .slice(0, 4)
    .join('、');

  const totalSteps = 4;
  const chargeStrokeDash = 2 * Math.PI * 24;

  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden"
      style={{ backgroundColor: 'var(--c-outer)' }}
    >
      <div
        className="w-full max-w-[430px] h-full md:h-[min(844px,96dvh)] md:rounded-[38px] border-0 md:border flex flex-col justify-between px-6 pt-[max(1.4rem,env(safe-area-inset-top))] pb-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.5rem))] relative overflow-hidden"
        style={{
          background: 'var(--c-bg-grad)',
          color: 'var(--c-fg)',
          borderColor: 'var(--c-line)',
        }}
      >
        {/* Top Progress Header */}
        <header className="relative z-10 shrink-0 space-y-3">
          <div className="grid grid-cols-4 gap-1.5">
            {Array.from({ length: totalSteps }, (_, idx: number) => (
              <span
                key={idx}
                className="h-[2.5px] rounded-full transition-colors duration-300"
                style={{
                  backgroundColor:
                    idx <= step ? 'var(--c-signal)' : 'var(--c-track)',
                }}
              />
            ))}
          </div>

          <div className="flex items-center justify-between h-7">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => {
                  playTactile('soft');
                  setStep((s) => Math.max(0, s - 1));
                }}
                aria-label="上一步"
                className="h-7 px-2.5 -ml-2 rounded-full text-[12px] flex items-center gap-1 cursor-pointer active:opacity-60"
                style={{ color: 'var(--c-fg2)' }}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>上一步</span>
              </button>
            ) : (
              <span
                className="text-[12px]"
                style={{ color: 'var(--c-fg2)' }}
              >
                {displayName ? `你好，${displayName}` : '初次见面'}
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                playTactile('soft');
                if (mode === 'replay') {
                  onCloseReplay?.();
                } else {
                  setStep(3);
                }
              }}
              className="text-[12px] cursor-pointer active:opacity-60"
              style={{ color: 'var(--c-fg3)' }}
            >
              {mode === 'replay' ? '关闭' : step < 3 ? '跳过' : ''}
            </button>
          </div>
        </header>

        {/* Center Stage */}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-center py-3">
          <AnimatePresence mode="wait" initial={false}>
            {step === 0 && (
              <motion.div
                key="step-0"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="space-y-6"
              >
                <div className="space-y-1.5">
                  <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-[1.3]">
                    你一般几点起床？
                  </h1>
                  <p
                    className="text-[13px] leading-relaxed"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    选你最近真实的起床时间就好
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {CURRENT_WAKE_CHOICES.map((t: string) => {
                    const active = currentWake === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          setCurrentWake(t);
                        }}
                        className={`h-9 rounded-[12px] text-[13px] font-chrono cursor-pointer ${
                          active ? 'key-solid font-medium' : 'key-cap'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="well-tray rounded-[18px] divide-y px-4"
                  style={{ borderColor: 'var(--c-line)' }}
                >
                  {/* Full 24h Custom Wake Time Stepper (no 12:00 ceiling!) */}
                  <div
                    className="py-2.5 flex items-center justify-between"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <span className="text-[13px] font-medium">自定义起床</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="提前 15 分钟"
                        onClick={() => stepCurrentWake(-15)}
                        className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span
                        className="w-12 text-center text-[15px] font-chrono font-medium"
                        style={{ color: 'var(--c-signal)' }}
                      >
                        {currentWake}
                      </span>
                      <button
                        type="button"
                        aria-label="延后 15 分钟"
                        onClick={() => stepCurrentWake(15)}
                        className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Ideal Sleep Duration Stepper */}
                  <div
                    className="py-2.5 flex items-center justify-between"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <span className="text-[13px] font-medium">
                      每晚理想睡眠
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="减少睡眠目标"
                        onClick={() => {
                          playTactile('detent');
                          setSleepHours((h) =>
                            Math.max(6.5, Number((h - 0.5).toFixed(1)))
                          );
                        }}
                        className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-12 text-center text-[15px] font-chrono">
                        {sleepHours}h
                      </span>
                      <button
                        type="button"
                        aria-label="增加睡眠目标"
                        onClick={() => {
                          playTactile('detent');
                          setSleepHours((h) =>
                            Math.min(9.5, Number((h + 0.5).toFixed(1)))
                          );
                        }}
                        className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div
                    className="py-2.5 text-[11px] leading-relaxed"
                    style={{
                      borderColor: 'var(--c-line)',
                      color: 'var(--c-fg2)',
                    }}
                  >
                    第一周目标：
                    <span
                      className="font-chrono font-medium"
                      style={{ color: 'var(--c-signal)' }}
                    >
                      {firstTargetWake}
                    </span>{' '}
                    起床
                  </div>
                </div>
              </motion.div>
            )}

            {step === 1 && (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                <div className="space-y-1.5">
                  <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-[1.3]">
                    你想多花时间在哪些事上？
                  </h1>
                  <p
                    className="text-[13px] leading-relaxed"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    选 3–4 个
                  </p>
                </div>

                {/* Work Hours Stepper */}
                <div className="well-tray rounded-[18px] px-4 py-3 flex items-center justify-between">
                  <div className="text-[13px] font-medium">工作日时长</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="减少工作时长"
                      onClick={() => {
                        playTactile('detent');
                        setWorkHours((h) =>
                          Math.max(4, Number((h - 0.5).toFixed(1)))
                        );
                      }}
                      className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-11 text-center text-[15px] font-chrono">
                      {workHours}h
                    </span>
                    <button
                      type="button"
                      aria-label="增加工作时长"
                      onClick={() => {
                        playTactile('detent');
                        setWorkHours((h) =>
                          Math.min(11, Number((h + 0.5).toFixed(1)))
                        );
                      }}
                      className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Focus Life Dimensions */}
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between px-0.5">
                    <span className="text-[13px] font-medium">
                      生活分类
                    </span>
                    <span
                      className="text-[11px] font-chrono"
                      style={{ color: 'var(--c-fg3)' }}
                    >
                      已选 {focusedIds.length} 项
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {state.lifeDimensions.map((dim: LifeDimension) => {
                      const on = focusedIds.includes(dim.id);
                      return (
                        <button
                          key={dim.id}
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          onClick={() => toggleDim(dim.id)}
                          className={`h-9 px-3.5 rounded-full text-[13px] cursor-pointer ${
                            on ? 'key-solid font-medium' : 'key-cap'
                          }`}
                        >
                          {dim.nameZh}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Starter Routine Opt-in */}
                {mode === 'initial' && (
                  <div className="well-tray rounded-[16px] px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium truncate">
                        第一个习惯
                      </div>
                      <div
                        className="text-[11px] mt-0.5 font-chrono"
                        style={{ color: 'var(--c-fg2)' }}
                      >
                        每天 {firstTargetWake} 前起床
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={addStarterRoutine}
                      onClick={() => {
                        playTactile('detent');
                        setAddStarterRoutine((v) => !v);
                      }}
                      className="w-11 h-6 rounded-full p-0.5 shrink-0 cursor-pointer transition-colors"
                      style={{
                        backgroundColor: addStarterRoutine
                          ? 'var(--c-signal)'
                          : 'var(--c-track)',
                      }}
                    >
                      <span
                        className="block w-5 h-5 rounded-full transition-transform duration-200"
                        style={{
                          backgroundColor: '#FFFFFF',
                          transform: addStarterRoutine
                            ? 'translateX(20px)'
                            : 'translateX(0px)',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.28)',
                        }}
                      />
                    </button>
                  </div>
                )}
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <div>
                  <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-[1.3]">
                    试一下
                  </h1>
                </div>

                {/* Practice 1: Press and Hold */}
                <div className="well-tray rounded-[18px] p-3.5 flex items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[13px] font-medium">
                      <span>长按表盘：开始 / 结束</span>
                      {holdMastered && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[11px]"
                          style={{ color: 'var(--c-signal)' }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          已掌握
                        </span>
                      )}
                    </div>
                    <div
                      className="text-[11px] leading-relaxed"
                      style={{ color: 'var(--c-fg2)' }}
                    >
                      按住圆面半秒
                    </div>
                  </div>

                  <button
                    type="button"
                    onPointerDown={startMiniHold}
                    onPointerUp={cancelMiniHold}
                    onPointerCancel={cancelMiniHold}
                    onContextMenu={(e) => e.preventDefault()}
                    aria-label="长按半秒练习"
                    className="relative w-14 h-14 rounded-full key-cap shrink-0 flex items-center justify-center touch-none select-none cursor-pointer"
                    style={{
                      transform:
                        holdProgress > 0
                          ? `scale(${(1 - holdProgress * 0.08).toFixed(3)})`
                          : 'scale(1)',
                    }}
                  >
                    <svg
                      viewBox="0 0 56 56"
                      className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                    >
                      <circle
                        cx={28}
                        cy={28}
                        r={24}
                        fill="none"
                        stroke="var(--c-signal)"
                        strokeWidth={2.5}
                        strokeDasharray={chargeStrokeDash}
                        strokeDashoffset={chargeStrokeDash * (1 - holdProgress)}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span
                      className="text-[11px] font-medium"
                      style={{
                        color: holdMastered
                          ? 'var(--c-signal)'
                          : 'var(--c-fg)',
                      }}
                    >
                      {holdMastered ? '好了' : '按住'}
                    </span>
                  </button>
                </div>

                {/* Practice 2: Tap or Scrub 4-Module Dock */}
                <div className="well-tray rounded-[18px] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-medium">
                      点按或横滑切换
                    </span>
                    {railMastered && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[11px]"
                        style={{ color: 'var(--c-signal)' }}
                      >
                        <Check className="w-3.5 h-3.5" />
                        已掌握
                      </span>
                    )}
                  </div>

                  <div
                    ref={demoRailRef}
                    onPointerDown={handleDemoRailDown}
                    onPointerMove={handleDemoRailMove}
                    onPointerUp={handleDemoRailUp}
                    onPointerCancel={handleDemoRailUp}
                    className="p-1 rounded-[14px] grid grid-cols-4 gap-1 touch-none cursor-ew-resize select-none"
                    style={{ backgroundColor: 'var(--c-track)' }}
                  >
                    {DEMO_MODULES.map((m) => {
                      const active = demoModule === m.key;
                      return (
                        <div
                          key={m.key}
                          className={`relative py-2 rounded-[10px] flex items-center justify-center gap-1 text-[13px] ${
                            active ? 'key-cap font-medium' : ''
                          }`}
                          style={{
                            color: active ? 'var(--c-fg)' : 'var(--c-fg2)',
                          }}
                        >
                          <span
                            className="w-[5px] h-[5px] rounded-full"
                            style={{ backgroundColor: MINERAL_TONE[m.key] }}
                          />
                          <span>{m.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Visual Hint 3: Moon / Sun Crowns + Evening Wrap-Up */}
                <div
                  className="well-tray rounded-[16px] px-3.5 py-3 flex items-center justify-between gap-3 text-[11px]"
                  style={{ color: 'var(--c-fg2)' }}
                >
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--c-bg)',
                        border: '1.5px solid var(--c-fg)',
                      }}
                    >
                      <svg viewBox="-6 -6 12 12" className="w-3.5 h-3.5">
                        <path
                          d="M 1.6 -3.3 A 3.6 3.6 0 1 0 1.6 3.3 A 2.7 2.7 0 1 1 1.6 -3.3 Z"
                          fill="var(--c-fg)"
                        />
                      </svg>
                    </span>
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center"
                      style={{ backgroundColor: 'var(--c-solid-bg)' }}
                    >
                      <svg viewBox="-6 -6 12 12" className="w-3.5 h-3.5">
                        <circle cx={0} cy={0} r={2.3} fill="var(--c-solid-fg)" />
                      </svg>
                    </span>
                  </div>
                  <span className="leading-relaxed">
                    拖动表圈月/日旋钮可调作息，睡前点「收尾」补记。
                  </span>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="step-3"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                <div>
                  <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-[1.3]">
                    准备好了
                  </h1>
                </div>

                {/* 3-Step Daily Loop */}
                <div
                  className="well-tray rounded-[18px] divide-y px-4"
                  style={{ borderColor: 'var(--c-line)' }}
                >
                  <div
                    className="py-3 flex items-baseline gap-3"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <span
                      className="text-[13px] font-medium shrink-0"
                      style={{ color: 'var(--c-signal)' }}
                    >
                      白天
                    </span>
                    <span className="text-[13px] leading-relaxed">
                      点模块开始计时
                    </span>
                  </div>
                  <div
                    className="py-3 flex items-baseline gap-3"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <span
                      className="text-[13px] font-medium shrink-0"
                      style={{ color: 'var(--c-signal)' }}
                    >
                      睡前
                    </span>
                    <span className="text-[13px] leading-relaxed">
                      点「收尾」记一下今天
                    </span>
                  </div>
                  <div
                    className="py-3 flex items-baseline gap-3"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <span
                      className="text-[13px] font-medium shrink-0"
                      style={{ color: 'var(--c-signal)' }}
                    >
                      每周
                    </span>
                    <span className="text-[13px] leading-relaxed">
                      在「节律」看趋势和习惯
                    </span>
                  </div>
                </div>

                {/* Personalized Summary Card */}
                {mode === 'initial' && (
                  <div className="well-tray rounded-[16px] px-4 py-3 space-y-1.5 text-[13px]">
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--c-fg2)' }}>起步作息</span>
                      <span className="font-chrono font-medium">
                        {bedTime} 睡 – {firstTargetWake} 起（{sleepHours}h）
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--c-fg2)' }}>工作日与生活</span>
                      <span className="truncate max-w-[190px]">
                        <span className="font-chrono">{workHours}h</span> ·{' '}
                        {focusedNames}
                      </span>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom Primary CTA */}
        <div className="relative z-10 shrink-0 pt-2">
          {step < totalSteps - 1 ? (
            <button
              type="button"
              onClick={() => {
                playTactile('tap');
                setStep((s) => s + 1);
              }}
              className="w-full h-12 rounded-full key-solid text-[15px] font-medium cursor-pointer"
            >
              {step === 2 && !holdMastered && !railMastered
                ? '跳过'
                : '下一步'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="w-full h-12 rounded-full key-solid text-[15px] font-medium cursor-pointer"
            >
              {mode === 'replay' ? '回到今日' : '开始'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
