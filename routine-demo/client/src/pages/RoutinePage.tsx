import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Cloud,
  Download,
  LogOut,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCurrentUserProfile } from '@lark-apaas/client-toolkit/hooks/useCurrentUserProfile';
import { useRoutine } from '../context/RoutineContext';
import { ambientAudio } from '../utils/ambientAudio';
import { getAIProviderLabel, isAIConfigured, loadAIConfig } from '../utils/aiClient';
import {
  COACH_SOUL_PRESET_LABELS,
  type LifeDimension,
  type ReviewDay,
} from '../types/routine';
import {
  calcBedTimeFromWake,
  exportEntriesToCsv,
  minutesToHHMM,
  parseHHMMToMinutes,
  todayStr,
} from '../utils/routineEngine';
import {
  isTactileSoundEnabled,
  playTactile,
  setTactileSoundEnabled,
} from '../utils/tactile';
import {
  CIRCADIAN_THEMES,
  PHASE_CYCLE,
  type PhaseOverride,
} from '../utils/circadianTheme';
import { AIConfigSheet } from '../components/routine/AIConfigSheet';
import { BottomSheet } from '../components/routine/BottomSheet';
import { CoachSoulSheet } from '../components/routine/CoachSoulSheet';
import { DanKoeSheet } from '../components/routine/DanKoeSheet';
import { PushSettingsSheet } from '../components/routine/PushSettingsSheet';

interface RoutinePageProps {
  phaseOverride: PhaseOverride;
  onChangePhaseOverride: (next: PhaseOverride) => void;
  onReplayGuide: () => void;
  externalOpenAiSignal?: number;
}

const REVIEW_DAY_SHORT: Record<ReviewDay, string> = {
  sunday: '周日',
  saturday: '周六',
  monday: '周一',
};

/**
 * Pure 2-Concept "Me" Page (Direction 1) with unified hardware controls
 * (zero stock shadcn Slider / Select / Switch skin).
 */
export const RoutinePage: React.FC<RoutinePageProps> = ({
  phaseOverride,
  onChangePhaseOverride,
  onReplayGuide,
  externalOpenAiSignal = 0,
}) => {
  const {
    state,
    sessionUser,
    syncStatus,
    syncNow,
    logoutFeishu,
    loadPreset,
    resetAllData,
    simulateStaleEntry,
    simulateDayMoment,
    updateSettings,
    updateLifeDimension,
    addLifeDimension,
    deleteLifeDimension,
  } = useRoutine();
  const userProfile = useCurrentUserProfile();
  const displayName =
    userProfile?.name || sessionUser?.userName || '飞书用户';
  const avatarUrl = userProfile?.avatar || '';
  const initials = displayName.slice(0, 1).toUpperCase();
  const syncLabel =
    syncStatus === 'syncing'
      ? '同步中'
      : syncStatus === 'error'
        ? '重试同步'
        : '已同步';

  const today = todayStr();
  const focusedDims = state.lifeDimensions.filter(
    (d: LifeDimension) => d.focused
  );

  const [activeSettingSheet, setActiveSettingSheet] = useState<
    'northstar' | 'life' | 'direction' | 'prefs' | 'push' | 'ai' | 'soul' | null
  >(null);
  const [aiStatusTick, setAiStatusTick] = useState<number>(0);
  const [customLifeTag, setCustomLifeTag] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    isTactileSoundEnabled()
  );
  const [ambientEnabled, setAmbientEnabled] = useState<boolean>(() =>
    ambientAudio.isEnabled()
  );

  useEffect(() => {
    if (externalOpenAiSignal > 0) {
      setActiveSettingSheet('ai');
    }
  }, [externalOpenAiSignal]);

  useEffect(() => {
    return ambientAudio.subscribe(setAmbientEnabled);
  }, []);

  const handleExportCsv = () => {
    const csv = exportEntriesToCsv(state);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `routine-export-${today}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    playTactile('complete');
    toast.success('已导出');
  };

  const stepWakeTarget = (deltaMin: number) => {
    playTactile('detent');
    const cur = parseHHMMToMinutes(state.settings.wakeTargetTime);
    const next = (((cur + deltaMin) % 1440) + 1440) % 1440;
    const nextStr = minutesToHHMM(next);
    updateSettings({
      wakeTargetTime: nextStr,
      bedTargetTime: calcBedTimeFromWake(
        nextStr,
        state.settings.sleepTargetHours
      ),
    });
  };

  const stepEveningStart = (deltaMin: number) => {
    playTactile('detent');
    const cur = parseHHMMToMinutes(state.settings.eveningStartTime);
    const next = Math.max(19 * 60, Math.min(23 * 60 + 30, cur + deltaMin));
    updateSettings({ eveningStartTime: minutesToHHMM(next) });
  };

  const [resetArmed, setResetArmed] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);

  const showDemoSwitcher =
    Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV) ||
    (typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('demo'));

  return (
    <div
      data-scrollable="true"
      className="flex-1 min-h-0 flex flex-col justify-between gap-3 overflow-y-auto overscroll-contain no-scrollbar pb-2"
      style={{ color: 'var(--c-fg)' }}
    >
      <div className="space-y-3">
        <header className="flex items-baseline justify-between pt-0.5">
          <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-none">
            我的
          </h1>
        </header>

        {/* Feishu Identity & Cloud Sync Anchor Bar */}
        <div className="well-tray rounded-[18px] px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="w-8 h-8 rounded-full object-cover shrink-0"
                style={{ border: '1px solid var(--c-line)' }}
              />
            ) : (
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-[13px] font-medium shrink-0"
                style={{
                  backgroundColor: 'var(--c-solid-bg)',
                  color: 'var(--c-solid-fg)',
                }}
              >
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[13px] font-medium truncate">
                {displayName}
              </div>
              <button
                type="button"
                onClick={() => {
                  void syncNow();
                }}
                className="flex items-center gap-1 text-[11px] cursor-pointer active:opacity-60"
                style={{
                  color:
                    syncStatus === 'error'
                      ? 'var(--c-signal)'
                      : 'var(--c-fg2)',
                }}
              >
                <Cloud className="w-3 h-3" />
                <span>{syncLabel}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void logoutFeishu();
            }}
            className="h-7 px-1 text-[11px] flex items-center gap-1 shrink-0 cursor-pointer active:opacity-60"
            style={{ color: 'var(--c-fg2)' }}
          >
            <LogOut className="w-3 h-3" />
            <span>切换账号</span>
          </button>
        </div>

        {/* Section: Rhythm Structure & Preferences */}
        <section className="space-y-2">
          <div className="px-1 text-[11px]" style={{ color: 'var(--c-fg2)' }}>
            设置
          </div>
          <div
            className="well-tray rounded-[18px] divide-y px-4"
            style={{ borderColor: 'var(--c-line)' }}
          >
            <button
              type="button"
              onClick={() => {
                setActiveSettingSheet('northstar');
              }}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">作息目标</span>
              <span
                className="text-[11px] font-chrono flex items-center gap-1"
                style={{ color: 'var(--c-fg2)' }}
              >
                睡 {state.settings.sleepTargetHours} · 工{' '}
                {state.settings.workTargetHours} · 起{' '}
                {state.settings.wakeTargetTime}
                <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSettingSheet('life');
              }}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">生活分类</span>
              <span
                className="text-[11px] flex items-center gap-1 truncate max-w-[175px]"
                style={{ color: 'var(--c-fg2)' }}
              >
                {focusedDims.map((d: LifeDimension) => d.nameZh).join('、') ||
                  '未选'}
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSettingSheet('direction');
              }}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">方向</span>
              <span
                className="text-[11px] flex items-center gap-1 truncate max-w-[175px]"
                style={{ color: 'var(--c-fg2)' }}
              >
                {state.settings.identity?.monthlyBoss ||
                  state.settings.identity?.identityStatement ||
                  '未设置'}
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSettingSheet('push');
              }}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">通知</span>
              <span
                className="text-[11px] flex items-center gap-1"
                style={{ color: 'var(--c-fg2)' }}
              >
                {state.settings.push?.browserNotify ? '已开启' : '未开启'}
                <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSettingSheet('ai');
              }}
              data-ai-tick={aiStatusTick}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">模型</span>
              <span
                className="text-[11px] flex items-center gap-1"
                style={{ color: 'var(--c-fg2)' }}
              >
                {isAIConfigured()
                  ? getAIProviderLabel(loadAIConfig())
                  : '未配置'}
                <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSettingSheet('soul');
              }}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">教练风格</span>
              <span
                className="text-[11px] flex items-center gap-1"
                style={{ color: 'var(--c-fg2)' }}
              >
                {COACH_SOUL_PRESET_LABELS[state.settings.coachSoul?.preset ?? 'sharp']}
                <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSettingSheet('prefs');
              }}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">外观与声音</span>
              <span
                className="text-[11px] flex items-center gap-1"
                style={{ color: 'var(--c-fg2)' }}
              >
                {phaseOverride === 'auto'
                  ? '自动'
                  : CIRCADIAN_THEMES[phaseOverride].label}
                <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onReplayGuide();
              }}
              className="w-full py-2.5 flex items-center justify-between text-left cursor-pointer active:opacity-65 transition-opacity"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">查看引导</span>
              <ChevronRight
                className="w-3.5 h-3.5 opacity-60"
                style={{ color: 'var(--c-fg2)' }}
              />
            </button>
          </div>
        </section>

        <div className="pt-1 flex justify-center">
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-8 px-3 text-[11px] flex items-center gap-1.5 cursor-pointer active:opacity-60"
            style={{ color: 'var(--c-fg3)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出 CSV</span>
          </button>
        </div>
      </div>

      {/* Direction Sheet */}
      <DanKoeSheet
        open={activeSettingSheet === 'direction'}
        onOpenChange={(open: boolean) => {
          if (!open) setActiveSettingSheet(null);
        }}
        onOpenAIConfig={() => setActiveSettingSheet('ai')}
      />

      {/* Push Strategy & Feishu Card Channel Sheet */}
      <PushSettingsSheet
        open={activeSettingSheet === 'push'}
        onOpenChange={(open: boolean) => {
          if (!open) setActiveSettingSheet(null);
        }}
      />

      {/* Universal OpenAI-Compatible AI Config Sheet */}
      <AIConfigSheet
        open={activeSettingSheet === 'ai'}
        onOpenChange={(open: boolean) => {
          if (!open) setActiveSettingSheet(null);
        }}
        onSaved={() => setAiStatusTick((t) => t + 1)}
      />

      {/* Coach Soul / Style Config Sheet */}
      <CoachSoulSheet
        open={activeSettingSheet === 'soul'}
        onOpenChange={(open: boolean) => {
          if (!open) setActiveSettingSheet(null);
        }}
        onOpenAIConfig={() => setActiveSettingSheet('ai')}
      />

      {/* Bottom Sheet: 24h Target Structure (Custom Tactile Hardware Steppers) */}
      <BottomSheet
        open={activeSettingSheet === 'northstar'}
        onOpenChange={(open: boolean) => {
          if (!open) setActiveSettingSheet(null);
        }}
        title="作息目标"
      >
        <div className="space-y-4 pt-1">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { label: '标准 8+8+8', wake: '07:30', sleep: 8, work: 8, sp: false },
                { label: '早起 06:30', wake: '06:30', sleep: 8, work: 8, sp: false },
                { label: '弹性自由', wake: '08:30', sleep: 8, work: 6, sp: true },
              ] as const
            ).map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  playTactile('detent');
                  updateSettings({
                    wakeTargetTime: preset.wake,
                    sleepTargetHours: preset.sleep,
                    bedTargetTime: calcBedTimeFromWake(
                      preset.wake,
                      preset.sleep
                    ),
                    workTargetHours: preset.work,
                    workSpecial: preset.sp,
                  });
                }}
                className="py-2.5 px-2 rounded-[14px] key-cap text-[12px] font-medium cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div
            className="well-tray rounded-[18px] divide-y px-4"
            style={{ borderColor: 'var(--c-line)' }}
          >
            {/* Wake Target Stepper */}
            <div
              className="py-3.5 flex items-center justify-between"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <div>
                <div className="text-[13.5px] font-medium">目标起床</div>
                <div
                  className="text-[11px] font-chrono mt-0.5"
                  style={{ color: 'var(--c-fg3)' }}
                >
                  对应 {state.settings.bedTargetTime} 入睡
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepWakeTarget(-30)}
                  className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-12 text-center text-[15px] font-chrono">
                  {state.settings.wakeTargetTime}
                </span>
                <button
                  type="button"
                  onClick={() => stepWakeTarget(30)}
                  className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Sleep Target Stepper */}
            <div
              className="py-3.5 flex items-center justify-between"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13.5px] font-medium">睡眠时长</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playTactile('detent');
                    const h = Math.max(
                      6.5,
                      Number((state.settings.sleepTargetHours - 0.5).toFixed(1))
                    );
                    updateSettings({
                      sleepTargetHours: h,
                      bedTargetTime: calcBedTimeFromWake(
                        state.settings.wakeTargetTime,
                        h
                      ),
                    });
                  }}
                  className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-12 text-center text-[15px] font-chrono">
                  {state.settings.sleepTargetHours}h
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playTactile('detent');
                    const h = Math.min(
                      9.5,
                      Number((state.settings.sleepTargetHours + 0.5).toFixed(1))
                    );
                    updateSettings({
                      sleepTargetHours: h,
                      bedTargetTime: calcBedTimeFromWake(
                        state.settings.wakeTargetTime,
                        h
                      ),
                    });
                  }}
                  className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Work Target Stepper */}
            <div
              className="py-3.5 flex items-center justify-between"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13.5px] font-medium">工作日时长</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playTactile('detent');
                    updateSettings({
                      workTargetHours: Math.max(
                        4,
                        Number((state.settings.workTargetHours - 0.5).toFixed(1))
                      ),
                    });
                  }}
                  className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-12 text-center text-[15px] font-chrono">
                  {state.settings.workTargetHours}h
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playTactile('detent');
                    updateSettings({
                      workTargetHours: Math.min(
                        11,
                        Number((state.settings.workTargetHours + 0.5).toFixed(1))
                      ),
                    });
                  }}
                  className="w-8 h-8 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Bottom Sheet: Life Focus */}
      <BottomSheet
        open={activeSettingSheet === 'life'}
        onOpenChange={(open: boolean) => {
          if (!open) setActiveSettingSheet(null);
        }}
        title="生活分类"
      >
        <div className="space-y-3 py-2">
          <div className="flex flex-wrap gap-2">
            {state.lifeDimensions.map((dim: LifeDimension) => (
              <div key={dim.id} className="relative">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={dim.focused}
                  onClick={() => {
                    playTactile('detent');
                    updateLifeDimension(dim.id, { focused: !dim.focused });
                  }}
                  className={`px-4 py-2 rounded-full text-[13px] cursor-pointer ${
                    dim.focused ? 'key-solid font-medium' : 'key-cap'
                  }`}
                >
                  {dim.nameZh}
                </button>
                {dim.isCustom && (
                  <button
                    type="button"
                    aria-label={`删除${dim.nameZh}`}
                    onClick={() => {
                      deleteLifeDimension(dim.id);
                    }}
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full key-cap flex items-center justify-center cursor-pointer"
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
                addLifeDimension(name);
                setCustomLifeTag('');
                playTactile('complete');
                toast.success('已添加');
              }}
              className="h-9 px-3 rounded-[12px] key-cap text-[13px] font-medium flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>添加</span>
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Bottom Sheet: Circadian Preview, Tactile Hardware Controls & Demo Switcher */}
      <BottomSheet
        open={activeSettingSheet === 'prefs'}
        onOpenChange={(open: boolean) => {
          if (!open) setActiveSettingSheet(null);
        }}
        title="外观与声音"
      >
        <div className="space-y-4 pt-1">
          {/* Circadian Light Preview Segmented Rail */}
          <div className="space-y-1.5">
            <div className="text-[11px] px-1" style={{ color: 'var(--c-fg2)' }}>
              主题
            </div>
            <div className="well-tray rounded-[14px] p-1 grid grid-cols-5 gap-1">
              {PHASE_CYCLE.map((mode) => {
                const active = phaseOverride === mode;
                const label =
                  mode === 'auto' ? '自动' : CIRCADIAN_THEMES[mode].label;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      playTactile('detent');
                      onChangePhaseOverride(mode);
                    }}
                    className={`h-8 rounded-[10px] text-[11px] cursor-pointer transition-all ${
                      active ? 'key-cap font-medium' : ''
                    }`}
                    style={{
                      color: active ? 'var(--c-fg)' : 'var(--c-fg2)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="well-tray rounded-[18px] divide-y px-4"
            style={{ borderColor: 'var(--c-line)' }}
          >
            {/* Custom Tactile Toggle Switch: White Noise Ambient */}
            <div
              className="py-3.5 flex items-center justify-between text-[13px]"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span>白噪音</span>
              <button
                type="button"
                role="switch"
                aria-checked={ambientEnabled}
                onClick={() => {
                  const next = !ambientEnabled;
                  ambientAudio.setEnabled(next);
                  playTactile(next ? 'start' : 'soft');
                }}
                className="w-11 h-6 rounded-full p-0.5 cursor-pointer transition-colors relative"
                style={{
                  backgroundColor: ambientEnabled
                    ? 'var(--c-signal)'
                    : 'var(--c-track)',
                }}
              >
                <span
                  className="block w-5 h-5 rounded-full transition-transform duration-200"
                  style={{
                    backgroundColor: '#FFFFFF',
                    transform: ambientEnabled
                      ? 'translateX(20px)'
                      : 'translateX(0px)',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.28)',
                  }}
                />
              </button>
            </div>

            {/* Custom Tactile Toggle Switch: Tactile Clicks */}
            <div
              className="py-3.5 flex items-center justify-between text-[13px]"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span>按键音效</span>
              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  setTactileSoundEnabled(next);
                  if (next) playTactile('detent');
                }}
                className="w-11 h-6 rounded-full p-0.5 cursor-pointer transition-colors relative"
                style={{
                  backgroundColor: soundEnabled
                    ? 'var(--c-signal)'
                    : 'var(--c-track)',
                }}
              >
                <span
                  className="block w-5 h-5 rounded-full transition-transform duration-200"
                  style={{
                    backgroundColor: '#FFFFFF',
                    transform: soundEnabled
                      ? 'translateX(20px)'
                      : 'translateX(0px)',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.28)',
                  }}
                />
              </button>
            </div>

            {/* Custom Segmented Review Day */}
            <div
              className="py-3 flex items-center justify-between text-[13px]"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span>每周回顾日</span>
              <div
                className="inline-flex p-0.5 rounded-full gap-0.5"
                style={{ backgroundColor: 'var(--c-track)' }}
              >
                {(['sunday', 'saturday', 'monday'] as const).map(
                  (day: ReviewDay) => {
                    const active = state.settings.reviewDay === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          updateSettings({ reviewDay: day });
                        }}
                        className={`h-7 px-2.5 rounded-full text-[11px] cursor-pointer ${
                          active ? 'key-cap font-medium' : ''
                        }`}
                        style={{
                          color: active ? 'var(--c-fg)' : 'var(--c-fg2)',
                        }}
                      >
                        {REVIEW_DAY_SHORT[day]}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Evening Wrap-Up Time Stepper */}
            <div
              className="py-3 flex items-center justify-between text-[13px]"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span>收尾提醒时间</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepEveningStart(-30)}
                  className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="w-11 text-center text-[13px] font-chrono">
                  {state.settings.eveningStartTime}
                </span>
                <button
                  type="button"
                  onClick={() => stepEveningStart(30)}
                  className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          <div
            className="pt-3 pb-4 border-t space-y-2"
            style={{ borderColor: 'var(--c-line)' }}
          >
            <button
              type="button"
              disabled={resetting}
              onClick={async () => {
                if (!resetArmed) {
                  setResetArmed(true);
                  window.setTimeout(() => setResetArmed(false), 4000);
                  return;
                }
                setResetting(true);
                await resetAllData();
                setResetting(false);
                setResetArmed(false);
              }}
              className="w-full h-10 rounded-[12px] key-cap text-[13px] cursor-pointer"
              style={{ color: '#E5484D' }}
            >
              {resetting
                ? '正在重置…'
                : resetArmed
                  ? '再点一次确认：清空所有数据且不可恢复'
                  : '一键重置所有数据'}
            </button>
            <div className="text-[11px] px-1" style={{ color: 'var(--c-fg3)' }}>
              清除记录、教练对话与记忆、本地缓存及云端数据，回到首次引导。
            </div>
          </div>

          {showDemoSwitcher && (
            <div
              className="pt-3 pb-4 border-t space-y-2.5"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <div className="text-[11px] px-1" style={{ color: 'var(--c-fg3)' }}>
                演示场景切换
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { label: '清晨待起床', act: () => simulateDayMoment('morning_wake') },
                    { label: '白天工作中', act: () => simulateDayMoment('workday_live') },
                    { label: '休息日生活', act: () => simulateDayMoment('holiday_mode') },
                    { label: '晚间准备收尾', act: () => simulateDayMoment('evening_reconcile') },
                    { label: '第 5 周校准期', act: () => loadPreset('calibration') },
                    { label: '第 3 天观察期', act: () => loadPreset('observation') },
                    { label: '首次引导', act: () => loadPreset('onboarding') },
                    { label: '模拟超时 16h', act: () => simulateStaleEntry() },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      item.act();
                      setActiveSettingSheet(null);
                    }}
                    className="h-9 rounded-[12px] key-cap text-[13px] cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
};
