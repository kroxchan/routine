import React, { useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  COACH_SOUL_PRESETS,
  generateCoachSoulPrompt,
} from '../../agent/soulPresets';
import { useRoutine } from '../../context/RoutineContext';
import type { CoachSoulPreset } from '../../types/routine';
import { isAIConfigured } from '../../utils/aiClient';
import { playTactile } from '../../utils/tactile';
import { BottomSheet } from './BottomSheet';

interface CoachSoulSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenAIConfig?: () => void;
}

export const CoachSoulSheet: React.FC<CoachSoulSheetProps> = ({
  open,
  onOpenChange,
  onOpenAIConfig,
}) => {
  const { state, updateCoachSoul } = useRoutine();
  const savedSoul = state.settings.coachSoul;

  const [preset, setPreset] = useState<CoachSoulPreset>(
    savedSoul?.preset ?? 'sharp',
  );
  const [customPrompt, setCustomPrompt] = useState<string>(
    savedSoul?.customPrompt ?? '',
  );
  const [rawIdea, setRawIdea] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setPreset(savedSoul?.preset ?? 'sharp');
      setCustomPrompt(savedSoul?.customPrompt ?? '');
      setRawIdea('');
    }
  }, [open, savedSoul?.customPrompt, savedSoul?.preset]);

  const handleGenerate = async () => {
    const idea = (rawIdea.trim() || customPrompt.trim()).trim();
    if (!idea) {
      toast.info('先写几句希望的语气');
      return;
    }
    if (!isAIConfigured()) {
      toast.info('先配置模型');
      onOpenChange(false);
      onOpenAIConfig?.();
      return;
    }
    playTactile('tap');
    setGenerating(true);
    try {
      const generated = await generateCoachSoulPrompt(idea);
      setCustomPrompt(generated);
      if (preset === 'sharp' && !rawIdea.trim()) {
        setPreset('custom');
      }
      playTactile('complete');
      toast.success('已生成');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : '生成失败';
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleReset = () => {
    playTactile('soft');
    setPreset('sharp');
    setCustomPrompt('');
    updateCoachSoul({
      preset: 'sharp',
      customPrompt: undefined,
      updatedAt: new Date().toISOString(),
    });
    toast.success('已恢复默认');
    onOpenChange(false);
  };

  const handleSave = () => {
    const cleanedCustom = customPrompt.trim().slice(0, 300);
    if (preset === 'custom' && !cleanedCustom) {
      toast.info('先填写补充要求');
      return;
    }
    playTactile('complete');
    updateCoachSoul({
      preset,
      customPrompt: cleanedCustom || undefined,
      updatedAt: new Date().toISOString(),
    });
    toast.success('已保存');
    onOpenChange(false);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="教练风格"
      description="也可直接在对话里告诉教练怎么调整语气"
    >
      <div className="space-y-4 pt-1">
        {/* 1. 3 Built-in Presets */}
        <div className="space-y-1.5">
          <div className="text-[11px] px-1" style={{ color: 'var(--c-fg2)' }}>
            风格
          </div>
          <div className="space-y-1.5">
            {COACH_SOUL_PRESETS.map((item) => {
              const active = preset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    playTactile('detent');
                    setPreset(item.id);
                  }}
                  className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left cursor-pointer ${
                    active ? 'key-solid' : 'well-tray'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium">{item.label}</div>
                    <div
                      className="text-[11px] mt-0.5 truncate"
                      style={{
                        opacity: active ? 0.85 : 1,
                        color: active ? 'inherit' : 'var(--c-fg2)',
                      }}
                    >
                      {item.tagline}
                    </div>
                  </div>
                  {active && <Check className="w-4 h-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. AI Generator + Custom Textarea */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px]" style={{ color: 'var(--c-fg2)' }}>
              补充要求
            </span>
            <span className="text-[11px] font-chrono" style={{ color: 'var(--c-fg3)' }}>
              {customPrompt.length}/300
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={rawIdea}
              onChange={(e) => setRawIdea(e.target.value)}
              placeholder="例如：叫我阿杰，先说结论"
              className="field-input h-9 px-3 text-[13px] flex-1"
            />
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="h-9 px-3 rounded-[12px] key-cap text-[13px] font-medium flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
            >
              {generating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{generating ? '生成中…' : '帮我写'}</span>
            </button>
          </div>

          <textarea
            rows={3}
            maxLength={300}
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            placeholder="例如：叫我阿杰；每次先用 1 句话点破数据，再给 1 个小动作"
            className="field-input w-full px-3.5 py-2.5 text-[13px] leading-relaxed resize-none"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={handleReset}
            className="h-10 px-4 rounded-full key-cap text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>恢复默认</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex-1 h-10 rounded-full key-solid text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>保存</span>
          </button>
        </div>
      </div>
    </BottomSheet>
  );
};
