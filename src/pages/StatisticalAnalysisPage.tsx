import React, { useState } from 'react';
import {
  AnalysisRecord,
  NewsLanguage,
  SUPPORTED_LANGUAGES,
} from '../types/analysis';
import {
  computeDescriptiveStats,
  computeHistogram,
  computePearsonCorrelation,
  formatNum,
} from '../utils/statistics';
import { LANGUAGE_REGISTRY } from '../utils/languageSupport';
import { HistogramChart, BoxPlotChart } from '../components/charts/InteractiveCharts';

interface StatisticalAnalysisPageProps {
  records: AnalysisRecord[];
}

type NumericVariableKey =
  | 'confidence'
  | 'sensationalismIndex'
  | 'wordCount'
  | 'punctuationDensity'
  | 'claimCount';

const VARIABLE_META: Record<
  NumericVariableKey,
  { label: string; unit: string }
> = {
  confidence: { label: 'Model Confidence Score', unit: '%' },
  sensationalismIndex: { label: 'Sensationalism Index', unit: ' pts' },
  wordCount: { label: 'Document Word Count', unit: ' words' },
  punctuationDensity: { label: 'Punctuation Density', unit: '%' },
  claimCount: { label: 'Detected Claim Count', unit: ' claims' },
};

function getNumericValues(
  items: AnalysisRecord[],
  key: NumericVariableKey
): number[] {
  return items
    .map((r) => r[key])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

export const StatisticalAnalysisPage: React.FC<StatisticalAnalysisPageProps> = ({
  records,
}) => {
  const [selectedVar, setSelectedVar] = useState<NumericVariableKey>('confidence');
  const [languageFilter, setLanguageFilter] = useState<NewsLanguage | 'All'>('All');
  const [subset, setSubset] = useState<'all' | 'fake' | 'genuine' | 'suspicious'>('all');
  const [binCount, setBinCount] = useState<number>(6);

  const langFilteredRecords =
    languageFilter === 'All'
      ? records
      : records.filter((r) => r.language === languageFilter);

  const filteredRecords = langFilteredRecords.filter((r) => {
    if (subset === 'fake') return r.classification === 'Fake Pattern';
    if (subset === 'genuine') return r.classification === 'Genuine Pattern';
    if (subset === 'suspicious') return r.classification === 'Suspicious Pattern';
    return true;
  });

  const values = getNumericValues(filteredRecords, selectedVar);
  const stats = computeDescriptiveStats(values);
  const histogramBins = computeHistogram(values, binCount);

  const fakeValues = getNumericValues(
    langFilteredRecords.filter((r) => r.classification === 'Fake Pattern'),
    selectedVar
  );
  const genuineValues = getNumericValues(
    langFilteredRecords.filter((r) => r.classification === 'Genuine Pattern'),
    selectedVar
  );
  const suspiciousValues = getNumericValues(
    langFilteredRecords.filter((r) => r.classification === 'Suspicious Pattern'),
    selectedVar
  );

  const boxPlotGroups = [
    {
      label: `${languageFilter === 'All' ? 'All Languages' : languageFilter} (Combined)`,
      stats: computeDescriptiveStats(getNumericValues(langFilteredRecords, selectedVar)),
      color: '#2563EB',
    },
    {
      label: 'Fake Pattern Subset',
      stats: computeDescriptiveStats(fakeValues),
      color: '#DC2626',
    },
    {
      label: 'Genuine Pattern Subset',
      stats: computeDescriptiveStats(genuineValues),
      color: '#0891B2',
    },
    {
      label: 'Suspicious Pattern Subset',
      stats: computeDescriptiveStats(suspiciousValues),
      color: '#D97706',
    },
  ];

  // Language-wise statistical summary table across all 11 languages
  const languageStatsRows = SUPPORTED_LANGUAGES.map((lang) => {
    const langItems = records.filter((r) => r.language === lang);
    const classified = langItems.filter(
      (r) => r.classification !== 'Pending ML Inference'
    );
    const fakeCount = classified.filter(
      (r) => r.classification === 'Fake Pattern'
    ).length;
    const genuineCount = classified.filter(
      (r) => r.classification === 'Genuine Pattern'
    ).length;
    const confStats = computeDescriptiveStats(
      getNumericValues(classified, 'confidence')
    );
    const wordStats = computeDescriptiveStats(
      getNumericValues(langItems, 'wordCount')
    );
    const sensStats = computeDescriptiveStats(
      getNumericValues(classified, 'sensationalismIndex')
    );

    return {
      lang,
      nativeName: LANGUAGE_REGISTRY[lang].nativeName,
      script: LANGUAGE_REGISTRY[lang].script,
      total: langItems.length,
      fakeCount,
      genuineCount,
      fakeRate:
        classified.length > 0 ? (fakeCount / classified.length) * 100 : 0,
      confStats,
      wordStats,
      sensStats,
    };
  });

  // Pearson correlation matrix on classified records (where confidence & sensationalism are non-null)
  const corrRecords = filteredRecords.filter(
    (r) => r.confidence !== null && r.sensationalismIndex !== null
  );
  const corrFeatures: { key: NumericVariableKey; shortLabel: string }[] = [
    { key: 'confidence', shortLabel: 'Confidence' },
    { key: 'sensationalismIndex', shortLabel: 'Sensationalism' },
    { key: 'wordCount', shortLabel: 'Word Count' },
    { key: 'punctuationDensity', shortLabel: 'Punctuation %' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Language-Wise &amp; Corpus Statistical Analysis
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Compute mean, median, mode, variance, standard deviation, frequency distributions, Pearson correlation, histograms, and box plots across all 11 supported languages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={languageFilter}
            onChange={(e) =>
              setLanguageFilter(e.target.value as NewsLanguage | 'All')
            }
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-md bg-white text-slate-900"
            aria-label="Filter Statistics by Language"
          >
            <option value="All">All 11 Languages</option>
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang} ({LANGUAGE_REGISTRY[lang].nativeName})
              </option>
            ))}
          </select>

          <select
            value={selectedVar}
            onChange={(e) => setSelectedVar(e.target.value as NumericVariableKey)}
            className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-800"
            aria-label="Statistical Variable"
          >
            {Object.entries(VARIABLE_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>

          <div className="flex items-center p-1 bg-slate-200/70 rounded-md text-xs">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'fake', label: 'Fake' },
                { id: 'genuine', label: 'Genuine' },
                { id: 'suspicious', label: 'Suspicious' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubset(tab.id)}
                className={`px-2.5 py-1.5 rounded font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  subset === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Descriptive Statistics Summary Grid */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Observations (N)', val: String(stats.count) },
          { label: 'Mean (μ / x̄)', val: formatNum(stats.mean) },
          { label: 'Median (Q2)', val: formatNum(stats.median) },
          {
            label: 'Mode',
            val:
              stats.mode.length > 0
                ? stats.mode.map((m) => formatNum(m, 1)).join(', ')
                : '0.0',
          },
          { label: 'Sample Variance (s²)', val: formatNum(stats.sampleVariance) },
          { label: 'Std. Deviation (s)', val: formatNum(stats.stdDev) },
          { label: 'Minimum', val: formatNum(stats.min) },
          { label: 'Q1 (25th Pct)', val: formatNum(stats.q1) },
          { label: 'Q3 (75th Pct)', val: formatNum(stats.q3) },
          { label: 'IQR (Q3 - Q1)', val: formatNum(stats.iqr) },
          { label: 'Maximum', val: formatNum(stats.max) },
          { label: 'Skewness (γ₁)', val: formatNum(stats.skewness, 3) },
        ].map((metric) => (
          <div
            key={metric.label}
            className="bg-white border border-slate-200 rounded-lg p-3.5"
          >
            <span className="text-[11px] text-slate-500 block mb-1">
              {metric.label}
            </span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {metric.val}
            </span>
          </div>
        ))}
      </section>

      {/* Language-Wise Statistical Dashboard Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Language-Wise Statistical Dashboard (All 11 Languages)
            </h2>
            <p className="text-xs text-slate-500">
              Click any language row to filter the descriptive charts above
            </p>
          </div>
          {languageFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setLanguageFilter('All')}
              className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
            >
              Reset to All Languages
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Language</th>
                <th className="py-2.5 px-4 font-semibold">Script</th>
                <th className="py-2.5 px-4 font-semibold text-right">N</th>
                <th className="py-2.5 px-4 font-semibold text-right">Fake / Genuine</th>
                <th className="py-2.5 px-4 font-semibold text-right">Mean Conf.</th>
                <th className="py-2.5 px-4 font-semibold text-right">Conf. Std Dev</th>
                <th className="py-2.5 px-4 font-semibold text-right">Mean Sensationalism</th>
                <th className="py-2.5 px-4 font-semibold text-right">Mean Word Count</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {languageStatsRows.map((row) => {
                const isSelected = languageFilter === row.lang;
                return (
                  <tr
                    key={row.lang}
                    onClick={() => setLanguageFilter(row.lang)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {row.lang}{' '}
                      <span className="font-normal text-slate-500">
                        ({row.nativeName})
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {row.script}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                      {row.total}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                      <span className="text-red-700 font-semibold">{row.fakeCount}</span>
                      {' / '}
                      <span className="text-emerald-700 font-semibold">
                        {row.genuineCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                      {formatNum(row.confStats.mean, 1)}%
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                      {formatNum(row.confStats.stdDev, 2)}%
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                      {formatNum(row.sensStats.mean, 1)}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                      {formatNum(row.wordStats.mean, 0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Histogram + Box Plot */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Histogram: {VARIABLE_META[selectedVar].label}
              </h2>
              <p className="text-xs text-slate-500">
                {languageFilter === 'All' ? 'All 11 languages' : languageFilter} · {binCount} bins
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span>Bins:</span>
              <input
                type="range"
                min={5}
                max={10}
                value={binCount}
                onChange={(e) => setBinCount(Number(e.target.value))}
                className="w-20 accent-blue-600"
              />
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {binCount}
              </span>
            </label>
          </div>
          <HistogramChart
            bins={histogramBins}
            variableLabel={VARIABLE_META[selectedVar].label}
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Box Plot Comparison: {VARIABLE_META[selectedVar].label}
            </h2>
            <p className="text-xs text-slate-500">
              Displays 1.5×IQR whiskers, Q1–Q3 box, median bar, and outliers
            </p>
          </div>
          <BoxPlotChart
            groups={boxPlotGroups}
            unit={VARIABLE_META[selectedVar].unit}
          />
        </div>
      </section>

      {/* Frequency Distribution Table + Pearson Correlation Matrix */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Frequency Distribution Table
            </h2>
            <p className="text-xs text-slate-500">
              Absolute, relative, and cumulative frequency across intervals
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Class Interval</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Frequency</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Relative %</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Cumulative %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {histogramBins
                  .reduce<{ bin: typeof histogramBins[number]; cumPct: number }[]>(
                    (acc, bin) => {
                      const prev = acc.length > 0 ? acc[acc.length - 1].cumPct : 0;
                      acc.push({
                        bin,
                        cumPct: Math.min(100, prev + bin.percentage),
                      });
                      return acc;
                    },
                    []
                  )
                  .map(({ bin, cumPct }) => (
                    <tr key={bin.label} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 text-slate-900">{bin.label}</td>
                      <td className="py-2.5 px-4 text-right text-slate-900">
                        {bin.count}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-600">
                        {bin.percentage.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right text-blue-700 font-medium">
                        {cumPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Pearson Correlation Matrix (r)
            </h2>
            <p className="text-xs text-slate-500">
              Linear correlation computed across {corrRecords.length} classified observations
            </p>
          </div>
          <div className="overflow-x-auto p-4">
            <table className="w-full text-center text-xs border-collapse">
              <thead>
                <tr>
                  <th className="p-2 text-left text-slate-600 font-semibold">Feature</th>
                  {corrFeatures.map((col) => (
                    <th key={col.key} className="p-2 text-slate-700 font-semibold">
                      {col.shortLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {corrFeatures.map((row) => (
                  <tr key={row.key} className="border-t border-slate-100">
                    <td className="p-2.5 text-left font-semibold text-slate-800">
                      {row.shortLabel}
                    </td>
                    {corrFeatures.map((col) => {
                      const x = corrRecords.map((item) => item[row.key] || 0);
                      const y = corrRecords.map((item) => item[col.key] || 0);
                      const r = computePearsonCorrelation(x, y);
                      const absR = Math.abs(r);
                      const bgStyle =
                        row.key === col.key
                          ? 'bg-slate-900 text-white'
                          : r > 0.35
                          ? 'bg-blue-100 text-blue-900'
                          : r < -0.35
                          ? 'bg-cyan-100 text-cyan-950'
                          : absR > 0.15
                          ? 'bg-slate-100 text-slate-800'
                          : 'bg-white text-slate-500';
                      return (
                        <td
                          key={col.key}
                          className={`p-2.5 font-mono tabular-nums font-medium border border-slate-100 ${bgStyle}`}
                        >
                          {r.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
