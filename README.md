# Routine · 8+8+8 生活节律与 AI 个人教练

> **不是又一个让你充满负罪感的打卡闹钟，而是一套陪你夺回生活掌控感的节律系统。**

Routine 是一套围绕 **「8+8+8 生活节律」** 与 **「Dan Koe 身份重构方法论」** 打造的全栈个人节律工具，包含 **Web PWA（React + NestJS）**、**原生 iOS App（SwiftUI + 灵动岛 Live Activity）** 以及最初的 **单文件概念原型**。

---

## 灵感来源（Inspiration）

Routine 诞生于一个很真实、也很普遍的挫败感：**为什么我们下载过无数番茄钟、习惯打卡和日程表，最后却总是在凌晨两三点刷着手机，第二天中午醒来、愧疚、放弃打卡，然后彻底弃用？**

在不断迭代这个项目的过程中，我们把四个核心灵感揉进了产品骨子里：

### 1. 「8+8+8」生活节律哲学：从机械排期回到自然节律
- 传统的效率工具把人当成机器，要求以 15 分钟为单位排满一整天——只要有一件事被打断，整张计划表崩塌，人就会进入“今天已经毁了，干脆摆烂”的心理滑坡。
- 我们回到最朴素的 **8 小时睡眠 + 8 小时专注（工作/学习）+ 8 小时生活** 框架，只记录「睡眠 / 工作 / 学习 / 生活」四个大状态。
- 所有调整都不拍脑袋定完美标准，而是**以你近 7 天真实的起床中位数与波动为锚点**，每次只循序收窄 15–30 分钟，强调**零羞耻容错**与低摩擦回归。

### 2. Dan Koe 思想体系：熬夜与拖延不是时间问题，是身份与逃避问题
深度融合了创作者 **Dan Koe**（*How to Fix Your Entire Life in 1 Day* 等方法论）的三层核心透镜，并将其内化为 AI 教练的底层思维，而不是生硬的问卷流程：
- **镜子（直视潜意识逃避）**：凌晨不睡、拖延开工，背后往往是白天的失控感补偿或对失败的隐性防御。AI 教练会先点破此刻的心理机制，而不是只给你排时间表。
- **反愿景 × 身份投票（Anti-Vision & Identity Shift）**：靠意志力硬扛一定会反弹。持久的改变来自清晰写下**“绝不想活成的样子（反愿景）”**，并用每一个微小行动为**“正在成为的人（身份宣言）”**投票。
- **单点高杠杆与模式打断（Pattern Interrupt）**：不堆砌 5 条完美计划，只切出今晚或明天唯一 1 个物理动作（例如“01:30 手机离开床边放客厅”），再配合白天/睡前的随机打断推送，把清醒感插进自动驾驶的日常缝隙里。

### 3. 精密制表 × 昼夜节律视觉语言（Horological & Circadian Design）
- 灵感源自机械腕表的 **24 小时刻度表盘**、纸面磨砂颗粒质感（Matte Grain）以及随真实日照自然过渡的**昼夜天空色谱**（清晨、白昼、黄昏、深夜）。
- 我们希望打开 Routine 时感受到的不是焦虑的红点和 KPI 仪表盘，而是像拨动一块机械表一样安静、克制、有呼吸感的时间体验；内置无缝循环的环境白噪音（支持 iOS 锁屏与灵动岛后台播放），帮你自然进入专注或入睡状态。

### 4. 从「被动工具」到「主动式 AI 教练」
- 绝大多数人弃用记录工具的根本原因很简单：**只要有一天忘了打卡，就一直忘了。**
- 因此我们把 AI 从“你问一句才答一句的聊天框”，升级成了一个**能直接动手、也会主动找你的教练 Agent**：
  - 通过 **14 项原生 OpenAI Function Calling 工具**直接帮你补记时间段、切换状态、修改作息、增删微习惯、更新 Dan Koe 方向档案、保存每日复盘，并支持一键撤销；
  - 当教练建议你“今晚 03:00 放下手机睡觉”时，会**主动预约 Web Push 提醒**（默认发送，不想收一键撤销）；
  - 当你切换状态（如刚睡醒、开始工作、结束专注）或明显超时忘记打卡时，教练会主动发出 AI 陪跑消息与推送，把断掉的链条及时接回来。

---

## 仓库结构（Repository Structure）

```text
routine/
├── routine-demo/        # 主力全栈 Web PWA（React + TypeScript + Tailwind + NestJS + Web Push）
│   ├── client/          # 前端 PWA（今日表盘、AI 教练、7日节律复盘、微习惯、昼夜主题、无缝白噪音）
│   ├── server/          # NestJS 后端（状态持久化、AI 工具调用代理、Web Push 定时/主动推送引擎）
│   ├── shared/          # 前后端共享类型与接口契约
│   ├── scripts/         # 教练工具调用自动化巡检脚本（patrol:coach）
│   └── docs/            # AI 教练 Agent 架构文档
├── RoutineIOS/          # 原生 iOS 版（SwiftUI + WidgetKit 灵动岛 Live Activity + 快捷指令自动化）
│   ├── Routine/         # 主 App（状态机、本地推送、AI 接口、闹钟自动记起床 Intent）
│   ├── RoutineWidgetExtension/  # 灵动岛与锁屏实时活动组件
│   └── 安装与使用指南.md # 免费 Apple ID 真机安装与自动化配置教程
└── prototype/           # 早期单文件 HTML 交互原型（最初的设计起点）
    └── index.html
```

---

## 核心特性（Highlights）

- **极简 4 态节律追踪**：睡眠 / 工作 / 学习 / 生活一键切换，自动汇总 8+8+8 时长与 7 日节律趋势（支持按周回溯历史）。
- **原生 Function Calling AI 教练**：
  - 多轮工具执行循环（`log_entries` / `edit_or_delete_entry` / `switch_state` / `update_schedule` / `add_routine` / `update_routine` / `delete_routine` / `schedule_reminder` / `update_dan_koe` / `save_daily_review` / `update_coach_soul` / `record_coach_memory` 等 14 项工具）；
  - 每次自动执行均带原子快照与 **一键撤销**；
  - 支持自定义模型服务商（DeepSeek / OpenAI / 豆包方舟 / Gemini 等 OpenAI 兼容接口），API Key 仅保存在用户设备本地；
  - 支持自定义教练性格（Soul）与长期记忆。
- **全链路主动推送（Web Push + 原生通知）**：
  - 教练约定时间主动预约单次 Push；
  - 状态切换 AI 即时陪跑 + 推送；
  - 忘打卡超时自动召回（晨间未记起床/睡眠、白天长时间断档、工作/学习/睡眠计时卡住）；
  - Dan Koe 白天随机模式打断推送。
- **iOS PWA 与原生双端打磨**：
  - Web PWA 深度适配 iOS 独立桌面模式（安全区、软键盘视口锁定、锁屏不断流的 5 分钟无缝循环白噪音）；
  - 原生 iOS 版支持灵动岛实时计时、锁屏常驻条及「闹钟停止自动记起床」快捷指令。

---

## 快速开始（Quick Start）

### 1. Web PWA (`routine-demo`)

```bash
cd routine-demo
npm install
npm run dev
```

- 首次打开后，在 **「我的 → AI 接口配置」** 填入你的 OpenAI 兼容 API Key（如 DeepSeek / OpenAI / 豆包等）即可启用 AI 教练。
- 运行教练工具调用与巡检测试：

```bash
npm run patrol:coach
```

### 2. 原生 iOS 版 (`RoutineIOS`)

使用 Xcode 打开 `RoutineIOS/Routine.xcodeproj`，详见 [RoutineIOS/安装与使用指南.md](./RoutineIOS/安装与使用指南.md)。

### 3. 早期概念原型 (`prototype`)

直接用浏览器打开 `prototype/index.html` 即可体验最早期的单文件原型。
