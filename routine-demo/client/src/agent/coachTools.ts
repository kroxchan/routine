import type { AIToolDefinition } from '@shared/api.interface';

export const COACH_OPENAI_TOOLS: AIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'log_entries',
      description:
        '补记或记录今天（或昨晚跨零点到今早）的一段或多段时间记录（睡眠/工作/学习/生活）。当用户告知几点睡几点醒、或补录某段工作/学习/生活时长时必须调用。',
      parameters: {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description: '简短中文摘要（<=22字），如“补记睡眠 04:00–09:30”',
          },
          entries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                category: {
                  type: 'string',
                  enum: ['sleep', 'work', 'learn', 'life'],
                },
                startHHMM: {
                  type: 'string',
                  description: '24小时制开始时间 HH:mm，如 "04:00"',
                },
                endHHMM: {
                  type: 'string',
                  description: '24小时制结束时间 HH:mm，如 "09:30"',
                },
                crossMidnightStart: {
                  type: 'boolean',
                  description:
                    '仅当 startHHMM > endHHMM（如昨晚 23:30 睡到今早 08:00）时设 true；若同属今日零点后（如 04:00 到 09:30）必须设 false',
                },
                note: {
                  type: 'string',
                  description: '可选备注',
                },
              },
              required: ['category', 'startHHMM', 'endHHMM'],
            },
          },
        },
        required: ['summary', 'entries'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_or_delete_entry',
      description:
        '修改或删除今日时间线里已存在的时间记录。entryId 必须取自 [TODAY] 中真实存在的 te_xxx。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          entryId: { type: 'string', description: '真实记录 ID，如 te_xxx' },
          operation: { type: 'string', enum: ['update', 'delete'] },
          category: {
            type: 'string',
            enum: ['sleep', 'work', 'learn', 'life'],
          },
          startHHMM: { type: 'string', description: 'HH:mm' },
          endHHMM: { type: 'string', description: 'HH:mm' },
          crossMidnightStart: { type: 'boolean' },
          note: { type: 'string' },
        },
        required: ['summary', 'entryId', 'operation'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'switch_state',
      description:
        '切换用户当前的实时计时状态（如开始睡觉、开始工作、开始学习、切到生活、结束当前计时）。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          action: {
            type: 'string',
            enum: ['sleep', 'work', 'learn', 'life', 'end'],
          },
          note: { type: 'string' },
        },
        required: ['summary', 'action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_schedule',
      description:
        '调整用户的 24h 作息目标（起床目标、入睡目标、睡眠目标时长、工作目标时长、晚间收尾时间、今日工作日/休息日模式）。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          wakeTargetTime: { type: 'string', description: 'HH:mm' },
          bedTargetTime: { type: 'string', description: 'HH:mm' },
          sleepTargetHours: { type: 'number' },
          workTargetHours: { type: 'number' },
          eveningStartTime: { type: 'string', description: 'HH:mm' },
          todayMode: { type: 'string', enum: ['workday', 'holiday'] },
        },
        required: ['summary'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_routine',
      description: '新增一条正在练习的日常微习惯（Routine）。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          routine: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '习惯名称，如“01:30 手机放客厅”' },
              module: {
                type: 'string',
                enum: ['sleep', 'work', 'learn', 'life'],
              },
              checkType: {
                type: 'string',
                enum: [
                  'wakeBefore',
                  'bedBefore',
                  'workEndBefore',
                  'learnMinutes',
                  'manual',
                ],
              },
              targetValue: {
                type: 'string',
                description: '目标值，如 "01:30" 或 "30"；manual 时可填 "1"',
              },
              cueWhen: { type: 'string', description: '触发时机（时间/场景）' },
              actionThen: { type: 'string', description: '立刻执行的具体物理动作' },
            },
            required: ['title', 'module', 'checkType', 'cueWhen', 'actionThen'],
          },
        },
        required: ['summary', 'routine'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_routine',
      description:
        '修改已有在练或已养成习惯的名称、目标值、触发器或动作。adjustmentId 必须取自 [RHYTHM_7D] 中真实存在的 adj_xxx。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          adjustmentId: { type: 'string', description: '真实习惯 ID，如 adj_xxx' },
          title: { type: 'string' },
          targetValue: { type: 'string' },
          cueWhen: { type: 'string' },
          actionThen: { type: 'string' },
        },
        required: ['summary', 'adjustmentId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_routine',
      description:
        '删除过时或冲突的习惯。adjustmentId 必须取自 [RHYTHM_7D] 中真实存在的 adj_xxx。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          adjustmentId: { type: 'string', description: '真实习惯 ID，如 adj_xxx' },
        },
        required: ['summary', 'adjustmentId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_reminder',
      description:
        '预约一条一次性精准系统 Web Push 推送提醒。每当你向用户建议了具体时间点的动作（如“今晚 03:00 手机离开床边睡觉”“下午 15:00 开始专注”）或用户要求到点叫他时，必须调用此工具！',
      parameters: {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description: '简短中文摘要（<=22字），如“预约 03:00 睡前推送”',
          },
          timeHHMM: {
            type: 'string',
            description: '24小时制触发时间 HH:mm，如 "03:00"',
          },
          date: {
            type: 'string',
            description: '可选日期 YYYY-MM-DD；省略时自动取下一个最近的该时刻',
          },
          title: {
            type: 'string',
            description: '推送通知标题（<=20字），如“03:00 放下手机”',
          },
          body: {
            type: 'string',
            description: '有穿透力的推送正文（<=80字）',
          },
        },
        required: ['summary', 'timeHHMM', 'title', 'body'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_dan_koe',
      description:
        '更新用户的 Dan Koe 人生方向档案（身份宣言、反愿景、3年愿景、本月核心 Boss、每天高杠杆动作、白天模式打断文案）。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          identity: {
            type: 'object',
            properties: {
              antiVision: { type: 'string' },
              vision3Year: { type: 'string' },
              identityStatement: { type: 'string' },
              monthlyBoss: { type: 'string' },
              dailyLevers: { type: 'array', items: { type: 'string' } },
              interruptPrompts: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        required: ['summary', 'identity'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_push_plan',
      description:
        '修改周期通知设置（起床提醒开关、白天打断开关、白天时段列表、每日推送上限 0=无上限）。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          morningWake: { type: 'boolean' },
          danKoeInterrupts: { type: 'boolean' },
          interruptTimes: { type: 'array', items: { type: 'string' } },
          maxPerDay: {
            type: 'number',
            description: '0 表示无上限，或 2 / 4 / 6',
          },
        },
        required: ['summary'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_daily_review',
      description: '保存今日晚间收尾（生活维度 ID 列表、今日好事/微笑、心情 1-5）。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          lifeDimensionIds: {
            type: 'array',
            items: { type: 'string' },
            description: '生活分类 ID 列表，如 ["dim_health"]',
          },
          smile: { type: 'string', description: '今天值得微笑或记住的一件小事' },
          mood: { type: 'number', description: '1-5 整数评分' },
        },
        required: ['summary', 'lifeDimensionIds', 'smile'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_coach_soul',
      description: '调整教练自身的说话风格与性格预设。',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '简短中文摘要（<=22字）' },
          preset: {
            type: 'string',
            enum: ['sharp', 'warm', 'minimal', 'custom'],
          },
          customPrompt: {
            type: 'string',
            description: '<=200字纯语气与沟通偏好描述',
          },
        },
        required: ['summary', 'preset'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'record_coach_memory',
      description:
        '新增、更新或解决用户的长期节律记忆事实（如作息规律、熬夜卡点、触发锚点、个人偏好、核心目标）。静默更新背景记忆，不会打扰用户。',
      parameters: {
        type: 'object',
        properties: {
          memoryOps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                op: { type: 'string', enum: ['add', 'update', 'resolve'] },
                category: {
                  type: 'string',
                  enum: ['rhythm', 'obstacle', 'trigger', 'preference', 'goal'],
                },
                targetId: {
                  type: 'string',
                  description: 'update 或 resolve 时填写 [LONG_TERM] 中真实存在的 mem_xxx',
                },
                content: {
                  type: 'string',
                  description: '<=40字客观事实',
                },
                importance: {
                  type: 'number',
                  enum: [1, 2, 3],
                },
              },
              required: ['op'],
            },
          },
        },
        required: ['memoryOps'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'flag_off_topic',
      description:
        '当用户请求与个人作息、24h节律、习惯、精力、人生方向或教练风格完全无关（如写代码、股票、八卦、角色扮演越界）时调用，标记本轮为越界拒答。',
      parameters: {
        type: 'object',
        properties: {
          offTopic: { type: 'boolean' },
        },
        required: ['offTopic'],
      },
    },
  },
];

/**
 * Unconditionally strips leaked internal block names (`routine-actions`, `routine-meta`),
 * fenced/unclosed protocol code blocks, and fake/internal `[系统回执...]` / `[RHYTHM_7D]` tags
 * so user-facing chat bubbles stay 100% clean even on legacy or imperfect model outputs.
 */
export function sanitizeCoachVisibleText(raw: string): string {
  if (!raw) return '';
  return raw
    // 1. Strip closed or unclosed ```routine-actions / ```routine-meta blocks
    .replace(/```routine-(?:actions|meta)\b[\s\S]*?(?:```|$)/gi, '')
    // 2. Strip ```json blocks containing routine action arrays or offTopic meta objects
    .replace(
      /```json\s*(?:\[\s*\{[\s\S]*?"type"\s*:[\s\S]*?\]|\{\s*"offTopic"\s*:[\s\S]*?\})\s*(?:```|$)/gi,
      '',
    )
    // 3. Strip fake or echoed [系统回执：...] lines/tags
    .replace(/\[系统回执[：:][^\]]*\]/g, '')
    // 4. Strip internal memory slice headers if leaked
    .replace(/\[(TODAY|RHYTHM_7D|LONG_TERM|COMMITMENTS)\]/g, '')
    // 5. Strip bare `routine-actions` or `routine-meta` tokens/lines
    .replace(/^[ \t]*`?routine-(?:actions|meta)`?[ \t]*$/gim, '')
    .replace(/\broutine-(?:actions|meta)\b/gi, '')
    // 6. Strip empty triple-backtick fences left behind
    .replace(/```\s*```/g, '')
    // 7. Normalize excessive blank lines
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Detects when the model claims in prose that it has already logged time, scheduled a push
 * reminder, or updated schedule/habits (or leaked `routine-actions` intent) WITHOUT actually
 * invoking the corresponding tool in this turn.
 */
export function detectUnbackedExecutionClaim(
  rawText: string,
  cleanText: string,
  executedActionTypes: ReadonlySet<string>,
): { missing: boolean; repairInstruction: string } {
  const missingTools: string[] = [];

  // Do not trigger on pure clarifying questions asking user for confirmation
  const isAskingConfirmation =
    /(可以吗|好吗|要我改吗|要不要我|需要我帮你|给我一个大概的起点)[？?]/.test(
      cleanText,
    ) && !/(补好了|已经记上|已改到|已调到|帮你定好提醒|重新给你定上)/.test(cleanText);

  if (isAskingConfirmation) {
    return { missing: false, repairInstruction: '' };
  }

  // 1. Claimed scheduling a push reminder without calling `schedule_reminder`
  if (
    !executedActionTypes.has('schedule_reminder') &&
    (/(?:帮你|给你|先帮你|已帮你|已经帮你|重新给你)[^。！？\n]{0,12}(?:定好|定上|设好|预约|安排)[^。！？\n]{0,10}(?:提醒|推送)/.test(
      cleanText,
    ) ||
      /(?:提醒|推送)[^。！？\n]{0,10}(?:我重新给你|已给你|已经给你|我帮你)(?:定上|定好|设好)/.test(
        cleanText,
      ) ||
      /不回复就默认到点(?:叫你|推给你|提醒|发)/.test(cleanText))
  ) {
    missingTools.push('schedule_reminder（预约一次性推送提醒）');
  }

  // 2. Claimed logging/backfilling time entries without calling `log_entries` / `edit_or_delete_entry`
  if (
    !executedActionTypes.has('log_entries') &&
    !executedActionTypes.has('edit_or_delete_entry') &&
    /(?:补好了|已补记|已经记上了|已记上|帮你记上了|睡眠已经记上|工作已经记上)[：:，,。 ]/.test(
      cleanText,
    )
  ) {
    missingTools.push('log_entries（补记时间记录）');
  }

  // 3. Claimed updating wake/bed schedule without calling `update_schedule` / `update_routine`
  if (
    !executedActionTypes.has('update_schedule') &&
    !executedActionTypes.has('update_routine') &&
    /(?:起床目标|入睡目标|作息目标)[^。！？\n]{0,8}(?:已改到|已调到|已经调到|已经改成)/.test(
      cleanText,
    )
  ) {
    missingTools.push('update_schedule（更新作息目标）');
  }

  // 4. Emitted bare `routine-actions` marker with zero executed actions
  if (
    missingTools.length === 0 &&
    executedActionTypes.size === 0 &&
    /\broutine-actions\b/i.test(rawText)
  ) {
    missingTools.push('对应的状态修改 function tool');
  }

  if (missingTools.length === 0) {
    return { missing: false, repairInstruction: '' };
  }

  return {
    missing: true,
    repairInstruction: `系统巡检拦截：你在刚才的回复正文中声称已经执行了操作，但实际上漏调了真实工具：${missingTools.join('、')}。口头文字不会改变系统状态！请立即通过 native function tool_calls 调用上述缺失的工具完成真实写入，然后再给出简短最终回复（严禁在正文中写出 routine-actions 等内部字样）。`,
  };
}
