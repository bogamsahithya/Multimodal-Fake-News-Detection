import React, { useState } from 'react';
import {
  Clock,
  Globe,
  FileSearch,
  Plus,
  Trash2,
  Sparkles,
} from 'lucide-react';
import {
  FastApiConnectionState,
  LanguageSelection,
} from '../../types/analysis';
import {
  ExtractedScreenFrame,
  RecordingClaimItem,
} from './screenRecordingUtils';
import {
  detectLanguageDetails,
  preprocessTextClient,
} from '../../utils/textProcessing';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';
import { LanguageSelector } from '../shared/LanguageSelector';
import { TranslationPanel } from '../shared/TranslationPanel';

interface RecordingTranscriptClaimsProps {
  frames: ExtractedScreenFrame[];
  editedTranscript: string;
  onChangeTranscript: (next: string) => void;
  claims: RecordingClaimItem[];
  onChangeClaims: (next: RecordingClaimItem[]) => void;
  languageSelection: LanguageSelection;
  onChangeLanguageSelection: (lang: LanguageSelection) => void;
  showTranslations: boolean;
  onToggleTranslations: () => void;
  onSeekVideo: (seconds: number) => void;
  onRunMultimodalAnalysis: () => void;
  isAnalyzing: boolean;
  connection: FastApiConnectionState;
}

export const RecordingTranscriptClaims: React.FC<
  RecordingTranscriptClaimsProps
> = ({
  frames,
  editedTranscript,
  onChangeTranscript,
  claims,
  onChangeClaims,
  languageSelection,
  onChangeLanguageSelection,
  showTranslations,
  onToggleTranslations,
  onSeekVideo,
  onRunMultimodalAnalysis,
  isAnalyzing,
  connection,
}) => {
  const [newClaimText, setNewClaimText] = useState('');
  const [newClaimType, setNewClaimType] =
    useState<RecordingClaimItem['statementType']>('Factual Claim');

  const detected = detectLanguageDetails(editedTranscript);
  const activeLang =
    languageSelection === 'Auto' ? detected.language : languageSelection;
  const langMeta = LANGUAGE_REGISTRY[activeLang];
  const rtl = isRtlLanguage(activeLang);
  const prep = preprocessTextClient(editedTranscript);

  const combinedTranslation = frames
    .map((f) => f.englishTranslation || '')
    .filter(Boolean)
    .join('\n');

  const handleUpdateClaimText = (id: string, text: string) => {
    onChangeClaims(claims.map((c) => (c.id === id ? { ...c, text } : c)));
  };

  const handleToggleClaimType = (id: string) => {
    onChangeClaims(
      claims.map((c) => {
        if (c.id !== id) return c;
        const nextType: RecordingClaimItem['statementType'] =
          c.statementType === 'Factual Claim'
            ? 'Opinion / Commentary'
            : 'Factual Claim';
        return {
          ...c,
          statementType: nextType,
          verificationStatus:
            nextType === 'Factual Claim'
              ? 'Prepared for External Evidence Check'
              : 'Subjective Opinion (Non-Verifiable)',
        };
      })
    );
  };

  const handleDeleteClaim = (id: string) => {
    onChangeClaims(claims.filter((c) => c.id !== id));
  };

  const handleAddClaim = () => {
    const trimmed = newClaimText.trim();
    if (!trimmed) return;
    onChangeClaims([
      ...claims,
      {
        id: `RCLM-${Date.now().toString().slice(-3)}`,
        timestamp: frames[0]?.timestamp || '00:00',
        text: trimmed,
        statementType: newClaimType,
        verificationStatus:
          newClaimType === 'Factual Claim'
            ? 'Prepared for External Evidence Check'
            : 'Subjective Opinion (Non-Verifiable)',
      },
    ]);
    setNewClaimText('');
  };

  const factualCount = claims.filter(
    (c) => c.statementType === 'Factual Claim'
  ).length;
  const opinionCount = claims.length - factualCount;

  return (
    <div className="space-y-4">
      {/* Speech Recognition & Timestamped Segments */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Whisper Speech-to-Text Transcript &amp; Timestamped Segments
            </h2>
            <p className="text-xs text-slate-500">
              Edit extracted audio transcript in original script, inspect per-timestamp segments, and view optional English translations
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
          modeLabel="Speech / Transcript Language"
        />

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Editable Full Audio Transcript ({activeLang} · {langMeta.script}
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
            placeholder="Extracted Whisper speech transcript appears here for review or editing..."
          />
        </div>

        {/* Separated Timestamped Speech Segments */}
        {frames.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              Separated Timestamped Speech Segments ({frames.length})
            </h3>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
              {frames.map((frame) => {
                const segRtl = isRtlLanguage(frame.language);
                return (
                  <div
                    key={frame.id}
                    className="p-3 bg-slate-50/60 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSeekVideo(frame.seconds)}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {frame.timestamp}
                      </button>
                      <span className="font-mono text-slate-500">
                        {frame.language} · Whisper {LANGUAGE_REGISTRY[frame.language].asrCode}
                      </span>
                    </div>

                    <p
                      dir={segRtl ? 'rtl' : 'ltr'}
                      className={`text-slate-900 leading-relaxed ${
                        segRtl ? 'text-right' : 'text-left'
                      }`}
                    >
                      {frame.speechText}
                    </p>

                    {showTranslations && frame.englishTranslation && (
                      <div className="p-2 rounded bg-cyan-50 border border-cyan-200 text-slate-800">
                        <span className="font-semibold text-cyan-900">
                          English Translation:{' '}
                        </span>
                        {frame.englishTranslation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Editable Claim Extraction & Factual vs Opinion Separation */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
              <FileSearch className="w-4 h-4 text-blue-600" />
              Claim Extraction &amp; Opinion Separation (Editable)
            </h2>
            <p className="text-xs text-slate-500">
              Separates verifiable factual claims from subjective opinions and prepares claims for external verification
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span className="text-blue-700 font-semibold">
              Factual Claims: {factualCount}
            </span>
            <span className="text-amber-700 font-semibold">
              Opinions: {opinionCount}
            </span>
          </div>
        </div>

        {claims.length === 0 ? (
          <p className="text-xs text-slate-500">
            No claims extracted yet. Add a claim manually below or load/edit OCR and transcript text.
          </p>
        ) : (
          <div className="space-y-2.5">
            {claims.map((claim) => {
              const isFact = claim.statementType === 'Factual Claim';
              return (
                <div
                  key={claim.id}
                  className="p-3 rounded-md border border-slate-200 bg-slate-50/70 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono">
                      <span className="text-slate-600 font-semibold">{claim.id}</span>
                      <span className="text-blue-700">[{claim.timestamp}]</span>
                      <button
                        type="button"
                        onClick={() => handleToggleClaimType(claim.id)}
                        className={`px-2 py-0.5 rounded font-sans font-semibold cursor-pointer border ${
                          isFact
                            ? 'bg-blue-50 border-blue-200 text-blue-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                        title="Click to toggle between Factual Claim and Opinion"
                      >
                        {claim.statementType}
                      </button>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500">
                        {claim.verificationStatus}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteClaim(claim.id)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove claim"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    dir={rtl ? 'rtl' : 'ltr'}
                    value={claim.text}
                    onChange={(e) => handleUpdateClaimText(claim.id, e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Add Custom Claim */}
        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
          <input
            type="text"
            value={newClaimText}
            onChange={(e) => setNewClaimText(e.target.value)}
            placeholder="Add or refine a factual claim / opinion statement..."
            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <select
            value={newClaimType}
            onChange={(e) =>
              setNewClaimType(e.target.value as RecordingClaimItem['statementType'])
            }
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
            aria-label="Statement Type"
          >
            <option value="Factual Claim">Factual Claim</option>
            <option value="Opinion / Commentary">Opinion / Commentary</option>
          </select>
          <button
            type="button"
            onClick={handleAddClaim}
            className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Statement
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            {connection.connected
              ? connection.backendMode === 'external_fastapi'
                ? 'Live FastAPI Mode: sends OCR text, edited transcript, and claims to Python FastAPI for ML inference.'
                : 'Express + Gemini Mode: re-evaluates screen frames, edited OCR text, transcript, and claims via Gemini AI Vision.'
              : 'Demo / Offline Mode: updates multimodal content comparison, contradiction checks, and prepared ML payload without hardcoded verdicts.'}
          </p>
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onRunMultimodalAnalysis}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B162C] hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-cyan-300" />
            {isAnalyzing
              ? 'Running Multimodal Analysis...'
              : 'Analyze Multimodal Evidence & Update Dashboard'}
          </button>
        </div>
      </div>

      {activeLang !== 'English' && editedTranscript.trim().length > 0 && (
        <TranslationPanel
          originalText={editedTranscript}
          language={activeLang}
          initialTranslation={combinedTranslation || undefined}
          connection={connection}
          label="Full Audio Transcript (Original Script) & Optional English Translation"
        />
      )}
    </div>
  );
};
