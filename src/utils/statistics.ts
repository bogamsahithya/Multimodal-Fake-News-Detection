import { DescriptiveStatsResult, HistogramBin } from '../types/analysis';

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function computeDescriptiveStats(values: number[]): DescriptiveStatsResult {
  const clean = values.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n === 0) {
    return {
      count: 0,
      mean: 0,
      median: 0,
      mode: [],
      sampleVariance: 0,
      populationVariance: 0,
      stdDev: 0,
      min: 0,
      max: 0,
      range: 0,
      q1: 0,
      q3: 0,
      iqr: 0,
      skewness: 0,
      lowerWhisker: 0,
      upperWhisker: 0,
      outliers: [],
    };
  }

  const sorted = [...clean].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const median = quantile(sorted, 0.5);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;

  // Mode rounded to 1 decimal place for continuous values
  const freqMap = new Map<number, number>();
  let maxFreq = 0;
  for (const val of sorted) {
    const rounded = Math.round(val * 10) / 10;
    const nextFreq = (freqMap.get(rounded) || 0) + 1;
    freqMap.set(rounded, nextFreq);
    if (nextFreq > maxFreq) maxFreq = nextFreq;
  }
  const mode =
    maxFreq > 1
      ? Array.from(freqMap.entries())
          .filter(([, f]) => f === maxFreq)
          .map(([v]) => v)
          .slice(0, 3)
      : [Math.round(median * 10) / 10];

  const sqDiffs = sorted.map((v) => (v - mean) ** 2);
  const sumSqDiff = sqDiffs.reduce((acc, v) => acc + v, 0);
  const populationVariance = sumSqDiff / n;
  const sampleVariance = n > 1 ? sumSqDiff / (n - 1) : 0;
  const stdDev = Math.sqrt(sampleVariance);

  // Sample skewness
  const skewness =
    n > 2 && stdDev > 0
      ? sorted.reduce((acc, v) => acc + ((v - mean) / stdDev) ** 3, 0) / n
      : 0;

  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;
  const nonOutliers = sorted.filter((v) => v >= lowerFence && v <= upperFence);
  const outliers = sorted.filter((v) => v < lowerFence || v > upperFence);
  const lowerWhisker = nonOutliers.length > 0 ? nonOutliers[0] : sorted[0];
  const upperWhisker =
    nonOutliers.length > 0 ? nonOutliers[nonOutliers.length - 1] : sorted[n - 1];

  return {
    count: n,
    mean,
    median,
    mode,
    sampleVariance,
    populationVariance,
    stdDev,
    min: sorted[0],
    max: sorted[n - 1],
    range: sorted[n - 1] - sorted[0],
    q1,
    q3,
    iqr,
    skewness,
    lowerWhisker,
    upperWhisker,
    outliers,
  };
}

export function computeHistogram(values: number[], binCount = 7): HistogramBin[] {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return [];

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const safeSpan = max === min ? 1 : max - min;
  const width = safeSpan / binCount;

  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, idx) => {
    const start = min + idx * width;
    const end = idx === binCount - 1 ? max : min + (idx + 1) * width;
    return {
      label: `${start.toFixed(1)}–${end.toFixed(1)}`,
      start,
      end,
      count: 0,
      percentage: 0,
    };
  });

  for (const val of clean) {
    let idx = Math.floor((val - min) / width);
    if (idx >= binCount) idx = binCount - 1;
    if (idx < 0) idx = 0;
    bins[idx].count += 1;
  }

  for (const bin of bins) {
    bin.percentage = (bin.count / clean.length) * 100;
  }

  return bins;
}

export function computePearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i];
    sumY += y[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }

  const den = Math.sqrt(denX * denY);
  if (den === 0) return 0;
  return num / den;
}

export function formatNum(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0.00';
  return value.toFixed(decimals);
}
