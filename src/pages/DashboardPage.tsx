import React, { useState } from 'react';
import {
  ArrowRight,
  FileSearch,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  BarChart2,
  Link2,
  Video,
  Image as ImageIcon,
  MonitorPlay,
  FileText,
  Info,
} from 'lucide-react';
import {
  AnalysisRecord,
  DatasetScope,
  PageId,
  SUPPORTED_LANGUAGES,
} from '../types/analysis';
import {
  PieDonutChart,
  HorizontalBarChart,
  GroupedBarChart,
} from '../components/charts/InteractiveCharts';

interface DashboardPageProps {
  records: AnalysisRecord[];
  datasetScope?: DatasetScope;
  onNavigate: (page: PageId) => void;
  onInspectRecord: (recordId: string) => void;
}

const CONTENT_TYPE_LABELS: Record<AnalysisRecord['contentType'], string> = {
  url: 'URL Article',
  video: 'Video Clip',
  image: 'Screenshot / Image',
  screen_recording: 'Screen Recording',
  text: 'Manual Text',
};

export const DashboardPage: React.FC<DashboardPageProps> = ({
  records,
  datasetScope = 'all',
  onNavigate,
  onInspectRecord,
}) => {
  const [comparisonDimension, setComparisonDimension] = useState<
    'content_type' | 'language' | 'category'
  >('content_type');

  const total = records.length;
  const classifiedRecords = records.filter(
    (r) => r.classification !== 'Pending ML Inference' && r.confidence !== null
  );
  const fakeCount = classifiedRecords.filter(
    (r) => r.classification === 'Fake Pattern'
  ).length;
  const genuineCount = classifiedRecords.filter(
    (r) => r.classification === 'Genuine Pattern'
  ).length;
  const suspiciousCount = classifiedRecords.filter(
    (r) => r.classification === 'Suspicious Pattern'
  ).length;
  const pendingCount = total - classifiedRecords.length;

  const denom = Math.max(1, classifiedRecords.length);
  const fakePct = (fakeCount / denom) * 100;
  const genuinePct = (genuineCount / denom) * 100;
  const suspiciousPct = (suspiciousCount / denom) * 100;

  const meanConfidence =
    classifiedRecords.length > 0
      ? classifiedRecords.reduce((sum, r) => sum + (r.confidence || 0), 0) /
        classifiedRecords.length
      : 0;

  const sampleCount = records.filter(
    (r) => r.inferenceOrigin === 'sample_reference'
  ).length;
  const liveCount = records.length - sampleCount;
  const scopeTag =
    datasetScope === 'live'
      ? 'Live / Persisted Data'
      : datasetScope === 'sample'
      ? 'Sample / Demo Data'
      : liveCount > 0
      ? `${liveCount} Live + ${sampleCount} Sample`
      : 'Sample / Demo Data';
  const scopeLabel =
    datasetScope === 'live'
      ? `Live Analyzed Only (${liveCount} persisted/session records)`
      : datasetScope === 'sample'
      ? `Sample Demo Only (${sampleCount} reference records)`
      : `Combined Corpus (${liveCount} live/persisted + ${sampleCount} sample reference)`;

  // Content-type distribution across all 5 requested input modalities
  const contentTypeCounts = (
    ['url', 'video', 'image', 'screen_recording', 'text'] as const
  ).map((type) => ({
    label: CONTENT_TYPE_LABELS[type],
    value: records.filter((r) => r.contentType === type).length,
  }));

  // Language-wise distribution across all 11 supported languages
  const languageCountData = SUPPORTED_LANGUAGES.map((lang) => ({
    label: lang,
    value: records.filter((r) => r.language === lang).length,
  }));

  // News category distribution
  const catMap = new Map<string, number>();
  for (const r of records) {
    catMap.set(r.category, (catMap.get(r.category) || 0) + 1);
  }
  const categoryData = Array.from(catMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }));

  // Fake vs Genuine (and Suspicious) Comparison Datasets
  const comparisonByContentType = (
    ['url', 'video', 'image', 'screen_recording', 'text'] as const
  ).map((type) => {
    const sub = classifiedRecords.filter((r) => r.contentType === type);
    return {
      label: CONTENT_TYPE_LABELS[type],
      primary: sub.filter((r) => r.classification === 'Fake Pattern').length,
      secondary: sub.filter((r) => r.classification === 'Genuine Pattern').length,
      tertiary: sub.filter((r) => r.classification === 'Suspicious Pattern').length,
    };
  });

  const comparisonByLanguage = SUPPORTED_LANGUAGES.map((lang) => {
    const sub = classifiedRecords.filter((r) => r.language === lang);
    return {
      label: lang,
      primary: sub.filter((r) => r.classification === 'Fake Pattern').length,
      secondary: sub.filter((r) => r.classification === 'Genuine Pattern').length,
      tertiary: sub.filter((r) => r.classification === 'Suspicious Pattern').length,
    };
  });

  const comparisonByCategory = Array.from(catMap.keys()).map((cat) => {
    const sub = classifiedRecords.filter((r) => r.category === cat);
    return {
      label: cat,
      primary: sub.filter((r) => r.classification === 'Fake Pattern').length,
      secondary: sub.filter((r) => r.classification === 'Genuine Pattern').length,
      tertiary: sub.filter((r) => r.classification === 'Suspicious Pattern').length,
    };
  });

  const activeComparisonData =
    comparisonDimension === 'content_type'
      ? comparisonByContentType
      : comparisonDimension === 'language'
      ? comparisonByLanguage
      : comparisonByCategory;

  const quickLaunch = [
    { id: 'url-analyzer' as PageId, label: 'URL Analyzer', icon: Link2 },
    { id: 'video-analyzer' as PageId, label: 'Video Analyzer', icon: Video },
    { id: 'image-analyzer' as PageId, label: 'Screenshot OCR', icon: ImageIcon },
    { id: 'screen-recording-analyzer' as PageId, label: 'Screen Recording', icon: MonitorPlay },
    { id: 'text-analyzer' as PageId, label: 'Text Analyzer', icon: FileText },
  ];

  return (
    <div className="space-y-6">
      {/* Dark Navy Academic Header Banner */}
      <section className="bg-[#0B162C] text-white rounded-lg border border-slate-800 p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="max-w-3xl space-y-2">
            <p className="text-xs font-medium text-cyan-300">
              {scopeLabel} · 11-Language Multimodal ML Workbench
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white text-balance">
              Multimodal Fake News Detection and Misinformation Pattern Analysis System
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Interactive overview of analyzed multimodal content across URL, video, screenshot, screen recording, and 11-language text inputs. Switch Dataset Scope above to inspect Live Analyzed Only records separately from Sample Demo records.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {quickLaunch.map((q) => {
              const Icon = q.icon;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onNavigate(q.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-slate-800 hover:bg-blue-600 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Icon className="w-3.5 h-3.5 text-cyan-300" />
                  {q.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Explicit Dataset Origin Notice */}
      <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-blue-200 bg-blue-50/70 text-xs text-slate-800">
        <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-slate-900">
            Data Provenance Notice:{' '}
          </span>
          {datasetScope === 'live'
            ? `Showing strictly your live/persisted records (${liveCount} items). Sample demo data is excluded.`
            : datasetScope === 'sample'
            ? `Showing ${sampleCount} labelled sample/demo items only. Live user records are excluded in this view.`
            : `Showing ${liveCount} live/persisted items alongside ${sampleCount} clearly tagged Sample / Demo items${
                pendingCount > 0 ? ` (${pendingCount} awaiting Phase 2+ ML classification)` : ''
              }.`}
        </div>
      </div>

      {/* 5 KPI Cards: Total, Fake, Genuine, Suspicious, Mean Confidence */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Total Analyzed Content</span>
            <FileSearch className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {total}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {scopeTag} · 5 modalities
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Fake Content</span>
            <ShieldAlert className="w-4 h-4 text-red-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {fakeCount}{' '}
            <span className="text-sm font-semibold text-red-700">
              ({fakePct.toFixed(1)}%)
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Fake Pattern count &amp; share
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Genuine Content</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {genuineCount}{' '}
            <span className="text-sm font-semibold text-emerald-700">
              ({genuinePct.toFixed(1)}%)
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Genuine Pattern count &amp; share
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Suspicious Content</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {suspiciousCount}{' '}
            <span className="text-sm font-semibold text-amber-700">
              ({suspiciousPct.toFixed(1)}%)
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Suspicious / unverified claims
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Mean Confidence</span>
            <BarChart2 className="w-4 h-4 text-cyan-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {meanConfidence.toFixed(1)}%
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Across {classifiedRecords.length} classified items
          </p>
        </div>
      </section>

      {/* Percentage Distribution Bar + Interactive Pie Chart + Content Type Distribution */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Classification Percentage Distribution
              </h2>
              <p className="text-xs text-slate-500">
                Fake, Genuine, and Suspicious breakdown ({scopeTag})
              </p>
            </div>
          </div>

          <PieDonutChart
            centerLabel={datasetScope === 'live' ? 'Live Corpus' : 'Active Corpus'}
            centerValue={classifiedRecords.length}
            data={[
              { label: 'Fake Pattern', value: fakeCount, color: '#DC2626' },
              { label: 'Genuine Pattern', value: genuineCount, color: '#0284C7' },
              { label: 'Suspicious Pattern', value: suspiciousCount, color: '#D97706' },
            ]}
          />

          {/* Stacked Percentage Share Bar */}
          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600 font-mono tabular-nums">
              <span>Fake: {fakePct.toFixed(1)}%</span>
              <span>Genuine: {genuinePct.toFixed(1)}%</span>
              <span>Suspicious: {suspiciousPct.toFixed(1)}%</span>
            </div>
            <div className="h-3 w-full rounded-sm overflow-hidden flex bg-slate-100">
              <div
                style={{ width: `${fakePct}%` }}
                className="bg-red-600 transition-all duration-300"
                title={`Fake Pattern: ${fakePct.toFixed(1)}%`}
              />
              <div
                style={{ width: `${genuinePct}%` }}
                className="bg-sky-600 transition-all duration-300"
                title={`Genuine Pattern: ${genuinePct.toFixed(1)}%`}
              />
              <div
                style={{ width: `${suspiciousPct}%` }}
                className="bg-amber-600 transition-all duration-300"
                title={`Suspicious Pattern: ${suspiciousPct.toFixed(1)}%`}
              />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Content-Type Distribution
            </h2>
            <p className="text-xs text-slate-500">
              URL, Video, Screenshot, Screen Recording, and Text counts &amp; percentages ({scopeTag})
            </p>
          </div>
          <HorizontalBarChart data={contentTypeCounts} accentColor="#2563EB" />
        </div>
      </section>

      {/* Interactive Fake vs Genuine (and Suspicious) Comparison Chart */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Fake vs. Genuine Comparison Charts ({scopeTag})
            </h2>
            <p className="text-xs text-slate-500">
              Compare Fake, Genuine, and Suspicious classifications across content types, all 11 languages, or news categories
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md text-xs">
            {(
              [
                { id: 'content_type', label: 'By Content Type' },
                { id: 'language', label: 'By Language (11)' },
                { id: 'category', label: 'By Category' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setComparisonDimension(tab.id)}
                className={`px-3 py-1.5 rounded font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  comparisonDimension === tab.id
                    ? 'bg-[#0B162C] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <GroupedBarChart
          data={activeComparisonData}
          primaryLabel="Fake Pattern"
          secondaryLabel="Genuine Pattern"
          tertiaryLabel="Suspicious Pattern"
          primaryColor="#DC2626"
          secondaryColor="#0284C7"
          tertiaryColor="#D97706"
        />
      </section>

      {/* Language-Wise Distribution (All 11 Languages) + News Category Distribution */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Language-Wise Distribution (11 Supported Languages)
            </h2>
            <p className="text-xs text-slate-500">
              English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi &amp; Urdu ({scopeTag})
            </p>
          </div>
          <HorizontalBarChart data={languageCountData} accentColor="#0891B2" />
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              News Category Distribution
            </h2>
            <p className="text-xs text-slate-500">
              Topical coverage across Politics, Health, Finance, Science &amp; Tech, Climate, and Entertainment ({scopeTag})
            </p>
          </div>
          <HorizontalBarChart data={categoryData} accentColor="#2563EB" />
        </div>
      </section>

      {/* Recent Analysis History Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Recent Analysis History ({scopeTag})
            </h2>
            <p className="text-xs text-slate-500">
              Click any row to open the full individual report with original script, optional English translation, and PDF export
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            View All Reports &amp; History
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-semibold">ID</th>
                <th className="py-2.5 px-4 font-semibold">Title</th>
                <th className="py-2.5 px-4 font-semibold">Content Type</th>
                <th className="py-2.5 px-4 font-semibold">Category</th>
                <th className="py-2.5 px-4 font-semibold">Language</th>
                <th className="py-2.5 px-4 font-semibold">Classification</th>
                <th className="py-2.5 px-4 font-semibold text-right">Confidence</th>
                <th className="py-2.5 px-4 font-semibold">Data Origin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-8 px-4 text-center text-xs text-slate-500"
                  >
                    No live analyzed records found in this scope yet. Run an analyzer and save the result, or switch Dataset Scope to All Records.
                  </td>
                </tr>
              ) : (
                records.slice(0, 10).map((rec) => {
                  const isFake = rec.classification === 'Fake Pattern';
                  const isSuspicious = rec.classification === 'Suspicious Pattern';
                  const isPending = rec.classification === 'Pending ML Inference';
                  return (
                    <tr
                      key={rec.id}
                      onClick={() => onInspectRecord(rec.id)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {rec.id}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 max-w-xs truncate">
                        {rec.title}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {CONTENT_TYPE_LABELS[rec.contentType]}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {rec.category}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {rec.language}
                      </td>
                      <td
                        className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
                          isFake
                            ? 'text-red-700'
                            : isSuspicious || isPending
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {rec.classification}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {rec.confidence !== null ? `${rec.confidence.toFixed(1)}%` : 'Pending'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                        {rec.inferenceOrigin === 'sample_reference'
                          ? 'Sample / Demo'
                          : `${
                              rec.inferenceOrigin === 'gemini_live'
                                ? 'Gemini Live'
                                : rec.inferenceOrigin === 'fastapi_live'
                                ? 'FastAPI Live'
                                : 'Preprocessed'
                            }${
                              rec.storageOrigin === 'local_fallback'
                                ? ' · Local Fallback'
                                : rec.storageOrigin === 'firestore'
                                ? ' · Firestore'
                                : ''
                            }`}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
