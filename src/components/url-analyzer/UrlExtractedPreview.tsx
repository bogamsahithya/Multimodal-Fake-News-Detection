import React from 'react';
import {
  Globe,
  User,
  Calendar,
  FileText,
  Sparkles,
  RotateCcw,
  AlertTriangle,
  ExternalLink,
  Building2,
} from 'lucide-react';
import {
  FastApiConnectionState,
  LanguageSelection,
} from '../../types/analysis';
import {
  ExtractedArticleData,
  MINIMUM_EXTRACTED_CHARS,
  MINIMUM_EXTRACTED_WORDS,
} from './urlExtractionUtils';
import {
  detectLanguageDetails,
  preprocessTextClient,
} from '../../utils/textProcessing';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';
import { LanguageSelector } from '../shared/LanguageSelector';
import { TranslationPanel } from '../shared/TranslationPanel';

interface UrlExtractedPreviewProps {
  article: ExtractedArticleData;
  languageSelection: LanguageSelection;
  onChangeLanguageSelection: (lang: LanguageSelection) => void;
  onChangeTitle: (nextTitle: string) => void;
  onChangeBody: (nextBody: string) => void;
  onResetEdits?: () => void;
  hasEdits: boolean;
  onAnalyzeContent: () => void;
  isAnalyzing: boolean;
  connection: FastApiConnectionState;
}

export const UrlExtractedPreview: React.FC<UrlExtractedPreviewProps> = ({
  article,
  languageSelection,
  onChangeLanguageSelection,
  onChangeTitle,
  onChangeBody,
  onResetEdits,
  hasEdits,
  onAnalyzeContent,
  isAnalyzing,
  connection,
}) => {
  const prep = preprocessTextClient(article.body);
  const detected = detectLanguageDetails(`${article.title}\n${article.body}`);
  const activeLanguage =
    languageSelection === 'Auto' ? detected.language : languageSelection;
  const meta = LANGUAGE_REGISTRY[activeLanguage];
  const rtl = isRtlLanguage(activeLanguage);

  const insufficientEditedText =
    prep.rawWordCount < MINIMUM_EXTRACTED_WORDS ||
    prep.rawCharacterCount < MINIMUM_EXTRACTED_CHARS;

  const isExpressMode = connection.backendMode !== 'external_fastapi';

  return (
    <div className="space-y-4">
      {/* Extracted Metadata Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">
              Extracted Article Metadata &amp; Source Info
            </h2>
            <p className="text-xs text-slate-500">
              {article.origin === 'express_gemini'
                ? article.extractionMethod === 'mediawiki_api_fallback'
                  ? 'Fetched safely via official MediaWiki Action API fallback with SSRF checks'
                  : 'Fetched server-side with SSRF checks and parsed with Cheerio HTML extractor'
                : article.origin === 'fastapi_live'
                ? 'Extracted via live Python FastAPI scraping service'
                : article.origin === 'browser_cors_fetch'
                ? 'Extracted via direct CORS-enabled HTML DOM parser'
                : 'Sample / Demo Article Fixture (clearly labelled demonstration content)'}
            </p>
            <a
              href={article.finalUrl || article.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-mono text-blue-700 hover:underline mt-1 break-all"
            >
              {article.finalUrl || article.url}
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>
          <div className="flex items-center gap-3 text-xs shrink-0">
            <span className="font-semibold text-emerald-700">
              Extraction Status: {article.status}
            </span>
            {article.httpStatus && (
              <span className="font-mono text-slate-500">
                HTTP {article.httpStatus}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-start gap-2">
            <Building2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="text-slate-500 block mb-0.5">Publisher</span>
              <span className="font-semibold text-slate-900 block truncate">
                {article.publisher || article.domain}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-start gap-2">
            <Globe className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="text-slate-500 block mb-0.5">Website Domain</span>
              <span className="font-mono font-semibold text-slate-900 break-all">
                {article.domain}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-start gap-2">
            <User className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="text-slate-500 block mb-0.5">Author</span>
              <span
                dir={rtl ? 'rtl' : 'ltr'}
                className="font-semibold text-slate-900 block truncate"
              >
                {article.author || 'Not specified'}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-start gap-2">
            <Calendar className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="text-slate-500 block mb-0.5">Publication Date</span>
              <span className="font-mono text-slate-900 block truncate">
                {article.publishedDate || 'Not specified'}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-start gap-2">
            <FileText className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="text-slate-500 block mb-0.5">Detected Language</span>
              <span className="font-semibold text-slate-900 block truncate">
                {activeLanguage} ({meta.nativeName})
              </span>
              <span className="block text-[11px] font-mono text-slate-500">
                Script: {meta.script}
                {rtl ? ' · RTL' : ''}
              </span>
            </div>
          </div>
        </div>

        {article.description && (
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs space-y-1">
            <span className="font-semibold text-slate-700 block">
              Extracted Meta Description
            </span>
            <p
              dir={rtl ? 'rtl' : 'ltr'}
              className={`text-slate-800 leading-relaxed ${
                rtl ? 'text-right' : 'text-left'
              }`}
            >
              {article.description}
            </p>
          </div>
        )}
      </div>

      {/* Editable Extracted Article Preview */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Extracted Article Preview (Editable Original Text)
            </h2>
            <p className="text-xs text-slate-500">
              Inspect or refine extracted headline and body before running AI misinformation analysis
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
            <span>
              Words: <strong className="text-slate-900">{prep.rawWordCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Unicode Chars: <strong className="text-slate-900">{prep.rawCharacterCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Normalized:{' '}
              <strong className="text-slate-900">
                {prep.normalizedCharacterCount ?? prep.rawCharacterCount}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Sentences: <strong className="text-slate-900">{prep.sentenceCount}</strong>
            </span>
            {hasEdits && onResetEdits && (
              <button
                type="button"
                onClick={onResetEdits}
                className="inline-flex items-center gap-1 text-blue-600 hover:underline font-sans font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Edits
              </button>
            )}
          </div>
        </div>

        <LanguageSelector
          value={languageSelection}
          onChange={onChangeLanguageSelection}
          detected={detected}
          modeLabel="Detected / Override Language"
        />

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Extracted Headline ({activeLanguage} · {meta.script})
            </label>
            <input
              type="text"
              dir={rtl ? 'rtl' : 'ltr'}
              value={article.title}
              onChange={(e) => onChangeTitle(e.target.value)}
              className={`w-full px-3.5 py-2 text-sm font-semibold border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 ${
                rtl ? 'text-right' : 'text-left'
              }`}
              placeholder="Extracted article headline..."
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Extracted Article Body (Original Script Preserved)
            </label>
            <textarea
              rows={7}
              dir={rtl ? 'rtl' : 'ltr'}
              value={article.body}
              onChange={(e) => onChangeBody(e.target.value)}
              className={`w-full px-3.5 py-2.5 text-sm leading-relaxed border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 ${
                rtl ? 'text-right' : 'text-left'
              }`}
              placeholder="Extracted article body text..."
            />
          </div>
        </div>

        {insufficientEditedText && (
          <div className="flex items-center gap-2 p-3 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Insufficient text for reliable analysis: provide at least {MINIMUM_EXTRACTED_WORDS} words and {MINIMUM_EXTRACTED_CHARS} characters (currently {prep.rawWordCount} words, {prep.rawCharacterCount} chars).
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            {article.origin === 'sample_demo'
              ? 'Sample Article Fixture: clicking below analyzes your edited headline/body with Gemini AI and updates the 8-stage report.'
              : isExpressMode
              ? 'Built-in Express + Gemini AI: clicking below analyzes your edited headline/body with Gemini and updates the report.'
              : connection.connected
              ? 'External FastAPI connected: clicking below runs live multilingual classification and evidence analysis.'
              : 'Offline / Backend Not Connected: prepares FastAPI payload without fabricated predictions.'}
          </p>

          <button
            type="button"
            disabled={isAnalyzing || insufficientEditedText}
            onClick={onAnalyzeContent}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B162C] hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Sparkles className="w-4 h-4 text-cyan-300" />
            {isAnalyzing ? 'Analyzing Extracted Content...' : 'Analyze Extracted Content'}
          </button>
        </div>
      </div>

      {/* Optional English Translation of Extracted Article */}
      {activeLanguage !== 'English' && article.body.trim().length > 0 && (
        <TranslationPanel
          originalText={article.body}
          language={activeLanguage}
          initialTranslation={article.englishTranslation}
          connection={connection}
          label="Original Extracted Article & Optional English Translation"
        />
      )}
    </div>
  );
};

