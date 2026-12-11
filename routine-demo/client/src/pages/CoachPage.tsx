import React, { useCallback, useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  Bell,
  BookmarkCheck,
  CalendarClock,
  Check,
  Compass,
  Edit3,
  HeartHandshake,
  MoreHorizontal,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { isDuplicateRoutine } from '../agent/actionPatrol';
import { useRoutine } from '../context/RoutineContext';
import { createDefaultPushSettings } from '../data/presets';
import {
  COACH_MEMORY_LABELS,
  COACH_SOUL_PRESET_LABELS,
  type CoachMemoryItem,
  type ModuleKey,
} from '../types/routine';
import { getAIProviderLabel, isAIConfigured, loadAIConfig } from '../utils/aiClient';
import {
  buildCoachOpeningGreeting,
  archiveCoachSession,
  clearCoachMessages,
  deleteCoachSession,
  loadCoachHistory,
  type CoachArchivedSession,
  loadCoachMessages,
  mergeCoachThreads,
  sanitizeCoachVisibleText,
  saveCoachMessages,
  sendCoachMessage,
  toCloudCoachThread,
  type CoachAction,
  type CoachChatMessage,
} from '../utils/aiCoach';
import { calcBedTimeFromWake, todayStr } from '../utils/routineEngine';
import { playTactile } from '../utils/tactile';
import { AIConfigSheet } from '../components/routine/AIConfigSheet';
import { BottomSheet } from '../components/routine/BottomSheet';
import { CoachSoulSheet } from '../components/routine/CoachSoulSheet';
import { MINERAL_TONE } from '../components/routine/DayDistributionBar';

interface CoachPageProps {
  pendingPrompt?: { id: number; text: string } | null;
  onConsumedPrompt?: () => void;
}

const NATURAL_QUICK_REPLIES: readonly {
  label: string;
  prompt: string;
  fillOnly?: boolean;
}[] = [
  {
    label: '最近老熬夜 / 起不来',
    prompt: '我最近老是熬夜、白天没精神，帮我理一下作息和卡点',
  },
  {
    label: '帮我补记今天',
    prompt: '帮我补记一下今天的时间线：',
    fillOnly: true,
  },
  {
    label: '理一下接下来的节奏',
    prompt: '结合我现在的真实作息和目标，帮我安排一下接下来几天最现实的节奏',
  },
];

function buildIsoPair(
  dateStr: string,
  category: ModuleKey,
  startHHMM: string,
  endHHMM: string,
  crossMidnightStart?: boolean,
): { startAt: string; endAt: string } {
  const endD = dayjs(`${dateStr} ${endHHMM}:00`);
  let startD = dayjs(`${dateStr} ${startHHMM}:00`);
  if (!endD.isAfter(startD) && (category === 'sleep' || crossMidnightStart)) {
    startD = startD.subtract(1, 'day');
  } else if (!endD.isAfter(startD)) {
    return {
      startAt: startD.toISOString(),
      endAt: startD.add(30, 'minute').toISOString(),
    };
  }
  return {
    startAt: startD.toISOString(),
    endAt: endD.toISOString(),
  };
}

function renderActionIcon(action: CoachAction) {
  if (action.type === 'log_entries') {
    const firstCat = action.entries[0]?.category ?? 'work';
    return (
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: MINERAL_TONE[firstCat] }}
      />
    );
  }
  if (action.type === 'edit_or_delete_entry') {
    return <Edit3 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'switch_state') {
    return <Play className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'update_schedule') {
    return <CalendarClock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'add_routine') {
    return <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'update_routine') {
    return <Edit3 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'delete_routine') {
    return <Trash2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'update_dan_koe') {
    return <Compass className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'save_daily_review') {
    return <HeartHandshake className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  if (action.type === 'update_coach_soul') {
    return <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
  }
  return <Bell className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--c-signal)' }} />;
}

export const CoachPage: React.FC<CoachPageProps> = ({
  pendingPrompt,
  onConsumedPrompt,
}) => {
  const {
    state,
    activeEntry,
    startCheckIn,
    endCheckIn,
    upsertTimeEntry,
    deleteTimeEntry,
    batchUpsertTimeEntries,
    saveDailyReview,
    updateSettings,
    setDayMode,
    updateAdjustment,
    deleteAdjustment,
    restoreStateSnapshot,
    completeWeeklyReview,
    updateIdentity,
    applyCoachMemoryOps,
    deleteCoachMemory,
    updateCoachSoul,
    saveCoachThread,
    scheduleCoachReminder,
  } = useRoutine();

  const [messages, setMessages] = useState<CoachChatMessage[]>(() =>
    mergeCoachThreads(loadCoachMessages(), state.settings.coachThread),
  );
  const [input, setInput] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [aiConfigOpen, setAiConfigOpen] = useState<boolean>(false);
  const [memoriesOpen, setMemoriesOpen] = useState<boolean>(false);
  const [soulOpen, setSoulOpen] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [history, setHistory] = useState<CoachArchivedSession[]>([]);
  const [aiCfgTick, setAiCfgTick] = useState<number>(0);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const consumedPromptIdRef = useRef<number>(0);
  const queuedSendAfterConfigRef = useRef<string | null>(null);
  const lastSavedThreadJsonRef = useRef<string>('');
  const stateRef = useRef(state);
  stateRef.current = state;
  const undoSnapshotsRef = useRef<Record<string, typeof state>>({});
  const executeSingleActionRef = useRef<
    (action: CoachAction) => { ok: boolean; detail: string }
  >(() => ({ ok: false, detail: '未就绪' }));

  const aiCfg = loadAIConfig();
  const aiReady = isAIConfigured(aiCfg);
  const allMemories = state.settings.coachMemories ?? [];
  const activeMemories = allMemories.filter((m) => m.status !== 'resolved');
  const resolvedMemories = allMemories.filter((m) => m.status === 'resolved');
  const soulLabel =
    COACH_SOUL_PRESET_LABELS[state.settings.coachSoul?.preset ?? 'sharp'] ??
    '清醒直白';
  const openingGreeting = buildCoachOpeningGreeting(state);

  // Merge cloud thread when hydrated from Feishu backend on another device
  useEffect(() => {
    const cloudThread = state.settings.coachThread;
    if (!cloudThread || cloudThread.length === 0) return;
    const incomingJson = JSON.stringify(cloudThread);
    if (incomingJson === lastSavedThreadJsonRef.current) return;
    lastSavedThreadJsonRef.current = incomingJson;
    setMessages((prev) => mergeCoachThreads(prev, cloudThread));
  }, [state.settings.coachThread]);

  useEffect(() => {
    saveCoachMessages(messages);
    const nextCloud = toCloudCoachThread(messages);
    const nextJson = JSON.stringify(nextCloud);
    if (nextJson !== lastSavedThreadJsonRef.current && nextCloud.length > 0) {
      lastSavedThreadJsonRef.current = nextJson;
      saveCoachThread(nextCloud);
    }
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, saveCoachThread, sending]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      listEndRef.current?.scrollIntoView({ behavior: 'auto' });
    };
    vv.addEventListener('resize', onResize, { passive: true });
    return () => {
      vv.removeEventListener('resize', onResize);
    };
  }, []);

  const handleSend = useCallback(
    async (overrideText?: string) => {
      const content = (overrideText ?? input).trim();
      if (!content || sending) return;

      if (!isAIConfigured()) {
        queuedSendAfterConfigRef.current = content;
        if (!overrideText) setInput('');
        toast.info('先配置模型');
        setAiConfigOpen(true);
        return;
      }

      const userMsg: CoachChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: content,
        createdAt: new Date().toISOString(),
      };

      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      if (!overrideText) setInput('');
      playTactile('tap');
      setSending(true);

      const assistantMsgId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      let snapCaptured = false;

      try {
        const reply = await sendCoachMessage(nextHistory, stateRef.current, {
          onExecuteAction: (act) => {
            if (!snapCaptured) {
              undoSnapshotsRef.current[assistantMsgId] = JSON.parse(
                JSON.stringify(stateRef.current),
              ) as typeof state;
              snapCaptured = true;
            }
            return executeSingleActionRef.current(act);
          },
        });
        let savedMemories: CoachChatMessage['savedMemories'];
        let memoryOpLabels: string[] | undefined;
        if (!reply.offTopic && reply.memoryOps.length > 0) {
          const opResult = applyCoachMemoryOps(reply.memoryOps);
          if (opResult.labels.length > 0) {
            memoryOpLabels = opResult.labels;
          }
          if (reply.memories.length > 0) {
            savedMemories = reply.memories;
          }
        }
        const rawActions =
          !reply.offTopic && reply.actions.length > 0 ? reply.actions : [];
        const autoAppliedIndexes = reply.executedActionIndexes;
        const autoAppliedSummaries = reply.executedActionSummaries;
        if (snapCaptured && autoAppliedSummaries.length === 0) {
          delete undoSnapshotsRef.current[assistantMsgId];
        }

        const assistantMsg: CoachChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          text: sanitizeCoachVisibleText(reply.text),
          actions: rawActions.length > 0 ? rawActions : undefined,
          appliedActionIndexes: autoAppliedIndexes,
          appliedActionSummaries:
            autoAppliedSummaries.length > 0 ? autoAppliedSummaries : undefined,
          excludedFromMemory: reply.offTopic || undefined,
          savedMemories,
          memoryOpLabels,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => {
          if (reply.offTopic) {
            return [
              ...prev.map((m) =>
                m.id === userMsg.id ? { ...m, excludedFromMemory: true } : m,
              ),
              assistantMsg,
            ];
          }
          return [...prev, assistantMsg];
        });
        playTactile(autoAppliedIndexes.length > 0 ? 'complete' : 'soft');
      } catch (err: unknown) {
        if (snapCaptured && undoSnapshotsRef.current[assistantMsgId]) {
          restoreStateSnapshot(undoSnapshotsRef.current[assistantMsgId]);
          delete undoSnapshotsRef.current[assistantMsgId];
        }
        const errMsg =
          (
            err as {
              response?: { data?: { error?: { message?: string }; message?: string } };
            }
          )?.response?.data?.error?.message ||
          (err instanceof Error ? err.message : '请求失败，请检查模型配置或网络');
        toast.error(errMsg);
      } finally {
        setSending(false);
      }
    },
    [applyCoachMemoryOps, input, messages, restoreStateSnapshot, sending],
  );

  useEffect(() => {
    const onNudge = () => {
      setMessages(loadCoachMessages());
    };
    window.addEventListener('routine-coach-nudge', onNudge);
    return () => window.removeEventListener('routine-coach-nudge', onNudge);
  }, []);

  useEffect(() => {
    if (!pendingPrompt || pendingPrompt.id === consumedPromptIdRef.current) {
      return;
    }
    consumedPromptIdRef.current = pendingPrompt.id;
    const text = pendingPrompt.text.trim();
    onConsumedPrompt?.();
    if (text) {
      void handleSend(text);
    }
  }, [pendingPrompt, onConsumedPrompt, handleSend]);

  const executeSingleAction = useCallback(
    (action: CoachAction): { ok: boolean; detail: string } => {
      const today = todayStr();
      if (action.type === 'log_entries') {
        const payload = action.entries.map((item) => {
          const { startAt, endAt } = buildIsoPair(
            today,
            item.category,
            item.startHHMM,
            item.endHHMM,
            item.crossMidnightStart,
          );
          return {
            category: item.category,
            startAt,
            endAt,
            source: 'backfill' as const,
            note: item.note,
          };
        });
        batchUpsertTimeEntries(payload);
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'edit_or_delete_entry') {
        const existing = stateRef.current.timeEntries.find(
          (e) => e.id === action.entryId,
        );
        if (!existing) {
          return { ok: false, detail: '未找到该条时间记录，可能已被修改或删除' };
        }
        if (action.operation === 'delete') {
          deleteTimeEntry(action.entryId);
          return { ok: true, detail: action.summary };
        }
        const nextCat = action.category ?? existing.category;
        let nextStartAt = existing.startAt;
        let nextEndAt = existing.endAt;
        if (action.startHHMM || action.endHHMM) {
          const baseDate = dayjs(existing.endAt ?? existing.startAt).format(
            'YYYY-MM-DD',
          );
          const sHHMM = action.startHHMM ?? dayjs(existing.startAt).format('HH:mm');
          const eHHMM =
            action.endHHMM ??
            dayjs(existing.endAt ?? new Date()).format('HH:mm');
          const pair = buildIsoPair(
            baseDate,
            nextCat,
            sHHMM,
            eHHMM,
            action.crossMidnightStart,
          );
          nextStartAt = pair.startAt;
          nextEndAt = action.endHHMM ? pair.endAt : existing.endAt;
        }
        upsertTimeEntry({
          id: existing.id,
          category: nextCat,
          planId: existing.planId,
          lifeDimensionId: existing.lifeDimensionId,
          startAt: nextStartAt,
          endAt: nextEndAt,
          plannedEndAt: existing.plannedEndAt,
          source: existing.source,
          note: action.note !== undefined ? action.note : existing.note,
        });
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'switch_state') {
        if (action.action === 'end') {
          if (!activeEntry) {
            return { ok: false, detail: '当前没有正在进行中的计时' };
          }
          endCheckIn();
        } else if (action.action === 'life') {
          if (activeEntry) endCheckIn();
          startCheckIn('life');
        } else {
          startCheckIn(action.action);
        }
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'update_schedule') {
        const curWake = action.wakeTargetTime ?? state.settings.wakeTargetTime;
        const curSleepH = action.sleepTargetHours ?? state.settings.sleepTargetHours;
        const computedBed =
          action.bedTargetTime ??
          (action.wakeTargetTime || action.sleepTargetHours !== undefined
            ? calcBedTimeFromWake(curWake, curSleepH)
            : state.settings.bedTargetTime);

        updateSettings({
          ...(action.wakeTargetTime ? { wakeTargetTime: action.wakeTargetTime } : {}),
          ...(action.sleepTargetHours !== undefined
            ? { sleepTargetHours: action.sleepTargetHours }
            : {}),
          ...(action.workTargetHours !== undefined
            ? { workTargetHours: action.workTargetHours }
            : {}),
          ...(action.eveningStartTime ? { eveningStartTime: action.eveningStartTime } : {}),
          bedTargetTime: computedBed,
        });
        if (action.todayMode) {
          setDayMode(today, action.todayMode);
        }
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'add_routine') {
        if (isDuplicateRoutine(action.routine, stateRef.current.adjustments)) {
          return { ok: true, detail: `已存在同类习惯「${action.routine.title}」` };
        }
        completeWeeklyReview([action.routine], '由教练添加');
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'update_routine') {
        const existing = stateRef.current.adjustments.find(
          (a) => a.id === action.adjustmentId,
        );
        if (!existing) {
          return { ok: false, detail: '未找到对应习惯' };
        }
        updateAdjustment(action.adjustmentId, {
          ...(action.title ? { title: action.title } : {}),
          ...(action.targetValue ? { targetValue: action.targetValue } : {}),
          ...(action.cueWhen ? { cueWhen: action.cueWhen } : {}),
          ...(action.actionThen ? { actionThen: action.actionThen } : {}),
        });
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'delete_routine') {
        const existing = stateRef.current.adjustments.find(
          (a) => a.id === action.adjustmentId,
        );
        if (!existing) {
          return { ok: false, detail: '未找到对应习惯' };
        }
        deleteAdjustment(action.adjustmentId);
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'update_dan_koe') {
        updateIdentity(action.identity);
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'save_daily_review') {
        saveDailyReview({
          date: today,
          lifeDimensionIds: action.lifeDimensionIds,
          smile: action.smile,
          mood: action.mood,
        });
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'update_coach_soul') {
        updateCoachSoul({
          preset: action.preset,
          customPrompt: action.customPrompt,
          updatedAt: new Date().toISOString(),
        });
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'schedule_reminder') {
        const now = dayjs();
        const baseDate = action.date ?? today;
        let fire = dayjs(`${baseDate} ${action.timeHHMM}:00`);
        if (!action.date && fire.isBefore(now.subtract(2, 'minute'))) {
          fire = fire.add(1, 'day');
        }
        const isTomorrow = fire.format('YYYY-MM-DD') !== today;
        const timeLabel = isTomorrow
          ? `明日 ${action.timeHHMM}`
          : action.timeHHMM;
        scheduleCoachReminder({
          fireAtIso: fire.toISOString(),
          timeLabel,
          title: action.title,
          body: action.body,
        });
        return { ok: true, detail: action.summary };
      }

      if (action.type === 'update_push_plan') {
        const curPush = createDefaultPushSettings(state.settings.push);
        updateSettings({
          push: {
            ...curPush,
            ...(action.morningWake !== undefined
              ? { morningWake: action.morningWake }
              : {}),
            ...(action.danKoeInterrupts !== undefined
              ? { danKoeInterrupts: action.danKoeInterrupts }
              : {}),
            ...(action.interruptTimes
              ? { interruptTimes: action.interruptTimes }
              : {}),
            ...(action.maxPerDay !== undefined
              ? { maxPerDay: action.maxPerDay }
              : {}),
          },
        });
        return { ok: true, detail: action.summary };
      }

      return { ok: false, detail: '不支持的操作类型' };
    },
    [
      activeEntry,
      batchUpsertTimeEntries,
      completeWeeklyReview,
      deleteAdjustment,
      deleteTimeEntry,
      endCheckIn,
      saveDailyReview,
      scheduleCoachReminder,
      setDayMode,
      startCheckIn,
      state.settings.bedTargetTime,
      state.settings.push,
      state.settings.sleepTargetHours,
      state.settings.wakeTargetTime,
      updateAdjustment,
      updateCoachSoul,
      updateIdentity,
      updateSettings,
      upsertTimeEntry,
    ],
  );
  executeSingleActionRef.current = executeSingleAction;

  const handleUndoMessageActions = (messageId: string) => {
    const snap = undoSnapshotsRef.current[messageId];
    if (!snap) return;
    restoreStateSnapshot(snap);
    delete undoSnapshotsRef.current[messageId];
    playTactile('soft');
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, appliedActionIndexes: [], appliedActionSummaries: [] }
          : m,
      ),
    );
    toast.info('已撤销本次执行');
  };

  const handleApplyAction = (messageId: string, actionIdx: number, action: CoachAction) => {
    const res = executeSingleAction(action);
    if (!res.ok) {
      playTactile('soft');
      toast.error(res.detail);
      return;
    }
    playTactile('complete');
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const applied = new Set(m.appliedActionIndexes ?? []);
        applied.add(actionIdx);
        const summaries = Array.from(
          new Set([...(m.appliedActionSummaries ?? []), action.summary]),
        );
        return {
          ...m,
          appliedActionIndexes: Array.from(applied),
          appliedActionSummaries: summaries,
        };
      }),
    );
    toast.success('已应用');
  };

  const handleApplyAllActions = (messageId: string, actions: CoachAction[], alreadyApplied: number[]) => {
    const newlyAppliedIndexes: number[] = [];
    const newlyAppliedSummaries: string[] = [];
    let firstError: string | null = null;
    actions.forEach((act, idx) => {
      if (!alreadyApplied.includes(idx)) {
        const res = executeSingleAction(act);
        if (res.ok) {
          newlyAppliedIndexes.push(idx);
          newlyAppliedSummaries.push(act.summary);
        } else if (!firstError) {
          firstError = res.detail;
        }
      }
    });
    if (newlyAppliedIndexes.length === 0) {
      if (firstError) toast.error(firstError);
      return;
    }
    playTactile('complete');
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const applied = Array.from(
          new Set([...(m.appliedActionIndexes ?? []), ...newlyAppliedIndexes]),
        );
        const summaries = Array.from(
          new Set([...(m.appliedActionSummaries ?? []), ...newlyAppliedSummaries]),
        );
        return {
          ...m,
          appliedActionIndexes: applied,
          appliedActionSummaries: summaries,
        };
      }),
    );
    toast.success('已应用');
    if (firstError) toast.error(firstError);
  };

  const handleClearChat = () => {
    playTactile('soft');
    archiveCoachSession(messages);
    lastSavedThreadJsonRef.current = '[]';
    clearCoachMessages();
    saveCoachThread([]);
    setMessages([]);
    toast.info('已开启新对话，旧对话可在「历史对话」找到');
  };

  const openHistory = () => {
    setHistory(loadCoachHistory());
    setHistoryOpen(true);
  };

  const handleRestoreSession = (session: CoachArchivedSession) => {
    playTactile('soft');
    // Archive the current chat first so nothing is lost when switching.
    archiveCoachSession(messages);
    const rest = deleteCoachSession(session.id);
    setHistory(rest);
    lastSavedThreadJsonRef.current = '';
    setMessages(session.messages);
    setHistoryOpen(false);
    toast.info('已切换到历史对话');
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col justify-between gap-2.5"
      style={{ color: 'var(--c-fg)' }}
      data-ai-cfg-tick={aiCfgTick}
    >
      {/* 1. Quiet Header */}
      <header className="relative shrink-0 flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-none">
            教练
          </h1>
          {!aiReady && (
            <span
              className="text-[11px] flex items-center gap-1"
              style={{ color: 'var(--c-fg3)' }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--c-fg3)' }}
              />
              未配置
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              aria-label="开启新对话"
              title="开启新对话"
              className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer active:opacity-60"
              style={{ color: 'var(--c-fg2)' }}
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="更多"
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer active:opacity-60"
            style={{ color: 'var(--c-fg2)' }}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>

        {menuOpen && (
          <>
            <div
              className="fixed inset-0 z-30"
              onClick={() => setMenuOpen(false)}
            />
            <div
              className="absolute right-0 top-9 z-40 w-44 rounded-[14px] py-1 shadow-lg"
              style={{
                backgroundColor: 'var(--c-sheet)',
                border: '1px solid var(--c-line)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setSoulOpen(true);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-[13px] cursor-pointer active:opacity-60"
              >
                <span>教练风格</span>
                <span className="text-[11px]" style={{ color: 'var(--c-fg3)' }}>
                  {soulLabel}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openHistory();
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-[13px] cursor-pointer active:opacity-60"
              >
                <span>历史对话</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setMemoriesOpen(true);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-[13px] cursor-pointer active:opacity-60"
              >
                <span>记忆</span>
                <span className="text-[11px] font-chrono" style={{ color: 'var(--c-fg3)' }}>
                  {activeMemories.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setAiConfigOpen(true);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-[13px] cursor-pointer active:opacity-60"
              >
                <span>模型</span>
                <span className="text-[11px] truncate max-w-[80px]" style={{ color: 'var(--c-fg3)' }}>
                  {aiReady ? getAIProviderLabel(aiCfg) : '未配置'}
                </span>
              </button>
            </div>
          </>
        )}
      </header>

      {/* 2. Scrollable Conversation Stream */}
      <div
        data-scrollable="true"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-0.5 no-scrollbar"
      >
        {!aiReady && (
          <div className="well-tray rounded-[18px] px-3.5 py-3 flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium">
              需要先配置模型
            </span>
            <button
              type="button"
              onClick={() => {
                setAiConfigOpen(true);
              }}
              className="h-8 px-3 rounded-full key-solid text-[13px] font-medium shrink-0 cursor-pointer"
            >
              去配置
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="space-y-3 pt-1">
            <div className="flex flex-col items-start gap-2">
              <div className="max-w-[92%] well-tray rounded-[18px] rounded-bl-[6px] px-3.5 py-2.5 text-[13px] leading-relaxed">
                {openingGreeting}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {NATURAL_QUICK_REPLIES.map((pill) => (
                  <button
                    key={pill.label}
                    type="button"
                    onClick={() => {
                      playTactile('tap');
                      if (pill.fillOnly) {
                        setInput(pill.prompt);
                      } else {
                        void handleSend(pill.prompt);
                      }
                    }}
                    className="h-8 px-3 rounded-full key-cap text-[13px] cursor-pointer active:scale-95 transition-transform"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3 pb-1">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const appliedList = msg.appliedActionIndexes ?? [];
              const actions = msg.actions ?? [];
              const hasPendingActions =
                actions.length > 1 && appliedList.length < actions.length;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-1.5`}
                >
                  <div
                    className={`max-w-[88%] px-3.5 py-2.5 text-[13px] leading-relaxed ${
                      isUser
                        ? 'key-solid rounded-[18px] rounded-br-[6px] whitespace-pre-wrap'
                        : 'well-tray rounded-[18px] rounded-bl-[6px] space-y-1.5'
                    }`}
                  >
                    {isUser ? (
                      msg.text
                    ) : (
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          p: ({ children }) => (
                            <p className="leading-relaxed mb-1.5 last:mb-0">
                              {children}
                            </p>
                          ),
                          strong: ({ children }) => (
                            <strong className="font-semibold">{children}</strong>
                          ),
                          ul: ({ children }) => (
                            <ul className="list-disc pl-4 space-y-1 my-1">
                              {children}
                            </ul>
                          ),
                          ol: ({ children }) => (
                            <ol className="list-decimal pl-4 space-y-1 my-1">
                              {children}
                            </ol>
                          ),
                          li: ({ children }) => (
                            <li className="leading-relaxed">{children}</li>
                          ),
                          h1: ({ children }) => (
                            <div className="font-semibold text-[15px] mt-1">
                              {children}
                            </div>
                          ),
                          h2: ({ children }) => (
                            <div className="font-semibold text-[13px] mt-1">
                              {children}
                            </div>
                          ),
                          h3: ({ children }) => (
                            <div className="font-semibold text-[13px] mt-1">
                              {children}
                            </div>
                          ),
                        }}
                      >
                        {sanitizeCoachVisibleText(msg.text)}
                      </ReactMarkdown>
                    )}
                  </div>

                  {!isUser && msg.excludedFromMemory && (
                    <div
                      className="flex items-center gap-1 px-1 text-[11px]"
                      style={{ color: 'var(--c-fg3)' }}
                    >
                      <ShieldAlert className="w-3 h-3 shrink-0" />
                      <span>未记住</span>
                    </div>
                  )}

                  {!isUser &&
                    ((msg.memoryOpLabels && msg.memoryOpLabels.length > 0) ||
                      (msg.savedMemories && msg.savedMemories.length > 0)) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMemoriesOpen(true);
                        }}
                        className="flex flex-col items-start gap-0.5 px-1 text-[11px] text-left cursor-pointer active:opacity-70"
                        style={{ color: 'var(--c-fg2)' }}
                      >
                        <div className="flex items-center gap-1">
                          <BookmarkCheck
                            className="w-3 h-3 shrink-0"
                            style={{ color: 'var(--c-signal)' }}
                          />
                          <span className="truncate max-w-[300px]">
                            已记住：
                            {msg.memoryOpLabels?.join('；') ??
                              msg.savedMemories?.map((m) => m.content).join('；')}
                          </span>
                        </div>
                      </button>
                    )}

                  {!isUser && actions.length > 0 && (
                    <div className="w-full max-w-[94%] space-y-1.5 pl-0.5">
                      {actions.map((act, idx) => {
                        const applied = appliedList.includes(idx);
                        return (
                          <div
                            key={`${msg.id}_act_${idx}`}
                            className="well-tray rounded-[14px] px-3 py-2 flex items-center justify-between gap-2.5"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {renderActionIcon(act)}
                              <span className="text-[13px] font-medium truncate">
                                {act.summary}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={applied}
                              onClick={() => handleApplyAction(msg.id, idx, act)}
                              className={`h-7 px-2.5 rounded-full text-[11px] font-medium shrink-0 flex items-center gap-1 cursor-pointer disabled:cursor-default ${
                                applied ? 'key-cap opacity-75' : 'key-solid'
                              }`}
                            >
                              {applied && <Check className="w-3 h-3" />}
                              <span>{applied ? '已执行' : '执行'}</span>
                            </button>
                          </div>
                        );
                      })}

                      {appliedList.length > 0 && undoSnapshotsRef.current[msg.id] && (
                        <button
                          type="button"
                          onClick={() => handleUndoMessageActions(msg.id)}
                          className="h-7 px-3 rounded-full key-cap text-[11px] cursor-pointer active:opacity-70"
                          style={{ color: 'var(--c-fg2)' }}
                        >
                          撤销本次执行
                        </button>
                      )}

                      {hasPendingActions && (
                        <button
                          type="button"
                          onClick={() =>
                            handleApplyAllActions(msg.id, actions, appliedList)
                          }
                          className="w-full h-8 rounded-full key-cap text-[13px] font-medium cursor-pointer"
                          style={{ color: 'var(--c-fg)' }}
                        >
                          全部执行
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <div className="flex items-center gap-2 px-1 py-1 text-[13px]" style={{ color: 'var(--c-fg2)' }}>
                <span
                  className="w-2 h-2 rounded-full animate-pulse"
                  style={{ backgroundColor: 'var(--c-signal)' }}
                />
                <span>思考中…</span>
              </div>
            )}
            <div ref={listEndRef} />
          </div>
        )}
      </div>

      {/* 4. Fixed Bottom Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="shrink-0 flex items-center gap-2 pt-0.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="说点什么"
          className="field-input h-10 px-3.5 text-[16px] md:text-[13px] flex-1 rounded-full"
        />
        <button
          type="submit"
          onMouseDown={(e) => e.preventDefault()}
          disabled={sending || !input.trim()}
          aria-label="发送消息"
          className="w-10 h-10 rounded-full key-solid flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      </form>

      <AIConfigSheet
        open={aiConfigOpen}
        onOpenChange={setAiConfigOpen}
        onSaved={() => {
          setAiCfgTick((t) => t + 1);
          const queued = queuedSendAfterConfigRef.current;
          if (queued) {
            queuedSendAfterConfigRef.current = null;
            void handleSend(queued);
          }
        }}
      />

      <CoachSoulSheet
        open={soulOpen}
        onOpenChange={setSoulOpen}
        onOpenAIConfig={() => setAiConfigOpen(true)}
      />

      <BottomSheet
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        title="历史对话"
        description="开启新对话时，旧对话会自动保存在这里"
      >
        <div className="space-y-2 pt-1">
          {history.length === 0 && (
            <div
              className="py-8 text-center text-[13px]"
              style={{ color: 'var(--c-fg3)' }}
            >
              暂无历史对话
            </div>
          )}
          {history.map((session) => (
            <div
              key={session.id}
              className="well-tray rounded-[14px] px-4 py-3 flex items-center gap-3"
            >
              <button
                type="button"
                onClick={() => handleRestoreSession(session)}
                className="flex-1 min-w-0 text-left cursor-pointer active:opacity-60"
              >
                <div className="text-[13px] truncate">{session.title}</div>
                <div
                  className="text-[11px] mt-0.5"
                  style={{ color: 'var(--c-fg3)' }}
                >
                  {new Date(session.archivedAt).toLocaleString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {' · '}
                  {session.messages.length} 条
                </div>
              </button>
              <button
                type="button"
                onClick={() => setHistory(deleteCoachSession(session.id))}
                className="text-[11px] cursor-pointer active:opacity-60 shrink-0"
                style={{ color: 'var(--c-fg3)' }}
              >
                删除
              </button>
            </div>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet
        open={memoriesOpen}
        onOpenChange={setMemoriesOpen}
        title="记忆"
      >
        <div className="space-y-3 pt-1">
          <div className="text-[11px] font-medium px-1" style={{ color: 'var(--c-fg2)' }}>
            记忆 {activeMemories.length}
          </div>
          {allMemories.length === 0 ? (
            <div
              className="well-tray rounded-[16px] p-3 text-[13px] leading-relaxed"
              style={{ color: 'var(--c-fg2)' }}
            >
              还没有
            </div>
          ) : (
            <div
              className="well-tray rounded-[18px] divide-y px-3.5"
              style={{ borderColor: 'var(--c-line)' }}
            >
              {activeMemories.map((mem: CoachMemoryItem) => (
                <div
                  key={mem.id}
                  className="py-2.5 flex items-center justify-between gap-2.5"
                  style={{ borderColor: 'var(--c-line)' }}
                >
                  <div className="min-w-0">
                    <span
                      className="inline-block text-[11px] px-2 py-0.5 rounded-full mr-1.5"
                      style={{
                        backgroundColor: 'var(--c-track)',
                        color: 'var(--c-fg2)',
                      }}
                    >
                      {COACH_MEMORY_LABELS[mem.category] || mem.category}
                    </span>
                    <span className="text-[13px] leading-snug">
                      {mem.content}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="删除记忆"
                    onClick={() => {
                      deleteCoachMemory(mem.id);
                      toast.success('已删除');
                    }}
                    className="w-7 h-7 rounded-full key-cap flex items-center justify-center shrink-0 cursor-pointer"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {resolvedMemories.slice(0, 5).map((mem: CoachMemoryItem) => (
                <div
                  key={mem.id}
                  className="py-2 flex items-center justify-between gap-2.5 opacity-60"
                  style={{ borderColor: 'var(--c-line)' }}
                >
                  <div className="min-w-0">
                    <span
                      className="inline-block text-[11px] px-1.5 py-0.5 rounded-full mr-1.5"
                      style={{
                        backgroundColor: 'var(--c-track)',
                        color: 'var(--c-fg3)',
                      }}
                    >
                      已解决
                    </span>
                    <span className="text-[11px] line-through">
                      {mem.content}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="删除已解决记忆"
                    onClick={() => deleteCoachMemory(mem.id)}
                    className="w-6 h-6 rounded-full key-cap flex items-center justify-center shrink-0 cursor-pointer"
                    style={{ color: 'var(--c-fg3)' }}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
};
