import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { useRoutine } from '../../context/RoutineContext';
import { createDefaultPushSettings } from '../../data/presets';
import { type ModuleKey } from '../../types/routine';
import { bindAudioUnlock, playTactile } from '../../utils/tactile';
import { ambientAudio } from '../../utils/ambientAudio';
import {
  generateStateTransitionCoachNudge,
  loadCoachMessages,
  saveCoachMessages,
  toCloudCoachThread,
  type CoachChatMessage,
  type StateTransitionEvent,
} from '../../utils/aiCoach';
import { isAIConfigured } from '../../utils/aiClient';
import {
  detectPushEnvironment,
  evaluateForegroundBrowserPush,
  fireLocalSystemNotification,
  getSerializedDeviceSubscription,
  subscribeNativeWebPush,
} from '../../utils/localPush';
import {
  getWebPushConfig,
  saveWebPushSubscription,
  sendCustomRoutinePush,
} from '../../api/routine';
import { formatDuration, isNapSleepEntry } from '../../utils/routineEngine';
import {
  applyCircadianCssVars,
  CIRCADIAN_THEMES,
  resolveCircadianPhase,
  type PhaseOverride,
} from '../../utils/circadianTheme';
import { FeishuLoginGate } from './FeishuLoginGate';
import { SplashScreen } from './SplashScreen';
import { OnboardingFlow } from '../../pages/OnboardingFlow';
import { TodayPage } from '../../pages/TodayPage';
import { CoachPage } from '../../pages/CoachPage';
import { ReviewPage } from '../../pages/ReviewPage';
import { HabitsPage } from '../../pages/HabitsPage';
import { RoutinePage } from '../../pages/RoutinePage';

type TabKey = 'today' | 'coach' | 'review' | 'habits' | 'routine';

const MODULE_LABEL: Record<ModuleKey, string> = {
  sleep: '睡眠',
  work: '工作',
  learn: '学习',
  life: '生活',
};

export const MobileShell: React.FC = () => {
  const {
    state,
    activeEntry,
    authStatus,
    authError,
    loginWithFeishu,
    refreshSession,
    startCheckIn,
    endCheckIn,
    updateSettings,
    saveCoachThread,
  } = useRoutine();

  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [phaseOverride, setPhaseOverride] = useState<PhaseOverride>('auto');
  const [replayGuideOpen, setReplayGuideOpen] = useState<boolean>(false);
  const [splashVisible, setSplashVisible] = useState<boolean>(true);
  const [pushPromptOpen, setPushPromptOpen] = useState<boolean>(() => {
    try {
      if (window.localStorage.getItem('routine_push_prompt_dismissed_v1') === '1') {
        return false;
      }
      const env = detectPushEnvironment();
      return env.supportsNotification && env.permission === 'default';
    } catch {
      return false;
    }
  });
  const [enablingPush, setEnablingPush] = useState<boolean>(false);

  const dismissPushPrompt = useCallback(() => {
    try {
      window.localStorage.setItem('routine_push_prompt_dismissed_v1', '1');
    } catch {
      // ignore storage errors
    }
    setPushPromptOpen(false);
  }, []);

  const handleEnablePushFromPrompt = useCallback(async () => {
    if (enablingPush) return;
    setEnablingPush(true);
    try {
      const cfg = await getWebPushConfig();
      if (!cfg.configured || !cfg.vapidPublicKey) {
        toast.error('当前服务端未配置推送密钥');
        dismissPushPrompt();
        return;
      }
      const res = await subscribeNativeWebPush(cfg.vapidPublicKey);
      if (res.ok && res.subscription) {
        await saveWebPushSubscription(res.subscription);
        const curPush = createDefaultPushSettings(state.settings.push);
        updateSettings({
          push: { ...curPush, enabled: true, browserNotify: true },
        });
        playTactile('complete');
        toast.success('已开启推送提醒，教练会到点叫你');
        dismissPushPrompt();
      } else {
        toast.info(res.reason || '未获取到推送权限');
        dismissPushPrompt();
      }
    } catch {
      toast.error('开启推送失败，可稍后在「我的 → 通知」重试');
      dismissPushPrompt();
    } finally {
      setEnablingPush(false);
    }
  }, [dismissPushPrompt, enablingPush, state.settings.push, updateSettings]);
  const [reconcileSignal, setReconcileSignal] = useState<number>(0);
  const [backfillSignal, setBackfillSignal] = useState<number>(0);
  const [openModelSignal, setOpenModelSignal] = useState<number>(0);
  const [pendingCoachPrompt, setPendingCoachPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [hasUnreadCoach, setHasUnreadCoach] = useState<boolean>(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const prevActiveEntryRef = useRef<{
    id: string;
    category: ModuleKey;
    startAt: string;
  } | null>(null);
  const transitionInitRef = useRef<boolean>(false);
  const transitionCooldownRef = useRef<Record<string, number>>({});

  // Proactive AI Coach reply + real Web Push on state transitions (AI-only, no canned fallback)
  useEffect(() => {
    if (authStatus !== 'authenticated' || !state.settings.onboardingDone) {
      return;
    }
    const curr = activeEntry
      ? {
          id: activeEntry.id,
          category: activeEntry.category,
          startAt: activeEntry.startAt,
        }
      : null;

    if (!transitionInitRef.current) {
      transitionInitRef.current = true;
      prevActiveEntryRef.current = curr;
      return;
    }

    const prev = prevActiveEntryRef.current;
    prevActiveEntryRef.current = curr;

    if (prev?.id === curr?.id && prev?.category === curr?.category) {
      return;
    }

    const prevDurationMin = prev
      ? Math.max(
          0,
          Math.floor((Date.now() - dayjs(prev.startAt).valueOf()) / 60000),
        )
      : 0;

    let event: StateTransitionEvent | null = null;
    if (prev?.category === 'sleep' && curr?.category !== 'sleep') {
      const wasNap = isNapSleepEntry(prev, Date.now());
      event = {
        type: wasNap ? 'nap_end' : 'wake',
        prevCategory: 'sleep',
        prevDurationMin,
      };
    } else if (curr?.category === 'sleep') {
      const isNapNow = isNapSleepEntry(curr, Date.now());
      event = {
        type: isNapNow ? 'nap_start' : 'sleep',
        prevCategory: prev?.category ?? null,
        prevDurationMin,
      };
    } else if (curr?.category === 'work') {
      event = {
        type: 'work',
        prevCategory: prev?.category ?? null,
        prevDurationMin,
      };
    } else if (curr?.category === 'learn') {
      event = {
        type: 'learn',
        prevCategory: prev?.category ?? null,
        prevDurationMin,
      };
    } else if (
      (prev?.category === 'work' || prev?.category === 'learn') &&
      (!curr || curr.category === 'life')
    ) {
      event = {
        type: 'life',
        prevCategory: prev.category,
        prevDurationMin,
      };
    }

    if (!event) return;

    const pushCfg = createDefaultPushSettings(stateRef.current.settings.push);
    if (
      pushCfg.enabled === false ||
      pushCfg.stateTransitionCoach === false ||
      !isAIConfigured()
    ) {
      return;
    }

    const nowMs = Date.now();
    const lastFired = transitionCooldownRef.current[event.type] ?? 0;
    if (nowMs - lastFired < 60_000) {
      return;
    }
    transitionCooldownRef.current[event.type] = nowMs;

    const capturedEvent = event;
    void (async () => {
      try {
        const nudge = await generateStateTransitionCoachNudge(
          capturedEvent,
          stateRef.current,
        );
        if (!nudge) return;

        const msg: CoachChatMessage = {
          id: `a_tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: nudge.text,
          createdAt: new Date().toISOString(),
        };
        const updated = [...loadCoachMessages(), msg];
        saveCoachMessages(updated);
        saveCoachThread(toCloudCoachThread(updated));
        window.dispatchEvent(new CustomEvent('routine-coach-nudge'));

        if (activeTabRef.current !== 'coach') {
          setHasUnreadCoach(true);
          toast(nudge.text, {
            duration: 5000,
            action: {
              label: '去教练',
              onClick: () => {
                setHasUnreadCoach(false);
                setActiveTab('coach');
              },
            },
          });
        }

        // Real Push delivery: server Web Push (with auto-resync retry) -> local notification fallback
        const uniqueTag = `routine-state-${capturedEvent.type}-${Date.now()}`;
        try {
          let pushRes = await sendCustomRoutinePush({
            title: nudge.title,
            body: nudge.text,
            tag: uniqueTag,
          });
          if (pushRes.deliveredCount === 0) {
            const localSub = await getSerializedDeviceSubscription();
            if (localSub) {
              await saveWebPushSubscription(localSub);
              pushRes = await sendCustomRoutinePush({
                title: nudge.title,
                body: nudge.text,
                tag: uniqueTag,
              });
            }
          }
          if (pushRes.deliveredCount === 0) {
            void fireLocalSystemNotification(nudge.title, nudge.text);
          }
        } catch {
          void fireLocalSystemNotification(nudge.title, nudge.text);
        }
      } catch {
        // AI-only: silently skip if network/model fails (no canned fallback)
      }
    })();
  }, [activeEntry, authStatus, saveCoachThread, state.settings.onboardingDone]);

  const openCoachWithPrompt = useCallback((promptText?: string) => {
    const clean = promptText?.trim();
    if (clean) {
      setPendingCoachPrompt({ id: Date.now() + Math.random(), text: clean });
    }
    setActiveTab('coach');
  }, []);

  const openModelSettings = useCallback(() => {
    setActiveTab('routine');
    setOpenModelSignal((n) => n + 1);
  }, []);

  const handleDismissSplash = useCallback(() => {
    try {
      window.localStorage.setItem(
        'routine_splash_date_v1',
        dayjs().format('YYYY-MM-DD'),
      );
    } catch {
      // ignore storage errors
    }
    setSplashVisible(false);
  }, []);

  useEffect(() => {
    bindAudioUnlock();
    ambientAudio.armAutoStart(activeEntry?.category ?? 'life');
    const id = window.setInterval(() => setClockTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Hard single-screen touch-scroll lock (allows scroll only inside sheets/dialogs)
  useEffect(() => {
    const preventRubberBand = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          '[data-scrollable="true"], [role="dialog"], [data-radix-popper-content-wrapper]'
        )
      ) {
        return;
      }
      e.preventDefault();
    };
    document.addEventListener('touchmove', preventRubberBand, {
      passive: false,
    });
    return () => {
      document.removeEventListener('touchmove', preventRubberBand);
    };
  }, []);

  // Quick-action dispatcher (shared by SW notification action buttons & URL deep links)
  const executeQuickAction = useCallback(
    (action: string) => {
      if (action === 'open_reconcile') {
        setActiveTab('today');
        setReconcileSignal((n) => n + 1);
      } else if (action === 'open_backfill') {
        setActiveTab('today');
        setBackfillSignal((n) => n + 1);
      } else if (action === 'start_sleep' || action === 'switch_sleep') {
        playTactile('ceremony');
        startCheckIn('sleep');
        setActiveTab('today');
      } else if (action === 'switch_work') {
        playTactile('start');
        startCheckIn('work');
        setActiveTab('today');
      } else if (action === 'switch_learn') {
        playTactile('start');
        startCheckIn('learn');
        setActiveTab('today');
      } else if (action === 'switch_life') {
        playTactile('complete');
        if (activeEntry) {
          endCheckIn();
        }
        setActiveTab('today');
      } else if (action === 'wake_up') {
        if (activeEntry?.category === 'sleep') {
          playTactile('ceremony');
          endCheckIn();
        }
        setActiveTab('today');
      } else if (action === 'open_review') {
        setActiveTab('review');
      } else if (action === 'open_coach') {
        setActiveTab('coach');
      }
    },
    [activeEntry, endCheckIn, startCheckIn],
  );

  // Handle ?quickAction=... on launch and SW postMessage while open
  useEffect(() => {
    if (authStatus !== 'authenticated' || !state.settings.onboardingDone) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const initialAction = params.get('quickAction');
    if (initialAction) {
      executeQuickAction(initialAction);
      params.delete('quickAction');
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; action?: string } | undefined;
      if (data?.type === 'ROUTINE_QUICK_ACTION' && data.action) {
        executeQuickAction(data.action);
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [authStatus, state.settings.onboardingDone, executeQuickAction]);

  // 4-phase circadian light temperature (Dawn / Day / Dusk / Night)
  const nowD = dayjs(clockTick);
  const currentPhase = useMemo(
    () =>
      resolveCircadianPhase(
        nowD.hour(),
        nowD.minute(),
        activeEntry?.category === 'sleep',
        phaseOverride,
      ),
    [nowD, activeEntry?.category, phaseOverride],
  );
  const tokens = CIRCADIAN_THEMES[currentPhase];

  useEffect(() => {
    applyCircadianCssVars(tokens);
  }, [tokens]);

  // Harmonize background white noise + iPhone Dynamic Island & Lock-Screen MediaSession
  const currentSoundMode: ModuleKey = activeEntry?.category ?? 'life';
  useEffect(() => {
    ambientAudio.setMode(currentSoundMode);
  }, [currentSoundMode]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !state.settings.onboardingDone) return;

    const elapsedSec = activeEntry
      ? Math.max(
          0,
          Math.floor((clockTick - dayjs(activeEntry.startAt).valueOf()) / 1000),
        )
      : undefined;
    const plannedTotalSec =
      activeEntry && activeEntry.plannedEndAt
        ? Math.max(
            60,
            Math.floor(
              (dayjs(activeEntry.plannedEndAt).valueOf() -
                dayjs(activeEntry.startAt).valueOf()) /
                1000,
            ),
          )
        : undefined;

    const elapsedMin = elapsedSec !== undefined ? Math.floor(elapsedSec / 60) : 0;
    const title = activeEntry
      ? activeEntry.category === 'sleep'
        ? `睡眠中 · 已睡 ${formatDuration(Math.max(1, elapsedMin))}`
        : `正在${MODULE_LABEL[activeEntry.category]} · ${formatDuration(Math.max(1, elapsedMin))}`
      : `此刻生活 · ${dayjs(clockTick).format('HH:mm')}`;

    const subtitle = activeEntry
      ? activeEntry.category === 'sleep'
        ? `目标 ${state.settings.wakeTargetTime} 起床 · 白噪音运行中`
        : `专注节奏运行中 · Routine`
      : `白噪音运行中 · Routine`;

    ambientAudio.updateLiveSession({
      title,
      subtitle,
      elapsedSec,
      plannedTotalSec,
    });
  }, [
    authStatus,
    state.settings.onboardingDone,
    state.settings.wakeTargetTime,
    activeEntry,
    clockTick,
  ]);

  // Evaluate foreground browser/PWA push triggers on every tick
  useEffect(() => {
    if (authStatus === 'authenticated' && state.settings.onboardingDone) {
      evaluateForegroundBrowserPush(state);
    }
  }, [clockTick, authStatus, state]);

  // Auto-resync existing iOS/Android PushSubscription to backend once per authenticated session
  useEffect(() => {
    if (authStatus !== 'authenticated' || !state.settings.onboardingDone) return;
    void (async () => {
      try {
        const existingSub = await getSerializedDeviceSubscription();
        if (existingSub) {
          await saveWebPushSubscription(existingSub);
        }
      } catch {
        // non-blocking background resync
      }
    })();
  }, [authStatus, state.settings.onboardingDone]);

  // 1. Feishu Auth Gate: anchor every user cleanly before entering the app
  if (authStatus === 'loading') {
    return (
      <>
        <FeishuLoginGate loading onLogin={loginWithFeishu} />
        <SplashScreen
          visible={splashVisible}
          tokens={tokens}
          onDismiss={handleDismissSplash}
        />
      </>
    );
  }

  if (authStatus === 'unauthenticated') {
    return (
      <>
        <FeishuLoginGate
          errorMessage={authError}
          onLogin={loginWithFeishu}
          onRetry={() => void refreshSession()}
        />
        <SplashScreen
          visible={splashVisible}
          tokens={tokens}
          onDismiss={handleDismissSplash}
        />
      </>
    );
  }

  // 2. First-Time Complete Onboarding Tutorial
  if (!state.settings.onboardingDone) {
    return (
      <>
        <OnboardingFlow mode="initial" />
        <SplashScreen
          visible={splashVisible}
          tokens={tokens}
          onDismiss={handleDismissSplash}
        />
      </>
    );
  }

  // 3. On-Demand Tutorial Replay (preserves user data)
  if (replayGuideOpen) {
    return (
      <OnboardingFlow
        mode="replay"
        onCloseReplay={() => setReplayGuideOpen(false)}
      />
    );
  }

  const handleSelectTab = (key: TabKey) => {
    if (key === 'coach') {
      setHasUnreadCoach(false);
    }
    if (key === activeTab) return;
    playTactile('tap');
    setActiveTab(key);
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden overscroll-none flex items-center justify-center transition-colors duration-1000"
      style={{ backgroundColor: tokens.outerBg }}
    >
      <div
        className="w-full max-w-[430px] h-full md:h-[min(844px,96dvh)] md:rounded-[38px] border-0 md:border flex flex-col relative overflow-hidden overscroll-none transition-colors duration-1000"
        style={{
          color: tokens.fg,
          borderColor: tokens.line,
        }}
      >
        {/* Smooth 4-phase crossfading circadian sky layers */}
        {(['dawn', 'day', 'dusk', 'night'] as const).map((phaseKey) => (
          <div
            key={phaseKey}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-[1200ms] ease-out"
            style={{
              background: CIRCADIAN_THEMES[phaseKey].canvasGradient,
              opacity: currentPhase === phaseKey ? 1 : 0,
            }}
          />
        ))}

        {/* Strict One-Screen Main Stage */}
        <main className="app-main-stage relative z-10 flex-1 min-h-0 flex flex-col px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 overflow-hidden">
          {pushPromptOpen && !splashVisible && (
            <div
              className="shrink-0 mb-2 well-tray rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-2"
              style={{ borderColor: tokens.line }}
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium truncate">
                  开启推送，让 AI 教练到点提醒你
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={enablingPush}
                  onClick={() => void handleEnablePushFromPrompt()}
                  className="h-7 px-2.5 rounded-full key-solid text-[11px] font-medium cursor-pointer disabled:opacity-50"
                >
                  {enablingPush ? '开启中' : '开启'}
                </button>
                <button
                  type="button"
                  onClick={dismissPushPrompt}
                  className="h-7 px-2 rounded-full key-cap text-[11px] cursor-pointer"
                  style={{ color: tokens.fg2 }}
                >
                  暂不
                </button>
              </div>
            </div>
          )}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="flex-1 min-h-0 flex flex-col"
            >
              {activeTab === 'today' && (
                <TodayPage
                  onGoAdjust={() => handleSelectTab('habits')}
                  onOpenModelSettings={openModelSettings}
                  externalOpenReconcileSignal={reconcileSignal}
                  externalOpenBackfillSignal={backfillSignal}
                />
              )}
              {activeTab === 'coach' && (
                <CoachPage
                  pendingPrompt={pendingCoachPrompt}
                  onConsumedPrompt={() => setPendingCoachPrompt(null)}
                />
              )}
              {activeTab === 'review' && (
                <ReviewPage
                  onAskCoach={openCoachWithPrompt}
                  onGoHabits={() => handleSelectTab('habits')}
                />
              )}
              {activeTab === 'habits' && <HabitsPage />}
              {activeTab === 'routine' && (
                <RoutinePage
                  phaseOverride={phaseOverride}
                  onChangePhaseOverride={setPhaseOverride}
                  onReplayGuide={() => setReplayGuideOpen(true)}
                  externalOpenAiSignal={openModelSignal}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Quiet Bottom Navigation (Native Home-Indicator Safe Area) */}
        <nav
          aria-label="主导航"
          className="app-bottom-nav relative z-20 shrink-0 px-3 pt-1 pb-[max(0.75rem,calc(env(safe-area-inset-bottom)+0.25rem))] border-t transition-colors duration-700"
          style={{
            borderColor: tokens.line,
          }}
        >
          <div className="flex items-center justify-around">
            {(
              [
                { key: 'today', label: '今日' },
                { key: 'coach', label: '教练' },
                { key: 'review', label: '节律' },
                { key: 'habits', label: '习惯' },
                { key: 'routine', label: '我的' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleSelectTab(tab.key)}
                  aria-current={active ? 'page' : undefined}
                  className="relative flex-1 pt-2 pb-1.5 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-opacity active:scale-95"
                  style={{
                    color: active ? tokens.fg : tokens.fg3,
                    fontWeight: active ? 500 : 400,
                  }}
                >
                  <span className="relative text-[13px] tracking-[0.04em] leading-none">
                    {tab.label}
                    {tab.key === 'coach' && hasUnreadCoach && !active && (
                      <span
                        className="absolute -top-1 -right-2 w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: tokens.signal }}
                      />
                    )}
                  </span>
                  <span className="h-1 flex items-center justify-center">
                    {active && (
                      <motion.span
                        layoutId="circadian-nav-dot"
                        transition={{
                          type: 'spring',
                          stiffness: 520,
                          damping: 38,
                        }}
                        className="w-1 h-1 rounded-full"
                        style={{ backgroundColor: tokens.signal }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
      <SplashScreen
        visible={splashVisible}
        tokens={tokens}
        onDismiss={handleDismissSplash}
      />
    </div>
  );
};
