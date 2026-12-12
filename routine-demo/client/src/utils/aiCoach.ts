import dayjs from 'dayjs';
import type { AIChatMessage, AIToolCall } from '@shared/api.interface';
import agentMd from '../agent/AGENT.md?raw';
import { patrolCoachActions } from '../agent/actionPatrol';
import {
  COACH_OPENAI_TOOLS,
  detectUnbackedExecutionClaim,
  sanitizeCoachVisibleText,
} from '../agent/coachTools';
import { buildDynamicMemoryMarkdown } from '../agent/memoryBuilder';
import methodologyMd from '../agent/METHODOLOGY.md?raw';
import soulMd from '../agent/SOUL.md?raw';
import { composeSoulMarkdown } from '../agent/soulPresets';
import { callRoutineAiProxy } from '../api/routine';
import type { NewAdjustmentInput } from '../context/RoutineContext';
import {
  COACH_MEMORY_CATEGORIES,
  type AdjustmentCheckType,
  type CoachCommitmentInput,
  type CoachCommitmentVerifyType,
  type CoachMemoryCategory,
  type CoachMemoryOp,
  type CoachSoulPreset,
  type CoachThreadMessage,
  type DayMode,
  type IdentityProfile,
  type ModuleKey,
  type RoutineStoreState,
  type TimeEntry,
} from '../types/routine';
import { isAIConfigured, loadAIConfig } from './aiClient';
import {
  computeDaySummary,
  computeWeeklyMetrics,
  formatDuration,
  minutesToHHMM,
  resolveOverlaps,
  todayStr,
} from './routineEngine';

export interface CoachLogEntryPayload {
  category: ModuleKey;
  startHHMM: string;
  endHHMM: string;
  crossMidnightStart?: boolean;
  note?: string;
}

export type CoachAction =
  | {
      type: 'log_entries';
      summary: string;
      entries: CoachLogEntryPayload[];
    }
  | {
      type: 'edit_or_delete_entry';
      summary: string;
      entryId: string;
      operation: 'update' | 'delete';
      category?: ModuleKey;
      startHHMM?: string;
      endHHMM?: string;
      crossMidnightStart?: boolean;
      note?: string;
    }
  | {
      type: 'switch_state';
      summary: string;
      action: ModuleKey | 'end';
      note?: string;
    }
  | {
      type: 'update_schedule';
      summary: string;
      wakeTargetTime?: string;
      bedTargetTime?: string;
      sleepTargetHours?: number;
      workTargetHours?: number;
      eveningStartTime?: string;
      todayMode?: DayMode;
    }
  | {
      type: 'add_routine';
      summary: string;
      routine: NewAdjustmentInput;
    }
  | {
      type: 'update_dan_koe';
      summary: string;
      identity: IdentityProfile;
    }
  | {
      type: 'update_push_plan';
      summary: string;
      morningWake?: boolean;
      danKoeInterrupts?: boolean;
      interruptTimes?: string[];
      maxPerDay?: number;
    }
  | {
      type: 'save_daily_review';
      summary: string;
      lifeDimensionIds: string[];
      smile: string;
      mood?: number;
    }
  | {
      type: 'update_coach_soul';
      summary: string;
      preset: CoachSoulPreset;
      customPrompt?: string;
    }
  | {
      type: 'update_routine';
      summary: string;
      adjustmentId: string;
      title?: string;
      targetValue?: string;
      cueWhen?: string;
      actionThen?: string;
    }
  | {
      type: 'delete_routine';
      summary: string;
      adjustmentId: string;
    }
  | {
      type: 'schedule_reminder';
      summary: string;
      timeHHMM: string;
      date?: string; // YYYY-MM-DD (optional; defaults to next upcoming HH:mm)
      title: string;
      body: string;
    };

export interface CoachSavedMemoryPayload {
  category: CoachMemoryCategory;
  content: string;
}

export interface CoachChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: CoachAction[];
  appliedActionIndexes?: number[];
  appliedActionSummaries?: string[];
  excludedFromMemory?: boolean;
  savedMemories?: CoachSavedMemoryPayload[];
  memoryOpLabels?: string[];
  savedCommitment?: CoachCommitmentInput;
  createdAt: string;
}

export { detectUnbackedExecutionClaim, sanitizeCoachVisibleText };
export type { CoachCommitmentInput, CoachMemoryOp };

const COACH_CHAT_STORAGE_KEY = 'routine_ai_coach_chat_v1';
const MAX_STORED_MESSAGES = 40;
const CLOUD_THREAD_LIMIT = 20;
const VALID_MODULES: readonly ModuleKey[] = ['sleep', 'work', 'learn', 'life'];
const VALID_CHECK_TYPES: readonly AdjustmentCheckType[] = [
  'wakeBefore',
  'bedBefore',
  'workEndBefore',
  'learnMinutes',
  'lifeDimension',
  'manual',
];
const VALID_VERIFY_TYPES: readonly CoachCommitmentVerifyType[] = [
  'wakeBefore',
  'bedBefore',
  'learnMinutes',
  'manual',
];
const VALID_SOUL_PRESETS: readonly CoachSoulPreset[] = [
  'sharp',
  'warm',
  'minimal',
  'custom',
];

export function loadCoachMessages(): CoachChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(COACH_CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-MAX_STORED_MESSAGES) as CoachChatMessage[];
  } catch {
    return [];
  }
}

export function saveCoachMessages(messages: CoachChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      COACH_CHAT_STORAGE_KEY,
      JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)),
    );
  } catch {
    // ignore quota errors
  }
}

export function clearCoachMessages(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(COACH_CHAT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

const COACH_HISTORY_STORAGE_KEY = 'routine_ai_coach_history_v1';

export interface CoachArchivedSession {
  id: string;
  title: string;
  archivedAt: string;
  messages: CoachChatMessage[];
}

export function loadCoachHistory(): CoachArchivedSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(COACH_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CoachArchivedSession[]) : [];
  } catch {
    return [];
  }
}

function writeCoachHistory(list: CoachArchivedSession[]): void {
  try {
    window.localStorage.setItem(
      COACH_HISTORY_STORAGE_KEY,
      JSON.stringify(list),
    );
  } catch {
    // ignore quota errors
  }
}

/** Archive a conversation so “new chat” never loses the old one. */
export function archiveCoachSession(messages: CoachChatMessage[]): void {
  if (typeof window === 'undefined' || messages.length === 0) return;
  const firstUser = messages.find((m) => m.role === 'user')?.text ?? messages[0].text;
  const session: CoachArchivedSession = {
    id: `s_${Date.now()}`,
    title: firstUser.replace(/\s+/g, ' ').slice(0, 28) || '未命名对话',
    archivedAt: new Date().toISOString(),
    messages,
  };
  writeCoachHistory([session, ...loadCoachHistory()]);
}

export function deleteCoachSession(id: string): CoachArchivedSession[] {
  const next = loadCoachHistory().filter((s) => s.id !== id);
  writeCoachHistory(next);
  return next;
}

export function toCloudCoachThread(
  messages: CoachChatMessage[],
): CoachThreadMessage[] {
  return messages
    .filter((m) => !m.excludedFromMemory)
    .slice(-CLOUD_THREAD_LIMIT)
    .map((m) => ({
      id: m.id,
      role: m.role,
      text: (m.role === 'assistant'
        ? sanitizeCoachVisibleText(m.text)
        : m.text
      ).slice(0, 1200),
      ...(m.savedMemories?.length
        ? { savedMemories: m.savedMemories.slice(0, 3) }
        : {}),
      ...(m.appliedActionSummaries?.length
        ? { appliedActionSummaries: m.appliedActionSummaries.slice(0, 6) }
        : {}),
      createdAt: m.createdAt,
    }));
}

export function mergeCoachThreads(
  local: CoachChatMessage[],
  cloud?: CoachThreadMessage[],
): CoachChatMessage[] {
  if (!cloud || cloud.length === 0) return local;
  const localById = new Map(local.map((m) => [m.id, m]));
  const mergedMap = new Map<string, CoachChatMessage>();
  for (const m of local) {
    mergedMap.set(m.id, m);
  }
  for (const cm of cloud) {
    if (!localById.has(cm.id)) {
      mergedMap.set(cm.id, {
        id: cm.id,
        role: cm.role,
        text: cm.text,
        savedMemories: cm.savedMemories,
        appliedActionSummaries: cm.appliedActionSummaries,
        createdAt: cm.createdAt,
      });
    }
  }
  return Array.from(mergedMap.values())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-MAX_STORED_MESSAGES);
}

function normalizeHHMM(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const m = val.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return undefined;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (
    !Number.isInteger(h) ||
    !Number.isInteger(mi) ||
    h < 0 ||
    h > 23 ||
    mi < 0 ||
    mi > 59
  ) {
    return undefined;
  }
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

export function buildCoachSystemPrompt(
  state: RoutineStoreState,
  nowIso?: string,
): string {
  return [
    agentMd.trim(),
    methodologyMd.trim(),
    composeSoulMarkdown(soulMd, state.settings.coachSoul),
    buildDynamicMemoryMarkdown(state, nowIso),
  ].join('\n\n---\n\n');
}

export function buildCoachOpeningGreeting(state: RoutineStoreState): string {
  const today = todayStr();
  const now = dayjs();

  const summary = computeDaySummary(today, state.timeEntries, now.toISOString());
  const weekly = computeWeeklyMetrics(today, state);
  const idn = state.settings.identity;
  const activeEntry = state.timeEntries.find((e: TimeEntry) => e.endAt === null);

  if (idn?.monthlyBoss) {
    const stateHint = activeEntry
      ? `正在「${activeEntry.category}」中`
      : `现在 ${now.format('HH:mm')}`;
    return `${stateHint}，本月重点是「${idn.monthlyBoss}」。今天想聊什么？`;
  }

  if (weekly.medianWakeMinutes !== null) {
    return `最近 7 天平均 ${minutesToHHMM(weekly.medianWakeMinutes)} 起床。想理作息、补记时间，还是定一个习惯？`;
  }

  if (summary.sleepMinutes > 0) {
    return `今天已记 ${formatDuration(summary.sleepMinutes)} 睡眠。想理作息、补记时间，还是聊聊最近卡住的地方？`;
  }

  return '想先理一下作息、补记今天，还是聊聊最近卡住的地方？';
}

function validateAction(raw: unknown): CoachAction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const type = String(obj.type ?? '');
  const summary = String(obj.summary ?? '').trim();

  if (type === 'log_entries' && Array.isArray(obj.entries)) {
    const entries: CoachLogEntryPayload[] = [];
    for (const item of obj.entries) {
      if (typeof item !== 'object' || item === null) continue;
      const e = item as Record<string, unknown>;
      const cat = String(e.category ?? '') as ModuleKey;
      const startHHMM = normalizeHHMM(e.startHHMM);
      const endHHMM = normalizeHHMM(e.endHHMM);
      if (!VALID_MODULES.includes(cat) || !startHHMM || !endHHMM) continue;
      entries.push({
        category: cat,
        startHHMM,
        endHHMM,
        crossMidnightStart: Boolean(e.crossMidnightStart),
        note:
          typeof e.note === 'string' && e.note.trim()
            ? e.note.trim().slice(0, 40)
            : undefined,
      });
    }
    if (entries.length === 0) return null;
    return {
      type: 'log_entries',
      summary: summary || `补记 ${entries.length} 段记录`,
      entries,
    };
  }

  if (type === 'edit_or_delete_entry') {
    const entryId = String(obj.entryId ?? '').trim();
    const operation = obj.operation === 'delete' ? 'delete' : 'update';
    if (!entryId) return null;
    if (operation === 'delete') {
      return {
        type: 'edit_or_delete_entry',
        summary: summary || '删除时间线记录',
        entryId,
        operation: 'delete',
      };
    }
    const cat = obj.category ? (String(obj.category) as ModuleKey) : undefined;
    const validCat = cat && VALID_MODULES.includes(cat) ? cat : undefined;
    const startHHMM = normalizeHHMM(obj.startHHMM);
    const endHHMM = normalizeHHMM(obj.endHHMM);
    const note =
      typeof obj.note === 'string' && obj.note.trim()
        ? obj.note.trim().slice(0, 40)
        : undefined;
    if (!validCat && !startHHMM && !endHHMM && note === undefined) {
      return null;
    }
    return {
      type: 'edit_or_delete_entry',
      summary: summary || '修正时间线记录',
      entryId,
      operation: 'update',
      category: validCat,
      startHHMM,
      endHHMM,
      crossMidnightStart: Boolean(obj.crossMidnightStart),
      note,
    };
  }

  if (type === 'switch_state') {
    const act = String(obj.action ?? '');
    if (act !== 'end' && !VALID_MODULES.includes(act as ModuleKey)) return null;
    return {
      type: 'switch_state',
      summary: summary || (act === 'end' ? '结束当前计时' : `切入 ${act}`),
      action: act as ModuleKey | 'end',
      note:
        typeof obj.note === 'string' && obj.note.trim()
          ? obj.note.trim().slice(0, 40)
          : undefined,
    };
  }

  if (type === 'update_schedule') {
    const wakeTargetTime = normalizeHHMM(obj.wakeTargetTime);
    const bedTargetTime = normalizeHHMM(obj.bedTargetTime);
    const eveningStartTime = normalizeHHMM(obj.eveningStartTime);
    const sleepTargetHours =
      typeof obj.sleepTargetHours === 'number' &&
      obj.sleepTargetHours >= 4 &&
      obj.sleepTargetHours <= 12
        ? Number((Math.round(obj.sleepTargetHours * 2) / 2).toFixed(1))
        : undefined;
    const workTargetHours =
      typeof obj.workTargetHours === 'number' &&
      obj.workTargetHours >= 0 &&
      obj.workTargetHours <= 14
        ? Number((Math.round(obj.workTargetHours * 2) / 2).toFixed(1))
        : undefined;
    const todayMode =
      obj.todayMode === 'workday' || obj.todayMode === 'holiday'
        ? obj.todayMode
        : undefined;
    if (
      !wakeTargetTime &&
      !bedTargetTime &&
      !eveningStartTime &&
      sleepTargetHours === undefined &&
      workTargetHours === undefined &&
      !todayMode
    ) {
      return null;
    }
    return {
      type: 'update_schedule',
      summary: summary || '调整作息目标',
      wakeTargetTime,
      bedTargetTime,
      sleepTargetHours,
      workTargetHours,
      eveningStartTime,
      todayMode,
    };
  }

  if (
    type === 'add_routine' &&
    typeof obj.routine === 'object' &&
    obj.routine !== null
  ) {
    const r = obj.routine as Record<string, unknown>;
    const title = String(r.title ?? '').trim().slice(0, 28);
    const mod = String(r.module ?? '') as ModuleKey;
    const checkType = String(r.checkType ?? 'manual') as AdjustmentCheckType;
    if (!title || !VALID_MODULES.includes(mod)) return null;
    return {
      type: 'add_routine',
      summary: summary || `新增习惯：${title}`,
      routine: {
        title,
        module: mod,
        checkType: VALID_CHECK_TYPES.includes(checkType) ? checkType : 'manual',
        targetValue: String(r.targetValue ?? '1').trim(),
        cueWhen: String(r.cueWhen ?? '当固定锚点到达时').trim().slice(0, 40),
        actionThen: String(r.actionThen ?? '立刻启动第一步').trim().slice(0, 40),
      },
    };
  }

  if (
    type === 'update_dan_koe' &&
    typeof obj.identity === 'object' &&
    obj.identity !== null
  ) {
    const idn = obj.identity as Record<string, unknown>;
    const strList = (v: unknown): string[] =>
      Array.isArray(v)
        ? v.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 6)
        : [];
    const identity: IdentityProfile = {
      antiVision: String(idn.antiVision ?? '').trim().slice(0, 120),
      vision3Year: String(idn.vision3Year ?? '').trim().slice(0, 120),
      identityStatement: String(idn.identityStatement ?? '').trim().slice(0, 60),
      monthlyBoss: String(idn.monthlyBoss ?? '').trim().slice(0, 60),
      dailyLevers: strList(idn.dailyLevers),
      interruptPrompts: strList(idn.interruptPrompts),
      updatedAt: new Date().toISOString(),
    };
    if (
      !identity.identityStatement &&
      !identity.antiVision &&
      !identity.monthlyBoss
    ) {
      return null;
    }
    return {
      type: 'update_dan_koe',
      summary: summary || '更新方向与白天提醒',
      identity,
    };
  }

  if (type === 'update_push_plan') {
    const interruptTimes = Array.isArray(obj.interruptTimes)
      ? obj.interruptTimes
          .map((t) => normalizeHHMM(t))
          .filter((v): v is string => Boolean(v))
          .slice(0, 4)
      : undefined;
    const morningWake =
      typeof obj.morningWake === 'boolean' ? obj.morningWake : undefined;
    const danKoeInterrupts =
      typeof obj.danKoeInterrupts === 'boolean'
        ? obj.danKoeInterrupts
        : undefined;
    const maxPerDay =
      typeof obj.maxPerDay === 'number'
        ? obj.maxPerDay <= 0
          ? 0
          : Math.min(6, Math.max(2, Math.round(obj.maxPerDay)))
        : undefined;
    if (
      morningWake === undefined &&
      danKoeInterrupts === undefined &&
      !interruptTimes?.length &&
      maxPerDay === undefined
    ) {
      return null;
    }
    return {
      type: 'update_push_plan',
      summary: summary || '更新通知计划',
      morningWake,
      danKoeInterrupts,
      interruptTimes:
        interruptTimes && interruptTimes.length > 0 ? interruptTimes : undefined,
      maxPerDay,
    };
  }

  if (type === 'save_daily_review') {
    const dims = Array.isArray(obj.lifeDimensionIds)
      ? obj.lifeDimensionIds
          .map((x) => String(x ?? '').trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];
    const smile = String(obj.smile ?? '').trim().slice(0, 80);
    const mood =
      typeof obj.mood === 'number'
        ? Math.min(5, Math.max(1, Math.round(obj.mood)))
        : undefined;
    if (dims.length === 0 && !smile) return null;
    return {
      type: 'save_daily_review',
      summary: summary || '保存今日收尾',
      lifeDimensionIds: dims,
      smile,
      mood,
    };
  }

  if (type === 'update_coach_soul') {
    const rawPreset = String(obj.preset ?? 'custom') as CoachSoulPreset;
    const preset = VALID_SOUL_PRESETS.includes(rawPreset) ? rawPreset : 'custom';
    const customPrompt =
      typeof obj.customPrompt === 'string' && obj.customPrompt.trim()
        ? obj.customPrompt.trim().slice(0, 300)
        : undefined;
    if (preset === 'custom' && !customPrompt) return null;
    return {
      type: 'update_coach_soul',
      summary: summary || '调整教练语气与沟通风格',
      preset,
      customPrompt,
    };
  }

  if (type === 'update_routine') {
    const adjustmentId = String(obj.adjustmentId ?? '').trim();
    const title =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 32)
        : undefined;
    const targetValue =
      typeof obj.targetValue === 'string' && obj.targetValue.trim()
        ? obj.targetValue.trim().slice(0, 20)
        : undefined;
    const cueWhen =
      typeof obj.cueWhen === 'string' && obj.cueWhen.trim()
        ? obj.cueWhen.trim().slice(0, 48)
        : undefined;
    const actionThen =
      typeof obj.actionThen === 'string' && obj.actionThen.trim()
        ? obj.actionThen.trim().slice(0, 64)
        : undefined;
    if (!adjustmentId || (!title && !targetValue && !cueWhen && !actionThen)) {
      return null;
    }
    return {
      type: 'update_routine',
      summary: summary || `更新习惯：${title || targetValue || adjustmentId}`,
      adjustmentId,
      title,
      targetValue,
      cueWhen,
      actionThen,
    };
  }

  if (type === 'delete_routine') {
    const adjustmentId = String(obj.adjustmentId ?? '').trim();
    if (!adjustmentId) return null;
    return {
      type: 'delete_routine',
      summary: summary || '删除习惯',
      adjustmentId,
    };
  }

  if (type === 'schedule_reminder') {
    const timeHHMM = normalizeHHMM(obj.timeHHMM);
    if (!timeHHMM) return null;
    const rawDate = typeof obj.date === 'string' ? obj.date.trim() : '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const title = String(obj.title ?? '').trim().slice(0, 40) || `${timeHHMM} 教练提醒`;
    const body = String(obj.body ?? '').trim().slice(0, 120) || '到点了，按约定行动。';
    return {
      type: 'schedule_reminder',
      summary: summary || `预约 ${timeHHMM} 推送提醒`,
      timeHHMM,
      date,
      title,
      body,
    };
  }

  return null;
}

function parseImportance(val: unknown): 1 | 2 | 3 {
  if (val === 1 || val === 2 || val === 3) return val;
  return 2;
}

function parseMemoryOps(meta: Record<string, unknown>): {
  memoryOps: CoachMemoryOp[];
  memories: CoachSavedMemoryPayload[];
} {
  const validCats = new Set<string>(COACH_MEMORY_CATEGORIES);
  const memoryOps: CoachMemoryOp[] = [];
  const memories: CoachSavedMemoryPayload[] = [];

  if (Array.isArray(meta.memoryOps)) {
    for (const rawOp of meta.memoryOps.slice(0, 3)) {
      if (typeof rawOp !== 'object' || rawOp === null) continue;
      const item = rawOp as Record<string, unknown>;
      const opType = String(item.op ?? 'add');

      if (opType === 'resolve') {
        const targetId = String(item.targetId ?? '').trim();
        if (targetId) {
          memoryOps.push({ op: 'resolve', targetId });
        }
        continue;
      }

      if (opType === 'update') {
        const content = String(item.content ?? '').trim().slice(0, 60);
        if (content.length < 2) continue;
        const catRaw = String(item.category ?? '');
        const targetId =
          typeof item.targetId === 'string' && item.targetId.trim()
            ? item.targetId.trim()
            : undefined;
        memoryOps.push({
          op: 'update',
          targetId,
          category: validCats.has(catRaw)
            ? (catRaw as CoachMemoryCategory)
            : undefined,
          content,
          importance: parseImportance(item.importance),
        });
        memories.push({
          category: validCats.has(catRaw)
            ? (catRaw as CoachMemoryCategory)
            : 'rhythm',
          content,
        });
        continue;
      }

      const cat = String(item.category ?? '');
      const content = String(item.content ?? '').trim().slice(0, 60);
      if (validCats.has(cat) && content.length >= 2) {
        memoryOps.push({
          op: 'add',
          category: cat as CoachMemoryCategory,
          content,
          importance: parseImportance(item.importance),
        });
        memories.push({
          category: cat as CoachMemoryCategory,
          content,
        });
      }
    }
  }

  // Backward compatibility if model returned legacy "memories" array
  if (memoryOps.length === 0 && Array.isArray(meta.memories)) {
    for (const rawMem of meta.memories.slice(0, 2)) {
      if (typeof rawMem !== 'object' || rawMem === null) continue;
      const m = rawMem as Record<string, unknown>;
      const cat = String(m.category ?? '');
      const content = String(m.content ?? '').trim().slice(0, 60);
      if (validCats.has(cat) && content.length >= 2) {
        memoryOps.push({
          op: 'add',
          category: cat as CoachMemoryCategory,
          content,
          importance: parseImportance(m.importance),
        });
        memories.push({ category: cat as CoachMemoryCategory, content });
      }
    }
  }

  return { memoryOps, memories };
}

function parseCommitment(meta: Record<string, unknown>): CoachCommitmentInput | undefined {
  if (typeof meta.commitment !== 'object' || meta.commitment === null) {
    return undefined;
  }
  const c = meta.commitment as Record<string, unknown>;
  const title = String(c.title ?? '').trim().slice(0, 48);
  if (title.length < 2) return undefined;
  const dueRaw = String(c.dueDate ?? '').trim();
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : todayStr();
  const vTypeRaw = String(c.verifyType ?? 'manual') as CoachCommitmentVerifyType;
  const verifyType = VALID_VERIFY_TYPES.includes(vTypeRaw) ? vTypeRaw : 'manual';
  const targetValue =
    typeof c.targetValue === 'string' && c.targetValue.trim()
      ? c.targetValue.trim().slice(0, 20)
      : undefined;
  return { title, dueDate, verifyType, targetValue };
}

export function parseCoachResponse(rawContent: string): {
  text: string;
  actions: CoachAction[];
  offTopic: boolean;
  memories: CoachSavedMemoryPayload[];
  memoryOps: CoachMemoryOp[];
  commitment?: CoachCommitmentInput;
} {
  let cleanText = rawContent.trim();
  const actions: CoachAction[] = [];
  let offTopic = false;
  let memories: CoachSavedMemoryPayload[] = [];
  let memoryOps: CoachMemoryOp[] = [];
  let commitment: CoachCommitmentInput | undefined;

  // 1. Parse ALL ```routine-meta ... ``` blocks (global)
  const metaRegex = /```routine-meta\s*([\s\S]*?)```/gi;
  for (const match of cleanText.matchAll(metaRegex)) {
    try {
      const parsedMeta = JSON.parse(match[1].trim()) as Record<string, unknown>;
      if (parsedMeta?.offTopic) {
        offTopic = true;
      } else {
        const parsedOps = parseMemoryOps(parsedMeta);
        memoryOps.push(...parsedOps.memoryOps);
        memories.push(...parsedOps.memories);
        if (!commitment) {
          commitment = parseCommitment(parsedMeta);
        }
      }
    } catch {
      // ignore malformed meta json
    }
  }
  cleanText = cleanText.replace(metaRegex, '').trim();

  // 2. Parse ALL ```routine-actions ... ``` or ```json [...] ``` blocks (global)
  const actionsRegex =
    /```(?:routine-actions|json)\s*(\[\s*\{[\s\S]*?\])\s*```/gi;
  let matchedAnyActionBlock = false;
  for (const match of cleanText.matchAll(actionsRegex)) {
    matchedAnyActionBlock = true;
    if (!offTopic) {
      try {
        const parsed = JSON.parse(match[1].trim()) as unknown;
        const arr = Array.isArray(parsed) ? parsed : [];
        for (const item of arr) {
          const valid = validateAction(item);
          if (valid) actions.push(valid);
        }
      } catch {
        // ignore malformed block
      }
    }
  }
  if (matchedAnyActionBlock) {
    cleanText = cleanText.replace(actionsRegex, '').trim();
  }

  // 2b. Unfenced fallback: `routine-actions\n[...]` without backticks
  const unfencedActionsMatch = cleanText.match(
    /\broutine-actions\s*(\[\s*\{[\s\S]*?\}\s*\])/i,
  );
  if (unfencedActionsMatch) {
    cleanText = cleanText.replace(unfencedActionsMatch[0], '').trim();
    if (!offTopic) {
      try {
        const parsed = JSON.parse(unfencedActionsMatch[1].trim()) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const valid = validateAction(item);
            if (valid) actions.push(valid);
          }
        }
      } catch {
        // ignore
      }
    }
  }

  cleanText = sanitizeCoachVisibleText(cleanText);

  if (offTopic) {
    return {
      text:
        cleanText ||
        '我只负责你的日常作息、节律调整和核心生活目标，这类问题不在我的职责范围内。说说你今天现在的节奏吧？',
      actions: [],
      offTopic: true,
      memories: [],
      memoryOps: [],
      commitment: undefined,
    };
  }

  return {
    text:
      cleanText ||
      (actions.length > 0
        ? '已为你执行完毕。'
        : sanitizeCoachVisibleText(rawContent)),
    actions,
    offTopic: false,
    memories: memories.slice(0, 3),
    memoryOps: memoryOps.slice(0, 3),
    commitment,
  };
}

export type ParsedSingleToolCall =
  | { callId: string; kind: 'off_topic'; offTopic: boolean }
  | {
      callId: string;
      kind: 'memory';
      memoryOps: CoachMemoryOp[];
      memories: CoachSavedMemoryPayload[];
    }
  | { callId: string; kind: 'action'; action: CoachAction }
  | { callId: string; kind: 'invalid'; name: string; error: string };

export function parseNativeToolCalls(
  toolCalls: AIToolCall[] | undefined,
): ParsedSingleToolCall[] {
  if (!toolCalls || toolCalls.length === 0) return [];
  const results: ParsedSingleToolCall[] = [];

  for (const tc of toolCalls) {
    const fnName = tc.function.name.trim();
    let argsObj: Record<string, unknown> | null = null;
    try {
      const cleanedArgs = tc.function.arguments
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      const parsed = JSON.parse(cleanedArgs || '{}') as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        argsObj = parsed as Record<string, unknown>;
      }
    } catch {
      argsObj = null;
    }

    if (!argsObj) {
      results.push({
        callId: tc.id,
        kind: 'invalid',
        name: fnName,
        error: '工具参数 JSON 解析失败，请传入合法的 JSON 对象参数',
      });
      continue;
    }

    if (fnName === 'flag_off_topic') {
      results.push({
        callId: tc.id,
        kind: 'off_topic',
        offTopic: argsObj.offTopic !== false,
      });
      continue;
    }

    if (fnName === 'record_coach_memory') {
      const parsedMem = parseMemoryOps(argsObj);
      results.push({
        callId: tc.id,
        kind: 'memory',
        memoryOps: parsedMem.memoryOps,
        memories: parsedMem.memories,
      });
      continue;
    }

    const validAction = validateAction({ ...argsObj, type: fnName });
    if (validAction) {
      results.push({
        callId: tc.id,
        kind: 'action',
        action: validAction,
      });
    } else {
      results.push({
        callId: tc.id,
        kind: 'invalid',
        name: fnName,
        error: `工具 ${fnName} 参数不完整或格式无效（如时间需为 HH:mm）`,
      });
    }
  }

  return results;
}

/**
 * Reconstructs multi-turn history using real OpenAI `assistant.tool_calls` + `role: "tool"`
 * messages instead of appending `[系统回执：...]` into assistant speech (which caused LLMs
 * to hallucinate fake receipt text instead of invoking real tools).
 */
export function buildToolAwareHistoryMessages(
  history: CoachChatMessage[],
): AIChatMessage[] {
  const onTopic = history
    .filter((m) => !m.excludedFromMemory)
    .slice(-CLOUD_THREAD_LIMIT);
  const out: AIChatMessage[] = [];

  for (const m of onTopic) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.text });
      continue;
    }

    const cleanProse = sanitizeCoachVisibleText(m.text);
    const actions = m.actions ?? [];
    const appliedSet = new Set(m.appliedActionIndexes ?? []);

    if (actions.length > 0) {
      const toolCalls: AIToolCall[] = actions.map((act, idx) => ({
        id: `hist_${m.id}_${idx}`,
        type: 'function',
        function: {
          name: act.type,
          arguments: JSON.stringify(act),
        },
      }));
      out.push({
        role: 'assistant',
        content: cleanProse,
        tool_calls: toolCalls,
      });
      actions.forEach((act, idx) => {
        const executed = appliedSet.has(idx);
        out.push({
          role: 'tool',
          tool_call_id: `hist_${m.id}_${idx}`,
          content: JSON.stringify(
            executed
              ? { ok: true, status: 'executed', summary: act.summary }
              : { ok: false, status: 'undone_by_user', summary: act.summary },
          ),
        });
      });
      continue;
    }

    if (m.appliedActionSummaries && m.appliedActionSummaries.length > 0) {
      const callId = `hist_${m.id}_cloud`;
      out.push({
        role: 'assistant',
        content: cleanProse,
        tool_calls: [
          {
            id: callId,
            type: 'function',
            function: {
              name: 'update_schedule',
              arguments: JSON.stringify({
                summary: m.appliedActionSummaries.join('；'),
              }),
            },
          },
        ],
      });
      out.push({
        role: 'tool',
        tool_call_id: callId,
        content: JSON.stringify({
          ok: true,
          status: 'executed',
          summaries: m.appliedActionSummaries,
        }),
      });
      continue;
    }

    out.push({
      role: 'assistant',
      content: cleanProse,
    });
  }

  return out;
}

function advanceVirtualStateWithAction(
  prev: RoutineStoreState,
  action: CoachAction,
  todayDate: string,
): RoutineStoreState {
  if (action.type === 'add_routine') {
    return {
      ...prev,
      adjustments: [
        ...prev.adjustments,
        {
          id: `virt_adj_${Date.now()}_${prev.adjustments.length}`,
          title: action.routine.title,
          module: action.routine.module,
          checkType: action.routine.checkType,
          targetValue: action.routine.targetValue,
          cueWhen: action.routine.cueWhen,
          actionThen: action.routine.actionThen,
          status: 'practicing',
          startDate: todayDate,
        },
      ],
    };
  }
  if (action.type === 'update_routine') {
    return {
      ...prev,
      adjustments: prev.adjustments.map((a) =>
        a.id === action.adjustmentId
          ? {
              ...a,
              ...(action.title ? { title: action.title } : {}),
              ...(action.targetValue ? { targetValue: action.targetValue } : {}),
              ...(action.cueWhen ? { cueWhen: action.cueWhen } : {}),
              ...(action.actionThen ? { actionThen: action.actionThen } : {}),
            }
          : a,
      ),
    };
  }
  if (action.type === 'delete_routine') {
    return {
      ...prev,
      adjustments: prev.adjustments.filter((a) => a.id !== action.adjustmentId),
    };
  }
  if (action.type === 'update_schedule') {
    return {
      ...prev,
      settings: {
        ...prev.settings,
        ...(action.wakeTargetTime ? { wakeTargetTime: action.wakeTargetTime } : {}),
        ...(action.bedTargetTime ? { bedTargetTime: action.bedTargetTime } : {}),
        ...(action.sleepTargetHours !== undefined
          ? { sleepTargetHours: action.sleepTargetHours }
          : {}),
        ...(action.workTargetHours !== undefined
          ? { workTargetHours: action.workTargetHours }
          : {}),
        ...(action.eveningStartTime
          ? { eveningStartTime: action.eveningStartTime }
          : {}),
      },
    };
  }
  if (action.type === 'schedule_reminder') {
    const now = dayjs();
    const baseDate = action.date ?? todayDate;
    let fire = dayjs(`${baseDate} ${action.timeHHMM}:00`);
    if (!action.date && fire.isBefore(now.subtract(2, 'minute'))) {
      fire = fire.add(1, 'day');
    }
    const curPush = prev.settings.push;
    return {
      ...prev,
      settings: {
        ...prev.settings,
        push: {
          enabled: curPush?.enabled ?? true,
          maxPerDay: curPush?.maxPerDay ?? 0,
          eveningWrapup: curPush?.eveningWrapup ?? true,
          bedtimeWinddown: curPush?.bedtimeWinddown ?? true,
          morningWake: curPush?.morningWake ?? true,
          weeklyDigest: curPush?.weeklyDigest ?? true,
          browserNotify: curPush?.browserNotify ?? false,
          ...curPush,
          scheduledReminders: [
            ...(curPush?.scheduledReminders ?? []),
            {
              id: `virt_rem_${Date.now()}`,
              fireAtIso: fire.toISOString(),
              timeLabel: action.timeHHMM,
              title: action.title,
              body: action.body,
              sent: false,
              createdAt: now.toISOString(),
            },
          ],
        },
      },
    };
  }
  if (action.type === 'log_entries') {
    let nextEntries = prev.timeEntries;
    action.entries.forEach((item, idx) => {
      const endD = dayjs(`${todayDate} ${item.endHHMM}:00`);
      let startD = dayjs(`${todayDate} ${item.startHHMM}:00`);
      if (
        !endD.isAfter(startD) &&
        (item.category === 'sleep' || item.crossMidnightStart)
      ) {
        startD = startD.subtract(1, 'day');
      }
      nextEntries = resolveOverlaps(nextEntries, {
        id: `virt_te_${Date.now()}_${idx}`,
        category: item.category,
        startAt: startD.toISOString(),
        endAt: endD.toISOString(),
        source: 'backfill',
        note: item.note,
      }).entries;
    });
    return {
      ...prev,
      timeEntries: nextEntries,
    };
  }
  return prev;
}

export interface SendCoachMessageOptions {
  onExecuteAction?: (action: CoachAction) => { ok: boolean; detail: string };
}

export async function sendCoachMessage(
  history: CoachChatMessage[],
  state: RoutineStoreState,
  options?: SendCoachMessageOptions,
): Promise<{
  text: string;
  actions: CoachAction[];
  executedActionIndexes: number[];
  executedActionSummaries: string[];
  offTopic: boolean;
  memories: CoachSavedMemoryPayload[];
  memoryOps: CoachMemoryOp[];
  commitment?: CoachCommitmentInput;
  patrolDropped?: string[];
}> {
  const cfg = loadAIConfig();
  if (!isAIConfigured(cfg)) {
    throw new Error('先配置模型');
  }

  const today = todayStr();
  const systemPrompt = buildCoachSystemPrompt(state);
  const workingMessages: AIChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...buildToolAwareHistoryMessages(history),
  ];

  let virtualState = state;
  const allActions: CoachAction[] = [];
  const executedActionIndexes: number[] = [];
  const executedActionSummaries: string[] = [];
  const executedTypes = new Set<string>();
  const allMemories: CoachSavedMemoryPayload[] = [];
  const allMemoryOps: CoachMemoryOp[] = [];
  const patrolDropped: string[] = [];
  let commitment: CoachCommitmentInput | undefined;
  let finalProse = '';
  let repairAttempted = false;

  const MAX_ROUNDS = 3;

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const forceProseOnly =
      round === MAX_ROUNDS - 1 && executedTypes.size > 0 && !repairAttempted;

    const res = await callRoutineAiProxy({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.model,
      temperature: 0.45,
      maxTokens: 1500,
      messages: workingMessages,
      tools: COACH_OPENAI_TOOLS,
      toolChoice: forceProseOnly ? 'none' : 'auto',
    });

    const nativeCalls = parseNativeToolCalls(res.toolCalls);
    const fallbackParsed = parseCoachResponse(res.content);

    // 1. Check hard off-topic refusal from either native tool or fallback meta
    const flaggedOffTopic =
      fallbackParsed.offTopic ||
      nativeCalls.some((c) => c.kind === 'off_topic' && c.offTopic);

    if (flaggedOffTopic) {
      return {
        text:
          fallbackParsed.text ||
          '我只负责你的日常作息、节律调整和核心生活目标，这类问题不在我的职责范围内。说说你今天现在的节奏吧？',
        actions: [],
        executedActionIndexes: [],
        executedActionSummaries: [],
        offTopic: true,
        memories: [],
        memoryOps: [],
      };
    }

    // 2. Collect memory ops from native tool calls & fallback meta
    for (const c of nativeCalls) {
      if (c.kind === 'memory') {
        allMemoryOps.push(...c.memoryOps);
        allMemories.push(...c.memories);
      }
    }
    if (fallbackParsed.memoryOps.length > 0) {
      allMemoryOps.push(...fallbackParsed.memoryOps);
      allMemories.push(...fallbackParsed.memories);
    }
    if (!commitment && fallbackParsed.commitment) {
      commitment = fallbackParsed.commitment;
    }

    // 3. Process Native Function Tool Calls (Primary Path)
    if (res.toolCalls && res.toolCalls.length > 0) {
      workingMessages.push({
        role: 'assistant',
        content: sanitizeCoachVisibleText(res.content) || '',
        tool_calls: res.toolCalls,
      });

      for (const parsedCall of nativeCalls) {
        if (parsedCall.kind === 'memory') {
          workingMessages.push({
            role: 'tool',
            tool_call_id: parsedCall.callId,
            content: JSON.stringify({
              ok: true,
              recordedMemories: parsedCall.memoryOps.length,
            }),
          });
          continue;
        }

        if (parsedCall.kind === 'off_topic') {
          workingMessages.push({
            role: 'tool',
            tool_call_id: parsedCall.callId,
            content: JSON.stringify({ ok: true }),
          });
          continue;
        }

        if (parsedCall.kind === 'invalid') {
          workingMessages.push({
            role: 'tool',
            tool_call_id: parsedCall.callId,
            content: JSON.stringify({
              ok: false,
              error: parsedCall.error,
            }),
          });
          continue;
        }

        // Patrol single action against up-to-date virtualState
        const patrolled = patrolCoachActions(
          [parsedCall.action],
          virtualState,
          today,
        );
        if (patrolled.actions.length === 0) {
          const reason =
            patrolled.droppedReasons[0] || '与当前状态一致或重复，无需重复执行';
          patrolDropped.push(reason);
          executedTypes.add(parsedCall.action.type);
          workingMessages.push({
            role: 'tool',
            tool_call_id: parsedCall.callId,
            content: JSON.stringify({
              ok: true,
              alreadySatisfied: true,
              detail: reason,
            }),
          });
          continue;
        }

        const cleanAction = patrolled.actions[0];
        const actIndex = allActions.length;
        allActions.push(cleanAction);

        if (options?.onExecuteAction) {
          const execRes = options.onExecuteAction(cleanAction);
          if (execRes.ok) {
            executedActionIndexes.push(actIndex);
            executedActionSummaries.push(cleanAction.summary);
            executedTypes.add(cleanAction.type);
            virtualState = advanceVirtualStateWithAction(
              virtualState,
              cleanAction,
              today,
            );
          }
          workingMessages.push({
            role: 'tool',
            tool_call_id: parsedCall.callId,
            content: JSON.stringify({
              ok: execRes.ok,
              summary: cleanAction.summary,
              detail: execRes.detail,
            }),
          });
        } else {
          executedActionIndexes.push(actIndex);
          executedActionSummaries.push(cleanAction.summary);
          executedTypes.add(cleanAction.type);
          virtualState = advanceVirtualStateWithAction(
            virtualState,
            cleanAction,
            today,
          );
          workingMessages.push({
            role: 'tool',
            tool_call_id: parsedCall.callId,
            content: JSON.stringify({
              ok: true,
              summary: cleanAction.summary,
            }),
          });
        }
      }

      if (fallbackParsed.text) {
        finalProse = fallbackParsed.text;
      }

      // Continue to next round so the model synthesizes final coaching prose grounded in real tool results
      continue;
    }

    // 4. Fallback Path: Model didn't emit native `tool_calls`, check if it emitted fallback JSON actions
    if (fallbackParsed.actions.length > 0) {
      const patrolled = patrolCoachActions(
        fallbackParsed.actions,
        virtualState,
        today,
      );
      patrolDropped.push(...patrolled.droppedReasons);
      for (const cleanAction of patrolled.actions) {
        const actIndex = allActions.length;
        allActions.push(cleanAction);
        if (options?.onExecuteAction) {
          const execRes = options.onExecuteAction(cleanAction);
          if (execRes.ok) {
            executedActionIndexes.push(actIndex);
            executedActionSummaries.push(cleanAction.summary);
            executedTypes.add(cleanAction.type);
            virtualState = advanceVirtualStateWithAction(
              virtualState,
              cleanAction,
              today,
            );
          }
        } else {
          executedActionIndexes.push(actIndex);
          executedActionSummaries.push(cleanAction.summary);
          executedTypes.add(cleanAction.type);
        }
      }
    }

    finalProse = fallbackParsed.text;

    // 5. Post-Flight Self-Healing Patrol: Did the model claim it executed something without calling the tool?
    const claimCheck = detectUnbackedExecutionClaim(
      res.content,
      finalProse,
      executedTypes,
    );
    if (
      claimCheck.missing &&
      !repairAttempted &&
      round < MAX_ROUNDS - 1 &&
      !res.fallbackNoTools
    ) {
      repairAttempted = true;
      workingMessages.push({
        role: 'assistant',
        content: finalProse || '好。',
      });
      workingMessages.push({
        role: 'system',
        content: claimCheck.repairInstruction,
      });
      continue;
    }

    break;
  }

  return {
    text:
      finalProse ||
      (executedActionSummaries.length > 0
        ? `已执行：${executedActionSummaries.join('；')}。`
        : '我在，说说你现在的作息或打算调整哪一步？'),
    actions: allActions,
    executedActionIndexes,
    executedActionSummaries,
    offTopic: false,
    memories: allMemories.slice(0, 3),
    memoryOps: allMemoryOps.slice(0, 3),
    commitment,
    ...(patrolDropped.length > 0 ? { patrolDropped } : {}),
  };
}

export type StateTransitionEventType =
  | 'wake'
  | 'work'
  | 'learn'
  | 'life'
  | 'sleep'
  | 'nap_start'
  | 'nap_end';

export interface StateTransitionEvent {
  type: StateTransitionEventType;
  prevCategory: ModuleKey | null;
  prevDurationMin: number;
}

const TRANSITION_TITLE: Record<StateTransitionEventType, string> = {
  wake: '早安 · 教练',
  work: '切入工作 · 教练',
  learn: '切入学习 · 教练',
  life: '收工进生活 · 教练',
  sleep: '睡前收口 · 教练',
  nap_start: '午休小睡 · 教练',
  nap_end: '午休醒来 · 教练',
};

const TRANSITION_INSTRUCTION: Record<StateTransitionEventType, string> = {
  wake: '用户刚刚结束夜间主睡眠起床。用 1 句真实作息事实 + 1 句 Dan Koe 风格追问（今天哪 1 件高杠杆的事做完，今晚才不会靠刷手机找补），总共 ≤ 55 字。',
  work: '用户刚刚切入工作状态。用 1 句防空转提醒 + 1 句指向其本月重点/核心产出的收束追问，总共 ≤ 55 字。',
  learn: '用户刚刚切入学习状态。把这次学习与「正在成为的身份」挂钩，提醒只开一个窗口深钻，总共 ≤ 55 字。',
  life: '用户刚从工作/学习收工进入生活。先肯定已专注时长，再给 1 句清醒提醒：别无意识滑进手机屏幕，把这段时间留给真实生活，总共 ≤ 55 字。',
  sleep: '用户刚刚切入夜间睡眠准备睡觉。极简收口、零羞耻、不提问题、不让人清醒，只给一句安静有力的晚安收尾，严格 ≤ 32 字。',
  nap_start: '用户白天切入午休/小睡（不是晚上睡觉！严禁说晚安或当成熬夜）。极简 1 句提醒安心小睡 20–45 分钟给下午回血，不提问题，严格 ≤ 32 字。',
  nap_end: '用户刚刚结束白天午睡醒来（不是早上起床！严禁当成下午才起床点评）。简短肯定午休充电，给 1 句轻快的下午启动切入句，总共 ≤ 48 字。',
};

/**
 * Generates an AI-only proactive Coach message when the user switches states.
 * Strictly requires a configured AI model — never falls back to canned templates.
 */
export async function generateStateTransitionCoachNudge(
  event: StateTransitionEvent,
  state: RoutineStoreState,
): Promise<{ title: string; text: string } | null> {
  const cfg = loadAIConfig();
  if (!isAIConfigured(cfg)) {
    return null;
  }

  const nowStr = dayjs().format('HH:mm');
  const prevDesc =
    event.prevCategory && event.prevDurationMin > 0
      ? `上一个状态「${event.prevCategory}」持续了 ${formatDuration(event.prevDurationMin)}`
      : '刚切换状态';

  const systemPrompt = [
    composeSoulMarkdown(soulMd, state.settings.coachSoul),
    methodologyMd.trim(),
    buildDynamicMemoryMarkdown(state),
    '## 输出铁律（状态切换主动短消息）',
    '- 只输出给用户看的纯中文短消息正文（1–2 句），严禁输出任何代码块、`routine-meta`、`routine-actions` 或任何内部标签名（如 [TODAY]/[RHYTHM_7D]）。',
    '- 严禁空洞鸡汤（“加油”“你真棒”），必须贴合真实时间、作息数据与 Dan Koe 身份/反愿景视角。',
  ].join('\n\n---\n\n');

  const userPrompt = [
    `当前时刻 ${nowStr}，触发事件：${event.type}（${prevDesc}）。`,
    TRANSITION_INSTRUCTION[event.type],
  ].join('\n');

  const res = await callRoutineAiProxy({
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    temperature: 0.65,
    maxTokens: 160,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  });

  const clean = res.content
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[(TODAY|RHYTHM_7D|LONG_TERM|COMMITMENTS|系统回执[^\]]*)\]/g, '')
    .trim();

  if (!clean) return null;
  return {
    title: TRANSITION_TITLE[event.type],
    text: clean,
  };
}
