import {
  LanguageDetectionResult,
  LanguageMetadata,
  NewsLanguage,
} from '../types/analysis';

export const LANGUAGE_REGISTRY: Record<NewsLanguage, LanguageMetadata> = {
  English: {
    name: 'English',
    nativeName: 'English',
    iso639_1: 'en',
    ocrCode: 'eng',
    asrCode: 'en',
    script: 'Latin',
    rtl: false,
  },
  Telugu: {
    name: 'Telugu',
    nativeName: 'తెలుగు',
    iso639_1: 'te',
    ocrCode: 'tel',
    asrCode: 'te',
    script: 'Telugu',
    rtl: false,
  },
  Hindi: {
    name: 'Hindi',
    nativeName: 'हिन्दी',
    iso639_1: 'hi',
    ocrCode: 'hin',
    asrCode: 'hi',
    script: 'Devanagari',
    rtl: false,
  },
  Tamil: {
    name: 'Tamil',
    nativeName: 'தமிழ்',
    iso639_1: 'ta',
    ocrCode: 'tam',
    asrCode: 'ta',
    script: 'Tamil',
    rtl: false,
  },
  Kannada: {
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    iso639_1: 'kn',
    ocrCode: 'kan',
    asrCode: 'kn',
    script: 'Kannada',
    rtl: false,
  },
  Malayalam: {
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    iso639_1: 'ml',
    ocrCode: 'mal',
    asrCode: 'ml',
    script: 'Malayalam',
    rtl: false,
  },
  Marathi: {
    name: 'Marathi',
    nativeName: 'मराठी',
    iso639_1: 'mr',
    ocrCode: 'mar',
    asrCode: 'mr',
    script: 'Devanagari',
    rtl: false,
  },
  Bengali: {
    name: 'Bengali',
    nativeName: 'বাংলা',
    iso639_1: 'bn',
    ocrCode: 'ben',
    asrCode: 'bn',
    script: 'Bengali',
    rtl: false,
  },
  Gujarati: {
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    iso639_1: 'gu',
    ocrCode: 'guj',
    asrCode: 'gu',
    script: 'Gujarati',
    rtl: false,
  },
  Punjabi: {
    name: 'Punjabi',
    nativeName: 'ਪੰਜਾਬੀ',
    iso639_1: 'pa',
    ocrCode: 'pan',
    asrCode: 'pa',
    script: 'Gurmukhi',
    rtl: false,
  },
  Urdu: {
    name: 'Urdu',
    nativeName: 'اردو',
    iso639_1: 'ur',
    ocrCode: 'urd',
    asrCode: 'ur',
    script: 'Perso-Arabic',
    rtl: true,
  },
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

function countMatches(text: string, regex: RegExp): number {
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

export function detectLanguageWithScript(text: string): LanguageDetectionResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      language: 'English',
      script: LANGUAGE_REGISTRY.English.script,
      isoCode: 'en',
      confidence: 0,
      rtl: false,
      method: 'default_fallback',
    };
  }

  const scriptCounts: { lang: NewsLanguage; count: number }[] = [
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

  // Find dominant non-Devanagari Indic/Urdu script first
  const topNonDevanagari = [...scriptCounts].sort((a, b) => b.count - a.count)[0];

  if (devanagariCount > 0 && devanagariCount >= topNonDevanagari.count && devanagariCount >= latinCount * 0.4) {
    // Disambiguate Hindi vs Marathi within Devanagari script
    const tokens = trimmed.split(/\s+/);
    let marathiScore = 0;
    let hindiScore = 0;

    for (const raw of tokens) {
      const clean = raw.replace(/[।,!?;:"'()]/g, '');
      if (MARATHI_MARKERS.has(clean)) marathiScore++;
      if (HINDI_MARKERS.has(clean)) hindiScore++;
    }
    // Marathi often uses 'ळ' (\u0933)
    if (trimmed.includes('ळ')) marathiScore += 2;

    const detected: NewsLanguage = marathiScore > hindiScore ? 'Marathi' : 'Hindi';
    const meta = LANGUAGE_REGISTRY[detected];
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

  if (topNonDevanagari && topNonDevanagari.count > 0 && topNonDevanagari.count >= latinCount * 0.35) {
    const meta = LANGUAGE_REGISTRY[topNonDevanagari.lang];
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

  const meta = LANGUAGE_REGISTRY.English;
  const latinRatio = totalScriptChars > 0 ? (latinCount / totalScriptChars) * 100 : 90;
  return {
    language: 'English',
    script: meta.script,
    isoCode: meta.iso639_1,
    confidence: Number(Math.min(99.5, Math.max(70, latinRatio)).toFixed(1)),
    rtl: false,
    method: latinCount > 0 ? 'unicode_script' : 'default_fallback',
  };
}

export function isRtlLanguage(lang: NewsLanguage): boolean {
  return LANGUAGE_REGISTRY[lang]?.rtl ?? false;
}
