import React, { useState } from 'react';
import { Download, Search, FileSpreadsheet, FileText, Languages, Trash2, Edit3, Check, X } from 'lucide-react';
import {
  AnalysisRecord,
  FastApiConnectionState,
  NewsCategory,
  NewsLanguage,
  SUPPORTED_LANGUAGES,
} from '../types/analysis';
import { computeDescriptiveStats, formatNum } from '../utils/statistics';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../utils/languageSupport';
import {
  downloadIndividualReportPdf,
  downloadLanguageSpecificPdf,
  downloadStatisticalSummaryPdf,
} from '../utils/pdfExport';
import { ClassificationResultPanel } from '../components/shared/ClassificationResultPanel';

interface ReportsPageProps {
  records: AnalysisRecord[];
  selectedRecordId: string;
  onSelectRecordId: (id: string) => void;
  connection: FastApiConnectionState;
  onUpdateRecord?: (
    id: string,
    patch: Partial<Pick<AnalysisRecord, 'title' | 'category' | 'notes'>>
  ) => Promise<void>;
  onDeleteRecord?: (id: string) => Promise<void>;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({
  records,
  selectedRecordId,
  onSelectRecordId,
  connection,
  onUpdateRecord,
  onDeleteRecord,
}) => {
  const [activeTab, setActiveTab] = useState<
    'individual' | 'language' | 'statistical' | 'history'
  >('individual');
  const [selectedReportLang, setSelectedReportLang] =
    useState<NewsLanguage>('Telugu');
  const [showLangTranslations, setShowLangTranslations] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [langFilter, setLangFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<NewsCategory>('Politics');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const activeRecord =
    records.find((r) => r.id === selectedRecordId) || records[0];

  const classifiedRecords = records.filter(
    (r) => r.classification !== 'Pending ML Inference'
  );
  const confidenceStats = computeDescriptiveStats(
    classifiedRecords
      .map((r) => r.confidence)
      .filter((v): v is number => v !== null)
  );
  const sensationalismStats = computeDescriptiveStats(
    classifiedRecords
      .map((r) => r.sensationalismIndex)
      .filter((v): v is number => v !== null)
  );
  const wordCountStats = computeDescriptiveStats(records.map((r) => r.wordCount));

  // Language-specific report data
  const langRecords = records.filter((r) => r.language === selectedReportLang);
  const langClassified = langRecords.filter(
    (r) => r.classification !== 'Pending ML Inference'
  );
  const langFake = langClassified.filter(
    (r) => r.classification === 'Fake Pattern'
  ).length;
  const langGenuine = langClassified.filter(
    (r) => r.classification === 'Genuine Pattern'
  ).length;
  const langSuspicious = langClassified.filter(
    (r) => r.classification === 'Suspicious Pattern'
  ).length;
  const langConfStats = computeDescriptiveStats(
    langClassified
      .map((r) => r.confidence)
      .filter((v): v is number => v !== null)
  );
  const langMeta = LANGUAGE_REGISTRY[selectedReportLang];

  const filteredHistory = records.filter((r) => {
    const matchesSearch =
      !searchQuery.trim() ||
      r.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.source || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === 'all' || r.contentType === typeFilter;
    const matchesLang = langFilter === 'all' || r.language === langFilter;
    const matchesClass = classFilter === 'all' || r.classification === classFilter;
    return matchesSearch && matchesType && matchesLang && matchesClass;
  });

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(records, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'multimodal_11lang_analysis_corpus.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const beginEdit = (rec: AnalysisRecord) => {
    setEditingId(rec.id);
    setEditTitle(rec.title);
    setEditCategory(rec.category);
    setEditNotes(rec.notes || '');
  };

  const handleSaveEdit = async () => {
    if (!editingId || !onUpdateRecord) return;
    setSavingEdit(true);
    try {
      await onUpdateRecord(editingId, {
        title: editTitle.trim(),
        category: editCategory,
        notes: editNotes.trim(),
      });
      setEditingId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Multilingual Reports &amp; Analysis History
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Inspect individual reports (original script + optional English translation), generate language-specific analysis reports across 11 languages, manage persisted records, and export PDF/JSON summaries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadStatisticalSummaryPdf(
                records,
                confidenceStats,
                sensationalismStats,
                wordCountStats
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download Statistical PDF
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export UTF-8 JSON
          </button>
        </div>
      </div>

      {/* Section Switcher */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/75 rounded-lg w-fit">
        {(
          [
            { id: 'individual', label: 'Individual Analysis Report' },
            { id: 'language', label: 'Language-Specific Report' },
            { id: 'statistical', label: 'Statistical Summary' },
            { id: 'history', label: `Analysis History (${records.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Individual Report */}
      {activeTab === 'individual' && !activeRecord && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-600">
          No records match the current dataset scope. Run an analyzer and click Save to History, or switch Dataset Scope above.
        </div>
      )}

      {activeTab === 'individual' && activeRecord && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <FileText className="w-4 h-4 text-blue-600" />
              <span className="font-semibold text-slate-700">Select Record:</span>
              <select
                value={activeRecord.id}
                onChange={(e) => onSelectRecordId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900 max-w-md"
                aria-label="Select Analysis Record"
              >
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} ({r.language}) — {r.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeRecord.inferenceOrigin !== 'sample_reference' && onUpdateRecord && (
                <button
                  type="button"
                  onClick={() => beginEdit(activeRecord)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-md cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Metadata
                </button>
              )}
              {activeRecord.inferenceOrigin !== 'sample_reference' && onDeleteRecord && (
                <button
                  type="button"
                  onClick={() => void onDeleteRecord(activeRecord.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 rounded-md cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Record
                </button>
              )}
              <button
                type="button"
                onClick={() => downloadIndividualReportPdf(activeRecord)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B162C] hover:bg-blue-900 text-white rounded-md transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-cyan-300" />
                Download Record PDF
              </button>
            </div>
          </div>

          {editingId === activeRecord.id && (
            <div className="bg-white border border-blue-200 rounded-lg p-4 space-y-3 text-xs">
              <div className="font-semibold text-slate-900">
                Update Persisted Record ({activeRecord.id})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1 font-medium">Title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1 font-medium">Category</label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as NewsCategory)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white"
                  >
                    {(['Politics', 'Health', 'Finance', 'Science & Tech', 'Climate', 'Entertainment'] as const).map(
                      (c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-slate-600 mb-1 font-medium">Researcher Notes</label>
                <textarea
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md"
                  placeholder="Optional researcher annotations..."
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => void handleSaveEdit()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-md cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-md cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>
            </div>
          )}

          <ClassificationResultPanel
            record={activeRecord}
            connection={connection}
          />
        </div>
      )}

      {/* Tab 2: Language-Specific Analysis Report */}
      {activeTab === 'language' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-3">
                <Languages className="w-5 h-5 text-blue-600" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Language-Specific Report: {selectedReportLang} ({langMeta.nativeName})
                  </h2>
                  <p className="text-xs text-slate-500 font-mono">
                    Script: {langMeta.script} · ISO: {langMeta.iso639_1} · OCR: {langMeta.ocrCode} · ASR: {langMeta.asrCode}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedReportLang}
                  onChange={(e) =>
                    setSelectedReportLang(e.target.value as NewsLanguage)
                  }
                  className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-md bg-white text-slate-900"
                  aria-label="Select Language for Report"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang} ({LANGUAGE_REGISTRY[lang].nativeName})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setShowLangTranslations((s) => !s)}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 bg-slate-50 hover:bg-slate-100 rounded-md text-slate-800 cursor-pointer"
                >
                  {showLangTranslations ? 'Hide EN Translations' : 'Show EN Translations'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadLanguageSpecificPdf(
                      selectedReportLang,
                      langRecords,
                      langConfStats
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B162C] hover:bg-blue-900 text-white rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-300" />
                  Download {selectedReportLang} PDF
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-3 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Total Records</span>
                <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {langRecords.length}
                </span>
              </div>
              <div className="p-3 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Fake Pattern</span>
                <span className="text-lg font-bold font-mono tabular-nums text-red-700">
                  {langFake}
                </span>
              </div>
              <div className="p-3 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Genuine Pattern</span>
                <span className="text-lg font-bold font-mono tabular-nums text-emerald-700">
                  {langGenuine}
                </span>
              </div>
              <div className="p-3 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Suspicious Pattern</span>
                <span className="text-lg font-bold font-mono tabular-nums text-amber-700">
                  {langSuspicious}
                </span>
              </div>
              <div className="p-3 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Mean Confidence</span>
                <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {formatNum(langConfStats.mean, 1)}%
                </span>
              </div>
              <div className="p-3 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Confidence Std Dev</span>
                <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {formatNum(langConfStats.stdDev, 2)}%
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {langRecords.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No records recorded yet for {selectedReportLang}.
                </p>
              ) : (
                langRecords.map((r) => {
                  const rtl = isRtlLanguage(r.language);
                  const isFake = r.classification === 'Fake Pattern';
                  const isSuspicious = r.classification === 'Suspicious Pattern';
                  const isPending = r.classification === 'Pending ML Inference';
                  return (
                    <div
                      key={r.id}
                      className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-700">
                          {r.id} · {r.contentType.toUpperCase()} · {r.category}
                        </span>
                        <div className="flex items-center gap-3">
                          <span
                            className={`font-semibold ${
                              isPending || isSuspicious
                                ? 'text-amber-700'
                                : isFake
                                ? 'text-red-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {r.assessmentLabel || r.classification}
                            {r.confidence !== null
                              ? ` (${r.confidence.toFixed(1)}%)`
                              : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectRecordId(r.id);
                              setActiveTab('individual');
                            }}
                            className="text-blue-600 hover:underline font-medium cursor-pointer"
                          >
                            Open Full Report
                          </button>
                        </div>
                      </div>

                      <div
                        dir={rtl ? 'rtl' : 'ltr'}
                        className={`text-sm font-medium text-slate-900 ${
                          rtl ? 'text-right' : 'text-left'
                        }`}
                      >
                        {r.excerpt}
                      </div>

                      {showLangTranslations &&
                        r.englishTranslation &&
                        r.language !== 'English' && (
                          <div className="p-2.5 rounded bg-cyan-50/70 border border-cyan-200 text-xs text-slate-800">
                            <span className="font-semibold text-cyan-900">
                              English Translation:{' '}
                            </span>
                            {r.englishTranslation}
                          </div>
                        )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Statistical Summary */}
      {activeTab === 'statistical' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Corpus Statistical Summary Report (N = {records.length})
              </h2>
              <p className="text-xs text-slate-500">
                Computed dynamically across all 11 supported languages
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadStatisticalSummaryPdf(
                  records,
                  confidenceStats,
                  sensationalismStats,
                  wordCountStats
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Summary PDF
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Metric Variable</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Mean</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Median</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Variance (s²)</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Std. Dev (s)</th>
                  <th className="py-2.5 px-4 font-semibold text-right">IQR</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Min – Max</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {[
                  { name: 'Confidence Score (%)', s: confidenceStats },
                  { name: 'Sensationalism Index (0–100)', s: sensationalismStats },
                  { name: 'Document Word Count', s: wordCountStats },
                ].map((row) => (
                  <tr key={row.name} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-sans font-semibold text-slate-900">
                      {row.name}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-900">
                      {formatNum(row.s.mean)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-900">
                      {formatNum(row.s.median)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {formatNum(row.s.sampleVariance)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {formatNum(row.s.stdDev)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {formatNum(row.s.iqr)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {formatNum(row.s.min, 1)} – {formatNum(row.s.max, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Searchable Analysis History */}
      {activeTab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, ID, or source..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
              aria-label="Filter by language"
            >
              <option value="all">All 11 Languages</option>
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
              aria-label="Filter by modality"
            >
              <option value="all">All Modalities</option>
              <option value="url">URL</option>
              <option value="video">Video</option>
              <option value="image">Screenshot / Image</option>
              <option value="screen_recording">Screen Recording</option>
              <option value="text">Text</option>
            </select>

            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
              aria-label="Filter by classification"
            >
              <option value="all">All Classifications</option>
              <option value="Fake Pattern">Fake Pattern</option>
              <option value="Genuine Pattern">Genuine Pattern</option>
              <option value="Suspicious Pattern">Suspicious Pattern</option>
              <option value="Pending ML Inference">Pending ML Inference</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">ID</th>
                  <th className="py-2.5 px-4 font-semibold">Title</th>
                  <th className="py-2.5 px-4 font-semibold">Type</th>
                  <th className="py-2.5 px-4 font-semibold">Language</th>
                  <th className="py-2.5 px-4 font-semibold">Classification</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Confidence</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-8 px-4 text-center text-xs text-slate-500"
                    >
                      No records match the active Dataset Scope or search filters.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {r.id}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 max-w-xs">
                        <div className="truncate">{r.title}</div>
                        {r.sourceUrl && (
                          <div className="text-[11px] font-mono text-slate-500 truncate">
                            {r.sourceUrl}
                          </div>
                        )}
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          {r.inferenceOrigin === 'sample_reference'
                            ? 'Sample / Demo Reference'
                            : r.storageOrigin === 'local_fallback'
                            ? 'Local UID Fallback (Not in Firestore)'
                            : r.storageOrigin === 'firestore'
                            ? 'Firebase Firestore'
                            : 'Session Only'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {r.contentType}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {r.language}
                      </td>
                      <td
                        className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
                          r.classification === 'Pending ML Inference' ||
                          r.classification === 'Suspicious Pattern'
                            ? 'text-amber-700'
                            : r.classification === 'Fake Pattern'
                            ? 'text-red-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {r.assessmentLabel || r.classification}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right">
                        {r.confidence !== null ? `${r.confidence.toFixed(1)}%` : 'Pending'}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRecordId(r.id);
                            setActiveTab('individual');
                          }}
                          className="text-blue-600 hover:underline font-medium cursor-pointer"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadIndividualReportPdf(r)}
                          className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                        >
                          PDF
                        </button>
                        {r.inferenceOrigin !== 'sample_reference' && onDeleteRecord && (
                          <button
                            type="button"
                            onClick={() => void onDeleteRecord(r.id)}
                            className="text-red-600 hover:text-red-800 font-medium cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
