import React, { useState } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Clock,
  Globe,
  FileSearch,
  AlertCircle,
  Download,
  BookmarkPlus,
  Code2,
  ShieldCheck,
  FileText,
  ExternalLink,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import { AnalysisRecord, FastApiConnectionState } from '../../types/analysis';
import { UrlAnalysisOutput } from './urlExtractionUtils';
import { downloadIndividualReportPdf } from '../../utils/pdfExport';
import { TranslationPanel } from '../shared/TranslationPanel';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';

interface UrlAnalysisResultsProps {
  analysis: UrlAnalysisOutput;
  connection: FastApiConnectionState;
  onSaveToHistory: (
    record: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ) => void;
  savedInHistory: boolean;
}

export const UrlAnalysisResults: React.FC<UrlAnalysisResultsProps> = ({
  analysis,
  connection,
  onSaveToHistory,
  savedInHistory,
}) => {
  const [showPayload, setShowPayload] = useState(false);
  const [showNormalizedText, setShowNormalizedText] = useState(false);
  const { record, article, claims, linguisticCues, summary, evidenceStatus, sourceAudit } =
    analysis;

  const isFake = record.classification === 'Fake Pattern';
  const isSuspicious = record.classification === 'Suspicious Pattern';
  const isPending = record.classification === 'Pending ML Inference';
  const rtl = isRtlLanguage(record.language);
  const langMeta = LANGUAGE_REGISTRY[record.language];
  const ai = record.aiAnalysis;
  const assessmentLabel = record.assessmentLabel || ai?.assessmentLabel;

  const assessmentBadgeClass =
    assessmentLabel === 'Likely Fake'
      ? 'bg-red-100 text-red-800 border-red-200'
      : assessmentLabel === 'Likely Misleading'
      ? 'bg-amber-100 text-amber-900 border-amber-200'
      : assessmentLabel === 'Inconclusive'
      ? 'bg-slate-200 text-slate-800 border-slate-300'
      : 'bg-emerald-100 text-emerald-800 border-emerald-200';

  const normalizedPreview = ai?.normalizedText || record.preprocessing?.normalizedText;

  const handleDownloadFullJsonReport = () => {
    const payload = {
      reportType: 'Multimodal URL Fake News & Claim Analysis Report',
      generatedAt: new Date().toISOString(),
      backendStatus:
        record.inferenceOrigin === 'gemini_live'
          ? `Express + Gemini AI (${ai?.aiModel || 'gemini-3.1-flash-lite'})`
          : record.inferenceOrigin === 'fastapi_live'
          ? 'FastAPI Live Connected'
          : 'Sample / Demo Fixture (Not Submitted to ML Backend)',
      articleMetadata: {
        url: article.finalUrl || article.url,
        domain: article.domain,
        publisher: article.publisher || article.domain,
        title: article.title,
        author: article.author,
        publishedDate: article.publishedDate,
        description: article.description,
        extractionStatus: article.status,
        extractionOrigin: article.origin,
      },
      languageDetection: {
        language: record.language,
        nativeName: langMeta.nativeName,
        iso639_1: langMeta.iso639_1,
        script: langMeta.script,
        rtl,
      },
      classificationResult: {
        assessmentLabel: assessmentLabel || null,
        corpusBucket: record.classification,
        confidence: record.confidence,
        sensationalismIndex: record.sensationalismIndex,
      },
      summary,
      aiAnalysis: ai || null,
      extractedClaims: ai?.extractedClaims || claims,
      suspiciousLinguisticCues: linguisticCues,
      sourceAudit,
      evidenceVerification: evidenceStatus,
      originalText: record.excerpt,
      normalizedText: normalizedPreview || null,
      englishTranslation: record.englishTranslation || null,
      preparedFastApiPayload: record.preparedFastApiPayload || null,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${record.id}_${langMeta.iso639_1}_url_analysis_report.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Main Results Header & Classification Panel */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="bg-[#0B162C] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <p className="text-xs text-cyan-300 font-medium">
                {record.inferenceOrigin === 'gemini_live'
                  ? `Real Gemini AI URL Analysis (${ai?.aiModel || 'gemini-3.1-flash-lite'})`
                  : record.inferenceOrigin === 'fastapi_live'
                  ? 'FastAPI Live Multilingual URL Classification'
                  : 'Sample / Demo Fixture — Prepared URL Classification (No Fabricated Prediction)'}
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
              className={`text-base font-semibold text-white truncate ${rtl ? 'text-right' : 'text-left'}`}
            >
              {record.title}
            </h3>
            <a
              href={article.finalUrl || article.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-cyan-200 hover:underline font-mono mt-1 break-all"
            >
              {article.finalUrl || article.url}
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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

            <button
              type="button"
              onClick={() => downloadIndividualReportPdf(record)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>

            <button
              type="button"
              onClick={handleDownloadFullJsonReport}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-cyan-400/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Export Full JSON
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Transparent Status Notice for Sample / Offline Fixtures */}
          {record.inferenceOrigin !== 'gemini_live' &&
            record.inferenceOrigin !== 'fastapi_live' && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-md border border-amber-200 bg-amber-50/70 text-xs text-amber-950">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    Sample / Demo Fixture Mode:{' '}
                  </span>
                  Surface preprocessing, language detection, and claim extraction ran locally on the sample text. Submit a real public URL while signed in with Google to run server-side article extraction and real Gemini AI classification.
                </div>
              </div>
            )}

          {/* Core 4 Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                {assessmentLabel ? 'AI Assessment Classification' : 'Classification Status'}
              </span>
              <div className="flex items-center gap-2">
                {isPending || isSuspicious ? (
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                ) : isFake ? (
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <span
                  className={`text-sm font-bold ${
                    isPending || isSuspicious
                      ? 'text-amber-800'
                      : isFake
                      ? 'text-red-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {assessmentLabel || record.classification}
                </span>
              </div>
              <span className="block text-[11px] text-slate-500 mt-1">
                {assessmentLabel
                  ? `Corpus Bucket: ${record.classification}`
                  : 'Classes: Likely Genuine / Misleading / Fake / Inconclusive'}
              </span>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                Confidence Score
              </span>
              {record.confidence !== null ? (
                <>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                    {record.confidence.toFixed(1)}%
                  </div>
                  <div className="h-1.5 w-full bg-slate-200 rounded-sm mt-2 overflow-hidden">
                    <div
                      className={`h-full ${isFake ? 'bg-red-600' : isSuspicious ? 'bg-amber-500' : 'bg-blue-600'}`}
                      style={{ width: `${Math.min(100, Math.max(0, record.confidence))}%` }}
                    />
                  </div>
                </>
              ) : (
                <div className="text-xs font-mono text-amber-800 pt-1">
                  Awaiting AI / ML classification
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                Language &amp; Script
              </span>
              <div className="text-sm font-bold text-slate-900">
                {record.language} ({langMeta.nativeName})
              </div>
              <div className="text-xs text-slate-500 mt-0.5 font-mono">
                {langMeta.script} · ISO {langMeta.iso639_1}
                {rtl ? ' · RTL' : ''}
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <span className="text-xs text-slate-500 block mb-1">
                Source &amp; Metadata Audit
              </span>
              <div className="text-sm font-bold text-slate-900 truncate">
                {article.publisher || sourceAudit.domain}
              </div>
              <div className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                {sourceAudit.isHttps ? 'HTTPS' : 'HTTP'} · Completeness:{' '}
                {sourceAudit.metadataCompleteness}%
              </div>
            </div>
          </div>

          {/* Article Summary & Source / Fact-Check Boundary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Globe className="w-4 h-4 text-blue-600" />
                Article Headline Summary &amp; Source Attribution
              </div>
              <p
                dir={rtl ? 'rtl' : 'ltr'}
                className={`text-xs text-slate-700 leading-relaxed ${
                  rtl ? 'text-right' : 'text-left'
                }`}
              >
                {summary}
              </p>
              <div className="pt-2 border-t border-slate-200/80 grid grid-cols-3 gap-2 text-[11px] text-slate-600">
                <div>
                  <span className="text-slate-400 block">Publisher</span>
                  <span className="font-medium text-slate-800">
                    {article.publisher || article.domain}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Author</span>
                  <span className="font-medium text-slate-800">{article.author}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Published Date</span>
                  <span className="font-mono text-slate-800">{article.publishedDate}</span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <ShieldCheck className="w-4 h-4 text-cyan-600" />
                {ai
                  ? 'AI Assessment vs. Independently Verified Facts'
                  : 'Evidence Verification Status'}
              </div>
              <p
                className={`text-xs font-semibold ${
                  ai ? 'text-blue-800' : 'text-amber-800'
                }`}
              >
                {evidenceStatus.status}
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">
                {ai?.factCheckBoundary || evidenceStatus.detail}
              </p>
            </div>
          </div>

          {/* Phase 2 Gemini AI Explanation, Supporting Evidence, Entities, Numbers & Risk Indicators */}
          {ai && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-md border border-slate-200 bg-white space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
                    AI Explanation ({ai.aiModel})
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {ai.explanation}
                  </p>
                </div>

                <div className="p-4 rounded-md border border-slate-200 bg-white space-y-2">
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
                      No supporting evidence notes returned.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1">
                  <span className="font-semibold text-slate-800 block">
                    Named Entities
                  </span>
                  {ai.namedEntities.length > 0 ? (
                    <ul className="space-y-1 text-slate-700 font-mono text-[11px]">
                      {ai.namedEntities.map((e, i) => (
                        <li key={i}>• {e}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">None identified</span>
                  )}
                </div>

                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1">
                  <span className="font-semibold text-slate-800 block">
                    Dates Extracted
                  </span>
                  {ai.datesFound.length > 0 ? (
                    <ul className="space-y-1 text-slate-700 font-mono text-[11px]">
                      {ai.datesFound.map((d, i) => (
                        <li key={i}>• {d}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">None identified</span>
                  )}
                </div>

                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1">
                  <span className="font-semibold text-slate-800 block">
                    Numbers &amp; Quantities
                  </span>
                  {ai.numbersFound.length > 0 ? (
                    <ul className="space-y-1 text-slate-700 font-mono text-[11px]">
                      {ai.numbersFound.map((n, i) => (
                        <li key={i}>• {n}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">None identified</span>
                  )}
                </div>

                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1">
                  <span className="font-semibold text-slate-800 block">
                    Suspicious Phrases
                  </span>
                  {ai.suspiciousPhrases.length > 0 ? (
                    <ul className="space-y-1 text-amber-900 font-mono text-[11px]">
                      {ai.suspiciousPhrases.map((p, i) => (
                        <li key={i}>• {p}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-500 text-[11px]">
                      No coercive phrases flagged
                    </span>
                  )}
                </div>
              </div>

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
            </div>
          )}

          {/* Extracted Claims & Suspicious Linguistic Patterns */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-md border border-slate-200 bg-white space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <FileSearch className="w-4 h-4 text-blue-600" />
                  Extracted Claims ({ai ? ai.extractedClaims.length : claims.length})
                </span>
                <span className="text-slate-500">
                  {ai ? 'AI claim audit (unverified externally)' : 'Prepared for verification'}
                </span>
              </div>

              {ai ? (
                ai.extractedClaims.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No distinct factual claims extracted from article body.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {ai.extractedClaims.map((c, idx) => (
                      <li
                        key={idx}
                        className="p-2.5 rounded bg-slate-50 border border-slate-200 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                          <span>{c.claimType}</span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                            {c.verificationStatus}
                          </span>
                        </div>
                        <p
                          dir={rtl ? 'rtl' : 'ltr'}
                          className={`text-slate-800 leading-relaxed ${
                            rtl ? 'text-right' : 'text-left'
                          }`}
                        >
                          {c.claim}
                        </p>
                      </li>
                    ))}
                  </ul>
                )
              ) : claims.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No multi-word declarative claims extracted from body text.
                </p>
              ) : (
                <ul className="space-y-2">
                  {claims.map((claim) => (
                    <li
                      key={claim.id}
                      className="p-2.5 rounded bg-slate-50 border border-slate-200 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                        <span>{claim.id}</span>
                        <span>{claim.categoryCue}</span>
                      </div>
                      <p
                        dir={rtl ? 'rtl' : 'ltr'}
                        className={`text-slate-800 leading-relaxed ${
                          rtl ? 'text-right' : 'text-left'
                        }`}
                      >
                        {claim.text}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-4 rounded-md border border-slate-200 bg-white space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  Linguistic Signals &amp; Unicode Telemetry
                </span>
                <span className="text-slate-500 font-mono">Surface Feature Audit</span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-500 font-sans block">
                    Exclamations
                  </span>
                  <strong className="text-slate-900">
                    {linguisticCues.exclamationCount}
                  </strong>
                </div>
                <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-500 font-sans block">
                    Punct Bursts
                  </span>
                  <strong className="text-slate-900">
                    {linguisticCues.questionBurstCount}
                  </strong>
                </div>
                <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-500 font-sans block">
                    Caps Ratio
                  </span>
                  <strong className="text-slate-900">
                    {linguisticCues.uppercaseRatio.toFixed(1)}%
                  </strong>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <span className="font-semibold text-slate-700 block">
                  Flagged Sensational Triggers:
                </span>
                {linguisticCues.sensationalTriggers.length > 0 ? (
                  <ul className="list-disc pl-5 text-amber-800 space-y-0.5">
                    {linguisticCues.sensationalTriggers.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-600">
                    No clickbait/urgency trigger phrases matched in surface scan.
                  </p>
                )}
              </div>

              <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100">
                <span className="font-semibold text-slate-700 block">
                  Structural &amp; Attribution Notes:
                </span>
                <ul className="list-disc pl-5 text-slate-600 space-y-0.5">
                  {linguisticCues.structuralNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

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
                  Separate NFC Normalized Unicode Copy (Original Article Text Preserved Untouched)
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
                    ? 'Python FastAPI Request Payload (/api/v1/analyze/url)'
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
        </div>
      </div>

      {/* Original Content & Optional English Translation */}
      <TranslationPanel
        originalText={record.excerpt}
        language={record.language}
        initialTranslation={record.englishTranslation}
        connection={connection}
      />
    </div>
  );
};

