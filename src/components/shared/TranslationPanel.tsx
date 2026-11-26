import React, { useEffect, useState } from 'react';
import { Globe, Loader2 } from 'lucide-react';
import { FastApiConnectionState, NewsLanguage } from '../../types/analysis';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';
import { translateTextViaFastApi } from '../../services/fastApiClient';

interface TranslationPanelProps {
  originalText: string;
  language: NewsLanguage;
  initialTranslation?: string;
  connection?: FastApiConnectionState;
  label?: string;
}

export const TranslationPanel: React.FC<TranslationPanelProps> = ({
  originalText,
  language,
  initialTranslation,
  connection,
  label = 'Extracted Content in Original Language',
}) => {
  const [showTranslation, setShowTranslation] = useState<boolean>(Boolean(initialTranslation));
  const [translatedText, setTranslatedText] = useState<string | undefined>(
    initialTranslation
  );
  const [translationEngine, setTranslationEngine] = useState<string | null>(
    initialTranslation ? 'Provided Translation' : null
  );
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationNote, setTranslationNote] = useState<string | null>(null);

  useEffect(() => {
    setTranslatedText(initialTranslation);
    setTranslationEngine(initialTranslation ? 'Gemini / Stored Translation' : null);
    setTranslationNote(null);
    setShowTranslation(Boolean(initialTranslation));
  }, [originalText, initialTranslation]);

  const rtl = isRtlLanguage(language);
  const meta = LANGUAGE_REGISTRY[language];
  const isAlreadyEnglish = language === 'English';

  const handleToggleTranslation = async () => {
    if (showTranslation) {
      setShowTranslation(false);
      return;
    }

    setShowTranslation(true);
    setTranslationNote(null);

    if (translatedText || initialTranslation) {
      if (!translatedText && initialTranslation) {
        setTranslatedText(initialTranslation);
        setTranslationEngine('Sample Reference Translation');
      }
      return;
    }

    if (connection?.connected && originalText.trim()) {
      setIsTranslating(true);
      try {
        const res = await translateTextViaFastApi(connection.baseUrl, {
          text: originalText,
          sourceLanguage: language,
        });
        setTranslatedText(res.translatedText);
        setTranslationEngine(res.engine || 'Express Gemini Translation');
      } catch (err) {
        setTranslationNote(
          err instanceof Error
            ? err.message
            : 'Translation request failed. Check server connectivity and GEMINI_API_KEY configuration.'
        );
      } finally {
        setIsTranslating(false);
      }
    } else if (originalText.trim()) {
      setIsTranslating(true);
      try {
        const res = await translateTextViaFastApi(connection?.baseUrl || '', {
          text: originalText,
          sourceLanguage: language,
        });
        setTranslatedText(res.translatedText);
        setTranslationEngine(res.engine || 'Express Gemini Translation');
      } catch (err) {
        setTranslationNote(
          err instanceof Error
            ? `${err.message} (Verify /api/translate or FastAPI backend for ${language} -> English.)`
            : `English translation awaits /api/translate for ${language} (${meta.iso639_1}).`
        );
      } finally {
        setIsTranslating(false);
      }
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs">
          <span className="font-semibold text-slate-900">{label}</span>
          <span className="text-slate-500 ml-2">
            {language} ({meta.nativeName}) · {meta.script}
            {rtl ? ' · RTL' : ''}
          </span>
        </div>

        {!isAlreadyEnglish && (
          <button
            type="button"
            onClick={handleToggleTranslation}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Globe className="w-3.5 h-3.5" />
            )}
            {showTranslation ? 'Hide English Translation' : 'Translate to English (Optional)'}
          </button>
        )}
      </div>

      <div
        dir={rtl ? 'rtl' : 'ltr'}
        className={`p-3.5 rounded-md bg-slate-50 border border-slate-200 text-sm text-slate-900 leading-relaxed ${
          rtl ? 'text-right' : 'text-left'
        }`}
      >
        {originalText || 'No text extracted yet.'}
      </div>

      {showTranslation && !isAlreadyEnglish && (
        <div className="p-3.5 rounded-md bg-cyan-50/60 border border-cyan-200 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900">
              English Translation ({meta.iso639_1.toUpperCase()} → EN)
            </span>
            {translationEngine && (
              <span className="text-[11px] font-mono text-cyan-800">
                {translationEngine}
              </span>
            )}
          </div>
          {isTranslating ? (
            <p className="text-xs text-slate-600">
              Translating via backend translation service...
            </p>
          ) : translatedText ? (
            <p className="text-sm text-slate-800 leading-relaxed">{translatedText}</p>
          ) : (
            <p className="text-xs text-red-700 leading-relaxed">
              {translationNote}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
