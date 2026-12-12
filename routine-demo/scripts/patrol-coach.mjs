#!/usr/bin/env node
/**
 * Automated Coach Agent & Tool Patrol self-check script.
 * Loads real TS/MD source modules through Vite SSR loader and asserts all 8 runtime invariants.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dayjs from 'dayjs';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function main() {
  if (typeof globalThis.window === 'undefined') {
    globalThis.window = {
      console: globalThis.console,
      location: { origin: 'http://localhost', href: 'http://localhost/' },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  }
  if (typeof globalThis.document === 'undefined') {
    globalThis.document = { cookie: '', documentElement: { style: {} } };
  }

  const vite = await createServer({
    root: rootDir,
    configFile: false,
    resolve: {
      alias: {
        '@': path.join(rootDir, 'client/src'),
        '@shared': path.join(rootDir, 'shared'),
      },
    },
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [patrolMod, memMod, coachMod, presetsMod, engineMod] = await Promise.all([
      vite.ssrLoadModule('/client/src/agent/actionPatrol.ts'),
      vite.ssrLoadModule('/client/src/agent/memoryBuilder.ts'),
      vite.ssrLoadModule('/client/src/utils/aiCoach.ts'),
      vite.ssrLoadModule('/client/src/data/presets.ts'),
      vite.ssrLoadModule('/client/src/utils/routineEngine.ts'),
    ]);

    const { patrolCoachActions, formatActionReceiptsForHistory } = patrolMod;
    const { buildDynamicMemoryMarkdown } = memMod;
    const {
      parseCoachResponse,
      parseNativeToolCalls,
      sanitizeCoachVisibleText,
      detectUnbackedExecutionClaim,
      buildToolAwareHistoryMessages,
    } = coachMod;
    const { buildPresetState } = presetsMod;
    const {
      resolveOverlaps,
      sanitizeTimeEntries,
      computeDaySummary,
      isNapSleepEntry,
    } = engineMod;

    const today = dayjs().format('YYYY-MM-DD');
    const state = buildPresetState('calibration');

    // Prepare controlled baseline entries & 5 practicing adjustments (including newest one)
    const existingSleep = {
      id: 'te_sleep_1',
      category: 'sleep',
      startAt: dayjs(`${today} 01:45:00`).toISOString(),
      endAt: dayjs(`${today} 11:00:00`).toISOString(),
      source: 'backfill',
      note: '昨晚睡眠',
    };
    state.timeEntries = [
      existingSleep,
      {
        id: 'te_life_active',
        category: 'life',
        startAt: dayjs(`${today} 20:07:00`).toISOString(),
        endAt: null,
        source: 'checkin',
      },
    ];

    state.adjustments = [
      ...Array.from({ length: 4 }, (_, idx) => ({
        id: `adj_old_${idx}`,
        title: `旧习惯 ${idx + 1}`,
        module: 'learn',
        checkType: 'learnMinutes',
        targetValue: String(20 + idx * 5),
        cueWhen: '午饭后',
        actionThen: '看书',
        status: 'practicing',
        startDate: dayjs().subtract(10 + idx, 'day').format('YYYY-MM-DD'),
      })),
      {
        id: 'adj_phone_living',
        title: '01:30 手机放客厅',
        module: 'sleep',
        checkType: 'bedBefore',
        targetValue: '01:30',
        cueWhen: '01:30 提醒后',
        actionThen: '把手机放客厅充电',
        status: 'practicing',
        startDate: today,
      },
    ];

    // 1. patrolCoachActions drops duplicate add_routine ("01:30 手机放客厅充电" vs "01:30 手机放客厅")
    const dupRoutineRes = patrolCoachActions(
      [
        {
          type: 'add_routine',
          summary: '新增 Routine：01:30 手机放客厅充电',
          routine: {
            title: '01:30 手机放客厅充电',
            module: 'sleep',
            checkType: 'bedBefore',
            targetValue: '01:30',
            cueWhen: '01:30',
            actionThen: '放客厅',
          },
        },
        {
          type: 'add_routine',
          summary: '新增 Routine：晨起喝温水',
          routine: {
            title: '晨起喝温水',
            module: 'life',
            checkType: 'manual',
            targetValue: '1',
            cueWhen: '起床后',
            actionThen: '喝一杯温水',
          },
        },
      ],
      state,
      today,
    );
    assert.equal(dupRoutineRes.actions.length, 1);
    assert.equal(dupRoutineRes.actions[0].routine.title, '晨起喝温水');
    assert.equal(dupRoutineRes.droppedReasons.length, 1);
    console.log('✓ 1. Duplicate add_routine dropped cleanly');

    // 2. patrolCoachActions drops hallucinated edit_or_delete_entry ID and keeps real ID
    const editRes = patrolCoachActions(
      [
        {
          type: 'edit_or_delete_entry',
          summary: '删幻觉记录',
          entryId: 'te_not_exist_999',
          operation: 'delete',
        },
        {
          type: 'edit_or_delete_entry',
          summary: '修改睡眠备注',
          entryId: 'te_sleep_1',
          operation: 'update',
          note: '早点睡',
        },
      ],
      state,
      today,
    );
    assert.equal(editRes.actions.length, 1);
    assert.equal(editRes.actions[0].entryId, 'te_sleep_1');
    console.log('✓ 2. Hallucinated entryId dropped & real entryId kept');

    // 3. patrolCoachActions drops duplicate log_entries within ±5m and keeps genuinely new entries
    const logRes = patrolCoachActions(
      [
        {
          type: 'log_entries',
          summary: '补记睡眠',
          entries: [
            {
              category: 'sleep',
              startHHMM: '01:47',
              endHHMM: '11:02',
              crossMidnightStart: false,
            },
            {
              category: 'work',
              startHHMM: '14:00',
              endHHMM: '16:30',
              crossMidnightStart: false,
            },
          ],
        },
      ],
      state,
      today,
    );
    assert.equal(logRes.actions.length, 1);
    assert.equal(logRes.actions[0].entries.length, 1);
    assert.equal(logRes.actions[0].entries[0].category, 'work');
    console.log('✓ 3. Duplicate ±5m log_entries stripped & fresh entry kept');

    // 4. patrolCoachActions drops no-op update_schedule, switch_state, update_coach_soul
    const noopRes = patrolCoachActions(
      [
        {
          type: 'update_schedule',
          summary: '保持原起床时间',
          wakeTargetTime: state.settings.wakeTargetTime,
        },
        {
          type: 'switch_state',
          summary: '切入生活',
          action: 'life',
        },
        {
          type: 'update_coach_soul',
          summary: '保持清醒直白',
          preset: 'sharp',
          customPrompt: '',
        },
      ],
      state,
      today,
    );
    assert.equal(noopRes.actions.length, 0);
    assert.equal(noopRes.droppedReasons.length, 3);
    console.log('✓ 4. No-op schedule / switch_state / coach_soul dropped');

    // 5. patrolCoachActions resolves Chinese dimension name ("健康" -> "dim_health") in save_daily_review
    const reviewRes = patrolCoachActions(
      [
        {
          type: 'save_daily_review',
          summary: '完成收尾',
          lifeDimensionIds: ['健康', '不存在维度'],
          smile: '晚上很安静',
          mood: 4,
        },
      ],
      state,
      today,
    );
    assert.equal(reviewRes.actions.length, 1);
    assert.deepEqual(reviewRes.actions[0].lifeDimensionIds, ['dim_health']);
    console.log('✓ 5. save_daily_review Chinese dimension resolved to dim_health');

    // 6. formatActionReceiptsForHistory injects applied & pending receipts
    const receiptText = formatActionReceiptsForHistory({
      role: 'assistant',
      text: '建议你从今晚开始调整。',
      actions: [
        { summary: '新增 Routine：01:30 手机放客厅' },
        { summary: '补记工作 2h' },
      ],
      appliedActionIndexes: [0],
    });
    assert.match(receiptText, /\[系统回执：已执行生效 -> 新增 Routine：01:30 手机放客厅\]/);
    assert.match(receiptText, /\[系统回执：用户已撤销或未执行 -> 补记工作 2h\]/);
    console.log('✓ 6. Action execution receipts formatted for LLM history');

    // 7. buildDynamicMemoryMarkdown includes newly added 5th+ practicing Routine with real ID in [RHYTHM_7D]
    const memMd = buildDynamicMemoryMarkdown(state);
    assert.match(memMd, /\[id:adj_phone_living\].*01:30 手机放客厅/);
    console.log('✓ 7. Newest practicing Routine + real ID visible in [RHYTHM_7D]');

    // 8. parseCoachResponse enforces hard offTopic: true zeroing
    const offTopicParsed = parseCoachResponse(
      `抱歉，代码问题我帮不上忙。\n\`\`\`routine-actions\n[{"type":"switch_state","summary":"切工作","action":"work"}]\n\`\`\`\n\`\`\`routine-meta\n{"offTopic":true,"memoryOps":[{"op":"add","category":"goal","content":"写代码"}],"commitment":{"title":"写冒泡排序","dueDate":"${today}"}}\n\`\`\``,
    );
    assert.equal(offTopicParsed.offTopic, true);
    assert.equal(offTopicParsed.actions.length, 0);
    assert.equal(offTopicParsed.memoryOps.length, 0);
    assert.equal(offTopicParsed.commitment, undefined);
    console.log('✓ 8. Hard offTopic guardrail zeroed actions/memories/commitment');

    // 9. patrolCoachActions validates update_routine & delete_routine IDs
    const routineCrudRes = patrolCoachActions(
      [
        {
          type: 'update_routine',
          summary: '更新习惯',
          adjustmentId: 'adj_phone_living',
          title: '01:00 手机放客厅',
        },
        {
          type: 'update_routine',
          summary: '幻觉习惯更新',
          adjustmentId: 'adj_fake_999',
          title: '不存在',
        },
        {
          type: 'delete_routine',
          summary: '删除旧习惯',
          adjustmentId: 'adj_phone_living',
        },
        {
          type: 'delete_routine',
          summary: '幻觉删除',
          adjustmentId: 'adj_fake_888',
        },
      ],
      state,
      today,
    );
    assert.equal(routineCrudRes.actions.length, 2);
    assert.equal(routineCrudRes.droppedReasons.length, 2);
    console.log('✓ 9. update_routine & delete_routine ID patrol passed');

    // 10. schedule_reminder patrol keeps valid future reminder & drops duplicate
    const futureDate = dayjs().add(1, 'day').format('YYYY-MM-DD');
    const remRes = patrolCoachActions(
      [
        {
          type: 'schedule_reminder',
          summary: '预约明早 09:00 起床推送',
          timeHHMM: '09:00',
          date: futureDate,
          title: '09:00 起床',
          body: '按约定立刻起床拉开窗帘',
        },
        {
          type: 'schedule_reminder',
          summary: '过去时间无效提醒',
          timeHHMM: '00:01',
          date: '2020-01-01',
          title: '过期',
          body: '过期',
        },
      ],
      state,
      today,
    );
    assert.equal(remRes.actions.length, 1);
    assert.equal(remRes.droppedReasons.length, 1);
    console.log('✓ 10. schedule_reminder patrol kept future & dropped expired');

    // 11. Native OpenAI tool_calls parser validates parallel log_entries + schedule_reminder + record_coach_memory
    const parsedNative = parseNativeToolCalls([
      {
        id: 'call_1',
        type: 'function',
        function: {
          name: 'log_entries',
          arguments: JSON.stringify({
            summary: '补记睡眠 04:00–09:30',
            entries: [
              {
                category: 'sleep',
                startHHMM: '04:00',
                endHHMM: '09:30',
                crossMidnightStart: false,
              },
            ],
          }),
        },
      },
      {
        id: 'call_2',
        type: 'function',
        function: {
          name: 'schedule_reminder',
          arguments: JSON.stringify({
            summary: '预约 03:00 睡前推送',
            timeHHMM: '03:00',
            title: '03:00 放下手机',
            body: '手机离开床边充电',
          }),
        },
      },
      {
        id: 'call_3',
        type: 'function',
        function: {
          name: 'record_coach_memory',
          arguments: JSON.stringify({
            memoryOps: [
              {
                op: 'add',
                category: 'rhythm',
                content: '04:00入睡09:30起床，睡眠仅5.5h',
                importance: 2,
              },
            ],
          }),
        },
      },
    ]);
    assert.equal(parsedNative.length, 3);
    assert.equal(parsedNative[0].kind, 'action');
    assert.equal(parsedNative[0].action.type, 'log_entries');
    assert.equal(parsedNative[1].kind, 'action');
    assert.equal(parsedNative[1].action.type, 'schedule_reminder');
    assert.equal(parsedNative[2].kind, 'memory');
    assert.equal(parsedNative[2].memoryOps.length, 1);
    console.log('✓ 11. Native OpenAI parallel tool_calls parsed & validated');

    // 12. sanitizeCoachVisibleText strips leaked bare routine-actions / routine-meta / [系统回执] from user screenshots
    const pollutedFromScreenshot = [
      '好，补记：昨晚 04:00 睡，今早 09:30 醒。',
      '',
      'routine-actions',
      '',
      'routine-meta',
      '',
      '补好了：04:00–09:30 睡眠，5.5 小时。',
      '',
      'routine-actions [系统回执：已执行生效 -> 补记睡眠 04:00–09:30]',
    ].join('\n');
    const cleanedDisplay = sanitizeCoachVisibleText(pollutedFromScreenshot);
    assert.doesNotMatch(cleanedDisplay, /routine-actions/i);
    assert.doesNotMatch(cleanedDisplay, /routine-meta/i);
    assert.doesNotMatch(cleanedDisplay, /系统回执/);
    assert.match(cleanedDisplay, /补好了：04:00–09:30 睡眠/);
    console.log('✓ 12. Display sanitizer eliminated leaked routine-actions/meta & fake receipts');

    // 13. detectUnbackedExecutionClaim catches partial/missing tool execution & ignores clarifying questions
    const partialClaim = detectUnbackedExecutionClaim(
      '补好了：04:00–09:30 睡眠。今晚 03:00 手机离开床边，这条我帮你定好提醒，不回复就默认到点叫你。',
      '补好了：04:00–09:30 睡眠。今晚 03:00 手机离开床边，这条我帮你定好提醒，不回复就默认到点叫你。',
      new Set(['log_entries']), // forgot schedule_reminder!
    );
    assert.equal(partialClaim.missing, true);
    assert.match(partialClaim.repairInstruction, /schedule_reminder/);

    const clarifyingQuestion = detectUnbackedExecutionClaim(
      '从你上一条消息到现在，我按 02:32 到现在记一段工作，可以吗？给我一个大概的起点，我立刻补进去。',
      '从你上一条消息到现在，我按 02:32 到现在记一段工作，可以吗？给我一个大概的起点，我立刻补进去。',
      new Set(),
    );
    assert.equal(clarifyingQuestion.missing, false);
    console.log('✓ 13. Unbacked execution claim detector caught missing reminder & allowed clarifying questions');

    // 14. buildToolAwareHistoryMessages emits real OpenAI tool_calls + role:tool without polluting assistant prose
    const histMsgs = buildToolAwareHistoryMessages([
      {
        id: 'u1',
        role: 'user',
        text: '4:00睡的，9:30醒',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'a1',
        role: 'assistant',
        text: '已记上睡眠。\nroutine-actions [系统回执：已执行生效 -> 补记睡眠]',
        actions: [
          {
            type: 'log_entries',
            summary: '补记睡眠 04:00–09:30',
            entries: [
              {
                category: 'sleep',
                startHHMM: '04:00',
                endHHMM: '09:30',
                crossMidnightStart: false,
              },
            ],
          },
        ],
        appliedActionIndexes: [0],
        createdAt: new Date().toISOString(),
      },
    ]);
    assert.equal(histMsgs.length, 3);
    assert.equal(histMsgs[1].role, 'assistant');
    assert.doesNotMatch(histMsgs[1].content ?? '', /系统回执|routine-actions/);
    assert.equal(histMsgs[1].tool_calls?.length, 1);
    assert.equal(histMsgs[2].role, 'tool');
    console.log('✓ 14. Multi-turn history uses native OpenAI tool_calls + role:tool');

    // 15. Backfilling sleep while an ongoing sleep timer is running must replace/close it (no 15h double-count)
    const now1033 = dayjs('2026-12-11 10:33:00').toISOString();
    const ongoingSleep = {
      id: 'te_sleep_live',
      category: 'sleep',
      startAt: dayjs('2026-12-11 01:33:00').toISOString(),
      endAt: null,
      source: 'checkin',
    };
    const backfillSleep = {
      id: 'te_sleep_bf',
      category: 'sleep',
      startAt: dayjs('2026-12-11 01:33:00').toISOString(),
      endAt: dayjs('2026-12-11 09:00:00').toISOString(),
      source: 'backfill',
    };
    const afterSleepBackfill = resolveOverlaps([ongoingSleep], backfillSleep, now1033).entries;
    assert.equal(afterSleepBackfill.length, 1);
    assert.equal(afterSleepBackfill[0].endAt, backfillSleep.endAt);
    const sum15 = computeDaySummary('2026-12-11', afterSleepBackfill, now1033);
    assert.equal(sum15.sleepMinutes, 447); // 01:33 -> 09:00 = 7h27m
    console.log('✓ 15. Backfilling sleep closes overlapping ongoing sleep timer without double-counting');

    // 16. Editing an ongoing work entry start time replaces it in-place (no duplicate ID) & clips overlapped sleep
    const closedSleep1031 = {
      id: 'te_sleep_old',
      category: 'sleep',
      startAt: dayjs('2026-12-11 01:33:00').toISOString(),
      endAt: dayjs('2026-12-11 10:31:00').toISOString(),
      source: 'checkin',
    };
    const liveWork1031 = {
      id: 'te_work_live',
      category: 'work',
      startAt: dayjs('2026-12-11 10:31:00').toISOString(),
      endAt: null,
      source: 'checkin',
    };
    const editedWork0900 = {
      ...liveWork1031,
      startAt: dayjs('2026-12-11 09:00:00').toISOString(),
    };
    const afterWorkEdit = resolveOverlaps(
      [closedSleep1031, liveWork1031],
      editedWork0900,
      now1033,
    ).entries;
    assert.equal(afterWorkEdit.length, 2);
    const activeAfterEdit = afterWorkEdit.filter((e) => e.endAt === null);
    assert.equal(activeAfterEdit.length, 1);
    assert.equal(dayjs(activeAfterEdit[0].startAt).format('HH:mm'), '09:00');
    assert.equal(dayjs(afterWorkEdit[0].endAt).format('HH:mm'), '09:00');
    const sum16 = computeDaySummary('2026-12-11', afterWorkEdit, now1033);
    assert.equal(sum16.sleepMinutes, 447);
    assert.equal(sum16.workMinutes, 93); // 09:00 -> 10:33
    console.log('✓ 16. Editing ongoing work start time replaces in-place & clips overlapped sleep');

    // 17. sanitizeTimeEntries self-heals corrupted duplicate-ID + overlapping 15.1h sleep state
    const corrupted = [
      {
        id: 'te_sleep_bf',
        category: 'sleep',
        startAt: dayjs('2026-12-11 03:00:00').toISOString(),
        endAt: dayjs('2026-12-11 09:00:00').toISOString(),
        source: 'backfill',
      },
      closedSleep1031,
      liveWork1031,
      editedWork0900, // duplicate id appended by legacy bug
    ];
    const healed = sanitizeTimeEntries(corrupted, now1033);
    const healedActive = healed.filter((e) => e.endAt === null);
    assert.equal(healedActive.length, 1);
    assert.equal(dayjs(healedActive[0].startAt).format('HH:mm'), '09:00');
    const sum17 = computeDaySummary('2026-12-11', healed, now1033);
    assert.equal(sum17.sleepMinutes, 447);
    assert.equal(sum17.workMinutes, 93);
    console.log('✓ 17. sanitizeTimeEntries self-healed legacy 15.1h overlap & duplicate ongoing work');

    // 18. Daytime nap must NOT overwrite overnight main sleep bed/wake times in trends or coach memory
    const now1630 = dayjs('2026-12-12 16:30:00').toISOString();
    const overnightSleep = {
      id: 'te_sleep_main',
      category: 'sleep',
      startAt: dayjs('2026-12-12 01:30:00').toISOString(),
      endAt: dayjs('2026-12-12 09:00:00').toISOString(),
      source: 'checkin',
    };
    const afternoonNap = {
      id: 'te_sleep_nap',
      category: 'sleep',
      startAt: dayjs('2026-12-12 14:00:00').toISOString(),
      endAt: dayjs('2026-12-12 15:10:00').toISOString(),
      source: 'checkin',
    };
    assert.equal(isNapSleepEntry(overnightSleep, dayjs(now1630).valueOf()), false);
    assert.equal(isNapSleepEntry(afternoonNap, dayjs(now1630).valueOf()), true);
    const sum18 = computeDaySummary('2026-12-12', [overnightSleep, afternoonNap], now1630);
    assert.equal(sum18.wakeTimeMinutes, 9 * 60); // 09:00, NOT 15:10!
    assert.equal(sum18.bedTimeMinutes, 90); // 01:30, NOT 14:00!
    assert.equal(sum18.napMinutes, 70);
    assert.equal(sum18.sleepMinutes, 450 + 70);
    const stateWithNap = buildPresetState('demo');
    stateWithNap.timeEntries = [overnightSleep, afternoonNap];
    const memWithNap = buildDynamicMemoryMarkdown(stateWithNap, now1630);
    assert.match(memWithNap, /sleep\(午睡\/小睡\)/);
    assert.match(memWithNap, /主睡眠 01:30~09:00/);
    assert.match(memWithNap, /白天午睡/);
    console.log('✓ 18. Daytime nap excluded from main bed/wake trends & explicitly labeled in coach memory');

    // 19. Day with ONLY a daytime nap (no logged overnight sleep) leaves wake/bed times null
    const sum19 = computeDaySummary('2026-12-12', [afternoonNap], now1630);
    assert.equal(sum19.wakeTimeMinutes, null);
    assert.equal(sum19.bedTimeMinutes, null);
    assert.equal(sum19.napMinutes, 70);
    console.log('✓ 19. Nap-only day does not fabricate afternoon wake/bed times');

    console.log('\nALL 19 PATROL CHECKS PASSED');
  } finally {
    await vite.close();
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('PATROL CHECK FAILED:', err);
    process.exit(1);
  });
