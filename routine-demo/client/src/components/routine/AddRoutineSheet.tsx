import React, { useState } from 'react';
import { toast } from 'sonner';
import { BottomSheet } from './BottomSheet';
import {
  useRoutine,
  type NewAdjustmentInput,
} from '../../context/RoutineContext';
import type {
  Adjustment,
  AdjustmentCheckType,
  ModuleKey,
} from '../../types/routine';
import { playTactile } from '../../utils/tactile';

interface AddRoutineSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}

type TemplateKind = 'wake' | 'bed' | 'workEnd' | 'learn' | 'manual';

interface TemplateSpec {
  id: TemplateKind;
  label: string;
  module: ModuleKey;
  checkType: AdjustmentCheckType;
  choices: readonly string[];
  defaultVal: string;
}

const TEMPLATES: readonly TemplateSpec[] = [
  {
    id: 'wake',
    label: '固定起床',
    module: 'sleep',
    checkType: 'wakeBefore',
    choices: ['07:30', '08:00', '08:15', '08:30', '09:00', '09:30'],
    defaultVal: '08:15',
  },
  {
    id: 'bed',
    label: '按时入睡',
    module: 'sleep',
    checkType: 'bedBefore',
    choices: ['22:30', '23:00', '23:30', '00:00'],
    defaultVal: '23:30',
  },
  {
    id: 'workEnd',
    label: '准点下班',
    module: 'work',
    checkType: 'workEndBefore',
    choices: ['18:00', '18:30', '19:00', '19:30'],
    defaultVal: '18:30',
  },
  {
    id: 'learn',
    label: '每日学习',
    module: 'learn',
    checkType: 'learnMinutes',
    choices: ['15', '20', '30', '45', '60'],
    defaultVal: '30',
  },
  {
    id: 'manual',
    label: '自定义习惯',
    module: 'life',
    checkType: 'manual',
    choices: ['起床后喝一杯温水', '每天散步 20 分钟', '睡前不刷短视频'],
    defaultVal: '',
  },
];

export function describeRoutineRule(adj: Adjustment): string {
  if (adj.checkType === 'wakeBefore') {
    return `自动记录：${adj.targetValue} 前起床`;
  }
  if (adj.checkType === 'bedBefore') {
    return `自动记录：${adj.targetValue} 前入睡`;
  }
  if (adj.checkType === 'workEndBefore') {
    return `自动记录：工作日 ${adj.targetValue} 前下班`;
  }
  if (adj.checkType === 'learnMinutes') {
    return `自动记录：每天学习 ${adj.targetValue} 分钟`;
  }
  if (adj.checkType === 'lifeDimension') {
    return '自动记录：今日生活分类';
  }
  return '手动打卡';
}

export const AddRoutineSheet: React.FC<AddRoutineSheetProps> = ({
  open,
  onOpenChange,
  onCreated,
}) => {
  const { state, completeWeeklyReview } = useRoutine();
  const [kind, setKind] = useState<TemplateKind>('wake');
  const [val, setVal] = useState<string>('08:15');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [cueWhen, setCueWhen] = useState<string>('');

  const practicingCount = state.adjustments.filter(
    (a: Adjustment) => a.status === 'practicing'
  ).length;
  const atLimit = practicingCount >= state.settings.maxActiveAdjustments;

  const tpl = TEMPLATES.find((t) => t.id === kind) ?? TEMPLATES[0];

  const handleSelectKind = (next: TemplateSpec) => {
    playTactile('detent');
    setKind(next.id);
    setVal(next.defaultVal);
    setCueWhen('');
  };

  const buildPayload = (): NewAdjustmentInput | null => {
    if (kind === 'wake') {
      return {
        title: `每天 ${val} 前起床`,
        module: 'sleep',
        checkType: 'wakeBefore',
        targetValue: val,
        cueWhen: cueWhen.trim() || `当 ${val} 闹钟响起`,
        actionThen: '不刷手机，立刻起身拉开窗帘',
      };
    }
    if (kind === 'bed') {
      return {
        title: `每晚 ${val} 前准备入睡`,
        module: 'sleep',
        checkType: 'bedBefore',
        targetValue: val,
        cueWhen: cueWhen.trim() || `当晚上 ${val} 到达`,
        actionThen: '放下手机，调暗灯光准备休息',
      };
    }
    if (kind === 'workEnd') {
      return {
        title: `工作日 ${val} 前结束工作`,
        module: 'work',
        checkType: 'workEndBefore',
        targetValue: val,
        cueWhen: cueWhen.trim() || `当 ${val} 到点`,
        actionThen: '写下明日待办后合上电脑',
      };
    }
    if (kind === 'learn') {
      return {
        title: `每天专注学习 ${val} 分钟`,
        module: 'learn',
        checkType: 'learnMinutes',
        targetValue: val,
        cueWhen: cueWhen.trim() || '当晚饭收拾完',
        actionThen: `点开学习计时专注 ${val} 分钟`,
      };
    }
    const clean = customTitle.trim();
    if (!clean) {
      toast.info('先输入习惯名称');
      return null;
    }
    return {
      title: clean,
      module: 'life',
      checkType: 'manual',
      targetValue: '1',
      cueWhen: cueWhen.trim() || '每天固定时间点',
      actionThen: clean,
    };
  };

  const previewRule = (() => {
    if (kind === 'wake') return `自动记录：${val} 前起床`;
    if (kind === 'bed') return `自动记录：${val} 前入睡`;
    if (kind === 'workEnd') return `自动记录：工作日 ${val} 前下班`;
    if (kind === 'learn') return `自动记录：每天学习 ${val} 分钟`;
    return '手动打卡';
  })();

  const handleSubmit = () => {
    if (atLimit) {
      toast.info(`最多同时练 ${state.settings.maxActiveAdjustments} 个`);
      return;
    }
    const payload = buildPayload();
    if (!payload) return;
    playTactile('complete');
    completeWeeklyReview([payload]);
    setCustomTitle('');
    setCueWhen('');
    onOpenChange(false);
    onCreated?.();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="添加习惯"
      description={`${practicingCount}/${state.settings.maxActiveAdjustments}`}
    >
      <div className="space-y-4 pt-1">
        {/* 1. Pick Routine Type */}
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATES.map((t) => {
            const active = kind === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectKind(t)}
                className={`h-8 px-3.5 rounded-full text-[13px] cursor-pointer ${
                  active ? 'key-solid font-medium' : 'key-cap'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* 2. Pick Target Value or Custom Input */}
        {kind !== 'manual' ? (
          <div className="space-y-2">
            <div className="text-[11px]" style={{ color: 'var(--c-fg2)' }}>
              {kind === 'learn' ? '每天目标时长（分钟）' : '目标时间'}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {tpl.choices.map((c) => {
                const active = val === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      playTactile('detent');
                      setVal(c);
                    }}
                    className={`h-10 rounded-[14px] text-[13px] font-chrono cursor-pointer ${
                      active ? 'key-solid font-medium' : 'key-cap'
                    }`}
                  >
                    {kind === 'learn' ? `${c} 分钟` : c}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {tpl.choices.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    playTactile('detent');
                    setCustomTitle(sample);
                  }}
                  className={`px-3 py-1.5 rounded-full text-[13px] cursor-pointer ${
                    customTitle === sample ? 'key-solid' : 'key-cap'
                  }`}
                >
                  {sample}
                </button>
              ))}
            </div>
            <input
              value={customTitle}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setCustomTitle(e.target.value)
              }
              placeholder="比如：睡前不刷手机"
              className="field-input h-10 px-3.5 text-[13px]"
            />
          </div>
        )}

        {/* 3. Optional Anchor */}
        <div className="space-y-1.5">
          <div className="text-[11px]" style={{ color: 'var(--c-fg2)' }}>
            什么时候做
          </div>
          <input
            value={cueWhen}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setCueWhen(e.target.value)
            }
            placeholder="例如：洗漱完 / 晚饭后"
            className="field-input h-10 px-3.5 text-[13px]"
          />
        </div>

        {/* 4. Stabilization Rule */}
        <div
          className="well-tray rounded-[14px] p-3 text-[11px] leading-relaxed space-y-1"
          style={{ color: 'var(--c-fg2)' }}
        >
          <div>{previewRule}</div>
          <div style={{ color: 'var(--c-fg3)' }}>
            连续 3 周、完成率 80% 以上即算养成
          </div>
        </div>

        <button
          type="button"
          onClick={handleSubmit}
          className="w-full h-11 rounded-full key-solid text-[15px] font-medium cursor-pointer"
        >
          开始练
        </button>
      </div>
    </BottomSheet>
  );
};
