import React, { useEffect, useMemo, useState } from 'react';
import { Bell, ChevronDown, Copy, Send, Smartphone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  PUSH_SCENES,
  PUSH_SCENE_LABELS,
  type PushScene,
} from '@shared/api.interface';
import { useRoutine } from '../../context/RoutineContext';
import { createDefaultPushSettings } from '../../data/presets';
import {
  getWebPushConfig,
  removeWebPushSubscription,
  saveWebPushSubscription,
  sendTestRoutinePush,
} from '../../api/routine';
import {
  buildLocalPushCopy,
  detectPushEnvironment,
  fireLocalSystemNotification,
  getAppBasePath,
  getSerializedDeviceSubscription,
  subscribeNativeWebPush,
  unsubscribeNativeWebPush,
} from '../../utils/localPush';
import { playTactile } from '../../utils/tactile';
import { BottomSheet } from './BottomSheet';

interface PushSettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const PushSettingsSheet: React.FC<PushSettingsSheetProps> = ({
  open,
  onOpenChange,
}) => {
  const { state, updateSettings, deleteScheduledReminder } = useRoutine();
  const push = useMemo(
    () => createDefaultPushSettings(state.settings.push),
    [state.settings.push],
  );
  const pendingReminders = useMemo(
    () =>
      (push.scheduledReminders ?? []).filter(
        (r) => !r.sent && new Date(r.fireAtIso).getTime() > Date.now() - 15 * 60_000,
      ),
    [push.scheduledReminders],
  );

  const [previewScene, setPreviewScene] = useState<PushScene>('dan_koe_interrupt');
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [deviceCount, setDeviceCount] = useState<number>(0);
  const [thisDeviceSubscribed, setThisDeviceSubscribed] =
    useState<boolean>(false);
  const [busySub, setBusySub] = useState<boolean>(false);
  const [sendingTest, setSendingTest] = useState<boolean>(false);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [envInfo, setEnvInfo] = useState(() => detectPushEnvironment());

  useEffect(() => {
    if (!open) return;
    setEnvInfo(detectPushEnvironment());
    void (async () => {
      try {
        const [cfg, localSub] = await Promise.all([
          getWebPushConfig(),
          getSerializedDeviceSubscription(),
        ]);
        setVapidPublicKey(cfg.vapidPublicKey);
        if (localSub && cfg.deviceCount === 0) {
          // Auto-heal server subscription if device already has PushSubscription
          const synced = await saveWebPushSubscription(localSub);
          setDeviceCount(synced.deviceCount);
          setThisDeviceSubscribed(true);
        } else {
          setDeviceCount(cfg.deviceCount);
          setThisDeviceSubscribed(Boolean(localSub) && cfg.deviceCount > 0);
        }
      } catch {
        // ignore transient errors
      }
    })();
  }, [open]);

  const isPushBound = thisDeviceSubscribed && deviceCount > 0;

  const patchPush = (patch: Partial<typeof push>) => {
    updateSettings({
      push: {
        ...push,
        ...patch,
      },
    });
  };

  const previewCopy = useMemo(
    () => buildLocalPushCopy(previewScene, state),
    [previewScene, state],
  );

  const handleToggleAppPush = async () => {
    playTactile('detent');
    setBusySub(true);
    try {
      if (isPushBound) {
        const removedEndpoint = await unsubscribeNativeWebPush();
        if (removedEndpoint) {
          const res = await removeWebPushSubscription({
            endpoint: removedEndpoint,
          });
          setDeviceCount(res.deviceCount);
        }
        setThisDeviceSubscribed(false);
        patchPush({ browserNotify: false });
        toast.info('已关闭');
        return;
      }

      const key = vapidPublicKey || (await getWebPushConfig()).vapidPublicKey;
      if (!key) {
        toast.info('推送服务尚未就绪');
        return;
      }

      const res = await subscribeNativeWebPush(key);
      setEnvInfo(detectPushEnvironment());
      if (!res.ok) {
        toast.info(res.reason || '需要先用 Safari 添加到主屏幕');
        return;
      }

      if (res.subscription) {
        const saved = await saveWebPushSubscription(res.subscription);
        setDeviceCount(saved.deviceCount);
        setThisDeviceSubscribed(true);
        patchPush({ enabled: true, browserNotify: true });
        playTactile('complete');
        toast.success('已开启');
      } else {
        patchPush({ enabled: true, browserNotify: true });
        toast.success('已开启');
      }
    } catch {
      toast.error('开启失败');
    } finally {
      setBusySub(false);
    }
  };

  const handleSendTestPush = async () => {
    playTactile('tap');
    setSendingTest(true);
    try {
      let bound = isPushBound;
      if (!bound) {
        const localSub = await getSerializedDeviceSubscription();
        if (localSub) {
          const synced = await saveWebPushSubscription(localSub);
          setDeviceCount(synced.deviceCount);
          setThisDeviceSubscribed(synced.deviceCount > 0);
          bound = synced.deviceCount > 0;
        }
      }

      if (bound) {
        const res = await sendTestRoutinePush({ scene: previewScene });
        if (res.deliveredCount > 0) {
          playTactile('complete');
          toast.success('已发送');
          return;
        }
        await fireLocalSystemNotification(previewCopy.title, previewCopy.body);
        toast.info(res.message);
        return;
      }

      const localFired = await fireLocalSystemNotification(
        previewCopy.title,
        previewCopy.body,
      );
      if (localFired) {
        playTactile('complete');
        toast.success('已发送');
      } else {
        toast.info(
          envInfo.isFeishuWebView
            ? '需要先用 Safari 添加到主屏幕'
            : '请先开启通知',
        );
      }
    } catch {
      const localFired = await fireLocalSystemNotification(
        previewCopy.title,
        previewCopy.body,
      );
      if (localFired) {
        toast.success('已发送');
      } else {
        toast.error('发送失败');
      }
    } finally {
      setSendingTest(false);
    }
  };

  const needsPwaInstallHint =
    envInfo.isFeishuWebView || (envInfo.isIOS && !envInfo.isStandalone);

  const handleCopyShortcutUrl = (quickAction: string) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}${getAppBasePath()}?quickAction=${quickAction}`;
    playTactile('complete');
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).then(() => {
        toast.success('已复制');
      });
    } else {
      toast.info(url);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="通知"
    >
      <div className="space-y-4 pt-1">
        {/* 1. Native Device Push Subscription Card */}
        <div className="well-tray rounded-[18px] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" />
                <span>开启通知</span>
              </div>
              <div
                className="text-[11px] mt-0.5"
                style={{ color: 'var(--c-fg2)' }}
              >
                {isPushBound
                  ? `已开启 · ${deviceCount} 台设备`
                  : '未开启'}
              </div>
            </div>

            <button
              type="button"
              role="switch"
              disabled={busySub}
              aria-checked={isPushBound}
              onClick={() => void handleToggleAppPush()}
              className="w-11 h-6 rounded-full p-0.5 shrink-0 cursor-pointer transition-colors disabled:opacity-50"
              style={{
                backgroundColor: isPushBound
                  ? 'var(--c-signal)'
                  : 'var(--c-track)',
              }}
            >
              <span
                className="block w-5 h-5 rounded-full transition-transform duration-200"
                style={{
                  backgroundColor: '#FFFFFF',
                  transform: isPushBound
                    ? 'translateX(20px)'
                    : 'translateX(0px)',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.28)',
                }}
              />
            </button>
          </div>

          {needsPwaInstallHint && (
            <div
              className="pt-2.5 border-t flex items-center gap-2 text-[11px]"
              style={{ borderColor: 'var(--c-line)', color: 'var(--c-fg2)' }}
            >
              <Smartphone
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: 'var(--c-signal)' }}
              />
              <span>需要先用 Safari 添加到主屏幕</span>
            </div>
          )}
        </div>

        {/* 2. Reminder Toggles */}
        <div
          className="well-tray rounded-[18px] divide-y px-4"
          style={{ borderColor: 'var(--c-line)' }}
        >
          {(
            [
              {
                key: 'morningWake',
                title: '起床提醒',
                sub: `目标 ${state.settings.wakeTargetTime} 后 15 分钟`,
                on: push.morningWake,
              },
              {
                key: 'eveningWrapup',
                title: '收尾提醒',
                sub: `每晚 ${state.settings.eveningStartTime}`,
                on: push.eveningWrapup,
              },
              {
                key: 'bedtimeWinddown',
                title: '睡前提醒',
                sub: `目标 ${state.settings.bedTargetTime} 前 30 分钟`,
                on: push.bedtimeWinddown,
              },
              {
                key: 'weeklyDigest',
                title: '每周小结',
                sub: '每周回顾日 20:00',
                on: push.weeklyDigest,
              },
              {
                key: 'danKoeInterrupts',
                title: '白天提醒',
                sub: (push.interruptTimes || ['11:00', '14:30', '17:30']).join(' / '),
                on: push.danKoeInterrupts === true,
              },
              {
                key: 'stateTransitionCoach',
                title: '状态切换主动教练推送',
                sub: '起床 / 工作 / 学习 / 生活 / 睡前 AI 实时回复并推送',
                on: push.stateTransitionCoach !== false,
              },
              {
                key: 'checkinNudge',
                title: '忘记打卡提醒',
                sub: '长时间没记录、计时忘了结束、没记睡眠时推送',
                on: push.checkinNudge !== false,
              },
            ] as const
          ).map((item) => (
            <div
              key={item.key}
              className="py-3 flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{item.title}</div>
                <div
                  className="text-[11px] mt-0.5 truncate"
                  style={{ color: 'var(--c-fg2)' }}
                >
                  {item.sub}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={item.on}
                onClick={() => {
                  playTactile('detent');
                  patchPush({ [item.key]: !item.on });
                }}
                className="w-11 h-6 rounded-full p-0.5 shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor: item.on
                    ? 'var(--c-signal)'
                    : 'var(--c-track)',
                }}
              >
                <span
                  className="block w-5 h-5 rounded-full transition-transform duration-200"
                  style={{
                    backgroundColor: '#FFFFFF',
                    transform: item.on ? 'translateX(20px)' : 'translateX(0px)',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.28)',
                  }}
                />
              </button>
            </div>
          ))}

          {push.danKoeInterrupts === true && (
            <div
              className="py-3 flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--c-line)' }}
            >
              <span className="text-[13px] font-medium">白天提醒时段</span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { label: '早起档', times: ['11:00', '14:30', '17:30'] },
                    { label: '晚起档', times: ['13:00', '16:00', '19:00'] },
                  ] as const
                ).map((preset) => {
                  const cur = (push.interruptTimes || []).join(',');
                  const active = cur === preset.times.join(',');
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        playTactile('detent');
                        patchPush({ interruptTimes: [...preset.times] });
                      }}
                      className={`h-7 px-2.5 rounded-full text-[11px] cursor-pointer ${
                        active ? 'key-solid font-medium' : 'key-cap'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 2.5 Pending AI Coach Scheduled Reminders */}
        {pendingReminders.length > 0 && (
          <div className="space-y-1.5">
            <div className="px-1 text-[11px]" style={{ color: 'var(--c-fg2)' }}>
              教练预约推送（{pendingReminders.length}）
            </div>
            <div
              className="well-tray rounded-[18px] divide-y px-4"
              style={{ borderColor: 'var(--c-line)' }}
            >
              {pendingReminders.map((rem) => (
                <div
                  key={rem.id}
                  className="py-2.5 flex items-center justify-between gap-2.5"
                  style={{ borderColor: 'var(--c-line)' }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[11px] font-chrono px-1.5 py-0.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: 'var(--c-track)',
                          color: 'var(--c-signal)',
                        }}
                      >
                        {rem.timeLabel}
                      </span>
                      <span className="text-[13px] font-medium truncate">
                        {rem.title}
                      </span>
                    </div>
                    <div
                      className="text-[11px] truncate mt-0.5"
                      style={{ color: 'var(--c-fg2)' }}
                    >
                      {rem.body}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`取消提醒 ${rem.title}`}
                    onClick={() => {
                      playTactile('soft');
                      deleteScheduledReminder(rem.id);
                      toast.success('已取消该提醒');
                    }}
                    className="w-7 h-7 rounded-full key-cap flex items-center justify-center shrink-0 cursor-pointer"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. Collapsible Advanced Section */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            className="w-full px-1 py-1 flex items-center justify-between text-[13px] cursor-pointer"
            style={{ color: 'var(--c-fg2)' }}
          >
            <span>高级</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${
                advancedOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {advancedOpen && (
            <div className="space-y-3">
              {/* Daily Cap */}
              <div className="well-tray rounded-[18px] px-4 py-3 flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium">每日上限</span>
                <div className="flex items-center gap-1">
                  {([0, 2, 4, 6] as const).map((cap) => {
                    const active = (push.maxPerDay ?? 0) === cap;
                    return (
                      <button
                        key={cap}
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          patchPush({
                            maxPerDay: cap,
                            ...(cap === 2 ? { danKoeInterrupts: false } : {}),
                          });
                        }}
                        className={`h-7 px-2.5 rounded-full text-[11px] font-chrono cursor-pointer ${
                          active ? 'key-solid font-medium' : 'key-cap'
                        }`}
                      >
                        {cap === 0 ? '无上限' : `${cap}次`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Lock-Screen Preview & Test */}
              <div className="space-y-2">
                <div className="well-tray rounded-[14px] p-1 grid grid-cols-3 gap-1">
                  {PUSH_SCENES.map((sc: PushScene) => {
                    const active = previewScene === sc;
                    const shortLabel =
                      sc === 'dan_koe_interrupt'
                        ? '白天'
                        : sc === 'coach_reminder'
                          ? '教练'
                        : PUSH_SCENE_LABELS[sc].slice(0, 2);
                    return (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => {
                          playTactile('detent');
                          setPreviewScene(sc);
                        }}
                        className={`h-7 rounded-[10px] text-[11px] cursor-pointer ${
                          active ? 'key-cap font-medium' : ''
                        }`}
                        style={{
                          color: active ? 'var(--c-fg)' : 'var(--c-fg2)',
                        }}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="key-cap rounded-[20px] p-3.5">
                  <div className="flex items-start gap-3">
                    <img
                      src={`${getAppBasePath()}icon-192.png`}
                      alt="Routine"
                      className="w-9 h-9 rounded-[10px] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium truncate">
                          {previewCopy.title}
                        </span>
                        <span
                          className="text-[11px] shrink-0"
                          style={{ color: 'var(--c-fg3)' }}
                        >
                          现在
                        </span>
                      </div>
                      <p
                        className="text-[11px] leading-snug mt-0.5"
                        style={{ color: 'var(--c-fg2)' }}
                      >
                        {previewCopy.body}
                      </p>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={sendingTest}
                  onClick={() => void handleSendTestPush()}
                  className="w-full h-10 rounded-full key-solid text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingTest ? '发送中…' : '发送测试'}</span>
                </button>
              </div>

              {/* iPhone Shortcuts */}
              <div className="well-tray rounded-[18px] p-3.5 space-y-2">
                <div className="text-[13px] font-medium">
                  iPhone 快捷指令
                </div>
                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: 'var(--c-fg2)' }}
                >
                  复制到快捷指令可一键打开对应操作
                </p>
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  {(
                    [
                      { action: 'wake_up', label: '打卡起床' },
                      { action: 'switch_work', label: '切入工作' },
                      { action: 'switch_learn', label: '切入学习' },
                      { action: 'open_backfill', label: '快速补记' },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.action}
                      type="button"
                      onClick={() => handleCopyShortcutUrl(btn.action)}
                      className="h-8 px-2.5 rounded-[12px] key-cap text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{btn.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
