import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  BookmarkPlus,
  ShieldAlert,
  Clock,
  Code2,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  FileText,
  AlertTriangle,
} from 'lucide-react';
import {
  AnalysisRecord,
  FastApiConnectionState,
  isFakeClassification,
  isSuspiciousClassification,
  isPendingClassification,
  isGenuineClassification,
  normalizeVerdictLabel,
} from '../../types/analysis';
import { downloadIndividualReportPdf } from '../../utils/pdfExport';
import { TranslationPanel } from './TranslationPanel';
import { isRtlLanguage } from '../../utils/languageSupport';

interface ClassificationResultPanelProps {
  record: AnalysisRecord;
  connection?: FastApiConnectionState;
  onSaveToHistory?: (
    record: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ) => void;
  savedInHistory?: boolean;
}

export const ClassificationResultPanel: React.FC<ClassificationResultPanelProps> = ({
  record,
  connection,
  onSaveToHistory,
  savedInHistory = false,
}) => {
  const [showPayload, setShowPayload] = useState(false);
  const [showNormalizedText, setShowNormalizedText] = useState(false);

  const ai = record.aiAnalysis;
  const rawVerdict = record.assessmentLabel || ai?.assessmentLabel || record.classification;
  const verdict = normalizeVerdictLabel(rawVerdict);

  const isFake =
    isFakeClassification(rawVerdict) || isFakeClassification(record.classification);
  const isSuspicious =
    !isFake &&
    (isSuspiciousClassification(rawVerdict) ||
      isSuspiciousClassification(record.classification));
  const isPending =
    !isFake &&
    !isSuspicious &&
    (isPendingClassification(rawVerdict) ||
      isPendingClassification(record.classification));
  const isGenuine =
    !isFake &&
    !isSuspicious &&
    !isPending &&
    (isGenuineClassification(rawVerdict) ||
      isGenuineClassification(record.classification));

  const assessmentLabel = verdict;
  const rtl = isRtlLanguage(record.language);

  const assessmentBadgeClass = isFake
    ? 'bg-red-100 text-red-800 border-red-200'
    : isSuspicious
    ? 'bg-amber-100 text-amber-900 border-amber-200'
    : isPending
    ? 'bg-slate-200 text-slate-800 border-slate-300'
    : 'bg-emerald-100 text-emerald-800 border-emerald-200';

  const normalizedPreview =
    ai?.normalizedText || record.preprocessing?.normalizedText;

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Header Strip */}
        <div className="bg-[#0B162C] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <p className="text-xs text-cyan-300 font-medium">
                {record.inferenceOrigin === 'gemini_live'
                  ? `Real Gemini AI Analysis (${ai?.aiModel || 'gemini-3.1-flash-lite'})`
                  : record.inferenceOrigin === 'fastapi_live'
                  ? 'FastAPI Live Multilingual ML Inference'
                  : record.inferenceOrigin === 'client_preprocessed'
                  ? 'Client-Side Preprocessing Complete · Not Submitted to External FastAPI ML'
                  : 'Sample / Demo Dataset Entry (Demonstration Data Only)'}
              </p>
              {assessmentLabel && (
                <span
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${assessmentBadgeClass}`}
                >
                  {assessmentLabel}
                </span>
              )}
            </div>
            <h3
              dir={rtl ? 'rtl' : 'ltr'}
              className={`text-base font-semibold text-white ${rtl ? 'text-right' : 'text-left'}`}
            >
              {record.title}
            </h3>
            {record.sourceUrl && (
              <a
                href={record.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-cyan-200 hover:underline font-mono mt-1 break-all"
              >
                {record.sourceUrl}
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onSaveToHistory && (
              <button
                type="button"
                onClick={() => onSaveToHistory(record)}
                disabled={savedInHistory}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  savedInHistory
                    ? 'bg-slate-700 text-slate-300 cursor-default'
                    : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer'
                }`}
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                {savedInHistory ? 'Saved to History' : 'Save to History'}
              </button>
            )}
            <button
              type="button"
              onClick={() => downloadIndividualReportPdf(record)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export PDF
            </button>
          </div>
        </div>

        {/* Main Metrics Grid */}
        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                {assessmentLabel ? 'AI Assessment Classification' : 'Model Classification'}
              </span>
              <div className="flex items-center gap-2">
                {isFake ? (
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                ) : isSuspicious ? (
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                ) : isPending ? (
                  <AlertCircle className="w-4 h-4 text-slate-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <span
                  className={`text-sm font-bold ${
                    isFake
                      ? 'text-red-700'
                      : isSuspicious
                      ? 'text-amber-800'
                      : isPending
                      ? 'text-slate-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {verdict}
                </span>
              </div>
              {assessmentLabel && (
                <span className="text-[11px] text-slate-500 block mt-1">
                  Corpus Bucket: {record.classification}
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                Confidence Score
              </span>
              {record.confidence !== null ? (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                      {record.confidence.toFixed(1)}%
                    </span>
                    <span className="text-xs text-slate-500">
                      {record.inferenceOrigin === 'gemini_live'
                        ? 'LLM score'
                        : record.inferenceOrigin === 'fastapi_live'
                        ? 'model score'
                        : 'sample ref'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-200 rounded-sm mt-2 overflow-hidden">
                    <div
                      className={`h-full ${
                        isFake
                          ? 'bg-red-600'
                          : isSuspicious
                          ? 'bg-amber-500'
                          : isPending
                          ? 'bg-slate-400'
                          : 'bg-emerald-600'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, record.confidence))}%` }}
                    />
                  </div>
                </>
              ) : (
                <div className="text-xs font-mono text-amber-800 pt-1">
                  Awaiting ML backend
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                Language &amp; Script
              </span>
              <div className="text-sm font-bold text-slate-900">
                {record.language}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 font-mono">
                {record.detectedScript || 'Detected'}
                {rtl ? ' · RTL' : ''}
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                Processing &amp; Telemetry
              </span>
              <div className="text-xs text-slate-700 space-y-0.5 font-mono tabular-nums">
                <div className="truncate" title={record.preprocessing?.preprocessingStatus || 'Extracted'}>
                  Status: {record.preprocessing?.preprocessingStatus || record.extractionStatus || 'Ready'}
                </div>
                <div>Words: {record.wordCount} · Claims: {record.claimCount}</div>
                {record.preprocessing?.rawCharacterCount !== undefined && (
                  <div>
                    Chars: {record.preprocessing.rawCharacterCount} → Norm:{' '}
                    {record.preprocessing.normalizedCharacterCount ?? record.preprocessing.rawCharacterCount}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Phase 2 Structured Gemini AI Analysis Details */}
          {ai && (
            <div className="space-y-4">
              {/* AI Explanation + Supporting Evidence */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
                    AI Assessment Explanation ({ai.aiModel})
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {ai.explanation}
                  </p>
                </div>

                <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    Supporting Evidence &amp; Reasoning Cues
                  </div>
                  {ai.supportingEvidence.length > 0 ? (
                    <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
                      {ai.supportingEvidence.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-500">
                      No additional supporting evidence notes provided.
                    </p>
                  )}
                </div>
              </div>

              {/* Extracted Claims */}
              {ai.extractedClaims.length > 0 && (
                <div className="p-4 rounded-md border border-slate-200 bg-white space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-900">
                      Extracted Claims &amp; Verification Status ({ai.extractedClaims.length})
                    </h4>
                    <span className="text-[11px] text-slate-500">
                      Linguistic claim parsing — external fact-check databases remain authoritative
                    </span>
                  </div>
                  <div className="space-y-2">
                    {ai.extractedClaims.map((c, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded bg-slate-50 border border-slate-200 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-slate-500">
                            {c.claimType}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-white border border-slate-200 text-slate-700">
                            {c.verificationStatus}
                          </span>
                        </div>
                        <p
                          dir={rtl ? 'rtl' : 'ltr'}
                          className={`text-slate-900 leading-relaxed ${
                            rtl ? 'text-right' : 'text-left'
                          }`}
                        >
                          {c.claim}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Named Entities, Dates, Numbers & Suspicious Phrases */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <span className="font-semibold text-slate-800 block">
                    Named Entities
                  </span>
                  {ai.namedEntities.length > 0 ? (
                    <ul className="space-y-1 text-slate-700">
                      {ai.namedEntities.map((ent, idx) => (
                        <li key={idx} className="font-mono text-[11px] break-words">
                          • {ent}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">None identified</span>
                  )}
                </div>

                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <span className="font-semibold text-slate-800 block">
                    Dates Extracted
                  </span>
                  {ai.datesFound.length > 0 ? (
                    <ul className="space-y-1 text-slate-700">
                      {ai.datesFound.map((d, idx) => (
                        <li key={idx} className="font-mono text-[11px] break-words">
                          • {d}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">None identified</span>
                  )}
                </div>

                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <span className="font-semibold text-slate-800 block">
                    Numbers &amp; Quantities
                  </span>
                  {ai.numbersFound.length > 0 ? (
                    <ul className="space-y-1 text-slate-700">
                      {ai.numbersFound.map((num, idx) => (
                        <li key={idx} className="font-mono text-[11px] break-words">
                          • {num}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">None identified</span>
                  )}
                </div>

                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <span className="font-semibold text-slate-800 block">
                    Suspicious Phrases
                  </span>
                  {ai.suspiciousPhrases.length > 0 ? (
                    <ul className="space-y-1 text-amber-900">
                      {ai.suspiciousPhrases.map((phrase, idx) => (
                        <li key={idx} className="font-mono text-[11px] break-words">
                          • {phrase}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">
                      No coercive or deceptive phrasing flagged
                    </span>
                  )}
                </div>
              </div>

              {/* Risk Indicators */}
              {ai.riskIndicators.length > 0 && (
                <div className="p-4 rounded-md border border-slate-200 bg-white space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    Misinformation Risk Indicators ({ai.riskIndicators.length})
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {ai.riskIndicators.map((risk, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded border border-slate-200 bg-slate-50 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {risk.indicator}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded border ${
                              risk.severity === 'high'
                                ? 'bg-red-100 text-red-800 border-red-200'
                                : risk.severity === 'medium'
                                ? 'bg-amber-100 text-amber-900 border-amber-200'
                                : 'bg-slate-200 text-slate-800 border-slate-300'
                            }`}
                          >
                            {risk.severity}
                          </span>
                        </div>
                        <p className="text-slate-700 leading-relaxed">{risk.rationale}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Explicit Fact-Check Boundary */}
              <div className="flex items-start gap-2.5 p-3.5 rounded-md border border-blue-200 bg-blue-50/70 text-xs text-slate-800">
                <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-900">
                    AI Assessment vs. Independently Verified Facts:{' '}
                  </span>
                  {ai.factCheckBoundary}
                </div>
              </div>
            </div>
          )}

          {/* Token Attribution */}
          {record.importantTokens.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-slate-700 mb-2.5">
                Important Tokens &amp; Pattern Attribution Weights
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {record.importantTokens.map((tok) => {
                  const positiveFake = tok.weight >= 0;
                  return (
                    <div
                      key={tok.token}
                      className="flex items-center justify-between px-3 py-2 rounded-md border border-slate-200 bg-white text-xs"
                    >
                      <span className="font-mono font-medium text-slate-900 truncate pr-2">
                        {tok.token}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold shrink-0 ${
                          positiveFake ? 'text-red-700' : 'text-blue-700'
                        }`}
                      >
                        {positiveFake ? '+' : ''}
                        {tok.weight.toFixed(2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Separate Normalized Unicode Copy Inspector */}
          {normalizedPreview && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <button
                type="button"
                onClick={() => setShowNormalizedText((s) => !s)}
                className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  Separate NFC Normalized Unicode Copy (Original Script Untouched)
                </span>
                <span className="text-blue-600">
                  {showNormalizedText ? 'Hide Copy' : 'Inspect Copy'}
                </span>
              </button>
              {showNormalizedText && (
                <div
                  dir={rtl ? 'rtl' : 'ltr'}
                  className={`p-3.5 bg-slate-900 text-slate-100 text-xs font-mono leading-relaxed whitespace-pre-wrap ${
                    rtl ? 'text-right' : 'text-left'
                  }`}
                >
                  {normalizedPreview}
                </div>
              )}
            </div>
          )}

          {/* Prepared FastAPI Payload Inspector */}
          {record.preparedFastApiPayload && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <button
                type="button"
                onClick={() => setShowPayload((p) => !p)}
                className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-blue-600" />
                  {record.inferenceOrigin === 'fastapi_live'
                    ? 'Python FastAPI Request Payload'
                    : 'Prepared Python FastAPI Payload (Prepared Only — Not Submitted to External FastAPI ML Model)'}
                </span>
                <span className="text-blue-600">
                  {showPayload ? 'Hide JSON' : 'Inspect JSON'}
                </span>
              </button>
              {showPayload && (
                <pre className="p-3.5 bg-slate-950 text-cyan-200 text-xs font-mono overflow-x-auto">
                  {JSON.stringify(record.preparedFastApiPayload, null, 2)}
                </pre>
              )}
            </div>
          )}

          {/* Academic Verification Disclaimer */}
          <div className="flex items-start gap-2.5 p-3.5 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700">
            <AlertCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-slate-900">
                Methodology &amp; Verification Notice:{' '}
              </span>
              {record.evidenceDisclaimer}
            </div>
          </div>
        </div>
      </div>

      {/* Original Text & Optional English Translation */}
      <TranslationPanel
        originalText={record.excerpt}
        language={record.language}
        initialTranslation={record.englishTranslation}
        connection={connection}
      />
    </div>
  );
};

