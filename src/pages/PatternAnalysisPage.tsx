import React from 'react';
import { AnalysisRecord, SUPPORTED_LANGUAGES } from '../types/analysis';
import {
  GroupedBarChart,
  HorizontalBarChart,
  TrendLineChart,
} from '../components/charts/InteractiveCharts';
import { LANGUAGE_REGISTRY } from '../utils/languageSupport';

interface PatternAnalysisPageProps {
  records: AnalysisRecord[];
}

const CONTENT_LABELS: Record<AnalysisRecord['contentType'], string> = {
  url: 'URL Article',
  video: 'Video Clip',
  image: 'Screenshot / Image',
  screen_recording: 'Screen Recording',
  text: 'Manual Text',
};

export const PatternAnalysisPage: React.FC<PatternAnalysisPageProps> = ({
  records,
}) => {
  const classifiedRecords = records.filter(
    (r) => r.classification !== 'Pending ML Inference'
  );

  // 1. Category-wise Fake vs Genuine
  const categories = Array.from(new Set(classifiedRecords.map((r) => r.category)));
  const categoryBreakdown = categories.map((cat) => {
    const sub = classifiedRecords.filter((r) => r.category === cat);
    return {
      label: cat,
      primary: sub.filter((r) => r.classification === 'Fake Pattern').length,
      secondary: sub.filter((r) => r.classification === 'Genuine Pattern').length,
      tertiary: sub.filter((r) => r.classification === 'Suspicious Pattern').length,
    };
  });

  // 2. Language-wise Fake vs Genuine across all 11 supported languages
  const languageBreakdown = SUPPORTED_LANGUAGES.map((lang) => {
    const sub = classifiedRecords.filter((r) => r.language === lang);
    return {
      label: `${lang} (${LANGUAGE_REGISTRY[lang].nativeName})`,
      primary: sub.filter((r) => r.classification === 'Fake Pattern').length,
      secondary: sub.filter((r) => r.classification === 'Genuine Pattern').length,
      tertiary: sub.filter((r) => r.classification === 'Suspicious Pattern').length,
    };
  });

  // 3. Language-wise Fake-Pattern Share %
  const languageFakeShare = SUPPORTED_LANGUAGES.map((lang) => {
    const sub = classifiedRecords.filter((r) => r.language === lang);
    const fakeRate =
      sub.length > 0
        ? (sub.filter((r) => r.classification === 'Fake Pattern').length /
            sub.length) *
          100
        : 0;
    return {
      label: `${lang} (n=${sub.length})`,
      value: Number(fakeRate.toFixed(1)),
    };
  });

  // 4. Source-wise analysis (strictly where source data exists)
  const sourcedRecords = classifiedRecords.filter(
    (r) => typeof r.source === 'string' && r.source.trim().length > 0
  );
  const unattributedCount = classifiedRecords.length - sourcedRecords.length;
  const sourceMap = new Map<
    string,
    { total: number; fake: number; genuine: number; avgConf: number; language: string }
  >();
  for (const r of sourcedRecords) {
    const key = r.source!.trim();
    const prev = sourceMap.get(key) || {
      total: 0,
      fake: 0,
      genuine: 0,
      avgConf: 0,
      language: r.language,
    };
    const nextTotal = prev.total + 1;
    sourceMap.set(key, {
      total: nextTotal,
      fake: prev.fake + (r.classification === 'Fake Pattern' ? 1 : 0),
      genuine: prev.genuine + (r.classification === 'Genuine Pattern' ? 1 : 0),
      avgConf: (prev.avgConf * prev.total + (r.confidence || 0)) / nextTotal,
      language: r.language,
    });
  }
  const sourceRows = Array.from(sourceMap.entries()).sort(
    (a, b) => b[1].total - a[1].total
  );

  // 5. Time-based trends (strictly where valid timestamps exist)
  const timestampedRecords = classifiedRecords
    .filter((r) => r.timestamp && !Number.isNaN(Date.parse(r.timestamp)))
    .sort((a, b) => Date.parse(a.timestamp!) - Date.parse(b.timestamp!));

  const dateBuckets = new Map<string, { fake: number; genuine: number }>();
  for (const r of timestampedRecords) {
    const day = r.timestamp!.slice(5, 10);
    const prev = dateBuckets.get(day) || { fake: 0, genuine: 0 };
    if (r.classification === 'Fake Pattern') prev.fake += 1;
    else if (r.classification === 'Genuine Pattern') prev.genuine += 1;
    dateBuckets.set(day, prev);
  }
  const trendPoints = Array.from(dateBuckets.entries()).map(([label, counts]) => ({
    label,
    fakeCount: counts.fake,
    genuineCount: counts.genuine,
  }));

  // 6. Content Type Comparison
  const contentTypeComparison = (
    ['url', 'video', 'image', 'screen_recording', 'text'] as const
  ).map((type) => {
    const sub = classifiedRecords.filter((r) => r.contentType === type);
    const fakeRate =
      sub.length > 0
        ? (sub.filter((r) => r.classification === 'Fake Pattern').length /
            sub.length) *
          100
        : 0;
    return {
      label: `${CONTENT_LABELS[type]} (n=${sub.length})`,
      value: Number(fakeRate.toFixed(1)),
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Multilingual Misinformation Pattern Analysis
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Compare fake and genuine classifications across all 11 languages, domain categories, attributed sources, chronological timestamps, and input modalities.
        </p>
      </div>

      {/* Cross-Language Comparison Section */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Fake vs. Genuine Classifications Across 11 Languages
            </h2>
            <p className="text-xs text-slate-500">
              Direct comparison of Fake Pattern and Genuine Pattern counts per language
            </p>
          </div>
          <GroupedBarChart
            data={languageBreakdown}
            primaryLabel="Fake Pattern"
            secondaryLabel="Genuine Pattern"
            tertiaryLabel="Suspicious Pattern"
            primaryColor="#DC2626"
            secondaryColor="#0891B2"
            tertiaryColor="#D97706"
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Fake-Pattern Share (%) by Language
            </h2>
            <p className="text-xs text-slate-500">
              Proportion of classified records flagged with Fake Pattern indicators
            </p>
          </div>
          <HorizontalBarChart
            data={languageFakeShare}
            unit="%"
            accentColor="#DC2626"
          />
        </div>
      </section>

      {/* Category-wise & Content Type Comparison */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Category-Wise Pattern Distribution
            </h2>
            <p className="text-xs text-slate-500">
              Fake Pattern vs. Genuine Pattern counts across domain topics
            </p>
          </div>
          <GroupedBarChart
            data={categoryBreakdown}
            primaryLabel="Fake Pattern"
            secondaryLabel="Genuine Pattern"
            tertiaryLabel="Suspicious Pattern"
            primaryColor="#DC2626"
            secondaryColor="#2563EB"
            tertiaryColor="#D97706"
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Content Type Fake-Pattern Rate
            </h2>
            <p className="text-xs text-slate-500">
              Share of classified records flagged per modality
            </p>
          </div>
          <HorizontalBarChart
            data={contentTypeComparison}
            unit="%"
            accentColor="#2563EB"
          />
        </div>
      </section>

      {/* Time-based Trends */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="pb-3 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">
            Time-Based Pattern Trends
          </h2>
          <p className="text-xs text-slate-500">
            Plotted across {timestampedRecords.length} classified records with valid ISO timestamps
          </p>
        </div>
        <TrendLineChart points={trendPoints} />
      </section>

      {/* Source-wise Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Source-Wise Breakdown (Where Source Metadata Exists)
          </h2>
          <p className="text-xs text-slate-500">
            Showing {sourcedRecords.length} attributed records · {unattributedCount} unattributed records excluded
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Attributed Source / Domain</th>
                <th className="py-2.5 px-4 font-semibold">Language</th>
                <th className="py-2.5 px-4 font-semibold text-right">Records</th>
                <th className="py-2.5 px-4 font-semibold text-right">Fake Pattern</th>
                <th className="py-2.5 px-4 font-semibold text-right">Genuine Pattern</th>
                <th className="py-2.5 px-4 font-semibold text-right">Mean Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sourceRows.map(([source, info]) => (
                <tr key={source} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono text-slate-900">{source}</td>
                  <td className="py-2.5 px-4 text-slate-700">{info.language}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                    {info.total}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-red-700 font-semibold">
                    {info.fake}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-emerald-700 font-semibold">
                    {info.genuine}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-800">
                    {info.avgConf.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
