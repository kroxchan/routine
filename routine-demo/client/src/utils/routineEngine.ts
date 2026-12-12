import dayjs from 'dayjs';
import type {
  Adjustment,
  AdjustmentCheck,
  AutomaticitySurvey,
  DailyReview,
  DayMode,
  LearningPlan,
  LifeDimension,
  ModuleKey,
  RecommendedOption,
  RoutineStoreState,
  TimeEntry,
  UserSettings,
} from '../types/routine';

export function todayStr(): string {
  return dayjs().format('YYYY-MM-DD');
}

export function getMondayStr(dateStr: string): string {
  const d = dayjs(dateStr);
  const dow = d.day(); // 0=Sun, 1=Mon
  const diff = dow === 0 ? -6 : 1 - dow;
  return d.add(diff, 'day').format('YYYY-MM-DD');
}

export function getLastNDates(endDateStr: string, count: number): string[] {
  const result: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    result.push(dayjs(endDateStr).subtract(i, 'day').format('YYYY-MM-DD'));
  }
  return result;
}

export function parseHHMMToMinutes(hhmm: string): number {
  const parts = hhmm.split(':');
  const h = Number(parts[0] || 0);
  const m = Number(parts[1] || 0);
  return h * 60 + m;
}

export function minutesToHHMM(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function calcBedTimeFromWake(wakeTime: string, sleepHours: number): string {
  const wakeMin = parseHHMMToMinutes(wakeTime);
  return minutesToHHMM(wakeMin - sleepHours * 60);
}

export function formatDuration(minutes: number): string {
  const abs = Math.max(0, Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatHours(minutes: number): string {
  return `${(minutes / 60).toFixed(1)}h`;
}

export function getDayMode(dateStr: string, settings: UserSettings): DayMode {
  const override = settings.dayModeOverrides?.[dateStr];
  if (override) return override;
  const dow = dayjs(dateStr).day(); // 0=Sun, 6=Sat
  return dow === 0 || dow === 6 ? 'holiday' : 'workday';
}

export interface DayTargets {
  mode: DayMode;
  isWeekend: boolean;
  sleepTargetMinutes: number;
  workTargetMinutes: number;
  learnMinMinutes: number;
  learnTargetMinutes: number;
  learnMaxMinutes: number;
  lifeTargetMinutes: number;
  sleepTargetHours: number;
  workTargetHours: number;
  learnTargetHours: number;
  lifeTargetHours: number;
}

export function getDayTargets(
  dateStr: string,
  settings: UserSettings
): DayTargets {
  const mode = getDayMode(dateStr, settings);
  const dow = dayjs(dateStr).day();
  const isWeekend = dow === 0 || dow === 6;

  const sleepTargetMinutes = Math.round(settings.sleepTargetHours * 60);
  const workTargetMinutes =
    mode === 'holiday' ? 0 : Math.round(settings.workTargetHours * 60);
  const learnMinMinutes = settings.learnMinMinutes;
  const learnMaxMinutes = settings.learnMaxMinutes;
  const learnTargetMinutes = Math.round(
    (settings.learnMinMinutes + settings.learnMaxMinutes) / 2
  );
  const lifeTargetMinutes = Math.max(
    60,
    1440 - sleepTargetMinutes - workTargetMinutes - learnTargetMinutes
  );

  return {
    mode,
    isWeekend,
    sleepTargetMinutes,
    workTargetMinutes,
    learnMinMinutes,
    learnTargetMinutes,
    learnMaxMinutes,
    lifeTargetMinutes,
    sleepTargetHours: Number((sleepTargetMinutes / 60).toFixed(1)),
    workTargetHours: Number((workTargetMinutes / 60).toFixed(1)),
    learnTargetHours: Number((learnTargetMinutes / 60).toFixed(1)),
    lifeTargetHours: Number((lifeTargetMinutes / 60).toFixed(1)),
  };
}

export interface DaySummary {
  date: string;
  sleepMinutes: number;
  napMinutes: number;
  inDaySleepMinutes: number;
  workMinutes: number;
  learnMinutes: number;
  explicitLifeMinutes: number;
  autoLifeMinutes: number;
  projectedLifeMinutes: number;
  lifeMinutes: number | null;
  elapsedDayMinutes: number;
  remainingDayMinutes: number;
  hasSleep: boolean;
  wakeTimeMinutes: number | null; // minutes from 00:00
  bedTimeMinutes: number | null; // minutes from 00:00 (can be < 0 if before midnight)
  workEndMinutes: number | null;
}

const NAP_NOTE_REGEX = /午睡|午觉|小睡|打盹|午休|补觉|nap/i;

/**
 * Determines whether a sleep entry is a daytime nap rather than overnight main sleep.
 * Rules:
 * 1. Explicit nap keyword in note (午睡/午觉/小睡/打盹/午休/nap) -> true.
 * 2. Starts between 11:00 and 19:59 local time AND duration < 210 min (3.5h) -> true.
 *    (Overnight/late sleepers starting at e.g. 04:00 or sleeping >= 3.5h stay main sleep.)
 */
export function isNapSleepEntry(
  entry: Pick<TimeEntry, 'category' | 'startAt'> & {
    endAt?: string | null;
    note?: string;
  },
  nowMs: number = Date.now()
): boolean {
  if (entry.category !== 'sleep') return false;
  if (entry.note && NAP_NOTE_REGEX.test(entry.note)) return true;

  const startD = dayjs(entry.startAt);
  const endMs = entry.endAt ? dayjs(entry.endAt).valueOf() : nowMs;
  const durMin = Math.max(0, Math.round((endMs - startD.valueOf()) / 60000));
  const startMin = startD.hour() * 60 + startD.minute();
  const isDaytimeStart = startMin >= 11 * 60 && startMin < 20 * 60;
  return isDaytimeStart && durMin < 210;
}

/**
 * Picks the single overnight main sleep entry attributed to `dateStr`,
 * ignoring daytime naps so trend charts, habit checks, and AI Coach never
 * treat an afternoon nap as overnight bedtime or morning wake-up time.
 */
export function pickMainSleepForDate(
  dateStr: string,
  entries: TimeEntry[],
  nowIso?: string
): TimeEntry | null {
  const nowMs = nowIso ? dayjs(nowIso).valueOf() : Date.now();
  const candidates: Array<{ entry: TimeEntry; durMin: number; endMs: number }> = [];

  entries.forEach((entry: TimeEntry) => {
    if (entry.category !== 'sleep') return;
    const startMs = dayjs(entry.startAt).valueOf();
    const endMs = entry.endAt ? dayjs(entry.endAt).valueOf() : nowMs;
    if (endMs <= startMs) return;

    const wakeDate = dayjs(endMs).format('YYYY-MM-DD');
    const startDate = dayjs(startMs).format('YYYY-MM-DD');
    const isOngoingTodaySleep =
      entry.endAt === null && (wakeDate === dateStr || startDate === dateStr);

    if (wakeDate !== dateStr && !isOngoingTodaySleep) return;
    if (isNapSleepEntry(entry, nowMs)) return;

    candidates.push({
      entry,
      durMin: Math.round((endMs - startMs) / 60000),
      endMs,
    });
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.durMin - a.durMin || a.endMs - b.endMs);
  return candidates[0].entry;
}

/**
 * PRD 5.1 + 00:00 Daily Reset & Realtime 24h Accounting:
 * - Natural day 00:00-24:00 (1440 min), entries crossing midnight split at 00:00
 * - Sleep attributed to wake-up date (or ongoing sleep today)
 * - wakeTimeMinutes / bedTimeMinutes strictly derive from overnight main sleep (naps excluded)
 * - Every elapsed minute since 00:00 not in Sleep/Work/Learn automatically flows into Life
 */
export function computeDaySummary(
  dateStr: string,
  entries: TimeEntry[],
  nowIso?: string
): DaySummary {
  const dayStart = dayjs(`${dateStr} 00:00:00`).valueOf();
  const dayEnd = dayjs(`${dateStr} 24:00:00`).valueOf();
  const nowMs = nowIso ? dayjs(nowIso).valueOf() : Date.now();
  const today = dayjs(nowMs).format('YYYY-MM-DD');

  let sleepMinutes = 0;
  let napMinutes = 0;
  let inDaySleepMinutes = 0;
  let workMinutes = 0;
  let learnMinutes = 0;
  let explicitLifeMinutes = 0;
  let wakeTimeMinutes: number | null = null;
  let bedTimeMinutes: number | null = null;
  let workEndMinutes: number | null;
  workEndMinutes = null;

  const mainSleep = pickMainSleepForDate(dateStr, entries, nowIso);

  entries.forEach((entry: TimeEntry) => {
    const startMs = dayjs(entry.startAt).valueOf();
    const endMs = entry.endAt ? dayjs(entry.endAt).valueOf() : nowMs;
    if (endMs <= startMs) return;

    if (entry.category === 'sleep') {
      const wakeDate = dayjs(endMs).format('YYYY-MM-DD');
      const startDate = dayjs(startMs).format('YYYY-MM-DD');
      const isOngoingTodaySleep =
        entry.endAt === null &&
        (wakeDate === dateStr || startDate === dateStr);

      if (wakeDate === dateStr || isOngoingTodaySleep) {
        const durMin = Math.round((endMs - startMs) / 60000);
        sleepMinutes += durMin;
        if (isNapSleepEntry(entry, nowMs)) {
          napMinutes += durMin;
        }

        // Portion of sleep falling within today [00:00, 24:00]
        const cStart = Math.max(startMs, dayStart);
        const cEnd = Math.min(endMs, dayEnd);
        if (cEnd > cStart) {
          inDaySleepMinutes += Math.round((cEnd - cStart) / 60000);
        }
      }
      return;
    }

    // Clip to natural day [dayStart, dayEnd]
    const clippedStart = Math.max(startMs, dayStart);
    const clippedEnd = Math.min(endMs, dayEnd);
    if (clippedEnd <= clippedStart) return;
    const mins = Math.round((clippedEnd - clippedStart) / 60000);

    if (entry.category === 'work') {
      workMinutes += mins;
      const endD = dayjs(clippedEnd);
      const endMinOfDay =
        clippedEnd === dayEnd ? 1440 : endD.hour() * 60 + endD.minute();
      if (workEndMinutes === null || endMinOfDay > workEndMinutes) {
        workEndMinutes = endMinOfDay;
      }
    } else if (entry.category === 'learn') {
      learnMinutes += mins;
    } else if (entry.category === 'life') {
      explicitLifeMinutes += mins;
    }
  });

  if (mainSleep) {
    const mainStart = dayjs(mainSleep.startAt);
    const bedDate = mainStart.format('YYYY-MM-DD');
    const rawBed = mainStart.hour() * 60 + mainStart.minute();
    bedTimeMinutes = bedDate === dateStr ? rawBed : rawBed - 1440;
    if (mainSleep.endAt !== null) {
      const wakeD = dayjs(mainSleep.endAt);
      wakeTimeMinutes = wakeD.hour() * 60 + wakeD.minute();
    }
  }

  const isToday = dateStr === today;
  const isPast = dateStr < today;
  const rawElapsed = isToday
    ? Math.min(1440, Math.max(0, Math.round((nowMs - dayStart) / 60000)))
    : isPast
      ? 1440
      : 0;

  // If simulated/backfilled entries on today exceed current wall-clock elapsed minutes, expand elapsed accordingly
  const loggedInDayTotal = Math.min(
    1440,
    inDaySleepMinutes + workMinutes + learnMinutes + explicitLifeMinutes
  );
  const elapsedDayMinutes = Math.max(rawElapsed, loggedInDayTotal);
  const remainingDayMinutes = Math.max(0, 1440 - elapsedDayMinutes);

  const projectedLifeMinutes = Math.max(
    0,
    1440 - sleepMinutes - workMinutes - learnMinutes
  );

  // Realtime awake time since 00:00 that wasn't sleep/work/learn automatically counts as Life
  const autoLifeMinutes = isPast
    ? projectedLifeMinutes
    : Math.max(
        explicitLifeMinutes,
        Math.max(0, elapsedDayMinutes - inDaySleepMinutes - workMinutes - learnMinutes)
      );

  const hasSleep = sleepMinutes > 0;
  const lifeMinutes = isPast
    ? hasSleep
      ? projectedLifeMinutes
      : autoLifeMinutes
    : autoLifeMinutes;

  return {
    date: dateStr,
    sleepMinutes,
    napMinutes,
    inDaySleepMinutes,
    workMinutes,
    learnMinutes,
    explicitLifeMinutes,
    autoLifeMinutes,
    projectedLifeMinutes,
    lifeMinutes,
    elapsedDayMinutes,
    remainingDayMinutes,
    hasSleep,
    wakeTimeMinutes,
    bedTimeMinutes,
    workEndMinutes,
  };
}

/**
 * Resolve overlaps when backfilling or editing a time entry (PRD 3.2):
 * - Always replaces any existing entry with the same id (including ongoing entries).
 * - Ensures at most one ongoing (endAt === null) entry exists.
 * - Clips/closes/removes any existing closed or ongoing entries overlapping
 *   [newStart, newEnd] (for ongoing newEntry, effective end is max(now, newStart)).
 */
export function resolveOverlaps(
  entries: TimeEntry[],
  newEntry: TimeEntry,
  nowIso?: string
): { entries: TimeEntry[]; hadOverlap: boolean } {
  const nowMs = nowIso ? dayjs(nowIso).valueOf() : Date.now();
  const newStart = dayjs(newEntry.startAt).valueOf();
  const newEnd = newEntry.endAt
    ? dayjs(newEntry.endAt).valueOf()
    : Math.max(nowMs, newStart);
  const MIN_CLIP_MS = 60 * 1000;

  let hadOverlap = false;
  const next: TimeEntry[] = [];

  entries.forEach((item: TimeEntry) => {
    if (item.id === newEntry.id) return;

    const s = dayjs(item.startAt).valueOf();

    // Case 1: existing entry is ongoing (endAt === null)
    if (!item.endAt) {
      // If the new entry is also ongoing, close or drop the previous ongoing one
      if (!newEntry.endAt) {
        hadOverlap = true;
        if (s < newStart && newStart - s >= MIN_CLIP_MS) {
          next.push({ ...item, endAt: newEntry.startAt });
        }
        return;
      }

      // New entry is closed [newStart, newEnd]. Check overlap with ongoing [s, max(nowMs, s)].
      const itemEffEnd = Math.max(nowMs, s);
      if (itemEffEnd <= newStart || s >= newEnd) {
        next.push(item);
        return;
      }

      hadOverlap = true;
      // Same category backfill overlapping an ongoing timer (e.g. user said "woke up at 09:00"
      // while sleep timer was still running) -> replace/close the stale ongoing timer.
      if (item.category === newEntry.category) {
        return;
      }

      // Different category backfill overlapping an ongoing timer:
      // e.g. sleep timer still running since 01:33 and user logs work 09:00-10:00 ->
      // auto-close the ongoing sleep at 09:00.
      if (s < newStart && newStart - s >= MIN_CLIP_MS) {
        next.push({ ...item, endAt: newEntry.startAt });
        return;
      }
      // Ongoing started inside/after newEntry: shift start if still in past, else drop
      if (newEnd < nowMs - MIN_CLIP_MS) {
        next.push({ ...item, startAt: newEntry.endAt });
      }
      return;
    }

    // Case 2: existing entry is closed [s, e]
    const e = dayjs(item.endAt).valueOf();
    if (e <= s) return;
    if (e <= newStart || s >= newEnd) {
      next.push(item);
      return;
    }

    hadOverlap = true;
    // Completely covered
    if (s >= newStart && e <= newEnd) {
      return;
    }
    // Truncate right tail
    if (s < newStart && e <= newEnd) {
      if (newStart - s >= MIN_CLIP_MS) {
        next.push({ ...item, endAt: newEntry.startAt });
      }
      return;
    }
    // Truncate left head
    if (s >= newStart && e > newEnd) {
      if (newEntry.endAt && e - newEnd >= MIN_CLIP_MS) {
        next.push({ ...item, startAt: newEntry.endAt });
      }
      return;
    }
    // Splits existing entry into two (only keep right piece if newEntry is closed)
    if (newStart - s >= MIN_CLIP_MS) {
      next.push({ ...item, endAt: newEntry.startAt });
    }
    if (newEntry.endAt && e - newEnd >= MIN_CLIP_MS) {
      next.push({
        ...item,
        id: `${item.id}_split_${Date.now()}`,
        startAt: newEntry.endAt,
      });
    }
  });

  next.push(newEntry);
  next.sort(
    (a: TimeEntry, b: TimeEntry) =>
      dayjs(a.startAt).valueOf() - dayjs(b.startAt).valueOf()
  );
  return { entries: next, hadOverlap };
}

/**
 * Self-heal corrupted or overlapping time entries (e.g. duplicate IDs or overlapping
 * sleep/work intervals from legacy bugs) on state hydration.
 * Later entries in the array win on duplicate IDs and overlaps.
 */
export function sanitizeTimeEntries(
  entries: TimeEntry[],
  nowIso?: string
): TimeEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];

  // 1. Deduplicate by id, keeping the latest occurrence
  const dedupedById: TimeEntry[] = [];
  const seenIds = new Set<string>();
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i];
    if (!item || !item.id || !item.startAt) continue;
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    dedupedById.push(item);
  }
  dedupedById.reverse();

  // 2. Replay closed entries first, then ongoing entry(ies), resolving any overlaps
  //    so that newer edits/active entries cleanly clip older overlapping segments.
  const closed = dedupedById.filter((e) => e.endAt !== null);
  const ongoing = dedupedById.filter((e) => e.endAt === null);

  let clean: TimeEntry[] = [];
  for (const item of closed) {
    clean = resolveOverlaps(clean, item, nowIso).entries;
  }
  for (const item of ongoing) {
    clean = resolveOverlaps(clean, item, nowIso).entries;
  }
  return clean;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a: number, b: number) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * PRD 5.2: Planned end time priority:
 * - Sleep: active wakeBefore adjustment target, else settings.wakeTargetTime
 * - Others: 1) active adjustment -> 2) plan.defaultMinutes -> 3) 14d median -> 4) defaults
 */
export function computePlannedEndAt(
  category: ModuleKey,
  startIso: string,
  state: RoutineStoreState,
  planId?: string
): string {
  const start = dayjs(startIso);
  const practicing = state.adjustments.filter(
    (a: Adjustment) => a.status === 'practicing'
  );

  if (category === 'sleep') {
    // Daytime nap window (11:00-19:30): default planned end is 45 min instead of next morning wake time
    const startMin = start.hour() * 60 + start.minute();
    if (startMin >= 11 * 60 && startMin < 19 * 60 + 30) {
      return start.add(45, 'minute').toISOString();
    }
    const wakeAdj = practicing.find(
      (a: Adjustment) => a.checkType === 'wakeBefore'
    );
    const targetHHMM = wakeAdj ? wakeAdj.targetValue : state.settings.wakeTargetTime;
    const [h, m] = targetHHMM.split(':').map((v: string) => Number(v));
    let target = start.hour(h).minute(m).second(0).millisecond(0);
    if (!target.isAfter(start)) {
      target = target.add(1, 'day');
    }
    return target.toISOString();
  }

  if (category === 'work') {
    const workAdj = practicing.find(
      (a: Adjustment) => a.checkType === 'workEndBefore'
    );
    if (workAdj) {
      const [h, m] = workAdj.targetValue.split(':').map((v: string) => Number(v));
      const candidate = start.hour(h).minute(m).second(0).millisecond(0);
      if (candidate.isAfter(start)) return candidate.toISOString();
    }
  }

  if (category === 'learn') {
    const learnAdj = practicing.find(
      (a: Adjustment) =>
        a.checkType === 'learnMinutes' && (!a.planId || a.planId === planId)
    );
    if (learnAdj) {
      const mins = Number(learnAdj.targetValue);
      if (mins > 0) return start.add(mins, 'minute').toISOString();
    }
    if (planId) {
      const plan = state.learningPlans.find((p: LearningPlan) => p.id === planId);
      if (plan && plan.defaultMinutes > 0) {
        return start.add(plan.defaultMinutes, 'minute').toISOString();
      }
    }
  }

  // 14-day median for category
  const cutoff = start.subtract(14, 'day').valueOf();
  const recentDurations = state.timeEntries
    .filter(
      (e: TimeEntry) =>
        e.category === category &&
        e.endAt !== null &&
        dayjs(e.startAt).valueOf() >= cutoff
    )
    .map((e: TimeEntry) =>
      Math.round((dayjs(e.endAt).valueOf() - dayjs(e.startAt).valueOf()) / 60000)
    )
    .filter((d: number) => d >= 10 && d <= 720);

  const med = median(recentDurations);
  if (med !== null) {
    return start.add(Math.round(med), 'minute').toISOString();
  }

  const defaults: Record<ModuleKey, number> = {
    sleep: state.settings.sleepTargetHours * 60,
    work: state.settings.workTargetHours * 60,
    learn: 60,
    life: 60,
  };
  return start.add(defaults[category], 'minute').toISOString();
}

/**
 * PRD 5.4: Automatic adjustment check on daily reconcile (15-min tolerance)
 */
export function evaluateAdjustmentForDate(
  adj: Adjustment,
  dateStr: string,
  state: RoutineStoreState
): boolean | null {
  if (adj.checkType === 'manual') return null;

  const summary = computeDaySummary(dateStr, state.timeEntries);
  const review = state.dailyReviews.find((r: DailyReview) => r.date === dateStr);

  if (adj.checkType === 'wakeBefore') {
    if (summary.wakeTimeMinutes === null) return false;
    const targetMin = parseHHMMToMinutes(adj.targetValue);
    return summary.wakeTimeMinutes <= targetMin + 15;
  }

  if (adj.checkType === 'bedBefore') {
    if (summary.bedTimeMinutes === null) return false;
    let targetMin = parseHHMMToMinutes(adj.targetValue);
    // Treat bedtimes >= 18:00 as evening of previous day (< 0 relative to wake midnight)
    if (targetMin >= 18 * 60) {
      targetMin -= 1440;
    }
    return summary.bedTimeMinutes <= targetMin + 15;
  }

  if (adj.checkType === 'workEndBefore') {
    if (summary.workEndMinutes === null) return null; // Not counted on non-work days
    const targetMin = parseHHMMToMinutes(adj.targetValue);
    return summary.workEndMinutes <= targetMin + 15;
  }

  if (adj.checkType === 'learnMinutes') {
    const targetMin = Number(adj.targetValue) || 20;
    return summary.learnMinutes >= targetMin;
  }

  if (adj.checkType === 'lifeDimension') {
    if (!review) return false;
    return review.lifeDimensionIds.includes(adj.targetValue);
  }

  return false;
}

export interface WeeklyMetrics {
  dates: string[];
  avgSleepHours: number;
  wakeTimeStdMinutes: number;
  wakeTimeSpreadMinutes: number;
  medianWakeMinutes: number | null;
  avgWorkHours: number;
  totalWorkHours: number;
  medianWorkEndMinutes: number | null;
  avgLearnMinutes: number;
  totalLearnMinutes: number;
  avgLifeHours: number;
  lifeDimensionCounts: Record<string, number>;
  smiles: { date: string; text: string }[];
  recordedDays: number;
  workdayCount: number;
  holidayCount: number;
}

export function computeWeeklyMetrics(
  endDateStr: string,
  state: RoutineStoreState
): WeeklyMetrics {
  const dates = getLastNDates(endDateStr, 7);
  const summaries = dates.map((d: string) =>
    computeDaySummary(d, state.timeEntries)
  );
  const holidayCount = dates.filter(
    (d: string) => getDayMode(d, state.settings) === 'holiday'
  ).length;
  const workdayCount = 7 - holidayCount;

  const sleepDays = summaries.filter((s: DaySummary) => s.hasSleep);
  const avgSleepHours =
    sleepDays.length > 0
      ? sleepDays.reduce((a: number, b: DaySummary) => a + b.sleepMinutes, 0) /
        sleepDays.length /
        60
      : 0;

  const wakeTimes = summaries
    .map((s: DaySummary) => s.wakeTimeMinutes)
    .filter((v: number | null): v is number => v !== null);

  let wakeTimeStdMinutes = 0;
  let wakeTimeSpreadMinutes = 0;
  if (wakeTimes.length >= 2) {
    const mean =
      wakeTimes.reduce((a: number, b: number) => a + b, 0) / wakeTimes.length;
    const variance =
      wakeTimes.reduce((a: number, b: number) => a + (b - mean) ** 2, 0) /
      wakeTimes.length;
    wakeTimeStdMinutes = Math.round(Math.sqrt(variance));
    wakeTimeSpreadMinutes = Math.max(...wakeTimes) - Math.min(...wakeTimes);
  }

  const workDays = summaries.filter((s: DaySummary) => s.workMinutes > 0);
  const totalWorkMinutes = summaries.reduce(
    (a: number, b: DaySummary) => a + b.workMinutes,
    0
  );
  const avgWorkHours =
    workDays.length > 0 ? totalWorkMinutes / workDays.length / 60 : 0;
  const totalWorkHours = totalWorkMinutes / 60;

  const workEnds = summaries
    .map((s: DaySummary) => s.workEndMinutes)
    .filter((v: number | null): v is number => v !== null);

  const totalLearnMinutes = summaries.reduce(
    (a: number, b: DaySummary) => a + b.learnMinutes,
    0
  );
  const avgLearnMinutes = Math.round(totalLearnMinutes / 7);

  const lifeDays = summaries.filter((s: DaySummary) => s.lifeMinutes !== null);
  const avgLifeHours =
    lifeDays.length > 0
      ? lifeDays.reduce(
          (a: number, b: DaySummary) => a + (b.lifeMinutes || 0),
          0
        ) /
        lifeDays.length /
        60
      : 0;

  const lifeDimensionCounts: Record<string, number> = {};
  state.lifeDimensions.forEach((dim: LifeDimension) => {
    lifeDimensionCounts[dim.id] = 0;
  });

  const smiles: { date: string; text: string }[] = [];
  dates.forEach((d: string) => {
    const rev = state.dailyReviews.find((r: DailyReview) => r.date === d);
    if (!rev) return;
    rev.lifeDimensionIds.forEach((dimId: string) => {
      lifeDimensionCounts[dimId] = (lifeDimensionCounts[dimId] || 0) + 1;
    });
    if (rev.smile.trim()) {
      smiles.push({ date: d, text: rev.smile.trim() });
    }
  });

  const recordedDays = summaries.filter(
    (s: DaySummary) => s.hasSleep || s.workMinutes > 0 || s.learnMinutes > 0
  ).length;

  return {
    dates,
    avgSleepHours: Number(avgSleepHours.toFixed(1)),
    wakeTimeStdMinutes,
    wakeTimeSpreadMinutes,
    medianWakeMinutes: median(wakeTimes),
    avgWorkHours: Number(avgWorkHours.toFixed(1)),
    totalWorkHours: Number(totalWorkHours.toFixed(1)),
    medianWorkEndMinutes: median(workEnds),
    avgLearnMinutes,
    totalLearnMinutes,
    avgLifeHours: Number(avgLifeHours.toFixed(1)),
    lifeDimensionCounts,
    smiles,
    recordedDays,
    workdayCount,
    holidayCount,
  };
}

/**
 * PRD 5.3: Priority-ordered evidence-based recommendation generator
 */
export function generateRecommendations(
  metrics: WeeklyMetrics,
  state: RoutineStoreState
): RecommendedOption[] {
  const { settings } = state;
  const practicing = state.adjustments.filter(
    (a: Adjustment) => a.status === 'practicing'
  );
  const hasPracticingType = (ct: Adjustment['checkType']): boolean =>
    practicing.some((a: Adjustment) => a.checkType === ct);

  const recs: RecommendedOption[] = [];
  const targetWakeMin = parseHHMMToMinutes(settings.wakeTargetTime);

  // 1. Sleep regularity
  if (metrics.wakeTimeStdMinutes > 60 && !hasPracticingType('wakeBefore')) {
    const baseWake = metrics.medianWakeMinutes ?? targetWakeMin + 45;
    const nextWake =
      baseWake > targetWakeMin
        ? Math.max(targetWakeMin, baseWake - 15)
        : Math.min(targetWakeMin, baseWake + 15);
    const hhmm = minutesToHHMM(nextWake);
    recs.push({
      id: `rec_sleep_reg_${hhmm}`,
      title: `每天固定在 ${hhmm} 起床（含周末）`,
      module: 'sleep',
      checkType: 'wakeBefore',
      targetValue: hhmm,
      defaultActionThen: `在 ${hhmm} 闹钟响后立刻起身拉开窗帘`,
      reason: '研究发现，作息规律比睡多久更能预测健康。先把起床时间稳住。',
      priority: 1,
    });
  }

  // 2. Sleep duration
  const sleepDiff = Math.abs(metrics.avgSleepHours - settings.sleepTargetHours);
  if (
    (metrics.avgSleepHours > 0 &&
      (metrics.avgSleepHours < 7 ||
        metrics.avgSleepHours > 9 ||
        sleepDiff > 0.5)) &&
    !hasPracticingType('wakeBefore') &&
    !hasPracticingType('bedBefore') &&
    recs.length === 0
  ) {
    if (metrics.avgSleepHours > settings.sleepTargetHours) {
      const baseWake = metrics.medianWakeMinutes ?? targetWakeMin + 30;
      const hhmm = minutesToHHMM(Math.max(targetWakeMin, baseWake - 15));
      recs.push({
        id: `rec_sleep_dur_wake_${hhmm}`,
        title: `起床时间提前 15 分钟至 ${hhmm}`,
        module: 'sleep',
        checkType: 'wakeBefore',
        targetValue: hhmm,
        defaultActionThen: `闹钟在 ${hhmm} 响起时起身喝一杯温水`,
        reason: '每次只提前 15 分钟，让生物钟温和适应，更容易坚持下来。',
        priority: 2,
      });
    } else {
      const hhmm = minutesToHHMM(parseHHMMToMinutes(settings.bedTargetTime));
      recs.push({
        id: `rec_sleep_dur_bed_${hhmm}`,
        title: `晚间 ${hhmm} 前放下手机准备入睡`,
        module: 'sleep',
        checkType: 'bedBefore',
        targetValue: hhmm,
        defaultActionThen: `在 ${hhmm} 把手机放远并调暗灯光`,
        reason: '成人需要规律保证 7–9 小时睡眠，先守住入睡边界。',
        priority: 2,
      });
    }
  }

  // 3. Work overtime
  if (
    (metrics.totalWorkHours >= settings.workWeeklyAlertHours ||
      metrics.avgWorkHours > settings.workTargetHours + 1) &&
    !hasPracticingType('workEndBefore')
  ) {
    const baseEnd = metrics.medianWorkEndMinutes ?? 19 * 60 + 30;
    const nextEnd = minutesToHHMM(baseEnd - 30);
    recs.push({
      id: `rec_work_end_${nextEnd}`,
      title: `工作日 ${nextEnd} 前结束工作`,
      module: 'work',
      checkType: 'workEndBefore',
      targetValue: nextEnd,
      defaultActionThen: `到 ${nextEnd} 写下明日待办后合上电脑`,
      reason: '每周工作超过 55 小时会明显增加健康风险，试着设一个下班截止时间。',
      priority: 3,
    });
  }

  // 4. Learn insufficient
  if (
    metrics.avgLearnMinutes < settings.learnMinMinutes &&
    !hasPracticingType('learnMinutes')
  ) {
    const nextMins =
      metrics.avgLearnMinutes === 0 ? 20 : metrics.avgLearnMinutes + 15;
    recs.push({
      id: `rec_learn_${nextMins}`,
      title: `每天专注学习 ${nextMins} 分钟`,
      module: 'learn',
      checkType: 'learnMinutes',
      targetValue: String(nextMins),
      defaultActionThen: `开始 ${nextMins} 分钟的无干扰学习`,
      reason: '每次只进一小步，从轻量起步更容易进入状态。',
      priority: 4,
    });
  }

  // 5. Life focused dimension missing
  const missingLife = state.lifeDimensions.find(
    (d: LifeDimension) =>
      d.focused &&
      (metrics.lifeDimensionCounts[d.id] || 0) < d.weeklyTargetCount &&
      !practicing.some(
        (a: Adjustment) =>
          a.checkType === 'lifeDimension' && a.targetValue === d.id
      )
  );
  if (missingLife) {
    recs.push({
      id: `rec_life_${missingLife.id}`,
      title: `本周照顾「${missingLife.nameZh}」至少 1 次`,
      module: 'life',
      checkType: 'lifeDimension',
      targetValue: missingLife.id,
      defaultActionThen: `安排一次轻松的「${missingLife.nameZh}」时光`,
      reason: `本周在「${missingLife.nameZh}」上投入较少，从 0 到 1 找回生活平衡。`,
      priority: 5,
    });
  }

  // Step-up option for a practicing adjustment that succeeded >= 5 days last week
  practicing.forEach((adj: Adjustment) => {
    const stats = getAdjustmentStats(adj, metrics.dates[metrics.dates.length - 1], state);
    if (stats.last7Done >= 5 && adj.checkType === 'wakeBefore') {
      const curMin = parseHHMMToMinutes(adj.targetValue);
      if (curMin > targetWakeMin) {
        const nextHHMM = minutesToHHMM(Math.max(targetWakeMin, curMin - 15));
        recs.unshift({
          id: `rec_stepup_${adj.id}_${nextHHMM}`,
          title: `起床再提前 15 分钟至 ${nextHHMM}`,
          module: 'sleep',
          checkType: 'wakeBefore',
          targetValue: nextHHMM,
          defaultActionThen: adj.actionThen.replace(adj.targetValue, nextHHMM),
          reason: `上周「${adj.title}」做到了 ${stats.last7Done} 天，节奏已稳住，可以温和推进一步。`,
          priority: 0,
          previousStepId: adj.id,
        });
      }
    }
  });

  return recs.slice(0, 3);
}

export interface AdjustmentStats {
  practicedWeeks: number;
  last7Done: number;
  last7Expected: number;
  last28Rate: number; // 0-100
  last14Rate: number; // 0-100
  latestSurveyAvg: number | null;
  needsSurvey: boolean;
  eligibleToStabilize: boolean;
  needsRollbackPrompt: boolean;
  last7Dots: boolean[];
}

export function getAdjustmentStats(
  adj: Adjustment,
  refDateStr: string,
  state: RoutineStoreState
): AdjustmentStats {
  const daysPracticed = Math.max(
    1,
    dayjs(refDateStr).diff(dayjs(adj.startDate), 'day') + 1
  );
  const practicedWeeks = Math.floor(daysPracticed / 7);

  const checkMap = new Map<string, boolean>();
  state.adjustmentChecks
    .filter((c: AdjustmentCheck) => c.adjustmentId === adj.id)
    .forEach((c: AdjustmentCheck) => {
      checkMap.set(c.date, c.done);
    });

  const last7 = getLastNDates(refDateStr, 7);
  const last7Dots = last7.map((d: string) => checkMap.get(d) === true);
  const last7Done = last7Dots.filter((v: boolean) => v).length;
  const last7Workdays = last7.filter(
    (d: string) => getDayMode(d, state.settings) === 'workday'
  ).length;
  const last7Expected =
    adj.checkType === 'workEndBefore' ? Math.max(1, last7Workdays) : 7;

  const calcRate = (days: number): number => {
    const windowDates = getLastNDates(refDateStr, days).filter(
      (d: string) => d >= adj.startDate
    );
    if (windowDates.length === 0) return 0;
    const expectedDates =
      adj.checkType === 'workEndBefore'
        ? windowDates.filter(
            (d: string) => getDayMode(d, state.settings) === 'workday'
          )
        : windowDates;
    if (expectedDates.length === 0) return 0;
    const doneCount = expectedDates.filter(
      (d: string) => checkMap.get(d) === true
    ).length;
    return Math.round((doneCount / expectedDates.length) * 100);
  };

  const last28Rate = calcRate(28);
  const last14Rate = calcRate(14);

  const surveys = state.automaticitySurveys
    .filter((s: AutomaticitySurvey) => s.adjustmentId === adj.id)
    .sort((a: AutomaticitySurvey, b: AutomaticitySurvey) =>
      b.date.localeCompare(a.date)
    );
  const latestSurvey = surveys[0] ?? null;
  const latestSurveyAvg = latestSurvey ? latestSurvey.average : null;

  const daysSinceSurvey = latestSurvey
    ? dayjs(refDateStr).diff(dayjs(latestSurvey.date), 'day')
    : daysPracticed;
  const needsSurvey =
    adj.status === 'practicing' &&
    daysPracticed >= 14 &&
    daysSinceSurvey >= 14;

  const eligibleToStabilize =
    adj.status === 'practicing' &&
    daysPracticed >= 28 &&
    last28Rate >= 80 &&
    latestSurveyAvg !== null &&
    latestSurveyAvg >= 4;

  const needsRollbackPrompt =
    adj.status === 'stabilized' && last14Rate < 50;

  return {
    practicedWeeks,
    last7Done,
    last7Expected,
    last28Rate,
    last14Rate,
    latestSurveyAvg,
    needsSurvey,
    eligibleToStabilize,
    needsRollbackPrompt,
    last7Dots,
  };
}

export function getObservationProgress(
  settings: UserSettings,
  refDateStr: string,
  state: RoutineStoreState
): { currentDay: number; recordedDays: number; unlockedReview: boolean } {
  const diff = Math.max(
    0,
    dayjs(refDateStr).diff(dayjs(settings.observationStartDate), 'day')
  );
  const currentDay = Math.min(7, diff + 1);
  const metrics = computeWeeklyMetrics(refDateStr, state);
  const unlockedReview = diff >= 6 && metrics.recordedDays >= 4;
  return {
    currentDay,
    recordedDays: metrics.recordedDays,
    unlockedReview,
  };
}

export function getPlanWeeklyProgress(
  plan: LearningPlan,
  refDateStr: string,
  entries: TimeEntry[]
): { minutes: number; sessions: number; last4WeeksRate: number } {
  const monday = getMondayStr(refDateStr);
  const weekStartMs = dayjs(`${monday} 00:00:00`).valueOf();
  const weekEndMs = dayjs(`${refDateStr} 24:00:00`).valueOf();

  let minutes = 0;
  let sessions = 0;
  entries.forEach((e: TimeEntry) => {
    if (e.category !== 'learn' || e.planId !== plan.id || !e.endAt) return;
    const s = dayjs(e.startAt).valueOf();
    const en = dayjs(e.endAt).valueOf();
    if (en < weekStartMs || s > weekEndMs) return;
    minutes += Math.round((en - s) / 60000);
    sessions += 1;
  });

  // 4-week habit achievement rate
  const freqTarget = plan.weeklyFrequency || 3;
  let achieved = 0;
  for (let w = 0; w < 4; w += 1) {
    const wStart = dayjs(monday).subtract(w * 7, 'day').valueOf();
    const wEnd = dayjs(monday).subtract(w * 7 - 7, 'day').valueOf();
    const count = entries.filter((e: TimeEntry) => {
      if (e.category !== 'learn' || e.planId !== plan.id || !e.endAt) return false;
      const s = dayjs(e.startAt).valueOf();
      return s >= wStart && s < wEnd;
    }).length;
    achieved += Math.min(1, count / freqTarget);
  }
  const last4WeeksRate = Math.round((achieved / 4) * 100);

  return { minutes, sessions, last4WeeksRate };
}

export function exportEntriesToCsv(state: RoutineStoreState): string {
  const header = 'id,category,plan,lifeDimension,startAt,endAt,source,note';
  const planMap = new Map<string, string>(
    state.learningPlans.map((p: LearningPlan) => [p.id, p.name])
  );
  const dimMap = new Map<string, string>(
    state.lifeDimensions.map((d: LifeDimension) => [d.id, d.nameZh])
  );
  const rows = state.timeEntries.map((e: TimeEntry) => {
    const cols = [
      e.id,
      e.category,
      e.planId ? planMap.get(e.planId) || '' : '',
      e.lifeDimensionId ? dimMap.get(e.lifeDimensionId) || '' : '',
      e.startAt,
      e.endAt || '',
      e.source,
      (e.note || '').replace(/"/g, '""'),
    ];
    return cols.map((c: string) => `"${c}"`).join(',');
  });
  return [header, ...rows].join('\n');
}
