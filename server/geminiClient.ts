import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const GEMINI_MODEL = 'gemini-3.1-flash-lite';

export class GeminiServiceError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = 'GEMINI_ERROR') {
    super(message);
    this.name = 'GeminiServiceError';
    this.status = status;
    this.code = code;
  }
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim().length > 0 && key !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim() || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured in the server environment. Configure it in AI Studio Settings > Secrets.',
      503,
      'GEMINI_KEY_MISSING'
    );
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiError(error: unknown): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (lower.includes('abort') || lower.includes('timeout')) {
    return new GeminiServiceError(
      `Gemini API request timed out: ${message}`,
      504,
      'GEMINI_TIMEOUT'
    );
  }
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('api key expired')) {
    return new GeminiServiceError(
      'Gemini API rejected the configured key (API_KEY_INVALID). Check your key in AI Studio Settings > Secrets.',
      400,
      'API_KEY_INVALID'
    );
  }
  if (lower.includes('invalid_argument') || lower.includes('"code":400') || lower.includes('status 400')) {
    return new GeminiServiceError(
      `Gemini API rejected the request payload (400): ${message}`,
      400,
      'GEMINI_INVALID_REQUEST'
    );
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return new GeminiServiceError(
      'Gemini API returned PERMISSION_DENIED (403). Verify your API key permissions in Settings > Secrets.',
      403,
      'PERMISSION_DENIED'
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return new GeminiServiceError(
      'Gemini API quota limit reached (RESOURCE_EXHAUSTED). Please retry shortly or verify billing tier in Settings > Secrets.',
      429,
      'RESOURCE_EXHAUSTED'
    );
  }
  if (lower.includes('unavailable') || lower.includes('high demand') || lower.includes('"code":503') || lower.includes(' 503')) {
    return new GeminiServiceError(
      'Gemini model is temporarily experiencing high demand (503 UNAVAILABLE). Retrying with fallback model.',
      503,
      'MODEL_UNAVAILABLE'
    );
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return new GeminiServiceError(
      `Requested Gemini model (${GEMINI_MODEL}) was not found or is unavailable.`,
      404,
      'MODEL_NOT_FOUND'
    );
  }
  return new GeminiServiceError(message || 'Upstream Gemini API error.', 502, 'GEMINI_UPSTREAM_ERROR');
}

function parseGeminiJsonSafe(rawText: string, contextLabel: string): Record<string, unknown> {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned || '{}') as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        // fall through to structured error
      }
    }
    throw new GeminiServiceError(
      `Gemini returned malformed JSON during ${contextLabel}.`,
      502,
      'INVALID_GEMINI_JSON'
    );
  }
}

async function withRetry<T>(operation: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const mapped = mapGeminiError(err);
      const retryable = mapped.status === 429 || mapped.status === 502 || mapped.status === 503 || mapped.status === 504;
      if (!retryable || attempt === maxRetries) {
        throw mapped;
      }
      const jitterMs = Math.floor(Math.random() * 200);
      const delayMs = 700 * Math.pow(2, attempt) + jitterMs;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw mapGeminiError(lastError);
}

const GEMINI_FALLBACK_MODEL = 'gemini-4-hydrogen';
const PRIMARY_COOLDOWN_MS = 20_000;
let primaryCooldownUntil = 0;

function shouldSkipPrimary(): boolean {
  return Date.now() < primaryCooldownUntil;
}

function recordPrimaryFailure(err: unknown): void {
  const mapped = mapGeminiError(err);
  // Only temporarily skip primary if model ID returns 404 (not found); retry primary after transient spikes
  if (mapped.status === 404) {
    primaryCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
  }
}

async function generateWithModelFallback<T>(
  runner: (model: string, timeoutMs: number) => Promise<T>,
  primaryTimeoutMs: number,
  fallbackTimeoutMs: number,
  fallbackRetries = 1
): Promise<{ response: T; usedModel: string }> {
  let primaryWas404 = false;
  if (!shouldSkipPrimary()) {
    try {
      const response = await withRetry(
        () => runner(GEMINI_MODEL, primaryTimeoutMs),
        1
      );
      return { response, usedModel: GEMINI_MODEL };
    } catch (err) {
      const mapped = mapGeminiError(err);
      if (mapped.code === 'API_KEY_INVALID' || mapped.status === 403 || mapped.status === 400) {
        throw mapped;
      }
      primaryWas404 = mapped.status === 404;
      console.warn(`[geminiClient] Primary model (${GEMINI_MODEL}) failed (${mapped.code}/${mapped.status}): falling back to ${GEMINI_FALLBACK_MODEL}.`);
      recordPrimaryFailure(mapped);
    }
  }

  try {
    const response = await withRetry(
      () => runner(GEMINI_FALLBACK_MODEL, fallbackTimeoutMs),
      fallbackRetries
    );
    return { response, usedModel: GEMINI_FALLBACK_MODEL };
  } catch (fallbackErr) {
    const mappedFallback = mapGeminiError(fallbackErr);
    if (mappedFallback.code === 'API_KEY_INVALID' || mappedFallback.status === 403) {
      throw mappedFallback;
    }
    if (!primaryWas404) {
      try {
        const rescueResponse = await runner(GEMINI_MODEL, Math.max(primaryTimeoutMs, 20000));
        primaryCooldownUntil = 0;
        return { response: rescueResponse, usedModel: GEMINI_MODEL };
      } catch {
        // throw fallback error if rescue also fails
      }
    }
    throw mappedFallback;
  }
}

function normalizeConfidencePercent(rawValue: unknown, fallback = 65): number {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) {
    return fallback;
  }
  const scaled = num > 0 && num <= 1 ? num * 100 : num;
  return Number(Math.max(0, Math.min(100, scaled)).toFixed(1));
}

function normalizeSensationalismPercent(rawValue: unknown, fallback = 30): number {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < 0) {
    return fallback;
  }
  const scaled = num > 0 && num < 1 ? num * 100 : num;
  return Number(Math.max(0, Math.min(100, scaled)).toFixed(1));
}

export async function probeGeminiConnection(): Promise<{
  connected: boolean;
  model: string;
  latencyMs: number;
  message: string;
}> {
  const startedAt = Date.now();
  if (!isGeminiConfigured()) {
    return {
      connected: false,
      model: GEMINI_MODEL,
      latencyMs: Date.now() - startedAt,
      message: 'GEMINI_API_KEY is not set in server environment.',
    };
  }

  const ai = getGeminiClient();
  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: 'Reply with one word: OK.',
      config: {
        abortSignal: AbortSignal.timeout(12000),
      },
    });
    const text = (response.text || '').trim();
    return {
      connected: Boolean(text),
      model: GEMINI_MODEL,
      latencyMs: Date.now() - startedAt,
      message: text
        ? `Verified live Gemini response from ${GEMINI_MODEL} (${text.slice(0, 32)}).`
        : 'Gemini responded with an empty payload.',
    };
    } catch (primaryErr) {
    try {
      const fallbackRes = await ai.models.generateContent({
        model: GEMINI_FALLBACK_MODEL,
        contents: 'Reply with one word: OK.',
        config: {
          abortSignal: AbortSignal.timeout(10000),
        },
      });
      const text = (fallbackRes.text || '').trim();
      if (text) {
        recordPrimaryFailure(primaryErr);
        return {
          connected: true,
          model: GEMINI_FALLBACK_MODEL,
          latencyMs: Date.now() - startedAt,
          message: `Verified live Gemini response from ${GEMINI_FALLBACK_MODEL}.`,
        };
      }
    } catch {
      // fall through to primary error
    }
    const mapped = mapGeminiError(primaryErr);
    return {
      connected: false,
      model: GEMINI_MODEL,
      latencyMs: Date.now() - startedAt,
      message: mapped.message,
    };
  }
}

export interface TranslationResult {
  translatedText: string;
  sourceLanguage: string;
  targetLanguage: string;
  model: string;
  engine: string;
  notes?: string;
}

export async function translateTextWithGemini(input: {
  text: string;
  sourceLanguage?: string;
  targetLanguage?: string;
}): Promise<TranslationResult> {
  const cleanText = (input.text || '').trim();
  if (!cleanText) {
    throw new GeminiServiceError('Text to translate cannot be empty.', 400, 'EMPTY_TEXT');
  }

  const boundedText = cleanText.slice(0, 15000);
  const sourceLang = (input.sourceLanguage || 'auto-detected').trim();
  const targetLang = (input.targetLanguage || 'English').trim();

  const ai = getGeminiClient();

  const runTranslate = async (model: string, timeoutMs: number) => {
    const useThinkingLow = model === 'gemini-4-hydrogen';
    return ai.models.generateContent({
      model,
      contents: [
        `Translate the following news or social-media excerpt accurately from ${sourceLang} into ${targetLang}.`,
        'Preserve named entities, numbers, claims, sensational tone, and punctuation faithfully without adding commentary.',
        '',
        'TEXT:',
        boundedText,
      ].join('\n'),
      config: {
        systemInstruction:
          'You are a precise multilingual news translator supporting English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu. Return only structured JSON.',
        responseMimeType: 'application/json',
        abortSignal: AbortSignal.timeout(timeoutMs),
        ...(useThinkingLow
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            translatedText: {
              type: Type.STRING,
              description: 'Accurate translation in the requested target language.',
            },
            detectedSourceLanguage: {
              type: Type.STRING,
              description: 'Detected source language name.',
            },
            notes: {
              type: Type.STRING,
              description: 'Optional brief note on idioms or script nuances.',
            },
          },
          required: ['translatedText', 'detectedSourceLanguage'],
        },
      },
    });
  };

  const { response, usedModel } = await generateWithModelFallback(
    runTranslate,
    20000,
    25000
  );

  const parsed = parseGeminiJsonSafe(response.text || '{}', 'translation') as {
    translatedText?: string;
    detectedSourceLanguage?: string;
    notes?: string;
  };

  if (!parsed.translatedText || !parsed.translatedText.trim()) {
    throw new GeminiServiceError(
      'Gemini translation response was empty.',
      502,
      'EMPTY_TRANSLATION'
    );
  }

  return {
    translatedText: parsed.translatedText.trim(),
    sourceLanguage: parsed.detectedSourceLanguage || sourceLang,
    targetLanguage: targetLang,
    model: usedModel,
    engine: `Gemini API (${usedModel})`,
    notes: parsed.notes,
  };
}

export type AiAssessmentLabel =
  | 'FAKE'
  | 'GENUINE'
  | 'SUSPICIOUS'
  | 'INSUFFICIENT EVIDENCE'
  | 'Likely Genuine'
  | 'Likely Misleading'
  | 'Likely Fake'
  | 'Inconclusive';

export function normalizeAssessmentToVerdict(
  raw: unknown
): 'FAKE' | 'GENUINE' | 'SUSPICIOUS' | 'INSUFFICIENT EVIDENCE' {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'FAKE' || upper === 'LIKELY FAKE' || upper.includes('FAKE')) return 'FAKE';
  if (upper === 'SUSPICIOUS' || upper === 'LIKELY MISLEADING' || upper.includes('MISLEADING') || upper.includes('SUSPICIOUS')) return 'SUSPICIOUS';
  if (upper === 'INSUFFICIENT EVIDENCE' || upper === 'INCONCLUSIVE' || upper.includes('INSUFFICIENT') || upper.includes('INCONCLUSIVE')) return 'INSUFFICIENT EVIDENCE';
  if (upper === 'GENUINE' || upper === 'LIKELY GENUINE' || upper.includes('GENUINE')) return 'GENUINE';
  // Rule 4: Never automatically label an article GENUINE when verification fails!
  return 'INSUFFICIENT EVIDENCE';
}

export interface StructuredContentAnalysisResult {
  assessmentLabel: AiAssessmentLabel;
  confidence: number;
  sensationalismScore: number;
  detectedLanguage: string;
  suggestedCategory: 'Politics' | 'Health' | 'Finance' | 'Science & Tech' | 'Climate' | 'Entertainment';
  headlineSummary: string;
  explanation: string;
  supportingEvidence: string[];
  extractedClaims: Array<{
    claim: string;
    claimType: string;
    verificationStatus: string;
  }>;
  namedEntities: string[];
  datesFound: string[];
  numbersFound: string[];
  suspiciousPhrases: string[];
  riskIndicators: Array<{
    indicator: string;
    severity: 'low' | 'medium' | 'high';
    rationale: string;
  }>;
  importantTokens: Array<{
    token: string;
    weight: number;
    frequency: number;
  }>;
  englishTranslation?: string;
  factCheckBoundary: string;
  isFactCheck?: boolean;
  factCheckSummary?: string;
  debunkedClaim?: string;
  model: string;
  modelVersion: string;
  modelTrainedStatus: 'instruction_tuned_zero_shot';
  confidenceType: 'llm_self_reported_score';
  analyzedAt: string;
}

const ALLOWED_ASSESSMENT_LABELS = new Set<AiAssessmentLabel>([
  'FAKE',
  'GENUINE',
  'SUSPICIOUS',
  'INSUFFICIENT EVIDENCE',
  'Likely Genuine',
  'Likely Misleading',
  'Likely Fake',
  'Inconclusive',
]);

const ALLOWED_CATEGORIES = new Set([
  'Politics',
  'Health',
  'Finance',
  'Science & Tech',
  'Climate',
  'Entertainment',
]);

export async function analyzeContentWithGemini(input: {
  mode: 'text' | 'url';
  text: string;
  title?: string;
  sourceUrl?: string;
  publisher?: string;
  author?: string;
  publishedDate?: string;
  detectedLanguage: string;
  detectedScript: string;
  translateToEnglish: boolean;
  preferredCategory?: string;
}): Promise<StructuredContentAnalysisResult> {
  const cleanText = (input.text || '').trim();
  if (!cleanText) {
    throw new GeminiServiceError('Content for analysis cannot be empty.', 400, 'EMPTY_TEXT');
  }

  const boundedText = cleanText.slice(0, 12000);
  const ai = getGeminiClient();

  const contextBlock = [
    `Modality: ${input.mode === 'url' ? 'Public News Article URL' : 'Multilingual Text Submission'}`,
    input.sourceUrl ? `Source URL: ${input.sourceUrl}` : '',
    input.publisher ? `Publisher / Domain: ${input.publisher}` : '',
    input.author ? `Author Metadata: ${input.author}` : '',
    input.publishedDate ? `Publication Date Metadata: ${input.publishedDate}` : '',
    input.title ? `Title / Headline: ${input.title}` : '',
    `Detected Language & Script: ${input.detectedLanguage} (${input.detectedScript})`,
    `English Translation Requested: ${input.translateToEnglish ? 'YES' : 'NO'}`,
    '',
    'ORIGINAL CONTENT (preserve original Unicode script in quotes/phrases):',
    boundedText,
  ]
    .filter(Boolean)
    .join('\n');

  const runAnalysis = async (model: string, timeoutMs: number) => {
    const useThinkingLow = model === 'gemini-4-hydrogen';
    return ai.models.generateContent({
      model,
      contents: contextBlock,
      config: {
        systemInstruction: [
          'You are an authoritative misinformation analyst and fact-checking AI evaluating news text, web articles, and claims across English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu.',
          'MANDATORY VERIFICATION & CLASSIFICATION REQUIREMENTS:',
          '1. CLASSIFY overallClassification STRICTLY AS ONE OF: "FAKE", "GENUINE", "SUSPICIOUS", or "INSUFFICIENT EVIDENCE".',
          '2. ANALYZE ACTUAL CONTENT & CORE FACTUAL CLAIMS: Do not judge merely by headline, URL, or domain. Read the full body text and extract the main factual claims (events, policy announcements, health/medical advice, currency/banking notices, scientific claims, financial schemes, quotes).',
          '3. VERIFY CLAIMS USING RELIABLE INDEPENDENT SOURCES & KNOWLEDGE BASE: Cross-examine each claim against verified facts, scientific consensus, official institutional gazettes, and public record.',
          '   - FAKE: The text asserts or promotes fabricated events, medical hoaxes (e.g. miracle cures), financial scams (e.g. free government laptops or money schemes), conspiracy theories, or known debunked hoaxes as fact.',
          '   - SUSPICIOUS: The text makes dramatic, urgent, or unverified claims lacking credible institutional attribution, verifiable primary sources, or named authorities.',
          '   - GENUINE: The text is authentic, verified factual reporting or credible institutional communication with no deceptive, fabricated, or unverified factual claims.',
          '   - INSUFFICIENT EVIDENCE: The text is too brief, fragmented, or ambiguous to evaluate factual veracity.',
          '4. RULE OF EPISTEMIC HONESTY: NEVER automatically label an article "GENUINE" when verification fails or when evidence is ambiguous/unverified. If verification cannot confirm the claims, classify as "SUSPICIOUS" or "INSUFFICIENT EVIDENCE", NEVER "GENUINE".',
          '5. FACT-CHECK / DEBUNKING ARTICLE DISTINCTION: Distinguish genuine fact-checking articles (from organizations like Snopes, AltNews, PIB Fact Check, PolitiFact, AP Fact Check, Reuters Fact Check) from the viral falsehoods they investigate.',
          '   - If the article is a legitimate fact-check report that investigates and DEBUNKS an underlying false claim: set isFactCheck=true, summarize the debunked false claim in debunkedClaim and factCheckSummary, and state clearly in explanation that the article itself is a genuine fact-check debunking a FALSE claim.',
          '   - If the input is the viral fake claim itself (or an article promoting the falsehood), classify as "FAKE".',
          '6. CONFIDENCE & EVIDENCE INTEGRITY: Output an honest, non-fabricated confidenceScore (0-100) reflecting factual certainty, and list concrete supporting evidence points and risk indicators.',
        ].join('\n'),
        responseMimeType: 'application/json',
        abortSignal: AbortSignal.timeout(timeoutMs),
        ...(useThinkingLow
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallClassification: {
              type: Type.STRING,
              enum: ['FAKE', 'GENUINE', 'SUSPICIOUS', 'INSUFFICIENT EVIDENCE'],
              description: 'Strict classification: FAKE, GENUINE, SUSPICIOUS, or INSUFFICIENT EVIDENCE.',
            },
            isFactCheck: {
              type: Type.BOOLEAN,
              description: 'True if the article is an independent fact-check report debunking or verifying a viral claim.',
            },
            factCheckSummary: {
              type: Type.STRING,
              description: 'If isFactCheck is true, describe the claim being checked and its debunked verdict; otherwise empty string.',
            },
            debunkedClaim: {
              type: Type.STRING,
              description: 'The specific false or misleading claim investigated if this is a fact-check article, else empty string.',
            },
            confidenceScore: {
              type: Type.NUMBER,
              description: 'AI assessment confidence percentage from 0 to 100.',
            },
            sensationalismScore: {
              type: Type.NUMBER,
              description: 'Linguistic sensationalism / urgency score from 0 to 100.',
            },
            detectedLanguage: {
              type: Type.STRING,
              description: 'Detected primary language name among the 11 supported languages.',
            },
            suggestedCategory: {
              type: Type.STRING,
              enum: ['Politics', 'Health', 'Finance', 'Science & Tech', 'Climate', 'Entertainment'],
            },
            headlineSummary: {
              type: Type.STRING,
              description: 'Concise factual summary title for the analyzed text or article.',
            },
            explanation: {
              type: Type.STRING,
              description: 'Balanced explanation citing specific textual evidence, sourcing quality, and missing verification.',
            },
            supportingEvidence: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Concrete observations from the text supporting the assessment.',
            },
            extractedClaims: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  claim: { type: Type.STRING },
                  claimType: {
                    type: Type.STRING,
                    description: 'e.g., Statistical / Numeric, Policy / Official Action, Causal / Health, Financial / Incentive, Event Report',
                  },
                  verificationStatus: {
                    type: Type.STRING,
                    description: 'Distinguish what the text cites vs what requires independent external verification.',
                  },
                },
                required: ['claim', 'claimType', 'verificationStatus'],
              },
            },
            namedEntities: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'People, organizations, government bodies, or places extracted from the text.',
            },
            datesFound: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            numbersFound: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            suspiciousPhrases: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Verbatim manipulative, urgent, or unverified phrases if present.',
            },
            riskIndicators: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  indicator: { type: Type.STRING },
                  severity: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
                  rationale: { type: Type.STRING },
                },
                required: ['indicator', 'severity', 'rationale'],
              },
            },
            importantTokens: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  token: { type: Type.STRING },
                  weight: {
                    type: Type.NUMBER,
                    description: 'Positive (up to +0.5) signals risk cue, negative (down to -0.5) signals neutral/attributed reporting.',
                  },
                  frequency: { type: Type.INTEGER },
                },
                required: ['token', 'weight', 'frequency'],
              },
            },
            englishTranslation: {
              type: Type.STRING,
              description: 'English translation when requested and input is non-English; otherwise empty string.',
            },
            factCheckBoundary: {
              type: Type.STRING,
              description: 'Clear distinction explaining this is an AI textual & plausibility assessment rather than an independent real-time fact-check verdict.',
            },
          },
          required: [
            'overallClassification',
            'isFactCheck',
            'factCheckSummary',
            'debunkedClaim',
            'confidenceScore',
            'sensationalismScore',
            'detectedLanguage',
            'suggestedCategory',
            'headlineSummary',
            'explanation',
            'supportingEvidence',
            'extractedClaims',
            'namedEntities',
            'datesFound',
            'numbersFound',
            'suspiciousPhrases',
            'riskIndicators',
            'importantTokens',
            'englishTranslation',
            'factCheckBoundary',
          ],
        },
      },
    });
  };

  const { response, usedModel } = await generateWithModelFallback(
    runAnalysis,
    30000,
    35000
  );

  const parsed = parseGeminiJsonSafe(response.text || '{}', 'misinformation analysis');

  const assessmentLabel: AiAssessmentLabel = normalizeAssessmentToVerdict(parsed.overallClassification);

  const confidence = normalizeConfidencePercent(parsed.confidenceScore, 65);
  const sensationalismScore = normalizeSensationalismPercent(parsed.sensationalismScore, 30);

  const rawCat = String(input.preferredCategory || parsed.suggestedCategory || 'Politics');
  const suggestedCategory = (ALLOWED_CATEGORIES.has(rawCat)
    ? rawCat
    : 'Politics') as StructuredContentAnalysisResult['suggestedCategory'];

  const extractedClaims = Array.isArray(parsed.extractedClaims)
    ? parsed.extractedClaims
        .slice(0, 12)
        .map((c) => {
          const item = (c || {}) as Record<string, unknown>;
          return {
            claim: String(item.claim || '').trim(),
            claimType: String(item.claimType || 'Declarative Claim').trim(),
            verificationStatus: String(
              item.verificationStatus || 'Requires independent primary-source verification'
            ).trim(),
          };
        })
        .filter((c) => c.claim.length > 0)
    : [];

  const riskIndicators = Array.isArray(parsed.riskIndicators)
    ? parsed.riskIndicators
        .slice(0, 10)
        .map((r) => {
          const item = (r || {}) as Record<string, unknown>;
          const sev = String(item.severity || 'low').toLowerCase();
          return {
            indicator: String(item.indicator || '').trim(),
            severity: (sev === 'high' || sev === 'medium' ? sev : 'low') as
              | 'low'
              | 'medium'
              | 'high',
            rationale: String(item.rationale || '').trim(),
          };
        })
        .filter((r) => r.indicator.length > 0)
    : [];

  const importantTokens = Array.isArray(parsed.importantTokens)
    ? parsed.importantTokens
        .slice(0, 12)
        .map((t) => {
          const item = (t || {}) as Record<string, unknown>;
          return {
            token: String(item.token || '').trim(),
            weight: Math.max(-1, Math.min(1, Number(item.weight) || 0)),
            frequency: Math.max(1, Math.round(Number(item.frequency) || 1)),
          };
        })
        .filter((t) => t.token.length > 0)
    : [];

  const translationStr =
    input.translateToEnglish &&
    input.detectedLanguage !== 'English' &&
    typeof parsed.englishTranslation === 'string' &&
    parsed.englishTranslation.trim()
      ? parsed.englishTranslation.trim()
      : undefined;

  return {
    assessmentLabel,
    confidence: Number(confidence.toFixed(1)),
    sensationalismScore: Number(sensationalismScore.toFixed(1)),
    detectedLanguage: String(parsed.detectedLanguage || input.detectedLanguage),
    suggestedCategory,
    headlineSummary:
      String(parsed.headlineSummary || input.title || boundedText.slice(0, 80)).trim(),
    explanation: String(
      parsed.explanation ||
        'AI assessment completed based on internal linguistic and attribution cues.'
    ).trim(),
    supportingEvidence: Array.isArray(parsed.supportingEvidence)
      ? parsed.supportingEvidence.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
      : [],
    extractedClaims,
    namedEntities: Array.isArray(parsed.namedEntities)
      ? parsed.namedEntities.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    datesFound: Array.isArray(parsed.datesFound)
      ? parsed.datesFound.map((s) => String(s).trim()).filter(Boolean).slice(0, 15)
      : [],
    numbersFound: Array.isArray(parsed.numbersFound)
      ? parsed.numbersFound.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    suspiciousPhrases: Array.isArray(parsed.suspiciousPhrases)
      ? parsed.suspiciousPhrases.map((s) => String(s).trim()).filter(Boolean).slice(0, 15)
      : [],
    riskIndicators,
    importantTokens,
    englishTranslation: translationStr,
    factCheckBoundary: String(
      parsed.factCheckBoundary ||
        'AI-generated linguistic and claim assessment only; this is not an independent primary-source fact-check verification.'
    ).trim(),
    isFactCheck: Boolean(parsed.isFactCheck),
    factCheckSummary:
      typeof parsed.factCheckSummary === 'string' && parsed.factCheckSummary.trim()
        ? parsed.factCheckSummary.trim()
        : undefined,
    debunkedClaim:
      typeof parsed.debunkedClaim === 'string' && parsed.debunkedClaim.trim()
        ? parsed.debunkedClaim.trim()
        : undefined,
    model: usedModel,
    modelVersion: 'v1beta',
    modelTrainedStatus: 'instruction_tuned_zero_shot',
    confidenceType: 'llm_self_reported_score',
    analyzedAt: new Date().toISOString(),
  };
}

export interface ImageAnalysisResult extends StructuredContentAnalysisResult {
  extractedHeadline: string;
  extractedCaption: string;
  extractedText: string;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export async function analyzeImageWithGemini(input: {
  imageBase64: string;
  mimeType: string;
  filename?: string;
  detectedLanguage?: string;
  translateToEnglish: boolean;
  preferredCategory?: string;
  additionalText?: string;
}): Promise<ImageAnalysisResult> {
  const cleanB64 = (input.imageBase64 || '').replace(/\s+/g, '');
  if (!cleanB64) {
    throw new GeminiServiceError('Uploaded image payload is empty.', 400, 'EMPTY_IMAGE');
  }

  const normalizedMime = (input.mimeType || 'image/jpeg').toLowerCase();
  const safeMime = ALLOWED_IMAGE_MIMES.has(normalizedMime)
    ? normalizedMime === 'image/jpg'
      ? 'image/jpeg'
      : normalizedMime
    : 'image/jpeg';

  const ai = getGeminiClient();
  const promptText = [
    'Task: Perform high-accuracy multilingual OCR text extraction and misinformation pattern analysis on this uploaded news image / social-media screenshot.',
    input.filename ? `Filename: ${input.filename}` : '',
    input.detectedLanguage && input.detectedLanguage !== 'Auto'
      ? `User Language Hint: ${input.detectedLanguage}`
      : 'Language Detection: Auto-detect among English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu.',
    `English Translation Requested: ${input.translateToEnglish ? 'YES' : 'NO'}`,
    input.additionalText?.trim()
      ? `User-provided / edited notes accompanying the image:\n${input.additionalText.trim().slice(0, 3000)}`
      : '',
    'CRITICAL RULES:',
    '1. Transcribe all readable text visible inside the image verbatim in its original Unicode script into extractedHeadline, extractedCaption, and extractedText (full combined visible text). Do NOT invent text if none is visible; set hasReadableText=false if no text is visible.',
    '2. Preserve all Indic / Urdu Unicode characters cleanly without transliterating them away.',
    '3. Classify overallClassification strictly as one of: "FAKE", "GENUINE", "SUSPICIOUS", or "INSUFFICIENT EVIDENCE".',
    '4. VERIFICATION & EPISTEMIC HONESTY: Analyze the factual claims in the visible text. Classify as FAKE for medical/financial hoaxes, fabricated quotes, or debunked rumors. Classify as SUSPICIOUS for unverified extraordinary claims. NEVER default to GENUINE when verification fails.',
    '5. If English Translation Requested is YES and extracted text is non-English, provide an accurate englishTranslation; otherwise leave englishTranslation empty.',
  ]
    .filter(Boolean)
    .join('\n');

  const runVision = async (model: string, timeoutMs: number) => {
    const useThinkingLow = model === 'gemini-4-hydrogen';
    return ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            { text: promptText },
            {
              inlineData: {
                mimeType: safeMime,
                data: cleanB64,
              },
            },
          ],
        },
      ],
      config: {
        systemInstruction:
          'You are a multilingual visual-OCR and misinformation analyst supporting English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu. Return only structured JSON.',
        responseMimeType: 'application/json',
        abortSignal: AbortSignal.timeout(timeoutMs),
        ...(useThinkingLow
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            hasReadableText: { type: Type.BOOLEAN },
            extractedHeadline: { type: Type.STRING },
            extractedCaption: { type: Type.STRING },
            extractedText: { type: Type.STRING },
            overallClassification: {
              type: Type.STRING,
              enum: ['FAKE', 'GENUINE', 'SUSPICIOUS', 'INSUFFICIENT EVIDENCE'],
            },
            isFactCheck: { type: Type.BOOLEAN },
            factCheckSummary: { type: Type.STRING },
            debunkedClaim: { type: Type.STRING },
            confidenceScore: { type: Type.NUMBER },
            sensationalismScore: { type: Type.NUMBER },
            detectedLanguage: { type: Type.STRING },
            suggestedCategory: {
              type: Type.STRING,
              enum: ['Politics', 'Health', 'Finance', 'Science & Tech', 'Climate', 'Entertainment'],
            },
            headlineSummary: { type: Type.STRING },
            explanation: { type: Type.STRING },
            supportingEvidence: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            extractedClaims: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  claim: { type: Type.STRING },
                  claimType: { type: Type.STRING },
                  verificationStatus: { type: Type.STRING },
                },
                required: ['claim', 'claimType', 'verificationStatus'],
              },
            },
            namedEntities: { type: Type.ARRAY, items: { type: Type.STRING } },
            datesFound: { type: Type.ARRAY, items: { type: Type.STRING } },
            numbersFound: { type: Type.ARRAY, items: { type: Type.STRING } },
            suspiciousPhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
            riskIndicators: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  indicator: { type: Type.STRING },
                  severity: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
                  rationale: { type: Type.STRING },
                },
                required: ['indicator', 'severity', 'rationale'],
              },
            },
            importantTokens: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  token: { type: Type.STRING },
                  weight: { type: Type.NUMBER },
                  frequency: { type: Type.INTEGER },
                },
                required: ['token', 'weight', 'frequency'],
              },
            },
            englishTranslation: { type: Type.STRING },
            factCheckBoundary: { type: Type.STRING },
          },
          required: [
            'hasReadableText',
            'extractedHeadline',
            'extractedCaption',
            'extractedText',
            'overallClassification',
            'confidenceScore',
            'sensationalismScore',
            'detectedLanguage',
            'suggestedCategory',
            'headlineSummary',
            'explanation',
            'supportingEvidence',
            'extractedClaims',
            'namedEntities',
            'datesFound',
            'numbersFound',
            'suspiciousPhrases',
            'riskIndicators',
            'importantTokens',
            'englishTranslation',
            'factCheckBoundary',
          ],
        },
      },
    });
  };

  const { response, usedModel } = await generateWithModelFallback(
    runVision,
    30000,
    35000
  );

  const parsed = parseGeminiJsonSafe(response.text || '{}', 'image OCR & analysis');

  const extractedHeadline = String(parsed.extractedHeadline || '').trim();
  const extractedCaption = String(parsed.extractedCaption || '').trim();
  const extractedTextRaw = String(parsed.extractedText || '').trim();
  const combinedExtracted =
    extractedTextRaw ||
    [extractedHeadline, extractedCaption].filter(Boolean).join('\n').trim();

  if (parsed.hasReadableText === false && !combinedExtracted && !input.additionalText?.trim()) {
    throw new GeminiServiceError(
      'No readable text was detected inside the uploaded image. Try a clearer news screenshot or enter text manually.',
      422,
      'NO_IMAGE_TEXT_FOUND'
    );
  }

  const finalExtractedText =
    combinedExtracted ||
    input.additionalText?.trim() ||
    `Image uploaded (${input.filename || 'screenshot'})`;

  const assessmentLabel: AiAssessmentLabel = normalizeAssessmentToVerdict(parsed.overallClassification);

  const confidence = normalizeConfidencePercent(parsed.confidenceScore, 65);
  const sensationalismScore = normalizeSensationalismPercent(parsed.sensationalismScore, 30);
  const rawCat = String(input.preferredCategory || parsed.suggestedCategory || 'Politics');
  const suggestedCategory = (ALLOWED_CATEGORIES.has(rawCat)
    ? rawCat
    : 'Politics') as StructuredContentAnalysisResult['suggestedCategory'];

  const extractedClaims = Array.isArray(parsed.extractedClaims)
    ? parsed.extractedClaims
        .slice(0, 12)
        .map((c) => {
          const item = (c || {}) as Record<string, unknown>;
          return {
            claim: String(item.claim || '').trim(),
            claimType: String(item.claimType || 'Visual / Screenshot Claim').trim(),
            verificationStatus: String(
              item.verificationStatus || 'Requires independent primary-source verification'
            ).trim(),
          };
        })
        .filter((c) => c.claim.length > 0)
    : [];

  const riskIndicators = Array.isArray(parsed.riskIndicators)
    ? parsed.riskIndicators
        .slice(0, 10)
        .map((r) => {
          const item = (r || {}) as Record<string, unknown>;
          const sev = String(item.severity || 'low').toLowerCase();
          return {
            indicator: String(item.indicator || '').trim(),
            severity: (sev === 'high' || sev === 'medium' ? sev : 'low') as
              | 'low'
              | 'medium'
              | 'high',
            rationale: String(item.rationale || '').trim(),
          };
        })
        .filter((r) => r.indicator.length > 0)
    : [];

  const importantTokens = Array.isArray(parsed.importantTokens)
    ? parsed.importantTokens
        .slice(0, 12)
        .map((t) => {
          const item = (t || {}) as Record<string, unknown>;
          return {
            token: String(item.token || '').trim(),
            weight: Math.max(-1, Math.min(1, Number(item.weight) || 0)),
            frequency: Math.max(1, Math.round(Number(item.frequency) || 1)),
          };
        })
        .filter((t) => t.token.length > 0)
    : [];

  const detectedLanguage = String(
    parsed.detectedLanguage ||
      (input.detectedLanguage && input.detectedLanguage !== 'Auto'
        ? input.detectedLanguage
        : 'English')
  );

  const translationStr =
    input.translateToEnglish &&
    detectedLanguage !== 'English' &&
    typeof parsed.englishTranslation === 'string' &&
    parsed.englishTranslation.trim()
      ? parsed.englishTranslation.trim()
      : undefined;

  return {
    extractedHeadline:
      extractedHeadline ||
      String(parsed.headlineSummary || finalExtractedText.split('\n')[0] || 'Screenshot OCR Extraction').slice(0, 240),
    extractedCaption,
    extractedText: finalExtractedText,
    assessmentLabel,
    confidence: Number(confidence.toFixed(1)),
    sensationalismScore: Number(sensationalismScore.toFixed(1)),
    detectedLanguage,
    suggestedCategory,
    headlineSummary: String(
      parsed.headlineSummary || extractedHeadline || finalExtractedText.slice(0, 80)
    ).trim(),
    explanation: String(
      parsed.explanation ||
        'Gemini Vision OCR & linguistic assessment completed based on visible image text and layout cues.'
    ).trim(),
    supportingEvidence: Array.isArray(parsed.supportingEvidence)
      ? parsed.supportingEvidence.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
      : [],
    extractedClaims,
    namedEntities: Array.isArray(parsed.namedEntities)
      ? parsed.namedEntities.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    datesFound: Array.isArray(parsed.datesFound)
      ? parsed.datesFound.map((s) => String(s).trim()).filter(Boolean).slice(0, 15)
      : [],
    numbersFound: Array.isArray(parsed.numbersFound)
      ? parsed.numbersFound.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    suspiciousPhrases: Array.isArray(parsed.suspiciousPhrases)
      ? parsed.suspiciousPhrases.map((s) => String(s).trim()).filter(Boolean).slice(0, 15)
      : [],
    riskIndicators,
    importantTokens,
    englishTranslation: translationStr,
    factCheckBoundary: String(
      parsed.factCheckBoundary ||
        'AI-generated OCR extraction and content assessment only; verify screenshots against primary sources.'
    ).trim(),
    isFactCheck: Boolean(parsed.isFactCheck),
    factCheckSummary:
      typeof parsed.factCheckSummary === 'string' && parsed.factCheckSummary.trim()
        ? parsed.factCheckSummary.trim()
        : undefined,
    debunkedClaim:
      typeof parsed.debunkedClaim === 'string' && parsed.debunkedClaim.trim()
        ? parsed.debunkedClaim.trim()
        : undefined,
    model: usedModel,
    modelVersion: 'v1beta',
    modelTrainedStatus: 'instruction_tuned_zero_shot',
    confidenceType: 'llm_self_reported_score',
    analyzedAt: new Date().toISOString(),
  };
}

export type VideoVerdictLabel =
  | 'FAKE'
  | 'GENUINE'
  | 'SUSPICIOUS'
  | 'INSUFFICIENT EVIDENCE';

export interface VideoFrameInput {
  timestamp: string;
  seconds: number;
  mimeType?: string;
  imageBase64: string;
}

export interface VideoAudioInput {
  mimeType?: string;
  data: string;
}

export interface VideoFrameInsight {
  timestamp: string;
  seconds: number;
  ocrText: string;
  speechText?: string;
  visualObservation: string;
  segmentLabel: 'Fake Pattern' | 'Genuine Pattern' | 'Suspicious Pattern' | 'Pending ML Inference';
}

export interface VideoFrameAnalysisResult {
  classification: VideoVerdictLabel;
  assessmentLabel: AiAssessmentLabel;
  confidence: number | null;
  sensationalismScore: number | null;
  speechDetected: boolean;
  spokenTranscript: string;
  detectedLanguage: string;
  suggestedCategory: StructuredContentAnalysisResult['suggestedCategory'];
  headlineSummary: string;
  explanation: string;
  supportingEvidence: string[];
  suspiciousIndicators: string[];
  limitations: string[];
  analysisMethod: 'Gemini AI Multimodal Assessment';
  frameInsights: VideoFrameInsight[];
  extractedClaims: StructuredContentAnalysisResult['extractedClaims'];
  namedEntities: string[];
  datesFound: string[];
  numbersFound: string[];
  suspiciousPhrases: string[];
  riskIndicators: StructuredContentAnalysisResult['riskIndicators'];
  importantTokens: StructuredContentAnalysisResult['importantTokens'];
  englishTranslation?: string;
  factCheckBoundary: string;
  model: string;
  modelVersion: string;
  modelTrainedStatus: 'instruction_tuned_zero_shot';
  confidenceType: 'llm_self_reported_score';
  analyzedAt: string;
}

const ALLOWED_VIDEO_VERDICTS = new Set<VideoVerdictLabel>([
  'FAKE',
  'GENUINE',
  'SUSPICIOUS',
  'INSUFFICIENT EVIDENCE',
]);

export function mapVideoVerdictToAssessmentLabel(verdict: VideoVerdictLabel): AiAssessmentLabel {
  if (verdict === 'FAKE') return 'Likely Fake';
  if (verdict === 'GENUINE') return 'Likely Genuine';
  if (verdict === 'SUSPICIOUS') return 'Likely Misleading';
  return 'Inconclusive';
}

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
]);

export async function analyzeVideoFramesWithGemini(input: {
  frames: VideoFrameInput[];
  audio?: VideoAudioInput;
  filename?: string;
  sourceUrl?: string;
  durationSec?: number;
  transcript?: string;
  detectedLanguage?: string;
  translateToEnglish: boolean;
  preferredCategory?: string;
}): Promise<VideoFrameAnalysisResult> {
  const validFrames = (input.frames || [])
    .slice(0, 8)
    .map((frame, index) => {
      let rawB64 = (frame.imageBase64 || '').trim();
      let mime = (frame.mimeType || 'image/jpeg').toLowerCase();
      const match = rawB64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s);
      if (match) {
        mime = match[1].toLowerCase();
        rawB64 = match[2];
      }
      rawB64 = rawB64.replace(/\s+/g, '');
      const safeMime = ALLOWED_IMAGE_MIMES.has(mime)
        ? mime === 'image/jpg'
          ? 'image/jpeg'
          : mime
        : 'image/jpeg';
      return {
        timestamp: String(frame.timestamp || `00:${String(index * 4).padStart(2, '0')}`),
        seconds: Number.isFinite(frame.seconds) ? Math.max(0, Math.round(frame.seconds)) : index * 4,
        mimeType: safeMime,
        imageBase64: rawB64,
      };
    })
    .filter((f) => f.imageBase64.length > 0);

  if (validFrames.length === 0) {
    throw new GeminiServiceError(
      'At least one decoded video keyframe image is required for multimodal Gemini Vision assessment.',
      400,
      'EMPTY_VIDEO_FRAMES'
    );
  }

  let validAudio: { mimeType: string; data: string } | null = null;
  if (input.audio?.data) {
    let audioB64 = input.audio.data.trim();
    let audioMime = (input.audio.mimeType || 'audio/wav').toLowerCase();
    const audioMatch = audioB64.match(/^data:(audio\/[a-zA-Z0-9+.-]+);base64,(.+)$/s);
    if (audioMatch) {
      audioMime = audioMatch[1].toLowerCase();
      audioB64 = audioMatch[2];
    }
    audioB64 = audioB64.replace(/\s+/g, '');
    if (audioB64.length > 32 && audioB64.length <= 14_000_000) {
      const normalizedAudioMime =
        audioMime === 'audio/wave' || audioMime === 'audio/x-wav'
          ? 'audio/wav'
          : ALLOWED_AUDIO_MIMES.has(audioMime)
          ? audioMime
          : 'audio/wav';
      validAudio = { mimeType: normalizedAudioMime, data: audioB64 };
    }
  }

  const cleanTranscript = (input.transcript || '').trim().slice(0, 8000);
  const hasTranscript = cleanTranscript.length > 0;
  const hasAudioTrack = Boolean(validAudio);
  const ai = getGeminiClient();

  const promptLines = [
    `Task: Perform multimodal misinformation analysis on ${validFrames.length} chronological video keyframe image(s)${
      hasAudioTrack
        ? ' together with the extracted audio track'
        : hasTranscript
        ? ' together with the provided transcript/notes'
        : ' (VISUAL-ONLY: NO audio track available)'
    }.`,
    `Keyframe timestamps in order: ${validFrames.map((f, i) => `#${i + 1}=${f.timestamp}`).join(', ')}`,
    input.filename ? `Media Identifier (reference only — DO NOT infer truth from filename): ${input.filename}` : '',
    input.sourceUrl ? `Source URL (reference only): ${input.sourceUrl}` : '',
    input.durationSec ? `Video Duration: ${Math.round(input.durationSec)}s` : '',
    input.detectedLanguage && input.detectedLanguage !== 'Auto'
      ? `Language Hint: ${input.detectedLanguage}`
      : 'Language Detection: Auto-detect among English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu.',
    `English Translation Requested: ${input.translateToEnglish ? 'YES' : 'NO'}`,
    hasAudioTrack
      ? 'EXTRACTED AUDIO TRACK ATTACHED: Listen to the attached audio track. Transcribe ONLY genuinely audible spoken words verbatim into spokenTranscript (preserving original Unicode script) and align relevant spoken excerpts per timestamp into frameInsights[].speechText. Set speechDetected=true ONLY if clear spoken words are actually heard. If the audio is silent, purely ambient noise, or instrumental music with no speech, set speechDetected=false and spokenTranscript="" — NEVER invent dialogue.'
      : '',
    hasTranscript
      ? `USER / TRANSCRIPT TEXT PROVIDED FOR ALIGNMENT CHECK:\n${cleanTranscript}`
      : !hasAudioTrack
      ? 'AUDIO TRANSCRIPT STATUS: Unavailable. Set speechDetected=false and spokenTranscript="". Do NOT invent spoken dialogue. Assess solely based on actual visual content and readable on-screen text/OCR in the keyframe images.'
      : '',
    '',
    'STRICT EVALUATION RULES:',
    '1. Base your assessment ONLY on the actual pixels, visual context, people/events, overlays/chyrons, watermarks, readable on-screen text visible in the keyframes, and genuine audio/transcript supplied above. NEVER determine Fake/Genuine solely from filename, duration, or metadata.',
    '2. Return classification strictly as one of: "FAKE", "GENUINE", "SUSPICIOUS", or "INSUFFICIENT EVIDENCE".',
    '3. ACCURATELY CLASSIFY FAKE / MISLEADING VIDEO CONTENT: Classify as "FAKE" when frames, overlays, or audio/transcript show clear evidence of fabricated claims, unverified health/financial hoaxes, deepfake/AI-synthetic deception, scam/phishing hooks, hoax framing, or sensational clickbait banners without verifiable institutional attribution. Classify as "SUSPICIOUS" when frames/audio contain unverified extraordinary claims or misleading framing needing verification. NEVER classify as "GENUINE" unless there is explicit verifiable institutional or primary-source reporting.',
    '4. Classify as "GENUINE" ONLY when frames, overlays, and/or audio show coherent, authentic footage, verified reporting, or natural non-deceptive visual content with NO misinformation claims, synthetic manipulation indicators, or deceptive framing — and clearly cite the supporting visual/textual observations and any visual-only limitations.',
    '5. Reserve "INSUFFICIENT EVIDENCE" (with confidenceAvailable=false, confidenceScore=0) strictly for blank, solid-color, corrupted, or completely unreadable/ambiguous frames where visual or textual authenticity cannot be reasonably evaluated.',
    '6. Set confidenceAvailable=true and confidenceScore (0-100) whenever concrete visual, OCR, or audio observations support the verdict.',
    '7. For each keyframe timestamp in frameInsights, transcribe ONLY text genuinely readable inside that specific frame image into ocrText (use "" if no text is visible — NEVER fabricate banners).',
    '8. In limitations, ALWAYS explicitly state when audio transcription is unavailable or silent (visual-only assessment) vs. when extracted audio was transcribed by Gemini ASR.',
  ]
    .filter(Boolean)
    .join('\n');

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: promptLines },
  ];
  if (validAudio) {
    parts.push({ text: 'Extracted 16kHz Mono Audio Track:' });
    parts.push({
      inlineData: {
        mimeType: validAudio.mimeType,
        data: validAudio.data,
      },
    });
  }
  for (const frame of validFrames) {
    parts.push({
      text: `Keyframe at ${frame.timestamp}:`,
    });
    parts.push({
      inlineData: {
        mimeType: frame.mimeType,
        data: frame.imageBase64,
      },
    });
  }

  const videoResponseSchema = {
    type: Type.OBJECT,
    properties: {
      classification: {
        type: Type.STRING,
        enum: ['FAKE', 'GENUINE', 'SUSPICIOUS', 'INSUFFICIENT EVIDENCE'],
      },
      confidenceAvailable: {
        type: Type.BOOLEAN,
        description: 'False when evidence is insufficient or visual signals are too ambiguous for a numerical confidence estimate.',
      },
      confidenceScore: {
        type: Type.NUMBER,
        description: 'Model-estimated assessment confidence (0-100) when confidenceAvailable is true; otherwise 0.',
      },
      sensationalismScore: { type: Type.NUMBER },
      speechDetected: {
        type: Type.BOOLEAN,
        description: 'True only when audible speech was transcribed from attached audio; false if no audio attached or audio is silent/music-only.',
      },
      spokenTranscript: {
        type: Type.STRING,
        description: 'Verbatim speech transcription from attached audio in original language/script, or empty string if silent/unavailable.',
      },
      detectedLanguage: { type: Type.STRING },
      suggestedCategory: {
        type: Type.STRING,
        enum: ['Politics', 'Health', 'Finance', 'Science & Tech', 'Climate', 'Entertainment'],
      },
      headlineSummary: { type: Type.STRING },
      explanation: { type: Type.STRING },
      supporting_evidence: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      suspicious_indicators: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      limitations: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      frameInsights: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            timestamp: { type: Type.STRING },
            ocrText: {
              type: Type.STRING,
              description: 'Exact visible on-screen text in this keyframe, or empty string if none.',
            },
            speechText: {
              type: Type.STRING,
              description: 'Audible spoken words around this keyframe timestamp if audio was attached, else empty string.',
            },
            visualObservation: {
              type: Type.STRING,
              description: 'Concise factual description of what is visually depicted in this keyframe.',
            },
            segmentPattern: {
              type: Type.STRING,
              enum: ['Fake Pattern', 'Genuine Pattern', 'Suspicious Pattern', 'Pending ML Inference'],
            },
          },
          required: ['timestamp', 'ocrText', 'speechText', 'visualObservation', 'segmentPattern'],
        },
      },
      extractedClaims: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            claim: { type: Type.STRING },
            claimType: { type: Type.STRING },
            verificationStatus: { type: Type.STRING },
          },
          required: ['claim', 'claimType', 'verificationStatus'],
        },
      },
      namedEntities: { type: Type.ARRAY, items: { type: Type.STRING } },
      datesFound: { type: Type.ARRAY, items: { type: Type.STRING } },
      numbersFound: { type: Type.ARRAY, items: { type: Type.STRING } },
      suspiciousPhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
      riskIndicators: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            indicator: { type: Type.STRING },
            severity: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
            rationale: { type: Type.STRING },
          },
          required: ['indicator', 'severity', 'rationale'],
        },
      },
      importantTokens: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            token: { type: Type.STRING },
            weight: { type: Type.NUMBER },
            frequency: { type: Type.INTEGER },
          },
          required: ['token', 'weight', 'frequency'],
        },
      },
      englishTranslation: { type: Type.STRING },
      factCheckBoundary: { type: Type.STRING },
    },
    required: [
      'classification',
      'confidenceAvailable',
      'confidenceScore',
      'sensationalismScore',
      'speechDetected',
      'spokenTranscript',
      'detectedLanguage',
      'suggestedCategory',
      'headlineSummary',
      'explanation',
      'supporting_evidence',
      'suspicious_indicators',
      'limitations',
      'frameInsights',
      'extractedClaims',
      'namedEntities',
      'datesFound',
      'numbersFound',
      'suspiciousPhrases',
      'riskIndicators',
      'importantTokens',
      'englishTranslation',
      'factCheckBoundary',
    ],
  };

  const runVideoVision = async (model: string, timeoutMs: number) => {
    const useThinkingLow = model === 'gemini-4-hydrogen';
    return ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction:
          'You are a rigorous multimodal video verification and OCR analyst. Inspect actual video keyframes and supplied transcripts with strict epistemic honesty across 11 languages. Never invent OCR text, spoken transcripts, or evidence. Return only structured JSON.',
        responseMimeType: 'application/json',
        abortSignal: AbortSignal.timeout(timeoutMs),
        ...(useThinkingLow
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseSchema: videoResponseSchema,
      },
    });
  };

  let response;
  let usedModel: string;
  let audioFallbackNote: string | null = null;
  try {
    const out = await generateWithModelFallback(runVideoVision, 32000, 30000, 1);
    response = out.response;
    usedModel = out.usedModel;
  } catch (visionErr) {
    const mappedErr = mapGeminiError(visionErr);
    // If attached audio payload is rejected or fails transiently (400 / 503 / 504), retry with keyframes+transcript honestly
    if (
      validAudio &&
      (mappedErr.status === 400 || mappedErr.status === 503 || mappedErr.status === 504)
    ) {
      const framesOnlyParts = parts.filter(
        (p) =>
          !('inlineData' in p && p.inlineData.mimeType.startsWith('audio/')) &&
          !('text' in p && p.text === 'Extracted 16kHz Mono Audio Track:')
      );
      const out = await generateWithModelFallback(
        (model, timeoutMs) =>
          ai.models.generateContent({
            model,
            contents: [{ role: 'user', parts: framesOnlyParts }],
            config: {
              systemInstruction:
                'You are a rigorous multimodal video verification and OCR analyst. Inspect actual video keyframes and supplied transcripts with strict epistemic honesty across 11 languages. Never invent OCR text, spoken transcripts, or evidence. Return only structured JSON.',
              responseMimeType: 'application/json',
              responseSchema: videoResponseSchema,
              abortSignal: AbortSignal.timeout(timeoutMs),
            },
          }),
        28000,
        28000,
        1
      );
      response = out.response;
      usedModel = out.usedModel;
      validAudio = null;
      audioFallbackNote =
        'Extracted audio track was skipped during upstream AI fallback retry; speech recognition unavailable (keyframes evaluated visually).';
    } else {
      throw visionErr;
    }
  }

  const parsed = parseGeminiJsonSafe(response.text || '{}', 'video keyframe analysis');

  const rawVerdict = String(parsed.classification || 'INSUFFICIENT EVIDENCE').toUpperCase() as VideoVerdictLabel;
  const classification: VideoVerdictLabel = ALLOWED_VIDEO_VERDICTS.has(rawVerdict)
    ? rawVerdict
    : 'INSUFFICIENT EVIDENCE';

  const confidenceAvailable =
    Boolean(parsed.confidenceAvailable) && classification !== 'INSUFFICIENT EVIDENCE';
  const rawConf = Number(parsed.confidenceScore);
  const confidence =
    confidenceAvailable && Number.isFinite(rawConf) && rawConf > 0
      ? Number(Math.max(1, Math.min(100, rawConf <= 1 ? rawConf * 100 : rawConf)).toFixed(1))
      : null;

  const rawSens = Number(parsed.sensationalismScore);
  const sensationalismScore =
    Number.isFinite(rawSens) && rawSens >= 0
      ? Number(Math.max(0, Math.min(100, rawSens < 1 && rawSens > 0 ? rawSens * 100 : rawSens)).toFixed(1))
      : null;

  const rawCat = String(input.preferredCategory || parsed.suggestedCategory || 'Science & Tech');
  const suggestedCategory = (ALLOWED_CATEGORIES.has(rawCat)
    ? rawCat
    : 'Science & Tech') as StructuredContentAnalysisResult['suggestedCategory'];

  const audioActiveAfterRetry = Boolean(validAudio);
  const spokenTranscriptRaw = audioActiveAfterRetry
    ? String(parsed.spokenTranscript || '').trim()
    : '';
  const speechDetected = Boolean(audioActiveAfterRetry && parsed.speechDetected && spokenTranscriptRaw.length > 0);
  const spokenTranscript = speechDetected ? spokenTranscriptRaw.slice(0, 8000) : '';

  const rawFrameInsights = Array.isArray(parsed.frameInsights) ? parsed.frameInsights : [];
  const frameInsights: VideoFrameInsight[] = validFrames.map((vf, idx) => {
    const matched =
      (rawFrameInsights.find(
        (fi) => fi && typeof fi === 'object' && String((fi as Record<string, unknown>).timestamp) === vf.timestamp
      ) as Record<string, unknown> | undefined) ||
      (rawFrameInsights[idx] as Record<string, unknown> | undefined) ||
      {};
    const rawSegPattern = String(matched.segmentPattern || 'Pending ML Inference');
    const segmentLabel: VideoFrameInsight['segmentLabel'] =
      rawSegPattern === 'Fake Pattern' ||
      rawSegPattern === 'Genuine Pattern' ||
      rawSegPattern === 'Suspicious Pattern'
        ? rawSegPattern
        : 'Pending ML Inference';
    return {
      timestamp: vf.timestamp,
      seconds: vf.seconds,
      ocrText: String(matched.ocrText || '').trim(),
      speechText: speechDetected ? String(matched.speechText || '').trim() : '',
      visualObservation: String(
        matched.visualObservation || `Keyframe inspected at ${vf.timestamp}.`
      ).trim(),
      segmentLabel,
    };
  });

  const limitationsList = Array.isArray(parsed.limitations)
    ? parsed.limitations.map((s) => String(s).trim()).filter(Boolean)
    : [];
  if (audioFallbackNote) {
    limitationsList.unshift(audioFallbackNote);
  }
  if (!hasTranscript && !speechDetected && !audioFallbackNote) {
    const hasVisualOnlyNotice = limitationsList.some((l) =>
      /visual-only|audio transcription/i.test(l)
    );
    if (!hasVisualOnlyNotice) {
      limitationsList.unshift(
        audioActiveAfterRetry
          ? 'Attached audio track contained no audible spoken dialogue; assessment is visual-only based on extracted video keyframes.'
          : 'Audio transcription is unavailable; assessment is visual-only based on extracted video keyframes.'
      );
    }
  }
  limitationsList.push(
    'Assessment produced by Gemini AI zero-shot multimodal reasoning (NOT a custom trained ML classifier verdict).'
  );

  const supportingEvidence = Array.isArray(parsed.supporting_evidence)
    ? parsed.supporting_evidence.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
    : [];

  const suspiciousIndicators = Array.isArray(parsed.suspicious_indicators)
    ? parsed.suspicious_indicators.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
    : [];

  const extractedClaims = Array.isArray(parsed.extractedClaims)
    ? parsed.extractedClaims
        .slice(0, 12)
        .map((c) => {
          const item = (c || {}) as Record<string, unknown>;
          return {
            claim: String(item.claim || '').trim(),
            claimType: String(item.claimType || 'Visual / Multimodal Claim').trim(),
            verificationStatus: String(
              item.verificationStatus || 'Requires independent primary-source verification'
            ).trim(),
          };
        })
        .filter((c) => c.claim.length > 0)
    : [];

  const riskIndicators = Array.isArray(parsed.riskIndicators)
    ? parsed.riskIndicators
        .slice(0, 10)
        .map((r) => {
          const item = (r || {}) as Record<string, unknown>;
          const sev = String(item.severity || 'low').toLowerCase();
          return {
            indicator: String(item.indicator || '').trim(),
            severity: (sev === 'high' || sev === 'medium' ? sev : 'low') as 'low' | 'medium' | 'high',
            rationale: String(item.rationale || '').trim(),
          };
        })
        .filter((r) => r.indicator.length > 0)
    : [];

  const importantTokens = Array.isArray(parsed.importantTokens)
    ? parsed.importantTokens
        .slice(0, 12)
        .map((t) => {
          const item = (t || {}) as Record<string, unknown>;
          return {
            token: String(item.token || '').trim(),
            weight: Math.max(-1, Math.min(1, Number(item.weight) || 0)),
            frequency: Math.max(1, Math.round(Number(item.frequency) || 1)),
          };
        })
        .filter((t) => t.token.length > 0)
    : [];

  const detectedLanguage = String(
    parsed.detectedLanguage ||
      (input.detectedLanguage && input.detectedLanguage !== 'Auto'
        ? input.detectedLanguage
        : 'English')
  );

  const translationStr =
    input.translateToEnglish &&
    detectedLanguage !== 'English' &&
    typeof parsed.englishTranslation === 'string' &&
    parsed.englishTranslation.trim()
      ? parsed.englishTranslation.trim()
      : undefined;

  return {
    classification,
    assessmentLabel: mapVideoVerdictToAssessmentLabel(classification),
    confidence,
    sensationalismScore,
    speechDetected,
    spokenTranscript,
    detectedLanguage,
    suggestedCategory,
    headlineSummary: String(
      parsed.headlineSummary ||
        (input.filename ? `Video Analysis: ${input.filename}` : 'Video Keyframe Assessment')
    ).trim(),
    explanation: String(
      parsed.explanation ||
        'Multimodal keyframe assessment completed using Gemini Vision.'
    ).trim(),
    supportingEvidence:
      supportingEvidence.length > 0
        ? supportingEvidence
        : [`Inspected ${validFrames.length} extracted keyframe(s) via Gemini Vision.`],
    suspiciousIndicators,
    limitations: Array.from(new Set(limitationsList)).slice(0, 8),
    analysisMethod: 'Gemini AI Multimodal Assessment',
    frameInsights,
    extractedClaims,
    namedEntities: Array.isArray(parsed.namedEntities)
      ? parsed.namedEntities.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    datesFound: Array.isArray(parsed.datesFound)
      ? parsed.datesFound.map((s) => String(s).trim()).filter(Boolean).slice(0, 15)
      : [],
    numbersFound: Array.isArray(parsed.numbersFound)
      ? parsed.numbersFound.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    suspiciousPhrases: Array.isArray(parsed.suspiciousPhrases)
      ? parsed.suspiciousPhrases.map((s) => String(s).trim()).filter(Boolean).slice(0, 15)
      : [],
    riskIndicators,
    importantTokens,
    englishTranslation: translationStr,
    factCheckBoundary: String(
      parsed.factCheckBoundary ||
        `${hasTranscript || speechDetected ? 'Multimodal audio/transcript + visual' : 'Visual-only'} Gemini AI assessment (not a trained ML model verdict or primary-source fact-check).`
    ).trim(),
    model: usedModel,
    modelVersion: 'v1beta',
    modelTrainedStatus: 'instruction_tuned_zero_shot',
    confidenceType: 'llm_self_reported_score',
    analyzedAt: new Date().toISOString(),
  };
}

