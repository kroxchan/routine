import dayjs from 'dayjs';
import {
  COACH_MEMORY_LABELS,
  type Adjustment,
  type CoachCommitment,
  type CoachMemoryItem,
  type RoutineStoreState,
  type TimeEntry,
} from '../types/routine';
import {
  computeDaySummary,
  computeWeeklyMetrics,
  formatDuration,
  getAdjustmentStats,
  getDayMode,
  getDayTargets,
  isNapSleepEntry,
  minutesToHHMM,
  parseHHMMToMinutes,
  pickMainSleepForDate,
  todayStr,
} from '../utils/routineEngine';

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function normalizeBedMinutes(hhmm: string): number {
  const m = parseHHMMToMinutes(hhmm);
  // Treat 00:00-11:59 as late-night after midnight (1440+) so 23:30 < 01:00 compares properly
  return m < 12 * 60 ? m + 1440 : m;
}

export function evaluateCommitmentAgainstState(
  commitment: CoachCommitment,
  state: RoutineStoreState,
): { verified: 'kept' | 'missed' | 'pending'; detail: string } {
  const due = commitment.dueDate;
  const vType = commitment.verifyType ?? 'manual';
  const target = (commitment.targetValue ?? '').trim();

  if (vType === 'wakeBefore' && /^\d{2}:\d{2}$/.test(target)) {
    const sleepEntry = pickMainSleepForDate(due, state.timeEntries);
    if (!sleepEntry || !sleepEntry.endAt) {
      return { verified: 'pending', detail: `待对照 ${due} 主睡眠起床记录` };
    }
    const wakeHHMM = dayjs(sleepEntry.endAt).format('HH:mm');
    const kept = parseHHMMToMinutes(wakeHHMM) <= parseHHMMToMinutes(target);
    return {
      verified: kept ? 'kept' : 'missed',
      detail: `${due} 实际起床 ${wakeHHMM}（目标 ${target} 前）`,
    };
  }

  if (vType === 'bedBefore' && /^\d{2}:\d{2}$/.test(target)) {
    const sleepEntry = pickMainSleepForDate(due, state.timeEntries);
    if (!sleepEntry) {
      return { verified: 'pending', detail: `待对照 ${due} 主睡眠入睡记录` };
    }
    const bedHHMM = dayjs(sleepEntry.startAt).format('HH:mm');
    const kept = normalizeBedMinutes(bedHHMM) <= normalizeBedMinutes(target);
    return {
      verified: kept ? 'kept' : 'missed',
      detail: `实际入睡 ${bedHHMM}（约定 ${target} 前）`,
    };
  }

  if (vType === 'learnMinutes') {
    const targetMin = Number(target || '0');
    if (targetMin > 0) {
      const summary = computeDaySummary(due, state.timeEntries);
      if (summary.learnMinutes >= targetMin) {
        return {
          verified: 'kept',
          detail: `${due} 已学习 ${summary.learnMinutes}m（目标 ≥${targetMin}m）`,
        };
      }
      if (due < todayStr()) {
        return {
          verified: 'missed',
          detail: `${due} 实际学习 ${summary.learnMinutes}m（目标 ≥${targetMin}m）`,
        };
      }
      return {
        verified: 'pending',
        detail: `${due} 已学 ${summary.learnMinutes}/${targetMin}m`,
      };
    }
  }

  return { verified: 'pending', detail: `截止 ${due}（人工核验）` };
}

/** Slice 1: [TODAY] — bounded single-day sliding window with real entry IDs */
export function buildTodayMemorySlice(
  state: RoutineStoreState,
  nowIso?: string,
): string {
  const now = nowIso ? dayjs(nowIso) : dayjs();
  const today = now.format('YYYY-MM-DD');
  const weekday = WEEKDAYS_ZH[now.day()] ?? '';
  const dayMode = getDayMode(today, state.settings);
  const targets = getDayTargets(today, state.settings);
  const summary = computeDaySummary(today, state.timeEntries, now.toISOString());

  const activeEntry = state.timeEntries.find((e: TimeEntry) => e.endAt === null);
  const activeElapsedMin = activeEntry
    ? Math.max(
        0,
        Math.floor((now.valueOf() - dayjs(activeEntry.startAt).valueOf()) / 60000),
      )
    : 0;

  const dayStartMs = dayjs(`${today} 00:00:00`).valueOf();
  const dayEndMs = dayjs(`${today} 24:00:00`).valueOf();
  const todayEntries = state.timeEntries
    .filter((e: TimeEntry) => {
      if (e.endAt === null) return true;
      if (e.category === 'sleep' && dayjs(e.endAt).format('YYYY-MM-DD') === today) {
        return true;
      }
      const s = dayjs(e.startAt).valueOf();
      const en = dayjs(e.endAt).valueOf();
      return en > dayStartMs && s < dayEndMs;
    })
    .sort((a, b) => dayjs(a.startAt).valueOf() - dayjs(b.startAt).valueOf())
    .slice(0, 12)
    .map((e) => {
      const sStr = dayjs(e.startAt).format('MM-DD HH:mm');
      const eStr = e.endAt ? dayjs(e.endAt).format('HH:mm') : '进行中';
      const note = e.note ? `(${e.note})` : '';
      const catTag =
        e.category === 'sleep' && isNapSleepEntry(e, now.valueOf())
          ? 'sleep(午睡/小睡)'
          : e.category;
      return `[id:${e.id}] ${catTag} ${sStr}~${eStr}${note}`;
    });

  const todayReview = state.dailyReviews.find((r) => r.date === today);
  const activeIsNap =
    activeEntry && activeEntry.category === 'sleep' && isNapSleepEntry(activeEntry, now.valueOf());
  const activeCatText = activeEntry
    ? activeIsNap
      ? '午睡/小睡'
      : activeEntry.category
    : '';
  const sleepDetailParts: string[] = [];
  if (summary.bedTimeMinutes !== null || summary.wakeTimeMinutes !== null) {
    const bedStr =
      summary.bedTimeMinutes !== null
        ? minutesToHHMM((summary.bedTimeMinutes + 1440) % 1440)
        : '未知';
    const wakeStr =
      summary.wakeTimeMinutes !== null
        ? minutesToHHMM(summary.wakeTimeMinutes)
        : '进行中';
    sleepDetailParts.push(`主睡眠 ${bedStr}~${wakeStr}`);
  }
  if (summary.napMinutes > 0) {
    sleepDetailParts.push(`白天午睡 ${formatDuration(summary.napMinutes)}（午睡不算夜间睡眠/起床时间）`);
  }
  const sleepDetailSuffix =
    sleepDetailParts.length > 0 ? `（${sleepDetailParts.join('，')}）` : '';

  return [
    '### [TODAY] 今日实时现场（单日有界切片）',
    `- 当前时间：${today} ${now.format('HH:mm')}（${weekday}，今日模式：${dayMode === 'holiday' ? '休息日（免计工作）' : '工作日'}）`,
    `- 此刻状态：${activeEntry ? `正在「${activeCatText}」[id:${activeEntry.id}]（自 ${dayjs(activeEntry.startAt).format('HH:mm')} 起，已 ${formatDuration(activeElapsedMin)}）` : '未显式计时（自然生活态）'}`,
    `- 今日已计时长（00:00 起）：睡眠 ${formatDuration(summary.sleepMinutes)} / ${targets.sleepTargetHours}h${sleepDetailSuffix}；工作 ${formatDuration(summary.workMinutes)} / ${targets.workTargetHours}h；学习 ${formatDuration(summary.learnMinutes)} / ${targets.learnTargetHours}h；生活 ${formatDuration(summary.lifeMinutes ?? summary.autoLifeMinutes)}`,
    `- 今日时间线：${todayEntries.length > 0 ? todayEntries.join('；') : '暂无记录'}`,
    `- 今日晚间收尾：${todayReview ? `已完成（微笑：「${todayReview.smile || '无'}」）` : '尚未完成'}`,
  ].join('\n');
}

/** Slice 2: [RHYTHM_7D] — fixed 7-day rolling aggregation & north-star targets */
export function buildRhythm7dMemorySlice(
  state: RoutineStoreState,
  nowIso?: string,
): string {
  const now = nowIso ? dayjs(nowIso) : dayjs();
  const today = now.format('YYYY-MM-DD');
  const weekly = computeWeeklyMetrics(today, state);

  const practicingList = state.adjustments
    .filter((a: Adjustment) => a.status === 'practicing')
    .slice()
    .reverse()
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .slice(0, 8)
    .map((a) => {
      const stats = getAdjustmentStats(a, today, state);
      return `[id:${a.id}] 在练「${a.title}」(${a.checkType}=${a.targetValue}, 近7天${stats.last7Done}/${stats.last7Expected}, 4周${stats.last28Rate}%)`;
    });

  const stabilizedList = state.adjustments
    .filter((a: Adjustment) => a.status === 'stabilized')
    .slice(-10)
    .map((a) => `[id:${a.id}] 已固化「${a.title}」`);

  const idn = state.settings.identity;
  const push = state.settings.push;
  const dimsText = state.lifeDimensions
    .filter((d) => d.focused || d.isCustom)
    .slice(0, 12)
    .map((d) => `${d.id}:${d.nameZh}`)
    .join(', ');

  const pendingReminders = (push?.scheduledReminders ?? [])
    .filter((r) => !r.sent && new Date(r.fireAtIso).getTime() > now.valueOf() - 15 * 60_000)
    .slice(-5)
    .map((r) => `${r.timeLabel}「${r.title}」`);

  return [
    '### [RHYTHM_7D] 近 7 天节律与方向目标（固定聚合切片）',
    `- 近 7 天真实节律：已记 ${weekly.recordedDays}/7 天；日均睡眠 ${weekly.avgSleepHours}h；起床中位 ${weekly.medianWakeMinutes !== null ? minutesToHHMM(weekly.medianWakeMinutes) : '暂无'}（波动标准差 ${weekly.wakeTimeStdMinutes}m）；工作日均工作 ${weekly.avgWorkHours}h；日均学习 ${weekly.avgLearnMinutes}m`,
    `- 当前 24h 目标：起床 ${state.settings.wakeTargetTime} · 入睡 ${state.settings.bedTargetTime} · 睡眠 ${state.settings.sleepTargetHours}h · 工作 ${state.settings.workTargetHours}h · 晚间收尾 ${state.settings.eveningStartTime}`,
    `- Routine 习惯 / 在练与已养成习惯：${[...practicingList, ...stabilizedList].join('；') || '暂无'}`,
    `- 方向（Dan Koe 档案）：${idn ? `身份宣言「${idn.identityStatement || '未定'}」| 反愿景「${idn.antiVision || '未定'}」| 3年愿景「${idn.vision3Year || '未定'}」| 本月核心 Boss「${idn.monthlyBoss || '未定'}」| 每天高杠杆动作「${(idn.dailyLevers || []).join(' / ') || '无'}」| 白天模式打断 ${idn.interruptPrompts?.length ?? 0} 条` : '尚未建立（聊到卡点/拖延/熬夜时，主动帮用户提炼反愿景与身份宣言并用 update_dan_koe 写入）'}`,
    `- 通知计划：起床提醒=${push?.morningWake !== false ? '开' : '关'}，白天提醒=${push?.danKoeInterrupts === true ? '开' : '关'}，时段=${(push?.interruptTimes || ['11:00', '14:30', '17:30']).join(',')}，上限=${!push?.maxPerDay ? '无上限' : `${push.maxPerDay}次`}；待发约定推送=${pendingReminders.length > 0 ? pendingReminders.join('、') : '无'}`,
    `- 可用生活分类 ID：${dimsText || 'dim_health:健康'}`,
  ].join('\n');
}

/** Slice 3: [COMMITMENTS] — strictly bounded up to 5 pending commitments with auto check */
export function buildCommitmentsMemorySlice(
  state: RoutineStoreState,
): string {
  const pending = (state.settings.coachCommitments ?? [])
    .filter((c) => c.status === 'pending')
    .slice(-5);

  if (pending.length === 0) {
    return '### [COMMITMENTS] 待回访承诺（最多 5 条）\n- 暂无待核验承诺';
  }

  const lines = pending.map((c) => {
    const check = evaluateCommitmentAgainstState(c, state);
    const statusLabel =
      check.verified === 'kept'
        ? '打卡已达成'
        : check.verified === 'missed'
          ? '打卡未达成'
          : '待确认';
    return `- [id:${c.id}] 「${c.title}」（截止 ${c.dueDate}｜${statusLabel}：${check.detail}）`;
  });

  return ['### [COMMITMENTS] 待回访承诺（最多 5 条）', ...lines].join('\n');
}

/** Slice 4: [LONG_TERM] — strictly bounded up to 20 active memories sorted by importance */
export function buildLongTermMemorySlice(state: RoutineStoreState): string {
  const active = (state.settings.coachMemories ?? [])
    .filter((m: CoachMemoryItem) => m.status !== 'resolved')
    .sort((a, b) => {
      const impDiff = (b.importance ?? 2) - (a.importance ?? 2);
      if (impDiff !== 0) return impDiff;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, 20);

  if (active.length === 0) {
    return '### [LONG_TERM] 长期纯净 Routine 记忆（上限 20 条）\n- 暂无长期记忆';
  }

  const lines = active.map((m) => {
    const label = COACH_MEMORY_LABELS[m.category] || m.category;
    return `- [id:${m.id}][${label}][重要度:${m.importance ?? 2}] ${m.content}`;
  });

  return ['### [LONG_TERM] 长期纯净 Routine 记忆（上限 20 条）', ...lines].join('\n');
}

export function buildDynamicMemoryMarkdown(
  state: RoutineStoreState,
  nowIso?: string,
): string {
  return [
    '## 动态 MEMORY（3 块有界切片，实时只读）',
    buildTodayMemorySlice(state, nowIso),
    buildRhythm7dMemorySlice(state, nowIso),
    buildLongTermMemorySlice(state),
  ].join('\n\n');
}
