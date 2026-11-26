import crypto from 'crypto';

export const SERVER_SUPPORTED_LANGUAGES = [
  'English',
  'Telugu',
  'Hindi',
  'Tamil',
  'Kannada',
  'Malayalam',
  'Marathi',
  'Bengali',
  'Gujarati',
  'Punjabi',
  'Urdu',
] as const;

export type ServerNewsLanguage = (typeof SERVER_SUPPORTED_LANGUAGES)[number];

export interface ServerLanguageMeta {
  name: ServerNewsLanguage;
  nativeName: string;
  iso639_1: string;
  ocrCode: string;
  asrCode: string;
  script: string;
  rtl: boolean;
}

export const SERVER_LANGUAGE_REGISTRY: Record<ServerNewsLanguage, ServerLanguageMeta> = {
  English: { name: 'English', nativeName: 'English', iso639_1: 'en', ocrCode: 'eng', asrCode: 'en', script: 'Latin', rtl: false },
  Telugu: { name: 'Telugu', nativeName: 'తెలుగు', iso639_1: 'te', ocrCode: 'tel', asrCode: 'te', script: 'Telugu', rtl: false },
  Hindi: { name: 'Hindi', nativeName: 'हिन्दी', iso639_1: 'hi', ocrCode: 'hin', asrCode: 'hi', script: 'Devanagari', rtl: false },
  Tamil: { name: 'Tamil', nativeName: 'தமிழ்', iso639_1: 'ta', ocrCode: 'tam', asrCode: 'ta', script: 'Tamil', rtl: false },
  Kannada: { name: 'Kannada', nativeName: 'ಕನ್ನಡ', iso639_1: 'kn', ocrCode: 'kan', asrCode: 'kn', script: 'Kannada', rtl: false },
  Malayalam: { name: 'Malayalam', nativeName: 'മലയാളം', iso639_1: 'ml', ocrCode: 'mal', asrCode: 'ml', script: 'Malayalam', rtl: false },
  Marathi: { name: 'Marathi', nativeName: 'मराठी', iso639_1: 'mr', ocrCode: 'mar', asrCode: 'mr', script: 'Devanagari', rtl: false },
  Bengali: { name: 'Bengali', nativeName: 'বাংলা', iso639_1: 'bn', ocrCode: 'ben', asrCode: 'bn', script: 'Bengali', rtl: false },
  Gujarati: { name: 'Gujarati', nativeName: 'ગુજરાતી', iso639_1: 'gu', ocrCode: 'guj', asrCode: 'gu', script: 'Gujarati', rtl: false },
  Punjabi: { name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', iso639_1: 'pa', ocrCode: 'pan', asrCode: 'pa', script: 'Gurmukhi', rtl: false },
  Urdu: { name: 'Urdu', nativeName: 'اردو', iso639_1: 'ur', ocrCode: 'urd', asrCode: 'ur', script: 'Perso-Arabic', rtl: true },
};

const MARATHI_MARKERS = new Set([
  'आहे', 'आहेत', 'नाही', 'आणि', 'यांनी', 'मधील', 'साठी', 'केले', 'असल्याचे',
  'होते', 'मात्र', 'येथे', 'करण्यात', 'झाले', 'असून', 'त्यांनी', 'पुणे', 'मुंबई',
  'माहिती', 'योजना', 'शासन', 'महाराष्ट्र', 'तपास', 'अहवाल',
]);

const HINDI_MARKERS = new Set([
  'है', 'हैं', 'और', 'नहीं', 'को', 'के', 'की', 'का', 'में', 'लिए', 'गया',
  'गई', 'बताया', 'गए', 'से', 'पर', 'अनुसार', 'द्वारा', 'जारी', 'भारत',
  'सरकार', 'दावा', 'भ्रामक', 'सूचना',
]);

const MULTILINGUAL_STOPWORDS = new Set([
  'the', 'is', 'in', 'at', 'of', 'on', 'and', 'a', 'an', 'to', 'for', 'with',
  'by', 'from', 'that', 'this', 'it', 'as', 'are', 'was', 'were', 'be', 'been',
  'or', 'not', 'but', 'if', 'into', 'over', 'after', 'about', 'has', 'have',
  'है', 'हैं', 'और', 'के', 'की', 'का', 'में', 'को', 'से', 'पर', 'लिए', 'यह', 'वह', 'एक',
  'आहे', 'आहेत', 'आणि', 'या', 'ते', 'हे', 'मध्ये', 'साठी', 'वर',
  'మరియు', 'ఈ', 'ఆ', 'ఒక', 'లో', 'కు', 'పై', 'నుండి', 'కోసం',
  'மற்றும்', 'இந்த', 'அந்த', 'ஒரு', 'உள்ளது', 'என்று', 'ஆகும்',
  'ಮತ್ತು', 'ಈ', 'ಆ', 'ಒಂದು', 'ಇದೆ', 'ಎಂದು', 'ಗಾಗಿ',
  'ഒരു', 'ഈ', 'ആ', 'എന്ന്', 'ആണ്', 'ഉം',
  'এবং', 'এই', 'একটি', 'করা', 'হয়েছে', 'থেকে', 'জন্য',
  'અને', 'આ', 'એક', 'છે', 'માટે', 'પર', 'થી',
  'ਅਤੇ', 'ਇਹ', 'ਉਹ', 'ਇੱਕ', 'ਹੈ', 'ਵਿੱਚ', 'ਲਈ',
  'اور', 'یہ', 'وہ', 'ایک', 'ہے', 'ہیں', 'میں', 'کو', 'کے', 'کی', 'کا', 'سے',
]);

export function resolveSupportedLanguage(input?: string): ServerNewsLanguage | 'Auto' {
  if (!input) return 'Auto';
  const normalized = input.trim().toLowerCase();
  if (!normalized || normalized === 'auto') return 'Auto';
  for (const lang of SERVER_SUPPORTED_LANGUAGES) {
    const meta = SERVER_LANGUAGE_REGISTRY[lang];
    if (
      lang.toLowerCase() === normalized ||
      meta.iso639_1.toLowerCase() === normalized
    ) {
      return lang;
    }
  }
  return 'Auto';
}

function countMatches(text: string, regex: RegExp): number {
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

export interface ServerLanguageDetection {
  language: ServerNewsLanguage;
  script: string;
  isoCode: string;
  confidence: number;
  rtl: boolean;
  method: 'unicode_script' | 'lexical_disambiguation' | 'default_fallback';
}

export function detectLanguageServer(text: string): ServerLanguageDetection {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      language: 'English',
      script: 'Latin',
      isoCode: 'en',
      confidence: 0,
      rtl: false,
      method: 'default_fallback',
    };
  }

  const scriptCounts: { lang: ServerNewsLanguage; count: number }[] = [
    { lang: 'Telugu', count: countMatches(trimmed, /[\u0C00-\u0C7F]/g) },
    { lang: 'Tamil', count: countMatches(trimmed, /[\u0B80-\u0BFF]/g) },
    { lang: 'Kannada', count: countMatches(trimmed, /[\u0C80-\u0CFF]/g) },
    { lang: 'Malayalam', count: countMatches(trimmed, /[\u0D00-\u0D7F]/g) },
    { lang: 'Bengali', count: countMatches(trimmed, /[\u0980-\u09FF]/g) },
    { lang: 'Gujarati', count: countMatches(trimmed, /[\u0A80-\u0AFF]/g) },
    { lang: 'Punjabi', count: countMatches(trimmed, /[\u0A00-\u0A7F]/g) },
    { lang: 'Urdu', count: countMatches(trimmed, /[\u0600-\u06FF\u0750-\u077F]/g) },
  ];

  const devanagariCount = countMatches(trimmed, /[\u0900-\u097F]/g);
  const latinCount = countMatches(trimmed, /[A-Za-z]/g);
  const totalScriptChars =
    scriptCounts.reduce((sum, s) => sum + s.count, 0) + devanagariCount + latinCount;

  const topNonDevanagari = [...scriptCounts].sort((a, b) => b.count - a.count)[0];

  if (
    devanagariCount > 0 &&
    devanagariCount >= topNonDevanagari.count &&
    devanagariCount >= latinCount * 0.4
  ) {
    const tokens = trimmed.split(/\s+/);
    let marathiScore = 0;
    let hindiScore = 0;
    for (const raw of tokens) {
      const clean = raw.replace(/[।,!?;:"'()]/g, '');
      if (MARATHI_MARKERS.has(clean)) marathiScore++;
      if (HINDI_MARKERS.has(clean)) hindiScore++;
    }
    if (trimmed.includes('ळ')) marathiScore += 2;

    const detected: ServerNewsLanguage = marathiScore > hindiScore ? 'Marathi' : 'Hindi';
    const meta = SERVER_LANGUAGE_REGISTRY[detected];
    const ratio = totalScriptChars > 0 ? (devanagariCount / totalScriptChars) * 100 : 85;
    return {
      language: detected,
      script: meta.script,
      isoCode: meta.iso639_1,
      confidence: Number(Math.min(99.5, Math.max(72, ratio)).toFixed(1)),
      rtl: false,
      method: 'lexical_disambiguation',
    };
  }

  if (
    topNonDevanagari &&
    topNonDevanagari.count > 0 &&
    topNonDevanagari.count >= latinCount * 0.35
  ) {
    const meta = SERVER_LANGUAGE_REGISTRY[topNonDevanagari.lang];
    const ratio =
      totalScriptChars > 0 ? (topNonDevanagari.count / totalScriptChars) * 100 : 90;
    return {
      language: topNonDevanagari.lang,
      script: meta.script,
      isoCode: meta.iso639_1,
      confidence: Number(Math.min(99.8, Math.max(78, ratio)).toFixed(1)),
      rtl: meta.rtl,
      method: 'unicode_script',
    };
  }

  const ratio = totalScriptChars > 0 ? (latinCount / totalScriptChars) * 100 : 90;
  return {
    language: 'English',
    script: 'Latin',
    isoCode: 'en',
    confidence: Number(Math.min(99.5, Math.max(70, ratio)).toFixed(1)),
    rtl: false,
    method: latinCount > 0 ? 'unicode_script' : 'default_fallback',
  };
}

export interface ServerPreprocessingResult {
  originalText: string;
  normalizedText: string;
  detected: ServerLanguageDetection;
  effectiveLanguage: ServerNewsLanguage;
  summary: {
    rawCharacterCount: number;
    normalizedCharacterCount: number;
    rawWordCount: number;
    cleanedWordCount: number;
    sentenceCount: number;
    stopwordsRemoved: number;
    lexicalDiversity: number;
    exclamationCount: number;
    uppercaseRatio: number;
    normalizedTokens: string[];
    normalizedText: string;
    preprocessingStatus: string;
  };
  punctuationDensity: number;
}

export function preprocessUnicodeTextServer(
  rawText: string,
  requestedLanguage?: string
): ServerPreprocessingResult {
  const originalText = rawText.trim();
  // Non-destructive NFC normalization & invisible control cleanup on a separate normalized copy
  const normalizedText = originalText
    .normalize('NFC')
    .replace(/[\u200B\u200E\u200F\uFEFF]/g, '')
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const detected = detectLanguageServer(normalizedText);
  const resolved = resolveSupportedLanguage(requestedLanguage);
  const effectiveLanguage: ServerNewsLanguage =
    resolved === 'Auto' ? detected.language : resolved;

  const rawCharacterCount = [...originalText].length;
  const normalizedCharacterCount = [...normalizedText].length;
  const rawTokens = normalizedText ? normalizedText.split(/\s+/) : [];
  const sentences = normalizedText
    ? normalizedText.split(/[.!?।\u06D4\u061F]+/).filter((s) => s.trim().length > 0).length
    : 0;
  const exclamationCount = (normalizedText.match(/!/g) || []).length;
  const uppercaseChars = (normalizedText.match(/[A-Z]/g) || []).length;
  const alphaChars = (normalizedText.match(/[A-Za-z]/g) || []).length;
  const uppercaseRatio = alphaChars > 0 ? (uppercaseChars / alphaChars) * 100 : 0;

  const normalizedTokens: string[] = [];
  let stopwordsRemoved = 0;

  for (const raw of rawTokens) {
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

  const punctMatches = (originalText.match(/[!?.,;:।\u06D4\u061F]/g) || []).length;
  const punctuationDensity =
    rawCharacterCount > 0
      ? Number(((punctMatches / rawCharacterCount) * 100).toFixed(2))
      : 0;

  return {
    originalText,
    normalizedText,
    detected,
    effectiveLanguage,
    summary: {
      rawCharacterCount,
      normalizedCharacterCount,
      rawWordCount: rawTokens.length,
      cleanedWordCount: normalizedTokens.length,
      sentenceCount: Math.max(1, sentences),
      stopwordsRemoved,
      lexicalDiversity: Number(lexicalDiversity.toFixed(1)),
      exclamationCount,
      uppercaseRatio: Number(uppercaseRatio.toFixed(1)),
      normalizedTokens: normalizedTokens.slice(0, 60),
      normalizedText: normalizedText.slice(0, 4000),
      preprocessingStatus: `Unicode NFC Normalized (${SERVER_LANGUAGE_REGISTRY[effectiveLanguage].script})`,
    },
    punctuationDensity,
  };
}

export function buildDeterministicRecordId(
  prefix: 'TXT' | 'URL' | 'IMG' | 'VID' | 'SCR',
  fingerprintInput: string
): string {
  const hash = crypto
    .createHash('sha256')
    .update(fingerprintInput)
    .digest('hex')
    .slice(0, 14)
    .toUpperCase();
  return `${prefix}-${hash}`;
}
