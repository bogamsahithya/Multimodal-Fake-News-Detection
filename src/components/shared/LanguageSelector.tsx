import React from 'react';
import { Languages } from 'lucide-react';
import {
  LanguageDetectionResult,
  LanguageSelection,
  SUPPORTED_LANGUAGES,
} from '../../types/analysis';
import { LANGUAGE_REGISTRY } from '../../utils/languageSupport';

interface LanguageSelectorProps {
  value: LanguageSelection;
  onChange: (lang: LanguageSelection) => void;
  detected?: LanguageDetectionResult;
  modeLabel?: string;
  compact?: boolean;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  value,
  onChange,
  detected,
  modeLabel = 'Content Language',
  compact = false,
}) => {
  const activeLang =
    value === 'Auto' ? detected?.language || 'English' : value;
  const meta = LANGUAGE_REGISTRY[activeLang];

  return (
    <div className={`flex flex-wrap items-center gap-3 ${compact ? '' : 'w-full'}`}>
      <div className="flex items-center gap-2">
        <Languages className="w-4 h-4 text-cyan-600 shrink-0" />
        <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
          {modeLabel}
        </label>
        <select
          value={value}
          onChange={(e) => onChange(e.target.value as LanguageSelection)}
          className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-label={modeLabel}
        >
          <option value="Auto">
            Auto-Detect{detected ? ` (${detected.language} · ${detected.script})` : ''}
          </option>
          {SUPPORTED_LANGUAGES.map((lang) => {
            const info = LANGUAGE_REGISTRY[lang];
            return (
              <option key={lang} value={lang}>
                {lang} ({info.nativeName})
              </option>
            );
          })}
        </select>
      </div>

      <div className="text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-2">
        <span>
          Active: <strong className="text-slate-800">{activeLang}</strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>Script: {meta.script}</span>
        <span aria-hidden="true">·</span>
        <span>
          OCR: {meta.ocrCode} / ASR: {meta.asrCode}
        </span>
        {meta.rtl && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-blue-700 font-semibold">RTL</span>
          </>
        )}
        {detected && value === 'Auto' && detected.confidence > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>Detection: {detected.confidence.toFixed(1)}%</span>
          </>
        )}
      </div>
    </div>
  );
};
