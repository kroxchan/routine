import React, { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Check, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useRoutine } from '../../context/RoutineContext';
import { MODULE_KEYS, type ModuleKey, type TimeEntry } from '../../types/routine';
import { formatDuration, todayStr } from '../../utils/routineEngine';
import {
  isAIConfigured,
  parseNaturalLanguageLog,
  type ParsedTimeLogItem,
} from '../../utils/aiClient';
import { playTactile } from '../../utils/tactile';
import { BottomSheet } from './BottomSheet';
import { ENDEL_MODULE } from './RhythmDial';
import { MINERAL_TONE } from './DayDistributionBar';

interface BackfillSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenAIConfig?: () => void;
}

const QUICK_DURATIONS: readonly { label: string; minutes: number }[] = [
  { label: '过去 30m', minutes: 30 },
  { label: '过去 1h', minutes: 60 },
  { label: '过去 1.5h', minutes: 90 },
  { label: '过去 2h', minutes: 120 },
];

function buildEntryIsoRange(
  dateStr: string,
  category: ModuleKey,
  startHHMM: string,
  endHHMM: string,
  forceCrossMidnight?: boolean,
): { startAt: string; endAt: string } {
  const endCandidate = dayjs(`${dateStr} ${endHHMM}:00`);
  let startCandidate = dayjs(`${dateStr} ${startHHMM}:00`);
  if (
    !endCandidate.isAfter(startCandidate) &&
    (category === 'sleep' || forceCrossMidnight)
  ) {
    startCandidate = startCandidate.subtract(1, 'day');
  } else if (!endCandidate.isAfter(startCandidate)) {
    // Same-day range: if end <= start for non-sleep, clamp end 30m after start
    const adjustedEnd = startCandidate.add(30, 'minute');
    return {
      startAt: startCandidate.toISOString(),
      endAt: adjustedEnd.toISOString(),
    };
  }
  return {
    startAt: startCandidate.toISOString(),
    endAt: endCandidate.toISOString(),
  };
}

export const BackfillSheet: React.FC<BackfillSheetProps> = ({
  open,
  onOpenChange,
  onOpenAIConfig,
}) => {
  const {
    state,
    upsertTimeEntry,
    batchUpsertTimeEntries,
    deleteTimeEntry,
  } = useRoutine();

  const today = todayStr();

  // AI NL backfill state
  const [nlText, setNlText] = useState<string>('');
  const [parsingAi, setParsingAi] = useState<boolean>(false);
  const [aiPreview, setAiPreview] = useState<ParsedTimeLogItem[] | null>(null);

  // Manual backfill state
  const [category, setCategory] = useState<ModuleKey>('work');
  const [startHHMM, setStartHHMM] = useState<string>('10:00');
  const [endHHMM, setEndHHMM] = useState<string>('12:00');
  const [note, setNote] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    const now = dayjs();
    setEndHHMM(now.format('HH:mm'));
    setStartHHMM(now.subtract(1, 'hour').format('HH:mm'));
    setNote('');
    setAiPreview(null);
  }, [open]);

  const todayTimeline = useMemo(() => {
    const dayStart = dayjs(`${today} 00:00:00`).valueOf();
    const dayEnd = dayjs(`${today} 24:00:00`).valueOf();
    return state.timeEntries
      .filter((e: TimeEntry) => {
        if (e.endAt === null) return true;
        if (e.category === 'sleep' && dayjs(e.endAt).format('YYYY-MM-DD') === today) {
          return true;
        }
        const s = dayjs(e.startAt).valueOf();
        const en = dayjs(e.endAt).valueOf();
        return en > dayStart && s < dayEnd;
      })
      .slice()
      .sort(
        (a: TimeEntry, b: TimeEntry) =>
          dayjs(a.startAt).valueOf() - dayjs(b.startAt).valueOf(),
      );
  }, [state.timeEntries, today]);

  const dimNameMap = useMemo(() => {
    const map = new Map<string, string>();
    state.lifeDimensions.forEach((d) => map.set(d.id, d.nameZh));
    return map;
  }, [state.lifeDimensions]);

  const handleQuickDuration = (minutes: number) => {
    playTactile('detent');
    const now = dayjs();
    setEndHHMM(now.format('HH:mm'));
    setStartHHMM(now.subtract(minutes, 'minute').format('HH:mm'));
  };

  const handleManualSubmit = () => {
    if (!/^\d{2}:\d{2}$/.test(startHHMM) || !/^\d{2}:\d{2}$/.test(endHHMM)) {
      toast.info('请选择有效的起止时间');
      return;
    }
    const { startAt, endAt } = buildEntryIsoRange(
      today,
      category,
      startHHMM,
      endHHMM,
    );
    playTactile('complete');
    upsertTimeEntry({
      category,
      startAt,
      endAt,
      source: 'backfill',
      note: note.trim() || undefined,
    });
    toast.success('已添加');
    setNote('');
  };

  const handleParseAi = async () => {
    if (!nlText.trim()) return;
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
    setParsingAi(true);
    try {
      const items = await parseNaturalLanguageLog(
        nlText,
        today,
        dayjs().format('HH:mm'),
      );
      setAiPreview(items);
      playTactile('complete');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: { message?: string }; message?: string } } })
          ?.response?.data?.error?.message ||
        (err instanceof Error ? err.message : '解析失败');
      toast.error(msg);
    } finally {
      setParsingAi(false);
    }
  };

  const handleConfirmAiPreview = () => {
    if (!aiPreview || aiPreview.length === 0) return;
    const payload = aiPreview.map((item) => {
      const { startAt, endAt } = buildEntryIsoRange(
        today,
        item.category,
        item.startHHMM,
        item.endHHMM,
        item.crossMidnightStart,
      );
      return {
        category: item.category,
        startAt,
        endAt,
        source: 'backfill' as const,
        note: item.note,
      };
    });
    const count = batchUpsertTimeEntries(payload);
    playTactile('complete');
    toast.success(`已补记 ${count} 段`);
    setAiPreview(null);
    setNlText('');
  };

  const crossesMidnight =
    category === 'sleep' && startHHMM >= endHHMM;

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="补记"
    >
      <div className="space-y-4 pt-1">
        {/* 1. AI One-Sentence Backfill */}
        <section className="well-tray rounded-[18px] p-3.5 space-y-2.5">
          <div className="text-[13px] font-medium">一句话补记</div>

          <div className="flex gap-2">
            <input
              type="text"
              value={nlText}
              onChange={(e) => setNlText(e.target.value)}
              placeholder="例如：10点到12点开会"
              className="field-input h-9 px-3 text-[13px] flex-1"
            />
            <button
              type="button"
              disabled={parsingAi || !nlText.trim()}
              onClick={() => void handleParseAi()}
              className="h-9 px-3.5 rounded-[12px] key-cap text-[13px] font-medium shrink-0 flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              {parsingAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <span>解析</span>
              )}
            </button>
          </div>

          {aiPreview && aiPreview.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="space-y-1.5">
                {aiPreview.map((item, idx) => (
                  <div
                    key={`${item.category}_${idx}`}
                    className="flex items-center justify-between px-3 py-2 rounded-[12px] text-[13px]"
                    style={{ backgroundColor: 'var(--c-track)' }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: MINERAL_TONE[item.category] }}
                      />
                      <span className="font-medium shrink-0">
                        {ENDEL_MODULE[item.category].label}
                      </span>
                      {item.note && (
                        <span
                          className="truncate"
                          style={{ color: 'var(--c-fg2)' }}
                        >
                          · {item.note}
                        </span>
                      )}
                    </div>
                    <span className="font-chrono shrink-0 ml-2">
                      {item.crossMidnightStart ? '昨 ' : ''}
                      {item.startHHMM}–{item.endHHMM}
                    </span>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleConfirmAiPreview}
                className="w-full h-9 rounded-full key-solid text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>添加 {aiPreview.length} 段</span>
              </button>
            </div>
          )}
        </section>

        {/* 2. Manual Quick Backfill */}
        <section className="well-tray rounded-[18px] p-3.5 space-y-3">
          <div className="text-[13px] font-medium">手动添加</div>

          <div
            className="p-1 rounded-[14px] grid grid-cols-4 gap-1"
            style={{ backgroundColor: 'var(--c-track)' }}
          >
            {MODULE_KEYS.map((key) => {
              const active = category === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    playTactile('detent');
                    setCategory(key);
                  }}
                  className={`h-8 rounded-[10px] text-[13px] flex items-center justify-center gap-1.5 cursor-pointer ${
                    active ? 'key-cap font-medium' : ''
                  }`}
                  style={{ color: active ? 'var(--c-fg)' : 'var(--c-fg2)' }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: MINERAL_TONE[key] }}
                  />
                  <span>{ENDEL_MODULE[key].label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {QUICK_DURATIONS.map((q) => (
              <button
                key={q.minutes}
                type="button"
                onClick={() => handleQuickDuration(q.minutes)}
                className="h-8 rounded-[10px] key-cap text-[11px] font-chrono cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px]" style={{ color: 'var(--c-fg2)' }}>
                  开始
                </span>
                {crossesMidnight && (
                  <span className="text-[11px]" style={{ color: 'var(--c-signal)' }}>
                    昨晚起
                  </span>
                )}
              </div>
              <input
                type="time"
                value={startHHMM}
                onChange={(e) => setStartHHMM(e.target.value)}
                className="field-input h-9 px-3 text-[13px] font-chrono w-full min-w-0 max-w-full box-border appearance-none"
              />
            </div>
            <div className="space-y-1 min-w-0">
              <span className="text-[11px] px-1 block" style={{ color: 'var(--c-fg2)' }}>
                结束
              </span>
              <input
                type="time"
                value={endHHMM}
                onChange={(e) => setEndHHMM(e.target.value)}
                className="field-input h-9 px-3 text-[13px] font-chrono w-full min-w-0 max-w-full box-border appearance-none"
              />
            </div>
          </div>

          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="备注"
            className="field-input h-9 px-3 text-[13px]"
          />

          <button
            type="button"
            onClick={handleManualSubmit}
            className="w-full h-9 rounded-full key-solid text-[13px] font-medium cursor-pointer"
          >
            添加
          </button>
        </section>

        {/* 3. Today's Timeline & Delete */}
        <section className="space-y-2 pb-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[13px]" style={{ color: 'var(--c-fg2)' }}>
              今日记录（{todayTimeline.length}）
            </span>
          </div>

          {todayTimeline.length === 0 ? (
            <div
              className="well-tray rounded-[16px] px-4 py-3 text-[13px]"
              style={{ color: 'var(--c-fg3)' }}
            >
              今天还没有记录
            </div>
          ) : (
            <div
              className="well-tray rounded-[18px] divide-y px-3.5"
              style={{ borderColor: 'var(--c-line)' }}
            >
              {todayTimeline.map((entry: TimeEntry) => {
                const startD = dayjs(entry.startAt);
                const endD = entry.endAt ? dayjs(entry.endAt) : dayjs();
                const durMin = Math.max(1, endD.diff(startD, 'minute'));
                const dimLabel = entry.lifeDimensionId
                  ? dimNameMap.get(entry.lifeDimensionId)
                  : undefined;
                const subtitle = entry.note || dimLabel;
                return (
                  <div
                    key={entry.id}
                    className="py-2.5 flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--c-line)' }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: MINERAL_TONE[entry.category] }}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium flex items-center gap-1.5">
                          <span>{ENDEL_MODULE[entry.category].label}</span>
                          {subtitle && (
                            <span
                              className="text-[11px] font-normal truncate"
                              style={{ color: 'var(--c-fg2)' }}
                            >
                              · {subtitle}
                            </span>
                          )}
                        </div>
                        <div
                          className="text-[11px] font-chrono"
                          style={{ color: 'var(--c-fg3)' }}
                        >
                          {startD.format('M/D') !== dayjs(today).format('M/D')
                            ? '昨 '
                            : ''}
                          {startD.format('HH:mm')}–
                          {entry.endAt ? endD.format('HH:mm') : '进行中'} ·{' '}
                          {formatDuration(durMin)}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-label="删除此条记录"
                      onClick={() => {
                        playTactile('soft');
                        deleteTimeEntry(entry.id);
                        toast.success('已删除');
                      }}
                      className="w-7 h-7 rounded-full key-cap flex items-center justify-center shrink-0 cursor-pointer"
                      style={{ color: 'var(--c-fg2)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </BottomSheet>
  );
};
