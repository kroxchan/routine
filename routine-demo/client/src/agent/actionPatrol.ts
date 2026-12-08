import dayjs from 'dayjs';
import type {
  Adjustment,
  AdjustmentCheckType,
  ModuleKey,
  RoutineStoreState,
} from '../types/routine';
import type { CoachAction } from '../utils/aiCoach';
import { getDayMode, todayStr } from '../utils/routineEngine';

function normalizeRoutineText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s:：·\-_,，。!！?？「」『』()（）]/g, '')
    .trim();
}

export interface RoutineCandidate {
  title: string;
  module: ModuleKey;
  checkType: AdjustmentCheckType;
  targetValue: string;
}

/**
 * Checks if a routine already exists among active (`practicing` or `stabilized`) items
 * by normalized title match, substring containment within same module, or structured check target.
 */
export function isDuplicateRoutine(
  candidate: RoutineCandidate,
  existingList: Adjustment[],
): boolean {
  const normTitle = normalizeRoutineText(candidate.title);
  const cleanTarget = candidate.targetValue.trim();

  return existingList.some((adj) => {
    if (adj.status !== 'practicing' && adj.status !== 'stabilized') {
      return false;
    }
    const exTitle = normalizeRoutineText(adj.title);
    if (normTitle && exTitle && normTitle === exTitle) {
      return true;
    }
    if (adj.module === candidate.module) {
      if (
        normTitle.length >= 5 &&
        exTitle.length >= 5 &&
        (exTitle.includes(normTitle) || normTitle.includes(exTitle))
      ) {
        return true;
      }
      if (
        candidate.checkType !== 'manual' &&
        adj.checkType === candidate.checkType &&
        cleanTarget &&
        adj.targetValue.trim() === cleanTarget
      ) {
        return true;
      }
    }
    return false;
  });
}

function resolveIsoPairForPatrol(
  dateStr: string,
  category: ModuleKey,
  startHHMM: string,
  endHHMM: string,
  crossMidnightStart?: boolean,
): { startMs: number; endMs: number } {
  const endD = dayjs(`${dateStr} ${endHHMM}:00`);
  let startD = dayjs(`${dateStr} ${startHHMM}:00`);
  if (!endD.isAfter(startD) && (category === 'sleep' || crossMidnightStart)) {
    startD = startD.subtract(1, 'day');
  } else if (!endD.isAfter(startD)) {
    return {
      startMs: startD.valueOf(),
      endMs: startD.add(30, 'minute').valueOf(),
    };
  }
  return { startMs: startD.valueOf(), endMs: endD.valueOf() };
}

/**
 * Runtime pre-flight patrol inspecting LLM-emitted `routine-actions` against live state:
 * drops duplicates, hallucinated IDs, and no-op actions before rendering cards to the user.
 */
export function patrolCoachActions(
  actions: CoachAction[],
  state: RoutineStoreState,
  todayDate: string = todayStr(),
): { actions: CoachAction[]; droppedReasons: string[] } {
  const clean: CoachAction[] = [];
  const droppedReasons: string[] = [];
  const acceptedRoutines: Adjustment[] = [...state.adjustments];

  for (const act of actions) {
    if (act.type === 'add_routine') {
      if (isDuplicateRoutine(act.routine, acceptedRoutines)) {
        droppedReasons.push(`已过滤重复 Routine「${act.routine.title}」`);
        continue;
      }
      acceptedRoutines.push({
        id: `patrol_tmp_${acceptedRoutines.length}`,
        title: act.routine.title,
        module: act.routine.module,
        checkType: act.routine.checkType,
        targetValue: act.routine.targetValue,
        cueWhen: act.routine.cueWhen,
        actionThen: act.routine.actionThen,
        status: 'practicing',
        startDate: todayDate,
      });
      clean.push(act);
      continue;
    }

    if (act.type === 'update_routine') {
      const target = acceptedRoutines.find(
        (a) =>
          a.id === act.adjustmentId &&
          (a.status === 'practicing' || a.status === 'stabilized'),
      );
      if (!target) {
        droppedReasons.push(`已过滤无效习惯 ID「${act.adjustmentId}」`);
        continue;
      }
      clean.push(act);
      continue;
    }

    if (act.type === 'delete_routine') {
      const target = acceptedRoutines.find(
        (a) =>
          a.id === act.adjustmentId &&
          (a.status === 'practicing' || a.status === 'stabilized'),
      );
      if (!target) {
        droppedReasons.push(`已过滤无效待删除习惯 ID「${act.adjustmentId}」`);
        continue;
      }
      clean.push(act);
      continue;
    }

    if (act.type === 'edit_or_delete_entry') {
      if (!state.timeEntries.some((e) => e.id === act.entryId)) {
        droppedReasons.push(`已过滤无效记录 ID「${act.entryId}」`);
        continue;
      }
      clean.push(act);
      continue;
    }

    if (act.type === 'log_entries') {
      const fiveMinMs = 5 * 60_000;
      const freshEntries = act.entries.filter((item) => {
        const { startMs, endMs } = resolveIsoPairForPatrol(
          todayDate,
          item.category,
          item.startHHMM,
          item.endHHMM,
          item.crossMidnightStart,
        );
        const dup = state.timeEntries.some((existing) => {
          if (existing.category !== item.category || !existing.endAt) {
            return false;
          }
          const exStart = dayjs(existing.startAt).valueOf();
          const exEnd = dayjs(existing.endAt).valueOf();
          return (
            Math.abs(exStart - startMs) <= fiveMinMs &&
            Math.abs(exEnd - endMs) <= fiveMinMs
          );
        });
        return !dup;
      });
      if (freshEntries.length === 0) {
        droppedReasons.push('已过滤重复的时间记录补记');
        continue;
      }
      clean.push(
        freshEntries.length === act.entries.length
          ? act
          : {
              ...act,
              entries: freshEntries,
            },
      );
      continue;
    }

    if (act.type === 'update_schedule') {
      const s = state.settings;
      const curMode = getDayMode(todayDate, s);
      const sameWake =
        !act.wakeTargetTime || act.wakeTargetTime === s.wakeTargetTime;
      const sameBed =
        !act.bedTargetTime || act.bedTargetTime === s.bedTargetTime;
      const sameSleep =
        act.sleepTargetHours === undefined ||
        act.sleepTargetHours === s.sleepTargetHours;
      const sameWork =
        act.workTargetHours === undefined ||
        act.workTargetHours === s.workTargetHours;
      const sameEvening =
        !act.eveningStartTime || act.eveningStartTime === s.eveningStartTime;
      const sameMode = !act.todayMode || act.todayMode === curMode;
      if (
        sameWake &&
        sameBed &&
        sameSleep &&
        sameWork &&
        sameEvening &&
        sameMode
      ) {
        droppedReasons.push('已过滤与当前一致的作息目标调整');
        continue;
      }
      clean.push(act);
      continue;
    }

    if (act.type === 'switch_state') {
      const activeEntry = state.timeEntries.find((e) => e.endAt === null);
      if (act.action === 'end' && !activeEntry) {
        droppedReasons.push('当前无进行中计时，无需结束');
        continue;
      }
      if (act.action !== 'end' && activeEntry?.category === act.action) {
        droppedReasons.push(`当前已在「${act.action}」中，无需重复切换`);
        continue;
      }
      clean.push(act);
      continue;
    }

    if (act.type === 'save_daily_review') {
      const resolvedIds: string[] = [];
      const seen = new Set<string>();
      for (const raw of act.lifeDimensionIds) {
        const key = raw.trim();
        if (!key) continue;
        const found = state.lifeDimensions.find(
          (d) =>
            d.id === key ||
            d.nameZh === key ||
            d.name.toLowerCase() === key.toLowerCase(),
        );
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          resolvedIds.push(found.id);
        }
      }
      if (resolvedIds.length === 0 && !act.smile.trim()) {
        droppedReasons.push('已过滤缺少有效维度或微笑内容的今日收尾');
        continue;
      }
      clean.push({ ...act, lifeDimensionIds: resolvedIds });
      continue;
    }

    if (act.type === 'update_coach_soul') {
      const curPreset = state.settings.coachSoul?.preset ?? 'sharp';
      const curCustom = (state.settings.coachSoul?.customPrompt ?? '').trim();
      const nextCustom = (act.customPrompt ?? '').trim();
      if (act.preset === curPreset && nextCustom === curCustom) {
        droppedReasons.push('已过滤与当前一致的教练风格调整');
        continue;
      }
      clean.push(act);
      continue;
    }

    if (act.type === 'schedule_reminder') {
      const now = dayjs();
      const targetDate = act.date ?? todayDate;
      let fire = dayjs(`${targetDate} ${act.timeHHMM}:00`);
      if (!act.date && fire.isBefore(now.subtract(2, 'minute'))) {
        fire = fire.add(1, 'day');
      }
      if (!fire.isValid() || fire.isBefore(now.subtract(5, 'minute'))) {
        droppedReasons.push(`已过滤过去时间的提醒「${act.timeHHMM}」`);
        continue;
      }
      const fireMs = fire.valueOf();
      const dup = (state.settings.push?.scheduledReminders ?? []).some(
        (r) =>
          !r.sent &&
          Math.abs(new Date(r.fireAtIso).getTime() - fireMs) <= 15 * 60_000,
      );
      if (dup) {
        droppedReasons.push(`已过滤重复时段的预约推送「${act.timeHHMM}」`);
        continue;
      }
      clean.push(act);
      continue;
    }

    clean.push(act);
  }

  return { actions: clean, droppedReasons };
}

/**
 * Formats assistant messages with execution receipts so the LLM always knows
 * which cards the user already applied vs left unclicked in prior turns.
 */
export function formatActionReceiptsForHistory(msg: {
  role: 'user' | 'assistant';
  text: string;
  actions?: Array<{ summary: string }>;
  appliedActionIndexes?: number[];
  appliedActionSummaries?: string[];
}): string {
  if (msg.role !== 'assistant') return msg.text;

  const actions = msg.actions ?? [];
  const appliedSet = new Set(msg.appliedActionIndexes ?? []);
  const applied: string[] = [];
  const pending: string[] = [];

  if (actions.length > 0) {
    actions.forEach((act, idx) => {
      if (appliedSet.has(idx)) {
        applied.push(act.summary);
      } else {
        pending.push(act.summary);
      }
    });
  } else if (msg.appliedActionSummaries && msg.appliedActionSummaries.length > 0) {
    applied.push(...msg.appliedActionSummaries);
  }

  const lines = [msg.text];
  if (applied.length > 0) {
    lines.push(`[系统回执：已执行生效 -> ${applied.join('；')}]`);
  }
  if (pending.length > 0) {
    lines.push(`[系统回执：用户已撤销或未执行 -> ${pending.join('；')}]`);
  }
  return lines.join('\n');
}
