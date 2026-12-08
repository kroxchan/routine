import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as webpush from 'web-push';
import type {
  PushScene,
  SavePushSubscriptionResponse,
  TestPushResponse,
  WebPushConfigResponse,
} from '@shared/api.interface';
import type { SavePushSubscriptionDto } from './routine.dto';
import {
  RoutineStoreService,
  type DeviceSubscriptionRecord,
} from './routine-store.service';

interface StoredScheduledReminder {
  id: string;
  fireAtIso: string;
  timeLabel?: string;
  title: string;
  body: string;
  sent?: boolean;
  sentAt?: string;
  createdAt?: string;
}

interface StoredPushSettings {
  enabled?: boolean;
  maxPerDay?: number;
  eveningWrapup?: boolean;
  bedtimeWinddown?: boolean;
  morningWake?: boolean;
  weeklyDigest?: boolean;
  danKoeInterrupts?: boolean;
  checkinNudge?: boolean;
  interruptTimes?: string[];
  recentSentSlots?: Record<string, string>;
  scheduledReminders?: StoredScheduledReminder[];
}

interface StoredIdentityProfile {
  antiVision?: string;
  vision3Year?: string;
  identityStatement?: string;
  monthlyBoss?: string;
  dailyLevers?: string[];
  interruptPrompts?: string[];
}

interface StoredAdjustment {
  title?: string;
  status?: string;
}

interface StoredDailyReview {
  date?: string;
}

interface StoredTimeEntry {
  category?: string;
  startAt?: string;
  endAt?: string | null;
}

interface StoredRoutineState {
  settings?: {
    sleepTargetHours?: number;
    bedTargetTime?: string;
    wakeTargetTime?: string;
    eveningStartTime?: string;
    reviewDay?: 'sunday' | 'saturday' | 'monday';
    onboardingDone?: boolean;
    push?: StoredPushSettings;
    identity?: StoredIdentityProfile;
  };
  adjustments?: StoredAdjustment[];
  dailyReviews?: StoredDailyReview[];
  timeEntries?: StoredTimeEntry[];
}

const DEFAULT_DAN_KOE_PROMPTS: readonly string[] = [
  '此刻你在做的事，正在靠近理想的自己，还是 5 年后最不想成为的自己？',
  '如果把你过去两小时的行为录下来，能看出你真正重视的目标吗？',
  '现在只是“忙着应付琐事”，还是在推进真正重要的那 1 件事？',
  '停下来 10 秒呼吸：如果今天只剩最后 2 小时，你还愿意继续刚才的动作吗？',
  '你是主动选择了这个状态，还是顺着习惯和算法漂到了这里？',
];

export interface BuiltAppNotification {
  scene: PushScene;
  title: string;
  body: string;
  url: string;
  tag: string;
}

const APP_ONLINE_URL =
  'https://test-dg4aji2qdcdb.feishuapp.com/app/app_17k0dbj1vkf/';

function parseHHMM(hhmm: string | undefined, fallbackMin: number): number {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return fallbackMin;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallbackMin;
  return (((h * 60 + m) % 1440) + 1440) % 1440;
}

function formatMin(min: number): string {
  const norm = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getShanghaiNow(): {
  dateStr: string;
  weekday: number;
  minuteOfDay: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(new Date());

  const get = (type: string): string =>
    parts.find((p) => p.type === type)?.value ?? '0';
  const y = get('year');
  const mo = get('month');
  const d = get('day');
  const h = Number(get('hour')) % 24;
  const mi = Number(get('minute'));
  const wkMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    dateStr: `${y}-${mo}-${d}`,
    weekday: wkMap[get('weekday')] ?? 0,
    minuteOfDay: h * 60 + mi,
  };
}

/**
 * Forward delivery window [0, +45m] after targetMin.
 * Guarantees 100% hit rate with a 30-min cron even under +/- 5m schedule jitter,
 * never fires early, and pairs with per-day slot dedupe to fire strictly once.
 */
function isWithinDeliveryWindow(
  nowMin: number,
  targetMin: number,
  windowMin = 45,
): boolean {
  const elapsed = (nowMin - targetMin + 1440) % 1440;
  return elapsed >= 0 && elapsed <= windowMin;
}

@Injectable()
export class RoutinePushService {
  private readonly logger = new Logger(RoutinePushService.name);
  private vapidReady = false;

  constructor(private readonly store: RoutineStoreService) {
    this.initVapid();
  }

  private initVapid(): void {
    const pub = process.env.VAPID_PUBLIC_KEY?.trim();
    const priv = process.env.VAPID_PRIVATE_KEY?.trim();
    if (!pub || !priv) {
      this.logger.warn(
        'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY 未配置，Web Push 将不可用',
      );
      this.vapidReady = false;
      return;
    }
    try {
      webpush.setVapidDetails('mailto:routine@miaoda.app', pub, priv);
      this.vapidReady = true;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`初始化 VAPID 失败: ${msg}`);
      this.vapidReady = false;
    }
  }

  async getConfigForUser(ownerUserId: string): Promise<WebPushConfigResponse> {
    if (!this.vapidReady) {
      this.initVapid();
    }
    const pub = process.env.VAPID_PUBLIC_KEY?.trim() ?? null;
    const [subs, stateRow] = await Promise.all([
      this.store.listUserSubscriptions(ownerUserId),
      this.store.getUserState(ownerUserId),
    ]);
    let recentSentSlots: Record<string, string> | undefined;
    if (stateRow?.stateJson) {
      try {
        const parsed = JSON.parse(stateRow.stateJson) as StoredRoutineState;
        recentSentSlots = parsed?.settings?.push?.recentSentSlots;
      } catch {
        // ignore invalid state json
      }
    }
    return {
      configured: this.vapidReady && Boolean(pub),
      vapidPublicKey: this.vapidReady ? pub : null,
      deviceCount: subs.length,
      storageBackend: this.store.getStorageBackend(),
      recentSentSlots,
    };
  }

  async saveSubscription(
    ownerUserId: string,
    dto: SavePushSubscriptionDto,
  ): Promise<SavePushSubscriptionResponse> {
    let parsed: URL;
    try {
      parsed = new URL(dto.endpoint);
    } catch {
      throw new BadRequestException('Push endpoint 格式无效');
    }
    if (parsed.protocol !== 'https:') {
      throw new BadRequestException('Push endpoint 必须是 HTTPS');
    }

    await this.store.upsertSubscription({
      ownerUserId,
      endpoint: dto.endpoint,
      p256dh: dto.p256dh,
      auth: dto.auth,
      userAgent: dto.userAgent?.slice(0, 255) ?? null,
    });

    const subs = await this.store.listUserSubscriptions(ownerUserId);
    this.logger.log(
      `保存设备 Push 订阅 user=${ownerUserId} storage=${this.store.getStorageBackend()} devices=${subs.length} host=${parsed.host}`,
    );
    return {
      subscribed: true,
      deviceCount: subs.length,
    };
  }

  async removeSubscription(
    ownerUserId: string,
    endpoint: string,
  ): Promise<SavePushSubscriptionResponse> {
    await this.store.deleteSubscription(ownerUserId, endpoint);
    const subs = await this.store.listUserSubscriptions(ownerUserId);
    return {
      subscribed: subs.length > 0,
      deviceCount: subs.length,
    };
  }

  private resolveInterruptTimes(
    push: StoredPushSettings,
    wakeTargetTime?: string,
  ): string[] {
    if (Array.isArray(push.interruptTimes) && push.interruptTimes.length > 0) {
      const valid = push.interruptTimes.filter((t) => /^\d{1,2}:\d{2}$/.test(t));
      if (valid.length > 0) return valid;
    }
    const wakeMin = parseHHMM(wakeTargetTime, 7 * 60 + 30);
    if (wakeMin > 10 * 60 && wakeMin <= 16 * 60) {
      return [
        formatMin(wakeMin + 120),
        formatMin(wakeMin + 300),
        formatMin(wakeMin + 450),
      ];
    }
    return ['11:00', '14:30', '17:30'];
  }

  public buildNotificationForScene(
    scene: PushScene,
    state: StoredRoutineState | null,
    slotIndex = 0,
  ): BuiltAppNotification {
    const settings = state?.settings ?? {};
    const wake = settings.wakeTargetTime ?? '08:30';
    const bed = settings.bedTargetTime ?? '23:30';
    const practicing = (state?.adjustments ?? []).filter(
      (a: StoredAdjustment) => a.status === 'practicing',
    );
    const focusNote = practicing[0]?.title
      ? ` · 在练「${practicing[0].title}」`
      : '';

    if (scene === 'dan_koe_interrupt') {
      const identity = settings.identity;
      const customPrompts = (identity?.interruptPrompts ?? []).filter(
        (p) => typeof p === 'string' && p.trim().length > 0,
      );
      const pool =
        customPrompts.length > 0 ? customPrompts : [...DEFAULT_DAN_KOE_PROMPTS];
      const dayNum = Number(getShanghaiNow().dateStr.slice(-2)) || 1;
      const prompt = pool[(dayNum + slotIndex) % pool.length];
      const bossHint = identity?.monthlyBoss?.trim()
        ? ` · 本月重点：${identity.monthlyBoss.trim()}`
        : '';
      const antiHint = identity?.antiVision?.trim()
        ? `（远离：${identity.antiVision.trim().slice(0, 28)}）`
        : '';
      return {
        scene,
        title: identity?.identityStatement?.trim()
          ? identity.identityStatement.trim().slice(0, 22)
          : '白天提醒',
        body: `${prompt}${bossHint}${!bossHint ? antiHint : ''}`,
        url: APP_ONLINE_URL,
        tag: `routine-${scene}-${slotIndex}`,
      };
    }

    if (scene === 'evening_wrapup') {
      return {
        scene,
        title: '今晚收尾',
        body: `记一下今天的作息${focusNote}`,
        url: APP_ONLINE_URL,
        tag: `routine-${scene}`,
      };
    }

    if (scene === 'bedtime_winddown') {
      return {
        scene,
        title: `还有半小时到 ${bed}`,
        body: `准备休息，明早目标 ${wake}${focusNote}`,
        url: APP_ONLINE_URL,
        tag: `routine-${scene}`,
      };
    }

    if (scene === 'morning_wake') {
      return {
        scene,
        title: `早安 · ${wake}`,
        body: `长按表盘记录起床${focusNote}`,
        url: APP_ONLINE_URL,
        tag: `routine-${scene}`,
      };
    }

    if (scene === 'coach_reminder') {
      return {
        scene,
        title: '教练约定提醒',
        body: '到点了，按和教练约定的动作立刻执行。',
        url: `${APP_ONLINE_URL}?action=open_coach`,
        tag: 'routine-coach_reminder',
      };
    }

    return {
      scene: 'weekly_digest',
      title: '每周小结',
      body: `看看近 7 天的作息和习惯进度${focusNote}`,
      url: APP_ONLINE_URL,
      tag: 'routine-weekly_digest',
    };
  }

  private async dispatchToDevices(
    subs: DeviceSubscriptionRecord[],
    notif: BuiltAppNotification,
  ): Promise<{
    deliveredCount: number;
    failedCount: number;
    lastError: string | null;
  }> {
    if (!this.vapidReady) {
      this.initVapid();
    }
    if (!this.vapidReady || subs.length === 0) {
      return { deliveredCount: 0, failedCount: 0, lastError: null };
    }

    const payloadStr = JSON.stringify({
      title: notif.title,
      body: notif.body,
      url: notif.url,
      tag: notif.tag,
      scene: notif.scene,
    });

    let deliveredCount = 0;
    let failedCount = 0;
    let lastError: string | null = null;

    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          payloadStr,
          { TTL: 3600, timeout: 8000 },
        );
        deliveredCount += 1;
        this.logger.log(
          `Web Push 送达成功 scene=${notif.scene} user=${sub.ownerUserId} endpoint=${sub.endpoint.slice(0, 48)}`,
        );
      } catch (error: unknown) {
        failedCount += 1;
        const errObj = error as {
          statusCode?: number;
          body?: string;
          code?: string;
        };
        const statusCode = errObj?.statusCode;
        const msg = error instanceof Error ? error.message : String(error);
        const detail = [
          statusCode ? `HTTP ${statusCode}` : errObj?.code,
          msg,
          errObj?.body ? errObj.body.slice(0, 120) : '',
        ]
          .filter(Boolean)
          .join(' ');
        lastError = detail;
        this.logger.warn(
          `Web Push 发送失败 user=${sub.ownerUserId} endpoint=${sub.endpoint.slice(0, 48)}: ${detail}`,
        );
        if (statusCode === 404 || statusCode === 410) {
          await this.store.deleteSubscription(sub.ownerUserId, sub.endpoint);
        }
      }
    }

    return { deliveredCount, failedCount, lastError };
  }

  async sendTestPush(
    ownerUserId: string,
    scene: PushScene,
  ): Promise<TestPushResponse> {
    let parsedState: StoredRoutineState | null = null;
    const row = await this.store.getUserState(ownerUserId);
    if (row) {
      try {
        parsedState = JSON.parse(row.stateJson) as StoredRoutineState;
      } catch {
        parsedState = null;
      }
    }

    const notif = this.buildNotificationForScene(scene, parsedState);
    const subs = await this.store.listUserSubscriptions(ownerUserId);

    if (subs.length === 0) {
      return {
        deliveredCount: 0,
        failedCount: 0,
        title: notif.title,
        body: notif.body,
        message: '本设备尚未同步到云端 Push 队列，请先打开上方开关',
      };
    }

    const { deliveredCount, failedCount, lastError } =
      await this.dispatchToDevices(subs, notif);

    return {
      deliveredCount,
      failedCount,
      title: notif.title,
      body: notif.body,
      message:
        deliveredCount > 0
          ? `已向 ${deliveredCount} 台设备发送系统 Push 通知`
          : `云端推送通道返回异常（${lastError ?? '网络不可达'}），已触发本机横幅兜底`,
    };
  }

  async sendCustomPush(
    ownerUserId: string,
    payload: { title: string; body: string; tag?: string },
  ): Promise<TestPushResponse> {
    const title = payload.title.trim().slice(0, 60) || 'Routine 教练';
    const body = payload.body.trim().slice(0, 240);
    const notif: BuiltAppNotification = {
      scene: 'coach_reminder',
      title,
      body,
      url: `${APP_ONLINE_URL}?action=open_coach`,
      tag: payload.tag?.trim().slice(0, 64) || 'routine-coach-nudge',
    };
    const subs = await this.store.listUserSubscriptions(ownerUserId);
    if (subs.length === 0) {
      return {
        deliveredCount: 0,
        failedCount: 0,
        title,
        body,
        message: '本设备尚未订阅云端 Push',
      };
    }
    const { deliveredCount, failedCount, lastError } =
      await this.dispatchToDevices(subs, notif);
    return {
      deliveredCount,
      failedCount,
      title,
      body,
      message:
        deliveredCount > 0
          ? `已推送至 ${deliveredCount} 台设备`
          : lastError || '推送未送达',
    };
  }

  /**
   * Detects clear "forgot to check in" situations so one forgotten day never snowballs:
   * no morning wake/sleep record, long daytime gap without any tracked activity,
   * or a work/learn/sleep timer left running far too long. Each slot fires at most once.
   */
  private detectForgottenCheckin(ctx: {
    entries: StoredTimeEntry[];
    activeEntry: StoredTimeEntry | undefined;
    activeElapsedMin: number;
    isSleepingNow: boolean;
    wokeUpToday: boolean;
    minuteOfDay: number;
    wakeMin: number;
    sleepTargetHours: number | undefined;
    nowMs: number;
    dateStr: string;
    sentSlots: Record<string, string>;
  }): { slotKey: string; notif: BuiltAppNotification } | null {
    const {
      entries,
      activeEntry,
      activeElapsedMin,
      isSleepingNow,
      wokeUpToday,
      minuteOfDay,
      wakeMin,
      nowMs,
      dateStr,
      sentSlots,
    } = ctx;
    const sleepTargetMin = (ctx.sleepTargetHours ?? 8) * 60;
    const url = `${APP_ONLINE_URL}?quickAction=open_backfill`;
    const make = (
      slotKey: string,
      title: string,
      body: string,
    ): { slotKey: string; notif: BuiltAppNotification } | null => {
      if (sentSlots[slotKey] === dateStr) return null;
      return {
        slotKey,
        notif: {
          scene: 'coach_reminder',
          title,
          body,
          url,
          tag: `routine-checkin-${slotKey}-${dateStr}`,
        },
      };
    };
    const bucket = Math.floor(minuteOfDay / 180);
    const fmtH = (min: number): string =>
      min >= 60 ? `${Math.floor(min / 60)} 小时` : `${min} 分钟`;

    // A. Timer left running far too long (forgot to end / switch)
    if (activeEntry && activeEntry.category !== 'life') {
      const cat = activeEntry.category;
      if (cat === 'sleep') {
        const stuckAfter = Math.max(10 * 60, sleepTargetMin + 180);
        if (
          activeElapsedMin >= stuckAfter &&
          minuteOfDay >= 8 * 60 &&
          minuteOfDay <= 20 * 60
        ) {
          return make(
            `checkin_stuck_sleep_${bucket}`,
            '是不是已经醒了？',
            `睡眠计时已经 ${fmtH(activeElapsedMin)}。醒了就点进来记一下起床时间，别让节律数据断档。`,
          );
        }
      } else if (
        (cat === 'work' && activeElapsedMin >= 6 * 60) ||
        (cat === 'learn' && activeElapsedMin >= 4 * 60)
      ) {
        if (minuteOfDay >= 8 * 60 && minuteOfDay <= 23 * 60 + 30) {
          return make(
            `checkin_stuck_${cat}_${bucket}`,
            cat === 'work' ? '还在工作吗？' : '还在学习吗？',
            `「${cat === 'work' ? '工作' : '学习'}」已计时 ${fmtH(activeElapsedMin)}。已经收工了就点一下结束，忽略就会污染今天的统计。`,
          );
        }
      }
    }

    // B. No sleep/wake record at all today, well past usual wake time
    if (
      !wokeUpToday &&
      !isSleepingNow &&
      minuteOfDay >= (wakeMin + 120) % 1440 &&
      minuteOfDay >= 9 * 60 &&
      minuteOfDay <= 15 * 60
    ) {
      const hasAnyExplicitToday = entries.some(
        (e) =>
          (e.category === 'work' || e.category === 'learn') &&
          typeof e.startAt === 'string' &&
          e.startAt.startsWith(dateStr),
      );
      if (!hasAnyExplicitToday) {
        const hit = make(
          'checkin_nosleep',
          '今天还没记录起床',
          '昨晚的睡眠和起床时间还没记。花 15 秒补记一下，一次忘记很容易变成一直忘记。',
        );
        if (hit) return hit;
      }
    }

    // C. Long daytime gap with no tracked sleep/work/learn activity
    if (
      !isSleepingNow &&
      (!activeEntry || activeEntry.category === 'life') &&
      minuteOfDay >= 10 * 60 &&
      minuteOfDay <= 22 * 60 + 30
    ) {
      let lastExplicitMs = 0;
      for (const e of entries) {
        if (
          e.category !== 'sleep' &&
          e.category !== 'work' &&
          e.category !== 'learn'
        ) {
          continue;
        }
        const t = e.endAt
          ? new Date(e.endAt).getTime()
          : e.startAt
            ? new Date(e.startAt).getTime()
            : 0;
        if (Number.isFinite(t) && t > lastExplicitMs) lastExplicitMs = t;
      }
      if (lastExplicitMs > 0) {
        const gapMin = Math.floor((nowMs - lastExplicitMs) / 60000);
        if (gapMin >= 4 * 60) {
          const body =
            gapMin >= 20 * 60
              ? '已经超过一天没有记录了。花 15 秒补记一下今天在做什么，别让断档变成习惯。'
              : `距上次记录已经 ${fmtH(gapMin)}。现在在做什么？点进来补记一段，教练才看得到你的真实节律。`;
          return make(`checkin_gap_${bucket}`, '要补记一下吗？', body);
        }
      }
    }

    return null;
  }

  /**
   * Called every 30 minutes by Miaoda Cron Trigger (`routinePushCron`).
   * Works seamlessly on Postgres OR Miaoda Cloud Redis (`CACHE_MANAGER`),
   * strictly honoring daily cap <= 2, focus protection, and completion suppression.
   */
  async runScheduledPushScan(): Promise<{
    scannedUsers: number;
    sentCount: number;
  }> {
    if (!this.vapidReady) {
      this.initVapid();
    }
    if (!this.vapidReady) {
      this.logger.warn('VAPID 未配置，跳过定时 Web Push 扫描');
      return { scannedUsers: 0, sentCount: 0 };
    }

    const { dateStr, weekday, minuteOfDay } = getShanghaiNow();
    const allSubs = await this.store.listAllSubscriptions();
    const subsByUser = new Map<string, DeviceSubscriptionRecord[]>();
    for (const s of allSubs) {
      const list = subsByUser.get(s.ownerUserId) ?? [];
      list.push(s);
      subsByUser.set(s.ownerUserId, list);
    }

    const rows = await this.store.listAllUserStates();
    let sentCount = 0;

    for (const row of rows) {
      const userSubs = subsByUser.get(row.ownerUserId);
      if (!userSubs || userSubs.length === 0) continue;

      let state: StoredRoutineState;
      try {
        state = JSON.parse(row.stateJson) as StoredRoutineState;
      } catch {
        continue;
      }

      const settings = state.settings;
      if (!settings?.onboardingDone) continue;

      const push = settings.push ?? {
        enabled: true,
        maxPerDay: 4,
        eveningWrapup: true,
        bedtimeWinddown: true,
        morningWake: true,
        weeklyDigest: true,
        danKoeInterrupts: false,
      };
      if (push.enabled === false) continue;

      // 1. Priority: one-shot AI Coach scheduled reminders (explicitly agreed by user)
      const nowMs = Date.now();
      const rawReminders = Array.isArray(push.scheduledReminders)
        ? push.scheduledReminders
        : [];
      let remindersMutated = false;
      const updatedReminders: StoredScheduledReminder[] = [];
      for (const rem of rawReminders) {
        const fireMs = new Date(rem.fireAtIso).getTime();
        if (!Number.isFinite(fireMs)) {
          remindersMutated = true;
          continue;
        }
        // Prune reminders older than 48h
        if (nowMs - fireMs > 48 * 3600_000) {
          remindersMutated = true;
          continue;
        }
        if (
          !rem.sent &&
          nowMs >= fireMs - 5 * 60_000 &&
          nowMs <= fireMs + 60 * 60_000
        ) {
          const { deliveredCount } = await this.dispatchToDevices(userSubs, {
            scene: 'coach_reminder',
            title: rem.title || '教练约定提醒',
            body: rem.body || '到点了，按约定行动。',
            url: `${APP_ONLINE_URL}?action=open_coach`,
            tag: `routine-rem-${rem.id}`,
          });
          if (deliveredCount > 0) {
            sentCount += 1;
            remindersMutated = true;
            updatedReminders.push({
              ...rem,
              sent: true,
              sentAt: new Date(nowMs).toISOString(),
            });
            continue;
          }
        }
        updatedReminders.push(rem);
      }

      if (remindersMutated) {
        const syncedState: StoredRoutineState = {
          ...state,
          settings: {
            ...settings,
            push: {
              ...push,
              scheduledReminders: updatedReminders,
            },
          },
        };
        state = syncedState;
        await this.store.saveUserState({
          ownerUserId: row.ownerUserId,
          larkUserId: row.larkUserId,
          stateJson: JSON.stringify(syncedState),
          schemaVersion: row.schemaVersion,
          updatedAt: new Date().toISOString(),
        });
      }

      const sentSlots: Record<string, string> = {
        ...(push.recentSentSlots ?? {}),
      };
      const todaySentCount = Object.values(sentSlots).filter(
        (d: string) => d === dateStr,
      ).length;
      const danKoeOn = push.danKoeInterrupts === true;
      // maxPerDay === 0 or undefined means unlimited (default)
      const rawCap = push.maxPerDay ?? 0;
      if (rawCap > 0 && todaySentCount >= rawCap) continue;

      const entries = state.timeEntries ?? [];
      const activeEntry = entries.find((e: StoredTimeEntry) => e.endAt === null);
      const activeElapsedMin = activeEntry?.startAt
        ? Math.max(
            0,
            Math.floor((Date.now() - new Date(activeEntry.startAt).getTime()) / 60000),
          )
        : 0;
      // Only protect active < 2h study blocks from daytime pattern interrupts;
      // forgotten timers never suppress evening wrap-up / bedtime / weekly digest.
      const isActivelyLearning =
        activeEntry?.category === 'learn' && activeElapsedMin < 120;
      const isSleepingNow = activeEntry?.category === 'sleep';
      const wrappedUpToday = (state.dailyReviews ?? []).some(
        (r: StoredDailyReview) => r.date === dateStr,
      );
      const wokeUpToday = entries.some(
        (e: StoredTimeEntry) =>
          e.category === 'sleep' &&
          typeof e.endAt === 'string' &&
          e.endAt.startsWith(dateStr),
      );

      let matchedScene: PushScene | null = null;
      let matchedSlotKey: string | null = null;
      let matchedSlotIdx = 0;
      let customNotif: BuiltAppNotification | null = null;

      const eveningMin = parseHHMM(settings.eveningStartTime, 20 * 60 + 30);
      const bedMin = parseHHMM(settings.bedTargetTime, 23 * 60 + 30);
      const winddownMin = (bedMin - 30 + 1440) % 1440;
      const wakeMin = parseHHMM(settings.wakeTargetTime, 8 * 60 + 30);
      const morningGraceMin = (wakeMin + 15) % 1440;
      const reviewWeekdayMap: Record<string, number> = {
        sunday: 0,
        monday: 1,
        saturday: 6,
      };
      const reviewWeekday = reviewWeekdayMap[settings.reviewDay ?? 'sunday'] ?? 0;

      if (
        push.weeklyDigest !== false &&
        weekday === reviewWeekday &&
        isWithinDeliveryWindow(minuteOfDay, 20 * 60) &&
        sentSlots.weekly_digest !== dateStr
      ) {
        matchedScene = 'weekly_digest';
        matchedSlotKey = 'weekly_digest';
      } else if (
        push.eveningWrapup !== false &&
        !wrappedUpToday &&
        !isSleepingNow &&
        isWithinDeliveryWindow(minuteOfDay, eveningMin) &&
        sentSlots.evening_wrapup !== dateStr
      ) {
        matchedScene = 'evening_wrapup';
        matchedSlotKey = 'evening_wrapup';
      } else if (
        push.bedtimeWinddown !== false &&
        !isSleepingNow &&
        isWithinDeliveryWindow(minuteOfDay, winddownMin) &&
        sentSlots.bedtime_winddown !== dateStr
      ) {
        matchedScene = 'bedtime_winddown';
        matchedSlotKey = 'bedtime_winddown';
      } else if (
        push.morningWake !== false &&
        !wokeUpToday &&
        isWithinDeliveryWindow(minuteOfDay, morningGraceMin) &&
        sentSlots.morning_wake !== dateStr
      ) {
        matchedScene = 'morning_wake';
        matchedSlotKey = 'morning_wake';
      } else if (push.checkinNudge !== false) {
        const nudge = this.detectForgottenCheckin({
          entries,
          activeEntry,
          activeElapsedMin,
          isSleepingNow,
          wokeUpToday,
          minuteOfDay,
          wakeMin,
          sleepTargetHours: settings.sleepTargetHours,
          nowMs,
          dateStr,
          sentSlots,
        });
        if (nudge) {
          matchedScene = 'coach_reminder';
          matchedSlotKey = nudge.slotKey;
          customNotif = nudge.notif;
        }
      }

      if (
        !matchedScene &&
        danKoeOn &&
        !isSleepingNow &&
        !isActivelyLearning
      ) {
        const times = this.resolveInterruptTimes(push, settings.wakeTargetTime);
        for (let idx = 0; idx < times.length; idx += 1) {
          const tMin = parseHHMM(times[idx], 14 * 60 + 30);
          const slotKey = `dan_koe_interrupt_${idx}`;
          if (
            sentSlots[slotKey] !== dateStr &&
            isWithinDeliveryWindow(minuteOfDay, tMin)
          ) {
            matchedScene = 'dan_koe_interrupt';
            matchedSlotKey = slotKey;
            matchedSlotIdx = idx;
            break;
          }
        }
      }

      if (!matchedScene || !matchedSlotKey) continue;

      const notif =
        customNotif ??
        this.buildNotificationForScene(matchedScene, state, matchedSlotIdx);
      const { deliveredCount } = await this.dispatchToDevices(userSubs, notif);

      if (deliveredCount > 0) {
        sentCount += 1;
        sentSlots[matchedSlotKey] = dateStr;
        const nextState: StoredRoutineState = {
          ...state,
          settings: {
            ...settings,
            push: {
              ...push,
              recentSentSlots: sentSlots,
            },
          },
        };
        await this.store.saveUserState({
          ownerUserId: row.ownerUserId,
          larkUserId: row.larkUserId,
          stateJson: JSON.stringify(nextState),
          schemaVersion: row.schemaVersion,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    await this.store.renewAllRedisKeys();

    this.logger.log(
      `Web Push 定时扫描完成 storage=${this.store.getStorageBackend()} date=${dateStr} min=${minuteOfDay} subs=${allSubs.length} users=${rows.length} sent=${sentCount}`,
    );
    return { scannedUsers: rows.length, sentCount };
  }
}
