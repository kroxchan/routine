import React, { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useRoutine, type NewAdjustmentInput } from '../../context/RoutineContext';
import type { IdentityProfile } from '../../types/routine';
import { generateDanKoePlan, isAIConfigured } from '../../utils/aiClient';
import { playTactile } from '../../utils/tactile';
import { BottomSheet } from './BottomSheet';

interface DanKoeSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenAIConfig?: () => void;
}

const DEFAULT_INTERRUPTS_TEXT = [
  '此刻你在做的事，正在靠近理想的自己，还是 5 年后最不想成为的自己？',
  '如果把今天过去两小时录下来，能看出你真正重视的目标吗？',
  '你是主动选择了现在的状态，还是顺着惯性和手机漂到了这里？',
].join('\n');

export const DanKoeSheet: React.FC<DanKoeSheetProps> = ({
  open,
  onOpenChange,
  onOpenAIConfig,
}) => {
  const { state, updateIdentity, completeWeeklyReview } = useRoutine();

  const [mode, setMode] = useState<'protocol' | 'wizard'>('protocol');

  // Manual / Protocol editing fields
  const [antiVision, setAntiVision] = useState<string>('');
  const [vision3Year, setVision3Year] = useState<string>('');
  const [identityStatement, setIdentityStatement] = useState<string>('');
  const [monthlyBoss, setMonthlyBoss] = useState<string>('');
  const [leversText, setLeversText] = useState<string>('');
  const [promptsText, setPromptsText] = useState<string>(DEFAULT_INTERRUPTS_TEXT);

  // 3-question AI wizard inputs
  const [qAnti, setQAnti] = useState<string>('');
  const [qVision, setQVision] = useState<string>('');
  const [qBoss, setQBoss] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [pendingStarterAdj, setPendingStarterAdj] =
    useState<NewAdjustmentInput | null>(null);
  const [adoptStarterAdj, setAdoptStarterAdj] = useState<boolean>(true);

  useEffect(() => {
    if (!open) return;
    const idn = state.settings.identity;
    setMode('protocol');
    setAntiVision(idn?.antiVision || '');
    setVision3Year(idn?.vision3Year || '');
    setIdentityStatement(idn?.identityStatement || '');
    setMonthlyBoss(idn?.monthlyBoss || '');
    setLeversText((idn?.dailyLevers || []).join('\n'));
    setPromptsText(
      idn?.interruptPrompts && idn.interruptPrompts.length > 0
        ? idn.interruptPrompts.join('\n')
        : DEFAULT_INTERRUPTS_TEXT,
    );
    setPendingStarterAdj(null);
  }, [open, state.settings.identity]);

  const handleGenerate = async () => {
    if (!qAnti.trim() || !qVision.trim() || !qBoss.trim()) {
      toast.info('先填完这 3 个问题');
      return;
    }
    if (!isAIConfigured()) {
      toast.info('先配置模型', {
        action: onOpenAIConfig
          ? {
              label: '去配置',
              onClick: () => {
                onOpenChange(false);
                onOpenAIConfig();
              },
            }
          : undefined,
      });
      return;
    }
    playTactile('tap');
    setGenerating(true);
    try {
      const res = await generateDanKoePlan(
        {
          antiVisionRaw: qAnti.trim(),
          visionRaw: qVision.trim(),
          bossRaw: qBoss.trim(),
        },
        state.settings,
      );
      setAntiVision(res.identity.antiVision);
      setVision3Year(res.identity.vision3Year);
      setIdentityStatement(res.identity.identityStatement);
      setMonthlyBoss(res.identity.monthlyBoss);
      setLeversText(res.identity.dailyLevers.join('\n'));
      setPromptsText(res.identity.interruptPrompts.join('\n'));
      setPendingStarterAdj(res.starterAdjustment);
      setAdoptStarterAdj(true);
      setMode('protocol');
      playTactile('complete');
      toast.success('已生成');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: { message?: string }; message?: string } } })
          ?.response?.data?.error?.message ||
        (err instanceof Error ? err.message : '生成失败');
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveProtocol = () => {
    if (!identityStatement.trim() && !antiVision.trim() && !monthlyBoss.trim()) {
      toast.info('至少填写一项');
      return;
    }
    const lines = (raw: string) =>
      raw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

    const profile: IdentityProfile = {
      antiVision: antiVision.trim(),
      vision3Year: vision3Year.trim(),
      identityStatement: identityStatement.trim(),
      monthlyBoss: monthlyBoss.trim(),
      dailyLevers: lines(leversText).slice(0, 5),
      interruptPrompts: lines(promptsText).slice(0, 6),
      updatedAt: new Date().toISOString(),
    };

    updateIdentity(profile);

    const practicingCount = state.adjustments.filter(
      (a) => a.status === 'practicing',
    ).length;
    if (
      pendingStarterAdj &&
      adoptStarterAdj &&
      practicingCount < state.settings.maxActiveAdjustments
    ) {
      completeWeeklyReview([pendingStarterAdj], '来自方向设定');
    }

    playTactile('complete');
    toast.success('已保存');
    onOpenChange(false);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="方向"
    >
      <div className="space-y-4 pt-1">
        {/* Segmented Switch */}
        <div
          className="p-1 rounded-full grid grid-cols-2 gap-1"
          style={{ backgroundColor: 'var(--c-track)' }}
        >
          <button
            type="button"
            onClick={() => {
              playTactile('detent');
              setMode('protocol');
            }}
            className={`h-8 rounded-full text-[13px] cursor-pointer ${
              mode === 'protocol' ? 'key-cap font-medium' : ''
            }`}
            style={{ color: mode === 'protocol' ? 'var(--c-fg)' : 'var(--c-fg2)' }}
          >
            编辑
          </button>
          <button
            type="button"
            onClick={() => {
              playTactile('detent');
              setMode('wizard');
            }}
            className={`h-8 rounded-full text-[13px] cursor-pointer ${
              mode === 'wizard' ? 'key-cap font-medium' : ''
            }`}
            style={{ color: mode === 'wizard' ? 'var(--c-fg)' : 'var(--c-fg2)' }}
          >
            AI 辅助
          </button>
        </div>

        {mode === 'wizard' ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[13px] font-medium px-1 block">
                1. 如果现状 5 年不变，最不能接受什么？
              </label>
              <textarea
                rows={2}
                value={qAnti}
                onChange={(e) => setQAnti(e.target.value)}
                placeholder="如：凌晨熬夜刷手机，想做的事一直拖着"
                className="field-input p-3 text-[13px] leading-relaxed resize-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[13px] font-medium px-1 block">
                2. 3 年后理想的状态是什么？
              </label>
              <textarea
                rows={2}
                value={qVision}
                onChange={(e) => setQVision(e.target.value)}
                placeholder="如：每天稳定早睡早起，白天专注做事，晚上有运动和休息时间"
                className="field-input p-3 text-[13px] leading-relaxed resize-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[13px] font-medium px-1 block">
                3. 这个月最重要的一件事？
              </label>
              <input
                type="text"
                value={qBoss}
                onChange={(e) => setQBoss(e.target.value)}
                placeholder="如：把入睡收拢到 00:30 前"
                className="field-input h-10 px-3 text-[13px]"
              />
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="w-full h-10 rounded-full key-solid text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {generating && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{generating ? '生成中…' : '生成'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <label
                className="text-[11px] px-1 block"
                style={{ color: 'var(--c-fg2)' }}
              >
                我想成为
              </label>
              <input
                type="text"
                value={identityStatement}
                onChange={(e) => setIdentityStatement(e.target.value)}
                placeholder="如：作息稳定、持续输出的人"
                className="field-input h-9 px-3 text-[13px]"
              />
            </div>

            <div className="space-y-1">
              <label
                className="text-[11px] px-1 block"
                style={{ color: 'var(--c-fg2)' }}
              >
                我不想变成
              </label>
              <textarea
                rows={2}
                value={antiVision}
                onChange={(e) => setAntiVision(e.target.value)}
                placeholder="如：长期熬夜、想做的事一直拖着"
                className="field-input p-2.5 text-[13px] leading-relaxed resize-none"
              />
            </div>

            <div className="space-y-1">
              <label
                className="text-[11px] px-1 block"
                style={{ color: 'var(--c-fg2)' }}
              >
                本月重点
              </label>
              <input
                type="text"
                value={monthlyBoss}
                onChange={(e) => setMonthlyBoss(e.target.value)}
                placeholder="如：稳住 11 点前起床"
                className="field-input h-9 px-3 text-[13px]"
              />
            </div>

            <div className="space-y-1">
              <label
                className="text-[11px] px-1 block"
                style={{ color: 'var(--c-fg2)' }}
              >
                每天先做（可选）
              </label>
              <textarea
                rows={2}
                value={leversText}
                onChange={(e) => setLeversText(e.target.value)}
                placeholder="每天先花 30 分钟推进本月重点"
                className="field-input p-2.5 text-[13px] leading-relaxed resize-none"
              />
            </div>

            <div className="space-y-1">
              <label
                className="text-[11px] px-1 block"
                style={{ color: 'var(--c-fg2)' }}
              >
                白天提醒文案
              </label>
              <textarea
                rows={3}
                value={promptsText}
                onChange={(e) => setPromptsText(e.target.value)}
                className="field-input p-2.5 text-[13px] leading-relaxed resize-none"
              />
            </div>

            {pendingStarterAdj && (
              <button
                type="button"
                onClick={() => {
                  playTactile('detent');
                  setAdoptStarterAdj((v) => !v);
                }}
                className="w-full well-tray rounded-[14px] p-3 flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium truncate">
                    同时加入习惯：{pendingStarterAdj.title}
                  </div>
                  <div
                    className="text-[11px] truncate"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    {pendingStarterAdj.cueWhen} → {pendingStarterAdj.actionThen}
                  </div>
                </div>
                <span
                  className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center ${
                    adoptStarterAdj ? 'key-solid' : 'key-cap'
                  }`}
                >
                  {adoptStarterAdj && <Check className="w-3 h-3" />}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveProtocol}
              className="w-full h-10 rounded-full key-solid text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>保存</span>
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
