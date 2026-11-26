export type ContentType =
  | 'url'
  | 'video'
  | 'image'
  | 'screen_recording'
  | 'text';

export type ClassificationLabel =
  | 'Fake Pattern'
  | 'Genuine Pattern'
  | 'Suspicious Pattern'
  | 'Pending ML Inference'
  | 'FAKE'
  | 'GENUINE'
  | 'SUSPICIOUS'
  | 'INSUFFICIENT EVIDENCE';

export type NewsCategory =
  | 'Politics'
  | 'Health'
  | 'Finance'
  | 'Science & Tech'
  | 'Climate'
  | 'Entertainment';

export const SUPPORTED_LANGUAGES = [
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

export type NewsLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export type LanguageSelection = NewsLanguage | 'Auto';

export type InferenceOrigin =
  | 'sample_reference'
  | 'gemini_live'
  | 'fastapi_live'
  | 'client_preprocessed';

export type DatasetScope = 'all' | 'live' | 'sample';

export type AiClassificationLabel =
  | 'FAKE'
  | 'GENUINE'
  | 'SUSPICIOUS'
  | 'INSUFFICIENT EVIDENCE'
  | 'Likely Genuine'
  | 'Likely Misleading'
  | 'Likely Fake'
  | 'Inconclusive';

export interface AiExtractedClaim {
  claim: string;
  claimType: string;
  verificationStatus: string;
}

export interface AiRiskIndicator {
  indicator: string;
  severity: 'low' | 'medium' | 'high';
  rationale: string;
}

export interface AiTextAnalysisDetails {
  assessmentLabel: AiClassificationLabel;
  confidence?: number | null;
  explanation: string;
  supportingEvidence: string[];
  extractedClaims: AiExtractedClaim[];
  namedEntities: string[];
  datesFound: string[];
  numbersFound: string[];
  suspiciousPhrases: string[];
  riskIndicators: AiRiskIndicator[];
  normalizedText: string;
  factCheckBoundary: string;
  aiModel: string;
  analyzedAt: string;
  publisher?: string;
  author?: string;
  publishedDate?: string;
  articleDescription?: string;
}

export interface LanguageMetadata {
  name: NewsLanguage;
  nativeName: string;
  iso639_1: string;
  ocrCode: string;
  asrCode: string;
  script: string;
  rtl: boolean;
}

export interface LanguageDetectionResult {
  language: NewsLanguage;
  script: string;
  isoCode: string;
  confidence: number; // 0 to 100 script/lexical confidence
  rtl: boolean;
  method: 'unicode_script' | 'lexical_disambiguation' | 'default_fallback';
}

export interface TokenWeight {
  token: string;
  weight: number; // positive leans fake-pattern, negative leans genuine-pattern
  frequency: number;
}

export interface TimestampedSegment {
  timestamp: string;
  seconds: number;
  language?: NewsLanguage;
  ocrText?: string;
  speechText?: string;
  englishTranslation?: string;
  keyframeUrl?: string;
  segmentLabel: ClassificationLabel;
  confidence: number | null;
  notes: string;
}

export interface PreprocessingSummary {
  rawCharacterCount: number;
  normalizedCharacterCount?: number;
  rawWordCount: number;
  cleanedWordCount: number;
  sentenceCount: number;
  stopwordsRemoved: number;
  lexicalDiversity: number;
  exclamationCount: number;
  uppercaseRatio: number;
  normalizedTokens: string[];
  normalizedText?: string;
  preprocessingStatus?: string;
}

export interface AnalysisRecord {
  id: string;
  ownerId?: string;
  title: string;
  contentType: ContentType;
  category: NewsCategory;
  language: NewsLanguage;
  detectedScript?: string;
  source?: string;
  sourceUrl?: string;
  timestamp?: string;
  classification: ClassificationLabel;
  assessmentLabel?: AiClassificationLabel;
  confidence: number | null; // null when awaiting ML model inference
  sensationalismIndex: number | null;
  wordCount: number;
  punctuationDensity: number;
  claimCount: number;
  inferenceOrigin: InferenceOrigin;
  excerpt: string;
  englishTranslation?: string;
  importantTokens: TokenWeight[];
  preprocessing?: PreprocessingSummary;
  timestamps?: TimestampedSegment[];
  extractionStatus?: 'Accessible' | 'Partial' | 'Blocked' | 'Extracted';
  evidenceDisclaimer: string;
  aiAnalysis?: AiTextAnalysisDetails;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  storageOrigin?: 'firestore' | 'local_fallback' | 'session_only';
  preparedFastApiPayload?: Record<string, unknown>;
}

export interface ModelBenchmark {
  id: string;
  modelName: string;
  modality: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  rocAuc: number;
  inferenceLatencyMs: number;
  confusionMatrix: {
    truePositive: number;
    falsePositive: number;
    falseNegative: number;
    trueNegative: number;
  };
}

export interface DescriptiveStatsResult {
  count: number;
  mean: number;
  median: number;
  mode: number[];
  sampleVariance: number;
  populationVariance: number;
  stdDev: number;
  min: number;
  max: number;
  range: number;
  q1: number;
  q3: number;
  iqr: number;
  skewness: number;
  lowerWhisker: number;
  upperWhisker: number;
  outliers: number[];
}

export interface HistogramBin {
  label: string;
  start: number;
  end: number;
  count: number;
  percentage: number;
}

export interface FastApiConnectionState {
  baseUrl: string;
  connected: boolean;
  lastChecked: string | null;
  statusMessage: string;
  backendMode?: 'express_gemini' | 'external_fastapi';
  geminiConfigured?: boolean;
  geminiConnected?: boolean;
  geminiModel?: string;
  firestoreConfigured?: boolean;
  firestoreReachable?: boolean;
}

export type PageId =
  | 'dashboard'
  | 'url-analyzer'
  | 'video-analyzer'
  | 'image-analyzer'
  | 'screen-recording-analyzer'
  | 'text-analyzer'
  | 'statistical-analysis'
  | 'pattern-analysis'
  | 'model-performance'
  | 'reports';

export function isFakeClassification(label?: string | null): boolean {
  if (!label) return false;
  const upper = label.trim().toUpperCase();
  return upper === 'FAKE' || upper === 'FAKE PATTERN' || upper === 'LIKELY FAKE';
}

export function isSuspiciousClassification(label?: string | null): boolean {
  if (!label) return false;
  const upper = label.trim().toUpperCase();
  return upper === 'SUSPICIOUS' || upper === 'SUSPICIOUS PATTERN' || upper === 'LIKELY MISLEADING';
}

export function isPendingClassification(label?: string | null): boolean {
  if (!label) return false;
  const upper = label.trim().toUpperCase();
  return (
    upper === 'INSUFFICIENT EVIDENCE' ||
    upper === 'PENDING ML INFERENCE' ||
    upper === 'INCONCLUSIVE' ||
    upper.includes('INSUFFICIENT')
  );
}

export function isGenuineClassification(label?: string | null): boolean {
  if (!label) return false;
  const upper = label.trim().toUpperCase();
  return (
    (upper === 'GENUINE' || upper === 'GENUINE PATTERN' || upper === 'LIKELY GENUINE') &&
    !isFakeClassification(label) &&
    !isSuspiciousClassification(label) &&
    !isPendingClassification(label)
  );
}

export function normalizeVerdictLabel(
  label?: string | null
): 'FAKE' | 'GENUINE' | 'SUSPICIOUS' | 'INSUFFICIENT EVIDENCE' {
  if (!label) return 'INSUFFICIENT EVIDENCE';
  if (isFakeClassification(label)) return 'FAKE';
  if (isSuspiciousClassification(label)) return 'SUSPICIOUS';
  if (isGenuineClassification(label)) return 'GENUINE';
  return 'INSUFFICIENT EVIDENCE';
}
