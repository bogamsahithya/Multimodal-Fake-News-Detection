import React, { useState } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  BookmarkPlus,
  Code2,
  FileText,
  Layers,
  Globe,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import { AnalysisRecord, FastApiConnectionState } from '../../types/analysis';
import {
  downloadScreenRecordingPdf,
  ScreenRecordingReportData,
} from './screenRecordingUtils';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';

interface RecordingAnalysisDashboardProps {
  report: ScreenRecordingReportData;
  connection: FastApiConnectionState;
  onSaveToHistory: (record: AnalysisRecord) => void;
  savedInHistory: boolean;
  onSeekVideo: (seconds: number) => void;
}

export const RecordingAnalysisDashboard: React.FC<
  RecordingAnalysisDashboardProps
> = ({
  report,
  connection,
  onSaveToHistory,
  savedInHistory,
  onSeekVideo,
}) => {
  const [showPayload, setShowPayload] = useState(false);
  const { record, videoDetails, frameStats, audioDetails, multimodalSummary } =
    report;

  const isGeminiLive = record.inferenceOrigin === 'gemini_live';
  const isFastApiLive = record.inferenceOrigin === 'fastapi_live';
  const hasLiveResult = isGeminiLive || isFastApiLive;

  const isFake = record.classification === 'Fake Pattern';
  const isSuspicious = record.classification === 'Suspicious Pattern';
  const isPending = record.classification === 'Pending ML Inference';
  const aiClassification = report.aiClassification || 'INSUFFICIENT EVIDENCE';
  const rtl = isRtlLanguage(record.language);

  const handleExportJson = () => {
    const fullExport = {
      reportType: 'Screen Recording Multimodal Analysis Report',
      generatedAt: new Date().toISOString(),
      mode: isFastApiLive
        ? 'Live FastAPI Backend Mode'
        : isGeminiLive
        ? 'Express + Gemini AI Vision Connected'
        : report.isDemoMode
        ? 'Demo Mode (Awaiting Live AI / ML Call)'
        : 'Client Preprocessed (Awaiting Live AI / ML Call)',
      videoDetails,
      frameStats,
      audioDetails,
      detectedLanguages: report.detectedLanguages,
      geminiClassification: aiClassification,
      geminiConfidence: report.aiConfidence ?? null,
      corpusClassification: record.classification,
      mlConfidence: record.confidence,
      analysisMethod: report.analysisMethod,
      analysisExplanation: report.analysisExplanation,
      supportingEvidence: report.supportingEvidence || [],
      suspiciousIndicators: report.suspiciousIndicators || [],
      limitations: report.limitations || [],
      frames: report.frames.map(({ imageUrl: _omit, ...rest }) => rest),
      fullTranscript: report.fullTranscript,
      claims: report.claims,
      multimodalSummary,
      preparedFastApiPayload: record.preparedFastApiPayload,
    };

    const blob = new Blob([JSON.stringify(fullExport, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${record.id}_screen_recording_report.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Dark Navy Analysis Dashboard Header */}
      <div className="bg-[#0B162C] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-cyan-300 font-medium mb-1">
            {isFastApiLive
              ? 'Live FastAPI Mode — Multimodal Screen Recording ML Classification'
              : isGeminiLive
              ? `Gemini AI Multimodal Vision Assessment (${record.aiAnalysis?.aiModel || connection.geminiModel || 'gemini-3.1-flash-lite'})`
              : report.isDemoMode
              ? 'Demo Fixture Loaded — Click Analyze Below to Run Live Gemini Vision'
              : 'Prepared Frames — Click Extract & Analyze for Live Gemini Vision Verdict'}
          </p>
          <h3 className="text-base font-semibold text-white truncate">
            {videoDetails.filename}
          </h3>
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
            onClick={() => downloadScreenRecordingPdf(report)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download PDF Report
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-cyan-400/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Export Full JSON
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {!hasLiveResult && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-md border border-amber-200 bg-amber-50/70 text-xs text-amber-950">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">
                {report.isDemoMode
                  ? 'Demo Fixture · Awaiting Live AI Analysis: '
                  : 'Awaiting Live Multimodal Assessment: '}
              </span>
              No Gemini Vision or FastAPI ML prediction has been run on these screen recording frames yet. No verdicts or confidence numbers are fabricated.
            </div>
          </div>
        )}

        {/* Prominent Gemini AI Assessment Card */}
        <div className="p-5 rounded-lg border-2 border-blue-200 bg-gradient-to-br from-blue-50/50 via-white to-slate-50 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-blue-600 text-white rounded-md">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Gemini AI Multimodal Screen Recording Assessment
                </h4>
                <p className="text-xs text-slate-500">
                  Method: {report.analysisMethod || 'Gemini AI Multimodal Assessment'} (Zero-shot evaluation)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-600 font-medium">Final Verdict:</span>
              <span
                className={`px-3 py-1.5 rounded-full text-xs font-extrabold tracking-wide uppercase border shadow-2xs ${
                  aiClassification === 'FAKE'
                    ? 'bg-red-100 text-red-800 border-red-300'
                    : aiClassification === 'GENUINE'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : aiClassification === 'SUSPICIOUS'
                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-slate-100 text-slate-800 border-slate-300'
                }`}
              >
                {aiClassification}
              </span>
              {report.aiConfidence !== null && report.aiConfidence !== undefined && (
                <span className="text-xs font-mono font-bold bg-white px-2.5 py-1 rounded border border-slate-200 text-slate-800 shadow-2xs">
                  {report.aiConfidence.toFixed(1)}% Confidence
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-3">
              <div>
                <h5 className="font-semibold text-slate-900 mb-1">Analysis Explanation</h5>
                <p className="text-slate-700 leading-relaxed bg-white p-3 rounded border border-slate-200 shadow-2xs">
                  {report.analysisExplanation}
                </p>
              </div>
              {report.supportingEvidence && report.supportingEvidence.length > 0 && (
                <div>
                  <h5 className="font-semibold text-slate-900 mb-1">Supporting Evidence</h5>
                  <ul className="space-y-1 bg-white p-3 rounded border border-slate-200 shadow-2xs text-slate-700">
                    {report.supportingEvidence.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {report.suspiciousIndicators && report.suspiciousIndicators.length > 0 && (
                <div>
                  <h5 className="font-semibold text-slate-900 mb-1">Suspicious Indicators</h5>
                  <ul className="space-y-1 bg-white p-3 rounded border border-slate-200 shadow-2xs text-slate-700">
                    {report.suspiciousIndicators.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {report.limitations && report.limitations.length > 0 && (
                <div>
                  <h5 className="font-semibold text-slate-900 mb-1">Analysis Limitations</h5>
                  <ul className="space-y-1 bg-white p-3 rounded border border-slate-200 shadow-2xs text-slate-700">
                    {report.limitations.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Analysis Dashboard Overview Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-slate-500 block mb-1">
              {isGeminiLive ? 'Trained ML Status' : 'Trained ML Classification'}
            </span>
            <div className="flex items-center gap-1.5">
              {isFastApiLive ? (
                isFake ? (
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                ) : isSuspicious ? (
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                )
              ) : isPending || isSuspicious ? (
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              ) : isFake ? (
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span
                className={`font-bold ${
                  isFastApiLive
                    ? isFake
                      ? 'text-red-700'
                      : isSuspicious
                      ? 'text-amber-800'
                      : 'text-emerald-700'
                    : isGeminiLive
                    ? 'text-slate-700'
                    : isPending || isSuspicious
                    ? 'text-amber-800'
                    : isFake
                    ? 'text-red-700'
                    : 'text-emerald-700'
                }`}
              >
                {isGeminiLive && !isFastApiLive
                  ? 'Not Connected (Gemini AI Used)'
                  : record.classification}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 block mt-1">
              Separate from Gemini AI assessment
            </span>
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-slate-500 block mb-1">
              {isGeminiLive ? 'Gemini AI Confidence' : 'ML Confidence'}
            </span>
            <div className="font-bold font-mono tabular-nums text-slate-900">
              {isGeminiLive
                ? report.aiConfidence !== null && report.aiConfidence !== undefined
                  ? `${report.aiConfidence.toFixed(1)}%`
                  : 'Not Quantified'
                : record.confidence !== null
                ? `${record.confidence.toFixed(1)}%`
                : 'Awaiting Backend'}
            </div>
            <span className="text-[11px] text-slate-500 block mt-1">
              {isGeminiLive ? 'Zero-shot Gemini Vision score' : 'Returned only by live ML'}
            </span>
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-slate-500 block mb-1">Extracted Frames</span>
            <div className="font-bold font-mono tabular-nums text-slate-900 text-base">
              {frameStats.totalExtractedFrames}
            </div>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              {frameStats.duplicateFramesSkipped} duplicate(s) skipped
            </span>
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-slate-500 block mb-1">Video &amp; Audio Details</span>
            <div className="font-mono font-semibold text-slate-900">
              {videoDetails.resolution} · {audioDetails.durationFormatted}
            </div>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              {videoDetails.fileSizeLabel} · {videoDetails.intervalSec}s interval
            </span>
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-slate-500 block mb-1">Detected Languages</span>
            <div className="font-semibold text-slate-900">
              {report.detectedLanguages
                .map((l) => `${l} (${LANGUAGE_REGISTRY[l].iso639_1})`)
                .join(', ')}
            </div>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              OCR: {videoDetails.ocrEngine}
            </span>
          </div>
        </div>

        {/* Explanation & Visible Sources */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
            <h4 className="font-semibold text-slate-900">
              Multimodal Analysis Explanation
            </h4>
            <p className="text-slate-700 leading-relaxed">
              {report.analysisExplanation}
            </p>
            <div className="pt-2 border-t border-slate-200 font-mono text-[11px] text-slate-600">
              {audioDetails.status}
            </div>
          </div>

          <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
            <h4 className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-blue-600" />
              Identified Headlines &amp; Visible Sources
            </h4>
            {multimodalSummary.visibleSources.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {multimodalSummary.visibleSources.map((src) => (
                  <span
                    key={src}
                    className="px-2 py-1 rounded bg-white border border-slate-200 font-mono text-slate-800"
                  >
                    {src}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-slate-500">
                No explicit domain URLs or @handles detected in visible frame OCR yet.
              </p>
            )}
            {multimodalSummary.detectedHeadlines.length > 0 && (
              <ul className="space-y-1 pt-1">
                {multimodalSummary.detectedHeadlines.slice(0, 3).map((h, i) => (
                  <li key={i} className="text-slate-700">
                    <span className="font-mono text-blue-700 mr-1.5">
                      [{h.timestamp}]
                    </span>
                    <span dir={rtl ? 'rtl' : 'ltr'}>{h.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Spoken vs Displayed Contradictions & On-Screen Transitions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="border border-slate-200 rounded-md p-4 space-y-2.5">
            <h4 className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Spoken vs. Displayed Text Contradictions ({multimodalSummary.contradictions.length})
            </h4>
            {multimodalSummary.contradictions.length === 0 ? (
              <p className="text-slate-600">
                No direct contradiction detected between spoken audio and frame OCR text in current segments.
              </p>
            ) : (
              <div className="space-y-2">
                {multimodalSummary.contradictions.map((c, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded bg-amber-50/70 border border-amber-200 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => onSeekVideo(c.seconds)}
                        className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        Timestamp {c.timestamp}
                      </button>
                      <span className="font-semibold text-amber-800">
                        {c.severity}
                      </span>
                    </div>
                    <p className="text-slate-800">{c.explanation}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border border-slate-200 rounded-md p-4 space-y-2.5">
            <h4 className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-cyan-600" />
              On-Screen Content Transitions Over Time ({multimodalSummary.contentChanges.length})
            </h4>
            {multimodalSummary.contentChanges.length === 0 ? (
              <p className="text-slate-600">
                Single frame or uniform capture sequence—no inter-frame transition recorded.
              </p>
            ) : (
              <ul className="space-y-2">
                {multimodalSummary.contentChanges.map((chg, idx) => (
                  <li
                    key={idx}
                    className="p-2.5 rounded bg-slate-50 border border-slate-200"
                  >
                    <div className="flex items-center justify-between mb-0.5">
                      <button
                        type="button"
                        onClick={() => onSeekVideo(chg.seconds)}
                        className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {chg.timestamp}
                      </button>
                      <span className="text-slate-600 font-medium">
                        {chg.changeType}
                      </span>
                    </div>
                    <p className="text-slate-700">{chg.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* FastAPI Payload Inspector */}
        {record.preparedFastApiPayload && (
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPayload((p) => !p)}
              className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Code2 className="w-4 h-4 text-blue-600" />
                Prepared Python FastAPI Payload (FFmpeg + Whisper + PaddleOCR/Tesseract + Claims)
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
  );
};
