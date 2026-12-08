import dayjs from 'dayjs';
import type {
  AdjustmentCheck,
  DailyReview,
  LifeDimension,
  PushSettings,
  RoutineStoreState,
  TimeEntry,
  UserSettings,
} from '../types/routine';
import { getLastNDates, todayStr } from '../utils/routineEngine';

export function createDefaultLifeDimensions(): LifeDimension[] {
  return [
    { id: 'dim_family', name: 'Family', nameZh: '家庭', group: '3F', focused: true, weeklyTargetCount: 3 },
    { id: 'dim_friends', name: 'Friends', nameZh: '朋友', group: '3F', focused: true, weeklyTargetCount: 1 },
    { id: 'dim_faith', name: 'Faith', nameZh: '信念', group: '3F', focused: false, weeklyTargetCount: 1 },
    { id: 'dim_health', name: 'Health', nameZh: '健康', group: '3H', focused: true, weeklyTargetCount: 3 },
    { id: 'dim_hygiene', name: 'Hygiene', nameZh: '个人护理', group: '3H', focused: false, weeklyTargetCount: 2 },
    { id: 'dim_hobbies', name: 'Hobbies', nameZh: '兴趣爱好', group: '3H', focused: true, weeklyTargetCount: 2 },
    { id: 'dim_soul', name: 'Soul', nameZh: '精神世界', group: '3S', focused: false, weeklyTargetCount: 2 },
    { id: 'dim_service', name: 'Service', nameZh: '帮助他人', group: '3S', focused: false, weeklyTargetCount: 1 },
    { id: 'dim_smile', name: 'Smile', nameZh: '笑容', group: '3S', focused: false, weeklyTargetCount: 5 },
  ];
}

export function createDefaultPushSettings(
  overrides?: Partial<PushSettings>
): PushSettings {
  const danKoeInterrupts = overrides?.danKoeInterrupts ?? false;
  const maxPerDay = overrides?.maxPerDay ?? 0; // 0 = 无上限（默认）
  return {
    enabled: true,
    maxPerDay,
    eveningWrapup: true,
    bedtimeWinddown: true,
    morningWake: true,
    weeklyDigest: true,
    danKoeInterrupts,
    stateTransitionCoach: overrides?.stateTransitionCoach ?? true,
    checkinNudge: overrides?.checkinNudge ?? true,
    interruptTimes:
      overrides?.interruptTimes && overrides.interruptTimes.length > 0
        ? overrides.interruptTimes
        : ['11:00', '14:30', '17:30'],
    browserNotify: false,
    recentSentSlots: {},
    ...overrides,
    ...(overrides?.maxPerDay === undefined ? { maxPerDay } : {}),
    ...(overrides?.danKoeInterrupts === undefined ? { danKoeInterrupts } : {}),
  };
}

export function createDefaultSettings(
  overrides?: Partial<UserSettings>
): UserSettings {
  return {
    sleepTargetHours: 8,
    wakeTargetTime: '07:30',
    bedTargetTime: '23:30',
    workTargetHours: 8,
    workSpecial: false,
    workSpecialNote: '',
    workWeeklyAlertHours: 55,
    learnMinMinutes: 60,
    learnMaxMinutes: 120,
    maxActiveAdjustments: 2,
    maxActiveGoals: 2,
    reviewDay: 'sunday',
    eveningStartTime: '20:30',
    observationStartDate: todayStr(),
    phase: 'observation',
    onboardingDone: false,
    dayModeOverrides: {},
    hideConceptGuide: false,
    push: createDefaultPushSettings(),
    ...overrides,
  };
}

function isoAt(dateStr: string, hhmm: string): string {
  return dayjs(`${dateStr} ${hhmm}:00`).toISOString();
}

export type PresetKey = 'onboarding' | 'observation' | 'calibration';

export function buildPresetState(preset: PresetKey): RoutineStoreState {
  const today = todayStr();

  if (preset === 'onboarding') {
    return {
      settings: createDefaultSettings({
        onboardingDone: false,
        phase: 'observation',
        observationStartDate: today,
      }),
      timeEntries: [],
      dailyReviews: [],
      lifeDimensions: createDefaultLifeDimensions(),
      learningPlans: [],
      goalStages: [],
      milestones: [],
      adjustments: [],
      adjustmentChecks: [],
      automaticitySurveys: [],
      weeklyReviews: [],
    };
  }

  if (preset === 'observation') {
    const d2 = dayjs(today).subtract(2, 'day').format('YYYY-MM-DD');
    const d1 = dayjs(today).subtract(1, 'day').format('YYYY-MM-DD');
    const d3 = dayjs(today).subtract(3, 'day').format('YYYY-MM-DD');

    const now = dayjs();
    const curHour = now.hour();
    const timeEntries: TimeEntry[] = [
      { id: 'obs_s1', category: 'sleep', startAt: isoAt(d3, '00:40'), endAt: isoAt(d2, '09:10'), source: 'anchor' },
      { id: 'obs_w1', category: 'work', startAt: isoAt(d2, '10:00'), endAt: isoAt(d2, '19:20'), source: 'checkin' },
      { id: 'obs_s2', category: 'sleep', startAt: isoAt(d2, '01:15'), endAt: isoAt(d1, '10:05'), source: 'anchor' },
      { id: 'obs_w2', category: 'work', startAt: isoAt(d1, '10:30'), endAt: isoAt(d1, '19:45'), source: 'checkin' },
      { id: 'obs_l2', category: 'learn', planId: 'plan_ielts', startAt: isoAt(d1, '21:00'), endAt: isoAt(d1, '21:35'), source: 'checkin' },
    ];
    if (curHour >= 9) {
      timeEntries.push({
        id: 'obs_s3',
        category: 'sleep',
        startAt: isoAt(d1, '00:50'),
        endAt: isoAt(today, '08:50'),
        source: 'checkin',
      });
    }
    if (curHour >= 11) {
      timeEntries.push({
        id: 'obs_w3',
        category: 'work',
        startAt: isoAt(today, '10:00'),
        endAt: curHour >= 19 ? isoAt(today, '18:20') : null,
        plannedEndAt: isoAt(today, '18:00'),
        source: 'checkin',
      });
    }

    const dailyReviews: DailyReview[] = [
      {
        date: d2,
        lifeDimensionIds: ['dim_family', 'dim_smile'],
        smile: '午休时喝到一杯刚好合口味的手冲',
        mood: 4,
        completedAt: isoAt(d2, '22:30'),
      },
      {
        date: d1,
        lifeDimensionIds: ['dim_health', 'dim_hobbies'],
        smile: '晚饭后散步看到晚霞很干净',
        mood: 4,
        completedAt: isoAt(d1, '22:45'),
      },
    ];

    return {
      settings: createDefaultSettings({
        onboardingDone: true,
        phase: 'observation',
        observationStartDate: d2,
      }),
      timeEntries,
      dailyReviews,
      lifeDimensions: createDefaultLifeDimensions(),
      learningPlans: [
        {
          id: 'plan_ielts',
          name: '雅思 7.0',
          type: 'goal',
          subDimension: 'Career',
          status: 'active',
          defaultMinutes: 45,
          description: '稳步完成听力、阅读与口语系统训练',
          deadline: dayjs(today).add(180, 'day').format('YYYY-MM-DD'),
          weeklyTargetMinutes: 480,
          metricName: '模考分数',
          metricCurrent: 6.0,
          metricTarget: 7.0,
          lastUsedAt: isoAt(d1, '21:00'),
        },
        {
          id: 'plan_reading',
          name: '每日阅读',
          type: 'habit',
          subDimension: 'LifeSkill',
          status: 'active',
          defaultMinutes: 25,
          weeklyFrequency: 5,
          minMinutes: 20,
        },
      ],
      goalStages: [
        { id: 'st_1', planId: 'plan_ielts', order: 1, name: '诊断摸底（首套模考）', status: 'done' },
        { id: 'st_2', planId: 'plan_ielts', order: 2, name: '基础强化：词汇与听力精听', status: 'in_progress' },
        { id: 'st_3', planId: 'plan_ielts', order: 3, name: '专项突破：写作与口语', status: 'todo' },
        { id: 'st_4', planId: 'plan_ielts', order: 4, name: '全真冲刺模考', status: 'todo' },
      ],
      milestones: [
        { id: 'ms_1', planId: 'plan_ielts', title: '完成第一次全真模考', doneAt: d2, metricValue: 5.5 },
        { id: 'ms_2', planId: 'plan_ielts', title: '核心词汇完成第一轮', metricValue: 6.0 },
        { id: 'ms_3', planId: 'plan_ielts', title: '模考稳定达到 6.5', metricValue: 6.5 },
      ],
      adjustments: [],
      adjustmentChecks: [],
      automaticitySurveys: [],
      weeklyReviews: [],
    };
  }

  // Calibration preset (Week 5, full rich experience!)
  const last7 = getLastNDates(today, 7);
  const last28 = getLastNDates(today, 28);
  const start5WeeksAgo = dayjs(today).subtract(35, 'day').format('YYYY-MM-DD');

  const sleepPatterns: [string, string][] = [
    ['23:55', '08:10'],
    ['00:10', '08:05'],
    ['00:25', '08:20'],
    ['00:05', '08:12'],
    ['00:40', '08:45'],
    ['00:15', '08:10'],
    ['23:50', '07:55'],
  ];
  const workPatterns: ([string, string] | null)[] = [
    ['09:30', '18:20'],
    ['09:35', '18:45'],
    ['09:25', '18:10'],
    ['09:40', '19:15'],
    ['09:30', '18:05'],
    null,
    ['10:00', '17:50'],
  ];
  const learnPatterns: number[] = [45, 30, 50, 40, 35, 60, 45];
  const lifePatterns: string[][] = [
    ['dim_family', 'dim_health', 'dim_smile'],
    ['dim_hygiene', 'dim_hobbies', 'dim_smile'],
    ['dim_family', 'dim_health', 'dim_soul'],
    ['dim_hygiene', 'dim_smile'],
    ['dim_family', 'dim_hobbies', 'dim_service', 'dim_smile'],
    ['dim_health', 'dim_hobbies', 'dim_faith', 'dim_smile'],
    ['dim_family', 'dim_health'],
  ];
  const smileSamples: string[] = [
    '晨跑遇到一只一路跟着慢跑的柯基',
    '把难懂的听力长句一次听顺了',
    '和家人一起做了番茄牛腩，出奇地好吃',
    '下班路上云层裂开一道安静的晚霞',
    '顺手帮楼下邻居扶住了滑落的快递箱',
    '周六午后无事可做，读完半本闲书',
    '早起拉开窗帘，房间里光线很干净',
  ];

  const timeEntries: TimeEntry[] = [];
  const dailyReviews: DailyReview[] = [];
  const now = dayjs();
  const curHour = now.hour();

  last7.forEach((dateStr: string, idx: number) => {
    const prevDate = dayjs(dateStr).subtract(1, 'day').format('YYYY-MM-DD');
    const [bedHHMM, wakeHHMM] = sleepPatterns[idx];
    const bedDate = bedHHMM.startsWith('23') ? prevDate : dateStr;
    const isTodayDate = dateStr === today;
    const dow = dayjs(dateStr).day();
    const isWeekendDay = dow === 0 || dow === 6;

    if (!isTodayDate) {
      timeEntries.push({
        id: `cal_sleep_${idx}`,
        category: 'sleep',
        startAt: isoAt(bedDate, bedHHMM),
        endAt: isoAt(dateStr, wakeHHMM),
        source: 'checkin',
      });

      const wp = isWeekendDay ? null : workPatterns[idx];
      if (wp) {
        timeEntries.push({
          id: `cal_work_${idx}`,
          category: 'work',
          startAt: isoAt(dateStr, wp[0]),
          endAt: isoAt(dateStr, wp[1]),
          source: 'checkin',
        });
      }

      const lm = learnPatterns[idx];
      if (lm > 0) {
        const startL = dayjs(`${dateStr} 20:05:00`);
        timeEntries.push({
          id: `cal_learn_${idx}`,
          category: 'learn',
          planId: idx % 3 === 1 ? 'plan_reading' : 'plan_ielts',
          startAt: startL.toISOString(),
          endAt: startL.add(lm, 'minute').toISOString(),
          source: 'checkin',
        });
      }

      dailyReviews.push({
        date: dateStr,
        lifeDimensionIds: lifePatterns[idx],
        smile: smileSamples[idx],
        mood: idx === 3 ? 3 : 4,
        completedAt: isoAt(dateStr, '22:30'),
      });
      return;
    }

    // For today: strictly respect 00:00 midnight reset and current wall-clock hour!
    if (curHour >= 8) {
      timeEntries.push({
        id: `cal_sleep_${idx}`,
        category: 'sleep',
        startAt: isoAt(bedDate, bedHHMM),
        endAt: isoAt(dateStr, wakeHHMM),
        source: 'checkin',
      });
    }

    if (!isWeekendDay && curHour >= 10) {
      timeEntries.push({
        id: `cal_work_${idx}`,
        category: 'work',
        startAt: isoAt(dateStr, '09:30'),
        endAt: curHour >= 18 ? isoAt(dateStr, '18:00') : null,
        plannedEndAt: isoAt(dateStr, '18:00'),
        source: 'checkin',
      });
    }

    if (curHour >= 21) {
      const startL = dayjs(`${dateStr} 20:05:00`);
      timeEntries.push({
        id: `cal_learn_${idx}`,
        category: 'learn',
        planId: 'plan_ielts',
        startAt: startL.toISOString(),
        endAt: startL.add(45, 'minute').toISOString(),
        source: 'checkin',
      });
    }
  });

  // Historical checks for 28 days
  const adjustmentChecks: AdjustmentCheck[] = [];
  last28.forEach((d: string, i: number) => {
    // Stabilized wake 08:30 (~92% completion)
    adjustmentChecks.push({
      id: `chk_stab_${i}`,
      adjustmentId: 'adj_stabilized_wake',
      date: d,
      done: i % 11 !== 4,
      auto: true,
    });
    // Practicing learn 30m (28+ days, ~86% completion -> ready for SRBAI + stabilization!)
    adjustmentChecks.push({
      id: `chk_learn_${i}`,
      adjustmentId: 'adj_prac_learn',
      date: d,
      done: i % 7 !== 3,
      auto: true,
    });
    // Practicing wake 08:15 (started 10 days ago, 5/7 last week -> step-up candidate!)
    if (i >= 18) {
      adjustmentChecks.push({
        id: `chk_wake_${i}`,
        adjustmentId: 'adj_prac_wake',
        date: d,
        done: i !== 23 && i !== 25,
        auto: true,
      });
    }
  });

  return {
    settings: createDefaultSettings({
      onboardingDone: true,
      phase: 'calibration',
      observationStartDate: start5WeeksAgo,
      sleepTargetHours: 8,
      wakeTargetTime: '07:30',
      bedTargetTime: '23:30',
      workTargetHours: 8,
    }),
    timeEntries,
    dailyReviews,
    lifeDimensions: createDefaultLifeDimensions(),
    learningPlans: [
      {
        id: 'plan_ielts',
        name: '雅思 7.0',
        type: 'goal',
        subDimension: 'Career',
        status: 'active',
        defaultMinutes: 45,
        description: '听力与阅读保 7.5，口语与写作冲 6.5',
        deadline: dayjs(today).add(186, 'day').format('YYYY-MM-DD'),
        weeklyTargetMinutes: 360,
        metricName: '最近模考',
        metricCurrent: 6.0,
        metricTarget: 7.0,
        lastUsedAt: isoAt(today, '20:05'),
      },
      {
        id: 'plan_reading',
        name: '每日阅读',
        type: 'habit',
        subDimension: 'LifeSkill',
        status: 'active',
        defaultMinutes: 25,
        weeklyFrequency: 5,
        minMinutes: 20,
        lastUsedAt: isoAt(last7[4], '20:05'),
      },
    ],
    goalStages: [
      { id: 'st_1', planId: 'plan_ielts', order: 1, name: '诊断摸底（首套模考 5.5）', status: 'done' },
      { id: 'st_2', planId: 'plan_ielts', order: 2, name: '基础强化：词汇 + 听力精听', status: 'in_progress' },
      { id: 'st_3', planId: 'plan_ielts', order: 3, name: '专项突破：写作 / 口语', status: 'todo' },
      { id: 'st_4', planId: 'plan_ielts', order: 4, name: '全真冲刺模考', status: 'todo' },
    ],
    milestones: [
      { id: 'ms_1', planId: 'plan_ielts', title: '完成第一次全真模考', doneAt: start5WeeksAgo, metricValue: 5.5 },
      { id: 'ms_2', planId: 'plan_ielts', title: '听力精听完成 20 篇', doneAt: last7[1], metricValue: 6.0 },
      { id: 'ms_3', planId: 'plan_ielts', title: '模考总分达到 6.5', metricValue: 6.5 },
    ],
    adjustments: [
      {
        id: 'adj_stabilized_wake',
        title: '每天固定 08:30 起床',
        module: 'sleep',
        checkType: 'wakeBefore',
        targetValue: '08:30',
        cueWhen: '当 08:30 闹钟响起',
        actionThen: '立刻拉开窗帘喝一杯温水',
        status: 'stabilized',
        startDate: start5WeeksAgo,
        stabilizedDate: dayjs(today).subtract(7, 'day').format('YYYY-MM-DD'),
      },
      {
        id: 'adj_prac_wake',
        title: '起床提前至 08:15',
        module: 'sleep',
        checkType: 'wakeBefore',
        targetValue: '08:15',
        cueWhen: '当 08:15 闹钟响起',
        actionThen: '不刷手机，直接起身洗漱',
        status: 'practicing',
        startDate: dayjs(today).subtract(10, 'day').format('YYYY-MM-DD'),
        previousStepId: 'adj_stabilized_wake',
      },
      {
        id: 'adj_prac_learn',
        title: '每天专注学习 30 分钟',
        module: 'learn',
        checkType: 'learnMinutes',
        targetValue: '30',
        cueWhen: '当晚饭收拾完',
        actionThen: '开始 30 分钟的无干扰专注学习',
        status: 'practicing',
        startDate: dayjs(today).subtract(30, 'day').format('YYYY-MM-DD'),
      },
    ],
    adjustmentChecks,
    automaticitySurveys: [
      {
        id: 'surv_1',
        adjustmentId: 'adj_stabilized_wake',
        date: dayjs(today).subtract(7, 'day').format('YYYY-MM-DD'),
        q1: 5,
        q2: 4,
        q3: 5,
        q4: 4,
        average: 4.5,
      },
    ],
    weeklyReviews: [],
  };
}
