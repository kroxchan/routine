import React, { useMemo, useState } from 'react';
import { Check, ChevronRight, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  useRoutine,
  type NewAdjustmentInput,
} from '../context/RoutineContext';
import {
  type Adjustment,
  type AdjustmentCheck,
  type RecommendedOption,
} from '../types/routine';
import {
  computeWeeklyMetrics,
  generateRecommendations,
  getAdjustmentStats,
  todayStr,
} from '../utils/routineEngine';
import { playTactile } from '../utils/tactile';
import { BottomSheet } from '../components/routine/BottomSheet';
import {
  AddRoutineSheet,
  describeRoutineRule,
} from '../components/routine/AddRoutineSheet';

function buildDefaultCue(rec: RecommendedOption): string {
  if (rec.checkType === 'wakeBefore') return `当 ${rec.targetValue} 闹钟响起`;
  if (rec.checkType === 'bedBefore') return `当晚上 ${rec.targetValue} 到达`;
  if (rec.checkType === 'workEndBefore') return `当 ${rec.targetValue} 到点`;
  if (rec.checkType === 'learnMinutes') return '当晚饭收拾完';
  if (rec.checkType === 'lifeDimension') return '当周末或晚间空闲时';
  return '当固定锚点触发时';
}

export const HabitsPage: React.FC = () => {
  const {
    state,
    updateAdjustment,
    deleteAdjustment,
    stabilizeAdjustment,
    rollbackAdjustment,
    completeWeeklyReview,
    toggleManualAdjustmentCheck,
  } = useRoutine();

  const today = todayStr();
  const practicing = state.adjustments.filter(
    (a: Adjustment) => a.status === 'practicing',
  );
  const stabilized = state.adjustments.filter(
    (a: Adjustment) => a.status === 'stabilized',
  );

  const metrics = useMemo(
    () => computeWeeklyMetrics(today, state),
    [today, state],
  );
  const recommendations = useMemo<RecommendedOption[]>(
    () => generateRecommendations(metrics, state),
    [metrics, state],
  );

  const [addOpen, setAddOpen] = useState<boolean>(false);
  const [selectedAdj, setSelectedAdj] = useState<Adjustment | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editCueWhen, setEditCueWhen] = useState<string>('');
  const [editActionThen, setEditActionThen] = useState<string>('');

  const openDetail = (adj: Adjustment) => {
    setSelectedAdj(adj);
    setEditTitle(adj.title);
    setEditCueWhen(adj.cueWhen);
    setEditActionThen(adj.actionThen);
  };

  const handleDelete = (adj: Adjustment) => {
    playTactile('soft');
    deleteAdjustment(adj.id);
    if (selectedAdj?.id === adj.id) {
      setSelectedAdj(null);
    }
    toast.success(`已删除「${adj.title}」`);
  };

  const handleAdoptRecommendation = (rec: RecommendedOption) => {
    const payload: NewAdjustmentInput = {
      title: rec.title,
      module: rec.module,
      checkType: rec.checkType,
      targetValue: rec.targetValue,
      cueWhen: buildDefaultCue(rec),
      actionThen: rec.defaultActionThen,
      previousStepId: rec.previousStepId,
    };
    playTactile('complete');
    completeWeeklyReview([payload]);
    toast.success(`已开始练「${rec.title}」`);
  };

  const selectedStats = selectedAdj
    ? getAdjustmentStats(selectedAdj, today, state)
    : null;
  const selectedDoneToday = Boolean(
    selectedAdj &&
      state.adjustmentChecks.some(
        (c: AdjustmentCheck) =>
          c.adjustmentId === selectedAdj.id && c.date === today && c.done,
      ),
  );
  const canStabilizeSelected = Boolean(
    selectedAdj &&
      selectedAdj.status === 'practicing' &&
      selectedStats &&
      selectedStats.last28Rate >= 80 &&
      selectedStats.practicedWeeks >= 3,
  );

  return (
    <div
      data-scrollable="true"
      className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto overscroll-contain no-scrollbar pb-2"
      style={{ color: 'var(--c-fg)' }}
    >
      {/* 1. Quiet Header */}
      <header className="shrink-0 flex items-center justify-between pt-0.5">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-[20px] font-medium tracking-[-0.02em] leading-none">
            习惯
          </h1>
          <span
            className="text-[12px] font-chrono"
            style={{ color: 'var(--c-fg2)' }}
          >
            在练 {practicing.length} · 已养成 {stabilized.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="h-7 px-2.5 rounded-full key-cap text-[12px] font-medium flex items-center gap-1 cursor-pointer active:opacity-70"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>添加</span>
        </button>
      </header>

      {/* 2. Practicing Habits */}
      <section className="space-y-2">
        <div className="px-1 text-[11px]" style={{ color: 'var(--c-fg2)' }}>
          正在练习
        </div>
        {practicing.length === 0 ? (
          <div
            className="well-tray rounded-[18px] px-4 py-4 text-[13px] leading-relaxed"
            style={{ color: 'var(--c-fg2)' }}
          >
            还没有在练的习惯。点右上角「添加」，或在教练对话里直接定制一条。
          </div>
        ) : (
          <div className="space-y-2.5">
            {practicing.map((adj: Adjustment) => {
              const stats = getAdjustmentStats(adj, today, state);
              const weekStep = Math.min(3, Math.max(1, stats.practicedWeeks));
              const canStabilize =
                stats.last28Rate >= 80 && stats.practicedWeeks >= 3;
              const doneToday = state.adjustmentChecks.some(
                (c: AdjustmentCheck) =>
                  c.adjustmentId === adj.id && c.date === today && c.done,
              );

              return (
                <div
                  key={adj.id}
                  className="well-tray rounded-[18px] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openDetail(adj)}
                      className="min-w-0 flex-1 text-left cursor-pointer active:opacity-70"
                    >
                      <div className="text-[15px] font-medium truncate">
                        {adj.title}
                      </div>
                      <div
                        className="text-[11px] truncate mt-0.5"
                        style={{ color: 'var(--c-fg2)' }}
                      >
                        {describeRoutineRule(adj)}
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {adj.checkType === 'manual' && (
                        <button
                          type="button"
                          onClick={() => {
                            playTactile(doneToday ? 'soft' : 'complete');
                            toggleManualAdjustmentCheck(adj.id, today);
                          }}
                          className={`h-7 px-2.5 rounded-full text-[11px] flex items-center gap-1 cursor-pointer ${
                            doneToday ? 'key-solid' : 'key-cap'
                          }`}
                        >
                          {doneToday && <Check className="w-3 h-3" />}
                          <span>{doneToday ? '已打卡' : '打卡'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(adj)}
                        aria-label={`删除习惯 ${adj.title}`}
                        title="删除习惯"
                        className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer active:opacity-60"
                        style={{ color: 'var(--c-fg2)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {stats.last7Dots.map((done: boolean, i: number) => (
                          <span
                            key={i}
                            className="w-1.5 h-1.5 rounded-full"
                            style={{
                              backgroundColor: done
                                ? 'var(--c-signal)'
                                : 'var(--c-track)',
                            }}
                          />
                        ))}
                      </div>
                      <span
                        className="text-[11px] font-chrono"
                        style={{ color: 'var(--c-fg2)' }}
                      >
                        第 {weekStep}/3 周 · {stats.last28Rate}%
                      </span>
                    </div>

                    <div
                      className="w-full h-[3px] rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--c-track)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, Math.round((stats.last28Rate / 80) * 100))}%`,
                          backgroundColor: canStabilize
                            ? 'var(--c-signal)'
                            : 'var(--c-fg)',
                        }}
                      />
                    </div>
                  </div>

                  {canStabilize && (
                    <button
                      type="button"
                      onClick={() => {
                        playTactile('complete');
                        stabilizeAdjustment(adj.id);
                        toast.success('已标记为已养成');
                      }}
                      className="w-full h-8 rounded-full key-solid text-[12px] font-medium cursor-pointer"
                    >
                      标记为已养成
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Stabilized Habits */}
      {stabilized.length > 0 && (
        <section className="space-y-2">
          <div className="px-1 text-[11px]" style={{ color: 'var(--c-fg2)' }}>
            已养成
          </div>
          <div
            className="well-tray rounded-[18px] divide-y px-4"
            style={{ borderColor: 'var(--c-line)' }}
          >
            {stabilized.map((adj: Adjustment) => {
              const stats = getAdjustmentStats(adj, today, state);
              return (
                <div
                  key={adj.id}
                  className="py-3 flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--c-line)' }}
                >
                  <button
                    type="button"
                    onClick={() => openDetail(adj)}
                    className="min-w-0 flex-1 text-left cursor-pointer active:opacity-70"
                  >
                    <div className="text-[14px] font-medium truncate">
                      {adj.title}
                    </div>
                    <div
                      className="text-[11px] flex items-center gap-1.5 mt-0.5"
                      style={{ color: 'var(--c-signal)' }}
                    >
                      <Check className="w-3 h-3" />
                      <span>已养成</span>
                      {stats.needsRollbackPrompt && (
                        <span style={{ color: 'var(--c-fg2)' }}>· 近期波动</span>
                      )}
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {stats.needsRollbackPrompt && (
                      <button
                        type="button"
                        onClick={() => rollbackAdjustment(adj.id)}
                        className="h-7 px-2.5 rounded-full key-cap text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>重练</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(adj)}
                      aria-label={`删除习惯 ${adj.title}`}
                      title="删除习惯"
                      className="w-7 h-7 rounded-full key-cap flex items-center justify-center cursor-pointer"
                      style={{ color: 'var(--c-fg2)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. System Recommendations */}
      {recommendations.length > 0 && (
        <section className="space-y-2">
          <div className="px-1 text-[11px]" style={{ color: 'var(--c-fg2)' }}>
            根据近 7 天节律建议
          </div>
          <div
            className="well-tray rounded-[18px] divide-y px-4"
            style={{ borderColor: 'var(--c-line)' }}
          >
            {recommendations.map((rec: RecommendedOption) => (
              <div
                key={rec.id}
                className="py-3 flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--c-line)' }}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium truncate">
                    {rec.title}
                  </div>
                  <div
                    className="text-[11px] line-clamp-2 mt-0.5 leading-relaxed"
                    style={{ color: 'var(--c-fg2)' }}
                  >
                    {rec.reason}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAdoptRecommendation(rec)}
                  className="h-7 px-3 rounded-full key-cap text-[12px] font-medium shrink-0 cursor-pointer flex items-center gap-0.5"
                >
                  <span>{rec.previousStepId ? '升级' : '开始练'}</span>
                  <ChevronRight className="w-3 h-3 opacity-60" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Habit Detail BottomSheet */}
      <BottomSheet
        open={Boolean(selectedAdj)}
        onOpenChange={(open) => {
          if (!open) setSelectedAdj(null);
        }}
        title={selectedAdj?.title || '习惯详情'}
      >
        {selectedAdj && selectedStats && (
          <div className="space-y-3.5 pt-1">
            <div className="well-tray rounded-[16px] p-3 space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span style={{ color: 'var(--c-fg2)' }}>
                  {describeRoutineRule(selectedAdj)}
                </span>
                <span className="font-chrono" style={{ color: 'var(--c-fg)' }}>
                  4 周 {selectedStats.last28Rate}%
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {selectedStats.last7Dots.map((done: boolean, i: number) => (
                  <span
                    key={i}
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: done
                        ? 'var(--c-signal)'
                        : 'var(--c-track)',
                    }}
                  />
                ))}
              </div>
            </div>

            {selectedAdj.checkType === 'manual' && (
              <button
                type="button"
                onClick={() => {
                  playTactile(selectedDoneToday ? 'soft' : 'complete');
                  toggleManualAdjustmentCheck(selectedAdj.id, today);
                }}
                className={`w-full h-9 rounded-full text-[13px] font-medium cursor-pointer ${
                  selectedDoneToday ? 'key-solid' : 'key-cap'
                }`}
              >
                {selectedDoneToday ? '今日已打卡（点击取消）' : '今日打卡'}
              </button>
            )}

            <div className="space-y-2.5">
              <label className="block space-y-1">
                <span className="text-[11px]" style={{ color: 'var(--c-fg2)' }}>
                  习惯名称
                </span>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="field-input w-full h-9 px-3 rounded-[12px] text-[14px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px]" style={{ color: 'var(--c-fg2)' }}>
                  触发时机
                </span>
                <input
                  type="text"
                  value={editCueWhen}
                  onChange={(e) => setEditCueWhen(e.target.value)}
                  className="field-input w-full h-9 px-3 rounded-[12px] text-[14px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px]" style={{ color: 'var(--c-fg2)' }}>
                  立刻执行
                </span>
                <input
                  type="text"
                  value={editActionThen}
                  onChange={(e) => setEditActionThen(e.target.value)}
                  className="field-input w-full h-9 px-3 rounded-[12px] text-[14px]"
                />
              </label>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  updateAdjustment(selectedAdj.id, {
                    title: editTitle.trim() || selectedAdj.title,
                    cueWhen: editCueWhen.trim() || selectedAdj.cueWhen,
                    actionThen: editActionThen.trim() || selectedAdj.actionThen,
                  });
                  playTactile('complete');
                  toast.success('已保存');
                  setSelectedAdj(null);
                }}
                className="flex-1 h-9 rounded-full key-solid text-[13px] font-medium cursor-pointer"
              >
                保存修改
              </button>
              <button
                type="button"
                onClick={() => handleDelete(selectedAdj)}
                className="h-9 px-4 rounded-full key-cap text-[13px] cursor-pointer flex items-center gap-1"
                style={{ color: 'var(--c-signal)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除</span>
              </button>
            </div>

            {canStabilizeSelected && (
              <button
                type="button"
                onClick={() => {
                  playTactile('complete');
                  stabilizeAdjustment(selectedAdj.id);
                  toast.success('已标记为已养成');
                  setSelectedAdj(null);
                }}
                className="w-full h-9 rounded-full key-cap text-[13px] font-medium cursor-pointer"
              >
                标记为已养成
              </button>
            )}
          </div>
        )}
      </BottomSheet>

      <AddRoutineSheet open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
};
