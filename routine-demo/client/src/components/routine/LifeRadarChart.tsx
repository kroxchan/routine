import React from 'react';
import type { LifeDimension } from '../../types/routine';

interface LifeRadarChartProps {
  dimensions: LifeDimension[];
  counts: Record<string, number>;
  size?: number;
}

export const LifeRadarChart: React.FC<LifeRadarChartProps> = ({
  dimensions,
  counts,
  size = 240,
}) => {
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.32;
  const n = dimensions.length;

  const angleAt = (index: number): number =>
    (Math.PI * 2 * index) / n - Math.PI / 2;

  const ringFactors = [0.33, 0.66, 1];

  const dataPoints = dimensions
    .map((dim: LifeDimension, idx: number) => {
      const count = counts[dim.id] || 0;
      const ratio = Math.min(1, count / Math.max(1, dim.weeklyTargetCount));
      const r = Math.max(0.08, ratio) * maxR;
      const a = angleAt(idx);
      return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="mx-auto block"
      aria-label="生活九维雷达图"
    >
      {ringFactors.map((f: number) => {
        const pts = dimensions
          .map((_: LifeDimension, idx: number) => {
            const a = angleAt(idx);
            return `${(cx + Math.cos(a) * maxR * f).toFixed(1)},${(cy + Math.sin(a) * maxR * f).toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={f}
            points={pts}
            fill="none"
            stroke="var(--c-line)"
            strokeWidth={1}
            strokeDasharray={f < 1 ? '2,3' : undefined}
          />
        );
      })}

      {dimensions.map((dim: LifeDimension, idx: number) => {
        const a = angleAt(idx);
        return (
          <line
            key={`axis_${dim.id}`}
            x1={cx}
            y1={cy}
            x2={(cx + Math.cos(a) * maxR).toFixed(1)}
            y2={(cy + Math.sin(a) * maxR).toFixed(1)}
            stroke="var(--c-line)"
            strokeWidth={0.8}
          />
        );
      })}

      <polygon
        points={dataPoints}
        fill="var(--c-fg)"
        fillOpacity={0.12}
        stroke="var(--c-fg)"
        strokeWidth={1.4}
        strokeLinejoin="round"
      />

      {dimensions.map((dim: LifeDimension, idx: number) => {
        const count = counts[dim.id] || 0;
        const ratio = Math.min(1, count / Math.max(1, dim.weeklyTargetCount));
        const r = Math.max(0.08, ratio) * maxR;
        const a = angleAt(idx);
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        const lx = cx + Math.cos(a) * (maxR + 22);
        const ly = cy + Math.sin(a) * (maxR + 22);
        return (
          <g key={`pt_${dim.id}`}>
            <circle
              cx={px.toFixed(1)}
              cy={py.toFixed(1)}
              r={dim.focused ? 3 : 2}
              fill={dim.focused ? 'var(--c-signal)' : 'var(--c-fg2)'}
            />
            <text
              x={lx.toFixed(1)}
              y={(ly + 3).toFixed(1)}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight={dim.focused ? 500 : 400}
              fill={dim.focused ? 'var(--c-fg)' : 'var(--c-fg2)'}
            >
              {dim.nameZh}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
