import {
  LanguageDetectionResult,
  NewsLanguage,
  PreprocessingSummary,
} from '../types/analysis';
import { detectLanguageWithScript } from './languageSupport';

const MULTILINGUAL_STOPWORDS = new Set([
  // English
  'the', 'is', 'in', 'at', 'of', 'on', 'and', 'a', 'an', 'to', 'for', 'with',
  'by', 'from', 'that', 'this', 'it', 'as', 'are', 'was', 'were', 'be', 'been',
  'or', 'not', 'but', 'if', 'into', 'over', 'after', 'about', 'has', 'have',
  // Hindi
  'है', 'हैं', 'और', 'के', 'की', 'का', 'में', 'को', 'से', 'पर', 'लिए', 'यह', 'वह', 'एक',
  // Marathi
  'आहे', 'आहेत', 'आणि', 'या', 'ते', 'हे', 'मध्ये', 'साठी', 'वर', 'एक',
  // Telugu
  'మరియు', 'ఈ', 'ఆ', 'ఒక', 'లో', 'కు', 'పై', 'నుండి', 'కోసం',
  // Tamil
  'மற்றும்', 'இந்த', 'அந்த', 'ஒரு', 'உள்ளது', 'என்று', 'ஆகும்',
  // Kannada
  'ಮತ್ತು', 'ಈ', 'ಆ', 'ಒಂದು', 'ಇದೆ', 'ಎಂದು', 'ಗಾಗಿ',
  // Malayalam
  'ഒരു', 'ഈ', 'ആ', 'എന്ന്', 'ആണ്', 'ഉം',
  // Bengali
  'এবং', 'এই', 'একটি', 'করা', 'হয়েছে', 'থেকে', 'জন্য',
  // Gujarati
  'અને', 'આ', 'એક', 'છે', 'માટે', 'પર', 'થી',
  // Punjabi
  'ਅਤੇ', 'ਇਹ', 'ਉਹ', 'ਇੱਕ', 'ਹੈ', 'ਵਿੱਚ', 'ਲਈ',
  // Urdu
  'اور', 'یہ', 'وہ', 'ایک', 'ہے', 'ہیں', 'میں', 'کو', 'کے', 'کی', 'کا', 'سے',
]);

export function detectLanguageClient(text: string): NewsLanguage {
  return detectLanguageWithScript(text).language;
}

export function detectLanguageDetails(text: string): LanguageDetectionResult {
  return detectLanguageWithScript(text);
}

export function preprocessTextClient(text: string): PreprocessingSummary {
  const original = text.trim();
  const normalized = original
    .normalize('NFC')
    .replace(/[\u200B\u200E\u200F\uFEFF]/g, '')
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const rawChars = [...original].length;
  const normalizedChars = [...normalized].length;
  const detected = detectLanguageWithScript(normalized);
  const rawTokens = normalized ? normalized.split(/\s+/) : [];
  const sentences = normalized
    ? normalized.split(/[.!?।\u06D4]+/).filter((s) => s.trim().length > 0).length
    : 0;
  const exclamationCount = (normalized.match(/!/g) || []).length;
  const uppercaseChars = (normalized.match(/[A-Z]/g) || []).length;
  const alphaChars = (normalized.match(/[A-Za-z]/g) || []).length;
  const uppercaseRatio = alphaChars > 0 ? (uppercaseChars / alphaChars) * 100 : 0;

  const normalizedTokens: string[] = [];
  let stopwordsRemoved = 0;

  for (const raw of rawTokens) {
    // Preserve Unicode combining marks (\p{M}) for Indic & Urdu scripts!
    const cleaned = raw
      .toLowerCase()
      .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
    if (!cleaned) continue;
    if (MULTILINGUAL_STOPWORDS.has(cleaned)) {
      stopwordsRemoved++;
      continue;
    }
    normalizedTokens.push(cleaned);
  }

  const uniqueTokens = new Set(normalizedTokens);
  const lexicalDiversity =
    normalizedTokens.length > 0
      ? (uniqueTokens.size / normalizedTokens.length) * 100
      : 0;

  return {
    rawCharacterCount: rawChars,
    normalizedCharacterCount: normalizedChars,
    rawWordCount: rawTokens.length,
    cleanedWordCount: normalizedTokens.length,
    sentenceCount: Math.max(1, sentences),
    stopwordsRemoved,
    lexicalDiversity: Number(lexicalDiversity.toFixed(1)),
    exclamationCount,
    uppercaseRatio: Number(uppercaseRatio.toFixed(1)),
    normalizedTokens: normalizedTokens.slice(0, 60),
    normalizedText: normalized.slice(0, 4000),
    preprocessingStatus: original
      ? `Unicode NFC Normalized (${detected.script})`
      : 'Awaiting Input',
  };
}

export function computePunctuationDensity(text: string): number {
  if (!text.length) return 0;
  const punctMatches = (text.match(/[!?.,;:।\u06D4\u061F]/g) || []).length;
  return Number(((punctMatches / text.length) * 100).toFixed(2));
}
