import {
  AnalysisRecord,
  NewsCategory,
  NewsLanguage,
} from '../../types/analysis';
import {
  isRtlLanguage,
  LANGUAGE_REGISTRY,
} from '../../utils/languageSupport';
import {
  computePunctuationDensity,
  detectLanguageDetails,
  preprocessTextClient,
} from '../../utils/textProcessing';

export type UrlExtractionErrorType =
  | 'invalid_url'
  | 'private_blocked'
  | 'inaccessible'
  | 'blocked'
  | 'paywall'
  | 'unsupported_page'
  | 'insufficient_text'
  | 'extraction_failed';

export type UrlExtractionStatus =
  | 'Accessible'
  | 'Blocked'
  | 'Paywall'
  | 'Unsupported'
  | 'Insufficient Text'
  | 'Failed';

export interface UrlValidationResult {
  valid: boolean;
  parsed?: URL;
  domain?: string;
  protocol?: string;
  isHttps?: boolean;
  isPrivateOrLocal?: boolean;
  reason?: string;
}

export interface ExtractedArticleData {
  url: string;
  finalUrl?: string;
  domain: string;
  publisher?: string;
  protocol: string;
  pathname: string;
  title: string;
  author: string;
  publishedDate: string;
  description: string;
  body: string;
  language: NewsLanguage;
  detectedScript: string;
  rtl: boolean;
  englishTranslation?: string;
  status: UrlExtractionStatus;
  origin: 'express_gemini' | 'fastapi_live' | 'browser_cors_fetch' | 'sample_demo';
  mimeType?: string;
  httpStatus?: number;
  extractionMethod?: 'html_scraper' | 'mediawiki_api_fallback' | 'plain_text';
}

export interface ExtractedClaim {
  id: string;
  text: string;
  categoryCue: 'Statistical / Numeric' | 'Attribution / Policy' | 'Declarative Statement';
  wordCount: number;
}

export interface LinguisticCueReport {
  sensationalTriggers: string[];
  exclamationCount: number;
  questionBurstCount: number;
  uppercaseRatio: number;
  attributionMatches: string[];
  structuralNotes: string[];
}

export interface UrlAnalysisOutput {
  record: AnalysisRecord;
  article: ExtractedArticleData;
  claims: ExtractedClaim[];
  linguisticCues: LinguisticCueReport;
  summary: string;
  evidenceStatus: {
    status: string;
    detail: string;
  };
  sourceAudit: {
    domain: string;
    isHttps: boolean;
    hasAuthor: boolean;
    hasPublishDate: boolean;
    hasDescription: boolean;
    metadataCompleteness: number;
  };
}

export interface SampleUrlPreset {
  id: string;
  label: string;
  kind: 'live' | 'accessible' | 'error';
  url: string;
  category: NewsCategory;
  title: string;
  author: string;
  publishedDate: string;
  description: string;
  body: string;
  englishTranslation?: string;
  errorType?: UrlExtractionErrorType;
  errorDetail?: string;
  httpStatus?: number;
  mimeType?: string;
}

export const SAMPLE_URL_PRESETS: SampleUrlPreset[] = [
  {
    id: 'live-wiki-factcheck',
    label: 'Live: Wikipedia Fact-Checking',
    kind: 'live',
    url: 'https://en.wikipedia.org/wiki/Fact-checking',
    category: 'Politics',
    title: '',
    author: '',
    publishedDate: '',
    description: '',
    body: '',
  },
  {
    id: 'live-who-influenza',
    label: 'Live: WHO Influenza Sheet',
    kind: 'live',
    url: 'https://www.who.int/news-room/fact-sheets/detail/influenza-(seasonal)',
    category: 'Health',
    title: '',
    author: '',
    publishedDate: '',
    description: '',
    body: '',
  },
  {
    id: 'demo-en-health',
    label: 'Demo: EN Health Report',
    kind: 'accessible',
    url: 'https://publichealth-bulletin-sample.org/reports/week-42-influenza',
    category: 'Health',
    title: 'Seasonal Influenza Laboratory Surveillance Summary — Week 42',
    author: 'Epidemiology Surveillance Desk',
    publishedDate: '2026-10-19',
    description:
      'Weekly sentinel laboratory surveillance summary reporting regional influenza A(H3N2) test positivity and hospitalization trends.',
    body:
      'Sentinel laboratory networks across 38 reporting regions documented moderate influenza A(H3N2) positivity at 8.4 percent during epidemiological week 42. Hospital admission rates remained below seasonal epidemic thresholds across all monitored districts. Public health authorities advised routine annual immunization for elderly residents and clinical staff based on verified laboratory specimen sequencing.',
    englishTranslation:
      'Sentinel laboratory networks across 38 reporting regions documented moderate influenza A(H3N2) positivity at 8.4 percent during epidemiological week 42. Hospital admission rates remained below seasonal epidemic thresholds across all monitored districts.',
  },
  {
    id: 'demo-te-climate',
    label: 'Demo: TE Irrigation Bulletin',
    kind: 'accessible',
    url: 'https://irrigation-bulletin-sample.in/reports/reservoir-levels-2026',
    category: 'Climate',
    title: 'తెలంగాణ నీటిపారుదల ప్రాజెక్టుల వార్షిక జల మట్టాల నివేదిక',
    author: 'రాష్ట్ర జల వనరుల సమాచార విభాగం',
    publishedDate: '2026-10-16',
    description:
      'రాష్ట్రంలోని ప్రధాన జలాశయాల నీటి నిల్వ సామర్థ్యం మరియు ఇన్‌ఫ్లో గణాంకాల అధికారిక బులెటిన్.',
    body:
      'రాష్ట్ర నీటిపారుదల శాఖ విడుదల చేసిన తాజా గణాంకాల ప్రకారం ప్రధాన జలాశయాలలో నీటి నిల్వ సామర్థ్యం 78 శాతంగా నమోదైంది. గత వారం కురిసిన వర్షాల కారణంగా ఎగువ ప్రాంతాల నుండి నీటి ప్రవాహం స్థిరంగా కొనసాగుతోంది. రైతులకు రబీ సీజన్ సాగునీటి ప్రణాళికపై జిల్లా స్థాయి ఇంజనీర్లు మార్గదర్శకాలు జారీ చేశారు.',
    englishTranslation:
      'According to the latest statistics released by the state irrigation department, water storage capacity in major reservoirs is recorded at 78 percent. Inflows from upstream areas remain steady following last week rainfall, and district engineers issued Rabi irrigation schedules for farmers.',
  },
  {
    id: 'demo-hi-finance',
    label: 'Demo: HI Advisory Notice',
    kind: 'accessible',
    url: 'https://consumer-advisory-sample.in/hi/banking-otp-safety',
    category: 'Finance',
    title: 'बैंकिंग केवाईसी अपडेट के नाम पर वायरल संदेशों के प्रति उपभोक्ता चेतावनी',
    author: 'वित्तीय साक्षरता प्रकोष्ठ',
    publishedDate: '2026-11-02',
    description:
      'अनाधिकृत लिंक के माध्यम से केवाईसी अपडेट करने के दावों पर आधारित उपभोक्ता सुरक्षा रिपोर्ट।',
    body:
      'उपभोक्ता सुरक्षा प्रकोष्ठ ने स्पष्ट किया है कि किसी भी सरकारी या बैंक खाते के केवाईसी सत्यापन के लिए सोशल मीडिया लिंक पर ओटीपी साझा करने की आवश्यकता नहीं होती। हाल के सप्ताह में 24 घंटे के भीतर खाता बंद होने का दावा करने वाले कई संदेश साझा किए गए हैं। विशेषज्ञों के अनुसार नागरिक केवल आधिकारिक बैंक पोर्टल या शाखा के माध्यम से ही विवरण सत्यापित करें।',
    englishTranslation:
      'The consumer protection cell clarified that no bank or government KYC verification requires sharing OTPs via social media links. Several messages claiming account closure within 24 hours circulated recently; experts advise verifying details strictly via official bank portals or branches.',
  },
  {
    id: 'demo-ur-weather',
    label: 'Demo: UR Met Bulletin (RTL)',
    kind: 'accessible',
    url: 'https://met-bulletin-sample.org/ur/weekly-weather-2026',
    category: 'Climate',
    title: 'محکمہ موسمیات کی ہفتہ وار درجہ حرارت اور بارش کی رپورٹ',
    author: 'موسمیاتی تجزیہ ڈیسک',
    publishedDate: '2026-11-06',
    description:
      'شمالی اور وسطی علاقوں میں ہفتہ وار درجہ حرارت اور متوقع بارش سے متعلق سرکاری بلیٹن۔',
    body:
      'محکمہ موسمیات کی تازہ ترین ہفتہ وار رپورٹ کے مطابق شمالی علاقوں میں رات کے درجہ حرارت میں دو ڈگری سینٹی گریڈ کمی ریکارڈ کی گئی ہے۔ آئندہ تین روز کے دوران میدانی علاقوں میں مطلع جزوی طور پر ابر آلود رہنے کی توقع ہے۔ شہریوں کو سفر سے قبل سرکاری موسمیاتی الرٹ ملاحظہ کرنے کی ہدایت کی گئی ہے۔',
    englishTranslation:
      'According to the latest weekly meteorological report, nighttime temperatures in northern regions decreased by two degrees Celsius. Partly cloudy conditions are expected in the plains over the next three days, and travelers are advised to check official weather alerts.',
  },
  {
    id: 'demo-paywall',
    label: 'Demo Error: Paywall',
    kind: 'error',
    url: 'https://subscriber-journal-sample.com/premium/fiscal-policy-2026',
    category: 'Finance',
    title: 'Subscriber-Only Premium Brief',
    author: 'Unavailable',
    publishedDate: 'Unavailable',
    description: '',
    body: '',
    errorType: 'paywall',
    httpStatus: 402,
    errorDetail:
      'Target article requires an active paid subscription (HTTP 402 / Paywall Gate detected). Full body text is inaccessible without authenticated session cookies.',
  },
  {
    id: 'demo-blocked',
    label: 'Demo Error: Blocked 403',
    kind: 'error',
    url: 'https://restricted-portal-sample.net/news/internal-dispatch',
    category: 'Politics',
    title: 'Access Denied by Origin Firewall',
    author: 'Unavailable',
    publishedDate: 'Unavailable',
    description: '',
    body: '',
    errorType: 'blocked',
    httpStatus: 403,
    errorDetail:
      'Remote server returned HTTP 403 Forbidden (automated access / anti-bot policy). Extraction aborted to prevent fabricated output.',
  },
  {
    id: 'demo-unsupported',
    label: 'Demo Error: Unsupported Page',
    kind: 'error',
    url: 'https://archive-files-sample.org/documents/annual-gazette.pdf',
    category: 'Politics',
    title: 'Non-HTML Document (application/pdf)',
    author: 'Unavailable',
    publishedDate: 'Unavailable',
    description: '',
    body: '',
    errorType: 'unsupported_page',
    mimeType: 'application/pdf',
    httpStatus: 200,
    errorDetail:
      'URL points to a binary PDF document (application/pdf) rather than an HTML news article page. Use document ingestion in FastAPI or upload an image/screenshot.',
  },
  {
    id: 'demo-insufficient',
    label: 'Demo Error: Insufficient Text',
    kind: 'error',
    url: 'https://placeholder-wire-sample.org/flash/alert-104',
    category: 'Entertainment',
    title: 'Breaking update soon',
    author: 'Unknown',
    publishedDate: '2026-11-12',
    description: '',
    body: 'Watch video below.',
    errorType: 'insufficient_text',
    httpStatus: 200,
    errorDetail:
      'Extracted body contains only 3 words ("Watch video below."), which is below the 15-word minimum threshold required for reliable language detection and ML inference.',
  },
];

export const MINIMUM_EXTRACTED_WORDS = 15;
export const MINIMUM_EXTRACTED_CHARS = 60;

export function validateArticleUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Please enter a news article URL.' };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, reason: 'URL cannot contain spaces.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      reason: 'Invalid URL syntax. Include the protocol, e.g. https://example.org/article',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      reason: `Unsupported protocol "${parsed.protocol}". Only http:// and https:// article URLs are supported.`,
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || (host !== 'localhost' && !host.includes('.'))) {
    return {
      valid: false,
      reason: 'URL must include a valid website domain (e.g. news-site.org).',
    };
  }

  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    return {
      valid: false,
      reason: `Malformed domain name "${host}".`,
    };
  }

  const normalizedHost = host.replace(/^\[|\]$/g, '');
  const isPrivateOrLocal =
    normalizedHost === 'localhost' ||
    normalizedHost.endsWith('.localhost') ||
    normalizedHost.endsWith('.local') ||
    normalizedHost.endsWith('.internal') ||
    normalizedHost === '::1' ||
    normalizedHost.startsWith('fc') ||
    normalizedHost.startsWith('fd') ||
    normalizedHost.startsWith('fe80') ||
    /^127\./.test(normalizedHost) ||
    /^10\./.test(normalizedHost) ||
    /^192\.168\./.test(normalizedHost) ||
    /^169\.254\./.test(normalizedHost) ||
    /^0\./.test(normalizedHost) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(normalizedHost);

  return {
    valid: true,
    parsed,
    domain: host,
    protocol: parsed.protocol.replace(':', '').toUpperCase(),
    isHttps: parsed.protocol === 'https:',
    isPrivateOrLocal,
    reason: isPrivateOrLocal
      ? 'Private/local network address blocked by SSRF security policy.'
      : undefined,
  };
}

export function parseHtmlArticle(
  html: string,
  parsedUrl: URL
):
  | { ok: true; article: Omit<ExtractedArticleData, 'language' | 'detectedScript' | 'rtl'> }
  | { ok: false; errorType: UrlExtractionErrorType; detail: string } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const getMeta = (selectors: string[]): string => {
    for (const sel of selectors) {
      const el = doc.querySelector(sel);
      const val = el?.getAttribute('content')?.trim() || el?.textContent?.trim();
      if (val) return val;
    }
    return '';
  };

  const rawTitle =
    getMeta([
      'meta[property="og:title"]',
      'meta[name="twitter:title"]',
      'h1',
    ]) ||
    doc.title?.trim() ||
    '';

  const author =
    getMeta([
      'meta[name="author"]',
      'meta[property="article:author"]',
      'meta[name="byl"]',
      '[rel="author"]',
    ]) || 'Not specified in page metadata';

  const publishedDate =
    getMeta([
      'meta[property="article:published_time"]',
      'meta[name="pubdate"]',
      'meta[name="publishdate"]',
      'meta[name="date"]',
      'time[datetime]',
    ]) || 'Not specified';

  const description = getMeta([
    'meta[name="description"]',
    'meta[property="og:description"]',
    'meta[name="twitter:description"]',
  ]);

  // Remove non-content elements before paragraph extraction
  const clone = doc.body?.cloneNode(true) as HTMLElement | undefined;
  if (clone) {
    clone
      .querySelectorAll('script, style, noscript, nav, footer, header, aside, form, svg')
      .forEach((node) => node.remove());
  }

  const container =
    clone?.querySelector('article') ||
    clone?.querySelector('main') ||
    clone;

  const paragraphNodes = container
    ? Array.from(container.querySelectorAll('p'))
    : [];
  const paragraphs = paragraphNodes
    .map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length >= 25);

  const fallbackText =
    paragraphs.length > 0
      ? paragraphs.join('\n\n')
      : (container?.textContent || '').replace(/\s+/g, ' ').trim();

  const lowerCombined = `${rawTitle} ${fallbackText}`.toLowerCase();
  if (
    /subscribe to continue|subscriber-only|sign in to read|create a free account to continue|paywall/.test(
      lowerCombined
    ) &&
    fallbackText.length < 400
  ) {
    return {
      ok: false,
      errorType: 'paywall',
      detail:
        'Paywall or subscriber login gate detected in page HTML; full article body is restricted.',
    };
  }

  if (
    /access denied|enable javascript and cookies|cf-browser-verification|captcha/.test(
      lowerCombined
    ) &&
    fallbackText.length < 350
  ) {
    return {
      ok: false,
      errorType: 'blocked',
      detail:
        'Bot protection or access-denied challenge page returned instead of article content.',
    };
  }

  const wordCount = fallbackText ? fallbackText.split(/\s+/).length : 0;
  if (
    fallbackText.length < MINIMUM_EXTRACTED_CHARS ||
    wordCount < MINIMUM_EXTRACTED_WORDS
  ) {
    return {
      ok: false,
      errorType: 'insufficient_text',
      detail: `Extracted only ${wordCount} words (${fallbackText.length} characters). At least ${MINIMUM_EXTRACTED_WORDS} words and ${MINIMUM_EXTRACTED_CHARS} characters are required for analysis.`,
    };
  }

  return {
    ok: true,
    article: {
      url: parsedUrl.toString(),
      domain: parsedUrl.hostname,
      protocol: parsedUrl.protocol.replace(':', '').toUpperCase(),
      pathname: parsedUrl.pathname || '/',
      title: rawTitle || `Article from ${parsedUrl.hostname}`,
      author,
      publishedDate: publishedDate.slice(0, 32),
      description,
      body: fallbackText,
      status: 'Accessible',
      origin: 'browser_cors_fetch',
      mimeType: 'text/html',
      httpStatus: 200,
    },
  };
}

export function extractClaimsFromText(text: string): ExtractedClaim[] {
  const sentences = text
    .split(/(?<=[.!?।\u06D4\u061F])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.split(/\s+/).length >= 5);

  const selected = sentences.slice(0, 6);
  return selected.map((sentence, idx) => {
    const hasNumeric = /\d|%|\b(percent|crore|lakh|million|billion|degree|శాతం|प्रतिशत|فیصد)\b/i.test(
      sentence
    );
    const hasAttribution =
      /\b(according to|reported|released|issued|ministry|department|official|university|experts|study|survey|confirmed|announced)\b|ప్రకారం|నివేదిక|అధికారిక|अनुसार|रिपोर्ट|विभाग|مطابق|رپورٹ|محکمہ/i.test(
        sentence
      );

    const categoryCue: ExtractedClaim['categoryCue'] = hasNumeric
      ? 'Statistical / Numeric'
      : hasAttribution
      ? 'Attribution / Policy'
      : 'Declarative Statement';

    return {
      id: `CLM-${idx + 1}`,
      text: sentence,
      categoryCue,
      wordCount: sentence.split(/\s+/).length,
    };
  });
}

const SENSATIONAL_TRIGGER_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: 'Shock / Breaking Framing', regex: /\b(shocking|bombshell|breaking|explosive|exposed|unbelievable)\b/i },
  { label: 'Viral Forwarding Prompt', regex: /\b(share immediately|forward to all|viral|before it gets deleted|must watch)\b/i },
  { label: 'Unverified Secret / Miracle Cue', regex: /\b(secretly|miracle cure|guaranteed|100% proof|they don't want you to know)\b/i },
  { label: 'Urgency Deadline Pressure', regex: /\b(within 24 hours|act now|last chance|banned tonight)\b|24 घंटे|तुरंत शेयर|వెంటనే షేర్/i },
  { label: 'Excessive Punctuation Burst', regex: /!{2,}|\?{2,}|!\?/ },
];

const ATTRIBUTION_CUE_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: 'Named Institutional / Report Citation', regex: /\b(department|ministry|laboratory|surveillance|report|bulletin|survey|study|university)\b|శాఖ|నివేదిక|विभाग|रिपोर्ट|محکمہ|رپورٹ/i },
  { label: 'Attributed Attribution Phrase', regex: /\b(according to|documented|released|clarified|advised|recorded)\b|ప్రకారం|విడుదల|अनुसार|जारी|مطابق|ریکارڈ/i },
  { label: 'Quantitative Measurement Figure', regex: /\b\d+(\.\d+)?\s*(%|percent|degrees?|districts?|regions?)\b|శాతం|डिग्री|ڈگری/i },
];

export function inspectLinguisticCues(
  text: string,
  headline: string
): LinguisticCueReport {
  const combined = `${headline} ${text}`.trim();
  const prep = preprocessTextClient(combined);
  const questionBurstCount = (combined.match(/\?{2,}|!\?/g) || []).length;

  const sensationalTriggers = SENSATIONAL_TRIGGER_PATTERNS.filter((p) =>
    p.regex.test(combined)
  ).map((p) => p.label);

  const attributionMatches = ATTRIBUTION_CUE_PATTERNS.filter((p) =>
    p.regex.test(combined)
  ).map((p) => p.label);

  const structuralNotes: string[] = [];
  if (prep.exclamationCount > 0) {
    structuralNotes.push(
      `${prep.exclamationCount} exclamation mark(s) detected in combined headline and body.`
    );
  } else {
    structuralNotes.push('No exclamation punctuation detected (neutral editorial punctuation).');
  }

  if (prep.uppercaseRatio > 18) {
    structuralNotes.push(
      `Elevated Latin uppercase ratio (${prep.uppercaseRatio.toFixed(1)}%), often associated with sensational headlines.`
    );
  }

  if (attributionMatches.length > 0) {
    structuralNotes.push(
      `${attributionMatches.length} structural attribution cue category/categories identified for backend verification.`
    );
  } else {
    structuralNotes.push(
      'No explicit institutional or statistical attribution markers matched in surface text.'
    );
  }

  return {
    sensationalTriggers,
    exclamationCount: prep.exclamationCount,
    questionBurstCount,
    uppercaseRatio: prep.uppercaseRatio,
    attributionMatches,
    structuralNotes,
  };
}

export function buildArticleSummary(article: ExtractedArticleData): string {
  if (article.description && article.description.trim().length >= 30) {
    return article.description.trim();
  }
  const sentences = article.body
    .split(/(?<=[.!?।\u06D4])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return sentences.slice(0, 2).join(' ') || article.title;
}

export function buildPreparedUrlAnalysis(
  article: ExtractedArticleData,
  category: NewsCategory,
  selectedLang: NewsLanguage | 'Auto',
  translateToEnglish: boolean
): UrlAnalysisOutput {
  const combined = `${article.title}\n${article.body}`;
  const detected = detectLanguageDetails(combined);
  const effectiveLang: NewsLanguage =
    selectedLang === 'Auto' ? detected.language : selectedLang;
  const langMeta = LANGUAGE_REGISTRY[effectiveLang];
  const prep = preprocessTextClient(article.body);
  const claims = extractClaimsFromText(article.body);
  const linguisticCues = inspectLinguisticCues(article.body, article.title);
  const summary = buildArticleSummary(article);

  const hasAuthor =
    Boolean(article.author) &&
    !/^(unavailable|unknown|not specified)/i.test(article.author);
  const hasPublishDate =
    Boolean(article.publishedDate) &&
    !/^(unavailable|not specified|unspecified)/i.test(article.publishedDate);
  const hasDescription = Boolean(article.description?.trim());
  const isHttps = article.protocol === 'HTTPS';

  const completenessItems = [isHttps, hasAuthor, hasPublishDate, hasDescription, true];
  const metadataCompleteness = Math.round(
    (completenessItems.filter(Boolean).length / completenessItems.length) * 100
  );

  const preparedPayload = {
    url: article.url,
    domain: article.domain,
    extracted_title: article.title,
    extracted_author: article.author,
    published_date: article.publishedDate,
    extracted_description: article.description,
    extracted_text: article.body,
    language: selectedLang === 'Auto' ? 'auto' : langMeta.iso639_1,
    auto_detect: selectedLang === 'Auto',
    client_detected_language: effectiveLang,
    detected_script: langMeta.script,
    rtl: isRtlLanguage(effectiveLang),
    translate_to_english: translateToEnglish,
    candidate_claims: claims.map((c) => c.text),
    surface_features: {
      word_count: prep.rawWordCount,
      char_count: prep.rawCharacterCount,
      punctuation_density: computePunctuationDensity(article.body),
      sensational_triggers: linguisticCues.sensationalTriggers,
    },
  };

  const record: AnalysisRecord = {
    id: `URL-${Date.now().toString().slice(-4)}`,
    title: article.title,
    contentType: 'url',
    category,
    language: effectiveLang,
    detectedScript: langMeta.script,
    source: article.domain,
    timestamp: hasPublishDate ? article.publishedDate : new Date().toISOString(),
    classification: 'Pending ML Inference',
    confidence: null,
    sensationalismIndex: null,
    wordCount: prep.rawWordCount,
    punctuationDensity: computePunctuationDensity(article.body),
    claimCount: claims.length,
    inferenceOrigin: 'client_preprocessed',
    extractionStatus: article.status === 'Accessible' ? 'Accessible' : 'Partial',
    excerpt: article.body,
    englishTranslation: article.englishTranslation,
    importantTokens: [],
    preprocessing: prep,
    preparedFastApiPayload: preparedPayload,
    evidenceDisclaimer:
      article.origin === 'sample_demo'
        ? 'Demo / Backend Not Connected: Sample article text was extracted for inspection. No hardcoded fake/genuine/suspicious prediction was generated; connect Python FastAPI (/api/v1/analyze/url) for live ML classification and evidence cross-checking.'
        : 'Backend Not Connected: Article text and metadata were extracted cleanly and preprocessed client-side. No ML verdict or fact-check claim is fabricated without the Python FastAPI ML & evidence verification pipeline.',
  };

  return {
    record,
    article: {
      ...article,
      language: effectiveLang,
      detectedScript: langMeta.script,
      rtl: langMeta.rtl,
    },
    claims,
    linguisticCues,
    summary,
    evidenceStatus: {
      status: 'Unverified — External Evidence Pipeline Offline',
      detail:
        linguisticCues.attributionMatches.length > 0
          ? `${linguisticCues.attributionMatches.length} internal attribution cue(s) found in text, but factual verification against external fact-check & institutional knowledge bases requires the connected FastAPI backend.`
          : 'No automated fact-check verdict is claimed. Connect the Python FastAPI verification service to cross-reference extracted claims against primary evidence sources.',
    },
    sourceAudit: {
      domain: article.domain,
      isHttps,
      hasAuthor,
      hasPublishDate,
      hasDescription,
      metadataCompleteness,
    },
  };
}
