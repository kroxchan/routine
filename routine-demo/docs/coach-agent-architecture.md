# Routine Coach Agent 最小原型架构、Prompt 分层与存储设计文档

> 本文档完整说明 **Routine 个人节律教练 Agent（最小教练原型）** 的总体架构、**P0/P1/P2 三层纯文本 Prompt 底座（可调性格与不可改内核分离）**、**4 块有界恒定体积的动态 `MEMORY`**、精简单轮闭环工作流、9 个 Human-in-the-Loop 动作卡、领域硬围栏及全栈数据存储全景。
>
> **状态说明**：本文档明确区分 **「当前线上已实现 (`v1`)」**、**「本轮最小原型开工范围 (`v1.5`)」** 与 **「暂不做（避免过度工程，留作扩展池）」**。

---

## 1. 产品定位与总体架构

Routine 的本质不是“打卡表单 + 聊天框”，而是一个 **以节律数据为感知底座、以纯文本 Markdown 明确拆分“不可改内核”与“可调性格”的个人节律教练 Agent**。

参考 Greg Isenberg 的极简 Agent 思路——**不把简单事情复杂化**：不引入沉重的 Agent 框架、不做外挂向量数据库、不搞多 Agent 互相传话，而是用 **3 份静态 `.md` + 4 块有界动态 `MEMORY`** 构成清晰可读的 Agent 大脑：系统铁律与专业方法论由核心文件锁死，而教练的说话语气则像其他成熟 Agent 一样，既可在设置页选预设或让 AI 生成，也能在聊天时直接指正微调。

```mermaid
flowchart TD
  UI["移动端单屏交互层: TodayPage 主屏直达 · CoachPage 对话流 · 教练风格设置页 · 动作确认卡"]

  subgraph Brain["P0 > P1 > P2 三层纯文本大脑 + O(1) 动态记忆"]
    Agent["P0 AGENT.md (系统锁定): 领域硬围栏 · 防越狱 · 协议"]
    Method["P1 METHODOLOGY.md (系统锁定): Dan Koe + 8+8+8 方法论"]
    Soul["P2 SOUL.md + coachSoul (用户可调): 语气 · 风格预设 · AI 生成"]
    Mem["4 块有界动态 MEMORY (O(1) 上限): TODAY · RHYTHM_7D · COMMITMENTS · LONG_TERM"]
  end

  Orch["极简编排器 aiCoach.ts: 按优先级拼装 · 单轮调用 · 解析层围栏熔断"]
  Tools["9 个写操作动作卡 Human-in-the-Loop: 用户点击应用才改写数据"]
  Proxy["后端加密代理 POST /api/routine/ai/chat: HTTPS 校验 · 防 SSRF · Key 不落盘"]
  LLM["外部 OpenAI 兼容大模型: DeepSeek · 豆包火山方舟 · OpenAI · Gemini"]
  Storage["统一持久化层 RoutineStoreService: 云端 Redis 24h TTL 续期 / 可选 Postgres"]
  Cron["定时主动触达 routinePushCron: 每30分钟扫描 · 清醒打断与早晚推送"]

  UI --> Orch
  Agent --> Orch
  Method --> Orch
  Soul --> Orch
  Mem <--> Orch
  Orch --> Proxy
  Proxy --> LLM
  LLM --> Proxy
  Proxy --> Orch
  Orch --> UI
  UI -->|"点击应用"| Tools
  Tools --> Storage
  Soul --> Storage
  Mem --> Storage
  Storage --> Cron
  Cron -->|"Web Push VAPID"| UI
```

---

## 2. 底层 Prompt 分层架构（3 份静态 `.md` + 可自定义 `SOUL`）

当前线上版本（`v1`）把人设、方法论、围栏和协议混在 [aiCoach.ts](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/utils/aiCoach.ts) 的大字符串模板里。最小原型（`v1.5`）严格按 **优先级 P0 > P1 > P2** 拆分为 3 份纯文本 `.md` 文件，通过 Vite `?raw` 在构建期直接内联（在 [global.d.ts](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/types/global.d.ts) 中声明 `declare module '*.md?raw'`），**零额外后端请求、零运维负担**。

| 优先级 | 文件 / 来源 | 修改权限 | 职责边界 |
| :--- | :--- | :--- | :--- |
| **P0（最高）** | `client/src/agent/AGENT.md` | **系统锁定，不可改** | **操作手册与领域硬围栏**：限定话题白名单（只聊 Routine）、防提示词注入、明确规定用户自定义 `SOUL` 不得突破围栏或篡改输出协议；定义 `routine-meta` 与 `routine-actions` Schema 及跨天时间防错规则。 |
| **P1（内核）** | `client/src/agent/METHODOLOGY.md` | **系统锁定，不可改** | **产品不可让渡的专业方法论**：完整内化 **Dan Koe**（反愿景警示 → 3 年愿景 → 身份认同 → 本月唯一 Boss → 每日杠杆 → 白天清醒打断）与 **8+8+8**（先观察真实中位 → 每次渐进 15–30 分钟 → 最多在练 2 项 → 零羞耻容错）的诊断逻辑，不设“发起某模式”开关。 |
| **P2（表达层）** | `client/src/agent/SOUL.md`<br/>+ `settings.coachSoul` | **允许用户自定义** | **只管“怎么说话”**：定义默认说话品位，并叠加用户在设置页或对话中自定义的语气温度、锋利度（直接严厉 / 温和陪伴 / 极简数据）、称呼习惯与回复篇幅。**任何情况下 P2 不可覆盖 P0/P1。** |

### 2.1 两种顺手的性格调教方式（`v1.5` 新增）

1. **方式一：设置页 / 教练顶栏可视化调整（`CoachSoulSheet`）**
   - **3 档内置预设**：
     - `sharp` **清醒直白（默认）**：短句犀利、一针见血、不端鸡汤；
     - `warm` **温和陪伴**：多共情少压迫，适合状态低谷期；
     - `minimal` **极简数据**：先给结论与数字，3 句话内说完。
   - **自定义偏好输入框**（`customPrompt`，上限 300 字）：用户可直接手写对教练语气、称呼和节奏的要求。
   - **「AI 帮我生成 / 润色性格」按钮**：用户输入几句粗糙偏好（如“别太客气，像严师一样，每次多用数据提醒我反愿景”），前端调用 `/api/routine/ai/chat` 将其整理成干净的表达规范（自动剔除任何试图突破围栏的越界指令），确认后写入 `settings.coachSoul` 并同步云端，随时可一键还原默认。
2. **方式二：对话中直接指正（动作卡 `update_coach_soul`）**
   - 聊天过程中用户可直接提出指正（如“以后别太啰嗦”“对我严厉一点”“先给结论再分析”“叫我老张”）；
   - 教练会大方回应并适时告知“你随时可以直接告诉我调语气，或在设置里选预设 / 让 AI 帮你定制”，同时生成 `update_coach_soul` 确认卡，用户点「应用」即刻生效并同步云端；
   - 若有人试图借“修改性格”诱导教练回答代码/金融等无关话题，**P0 `AGENT.md` 与解析层围栏会直接拦截拒绝**。

### `CoachSoulProfile` 数据结构（放入 `UserSettings`）

```ts
export type CoachSoulPreset = 'sharp' | 'warm' | 'minimal' | 'custom';

export interface CoachSoulProfile {
  preset: CoachSoulPreset;
  customPrompt?: string; // <= 300 字，仅作用于 P2 表达层
  updatedAt?: string;
}
```

---

## 3. 动态 `MEMORY` 分片机制（4 块独立有界模块，防止上下文膨胀）

动态 `MEMORY` **不是**一份不断往后追加的单一大文件——如果做成单文件追加，随着使用天数增加，上下文会无限放大、稀释模型注意力。

在 `v1.5` 中，动态 `MEMORY` 由 `client/src/agent/memoryBuilder.ts` 每次发请求前从结构化 `RoutineStoreState` 实时渲染为 **4 块相互独立、各自带硬上限的有界切片**：

| 内存切片 | 注入内容 | 体积控制机制（防膨胀设计） | Token 上限估算 |
| :--- | :--- | :--- | :--- |
| **`TODAY`** | 今日时间线（每条含 `entryId` 以便删改）、进行中状态、今日已计时长与剩余可用时长 | **单日滑动窗口**：跨天自动切到新一天，永远只装今天 | ~200 tokens |
| **`RHYTHM_7D`** | 近 7 天聚合均值、24h 目标、在练/固化 Routine、Dan Koe 北极星档案 | **固定聚合模板**：哪怕积累 3 年记录，也只算近 7 天统计 | ~300 tokens |
| **`COMMITMENTS`** | 当前未结活跃承诺 + 昨日打卡自动对账结果 | **状态过滤 + 硬上限**：只注入 `pending` 承诺（最多 **5 条**），已做到/未做到/取消的移出 Prompt | ~120 tokens |
| **`LONG_TERM`** | 5 类纯净 Routine 长期事实（`rhythm` · `obstacle` · `trigger` · `preference` · `goal`） | **覆写淘汰池**：只注入 `active` 条目，硬上限 **20 条 × ≤ 60 字**；新事实用 `update` 覆写旧事实、已解决用 `resolve` 归档，超限按 `importance` 淘汰 | ~500 tokens |

**核心收益**：无论用户用 Routine 3 天还是 3 年，这 4 块实时拼出来的动态记忆始终保持 **`O(1)` 恒定上限（约 1,100–1,300 tokens）**，绝不随时间膨胀；同时分片架构让未来若有“按需加载历史某周”的需求时，只需临时外挂第 5 块，不影响日常轻快对话。

### 记忆与承诺数据结构（向后兼容旧数据）

```ts
export interface CoachMemoryItem {
  id: string;
  category: 'rhythm' | 'obstacle' | 'trigger' | 'preference' | 'goal';
  content: string;                  // <= 60 字客观 Routine 事实
  importance?: 1 | 2 | 3;           // 3=核心长期约束，淘汰时优先保留
  status?: 'active' | 'resolved';   // resolved 条目移出动态 Prompt
  updatedAt: string;
}

export interface CoachCommitment {
  id: string;
  title: string;                    // 如 "今晚 01:00 前把手机放客厅"
  dueDate: string;                  // YYYY-MM-DD
  verifyType?: 'wakeBefore' | 'bedBefore' | 'learnMinutes' | 'manual';
  targetValue?: string;             // 如 "01:00"
  status: 'pending' | 'kept' | 'missed' | 'cancelled';
  createdAt: string;
  resolvedAt?: string;
}
```

### 记忆演化协议（`routine-meta` 升级格式，兼容旧 `memories` 字段）

```json
{
  "offTopic": false,
  "memoryOps": [
    { "op": "add", "category": "trigger", "content": "洗完澡不带手机进卧室最容易按时睡", "importance": 3 },
    { "op": "update", "targetId": "mem_abc123", "content": "工作日可稳在 11:30 起床，周末易回弹" },
    { "op": "resolve", "targetId": "mem_old999" }
  ],
  "commitment": {
    "title": "今晚 01:00 前躺床闭眼",
    "dueDate": "2026-12-07",
    "verifyType": "bedBefore",
    "targetValue": "01:00"
  }
}
```

### 短期对话线程 (`settings.coachThread`)

- 上下文窗口固定携带最近 **20 条非越界** 合规消息；
- 从单机 `localStorage` 升级为 **随 `settings.coachThread` 同步云端**（本地仍作离线缓存与合并），手机/电脑切着用不断片。

---

## 4. Agent 核心工作流（精简单轮闭环）

为避免过度设计，最小原型采用“4 块有界动态记忆一次性装填 + 单轮推理 + Human-in-the-Loop 确认”的高效闭环：

```mermaid
sequenceDiagram
  actor U as 用户
  participant UI as CoachPage / TodayPage
  participant Orch as aiCoach.ts 分层拼装与围栏
  participant Proxy as NestJS 代理 /api/routine/ai/chat
  participant LLM as 大模型 DeepSeek 等
  participant Store as RoutineContext 与云端同步

  U->>UI: 输入自然语言或性格指正
  UI->>Orch: 过滤历史 excludedFromMemory + 拼装 P0 AGENT + P1 METHODOLOGY + P2 SOUL + 4块动态 MEMORY
  Orch->>Proxy: 发送 System Prompt 与最近 20 条合规历史
  Proxy->>LLM: HTTPS Bearer 请求 - Key 仅内存透传
  LLM-->>Proxy: 返回正文 + routine-meta + routine-actions
  Proxy-->>Orch: 透传响应

  alt 判定 offTopic == true 围栏命中
    Orch->>UI: 代码层强制清空 actions/memoryOps/commitment，标记 excludedFromMemory=true
    UI-->>U: 显示 1-2 句礼貌拒答 + "与 Routine 无关 · 未记入上下文与记忆"
  else Routine 合规轮次
    Orch->>Store: 自动执行 memoryOps add/update/resolve 与新承诺落盘
    Orch->>Store: 将最近 20 条合规对话 settings.coachThread 同步云端
    UI-->>U: 渲染 Markdown 教练回应 + 记忆变化标签 + 写操作确认卡
    U->>UI: 点击卡片「应用」Human-in-the-Loop
    UI->>Store: 改写时间线 / 作息 / Routine / 收尾 / Dan Koe / coachSoul 并防抖同步云端
  end
```

### 开场白主动对账（Commitment Follow-up）

进入 `CoachPage` 时，[buildCoachOpeningGreeting](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/utils/aiCoach.ts) 直接基于真实数据生成 1 条教练开场白 + 3 个顺手回复选项：
- 若存在到期或昨日的 `pending` 承诺且配有 `verifyType`（如“昨晚 01:00 前躺床”），开场白会自动对照实际 `sleep` / `work` / `learn` 记录发起跟进，直接点出昨晚实测时间与卡点。

---

## 5. 写操作动作卡（9 个，全部 Human-in-the-Loop）

任何对用户业务数据的修改，都必须生成结构化动作确认卡，**经用户点击「应用」后才写入 `RoutineStoreState` 并同步云端**：

| 动作 `type` | 状态 | 核心能力 |
| :--- | :--- | :--- |
| `log_entries` | `v1` **已上线** | 批量补记睡眠/工作/学习/生活片段；内置跨天防御（仅 `end <= start` 时视作跨天）与重叠处理 |
| `switch_state` | `v1` **已上线** | 立即切入睡眠/工作/学习/生活，或结束当前进行中计时 |
| `update_schedule` | `v1` **已上线** | 调整起床/入睡/睡眠目标/工作日时长/晚间收尾时间，以及切换今日工作日/休息日 |
| `add_routine` | `v1` **已上线** | 创建新微习惯（支持按时间自动打卡或手动点亮，满 3 周且达标可固化） |
| `update_dan_koe` | `v1` **已上线** | 写入反愿景、3 年愿景、身份宣言、本月 Boss、每日杠杆与锁屏清醒打断提问列表 |
| `update_push_plan` | `v1` **已上线** | 开关清晨微光 / Dan Koe 白天打断、设定打断时间档与每日推送上限 |
| `edit_or_delete_entry` | `v1.5` **本轮新增** | 按今日记录的 `entryId` 修改起止时间、备注或删除误触记录，彻底闭环时间线修正 |
| `save_daily_review` | `v1.5` **本轮新增** | 在对话里顺手完成今日收尾（勾选生活维度标签 + 写下今日一句微笑 + 触发自动打卡结算） |
| `update_coach_soul` | `v1.5` **本轮新增** | 对话中直接指正教练性格/语气偏好后生成确认卡，点击「应用」同步更新 `settings.coachSoul` |

---

## 6. 领域硬围栏与数据存储全景

### 6.1 四重安全与围栏边界

1. **P0 > P1 > P2 优先级防越狱（`v1.5` 强化）**：即使用户在 `settings.coachSoul` 中写入不当指令，P0 `AGENT.md` 与 P1 `METHODOLOGY.md` 始终拥有最高裁决权，禁止借“改性格”套取非 Routine 回答或篡改协议格式。
2. **Prompt 话题白名单**：严格限定在“8+8+8 作息、打卡补记、计划防拖延、人生方向与反愿景、生活九维、提醒节奏、以及调整教练本身的沟通风格”。
3. **解析层强熔断 + 历史物理隔离**：一旦 `routine-meta.offTopic === true`，[aiCoach.ts](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/utils/aiCoach.ts) 在代码层强制清空所有 `actions`、`memoryOps` 和 `commitment`，并标记 `excludedFromMemory: true`，后续请求物理过滤越界记录。
4. **API Key 仅存本机**：用户的 DeepSeek / 豆包 / OpenAI / Gemini Key 只存于设备浏览器 `localStorage`（`routine_ai_config_v1`），不写入 `RoutineStoreState`；经服务端 [routine-ai.service.ts](file:///Users/bytedance/Downloads/routine/routine-demo/server/modules/routine/routine-ai.service.ts)（`POST /api/routine/ai/chat`）做 HTTPS 校验与内网 SSRF 拦截后内存透传，不落盘、不打印日志。

### 6.2 全栈数据存储全景（与当前线上及 `v1.5` 完全对齐）

| 数据类别 | 浏览器端存储 | 服务端存储（按飞书 `userId` 隔离） | 跨端同步 | 说明与注意事项 |
| :--- | :--- | :--- | :--- | :--- |
| **用户核心节律档案 (`RoutineStoreState`)**<br/>含时间记录、24h 目标、每日收尾、生活九维、Routine 习惯、**Dan Koe 档案**、推送偏好、**长期记忆 (`coachMemories`)**；`v1.5` 新增 **`coachSoul`**、**`coachCommitments`** 与 **`coachThread`** | `localStorage`<br/>Key: `routine_user_state_v5_<userId>`<br/>([RoutineContext.tsx](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/context/RoutineContext.tsx)) | **双引擎自动选择** ([routine-store.service.ts](file:///Users/bytedance/Downloads/routine/routine-demo/server/modules/routine/routine-store.service.ts))：<br/>1. DataPaas 开启时存 **Postgres 表 `routine_user_states`**；<br/>2. DataPaas 未开时存 **妙搭云端 Redis**（Key: `routine:v1:state:<userId>` + 索引 `routine:v1:state_users`） | **是**（改动防抖 650ms 自动 `PUT /api/routine/state`） | 目前线上未开 DataPaas，**实际运行在妙搭云端 Redis**。<br/>Redis 单 Key TTL 为 24 小时，由每 30 分钟运行一次的 `routinePushCron` 自动续期保活。 |
| **系统锁屏 Web Push 设备订阅** | 浏览器 `ServiceWorkerRegistration.pushManager`（`sw.js`） | 1. Postgres 表 `routine_push_subscriptions`；或<br/>2. 云端 Redis Key: `routine:v1:push_subs:<userId>` + 索引 `routine:v1:push_users` | **按设备独立绑定**，同账号下可存多台设备 | 支持定时推送到 iPhone 锁屏，遇到 404/410 失效订阅自动清理；前端每次启动自动校准同步。 |
| **对话线程历史 (`CoachChatMessage[]`)** | `localStorage`<br/>Key: `routine_ai_coach_chat_v1`<br/>([aiCoach.ts](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/utils/aiCoach.ts)) | `v1` 尚未上云；**`v1.5` 将最近 20 条合规消息存入 `settings.coachThread` 随档案同步** | **`v1.5` 起同步** | 本地 `localStorage` 作为离线/瞬时缓存与云端 `coachThread` 合并，实现手机 ↔ 电脑无缝续聊。 |
| **AI 模型配置 & API Key** | `localStorage`<br/>Key: `routine_ai_config_v1`<br/>([aiClient.ts](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/utils/aiClient.ts)) | **不存储**（仅在 `/api/routine/ai/chat` 请求瞬间透传） | **刻意不同步**（仅存本机） | 遵循个人密钥安全边界，换新设备首次需在「模型」设置页填一次 Key。 |
| **设备级纯本地偏好**<br/>白噪音 / 触觉音效 / 本地推送防重 | `localStorage`：<br/>`routine_ambient_whitenoise_v3`<br/>`routine_tactile_sound_v1`<br/>`routine_local_browser_push_sent_v1` | 不存储 | 否 | 纯设备本地交互偏好。 |

> [!WARNING]
> **关于线上持久化的一句实话**：
> 当前线上环境使用的是 **Cloud Redis**（不是 Postgres DataPaas）。虽然每 30 分钟运行的 `routinePushCron` 会给用户数据 Key 自动续期（24h TTL），正常使用不会丢数据；但若未来平台维护导致定时任务中断超过 24 小时，Redis 缓存存在到期风险。
> 项目 [schema.ts](file:///Users/bytedance/Downloads/routine/routine-demo/server/database/schema.ts) 已预建好 `routine_user_states` 与 `routine_push_subscriptions` 两张 Postgres 表且业务代码完全兼容——**若长期作为个人主力日常使用，建议后续在妙搭控制台开启 DataPaas Postgres（开箱即用，零代码迁移）**。

---

## 7. 本轮「最小教练原型」开工清单（5 项精简闭环）vs 暂不做清单

### 7.1 本轮开工的 5 件事

1. **三层静态 Prompt + 四块有界动态记忆**：
   - 新建 `client/src/agent/AGENT.md`（P0）、`client/src/agent/METHODOLOGY.md`（P1）、`client/src/agent/SOUL.md`（P2 默认）；在 [global.d.ts](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/types/global.d.ts) 补全 `*.md?raw` 类型声明；
   - 新建 `client/src/agent/memoryBuilder.ts`，实时输出 `TODAY`（含 `entryId`）、`RHYTHM_7D`、`COMMITMENTS`、`LONG_TERM` 四块 `O(1)` 恒定上限动态记忆，由 [aiCoach.ts](file:///Users/bytedance/Downloads/routine/routine-demo/client/src/utils/aiCoach.ts) 按优先级拼装。
2. **可调教练性格体系（设置页 + 对话直调）**：
   - 新增 `settings.coachSoul`（云端同步）与 `CoachSoulSheet`（3 档预设 + 自定义输入 +「AI 帮我生成/润色性格」+ 一键还原），入口同时挂在「我的」设置页与教练页顶栏；
   - 教练对话支持识别性格指正，大方提示可自定义并弹出 `update_coach_soul` 确认卡一键应用。
3. **记忆演化 + 活跃承诺闭环**：
   - 升级 `CoachMemoryItem` 支持 `add / update / resolve` 矛盾覆写与重要度权重（上限 20 条）；
   - 新增 `CoachCommitment` 活跃承诺账本，开场白自动结合实际打卡跟进“昨晚做到没”；
   - 「记忆」弹窗升级为 **「活跃承诺（1 键标已做到/未做到/删除） + 长期 Routine 记忆」** 双区视图。
4. **最近 20 条对话云端同步**：
   - 将最近 20 条合规消息存入 `settings.coachThread` 并随 `RoutineStoreState` 自动同步云端，手机/电脑无缝续聊。
5. **补全 2 个高频时间线/收尾写动作卡**：
   - `edit_or_delete_entry`：按 `entryId` 修改/删除今日时间线误记；
   - `save_daily_review`：对话里顺手完成今日收尾（生活九维 + 今日微笑 + 自动打卡结算）。

### 7.2 明确暂不做（避免过度工程，后续有真实痛点再加）

- **多步只读 Tool-Calling Loop**（如自动翻 30 天历史的工具循环）：当前 4 块有界动态记忆对日常教练已够用，后续真的常问“上个月某周对比”再挂接第 5 块按需读取。
- **对话自动压缩情景摘要（`coachEpisodes`）**：保持轻量，仅同步最近 20 条对话 + 长期 `memoryOps` 沉淀。
- **`manage_routine` 卡片与承诺驱动后端 Push 模板改造**：先把对话内承诺闭环与性格调教手感跑通再决定是否联动服务端推送。
- **独立向量库 / 多 Agent 框架 / DataPaas Postgres 强制迁移**：保持最小架构零冗余。

---

确认这套方案的话回一句 **「开工」**，我即按以上 5 项清单直接落码并完成验证发布。
