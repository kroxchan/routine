import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ModuleKey } from '../../types/routine';
import { playTactile } from '../../utils/tactile';
import { ENDEL_MODULE } from './RhythmDial';
import { DayDistributionBar, MINERAL_TONE } from './DayDistributionBar';

export interface RailItem {
  key: ModuleKey;
  valueText: string;
  muted?: boolean;
}

interface ModuleRailProps {
  nowMs: number;
  sleepMinutes: number;
  workMinutes: number;
  learnMinutes: number;
  lifeMinutes: number;
  items: RailItem[];
  activeKey: ModuleKey;
  onSelect: (key: ModuleKey) => void;
}

/**
 * Unified 24h Rhythm Dock:
 * Fuses the 00:00–24:00 mineral distribution bar directly above the 4 tactile chambers
 * inside a single recessed matte tray (eliminating redundant mini progress bars & 01/02 tags).
 * Supports both tap and horizontal thumb scrub with ratchet detent ticks.
 */
export const ModuleRail: React.FC<ModuleRailProps> = ({
  nowMs,
  sleepMinutes,
  workMinutes,
  learnMinutes,
  lifeMinutes,
  items,
  activeKey,
  onSelect,
}) => {
  const railRef = useRef<HTMLDivElement | null>(null);
  const [scrubKey, setScrubKey] = useState<ModuleKey | null>(null);
  const pointerActiveRef = useRef<boolean>(false);
  const lastIndexRef = useRef<number>(-1);

  const indexFromClientX = (clientX: number): number => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const rel = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    return Math.floor(rel * items.length);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerActiveRef.current = true;
    const idx = indexFromClientX(e.clientX);
    lastIndexRef.current = idx;
    setScrubKey(items[idx].key);
    playTactile('detent');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerActiveRef.current) return;
    const idx = indexFromClientX(e.clientX);
    if (idx !== lastIndexRef.current) {
      lastIndexRef.current = idx;
      setScrubKey(items[idx].key);
      playTactile('detent');
    }
  };

  const handlePointerUp = () => {
    if (!pointerActiveRef.current) return;
    pointerActiveRef.current = false;
    const chosen = scrubKey;
    setScrubKey(null);
    lastIndexRef.current = -1;
    if (chosen) {
      onSelect(chosen);
    }
  };

  const highlightedKey = scrubKey ?? activeKey;

  return (
    <div className="shrink-0 well-tray rounded-[20px] p-1.5 space-y-2">
      {/* Top Edge: 00:00–24:00 Mineral Distribution Bar */}
      <div className="px-2 pt-1.5">
        <DayDistributionBar
          nowMs={nowMs}
          sleepMinutes={sleepMinutes}
          workMinutes={workMinutes}
          learnMinutes={learnMinutes}
          lifeMinutes={lifeMinutes}
        />
      </div>

      {/* Bottom Edge: 4 Tactile Hardware Chambers (Tap or Horizontal Scrub) */}
      <div
        ref={railRef}
        role="tablist"
        aria-label="四模块切换（点按或横向滑动）"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          pointerActiveRef.current = false;
          setScrubKey(null);
        }}
        className="grid grid-cols-4 gap-1 touch-none cursor-ew-resize select-none"
      >
        {items.map((item) => {
          const mod = ENDEL_MODULE[item.key];
          const isHighlighted = highlightedKey === item.key;
          const isCurrent = activeKey === item.key;

          return (
            <div
              key={item.key}
              role="tab"
              aria-selected={isCurrent}
              className={`relative py-2.5 px-1 rounded-[14px] flex flex-col items-center justify-center gap-1 ${
                item.muted ? 'opacity-40' : ''
              }`}
            >
              {isHighlighted && (
                <motion.span
                  layoutId="dock-active-cap"
                  transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                  className="absolute inset-0 rounded-[14px] key-cap"
                />
              )}

              <div className="relative z-10 flex items-center gap-1 leading-none">
                <span
                  className="w-[5px] h-[5px] rounded-full shrink-0"
                  style={{ backgroundColor: MINERAL_TONE[item.key] }}
                />
                <span
                  className="text-[11px]"
                  style={{
                    color: isHighlighted ? 'var(--c-fg)' : 'var(--c-fg2)',
                    fontWeight: isHighlighted ? 500 : 400,
                  }}
                >
                  {mod.label}
                </span>
              </div>

              <span
                className="relative z-10 text-[15px] font-chrono leading-none"
                style={{
                  color: isHighlighted ? 'var(--c-fg)' : 'var(--c-fg2)',
                }}
              >
                {item.valueText}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
