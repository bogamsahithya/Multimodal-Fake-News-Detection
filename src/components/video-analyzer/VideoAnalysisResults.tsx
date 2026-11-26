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
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AnalysisRecord, FastApiConnectionState } from '../../types/analysis';
import {
  downloadVideoAnalysisPdf,
  VideoMultimodalReportData,
} from './videoAnalysisUtils';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';

interface VideoAnalysisResultsProps {
  report: VideoMultimodalReportData;
  connection: FastApiConnectionState;
  onSaveToHistory: (record: AnalysisRecord) => void;
  savedInHistory: boolean;
  onSeekVideo: (seconds: number) => void;
}

export const VideoAnalysisResults: React.FC<VideoAnalysisResultsProps> = ({
  report,
  connection,
  onSaveToHistory,
  savedInHistory,
  onSeekVideo,
}) => {
  const [showPayload, setShowPayload] = useState(false);
  const { record } = report;

  const isGeminiLive = record.inferenceOrigin === 'gemini_live';
  const isFastApiLive = record.inferenceOrigin === 'fastapi_live';
  const hasLiveResult =
    isGeminiLive ||
    isFastApiLive ||
    report.classification === 'FAKE' ||
    report.classification === 'GENUINE' ||
    report.classification === 'SUSPICIOUS';

  const isFake =
    report.classification === 'FAKE' || record.classification === 'Fake Pattern';
  const isSuspicious =
    report.classification === 'SUSPICIOUS' ||
    record.classification === 'Suspicious Pattern';
  const isPending = !hasLiveResult;
  const langMeta = LANGUAGE_REGISTRY[record.language];
  const rtl = isRtlLanguage(record.language);

  const handleExportJson = () => {
    const payload = {
      reportType: 'Multimodal Video Fake News Analysis Report',
      generatedAt: new Date().toISOString(),
      backendStatus: isFastApiLive
        ? 'FastAPI Connected'
        : isGeminiLive
        ? 'Express + Gemini AI Vision Connected'
        : connection.connected
        ? 'Express Backend Connected'
        : 'Demo / Backend Not Connected',
      id: record.id,
      title: record.title,
      duration: report.durationFormatted,
      geminiClassification: report.classification,
      corpusClassification: record.classification,
      confidence: report.confidence,
      analysisMethod: report.analysisMethod,
      explanation: report.analysisExplanation,
      supportingEvidence: report.supportingEvidence,
      suspiciousIndicators: report.suspiciousIndicators,
      limitations: report.limitations,
      language: record.language,
      script: langMeta.script,
      audioExtractionSpec: report.audioExtractionSpec,
      transcriptSummary: report.transcriptSummary,
      fullTranscript: report.fullTranscript,
      extractedClaims: report.claims,
      multimodalComparisons: report.multimodalComparisons,
      evidenceStatus: report.evidenceStatus,
      preparedFastApiPayload: record.preparedFastApiPayload,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${record.id}_video_analysis_report.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Dark Navy Header */}
      <div className="bg-[#0B162C] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-cyan-300 font-medium mb-1">
            {isFastApiLive
              ? 'FastAPI Live Multimodal Video ML Classification'
              : isGeminiLive
              ? `Gemini AI Multimodal Vision Assessment (${record.aiAnalysis?.aiModel || 'gemini'})`
              : 'Demo / Prepared Multimodal Frames — Pending Live AI or FastAPI ML Assessment'}
          </p>
          <h3
            dir={rtl ? 'rtl' : 'ltr'}
            className="text-base font-semibold text-white truncate"
          >
            {record.title}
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
            onClick={() => downloadVideoAnalysisPdf(report)}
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
            Export JSON
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {!hasLiveResult && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-md border border-amber-200 bg-amber-50/70 text-xs text-amber-950">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Awaiting Live Multimodal Assessment: </span>
              No Gemini Vision or FastAPI ML prediction has been executed on this item yet. No verdicts or confidence scores have been fabricated.
            </div>
          </div>
        )}

        {/* Gemini AI Multimodal Classification Result Card */}
        <div className="p-5 rounded-lg border-2 border-blue-200 bg-gradient-to-br from-blue-50/50 via-white to-slate-50 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-blue-600 text-white rounded-md">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Gemini AI Multimodal Classification Assessment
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
                  report.classification === 'FAKE'
                    ? 'bg-red-100 text-red-800 border-red-300'
                    : report.classification === 'GENUINE'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : report.classification === 'SUSPICIOUS'
                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-slate-100 text-slate-800 border-slate-300'
                }`}
              >
                {report.classification}
              </span>
              {report.confidence !== null && (
                <span className="text-xs font-mono font-bold bg-white px-2.5 py-1 rounded border border-slate-200 text-slate-800 shadow-2xs">
                  {report.confidence.toFixed(1)}% Confidence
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
            </div>

            <div className="space-y-3">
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
            </div>
          </div>
        </div>

        {/* 4 Summary Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-xs text-slate-500 block mb-1">
              Multimodal Verdict
            </span>
            <div className="flex items-center gap-2">
              {isFake ? (
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
              ) : isSuspicious ? (
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span
                className={`text-sm font-bold ${
                  isFake
                    ? 'text-red-700'
                    : isSuspicious
                    ? 'text-amber-800'
                    : 'text-emerald-700'
                }`}
              >
                {report.classification}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 block mt-1">
              {report.analysisMethod || 'Multimodal Assessment'}
            </span>
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-xs text-slate-500 block mb-1">
              {isGeminiLive ? 'AI Assessment Confidence' : 'Model Confidence'}
            </span>
            {report.confidence !== null ? (
              <>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {report.confidence.toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {isGeminiLive ? 'LLM estimated score (not ML accuracy)' : 'FastAPI model score'}
                </div>
              </>
            ) : (
              <div className="text-xs font-mono text-amber-800 pt-1">
                {isGeminiLive
                  ? 'Not quantified (insufficient evidence)'
                  : 'Pending Live Assessment'}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-xs text-slate-500 block mb-1">
              Detected Language
            </span>
            <div className="text-sm font-bold text-slate-900">
              {record.language} ({langMeta.nativeName})
            </div>
            <div className="text-xs font-mono text-slate-500 mt-0.5">
              {langMeta.script} · ASR {langMeta.asrCode}
            </div>
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
            <span className="text-xs text-slate-500 block mb-1">
              Audio / FFmpeg Preparation
            </span>
            <div className="text-xs font-semibold text-slate-900">
              {report.audioExtractionSpec.status}
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
              {report.audioExtractionSpec.sampleRate} · {report.audioExtractionSpec.channels}
            </div>
          </div>
        </div>

        {/* Transcript Summary & Analysis Explanation + Evidence Status */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2 text-xs">
            <h4 className="font-semibold text-slate-900">Transcript Summary</h4>
            <p
              dir={rtl ? 'rtl' : 'ltr'}
              className={`text-slate-700 leading-relaxed ${
                rtl ? 'text-right' : 'text-left'
              }`}
            >
              {report.transcriptSummary}
            </p>
          </div>

          <div className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-2 text-xs">
            <h4 className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-cyan-600" />
              Analysis Explanation &amp; Evidence Verification Status
            </h4>
            <p className="font-semibold text-amber-800">{report.evidenceStatus}</p>
            <p className="text-slate-700 leading-relaxed">
              {report.analysisExplanation}
            </p>
          </div>
        </div>

        {/* Multimodal Comparison: Speech vs Visual OCR */}
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-blue-600" />
              Multimodal Visual-Text Alignment (Spoken Audio vs. Keyframe OCR)
            </span>
            <span className="text-slate-500">
              {report.multimodalComparisons.length} timestamped checkpoint(s)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-3 font-semibold">Timestamp</th>
                  <th className="py-2 px-3 font-semibold">Spoken Audio Excerpt</th>
                  <th className="py-2 px-3 font-semibold">Visible Frame OCR</th>
                  <th className="py-2 px-3 font-semibold">Multimodal Comparison</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.multimodalComparisons.map((item, idx) => {
                  const isMismatch =
                    item.alignmentStatus === 'Visual-Text Numeric Discrepancy' ||
                    item.alignmentStatus === 'Sensational Visual Overlay vs. Spoken Audio';
                  return (
                    <tr key={`${item.timestamp}-${idx}`} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSeekVideo(item.seconds)}
                          className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          {item.timestamp}
                        </button>
                      </td>
                      <td
                        dir={rtl ? 'rtl' : 'ltr'}
                        className="py-2.5 px-3 text-slate-800 max-w-xs"
                      >
                        {item.spokenExcerpt}
                      </td>
                      <td
                        dir={rtl ? 'rtl' : 'ltr'}
                        className="py-2.5 px-3 text-slate-700 max-w-xs"
                      >
                        {item.ocrExcerpt}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-semibold block ${
                            isMismatch
                              ? 'text-amber-700'
                              : item.alignmentStatus === 'Aligned Audio & Visual Text'
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {item.alignmentStatus}
                        </span>
                        <span className="text-[11px] text-slate-500">{item.note}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Visual Evidence Strip & Important Timestamps */}
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-800">
            Visual Evidence Frames &amp; Important Timestamps
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {report.visualEvidenceFrames.map((frame, i) => (
              <button
                key={`${frame.timestamp}-${i}`}
                type="button"
                onClick={() => onSeekVideo(frame.seconds)}
                className="text-left border border-slate-200 rounded-md overflow-hidden hover:border-blue-400 transition-colors cursor-pointer bg-slate-50"
              >
                <img
                  src={frame.url}
                  alt={`Visual evidence at ${frame.timestamp}`}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-video object-cover"
                />
                <div className="p-2 text-[11px]">
                  <span className="font-mono font-semibold text-blue-700 block">
                    {frame.timestamp}
                  </span>
                  <span className="text-slate-600 line-clamp-1">{frame.ocrText}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* FastAPI & FFmpeg/Whisper Payload Inspector */}
        {record.preparedFastApiPayload && (
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPayload((p) => !p)}
              className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Code2 className="w-4 h-4 text-blue-600" />
                Prepared Python FastAPI / FFmpeg / Whisper ASR Payload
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
