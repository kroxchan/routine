import dayjs from 'dayjs';
import type { PushScene } from '@shared/api.interface';
import type {
  Adjustment,
  DailyReview,
  RoutineStoreState,
  TimeEntry,
} from '../types/routine';
import { createDefaultPushSettings } from '../data/presets';
import { minutesToHHMM, parseHHMMToMinutes, todayStr } from './routineEngine';
import { playTactile } from './tactile';

export interface LocalPushCopy {
  scene: PushScene;
  triggerAtLabel: string;
  title: string;
  body: string;
  suppressionRule: string;
}

export interface PushEnvironmentInfo {
  isFeishuWebView: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  supportsServiceWorker: boolean;
  supportsPushManager: boolean;
  supportsNotification: boolean;
  permission: NotificationPermission | 'unsupported';
}

export interface SerializedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
}

const LOCAL_SENT_KEY = 'routine_local_browser_push_sent_v1';

export function detectPushEnvironment(): PushEnvironmentInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isFeishuWebView: false,
      isIOS: false,
      isStandalone: false,
      supportsServiceWorker: false,
      supportsPushManager: false,
      supportsNotification: false,
      permission: 'unsupported',
    };
  }
  const ua = navigator.userAgent || '';
  const isFeishuWebView = /Lark|Feishu/i.test(ua);
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);
  const supportsServiceWorker = 'serviceWorker' in navigator;
  const supportsPushManager = 'PushManager' in window;
  const supportsNotification = 'Notification' in window;

  return {
    isFeishuWebView,
    isIOS,
    isStandalone,
    supportsServiceWorker,
    supportsPushManager,
    supportsNotification,
    permission: supportsNotification
      ? window.Notification.permission
      : 'unsupported',
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getAppBasePath(): string {
  const envBase = (process.env.CLIENT_BASE_PATH || '').replace(/\/+$/, '');
  if (envBase && envBase !== '/') {
    return `${envBase}/`;
  }
  if (typeof window !== 'undefined') {
    const match = window.location.pathname.match(/^(\/app\/[^/]+)/);
    if (match) {
      return `${match[1]}/`;
    }
  }
  return '/';
}

async function waitForRegistrationActive(
  reg: ServiceWorkerRegistration,
  timeoutMs = 5000,
): Promise<ServiceWorkerRegistration> {
  if (reg.active) return reg;
  const sw = reg.installing || reg.waiting;
  if (!sw) return reg;
  return new Promise<ServiceWorkerRegistration>((resolve) => {
    const timer = window.setTimeout(() => resolve(reg), timeoutMs);
    const onState = () => {
      if (sw.state === 'activated' || sw.state === 'redundant') {
        window.clearTimeout(timer);
        sw.removeEventListener('statechange', onState);
        resolve(reg);
      }
    };
    sw.addEventListener('statechange', onState);
  });
}

export async function getActivePushRegistration(): Promise<{
  reg: ServiceWorkerRegistration | null;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { reg: null, error: '当前浏览器不支持 Service Worker' };
  }
  const base = getAppBasePath();
  const swUrl = `${base}sw.js`;
  try {
    const reg = await navigator.serviceWorker.register(swUrl, {
      scope: base,
    });
    const activeReg = await waitForRegistrationActive(reg, 5000);
    return { reg: activeReg };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { reg: null, error: msg };
  }
}

export async function getCurrentDevicePushEndpoint(): Promise<string | null> {
  const { reg } = await getActivePushRegistration();
  if (!reg?.pushManager) return null;
  try {
    const existing = await reg.pushManager.getSubscription();
    return existing?.endpoint ?? null;
  } catch {
    return null;
  }
}

export async function getSerializedDeviceSubscription(): Promise<SerializedPushSubscription | null> {
  const env = detectPushEnvironment();
  if (
    !env.supportsNotification ||
    env.permission !== 'granted' ||
    !env.supportsServiceWorker ||
    !env.supportsPushManager
  ) {
    return null;
  }
  const { reg } = await getActivePushRegistration();
  if (!reg?.pushManager) return null;
  try {
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return null;
    const json = sub.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!sub.endpoint || !p256dh || !auth) return null;
    return {
      endpoint: sub.endpoint,
      p256dh,
      auth,
      userAgent: navigator.userAgent.slice(0, 250),
    };
  } catch {
    return null;
  }
}

export async function subscribeNativeWebPush(
  vapidPublicKey: string,
): Promise<{
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  subscription: SerializedPushSubscription | null;
  reason?: string;
}> {
  const env = detectPushEnvironment();
  if (!env.supportsNotification) {
    return {
      ok: false,
      permission: 'unsupported',
      subscription: null,
      reason: env.isFeishuWebView
        ? '当前在飞书内置浏览器，请点右上角用系统浏览器打开并添加到主屏幕'
        : env.isIOS && !env.isStandalone
          ? 'iPhone 需先在 Safari 点底部「分享 → 添加到主屏幕」后开启锁屏 Push'
          : '当前浏览器不支持系统通知',
    };
  }

  const perm = await window.Notification.requestPermission();
  if (perm !== 'granted') {
    return {
      ok: false,
      permission: perm,
      subscription: null,
      reason: '系统通知权限未放行，请在设备系统设置中开启通知权限',
    };
  }

  if (!env.supportsServiceWorker || !env.supportsPushManager) {
    return {
      ok: false,
      permission: perm,
      subscription: null,
      reason: '需要先用 Safari 添加到主屏幕',
    };
  }

  const { reg, error: swError } = await getActivePushRegistration();
  if (!reg) {
    return {
      ok: false,
      permission: perm,
      subscription: null,
      reason: swError
        ? `推送服务注册失败：${swError}`
        : '推送服务注册受限，请稍后重试',
    };
  }

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }
    const json = sub.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!sub.endpoint || !p256dh || !auth) {
      return {
        ok: false,
        permission: perm,
        subscription: null,
        reason: '通知权限已就绪，但未能生成设备推送密钥',
      };
    }

    return {
      ok: true,
      permission: perm,
      subscription: {
        endpoint: sub.endpoint,
        p256dh,
        auth,
        userAgent: navigator.userAgent.slice(0, 250),
      },
    };
  } catch (err: unknown) {
    // Retry once after clearing any stale subscription bound to an old VAPID key
    try {
      const stale = await reg.pushManager.getSubscription();
      if (stale) await stale.unsubscribe();
      const fresh = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
      const json = fresh.toJSON();
      if (fresh.endpoint && json.keys?.p256dh && json.keys?.auth) {
        return {
          ok: true,
          permission: perm,
          subscription: {
            endpoint: fresh.endpoint,
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
            userAgent: navigator.userAgent.slice(0, 250),
          },
        };
      }
    } catch {
      // fall through with original reason
    }
    const detail = err instanceof Error ? err.message : '';
    return {
      ok: false,
      permission: perm,
      subscription: null,
      reason: detail
        ? `后台 Push 订阅失败：${detail}`
        : '后台 Push 通道暂不可用，请确认已从主屏幕打开',
    };
  }
}

export async function unsubscribeNativeWebPush(): Promise<string | null> {
  const { reg } = await getActivePushRegistration();
  if (!reg?.pushManager) return null;
  try {
    const existing = await reg.pushManager.getSubscription();
    if (!existing) return null;
    const endpoint = existing.endpoint;
    await existing.unsubscribe();
    return endpoint;
  } catch {
    return null;
  }
}

export function buildLocalPushCopy(
  scene: PushScene,
  state: RoutineStoreState,
): LocalPushCopy {
  const { bedTargetTime, wakeTargetTime, eveningStartTime, reviewDay } =
    state.settings;
  const practicing = state.adjustments.filter(
    (a: Adjustment) => a.status === 'practicing',
  );
  const focusNote = practicing[0] ? ` · 在练「${practicing[0].title}」` : '';

  if (scene === 'evening_wrapup') {
    return {
      scene,
      triggerAtLabel: `每晚 ${eveningStartTime}`,
      title: '今晚收尾',
      body: `记一下今天的作息${focusNote}`,
      suppressionRule: '今日已收尾或专注时自动静默',
    };
  }

  if (scene === 'bedtime_winddown') {
    const winddownMin = (parseHHMMToMinutes(bedTargetTime) - 30 + 1440) % 1440;
    return {
      scene,
      triggerAtLabel: `睡前 30m（${minutesToHHMM(winddownMin)}）`,
      title: `还有半小时到 ${bedTargetTime}`,
      body: `准备休息，明早目标 ${wakeTargetTime}${focusNote}`,
      suppressionRule: '已睡眠或专注时自动静默',
    };
  }

  if (scene === 'morning_wake') {
    const graceMin = (parseHHMMToMinutes(wakeTargetTime) + 15) % 1440;
    return {
      scene,
      triggerAtLabel: `起床后 15m（${minutesToHHMM(graceMin)}）`,
      title: `早安 · ${wakeTargetTime}`,
      body: `长按表盘记录起床${focusNote}`,
      suppressionRule: '今日已起床自动静默',
    };
  }

  if (scene === 'dan_koe_interrupt') {
    const identity = state.settings.identity;
    const prompts = identity?.interruptPrompts?.filter((p) => p.trim()) ?? [];
    const prompt =
      prompts[0] ||
      '此刻你在做的事，正在靠近理想的自己，还是 5 年后最不想成为的自己？';
    const times =
      pushSettingsTimes(state.settings.push?.interruptTimes) || '11:00 / 14:30 / 17:30';
    return {
      scene,
      triggerAtLabel: `白天 ${times}`,
      title: identity?.identityStatement
        ? identity.identityStatement.slice(0, 20)
        : '白天提醒',
      body: identity?.monthlyBoss
        ? `${prompt} · 本月重点：${identity.monthlyBoss}`
        : prompt,
      suppressionRule: '睡眠或学习时自动静默',
    };
  }

  if (scene === 'coach_reminder') {
    const nextPending = (state.settings.push?.scheduledReminders ?? []).find(
      (r) => !r.sent,
    );
    return {
      scene: 'coach_reminder',
      triggerAtLabel: nextPending?.timeLabel || '按约定时间',
      title: nextPending?.title || '教练约定提醒',
      body: nextPending?.body || '到点了，按和教练约定的动作立刻执行。',
      suppressionRule: '一次性精准推送，到点触发',
    };
  }

  const dayLabel =
    reviewDay === 'saturday' ? '周六' : reviewDay === 'monday' ? '周一' : '周日';
  return {
    scene: 'weekly_digest',
    triggerAtLabel: `每${dayLabel} 20:00`,
    title: '每周小结',
    body: `看看近 7 天的作息和习惯进度${focusNote}`,
    suppressionRule: '每周仅提醒 1 次',
  };
}

function pushSettingsTimes(times?: string[]): string {
  if (!times || times.length === 0) return '';
  return times.join(' / ');
}

export async function fireLocalSystemNotification(
  title: string,
  body: string,
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;

  const iconUrl = `${getAppBasePath()}icon-192.png`;
  const uniqueTag = `routine-push-${Date.now()}`;
  const { reg } = await getActivePushRegistration();
  if (reg && 'showNotification' in reg) {
    try {
      await reg.showNotification(title, {
        body,
        icon: iconUrl,
        badge: iconUrl,
        tag: uniqueTag,
      });
      playTactile('soft');
      return true;
    } catch {
      // Fall back to direct Notification constructor
    }
  }

  try {
    const n = new window.Notification(title, {
      body,
      icon: iconUrl,
      tag: uniqueTag,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    playTactile('soft');
    return true;
  } catch {
    return false;
  }
}

function readSentMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(LOCAL_SENT_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeSentMap(map: Record<string, string>): void {
  try {
    window.localStorage.setItem(LOCAL_SENT_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * Foreground fallback evaluator for desktop/PWA sessions so notifications fire
 * accurately even if the device hasn't established a remote Web Push tunnel.
 */
export function evaluateForegroundBrowserPush(state: RoutineStoreState): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;

  const push = createDefaultPushSettings(state.settings.push);
  if (!push.enabled || !push.browserNotify) return;

  const today = todayStr();
  const now = dayjs();
  const nowMin = now.hour() * 60 + now.minute();
  const weekday = now.day();

  const sentMap = readSentMap();
  const todaySent = Object.values(sentMap).filter(
    (d: string) => d === today,
  ).length;
  // maxPerDay === 0 means unlimited (default)
  const rawCap = push.maxPerDay ?? 0;
  if (rawCap > 0 && todaySent >= rawCap) return;

  const active = state.timeEntries.find((e: TimeEntry) => e.endAt === null);
  const activeElapsedMin = active
    ? Math.max(0, Math.floor((Date.now() - dayjs(active.startAt).valueOf()) / 60000))
    : 0;
  const isActivelyLearning =
    active?.category === 'learn' && activeElapsedMin < 120;
  const isSleeping = active?.category === 'sleep';

  const wrappedUp = state.dailyReviews.some(
    (r: DailyReview) => r.date === today,
  );
  const wokeUp = state.timeEntries.some(
    (e: TimeEntry) =>
      e.category === 'sleep' &&
      typeof e.endAt === 'string' &&
      e.endAt.startsWith(today),
  );

  const near = (targetMin: number): boolean => {
    const diff = Math.abs(nowMin - targetMin);
    return Math.min(diff, 1440 - diff) <= 2;
  };

  const eveningMin = parseHHMMToMinutes(state.settings.eveningStartTime);
  const winddownMin =
    (parseHHMMToMinutes(state.settings.bedTargetTime) - 30 + 1440) % 1440;
  const wakeGraceMin =
    (parseHHMMToMinutes(state.settings.wakeTargetTime) + 15) % 1440;
  const reviewDayNum =
    state.settings.reviewDay === 'saturday'
      ? 6
      : state.settings.reviewDay === 'monday'
        ? 1
        : 0;

  // Priority: check one-shot AI Coach scheduled reminders in foreground
  const nowMs = now.valueOf();
  const pendingReminders = (push.scheduledReminders ?? []).filter((r) => !r.sent);
  for (const rem of pendingReminders) {
    const fireMs = new Date(rem.fireAtIso).getTime();
    if (
      Number.isFinite(fireMs) &&
      nowMs >= fireMs - 60_000 &&
      nowMs <= fireMs + 15 * 60_000 &&
      sentMap[`rem_${rem.id}`] !== today
    ) {
      void fireLocalSystemNotification(rem.title, rem.body).then((fired) => {
        if (fired) {
          sentMap[`rem_${rem.id}`] = today;
          writeSentMap(sentMap);
        }
      });
      return;
    }
  }

  let hit: PushScene | null = null;
  if (
    push.weeklyDigest &&
    weekday === reviewDayNum &&
    near(20 * 60) &&
    sentMap.weekly_digest !== today
  ) {
    hit = 'weekly_digest';
  } else if (
    push.eveningWrapup &&
    !wrappedUp &&
    !isSleeping &&
    near(eveningMin) &&
    sentMap.evening_wrapup !== today
  ) {
    hit = 'evening_wrapup';
  } else if (
    push.bedtimeWinddown &&
    !isSleeping &&
    near(winddownMin) &&
    sentMap.bedtime_winddown !== today
  ) {
    hit = 'bedtime_winddown';
  } else if (
    push.morningWake &&
    !wokeUp &&
    near(wakeGraceMin) &&
    sentMap.morning_wake !== today
  ) {
    hit = 'morning_wake';
  } else if (push.danKoeInterrupts === true && !isSleeping && !isActivelyLearning) {
    const times =
      push.interruptTimes && push.interruptTimes.length > 0
        ? push.interruptTimes
        : ['11:00', '14:30', '17:30'];
    for (let i = 0; i < times.length; i += 1) {
      const slotKey = `dan_koe_interrupt_${i}`;
      if (sentMap[slotKey] !== today && near(parseHHMMToMinutes(times[i]))) {
        const copy = buildLocalPushCopy('dan_koe_interrupt', state);
        void fireLocalSystemNotification(copy.title, copy.body).then((fired) => {
          if (fired) {
            sentMap[slotKey] = today;
            writeSentMap(sentMap);
          }
        });
        return;
      }
    }
  }

  if (!hit) return;
  const copy = buildLocalPushCopy(hit, state);
  void fireLocalSystemNotification(copy.title, copy.body).then((fired) => {
    if (fired) {
      sentMap[hit] = today;
      writeSentMap(sentMap);
    }
  });
}
