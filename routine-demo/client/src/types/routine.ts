export const MODULE_KEYS = ['sleep', 'work', 'learn', 'life'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export type AppPhase = 'observation' | 'calibration';
export type DayMode = 'workday' | 'holiday';
export type ReviewDay = 'sunday' | 'saturday' | 'monday';
export type EntrySource = 'checkin' | 'backfill' | 'anchor';
export type LifeGroup = '3F' | '3H' | '3S';
export type LearningPlanType = 'goal' | 'habit';
export type LearningSubDimension = 'Career' | 'LifeSkill' | 'Output';
export type LearningPlanStatus = 'active' | 'paused' | 'completed' | 'archived';
export type StageStatus = 'todo' | 'in_progress' | 'done';
export type AdjustmentStatus = 'practicing' | 'stabilized' | 'abandoned';
export type AdjustmentCheckType =
  | 'wakeBefore'
  | 'bedBefore'
  | 'workEndBefore'
  | 'learnMinutes'
  | 'lifeDimension'
  | 'manual';

export interface ScheduledPushReminder {
  id: string;
  fireAtIso: string; // Target fire timestamp (ISO with timezone or UTC)
  timeLabel: string; // Human-readable label e.g. "03:00" or "明日 09:30"
  title: string;
  body: string;
  sent?: boolean;
  sentAt?: string;
  createdAt: string;
}

export interface PushSettings {
  enabled: boolean;
  maxPerDay: number; // Daily cap (default 4)
  eveningWrapup: boolean; // At eveningStartTime if not yet reconciled
  bedtimeWinddown: boolean; // 30m before bedTargetTime if not sleeping
  morningWake: boolean; // 15m after wakeTargetTime if not woken
  weeklyDigest: boolean; // On reviewDay at 20:00
  danKoeInterrupts?: boolean; // Daytime pattern-interrupt nudges
  stateTransitionCoach?: boolean; // Proactive AI coach reply + push on state transitions
  checkinNudge?: boolean; // Push when user clearly forgot to check in / end a timer
  interruptTimes?: string[]; // Default ['11:00', '14:30', '17:30']
  browserNotify: boolean; // Native OS / PWA Web Push enabled
  recentSentSlots?: Record<string, string>;
  scheduledReminders?: ScheduledPushReminder[];
}

export interface IdentityProfile {
  antiVision: string;
  vision3Year: string;
  identityStatement: string;
  monthlyBoss: string;
  dailyLevers: string[];
  interruptPrompts: string[];
  updatedAt?: string;
}

export const COACH_MEMORY_CATEGORIES = [
  'rhythm',
  'obstacle',
  'trigger',
  'preference',
  'goal',
] as const;

export type CoachMemoryCategory = (typeof COACH_MEMORY_CATEGORIES)[number];

export const COACH_MEMORY_LABELS: Record<CoachMemoryCategory, string> = {
  rhythm: '作息规律',
  obstacle: '拖延卡点',
  trigger: '触发锚点',
  preference: '习惯偏好',
  goal: '核心目标',
};

export interface CoachMemoryItem {
  id: string;
  category: CoachMemoryCategory;
  content: string;
  importance?: 1 | 2 | 3;
  status?: 'active' | 'resolved';
  updatedAt: string;
}

export type CoachMemoryOp =
  | {
      op: 'add';
      category: CoachMemoryCategory;
      content: string;
      importance?: 1 | 2 | 3;
    }
  | {
      op: 'update';
      targetId?: string;
      category?: CoachMemoryCategory;
      content: string;
      importance?: 1 | 2 | 3;
    }
  | {
      op: 'resolve';
      targetId: string;
    };

export type CoachCommitmentVerifyType =
  | 'wakeBefore'
  | 'bedBefore'
  | 'learnMinutes'
  | 'manual';

export type CoachCommitmentStatus =
  | 'pending'
  | 'kept'
  | 'missed'
  | 'cancelled';

export interface CoachCommitmentInput {
  title: string;
  dueDate: string; // YYYY-MM-DD
  verifyType?: CoachCommitmentVerifyType;
  targetValue?: string;
}

export interface CoachCommitment extends CoachCommitmentInput {
  id: string;
  status: CoachCommitmentStatus;
  createdAt: string;
  resolvedAt?: string;
}

export type CoachSoulPreset = 'sharp' | 'warm' | 'minimal' | 'custom';

export interface CoachSoulProfile {
  preset: CoachSoulPreset;
  customPrompt?: string; // <= 300 chars
  updatedAt?: string;
}

export const COACH_SOUL_PRESET_LABELS: Record<CoachSoulPreset, string> = {
  sharp: '清醒直白',
  warm: '温和陪伴',
  minimal: '极简数据',
  custom: '自定义',
};

export interface CoachThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  excludedFromMemory?: boolean;
  savedMemories?: Array<{
    category: CoachMemoryCategory;
    content: string;
  }>;
  appliedActionSummaries?: string[];
  createdAt: string;
}

export interface UserSettings {
  sleepTargetHours: number;
  wakeTargetTime: string; // HH:mm
  bedTargetTime: string; // HH:mm
  workTargetHours: number;
  workSpecial: boolean;
  workSpecialNote: string;
  workWeeklyAlertHours: number;
  learnMinMinutes: number;
  learnMaxMinutes: number;
  maxActiveAdjustments: number;
  maxActiveGoals: number;
  reviewDay: ReviewDay;
  eveningStartTime: string; // HH:mm
  observationStartDate: string; // YYYY-MM-DD
  phase: AppPhase;
  onboardingDone: boolean;
  dayModeOverrides?: Record<string, DayMode>;
  hideConceptGuide?: boolean;
  push?: PushSettings;
  identity?: IdentityProfile;
  coachMemories?: CoachMemoryItem[];
  coachCommitments?: CoachCommitment[];
  coachSoul?: CoachSoulProfile;
  coachThread?: CoachThreadMessage[];
}

export interface TimeEntry {
  id: string;
  category: ModuleKey;
  planId?: string;
  lifeDimensionId?: string;
  startAt: string; // ISO string
  endAt: string | null; // null = currently active
  plannedEndAt?: string; // ISO string
  source: EntrySource;
  note?: string;
}

export interface DailyReview {
  date: string; // YYYY-MM-DD
  lifeDimensionIds: string[];
  smile: string;
  mood?: number; // 1-5
  completedAt: string;
}

export interface LifeDimension {
  id: string;
  name: string;
  nameZh: string;
  group: LifeGroup;
  focused: boolean;
  weeklyTargetCount: number;
  isCustom?: boolean;
}

export interface LearningPlan {
  id: string;
  name: string;
  type: LearningPlanType;
  subDimension: LearningSubDimension;
  status: LearningPlanStatus;
  defaultMinutes: number;
  description?: string;
  deadline?: string; // YYYY-MM-DD
  weeklyTargetMinutes?: number;
  metricName?: string;
  metricCurrent?: number;
  metricTarget?: number;
  weeklyFrequency?: number;
  minMinutes?: number;
  originPlanId?: string;
  lastUsedAt?: string;
}

export interface GoalStage {
  id: string;
  planId: string;
  order: number;
  name: string;
  status: StageStatus;
}

export interface Milestone {
  id: string;
  planId: string;
  title: string;
  doneAt?: string;
  metricValue?: number;
  link?: string;
}

export interface Adjustment {
  id: string;
  title: string;
  module: ModuleKey;
  checkType: AdjustmentCheckType;
  targetValue: string;
  cueWhen: string;
  actionThen: string;
  status: AdjustmentStatus;
  startDate: string; // YYYY-MM-DD
  stabilizedDate?: string;
  previousStepId?: string;
  planId?: string;
}

export interface AdjustmentCheck {
  id: string;
  adjustmentId: string;
  date: string; // YYYY-MM-DD
  done: boolean;
  auto: boolean;
}

export interface AutomaticitySurvey {
  id: string;
  adjustmentId: string;
  date: string; // YYYY-MM-DD
  q1: number;
  q2: number;
  q3: number;
  q4: number;
  average: number;
}

export interface WeeklyReview {
  id: string;
  weekStart: string; // YYYY-MM-DD (Monday)
  avgSleepHours: number;
  wakeTimeStdMinutes: number;
  avgWorkHours: number;
  totalWorkHours: number;
  totalLearnMinutes: number;
  avgLifeHours: number;
  lifeDimensionCounts: Record<string, number>;
  smileCount: number;
  chosenAdjustmentIds: string[];
  note?: string;
  completedAt: string;
}

export interface RoutineStoreState {
  settings: UserSettings;
  timeEntries: TimeEntry[];
  dailyReviews: DailyReview[];
  lifeDimensions: LifeDimension[];
  learningPlans: LearningPlan[];
  goalStages: GoalStage[];
  milestones: Milestone[];
  adjustments: Adjustment[];
  adjustmentChecks: AdjustmentCheck[];
  automaticitySurveys: AutomaticitySurvey[];
  weeklyReviews: WeeklyReview[];
}

export interface ModuleVisualMeta {
  key: ModuleKey;
  label: string;
  en: string;
  color: string;
  tint: string;
  text: string;
  border: string;
}

export const MODULE_META: Record<ModuleKey, ModuleVisualMeta> = {
  sleep: {
    key: 'sleep',
    label: '睡觉',
    en: 'Sleep',
    color: '#5B63E6',
    tint: '#EEF0FF',
    text: '#4249C4',
    border: '#D5D8FA',
  },
  work: {
    key: 'work',
    label: '工作',
    en: 'Work',
    color: '#475569',
    tint: '#F1F5F9',
    text: '#334155',
    border: '#CBD5E1',
  },
  learn: {
    key: 'learn',
    label: '学习',
    en: 'Learn',
    color: '#D9822B',
    tint: '#FDF3E7',
    text: '#9A5A16',
    border: '#F2D6B3',
  },
  life: {
    key: 'life',
    label: '生活',
    en: 'Life',
    color: '#1B996B',
    tint: '#EAF7F2',
    text: '#136F4D',
    border: '#BDE8D6',
  },
};

export const SUB_DIMENSION_LABELS: Record<LearningSubDimension, string> = {
  Career: '职业成长',
  LifeSkill: '生活能力',
  Output: '输出沉淀',
};

export const REVIEW_DAY_LABELS: Record<ReviewDay, string> = {
  sunday: '每周日',
  saturday: '每周六',
  monday: '每周一',
};

export const SRBAI_QUESTIONS: readonly string[] = [
  '我做这件事是自动的',
  '我做这件事时不需要刻意提醒自己',
  '我做这件事时几乎不用思考',
  '我还没意识到，就已经在做了',
];

export interface RecommendedOption {
  id: string;
  title: string;
  module: ModuleKey;
  checkType: AdjustmentCheckType;
  targetValue: string;
  defaultActionThen: string;
  reason: string;
  priority: number;
  planId?: string;
  previousStepId?: string;
}
