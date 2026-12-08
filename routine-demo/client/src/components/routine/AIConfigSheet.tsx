import React, { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  AI_PROVIDER_PRESETS,
  loadAIConfig,
  saveAIConfig,
  testAIConnection,
  type AIConfig,
} from '../../utils/aiClient';
import { playTactile } from '../../utils/tactile';
import { BottomSheet } from './BottomSheet';

interface AIConfigSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (cfg: AIConfig) => void;
}

export const AIConfigSheet: React.FC<AIConfigSheetProps> = ({
  open,
  onOpenChange,
  onSaved,
}) => {
  const [cfg, setCfg] = useState<AIConfig>(() => loadAIConfig());
  const [testing, setTesting] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setCfg(loadAIConfig());
    }
  }, [open]);

  const activePreset =
    AI_PROVIDER_PRESETS.find((p) => p.id === cfg.providerId) ??
    AI_PROVIDER_PRESETS[0];

  const handleSelectPreset = (presetId: AIConfig['providerId']) => {
    playTactile('detent');
    const found = AI_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setCfg((prev) => ({
      ...prev,
      providerId: found.id,
      baseUrl: found.baseUrl,
      model: found.defaultModel || prev.model,
    }));
  };

  const handleSave = () => {
    const cleaned: AIConfig = {
      ...cfg,
      baseUrl: cfg.baseUrl.trim(),
      model: cfg.model.trim(),
      apiKey: cfg.apiKey.trim(),
    };
    saveAIConfig(cleaned);
    playTactile('complete');
    toast.success('已保存');
    onSaved?.(cleaned);
    onOpenChange(false);
  };

  const handleTest = async () => {
    const cleaned: AIConfig = {
      ...cfg,
      baseUrl: cfg.baseUrl.trim(),
      model: cfg.model.trim(),
      apiKey: cfg.apiKey.trim(),
    };
    if (!cleaned.apiKey || !cleaned.model || !cleaned.baseUrl.startsWith('https://')) {
      toast.info('请填写完整配置');
      return;
    }
    playTactile('tap');
    setTesting(true);
    try {
      await testAIConnection(cleaned);
      saveAIConfig(cleaned);
      playTactile('complete');
      toast.success('连接成功');
      onSaved?.(cleaned);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: { message?: string }; message?: string } } })
          ?.response?.data?.error?.message ||
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        (err instanceof Error ? err.message : '连接失败');
      toast.error(msg);
    } finally {
      setTesting(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="模型"
    >
      <div className="space-y-4 pt-1">
        <div className="space-y-1.5">
          <div className="text-[11px] px-1" style={{ color: 'var(--c-fg2)' }}>
            服务商
          </div>
          <div className="flex flex-wrap gap-1.5">
            {AI_PROVIDER_PRESETS.map((preset) => {
              const active = cfg.providerId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`h-8 px-3 rounded-full text-[13px] cursor-pointer ${
                    active ? 'key-solid font-medium' : 'key-cap'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="text-[11px] px-1" style={{ color: 'var(--c-fg3)' }}>
            {activePreset.hint}
          </div>
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <label
              className="text-[11px] px-1 block"
              style={{ color: 'var(--c-fg2)' }}
            >
              Base URL
            </label>
            <input
              type="url"
              value={cfg.baseUrl}
              onFocus={(e) =>
                e.currentTarget.scrollIntoView({
                  block: 'center',
                  behavior: 'smooth',
                })
              }
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, baseUrl: e.target.value }))
              }
              placeholder="https://api.deepseek.com/v1"
              className="field-input h-10 px-3.5 text-[16px] md:text-[13px] font-chrono"
            />
          </div>

          <div className="space-y-1">
            <label
              className="text-[11px] px-1 block"
              style={{ color: 'var(--c-fg2)' }}
            >
              模型名
            </label>
            <input
              type="text"
              value={cfg.model}
              onFocus={(e) =>
                e.currentTarget.scrollIntoView({
                  block: 'center',
                  behavior: 'smooth',
                })
              }
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, model: e.target.value }))
              }
              placeholder={activePreset.modelPlaceholder}
              className="field-input h-10 px-3.5 text-[16px] md:text-[13px] font-chrono"
            />
          </div>

          <div className="space-y-1">
            <label
              className="text-[11px] px-1 block"
              style={{ color: 'var(--c-fg2)' }}
            >
              API Key
            </label>
            <input
              type="password"
              value={cfg.apiKey}
              onFocus={(e) =>
                e.currentTarget.scrollIntoView({
                  block: 'center',
                  behavior: 'smooth',
                })
              }
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, apiKey: e.target.value }))
              }
              placeholder="sk-..."
              autoComplete="off"
              className="field-input h-10 px-3.5 text-[16px] md:text-[13px] font-chrono"
            />
          </div>
        </div>

        <div
          className="px-1 text-[11px]"
          style={{ color: 'var(--c-fg3)' }}
        >
          Key 只保存在本机
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="flex-1 h-10 rounded-full key-cap text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{testing ? '测试中…' : '测试连接'}</span>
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
