import React from 'react';
import {
  Clock,
  Globe,
  Sparkles,
  FileSearch,
  AlertTriangle,
} from 'lucide-react';
import {
  FastApiConnectionState,
  LanguageSelection,
  TimestampedSegment,
} from '../../types/analysis';
import {
  detectLanguageDetails,
  preprocessTextClient,
} from '../../utils/textProcessing';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';
import { LanguageSelector } from '../shared/LanguageSelector';
import { TranslationPanel } from '../shared/TranslationPanel';
import {
  extractVideoClaims,
  inspectVideoLinguisticCues,
} from './videoAnalysisUtils';

interface VideoTranscriptEditorProps {
  segments: TimestampedSegment[];
  editedTranscript: string;
  onChangeTranscript: (next: string) => void;
  languageSelection: LanguageSelection;
  onChangeLanguageSelection: (lang: LanguageSelection) => void;
  showTranslations: boolean;
  onToggleTranslations: () => void;
  onSeekVideo: (seconds: number) => void;
  onGenerateAnalysis: () => void;
  isAnalyzing: boolean;
  connection: FastApiConnectionState;
}

export const VideoTranscriptEditor: React.FC<VideoTranscriptEditorProps> = ({
  segments,
  editedTranscript,
  onChangeTranscript,
  languageSelection,
  onChangeLanguageSelection,
  showTranslations,
  onToggleTranslations,
  onSeekVideo,
  onGenerateAnalysis,
  isAnalyzing,
  connection,
}) => {
  const detected = detectLanguageDetails(editedTranscript);
  const activeLanguage =
    languageSelection === 'Auto' ? detected.language : languageSelection;
  const meta = LANGUAGE_REGISTRY[activeLanguage];
  const rtl = isRtlLanguage(activeLanguage);
  const prep = preprocessTextClient(editedTranscript);

  const ocrCombined = segments.map((s) => s.ocrText || '').join('\n');
  const claims = extractVideoClaims(segments, editedTranscript);
  const cues = inspectVideoLinguisticCues(editedTranscript, ocrCombined);
  const combinedTranslation = segments
    .map((s) => s.englishTranslation || '')
    .filter(Boolean)
    .join('\n');

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Multilingual Transcript Analysis &amp; Segment Editor
            </h2>
            <p className="text-xs text-slate-500">
              Edit extracted speech transcript in its original script, review timestamped segments, and inspect claims
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
            <span>
              Words: <strong className="text-slate-900">{prep.rawWordCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Chars: <strong className="text-slate-900">{prep.rawCharacterCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Language: <strong className="text-slate-900">{activeLanguage}</strong> ({meta.script})
            </span>
            <button
              type="button"
              onClick={onToggleTranslations}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-sans font-semibold rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              {showTranslations ? 'Hide EN Translations' : 'Show EN Translations'}
            </button>
          </div>
        </div>

        <LanguageSelector
          value={languageSelection}
          onChange={onChangeLanguageSelection}
          detected={detected}
          modeLabel="Transcript / ASR Language"
        />

        {/* Complete Editable Transcript */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Complete Extracted Transcript (Editable · {activeLanguage} · {meta.script}
            {rtl ? ' · RTL' : ''})
          </label>
          <textarea
            rows={4}
            dir={rtl ? 'rtl' : 'ltr'}
            value={editedTranscript}
            onChange={(e) => onChangeTranscript(e.target.value)}
            className={`w-full px-3.5 py-2.5 text-sm leading-relaxed border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 ${
              rtl ? 'text-right' : 'text-left'
            }`}
            placeholder="Extracted speech transcript appears here for editing..."
          />
        </div>

        {/* Timestamp-Organized Transcript Segments */}
        {segments.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              Timestamp-Organized Transcript Segments ({segments.length})
            </h3>
            <div className="space-y-2">
              {segments.map((seg, i) => {
                const segLang = seg.language || activeLanguage;
                const segRtl = isRtlLanguage(segLang);
                return (
                  <div
                    key={`${seg.timestamp}-${i}`}
                    className="p-3 rounded-md border border-slate-200 bg-slate-50/70 space-y-1.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSeekVideo(seg.seconds)}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {seg.timestamp}
                      </button>
                      <span className="font-mono text-slate-500">
                        {segLang} · {LANGUAGE_REGISTRY[segLang].asrCode}
                      </span>
                    </div>

                    <p
                      dir={segRtl ? 'rtl' : 'ltr'}
                      className={`text-slate-900 leading-relaxed ${
                        segRtl ? 'text-right' : 'text-left'
                      }`}
                    >
                      {seg.speechText ||
                        (seg.ocrText
                          ? `Audio transcription unavailable. On-screen frame OCR: ${seg.ocrText}`
                          : 'Audio transcription unavailable for this timestamp (visual-only assessment).')}
                    </p>

                    {showTranslations && seg.englishTranslation && (
                      <div className="p-2 rounded bg-cyan-50/80 border border-cyan-200 text-slate-800">
                        <span className="font-semibold text-cyan-900">
                          English Translation:{' '}
                        </span>
                        {seg.englishTranslation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Claims & Suspicious Linguistic Cues Preview */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <FileSearch className="w-4 h-4 text-blue-600" />
              Extracted Factual Claims ({claims.length})
            </div>
            {claims.length === 0 ? (
              <p className="text-xs text-slate-500">
                No declarative claims extracted yet (awaiting full Whisper transcript).
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {claims.map((c) => (
                  <li
                    key={c.id}
                    className="p-2 rounded bg-white border border-slate-200 text-slate-800"
                  >
                    <span className="font-mono text-[11px] text-blue-700 mr-2">
                      [{c.timestamp}]
                    </span>
                    <span className="text-slate-500 mr-1.5">({c.categoryCue})</span>
                    <span dir={rtl ? 'rtl' : 'ltr'}>{c.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Highlighted Linguistic Cues (Not Proof of Misinformation)
            </div>
            {cues.sensationalTriggers.length > 0 ? (
              <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
                {cues.sensationalTriggers.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-600">
                No urgency/sensational clickbait cues matched in current transcript.
              </p>
            )}
            <ul className="list-disc pl-5 text-[11px] text-slate-600 space-y-0.5 pt-1 border-t border-slate-200">
              {cues.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            {connection.backendMode === 'external_fastapi' && connection.connected
              ? 'FastAPI live: analyze edited transcript + OCR keyframes via multimodal backend.'
              : 'Gemini AI Multimodal Live: re-run Gemini Vision assessment across extracted keyframes + edited transcript/notes.'}
          </p>
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onGenerateAnalysis}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B162C] hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-cyan-300" />
            {isAnalyzing
              ? 'Analyzing Multimodal Signals...'
              : 'Run Multimodal Analysis & Results'}
          </button>
        </div>
      </div>

      {activeLanguage !== 'English' && editedTranscript.trim().length > 0 && (
        <TranslationPanel
          originalText={editedTranscript}
          language={activeLanguage}
          initialTranslation={combinedTranslation || undefined}
          connection={connection}
          label="Full Original-Script Transcript & Optional English Translation"
        />
      )}
    </div>
  );
};
