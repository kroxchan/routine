import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import dayjs from 'dayjs';
import { nanoid } from 'nanoid';
import { toast } from 'sonner';
import { authClient } from '@lark-apaas/client-toolkit/auth';
import { logger } from '@lark-apaas/client-toolkit/logger';
import type { RoutineSessionResponse } from '@shared/api.interface';
import { isDuplicateRoutine } from '../agent/actionPatrol';
import {
  getRoutineCloudState,
  getRoutineSession,
  saveRoutineCloudState,
} from '../api/routine';
import {
  COACH_MEMORY_CATEGORIES,
  type Adjustment,
  type AdjustmentCheck,
  type AutomaticitySurvey,
  type CoachCommitment,
  type CoachCommitmentInput,
  type CoachCommitmentStatus,
  type CoachMemoryCategory,
  type CoachMemoryItem,
  type CoachMemoryOp,
  type CoachSoulProfile,
  type CoachThreadMessage,
  type DailyReview,
  type DayMode,
  type GoalStage,
  type IdentityProfile,
  type LearningPlan,
  type LifeDimension,
  type Milestone,
  type ModuleKey,
  type RoutineStoreState,
  type ScheduledPushReminder,
  type TimeEntry,
  type UserSettings,
  type WeeklyReview,
} from '../types/routine';
import {
  buildPresetState,
  createDefaultPushSettings,
  type PresetKey,
} from '../data/presets';
import {
  computePlannedEndAt,
  computeWeeklyMetrics,
  evaluateAdjustmentForDate,
  getAdjustmentStats,
  getMondayStr,
  resolveOverlaps,
  sanitizeTimeEntries,
  todayStr,
} from '../utils/routineEngine';

const USER_STORAGE_PREFIX = 'routine_user_state_v5_';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';
export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

function storageKeyForUser(userId: string): string {
  return `${USER_STORAGE_PREFIX}${userId}`;
}

function parseRoutineState(raw: string | null): RoutineStoreState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RoutineStoreState;
    if (parsed && parsed.settings && Array.isArray(parsed.lifeDimensions)) {
      if (Array.isArray(parsed.timeEntries)) {
        parsed.timeEntries = sanitizeTimeEntries(parsed.timeEntries);
      }
      return parsed;
    }
  } catch {
    // ignore invalid JSON
  }
  return null;
}

function loadLocalUserState(userId: string): RoutineStoreState | null {
  try {
    return parseRoutineState(
      window.localStorage.getItem(storageKeyForUser(userId))
    );
  } catch {
    return null;
  }
}

export interface AnchorInput {
  date: string;
  bedTime: string; // HH:mm
  wakeTime: string; // HH:mm
  worked: boolean;
  workStart: string; // HH:mm
  workEnd: string; // HH:mm
  learnMinutes: number;
  learnPlanId?: string;
}

export interface QuickReconcileInput {
  date: string;
  dayMode: DayMode;
  sleepHours: number;
  wakeTime: string; // HH:mm
  workHours: number;
  workEndTime: string; // HH:mm
  learnMinutes: number;
  learnPlanId?: string;
  lifeDimensionIds: string[];
  smile: string;
  mood: number;
}

export type DayMomentKey =
  | 'midnight_reset'
  | 'morning_wake'
  | 'workday_live'
  | 'holiday_mode'
  | 'evening_reconcile';

export interface NewAdjustmentInput {
  title: string;
  module: ModuleKey;
  checkType: Adjustment['checkType'];
  targetValue: string;
  cueWhen: string;
  actionThen: string;
  previousStepId?: string;
  planId?: string;
}

interface RoutineContextValue {
  state: RoutineStoreState;
  activeEntry: TimeEntry | null;
  authStatus: AuthStatus;
  authError: string | null;
  sessionUser: RoutineSessionResponse | null;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: string | null;
  loginWithFeishu: () => void;
  logoutFeishu: () => Promise<void>;
  refreshSession: () => Promise<void>;
  syncNow: () => Promise<void>;
  loadPreset: (preset: PresetKey) => void;
  resetAllData: () => Promise<void>;
  updateSettings: (patch: Partial<UserSettings>) => void;
  setDayMode: (dateStr: string, mode: DayMode) => void;
  completeOnboarding: (
    settingsPatch: Partial<UserSettings>,
    focusedDimIds: string[],
    dimTargets: Record<string, number>,
    initialPlans: Omit<LearningPlan, 'id'>[],
    starterAdjustment?: NewAdjustmentInput
  ) => void;
  updateLifeDimension: (id: string, patch: Partial<LifeDimension>) => void;
  addLifeDimension: (nameZh: string) => LifeDimension;
  deleteLifeDimension: (id: string) => void;
  updateIdentity: (identity: IdentityProfile) => void;
  applyCoachMemoryOps: (ops: CoachMemoryOp[]) => {
    added: number;
    updated: number;
    resolved: number;
    labels: string[];
  };
  upsertCoachMemories: (
    items: Array<{ category: CoachMemoryCategory; content: string }>
  ) => CoachMemoryItem[];
  deleteCoachMemory: (id: string) => void;
  addCoachCommitment: (input: CoachCommitmentInput) => CoachCommitment;
  updateCoachCommitmentStatus: (
    id: string,
    status: CoachCommitmentStatus
  ) => void;
  deleteCoachCommitment: (id: string) => void;
  updateCoachSoul: (soul: CoachSoulProfile) => void;
  saveCoachThread: (thread: CoachThreadMessage[]) => void;
  scheduleCoachReminder: (input: {
    fireAtIso: string;
    timeLabel: string;
    title: string;
    body: string;
  }) => ScheduledPushReminder;
  deleteScheduledReminder: (id: string) => void;
  startCheckIn: (
    category: ModuleKey,
    options?: { planId?: string; lifeDimensionId?: string }
  ) => void;
  endCheckIn: (endIso?: string) => void;
  resolveStaleEntry: (entryId: string, endIso: string) => void;
  upsertTimeEntry: (entry: Omit<TimeEntry, 'id'> & { id?: string }) => void;
  batchUpsertTimeEntries: (entries: Array<Omit<TimeEntry, 'id'>>) => number;
  deleteTimeEntry: (id: string) => void;
  applyAnchorEntry: (input: AnchorInput) => void;
  reconcileDayQuickly: (input: QuickReconcileInput) => {
    autoCheckedCount: number;
  };
  saveDailyReview: (review: Omit<DailyReview, 'completedAt'>) => {
    autoCheckedCount: number;
  };
  toggleManualAdjustmentCheck: (adjustmentId: string, date: string) => void;
  updateAdjustment: (id: string, patch: Partial<Adjustment>) => void;
  deleteAdjustment: (id: string) => void;
  restoreStateSnapshot: (snapshot: RoutineStoreState) => void;
  submitAutomaticitySurvey: (
    adjustmentId: string,
    scores: [number, number, number, number]
  ) => { stabilized: boolean };
  stabilizeAdjustment: (adjustmentId: string) => void;
  rollbackAdjustment: (adjustmentId: string) => void;
  completeWeeklyReview: (
    newAdjustments: NewAdjustmentInput[],
    note?: string
  ) => void;
  createLearningPlan: (
    plan: Omit<LearningPlan, 'id'>,
    stages?: string[]
  ) => string;
  updateLearningPlan: (id: string, patch: Partial<LearningPlan>) => void;
  toggleGoalStage: (stageId: string) => void;
  addGoalStage: (planId: string, name: string) => void;
  toggleMilestone: (milestoneId: string) => void;
  addMilestone: (
    planId: string,
    title: string,
    metricValue?: number,
    link?: string
  ) => void;
  promoteHabitToGoal: (habitId: string) => void;
  distillGoalToHabit: (goalId: string) => void;
  simulateStaleEntry: () => void;
  simulateDayMoment: (moment: DayMomentKey) => void;
}

const RoutineContext = createContext<RoutineContextValue | null>(null);

export const RoutineProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<RoutineStoreState>(() =>
    buildPresetState('onboarding')
  );
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionUser, setSessionUser] = useState<RoutineSessionResponse | null>(
    null
  );
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const hydratedUserIdRef = useRef<string | null>(null);
  const lastSavedJsonRef = useRef<string>('');
  const syncTimerRef = useRef<number>(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const refreshSession = useCallback(async () => {
    setAuthStatus('loading');
    setAuthError(null);
    hydratedUserIdRef.current = null;

    try {
      const session = await getRoutineSession();
      setSessionUser(session);

      if (!session.authenticated || !session.userId) {
        setAuthStatus('unauthenticated');
        return;
      }

      const uid = session.userId;
      let resolvedState: RoutineStoreState | null = null;

      try {
        const cloud = await getRoutineCloudState();
        if (cloud.exists && cloud.stateJson) {
          const parsed = parseRoutineState(cloud.stateJson);
          if (parsed) {
            resolvedState = parsed;
            lastSavedJsonRef.current = cloud.stateJson;
            setSyncStatus('synced');
            setLastSyncedAt(cloud.updatedAt);
          }
        }
      } catch (cloudErr: unknown) {
        logger.warn('云端数据拉取异常，尝试回退到本用户本地缓存', cloudErr);
        setSyncStatus('error');
      }

      if (!resolvedState) {
        const cached = loadLocalUserState(uid);
        if (cached) {
          resolvedState = cached;
        } else {
          resolvedState = buildPresetState('onboarding');
        }
      }

      setState(resolvedState);
      hydratedUserIdRef.current = uid;
      setAuthStatus('authenticated');
    } catch (err: unknown) {
      logger.error('初始化飞书会话失败', err);
      setAuthError('连接飞书服务失败');
      setAuthStatus('unauthenticated');
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Per-user localStorage cache + debounced Postgres cloud persistence
  useEffect(() => {
    const uid = sessionUser?.userId;
    if (
      authStatus !== 'authenticated' ||
      !uid ||
      hydratedUserIdRef.current !== uid
    ) {
      return;
    }

    const serialized = JSON.stringify(state);
    try {
      window.localStorage.setItem(storageKeyForUser(uid), serialized);
    } catch {
      // Ignore storage quota issues
    }

    if (serialized === lastSavedJsonRef.current) {
      return;
    }

    window.clearTimeout(syncTimerRef.current);
    setSyncStatus('syncing');
    syncTimerRef.current = window.setTimeout(() => {
      void saveRoutineCloudState({
        stateJson: serialized,
        schemaVersion: 1,
      })
        .then((res) => {
          lastSavedJsonRef.current = serialized;
          setSyncStatus('synced');
          setLastSyncedAt(res.updatedAt);
        })
        .catch((err: unknown) => {
          logger.error('同步节律数据到云端失败', err);
          setSyncStatus('error');
        });
    }, 650);

    return () => {
      window.clearTimeout(syncTimerRef.current);
    };
  }, [state, authStatus, sessionUser?.userId]);

  const syncNow = useCallback(async () => {
    const uid = sessionUser?.userId;
    if (authStatus !== 'authenticated' || !uid) return;
    window.clearTimeout(syncTimerRef.current);
    const serialized = JSON.stringify(state);
    setSyncStatus('syncing');
    try {
      const res = await saveRoutineCloudState({
        stateJson: serialized,
        schemaVersion: 1,
      });
      lastSavedJsonRef.current = serialized;
      setSyncStatus('synced');
      setLastSyncedAt(res.updatedAt);
    } catch (err: unknown) {
      logger.error('手动同步节律数据失败', err);
      setSyncStatus('error');
      toast.error('云端同步失败，请稍后重试');
    }
  }, [authStatus, sessionUser?.userId, state]);

  const loginWithFeishu = useCallback(() => {
    try {
      const res = authClient.session.redirectToLogin();
      if (res.error) {
        logger.error('飞书登录跳转失败', res.error);
        if (sessionUser?.loginUrl) {
          window.location.assign(sessionUser.loginUrl);
        } else {
          toast.error('无法拉起飞书登录页，请刷新后重试');
        }
      }
    } catch (err: unknown) {
      logger.error('飞书登录跳转异常', err);
      if (sessionUser?.loginUrl) {
        window.location.assign(sessionUser.loginUrl);
      } else {
        toast.error('无法拉起飞书登录页，请刷新后重试');
      }
    }
  }, [sessionUser?.loginUrl]);

  const logoutFeishu = useCallback(async () => {
    try {
      await authClient.session.signOut();
    } catch (err: unknown) {
      logger.warn('退出飞书登录异常', err);
    }
    hydratedUserIdRef.current = null;
    lastSavedJsonRef.current = '';
    setSessionUser(null);
    setAuthStatus('unauthenticated');
    try {
      authClient.session.redirectToLogin();
    } catch {
      // stay on login gate if redirect unavailable
    }
  }, []);

  const activeEntry = useMemo<TimeEntry | null>(() => {
    return (
      state.timeEntries.find((e: TimeEntry) => e.endAt === null) ?? null
    );
  }, [state.timeEntries]);

  const loadPreset = useCallback((preset: PresetKey) => {
    const next = buildPresetState(preset);
    setState(next);
    const labelMap: Record<PresetKey, string> = {
      onboarding: '已切换至：首次引导体验',
      observation: '已切换至：观察期（第 3/7 天）',
      calibration: '已切换至：校准期（第 5 周完整数据）',
    };
    toast.success(labelMap[preset]);
  }, []);

  const resetAllData = useCallback(async () => {
    const fresh = buildPresetState('onboarding');
    window.clearTimeout(syncTimerRef.current);
    // Stop the auto-sync effect from racing: overwrite cloud first.
    if (authStatus === 'authenticated') {
      try {
        await saveRoutineCloudState({
          stateJson: JSON.stringify(fresh),
          schemaVersion: 1,
        });
      } catch (err: unknown) {
        logger.error('重置云端数据失败', err);
        toast.error('云端数据重置失败，请检查网络后重试');
        return;
      }
    }
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('routine_')) keys.push(k);
      }
      keys.forEach((k) => window.localStorage.removeItem(k));
      window.sessionStorage.clear();
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  }, [authStatus]);

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setState((prev: RoutineStoreState) => {
      const nextSettings: UserSettings = { ...prev.settings, ...patch };
      let nextAdjustments = prev.adjustments;

      // Auto-sync active wakeBefore / bedBefore practicing habits so schedule & habit never desync
      if (
        patch.wakeTargetTime &&
        patch.wakeTargetTime !== prev.settings.wakeTargetTime
      ) {
        const nextWake = patch.wakeTargetTime;
        nextAdjustments = nextAdjustments.map((adj: Adjustment) => {
          if (adj.status !== 'practicing' || adj.checkType !== 'wakeBefore') {
            return adj;
          }
          const oldVal = adj.targetValue.trim();
          const nextTitle =
            oldVal && adj.title.includes(oldVal)
              ? adj.title.replace(oldVal, nextWake)
              : adj.title.replace(/\b\d{1,2}:\d{2}\b/, nextWake);
          const nextCue =
            oldVal && adj.cueWhen.includes(oldVal)
              ? adj.cueWhen.replace(oldVal, nextWake)
              : adj.cueWhen;
          return {
            ...adj,
            targetValue: nextWake,
            title: nextTitle,
            cueWhen: nextCue,
          };
        });
      }

      if (
        patch.bedTargetTime &&
        patch.bedTargetTime !== prev.settings.bedTargetTime
      ) {
        const nextBed = patch.bedTargetTime;
        nextAdjustments = nextAdjustments.map((adj: Adjustment) => {
          if (adj.status !== 'practicing' || adj.checkType !== 'bedBefore') {
            return adj;
          }
          const oldVal = adj.targetValue.trim();
          const nextTitle =
            oldVal && adj.title.includes(oldVal)
              ? adj.title.replace(oldVal, nextBed)
              : adj.title;
          const nextCue =
            oldVal && adj.cueWhen.includes(oldVal)
              ? adj.cueWhen.replace(oldVal, nextBed)
              : adj.cueWhen;
          return {
            ...adj,
            targetValue: nextBed,
            title: nextTitle,
            cueWhen: nextCue,
          };
        });
      }

      return {
        ...prev,
        settings: nextSettings,
        adjustments: nextAdjustments,
      };
    });
  }, []);

  const setDayMode = useCallback((dateStr: string, mode: DayMode) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      settings: {
        ...prev.settings,
        dayModeOverrides: {
          ...(prev.settings.dayModeOverrides || {}),
          [dateStr]: mode,
        },
      },
    }));
    toast.success(
      mode === 'holiday'
        ? '已切换为休息日 · 免计工作，生活目标 14.5h'
        : '已切换为工作日 · 8+8+8 结构'
    );
  }, []);

  const completeOnboarding = useCallback(
    (
      settingsPatch: Partial<UserSettings>,
      focusedDimIds: string[],
      dimTargets: Record<string, number>,
      initialPlans: Omit<LearningPlan, 'id'>[],
      starterAdjustment?: NewAdjustmentInput
    ) => {
      const today = todayStr();
      setState((prev: RoutineStoreState) => {
        const nextDims = prev.lifeDimensions.map((d: LifeDimension) => ({
          ...d,
          focused: focusedDimIds.includes(d.id),
          weeklyTargetCount: dimTargets[d.id] ?? d.weeklyTargetCount,
        }));
        const createdPlans: LearningPlan[] = initialPlans.map(
          (p: Omit<LearningPlan, 'id'>) => ({
            ...p,
            id: `plan_${nanoid(6)}`,
          })
        );
        const nextAdjustments: Adjustment[] = [...prev.adjustments];
        if (
          starterAdjustment &&
          !nextAdjustments.some(
            (a: Adjustment) =>
              a.status === 'practicing' && a.title === starterAdjustment.title
          )
        ) {
          nextAdjustments.push({
            id: `adj_${nanoid(6)}`,
            title: starterAdjustment.title,
            module: starterAdjustment.module,
            checkType: starterAdjustment.checkType,
            targetValue: starterAdjustment.targetValue,
            cueWhen: starterAdjustment.cueWhen,
            actionThen: starterAdjustment.actionThen,
            status: 'practicing',
            startDate: today,
          });
        }
        return {
          ...prev,
          settings: {
            ...prev.settings,
            ...settingsPatch,
            observationStartDate: today,
            phase: 'observation',
            onboardingDone: true,
          },
          lifeDimensions: nextDims,
          learningPlans:
            createdPlans.length > 0
              ? [...prev.learningPlans, ...createdPlans]
              : prev.learningPlans,
          adjustments: nextAdjustments,
        };
      });
    },
    []
  );

  const updateLifeDimension = useCallback(
    (id: string, patch: Partial<LifeDimension>) => {
      setState((prev: RoutineStoreState) => ({
        ...prev,
        lifeDimensions: prev.lifeDimensions.map((d: LifeDimension) =>
          d.id === id ? { ...d, ...patch } : d
        ),
      }));
    },
    []
  );

  const addLifeDimension = useCallback((nameZh: string): LifeDimension => {
    const clean = nameZh.trim().slice(0, 12);
    const created: LifeDimension = {
      id: `dim_custom_${nanoid(6)}`,
      name: clean,
      nameZh: clean,
      group: '3H',
      focused: true,
      weeklyTargetCount: 2,
      isCustom: true,
    };
    setState((prev: RoutineStoreState) => ({
      ...prev,
      lifeDimensions: [...prev.lifeDimensions, created],
    }));
    return created;
  }, []);

  const deleteLifeDimension = useCallback((id: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      lifeDimensions: prev.lifeDimensions.filter(
        (d: LifeDimension) => !(d.id === id && d.isCustom)
      ),
    }));
  }, []);

  const updateIdentity = useCallback((identity: IdentityProfile) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      settings: {
        ...prev.settings,
        identity,
      },
    }));
  }, []);

function reduceCoachMemoryOps(
  existingList: CoachMemoryItem[],
  ops: CoachMemoryOp[],
  nowIso: string,
  makeId: () => string
): {
  nextMemories: CoachMemoryItem[];
  added: number;
  updated: number;
  resolved: number;
  labels: string[];
} {
  const validSet = new Set<string>(COACH_MEMORY_CATEGORIES);
  const current: CoachMemoryItem[] = [...existingList];
  let added = 0;
  let updated = 0;
  let resolved = 0;
  const labels: string[] = [];

  for (const op of ops) {
    if (op.op === 'resolve') {
      const idx = current.findIndex((m) => m.id === op.targetId);
      if (idx >= 0) {
        current[idx] = {
          ...current[idx],
          status: 'resolved',
          updatedAt: nowIso,
        };
        resolved += 1;
        labels.push(`已解决：${current[idx].content}`);
      }
      continue;
    }

    const cleanContent = op.content.trim().slice(0, 60);
    if (cleanContent.length < 2) continue;

    if (op.op === 'update') {
      const normIn = cleanContent.toLowerCase().replace(/\s+/g, '');
      const idx = op.targetId
        ? current.findIndex((m) => m.id === op.targetId)
        : current.findIndex((m) => {
            const normEx = m.content.toLowerCase().replace(/\s+/g, '');
            return (
              m.status !== 'resolved' &&
              (!op.category || m.category === op.category) &&
              (normEx === normIn ||
                normEx.includes(normIn) ||
                normIn.includes(normEx))
            );
          });

      if (idx >= 0) {
        current[idx] = {
          ...current[idx],
          category:
            op.category && validSet.has(op.category)
              ? op.category
              : current[idx].category,
          content: cleanContent,
          importance: op.importance ?? current[idx].importance ?? 2,
          status: 'active',
          updatedAt: nowIso,
        };
        updated += 1;
        labels.push(`更新：${cleanContent}`);
      } else if (op.category && validSet.has(op.category)) {
        current.push({
          id: makeId(),
          category: op.category,
          content: cleanContent,
          importance: op.importance ?? 2,
          status: 'active',
          updatedAt: nowIso,
        });
        added += 1;
        labels.push(cleanContent);
      }
      continue;
    }

    // op === 'add'
    if (!validSet.has(op.category)) continue;
    const normIn = cleanContent.toLowerCase().replace(/\s+/g, '');
    const matchIdx = current.findIndex((existing) => {
      if (existing.status === 'resolved') return false;
      const normEx = existing.content.toLowerCase().replace(/\s+/g, '');
      if (normEx === normIn) return true;
      return (
        existing.category === op.category &&
        normEx.length >= 8 &&
        normIn.length >= 8 &&
        (normEx.includes(normIn) || normIn.includes(normEx))
      );
    });

    if (matchIdx >= 0) {
      current[matchIdx] = {
        ...current[matchIdx],
        category: op.category,
        content: cleanContent,
        importance: op.importance ?? current[matchIdx].importance ?? 2,
        status: 'active',
        updatedAt: nowIso,
      };
      updated += 1;
      labels.push(`更新：${cleanContent}`);
    } else {
      current.push({
        id: makeId(),
        category: op.category,
        content: cleanContent,
        importance: op.importance ?? 2,
        status: 'active',
        updatedAt: nowIso,
      });
      added += 1;
      labels.push(cleanContent);
    }
  }

  // Keep up to 20 active memories (priority: importance desc, updatedAt desc) + up to 10 recent resolved
  const activeList = current
    .filter((m) => m.status !== 'resolved')
    .sort((a, b) => {
      const imp = (b.importance ?? 2) - (a.importance ?? 2);
      return imp !== 0 ? imp : b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, 20);
  const resolvedList = current
    .filter((m) => m.status === 'resolved')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 10);

  return {
    nextMemories: [...activeList, ...resolvedList],
    added,
    updated,
    resolved,
    labels,
  };
}

  const applyCoachMemoryOps = useCallback(
    (
      ops: CoachMemoryOp[]
    ): { added: number; updated: number; resolved: number; labels: string[] } => {
      if (ops.length === 0) {
        return { added: 0, updated: 0, resolved: 0, labels: [] };
      }
      const nowIso = new Date().toISOString();
      const preview = reduceCoachMemoryOps(
        stateRef.current.settings.coachMemories ?? [],
        ops,
        nowIso,
        () => `mem_${nanoid(6)}`
      );

      setState((prev: RoutineStoreState) => {
        const res = reduceCoachMemoryOps(
          prev.settings.coachMemories ?? [],
          ops,
          nowIso,
          () => `mem_${nanoid(6)}`
        );
        return {
          ...prev,
          settings: {
            ...prev.settings,
            coachMemories: res.nextMemories,
          },
        };
      });

      return {
        added: preview.added,
        updated: preview.updated,
        resolved: preview.resolved,
        labels: preview.labels,
      };
    },
    []
  );

  const upsertCoachMemories = useCallback(
    (
      items: Array<{ category: CoachMemoryCategory; content: string }>
    ): CoachMemoryItem[] => {
      const nowIso = new Date().toISOString();
      const ops: CoachMemoryOp[] = items.map((it) => ({
        op: 'add',
        category: it.category,
        content: it.content,
        importance: 2,
      }));
      applyCoachMemoryOps(ops);
      return items.map((it, i) => ({
        id: `mem_tmp_${i}`,
        category: it.category,
        content: it.content.trim().slice(0, 60),
        importance: 2,
        status: 'active',
        updatedAt: nowIso,
      }));
    },
    [applyCoachMemoryOps]
  );

  const deleteCoachMemory = useCallback((id: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      settings: {
        ...prev.settings,
        coachMemories: (prev.settings.coachMemories ?? []).filter(
          (m: CoachMemoryItem) => m.id !== id
        ),
      },
    }));
  }, []);

  const addCoachCommitment = useCallback(
    (input: CoachCommitmentInput): CoachCommitment => {
      const nowIso = new Date().toISOString();
      const cleanTitle = input.title.trim().slice(0, 48);
      const item: CoachCommitment = {
        id: `cmt_${nanoid(6)}`,
        title: cleanTitle,
        dueDate: input.dueDate,
        verifyType: input.verifyType ?? 'manual',
        targetValue: input.targetValue,
        status: 'pending',
        createdAt: nowIso,
      };
      setState((prev: RoutineStoreState) => {
        const list = [...(prev.settings.coachCommitments ?? [])];
        const norm = cleanTitle.toLowerCase().replace(/\s+/g, '');
        const dupIdx = list.findIndex(
          (c) =>
            c.status === 'pending' &&
            c.dueDate === item.dueDate &&
            c.title.toLowerCase().replace(/\s+/g, '') === norm
        );
        if (dupIdx >= 0) {
          list[dupIdx] = {
            ...list[dupIdx],
            verifyType: item.verifyType,
            targetValue: item.targetValue,
          };
        } else {
          list.push(item);
        }
        const pending = list.filter((c) => c.status === 'pending').slice(-5);
        const closed = list.filter((c) => c.status !== 'pending').slice(-10);
        return {
          ...prev,
          settings: {
            ...prev.settings,
            coachCommitments: [...pending, ...closed],
          },
        };
      });
      return item;
    },
    []
  );

  const updateCoachCommitmentStatus = useCallback(
    (id: string, status: CoachCommitmentStatus) => {
      const nowIso = new Date().toISOString();
      setState((prev: RoutineStoreState) => ({
        ...prev,
        settings: {
          ...prev.settings,
          coachCommitments: (prev.settings.coachCommitments ?? []).map((c) =>
            c.id === id
              ? {
                  ...c,
                  status,
                  resolvedAt: status === 'pending' ? undefined : nowIso,
                }
              : c
          ),
        },
      }));
    },
    []
  );

  const deleteCoachCommitment = useCallback((id: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      settings: {
        ...prev.settings,
        coachCommitments: (prev.settings.coachCommitments ?? []).filter(
          (c) => c.id !== id
        ),
      },
    }));
  }, []);

  const updateCoachSoul = useCallback((soul: CoachSoulProfile) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      settings: {
        ...prev.settings,
        coachSoul: {
          preset: soul.preset,
          customPrompt: soul.customPrompt?.trim().slice(0, 300) || undefined,
          updatedAt: soul.updatedAt || new Date().toISOString(),
        },
      },
    }));
  }, []);

  const saveCoachThread = useCallback((thread: CoachThreadMessage[]) => {
    const trimmed = thread.slice(-20);
    setState((prev: RoutineStoreState) => {
      if (
        JSON.stringify(prev.settings.coachThread ?? []) ===
        JSON.stringify(trimmed)
      ) {
        return prev;
      }
      return {
        ...prev,
        settings: {
          ...prev.settings,
          coachThread: trimmed,
        },
      };
    });
  }, []);

  const startCheckIn = useCallback(
    (
      category: ModuleKey,
      options?: { planId?: string; lifeDimensionId?: string }
    ) => {
      const nowIso = new Date().toISOString();
      setState((prev: RoutineStoreState) => {
        // Close any active entry first and resolve overlaps safely
        let currentEntries = prev.timeEntries;
        const activeEntries = currentEntries.filter((e: TimeEntry) => e.endAt === null);
        activeEntries.forEach((active: TimeEntry) => {
          currentEntries = resolveOverlaps(
            currentEntries,
            { ...active, endAt: nowIso },
            nowIso
          ).entries;
        });
        const plannedEndAt = computePlannedEndAt(
          category,
          nowIso,
          prev,
          options?.planId
        );
        const newEntry: TimeEntry = {
          id: `te_${nanoid(8)}`,
          category,
          planId: options?.planId,
          lifeDimensionId: options?.lifeDimensionId,
          startAt: nowIso,
          endAt: null,
          plannedEndAt,
          source: 'checkin',
        };
        const nextEntries = resolveOverlaps(currentEntries, newEntry, nowIso).entries;
        const nextPlans = options?.planId
          ? prev.learningPlans.map((p: LearningPlan) =>
              p.id === options.planId ? { ...p, lastUsedAt: nowIso } : p
            )
          : prev.learningPlans;

        return {
          ...prev,
          timeEntries: nextEntries,
          learningPlans: nextPlans,
        };
      });
    },
    []
  );

  const endCheckIn = useCallback((endIso?: string) => {
    const finishIso = endIso || new Date().toISOString();
    const today = todayStr();
    setState((prev: RoutineStoreState) => {
      const current = prev.timeEntries.find((e: TimeEntry) => e.endAt === null);
      if (!current) return prev;
      const updated = resolveOverlaps(
        prev.timeEntries,
        { ...current, endAt: finishIso },
        finishIso
      ).entries;
      const nextState: RoutineStoreState = { ...prev, timeEntries: updated };

      // Immediately auto-evaluate today's non-manual practicing/stabilized routines
      let nextChecks = [...prev.adjustmentChecks];
      prev.adjustments
        .filter(
          (a: Adjustment) =>
            (a.status === 'practicing' || a.status === 'stabilized') &&
            a.checkType !== 'manual'
        )
        .forEach((adj: Adjustment) => {
          const result = evaluateAdjustmentForDate(adj, today, nextState);
          if (result === true) {
            nextChecks = nextChecks.filter(
              (c: AdjustmentCheck) =>
                !(c.adjustmentId === adj.id && c.date === today)
            );
            nextChecks.push({
              id: `chk_${adj.id}_${today}`,
              adjustmentId: adj.id,
              date: today,
              done: true,
              auto: true,
            });
          }
        });

      return { ...nextState, adjustmentChecks: nextChecks };
    });
  }, []);

  const resolveStaleEntry = useCallback((entryId: string, endIso: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      timeEntries: prev.timeEntries.map((e: TimeEntry) =>
        e.id === entryId ? { ...e, endAt: endIso } : e
      ),
    }));
    toast.success('已补填结束时间');
  }, []);

  const upsertTimeEntry = useCallback(
    (entry: Omit<TimeEntry, 'id'> & { id?: string }) => {
      let overlapNotified = false;
      setState((prev: RoutineStoreState) => {
        const full: TimeEntry = {
          ...entry,
          id: entry.id || `te_${nanoid(8)}`,
        };
        const res = resolveOverlaps(prev.timeEntries, full);
        overlapNotified = res.hadOverlap;
        return { ...prev, timeEntries: res.entries };
      });
      if (overlapNotified) {
        toast.info('检测到时间重叠，已自动调整相邻记录');
      }
    },
    []
  );

  const batchUpsertTimeEntries = useCallback(
    (entries: Array<Omit<TimeEntry, 'id'>>): number => {
      if (entries.length === 0) return 0;
      setState((prev: RoutineStoreState) => {
        let current = prev.timeEntries;
        entries.forEach((entry) => {
          const full: TimeEntry = {
            ...entry,
            id: `te_${nanoid(8)}`,
          };
          current = resolveOverlaps(current, full).entries;
        });
        return { ...prev, timeEntries: current };
      });
      return entries.length;
    },
    []
  );

  const deleteTimeEntry = useCallback((id: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      timeEntries: prev.timeEntries.filter((e: TimeEntry) => e.id !== id),
    }));
  }, []);

  const applyAnchorEntry = useCallback((input: AnchorInput) => {
    setState((prev: RoutineStoreState) => {
      const prevDate = dayjs(input.date).subtract(1, 'day').format('YYYY-MM-DD');
      const bedHour = Number(input.bedTime.split(':')[0] || 0);
      const bedDate = bedHour >= 18 ? prevDate : input.date;
      const sleepEntry: TimeEntry = {
        id: `anc_sleep_${nanoid(6)}`,
        category: 'sleep',
        startAt: dayjs(`${bedDate} ${input.bedTime}:00`).toISOString(),
        endAt: dayjs(`${input.date} ${input.wakeTime}:00`).toISOString(),
        source: 'anchor',
      };

      let entries = resolveOverlaps(prev.timeEntries, sleepEntry).entries;

      if (input.worked) {
        const workStart = dayjs(`${input.date} ${input.workStart}:00`);
        let workEnd = dayjs(`${input.date} ${input.workEnd}:00`);
        if (!workEnd.isAfter(workStart)) {
          workEnd = workStart.add(1, 'hour');
        }
        const workEntry: TimeEntry = {
          id: `anc_work_${nanoid(6)}`,
          category: 'work',
          startAt: workStart.toISOString(),
          endAt: workEnd.toISOString(),
          source: 'anchor',
        };
        entries = resolveOverlaps(entries, workEntry).entries;
      }

      if (input.learnMinutes > 0) {
        const learnStart = dayjs(`${input.date} 20:00:00`);
        const learnEntry: TimeEntry = {
          id: `anc_learn_${nanoid(6)}`,
          category: 'learn',
          planId: input.learnPlanId,
          startAt: learnStart.toISOString(),
          endAt: learnStart.add(input.learnMinutes, 'minute').toISOString(),
          source: 'anchor',
        };
        entries = resolveOverlaps(entries, learnEntry).entries;
      }

      return { ...prev, timeEntries: entries };
    });
    toast.success('已生成今日锚点记录');
  }, []);

  const saveDailyReview = useCallback(
    (review: Omit<DailyReview, 'completedAt'>): { autoCheckedCount: number } => {
      let autoCheckedCount = 0;
      const completedAt = new Date().toISOString();
      setState((prev: RoutineStoreState) => {
        const fullReview: DailyReview = { ...review, completedAt };
        const otherReviews = prev.dailyReviews.filter(
          (r: DailyReview) => r.date !== review.date
        );
        const nextDailyReviews = [...otherReviews, fullReview];
        const tempState: RoutineStoreState = {
          ...prev,
          dailyReviews: nextDailyReviews,
        };

        let nextChecks = [...prev.adjustmentChecks];
        const trackable = prev.adjustments.filter(
          (a: Adjustment) =>
            a.status === 'practicing' || a.status === 'stabilized'
        );
        trackable.forEach((adj: Adjustment) => {
          const evaluated = evaluateAdjustmentForDate(
            adj,
            review.date,
            tempState
          );
          if (evaluated === null) return;
          if (evaluated && adj.status === 'practicing') {
            autoCheckedCount += 1;
          }
          nextChecks = nextChecks.filter(
            (c: AdjustmentCheck) =>
              !(c.adjustmentId === adj.id && c.date === review.date)
          );
          nextChecks.push({
            id: `chk_${nanoid(8)}`,
            adjustmentId: adj.id,
            date: review.date,
            done: evaluated,
            auto: true,
          });
        });

        return {
          ...prev,
          dailyReviews: nextDailyReviews,
          adjustmentChecks: nextChecks,
        };
      });
      return { autoCheckedCount };
    },
    []
  );

  const toggleManualAdjustmentCheck = useCallback(
    (adjustmentId: string, date: string) => {
      setState((prev: RoutineStoreState) => {
        const existing = prev.adjustmentChecks.find(
          (c: AdjustmentCheck) =>
            c.adjustmentId === adjustmentId && c.date === date
        );
        if (existing) {
          return {
            ...prev,
            adjustmentChecks: prev.adjustmentChecks.map((c: AdjustmentCheck) =>
              c.id === existing.id ? { ...c, done: !c.done, auto: false } : c
            ),
          };
        }
        return {
          ...prev,
          adjustmentChecks: [
            ...prev.adjustmentChecks,
            {
              id: `chk_${nanoid(8)}`,
              adjustmentId,
              date,
              done: true,
              auto: false,
            },
          ],
        };
      });
    },
    []
  );

  const updateAdjustment = useCallback(
    (id: string, patch: Partial<Adjustment>) => {
      setState((prev: RoutineStoreState) => ({
        ...prev,
        adjustments: prev.adjustments.map((a: Adjustment) =>
          a.id === id ? { ...a, ...patch } : a
        ),
      }));
    },
    []
  );

  const submitAutomaticitySurvey = useCallback(
    (
      adjustmentId: string,
      scores: [number, number, number, number]
    ): { stabilized: boolean } => {
      const today = todayStr();
      const average = Number(
        ((scores[0] + scores[1] + scores[2] + scores[3]) / 4).toFixed(2)
      );
      let becameStabilized = false;

      setState((prev: RoutineStoreState) => {
        const survey: AutomaticitySurvey = {
          id: `surv_${nanoid(6)}`,
          adjustmentId,
          date: today,
          q1: scores[0],
          q2: scores[1],
          q3: scores[2],
          q4: scores[3],
          average,
        };
        const nextSurveys = [...prev.automaticitySurveys, survey];
        const tempState: RoutineStoreState = {
          ...prev,
          automaticitySurveys: nextSurveys,
        };
        const adj = prev.adjustments.find(
          (a: Adjustment) => a.id === adjustmentId
        );
        let nextAdjustments = prev.adjustments;
        if (adj) {
          const stats = getAdjustmentStats(adj, today, tempState);
          if (stats.eligibleToStabilize) {
            becameStabilized = true;
            nextAdjustments = prev.adjustments.map((a: Adjustment) =>
              a.id === adjustmentId
                ? { ...a, status: 'stabilized', stabilizedDate: today }
                : a
            );
          }
        }
        return {
          ...prev,
          automaticitySurveys: nextSurveys,
          adjustments: nextAdjustments,
        };
      });

      return { stabilized: becameStabilized };
    },
    []
  );

  const stabilizeAdjustment = useCallback((adjustmentId: string) => {
    const today = todayStr();
    setState((prev: RoutineStoreState) => ({
      ...prev,
      adjustments: prev.adjustments.map((a: Adjustment) =>
        a.id === adjustmentId
          ? { ...a, status: 'stabilized', stabilizedDate: today }
          : a
      ),
    }));
  }, []);

  const rollbackAdjustment = useCallback((adjustmentId: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      adjustments: prev.adjustments.map((a: Adjustment) =>
        a.id === adjustmentId ? { ...a, status: 'practicing' } : a
      ),
    }));
    toast.success('已放回练习中，历史记录完整保留');
  }, []);

  const deleteAdjustment = useCallback((id: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      adjustments: prev.adjustments.filter((a: Adjustment) => a.id !== id),
      adjustmentChecks: prev.adjustmentChecks.filter(
        (c: AdjustmentCheck) => c.adjustmentId !== id
      ),
    }));
  }, []);

  const restoreStateSnapshot = useCallback((snapshot: RoutineStoreState) => {
    setState(snapshot);
  }, []);

  const scheduleCoachReminder = useCallback(
    (input: {
      fireAtIso: string;
      timeLabel: string;
      title: string;
      body: string;
    }): ScheduledPushReminder => {
      const nowIso = new Date().toISOString();
      const created: ScheduledPushReminder = {
        id: `rem_${nanoid(6)}`,
        fireAtIso: input.fireAtIso,
        timeLabel: input.timeLabel,
        title: input.title.trim().slice(0, 40) || 'Routine 教练提醒',
        body: input.body.trim().slice(0, 120) || '到点了，按约定行动。',
        sent: false,
        createdAt: nowIso,
      };
      setState((prev: RoutineStoreState) => {
        const curPush = createDefaultPushSettings(prev.settings.push);
        const cutoffMs = Date.now() - 48 * 3600_000;
        const targetMs = new Date(created.fireAtIso).getTime();
        const existing = (curPush.scheduledReminders ?? []).filter((r) => {
          const t = new Date(r.fireAtIso).getTime();
          if (!Number.isFinite(t) || t < cutoffMs) return false;
          // Dedupe pending reminder within +/- 15 minutes
          if (!r.sent && Math.abs(t - targetMs) <= 15 * 60_000) return false;
          return true;
        });
        const nextList = [...existing, created].slice(-12);
        return {
          ...prev,
          settings: {
            ...prev.settings,
            push: {
              ...curPush,
              scheduledReminders: nextList,
            },
          },
        };
      });
      return created;
    },
    [],
  );

  const deleteScheduledReminder = useCallback((id: string) => {
    setState((prev: RoutineStoreState) => {
      const curPush = createDefaultPushSettings(prev.settings.push);
      return {
        ...prev,
        settings: {
          ...prev.settings,
          push: {
            ...curPush,
            scheduledReminders: (curPush.scheduledReminders ?? []).filter(
              (r) => r.id !== id,
            ),
          },
        },
      };
    });
  }, []);

  const completeWeeklyReview = useCallback(
    (newAdjustments: NewAdjustmentInput[], note?: string) => {
      const today = todayStr();
      const weekStart = getMondayStr(today);
      setState((prev: RoutineStoreState) => {
        const metrics = computeWeeklyMetrics(today, prev);
        const dedupedInputs = newAdjustments.filter(
          (item) => !isDuplicateRoutine(item, prev.adjustments)
        );
        const created: Adjustment[] = dedupedInputs.map(
          (item: NewAdjustmentInput) => ({
            id: `adj_${nanoid(6)}`,
            title: item.title,
            module: item.module,
            checkType: item.checkType,
            targetValue: item.targetValue,
            cueWhen: item.cueWhen,
            actionThen: item.actionThen,
            status: 'practicing',
            startDate: today,
            previousStepId: item.previousStepId,
            planId: item.planId,
          })
        );

        // If any new adjustment steps up a previous practicing step, archive/stabilize old step cleanly
        const steppedIds = new Set(
          created
            .map((c: Adjustment) => c.previousStepId)
            .filter((v: string | undefined): v is string => Boolean(v))
        );
        const updatedExisting = prev.adjustments.map((a: Adjustment) =>
          steppedIds.has(a.id) && a.status === 'practicing'
            ? { ...a, status: 'stabilized' as const, stabilizedDate: today }
            : a
        );

        const reviewRecord: WeeklyReview = {
          id: `wr_${nanoid(6)}`,
          weekStart,
          avgSleepHours: metrics.avgSleepHours,
          wakeTimeStdMinutes: metrics.wakeTimeStdMinutes,
          avgWorkHours: metrics.avgWorkHours,
          totalWorkHours: metrics.totalWorkHours,
          totalLearnMinutes: metrics.totalLearnMinutes,
          avgLifeHours: metrics.avgLifeHours,
          lifeDimensionCounts: metrics.lifeDimensionCounts,
          smileCount: metrics.smiles.length,
          chosenAdjustmentIds: created.map((c: Adjustment) => c.id),
          note,
          completedAt: new Date().toISOString(),
        };

        return {
          ...prev,
          settings: {
            ...prev.settings,
            phase: 'calibration',
          },
          adjustments: [...updatedExisting, ...created],
          weeklyReviews: [...prev.weeklyReviews, reviewRecord],
        };
      });
    },
    []
  );

  const createLearningPlan = useCallback(
    (plan: Omit<LearningPlan, 'id'>, stages?: string[]): string => {
      const id = `plan_${nanoid(6)}`;
      setState((prev: RoutineStoreState) => {
        const newPlan: LearningPlan = { ...plan, id };
        const newStages: GoalStage[] = (stages || []).map(
          (name: string, index: number) => ({
            id: `st_${nanoid(6)}`,
            planId: id,
            order: index + 1,
            name,
            status: index === 0 ? 'in_progress' : 'todo',
          })
        );
        return {
          ...prev,
          learningPlans: [...prev.learningPlans, newPlan],
          goalStages: [...prev.goalStages, ...newStages],
        };
      });
      return id;
    },
    []
  );

  const updateLearningPlan = useCallback(
    (id: string, patch: Partial<LearningPlan>) => {
      setState((prev: RoutineStoreState) => ({
        ...prev,
        learningPlans: prev.learningPlans.map((p: LearningPlan) =>
          p.id === id ? { ...p, ...patch } : p
        ),
      }));
    },
    []
  );

  const toggleGoalStage = useCallback((stageId: string) => {
    setState((prev: RoutineStoreState) => ({
      ...prev,
      goalStages: prev.goalStages.map((s: GoalStage) => {
        if (s.id !== stageId) return s;
        const nextStatus =
          s.status === 'done'
            ? 'todo'
            : s.status === 'todo'
              ? 'in_progress'
              : 'done';
        return { ...s, status: nextStatus };
      }),
    }));
  }, []);

  const addGoalStage = useCallback((planId: string, name: string) => {
    setState((prev: RoutineStoreState) => {
      const existing = prev.goalStages.filter(
        (s: GoalStage) => s.planId === planId
      );
      const next: GoalStage = {
        id: `st_${nanoid(6)}`,
        planId,
        order: existing.length + 1,
        name,
        status: 'todo',
      };
      return { ...prev, goalStages: [...prev.goalStages, next] };
    });
  }, []);

  const toggleMilestone = useCallback((milestoneId: string) => {
    const today = todayStr();
    setState((prev: RoutineStoreState) => ({
      ...prev,
      milestones: prev.milestones.map((m: Milestone) =>
        m.id === milestoneId
          ? { ...m, doneAt: m.doneAt ? undefined : today }
          : m
      ),
    }));
  }, []);

  const addMilestone = useCallback(
    (planId: string, title: string, metricValue?: number, link?: string) => {
      setState((prev: RoutineStoreState) => ({
        ...prev,
        milestones: [
          ...prev.milestones,
          {
            id: `ms_${nanoid(6)}`,
            planId,
            title,
            metricValue,
            link,
          },
        ],
      }));
    },
    []
  );

  const promoteHabitToGoal = useCallback((habitId: string) => {
    setState((prev: RoutineStoreState) => {
      const habit = prev.learningPlans.find(
        (p: LearningPlan) => p.id === habitId
      );
      if (!habit) return prev;
      const newGoal: LearningPlan = {
        id: `plan_${nanoid(6)}`,
        name: `${habit.name} · 阶段冲刺`,
        type: 'goal',
        subDimension: habit.subDimension,
        status: 'active',
        defaultMinutes: Math.max(30, habit.defaultMinutes),
        deadline: dayjs().add(90, 'day').format('YYYY-MM-DD'),
        weeklyTargetMinutes: 300,
        originPlanId: habit.id,
      };
      return {
        ...prev,
        learningPlans: [...prev.learningPlans, newGoal],
      };
    });
    toast.success('已由习惯升级为新的阶段目标');
  }, []);

  const distillGoalToHabit = useCallback((goalId: string) => {
    setState((prev: RoutineStoreState) => {
      const goal = prev.learningPlans.find(
        (p: LearningPlan) => p.id === goalId
      );
      if (!goal) return prev;
      const newHabit: LearningPlan = {
        id: `plan_${nanoid(6)}`,
        name: `${goal.name} · 保持习惯`,
        type: 'habit',
        subDimension: goal.subDimension,
        status: 'active',
        defaultMinutes: 20,
        weeklyFrequency: 3,
        minMinutes: 15,
        originPlanId: goal.id,
      };
      return {
        ...prev,
        learningPlans: [
          ...prev.learningPlans.map((p: LearningPlan) =>
            p.id === goalId ? { ...p, status: 'completed' as const } : p
          ),
          newHabit,
        ],
      };
    });
    toast.success('目标已完成，并沉淀为长期习惯');
  }, []);

  const reconcileDayQuickly = useCallback(
    (input: QuickReconcileInput): { autoCheckedCount: number } => {
      let autoCheckedCount = 0;
      const completedAt = new Date().toISOString();

      setState((prev: RoutineStoreState) => {
        const dayStart = dayjs(`${input.date} 00:00:00`).valueOf();
        const dayEnd = dayjs(`${input.date} 24:00:00`).valueOf();

        // Remove closed entries belonging to input.date so clean 24h ledger blocks replace them
        const filteredEntries = prev.timeEntries.filter((e: TimeEntry) => {
          if (!e.endAt) return true;
          if (e.category === 'sleep') {
            return dayjs(e.endAt).format('YYYY-MM-DD') !== input.date;
          }
          const s = dayjs(e.startAt).valueOf();
          const en = dayjs(e.endAt).valueOf();
          return en <= dayStart || s >= dayEnd;
        });

        const nextEntries: TimeEntry[] = [...filteredEntries];

        if (input.sleepHours > 0) {
          const wakeEnd = dayjs(`${input.date} ${input.wakeTime}:00`);
          const sleepStart = wakeEnd.subtract(
            Math.round(input.sleepHours * 60),
            'minute'
          );
          nextEntries.push({
            id: `rec_sleep_${nanoid(6)}`,
            category: 'sleep',
            startAt: sleepStart.toISOString(),
            endAt: wakeEnd.toISOString(),
            source: 'anchor',
          });
        }

        if (input.dayMode === 'workday' && input.workHours > 0) {
          const workEnd = dayjs(`${input.date} ${input.workEndTime}:00`);
          const workStart = workEnd.subtract(
            Math.round(input.workHours * 60),
            'minute'
          );
          nextEntries.push({
            id: `rec_work_${nanoid(6)}`,
            category: 'work',
            startAt: workStart.toISOString(),
            endAt: workEnd.toISOString(),
            source: 'anchor',
          });
        }

        if (input.learnMinutes > 0) {
          const learnStart = dayjs(`${input.date} 20:00:00`);
          nextEntries.push({
            id: `rec_learn_${nanoid(6)}`,
            category: 'learn',
            planId: input.learnPlanId,
            startAt: learnStart.toISOString(),
            endAt: learnStart.add(input.learnMinutes, 'minute').toISOString(),
            source: 'anchor',
          });
        }

        nextEntries.sort(
          (a: TimeEntry, b: TimeEntry) =>
            dayjs(a.startAt).valueOf() - dayjs(b.startAt).valueOf()
        );

        const fullReview: DailyReview = {
          date: input.date,
          lifeDimensionIds: input.lifeDimensionIds,
          smile: input.smile.trim(),
          mood: input.mood,
          completedAt,
        };
        const otherReviews = prev.dailyReviews.filter(
          (r: DailyReview) => r.date !== input.date
        );
        const nextDailyReviews = [...otherReviews, fullReview];

        const nextSettings: UserSettings = {
          ...prev.settings,
          dayModeOverrides: {
            ...(prev.settings.dayModeOverrides || {}),
            [input.date]: input.dayMode,
          },
        };

        const tempState: RoutineStoreState = {
          ...prev,
          settings: nextSettings,
          timeEntries: nextEntries,
          dailyReviews: nextDailyReviews,
        };

        let nextChecks = [...prev.adjustmentChecks];
        const trackable = prev.adjustments.filter(
          (a: Adjustment) =>
            a.status === 'practicing' || a.status === 'stabilized'
        );
        trackable.forEach((adj: Adjustment) => {
          const evaluated = evaluateAdjustmentForDate(
            adj,
            input.date,
            tempState
          );
          if (evaluated === null) return;
          if (evaluated && adj.status === 'practicing') {
            autoCheckedCount += 1;
          }
          nextChecks = nextChecks.filter(
            (c: AdjustmentCheck) =>
              !(c.adjustmentId === adj.id && c.date === input.date)
          );
          nextChecks.push({
            id: `chk_${nanoid(8)}`,
            adjustmentId: adj.id,
            date: input.date,
            done: evaluated,
            auto: true,
          });
        });

        return {
          ...prev,
          settings: nextSettings,
          timeEntries: nextEntries,
          dailyReviews: nextDailyReviews,
          adjustmentChecks: nextChecks,
        };
      });

      return { autoCheckedCount };
    },
    []
  );

  const simulateDayMoment = useCallback((moment: DayMomentKey) => {
    const today = todayStr();
    const now = dayjs();
    const dayStart = dayjs(`${today} 00:00:00`).valueOf();
    const dayEnd = dayjs(`${today} 24:00:00`).valueOf();

    setState((prev: RoutineStoreState) => {
      // Remove any existing today entries or active entries
      const pastEntries = prev.timeEntries
        .filter((e: TimeEntry) => {
          if (e.endAt === null) return false;
          if (e.category === 'sleep') {
            return dayjs(e.endAt).format('YYYY-MM-DD') !== today;
          }
          const s = dayjs(e.startAt).valueOf();
          const en = dayjs(e.endAt).valueOf();
          return en <= dayStart || s >= dayEnd;
        });

      const activePlanId =
        prev.learningPlans.find((p: LearningPlan) => p.status === 'active')
          ?.id || 'plan_ielts';

      const todayEntries: TimeEntry[] = [];
      let dayMode: DayMode = 'workday';

      if (moment === 'midnight_reset') {
        // Fresh 00:00 midnight reset: 0h across all 4 bars, clean slate
        dayMode = 'workday';
      } else if (moment === 'morning_wake') {
        // Currently sleeping for 7h 45m, ready to tap "我起床了"
        const sleepStart = now.subtract(465, 'minute');
        todayEntries.push({
          id: `sim_sleep_active_${nanoid(5)}`,
          category: 'sleep',
          startAt: sleepStart.toISOString(),
          endAt: null,
          plannedEndAt: now.add(15, 'minute').toISOString(),
          source: 'checkin',
        });
      } else if (moment === 'workday_live') {
        // Workday daytime: Slept 7.8h, learned 30m, currently working (4.2h elapsed)
        const prevDate = dayjs(today).subtract(1, 'day').format('YYYY-MM-DD');
        todayEntries.push({
          id: `sim_sleep_done_${nanoid(5)}`,
          category: 'sleep',
          startAt: dayjs(`${prevDate} 23:45:00`).toISOString(),
          endAt: dayjs(`${today} 07:35:00`).toISOString(),
          source: 'checkin',
        });
        const workStart = now.subtract(255, 'minute');
        todayEntries.push({
          id: `sim_work_active_${nanoid(5)}`,
          category: 'work',
          startAt: workStart.toISOString(),
          endAt: null,
          plannedEndAt: workStart.add(8, 'hour').toISOString(),
          source: 'checkin',
        });
      } else if (moment === 'holiday_mode') {
        // Holiday / Weekend 8+0+16 mode: Slept 8.1h, Work 0h (holiday), Learn 45m, currently in Life (Health)
        dayMode = 'holiday';
        const prevDate = dayjs(today).subtract(1, 'day').format('YYYY-MM-DD');
        todayEntries.push({
          id: `sim_hol_sleep_${nanoid(5)}`,
          category: 'sleep',
          startAt: dayjs(`${prevDate} 23:55:00`).toISOString(),
          endAt: dayjs(`${today} 08:05:00`).toISOString(),
          source: 'checkin',
        });
        const learnEnd = now.subtract(70, 'minute');
        todayEntries.push({
          id: `sim_hol_learn_${nanoid(5)}`,
          category: 'learn',
          planId: activePlanId,
          startAt: learnEnd.subtract(45, 'minute').toISOString(),
          endAt: learnEnd.toISOString(),
          source: 'checkin',
        });
        const lifeStart = now.subtract(60, 'minute');
        todayEntries.push({
          id: `sim_hol_life_${nanoid(5)}`,
          category: 'life',
          lifeDimensionId: 'dim_health',
          startAt: lifeStart.toISOString(),
          endAt: null,
          plannedEndAt: lifeStart.add(120, 'minute').toISOString(),
          source: 'checkin',
        });
      } else if (moment === 'evening_reconcile') {
        // Full workday ready for 30s evening reconcile
        const prevDate = dayjs(today).subtract(1, 'day').format('YYYY-MM-DD');
        todayEntries.push({
          id: `sim_eve_sleep_${nanoid(5)}`,
          category: 'sleep',
          startAt: dayjs(`${prevDate} 23:45:00`).toISOString(),
          endAt: dayjs(`${today} 07:45:00`).toISOString(),
          source: 'checkin',
        });
        todayEntries.push({
          id: `sim_eve_work_${nanoid(5)}`,
          category: 'work',
          startAt: dayjs(`${today} 09:30:00`).toISOString(),
          endAt: dayjs(`${today} 18:00:00`).toISOString(),
          source: 'checkin',
        });
        todayEntries.push({
          id: `sim_eve_learn_${nanoid(5)}`,
          category: 'learn',
          planId: activePlanId,
          startAt: dayjs(`${today} 20:00:00`).toISOString(),
          endAt: dayjs(`${today} 20:45:00`).toISOString(),
          source: 'checkin',
        });
      }

      return {
        ...prev,
        settings: {
          ...prev.settings,
          dayModeOverrides: {
            ...(prev.settings.dayModeOverrides || {}),
            [today]: dayMode,
          },
        },
        timeEntries: [...pastEntries, ...todayEntries],
      };
    });

    const msgMap: Record<DayMomentKey, string> = {
      midnight_reset: '已模拟：🕛 00:00 零点刚清空重置（4条进度条归零，开启新一天24h）',
      morning_wake: '已模拟：☀️ 07:30 早晨刚醒（点击「我起床了」即可结算昨晚睡眠）',
      workday_live: '已模拟：💼 工作日白天（已睡7.8h，正在工作计时中，可随时点其他进度条切换）',
      holiday_mode: '已模拟：🌴 节假日/周末模式（8+0+16 结构，工作0h休假，生活目标扩容至14.5h）',
      evening_reconcile: '已模拟：🌙 晚间 21:30（今日睡8h·工8.5h·学45m，已为你打开30秒对账单）',
    };
    toast.success(msgMap[moment]);
  }, []);

  const simulateStaleEntry = useCallback(() => {
    const startIso = dayjs().subtract(18, 'hour').toISOString();
    setState((prev: RoutineStoreState) => {
      const closed = prev.timeEntries.map((e: TimeEntry) =>
        e.endAt === null ? { ...e, endAt: new Date().toISOString() } : e
      );
      return {
        ...prev,
        timeEntries: [
          ...closed,
          {
            id: `stale_${nanoid(6)}`,
            category: 'work',
            startAt: startIso,
            endAt: null,
            plannedEndAt: dayjs(startIso).add(8, 'hour').toISOString(),
            source: 'checkin',
          },
        ],
      };
    });
  }, []);

  const value = useMemo<RoutineContextValue>(
    () => ({
      state,
      activeEntry,
      authStatus,
      authError,
      sessionUser,
      syncStatus,
      lastSyncedAt,
      loginWithFeishu,
      logoutFeishu,
      refreshSession,
      syncNow,
      loadPreset,
      resetAllData,
      updateSettings,
      setDayMode,
      completeOnboarding,
      updateLifeDimension,
      addLifeDimension,
      deleteLifeDimension,
      updateIdentity,
      applyCoachMemoryOps,
      upsertCoachMemories,
      deleteCoachMemory,
      addCoachCommitment,
      updateCoachCommitmentStatus,
      deleteCoachCommitment,
      updateCoachSoul,
      saveCoachThread,
      scheduleCoachReminder,
      deleteScheduledReminder,
      startCheckIn,
      endCheckIn,
      resolveStaleEntry,
      upsertTimeEntry,
      batchUpsertTimeEntries,
      deleteTimeEntry,
      applyAnchorEntry,
      reconcileDayQuickly,
      saveDailyReview,
      toggleManualAdjustmentCheck,
      updateAdjustment,
      deleteAdjustment,
      restoreStateSnapshot,
      submitAutomaticitySurvey,
      stabilizeAdjustment,
      rollbackAdjustment,
      completeWeeklyReview,
      createLearningPlan,
      updateLearningPlan,
      toggleGoalStage,
      addGoalStage,
      toggleMilestone,
      addMilestone,
      promoteHabitToGoal,
      distillGoalToHabit,
      simulateStaleEntry,
      simulateDayMoment,
    }),
    [
      state,
      activeEntry,
      authStatus,
      authError,
      sessionUser,
      syncStatus,
      lastSyncedAt,
      loginWithFeishu,
      logoutFeishu,
      refreshSession,
      syncNow,
      loadPreset,
      resetAllData,
      updateSettings,
      setDayMode,
      completeOnboarding,
      updateLifeDimension,
      addLifeDimension,
      deleteLifeDimension,
      updateIdentity,
      applyCoachMemoryOps,
      upsertCoachMemories,
      deleteCoachMemory,
      addCoachCommitment,
      updateCoachCommitmentStatus,
      deleteCoachCommitment,
      updateCoachSoul,
      saveCoachThread,
      scheduleCoachReminder,
      deleteScheduledReminder,
      startCheckIn,
      endCheckIn,
      resolveStaleEntry,
      upsertTimeEntry,
      batchUpsertTimeEntries,
      deleteTimeEntry,
      applyAnchorEntry,
      reconcileDayQuickly,
      saveDailyReview,
      toggleManualAdjustmentCheck,
      updateAdjustment,
      deleteAdjustment,
      restoreStateSnapshot,
      submitAutomaticitySurvey,
      stabilizeAdjustment,
      rollbackAdjustment,
      completeWeeklyReview,
      createLearningPlan,
      updateLearningPlan,
      toggleGoalStage,
      addGoalStage,
      toggleMilestone,
      addMilestone,
      promoteHabitToGoal,
      distillGoalToHabit,
      simulateStaleEntry,
      simulateDayMoment,
    ]
  );

  return (
    <RoutineContext.Provider value={value}>{children}</RoutineContext.Provider>
  );
};

export function useRoutine(): RoutineContextValue {
  const ctx = useContext(RoutineContext);
  if (!ctx) {
    throw new Error('useRoutine must be used inside RoutineProvider');
  }
  return ctx;
}
