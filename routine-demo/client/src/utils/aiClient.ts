import type {
  AdjustmentCheckType,
  IdentityProfile,
  ModuleKey,
  RecommendedOption,
  RoutineStoreState,
  UserSettings,
} from '../types/routine';
import type { NewAdjustmentInput } from '../context/RoutineContext';
import type { WeeklyMetrics } from './routineEngine';
import { callRoutineAiProxy } from '../api/routine';

export interface AIProviderPreset {
  id: 'deepseek' | 'ark' | 'openai' | 'gemini' | 'custom';
  label: string;
  baseUrl: string;
  defaultModel: string;
  modelPlaceholder: string;
  hint: string;
}

export const AI_PROVIDER_PRESETS: readonly AIProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    modelPlaceholder: 'deepseek-chat',
    hint: 'OpenAI 兼容接口',
  },
  {
    id: 'ark',
    label: '豆包 · 火山方舟',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-1-6-250615',
    modelPlaceholder: 'ep-... 或模型名',
    hint: '填写接入点 ID（ep-...）或模型名',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    modelPlaceholder: 'gpt-4o-mini',
    hint: 'OpenAI 官方接口',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    modelPlaceholder: 'gemini-2.5-flash',
    hint: 'Gemini 兼容接口',
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrl: 'https://',
    defaultModel: '',
    modelPlaceholder: '输入模型名称',
    hint: '支持任意 OpenAI 兼容 HTTPS 接口',
  },
];

export interface AIConfig {
  providerId: AIProviderPreset['id'];
  baseUrl: string;
  model: string;
  apiKey: string;
}

const AI_CONFIG_STORAGE_KEY = 'routine_ai_config_v1';

export function loadAIConfig(): AIConfig {
  const fallback: AIConfig = {
    providerId: 'deepseek',
    baseUrl: AI_PROVIDER_PRESETS[0].baseUrl,
    model: AI_PROVIDER_PRESETS[0].defaultModel,
    apiKey: '',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AIConfig>;
    return {
      providerId: parsed.providerId ?? 'deepseek',
      baseUrl: parsed.baseUrl ?? fallback.baseUrl,
      model: parsed.model ?? fallback.model,
      apiKey: parsed.apiKey ?? '',
    };
  } catch {
    return fallback;
  }
}

export function saveAIConfig(cfg: AIConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export function isAIConfigured(cfg?: AIConfig): boolean {
  const c = cfg ?? loadAIConfig();
  return Boolean(
    c.baseUrl.trim().startsWith('https://') &&
      c.model.trim().length > 0 &&
      c.apiKey.trim().length > 0,
  );
}

export function getAIProviderLabel(cfg?: AIConfig): string {
  const c = cfg ?? loadAIConfig();
  const preset = AI_PROVIDER_PRESETS.find((p) => p.id === c.providerId);
  return preset?.label ?? '自定义';
}

export function extractJsonObject<T>(raw: string): T {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    const firstBracket = candidate.indexOf('[');
    const lastBracket = candidate.lastIndexOf(']');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      return JSON.parse(candidate.slice(firstBracket, lastBracket + 1)) as T;
    }
    throw new Error('AI 未返回有效 JSON 格式，请重试');
  }
}

function getConfiguredOrThrow(): AIConfig {
  const cfg = loadAIConfig();
  if (!isAIConfigured(cfg)) {
    throw new Error('请先配置 AI 模型与 API Key');
  }
  return cfg;
}

export async function testAIConnection(cfg: AIConfig): Promise<string> {
  const res = await callRoutineAiProxy({
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    messages: [
      {
        role: 'user',
        content: 'Reply with OK only.',
      },
    ],
    temperature: 0,
    maxTokens: 64,
  });
  return res.content;
}

export interface ParsedTimeLogItem {
  category: ModuleKey;
  startHHMM: string;
  endHHMM: string;
  crossMidnightStart?: boolean;
  note?: string;
}

const VALID_MODULES: readonly ModuleKey[] = ['sleep', 'work', 'learn', 'life'];

export async function parseNaturalLanguageLog(
  text: string,
  todayDate: string,
  currentHHMM: string,
): Promise<ParsedTimeLogItem[]> {
  const cfg = getConfiguredOrThrow();
  const res = await callRoutineAiProxy({
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    temperature: 0.1,
    maxTokens: 700,
    messages: [
      {
        role: 'system',
        content:
          '你是时间记录解析器。只返回 JSON，不要有任何多余解释。category 只能是 sleep | work | learn | life 之一。时间格式严格为 HH:mm（24小时制）。仅当 startHHMM > endHHMM（例如昨晚23:30睡到今天08:00）时设 crossMidnightStart 为 true；若“昨晚2点睡到11点”因 02:00 < 11:00 同属今日清晨，必须设 crossMidnightStart 为 false。',
      },
      {
        role: 'user',
        content: `今天日期：${todayDate}，当前时间：${currentHHMM}。
请把下面这句话拆解为今日的时间记录数组（按 {"entries": [{"category":"work","startHHMM":"10:00","endHHMM":"12:00","crossMidnightStart":false,"note":"开会"}]} 格式返回）：
「${text.trim()}」`,
      },
    ],
  });

  const parsed = extractJsonObject<{ entries?: unknown[] } | unknown[]>(
    res.content,
  );
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.entries)
      ? parsed.entries
      : [];

  const hhmmRe = /^\d{2}:\d{2}$/;
  const result: ParsedTimeLogItem[] = [];
  for (const item of rawList) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const cat = String(obj.category ?? '') as ModuleKey;
    const startHHMM = String(obj.startHHMM ?? '');
    const endHHMM = String(obj.endHHMM ?? '');
    if (!VALID_MODULES.includes(cat)) continue;
    if (!hhmmRe.test(startHHMM) || !hhmmRe.test(endHHMM)) continue;
    result.push({
      category: cat,
      startHHMM,
      endHHMM,
      crossMidnightStart: Boolean(obj.crossMidnightStart),
      note:
        typeof obj.note === 'string' && obj.note.trim()
          ? obj.note.trim().slice(0, 40)
          : undefined,
    });
  }

  if (result.length === 0) {
    throw new Error('没识别出明确的时间段，请写明大致时间，例如“10点到12点开会”');
  }
  return result;
}

export interface DanKoeGeneratedPlan {
  identity: IdentityProfile;
  starterAdjustment: NewAdjustmentInput;
}

export async function generateDanKoePlan(
  answers: {
    antiVisionRaw: string;
    visionRaw: string;
    bossRaw: string;
  },
  currentSettings: UserSettings,
): Promise<DanKoeGeneratedPlan> {
  const cfg = getConfiguredOrThrow();
  const res = await callRoutineAiProxy({
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    temperature: 0.6,
    maxTokens: 1200,
    messages: [
      {
        role: 'system',
        content:
          '你是结合 Dan Koe「1天重塑人生」协议（反愿景 Anti-Vision + 身份宣言 + 1个月Boss + 每日杠杆 + 白天清醒打断提问）与 8+8+8 循证微习惯导师。请只返回严格 JSON，文案克制、直击本质、避免空洞鸡汤。',
      },
      {
        role: 'user',
        content: `用户当前目标作息：起床 ${currentSettings.wakeTargetTime}、入睡 ${currentSettings.bedTargetTime}、工作 ${currentSettings.workTargetHours}h。
用户回答：
1. 维持现状5年最受不了的后果（反愿景）：${answers.antiVisionRaw}
2. 3年想成为的人与生活状态：${answers.visionRaw}
3. 这个月只想打倒的1个核心Boss：${answers.bossRaw}

请严格按以下 JSON 结构返回：
{
  "antiVision": "一句话警示（<=35字）",
  "vision3Year": "一句话3年愿景（<=40字）",
  "identityStatement": "我是……的人（<=24字）",
  "monthlyBoss": "本月1个具象核心Boss（<=20字）",
  "dailyLevers": ["每日杠杆1（<=18字）", "每日杠杆2", "每日杠杆3"],
  "interruptPrompts": ["白天锁屏推送清醒提问1（<=42字）", "提问2", "提问3", "提问4"],
  "starterAdjustment": {
    "title": "极简小步Routine标题（<=14字）",
    "module": "sleep | work | learn | life",
    "checkType": "wakeBefore | bedBefore | workEndBefore | learnMinutes | manual",
    "targetValue": "如 08:30 或 30 或 1",
    "cueWhen": "当……时（<=18字）",
    "actionThen": "立刻做……（<=20字）"
  }
}`,
      },
    ],
  });

  const data = extractJsonObject<Record<string, unknown>>(res.content);
  const strArr = (val: unknown, fallback: string[]): string[] =>
    Array.isArray(val)
      ? val
          .map((x) => String(x ?? '').trim())
          .filter(Boolean)
          .slice(0, 5)
      : fallback;

  const identity: IdentityProfile = {
    antiVision:
      String(data.antiVision ?? answers.antiVisionRaw).trim().slice(0, 80),
    vision3Year:
      String(data.vision3Year ?? answers.visionRaw).trim().slice(0, 100),
    identityStatement: String(
      data.identityStatement ?? '主动掌控自己节奏的人',
    )
      .trim()
      .slice(0, 50),
    monthlyBoss:
      String(data.monthlyBoss ?? answers.bossRaw).trim().slice(0, 50),
    dailyLevers: strArr(data.dailyLevers, [
      '固定起步时间并记下第一段状态',
      '每天留出 30 分钟不被打断的核心输出',
      '睡前 15 秒完成今日收尾',
    ]),
    interruptPrompts: strArr(data.interruptPrompts, [
      '此刻你在做的事，正在靠近你想成为的人，还是回到过去那个自己？',
      '如果今天只剩最后 2 小时，你还愿意继续刚才的动作吗？',
      '你是主动选择了这个状态，还是顺着惯性漂到了这里？',
    ]),
    updatedAt: new Date().toISOString(),
  };

  const rawAdj = (data.starterAdjustment ?? {}) as Record<string, unknown>;
  const mod = VALID_MODULES.includes(String(rawAdj.module) as ModuleKey)
    ? (String(rawAdj.module) as ModuleKey)
    : 'learn';
  const validChecks: readonly AdjustmentCheckType[] = [
    'wakeBefore',
    'bedBefore',
    'workEndBefore',
    'learnMinutes',
    'manual',
  ];
  const checkType = validChecks.includes(
    String(rawAdj.checkType) as AdjustmentCheckType,
  )
    ? (String(rawAdj.checkType) as AdjustmentCheckType)
    : 'manual';

  const starterAdjustment: NewAdjustmentInput = {
    title: String(rawAdj.title ?? '每天推进本月重点 30 分钟').trim().slice(0, 28),
    module: mod,
    checkType,
    targetValue: String(rawAdj.targetValue ?? '30').trim(),
    cueWhen: String(rawAdj.cueWhen ?? '每天最清醒的 30 分钟开始前').trim(),
    actionThen: String(rawAdj.actionThen ?? '只做与本月重点直接相关的一步').trim(),
  };

  return { identity, starterAdjustment };
}

export interface AIWeeklyAnalysisResult {
  summary: string;
  recommendations: RecommendedOption[];
}

export async function analyzeWeeklyWithAI(
  metrics: WeeklyMetrics,
  state: RoutineStoreState,
): Promise<AIWeeklyAnalysisResult> {
  const cfg = getConfiguredOrThrow();
  const practicing = state.adjustments
    .filter((a) => a.status === 'practicing')
    .map((a) => a.title);

  const res = await callRoutineAiProxy({
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    temperature: 0.4,
    maxTokens: 1000,
    messages: [
      {
        role: 'system',
        content:
          '你是 8+8+8 个人节律与行为设计教练。基于真实 7 天数据，给出温柔、零羞耻、可立刻落地的微调建议。只返回严格 JSON。',
      },
      {
        role: 'user',
        content: `用户目标：起床 ${state.settings.wakeTargetTime}，入睡 ${state.settings.bedTargetTime}，睡眠 ${state.settings.sleepTargetHours}h，工作 ${state.settings.workTargetHours}h。
近7天真实统计：
- 已记录天数：${metrics.recordedDays}/7
- 平均睡眠：${metrics.avgSleepHours}h，起床中位数：${metrics.medianWakeMinutes ?? '暂无'}（分钟），起床波动标准差：${metrics.wakeTimeStdMinutes}m
- 工作日均工作：${metrics.avgWorkHours}h（周总 ${metrics.totalWorkHours}h）
- 日均学习：${metrics.avgLearnMinutes}m（周总 ${metrics.totalLearnMinutes}m）
- 日均生活：${metrics.avgLifeHours}h
- 当前在练 Routine：${practicing.join('、') || '暂无'}
- Dan Koe 档案：${state.settings.identity ? `身份「${state.settings.identity.identityStatement}」，本月Boss「${state.settings.identity.monthlyBoss}」` : '未设置'}

请严格返回 JSON：
{
  "summary": "2句话以内的数据观察总结（直接说现象与下一小步，<=90字）",
  "recommendations": [
    {
      "title": "具体微调标题（<=14字）",
      "module": "sleep | work | learn | life",
      "checkType": "wakeBefore | bedBefore | workEndBefore | learnMinutes | manual",
      "targetValue": "目标值如 11:30 或 30 或 1",
      "defaultActionThen": "具体触发后的动作（<=20字）",
      "reason": "为什么建议这一步（<=36字）"
    }
  ]
}`,
      },
    ],
  });

  const data = extractJsonObject<{
    summary?: string;
    recommendations?: Array<Record<string, unknown>>;
  }>(res.content);

  const validChecks: readonly AdjustmentCheckType[] = [
    'wakeBefore',
    'bedBefore',
    'workEndBefore',
    'learnMinutes',
    'manual',
  ];

  const recs: RecommendedOption[] = (data.recommendations ?? [])
    .slice(0, 2)
    .map((item, idx) => {
      const mod = VALID_MODULES.includes(String(item.module) as ModuleKey)
        ? (String(item.module) as ModuleKey)
        : 'sleep';
      const checkType = validChecks.includes(
        String(item.checkType) as AdjustmentCheckType,
      )
        ? (String(item.checkType) as AdjustmentCheckType)
        : 'manual';
      return {
        id: `ai_rec_${Date.now()}_${idx}`,
        title: String(item.title ?? '稳住今日小步').trim().slice(0, 28),
        module: mod,
        checkType,
        targetValue: String(item.targetValue ?? '1').trim(),
        defaultActionThen: String(
          item.defaultActionThen ?? '花 2 分钟启动这一步',
        ).trim(),
        reason: String(item.reason ?? '根据近 7 天节律自动诊断建议').trim(),
        priority: 100 - idx,
      };
    });

  return {
    summary: String(data.summary ?? '已完成近 7 天节律分析，建议先稳住最核心的 1 项。').trim(),
    recommendations: recs,
  };
}
