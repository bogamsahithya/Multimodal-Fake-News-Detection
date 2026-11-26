import React, { useState } from 'react';
import { DescriptiveStatsResult, HistogramBin } from '../../types/analysis';

export interface ChartDatum {
  label: string;
  value: number;
  color?: string;
  secondaryValue?: number;
}

const DEFAULT_PALETTE = [
  '#2563EB', // Electric Blue
  '#06B6D4', // Cyan
  '#0F172A', // Deep Navy
  '#0284C7', // Sky Blue
  '#3B82F6', // Royal Blue
  '#64748B', // Slate
];

export const PieDonutChart: React.FC<{
  data: ChartDatum[];
  size?: number;
  centerLabel?: string;
  centerValue?: string | number;
}> = ({ data, size = 210, centerLabel = 'Total', centerValue }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const radius = 78;
  const strokeWidth = 28;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulativePercent = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={strokeWidth}
          />
          {total > 0 &&
            data.map((d, idx) => {
              const pct = d.value / total;
              const dashArray = `${pct * circumference} ${circumference}`;
              const dashOffset = -cumulativePercent * circumference;
              cumulativePercent += pct;
              const isHovered = hoveredIdx === idx;
              return (
                <circle
                  key={d.label}
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={d.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]}
                  strokeWidth={isHovered ? strokeWidth + 5 : strokeWidth}
                  strokeDasharray={dashArray}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-150 cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
          <span className="text-[11px] font-medium text-slate-500">
            {hoveredIdx !== null ? data[hoveredIdx].label : centerLabel}
          </span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
            {hoveredIdx !== null
              ? `${data[hoveredIdx].value} (${((data[hoveredIdx].value / Math.max(1, total)) * 100).toFixed(1)}%)`
              : centerValue ?? total}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {data.map((d, idx) => {
          const pct = total > 0 ? (d.value / total) * 100 : 0;
          const color = d.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
          const isHovered = hoveredIdx === idx;
          return (
            <div
              key={d.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-md transition-colors cursor-pointer ${
                isHovered ? 'bg-slate-100' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="text-slate-700 font-medium truncate">{d.label}</span>
              </div>
              <div className="font-mono tabular-nums text-slate-900 shrink-0 ml-3">
                {d.value} <span className="text-slate-400">({pct.toFixed(1)}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const HorizontalBarChart: React.FC<{
  data: ChartDatum[];
  unit?: string;
  accentColor?: string;
  showPercentage?: boolean;
}> = ({ data, unit = '', accentColor = '#2563EB', showPercentage = true }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="space-y-2.5">
      {hoveredIdx !== null && data[hoveredIdx] && (
        <div className="px-2.5 py-1.5 rounded bg-slate-900 text-white text-[11px] font-mono tabular-nums flex items-center justify-between">
          <span>{data[hoveredIdx].label}</span>
          <span>
            {data[hoveredIdx].value}
            {unit}
            {showPercentage && total > 0
              ? ` · ${((data[hoveredIdx].value / total) * 100).toFixed(1)}% of total`
              : ''}
          </span>
        </div>
      )}
      {data.map((d, idx) => {
        const widthPct = (d.value / maxVal) * 100;
        const pctOfTotal = total > 0 ? (d.value / total) * 100 : 0;
        const barColor = d.color || accentColor;
        const isHovered = hoveredIdx === idx;
        return (
          <div
            key={d.label}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className={`space-y-1 p-1.5 -mx-1.5 rounded transition-colors cursor-pointer ${
              isHovered ? 'bg-slate-100/90' : ''
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 truncate pr-2">{d.label}</span>
              <span className="font-mono tabular-nums text-slate-900 font-medium shrink-0">
                {d.value}
                {unit}
                {showPercentage && total > 0 && (
                  <span className="text-slate-400 ml-1.5">
                    ({pctOfTotal.toFixed(1)}%)
                  </span>
                )}
              </span>
            </div>
            <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden">
              <div
                className="h-full rounded-sm transition-all duration-300"
                style={{
                  width: `${Math.max(widthPct, d.value > 0 ? 3 : 0)}%`,
                  backgroundColor: isHovered ? '#06B6D4' : barColor,
                  opacity: idx % 2 === 0 || isHovered ? 1 : 0.85,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const GroupedBarChart: React.FC<{
  data: {
    label: string;
    primary: number;
    secondary: number;
    tertiary?: number;
  }[];
  primaryLabel: string;
  secondaryLabel: string;
  tertiaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  tertiaryColor?: string;
  unit?: string;
}> = ({
  data,
  primaryLabel,
  secondaryLabel,
  tertiaryLabel,
  primaryColor = '#DC2626',
  secondaryColor = '#0284C7',
  tertiaryColor = '#D97706',
  unit = '',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.primary, d.secondary, d.tertiary ?? 0])
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: primaryColor }} />
            <span>{primaryLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: secondaryColor }} />
            <span>{secondaryLabel}</span>
          </div>
          {tertiaryLabel && (
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: tertiaryColor }} />
              <span>{tertiaryLabel}</span>
            </div>
          )}
        </div>
        {hoveredIdx !== null && data[hoveredIdx] && (
          <span className="font-mono tabular-nums text-[11px] font-semibold text-blue-700">
            {data[hoveredIdx].label}: {data[hoveredIdx].primary}
            {unit} / {data[hoveredIdx].secondary}
            {unit}
            {tertiaryLabel && data[hoveredIdx].tertiary !== undefined
              ? ` / ${data[hoveredIdx].tertiary}${unit}`
              : ''}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {data.map((d, idx) => {
          const pWidth = (d.primary / maxVal) * 100;
          const sWidth = (d.secondary / maxVal) * 100;
          const tWidth = d.tertiary !== undefined ? (d.tertiary / maxVal) * 100 : 0;
          return (
            <div
              key={d.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`p-2 rounded-md transition-colors cursor-pointer ${
                hoveredIdx === idx ? 'bg-slate-100/80' : ''
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-slate-800">{d.label}</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {d.primary}
                  {unit} / {d.secondary}
                  {unit}
                  {tertiaryLabel && d.tertiary !== undefined
                    ? ` / ${d.tertiary}${unit}`
                    : ''}
                </span>
              </div>
              <div className="space-y-1">
                <div className="h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
                  <div
                    className="h-full rounded-sm transition-all duration-300"
                    style={{ width: `${pWidth}%`, backgroundColor: primaryColor }}
                  />
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
                  <div
                    className="h-full rounded-sm transition-all duration-300"
                    style={{ width: `${sWidth}%`, backgroundColor: secondaryColor }}
                  />
                </div>
                {tertiaryLabel && d.tertiary !== undefined && (
                  <div className="h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className="h-full rounded-sm transition-all duration-300"
                      style={{ width: `${tWidth}%`, backgroundColor: tertiaryColor }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const HistogramChart: React.FC<{
  bins: HistogramBin[];
  variableLabel: string;
}> = ({ bins, variableLabel }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxCount = Math.max(1, ...bins.map((b) => b.count));

  if (bins.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-slate-500">
        No numeric observations available for histogram.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Variable: {variableLabel}</span>
        {hoveredIdx !== null && bins[hoveredIdx] ? (
          <span className="font-mono tabular-nums text-blue-700 font-medium">
            Bin [{bins[hoveredIdx].label}]: n = {bins[hoveredIdx].count} ({bins[hoveredIdx].percentage.toFixed(1)}%)
          </span>
        ) : (
          <span>Hover a bar to inspect interval frequency</span>
        )}
      </div>

      <div className="h-52 flex items-end gap-1.5 pt-6 pb-2 border-b border-slate-200">
        {bins.map((bin, idx) => {
          const heightPct = (bin.count / maxCount) * 100;
          const isHovered = hoveredIdx === idx;
          return (
            <div
              key={bin.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="flex-1 flex flex-col items-center justify-end h-full group cursor-pointer"
            >
              <span className="text-[11px] font-mono tabular-nums text-slate-600 mb-1">
                {bin.count}
              </span>
              <div
                className={`w-full rounded-t-sm transition-colors duration-150 ${
                  isHovered ? 'bg-cyan-500' : 'bg-blue-600'
                }`}
                style={{ height: `${Math.max(heightPct, bin.count > 0 ? 6 : 2)}%` }}
              />
            </div>
          );
        })}
      </div>

      <div className="flex items-start gap-1.5">
        {bins.map((bin) => (
          <div
            key={bin.label}
            className="flex-1 text-center text-[10px] font-mono tabular-nums text-slate-500 truncate"
            title={bin.label}
          >
            {bin.start.toFixed(0)}–{bin.end.toFixed(0)}
          </div>
        ))}
      </div>
    </div>
  );
};

export interface BoxPlotGroup {
  label: string;
  stats: DescriptiveStatsResult;
  color: string;
}

export const BoxPlotChart: React.FC<{
  groups: BoxPlotGroup[];
  unit?: string;
}> = ({ groups, unit = '' }) => {
  const [hoveredGroup, setHoveredGroup] = useState<string | null>(null);
  const validGroups = groups.filter((g) => g.stats.count > 0);
  if (validGroups.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-sm text-slate-500">
        Insufficient observations to render box plots.
      </div>
    );
  }

  const globalMin = Math.min(...validGroups.map((g) => g.stats.min));
  const globalMax = Math.max(...validGroups.map((g) => g.stats.max));
  const span = globalMax === globalMin ? 1 : globalMax - globalMin;
  const toPct = (val: number) => ((val - globalMin) / span) * 100;

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        {validGroups.map((g) => {
          const s = g.stats;
          const minP = toPct(s.lowerWhisker);
          const q1P = toPct(s.q1);
          const medP = toPct(s.median);
          const q3P = toPct(s.q3);
          const maxP = toPct(s.upperWhisker);
          const isHovered = hoveredGroup === g.label;

          return (
            <div
              key={g.label}
              onMouseEnter={() => setHoveredGroup(g.label)}
              onMouseLeave={() => setHoveredGroup(null)}
              className={`p-3 rounded-lg border transition-colors ${
                isHovered ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-sm"
                    style={{ backgroundColor: g.color }}
                  />
                  <span className="text-xs font-semibold text-slate-900">
                    {g.label}
                  </span>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    (n={s.count})
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-600">
                  Q1: {s.q1.toFixed(1)}{unit} · Med: {s.median.toFixed(1)}{unit} · Q3: {s.q3.toFixed(1)}{unit} · IQR: {s.iqr.toFixed(1)}
                </div>
              </div>

              <div className="relative h-8 flex items-center">
                {/* Scale track */}
                <div className="absolute inset-x-0 h-px bg-slate-200" />
                {/* Whisker line */}
                <div
                  className="absolute h-0.5 bg-slate-500"
                  style={{ left: `${minP}%`, width: `${Math.max(0, maxP - minP)}%` }}
                />
                {/* Lower whisker cap */}
                <div
                  className="absolute w-0.5 h-3.5 bg-slate-600"
                  style={{ left: `${minP}%` }}
                />
                {/* Upper whisker cap */}
                <div
                  className="absolute w-0.5 h-3.5 bg-slate-600"
                  style={{ left: `${maxP}%` }}
                />
                {/* IQR Box */}
                <div
                  className="absolute h-6 rounded-sm border border-slate-700/30"
                  style={{
                    left: `${q1P}%`,
                    width: `${Math.max(1.5, q3P - q1P)}%`,
                    backgroundColor: g.color,
                    opacity: 0.22,
                  }}
                />
                <div
                  className="absolute h-6 rounded-sm border-2 pointer-events-none"
                  style={{
                    left: `${q1P}%`,
                    width: `${Math.max(1.5, q3P - q1P)}%`,
                    borderColor: g.color,
                  }}
                />
                {/* Median vertical bar */}
                <div
                  className="absolute w-1 h-7 rounded-sm"
                  style={{ left: `${medP}%`, backgroundColor: '#0F172A' }}
                />
                {/* Outliers */}
                {s.outliers.map((out, idx) => (
                  <div
                    key={idx}
                    title={`Outlier: ${out.toFixed(1)}${unit}`}
                    className="absolute w-2 h-2 rounded-full border border-red-600 bg-white -translate-x-1"
                    style={{ left: `${toPct(out)}%` }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-500 pt-1">
        <span>Min: {globalMin.toFixed(1)}{unit}</span>
        <span>Mid: {((globalMin + globalMax) / 2).toFixed(1)}{unit}</span>
        <span>Max: {globalMax.toFixed(1)}{unit}</span>
      </div>
    </div>
  );
};

export const TrendLineChart: React.FC<{
  points: {
    label: string;
    fakeCount: number;
    genuineCount: number;
  }[];
}> = ({ points }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  if (points.length === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-sm text-slate-500">
        No valid timestamped records available for trend plotting.
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padX = 36;
  const padY = 24;
  const maxVal = Math.max(
    2,
    ...points.flatMap((p) => [p.fakeCount, p.genuineCount])
  );

  const getX = (i: number) =>
    points.length === 1
      ? width / 2
      : padX + (i / (points.length - 1)) * (width - padX * 2);
  const getY = (val: number) =>
    height - padY - (val / maxVal) * (height - padY * 2);

  const fakePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(p.fakeCount)}`)
    .join(' ');
  const genuinePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(p.genuineCount)}`)
    .join(' ');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-5 text-slate-600">
          <span className="flex items-center gap-2">
            <span className="w-3 h-0.5 bg-red-600 inline-block" />
            Fake Pattern Count
          </span>
          <span className="flex items-center gap-2">
            <span className="w-3 h-0.5 bg-cyan-600 inline-block" />
            Genuine Pattern Count
          </span>
        </div>
        {hoveredIdx !== null && points[hoveredIdx] && (
          <span className="font-mono tabular-nums text-slate-900 font-medium">
            {points[hoveredIdx].label}: Fake={points[hoveredIdx].fakeCount} · Genuine={points[hoveredIdx].genuineCount}
          </span>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 min-w-[440px]">
          {[0, 0.5, 1].map((step) => {
            const yPos = height - padY - step * (height - padY * 2);
            const val = Math.round(step * maxVal);
            return (
              <g key={step}>
                <line
                  x1={padX}
                  y1={yPos}
                  x2={width - padX}
                  y2={yPos}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                />
                <text
                  x={padX - 8}
                  y={yPos + 4}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {val}
                </text>
              </g>
            );
          })}

          <path d={fakePath} fill="none" stroke="#DC2626" strokeWidth="2.5" />
          <path d={genuinePath} fill="none" stroke="#0891B2" strokeWidth="2.5" />

          {points.map((p, i) => {
            const cx = getX(i);
            const fy = getY(p.fakeCount);
            const gy = getY(p.genuineCount);
            return (
              <g
                key={p.label}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect
                  x={cx - 14}
                  y={padY}
                  width={28}
                  height={height - padY * 2}
                  fill="transparent"
                />
                <circle
                  cx={cx}
                  cy={fy}
                  r={hoveredIdx === i ? 5 : 3.5}
                  fill="#DC2626"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <circle
                  cx={cx}
                  cy={gy}
                  r={hoveredIdx === i ? 5 : 3.5}
                  fill="#0891B2"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <text
                  x={cx}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {p.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
