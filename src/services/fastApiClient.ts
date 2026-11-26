import {
  AiClassificationLabel,
  AnalysisRecord,
  FastApiConnectionState,
  LanguageSelection,
  NewsCategory,
  NewsLanguage,
} from '../types/analysis';
import { LANGUAGE_REGISTRY } from '../utils/languageSupport';
import { auth } from '../lib/firebase';

export class ApiRequestError extends Error {
  status: number;
  code: string;
  httpStatus?: number;
  mimeType?: string;

  constructor(
    message: string,
    status = 500,
    code = 'API_ERROR',
    extra?: { httpStatus?: number; mimeType?: string }
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.httpStatus = extra?.httpStatus;
    this.mimeType = extra?.mimeType;
  }
}

async function getOptionalAuthHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    return {};
  }
  try {
    const token = await user.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

const DEFAULT_BASE_URL =
  ((import.meta.env.VITE_FASTAPI_BASE_URL as string | undefined) || '').trim();

export function getDefaultFastApiUrl(): string {
  return DEFAULT_BASE_URL;
}

export function isBuiltInExpressUrl(baseUrl: string): boolean {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (!clean || clean === '/api') return true;
  if (typeof window !== 'undefined' && clean === window.location.origin) return true;
  return false;
}

export async function checkFastApiHealth(
  baseUrl: string,
  options?: { probeGemini?: boolean }
): Promise<FastApiConnectionState> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const now = new Date().toLocaleTimeString();

  if (isBuiltInExpressUrl(cleanUrl)) {
    try {
      const controller = new AbortController();
      const timeoutMs = options?.probeGemini ? 25000 : 8000;
      const timer = window.setTimeout(() => controller.abort(), timeoutMs);
      const query = options?.probeGemini ? '?probeGemini=1' : '';
      const res = await fetch(`/api/health${query}`, {
        method: 'GET',
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      if (!res.ok) {
        return {
          baseUrl: '',
          backendMode: 'express_gemini',
          connected: false,
          lastChecked: now,
          statusMessage: `Built-in Express /api/health returned HTTP ${res.status}.`,
        };
      }

      const data = (await res.json()) as {
        status?: string;
        gemini?: {
          configured?: boolean;
          model?: string;
          probe?: { connected?: boolean; message?: string };
        };
        firestore?: {
          configured?: boolean;
          reachable?: boolean;
          message?: string;
        };
      };

      const geminiConfigured = Boolean(data.gemini?.configured);
      const geminiConnected =
        data.gemini?.probe !== undefined ? Boolean(data.gemini.probe.connected) : geminiConfigured;
      const firestoreConfigured = Boolean(data.firestore?.configured);
      const firestoreReachable = Boolean(data.firestore?.reachable);

      const parts: string[] = ['Express /api backend active'];
      if (data.gemini?.probe) {
        parts.push(
          data.gemini.probe.connected
            ? `Gemini (${data.gemini.model}) verified`
            : `Gemini probe failed: ${data.gemini.probe.message}`
        );
      } else {
        parts.push(
          geminiConfigured
            ? `Gemini (${data.gemini?.model || 'gemini-3.1-flash-lite'}) configured`
            : 'GEMINI_API_KEY missing in server secrets'
        );
      }
      parts.push(
        firestoreReachable
          ? 'Firestore reachable'
          : firestoreConfigured
          ? 'Firestore endpoint unreachable'
          : 'Firestore not configured'
      );

      return {
        baseUrl: '',
        backendMode: 'express_gemini',
        connected: data.status === 'ok',
        lastChecked: now,
        statusMessage: parts.join(' · '),
        geminiConfigured,
        geminiConnected,
        geminiModel: data.gemini?.model || 'gemini-3.1-flash-lite',
        firestoreConfigured,
        firestoreReachable,
      };
    } catch (err) {
      return {
        baseUrl: '',
        backendMode: 'express_gemini',
        connected: false,
        lastChecked: now,
        statusMessage:
          err instanceof Error
            ? `Built-in /api/health unreachable: ${err.message}`
            : 'Built-in /api/health unreachable.',
      };
    }
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${cleanUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!res.ok) {
      return {
        baseUrl: cleanUrl,
        backendMode: 'external_fastapi',
        connected: false,
        lastChecked: now,
        statusMessage: `HTTP ${res.status} returned from ${cleanUrl}/health. Awaiting FastAPI backend.`,
      };
    }

    return {
      baseUrl: cleanUrl,
      backendMode: 'external_fastapi',
      connected: true,
      lastChecked: now,
      statusMessage: `Connected to external Python FastAPI server at ${cleanUrl}.`,
    };
  } catch {
    return {
      baseUrl: cleanUrl,
      backendMode: 'external_fastapi',
      connected: false,
      lastChecked: now,
      statusMessage: `External FastAPI server unreachable at ${cleanUrl}. Clear URL to use built-in /api Express backend.`,
    };
  }
}

export interface TextAnalyzeResponse {
  record: AnalysisRecord;
  persisted: boolean;
  deduplicated: boolean;
  persistenceWarning?: string;
}

export interface UrlAnalyzeResponse {
  record: AnalysisRecord;
  extractedArticle: {
    url: string;
    finalUrl: string;
    domain: string;
    protocol: string;
    pathname: string;
    title: string;
    publisher: string;
    author: string;
    publishedDate: string;
    description: string;
    body: string;
    language: NewsLanguage;
    detectedScript: string;
    rtl: boolean;
    englishTranslation?: string;
    status: 'Accessible';
    httpStatus: number;
    mimeType: string;
    extractionMethod?: 'html_scraper' | 'mediawiki_api_fallback' | 'plain_text';
  };
  persisted: boolean;
  deduplicated: boolean;
  persistenceWarning?: string;
}

export async function analyzeTextLive(
  baseUrl: string,
  payload: {
    text: string;
    language: LanguageSelection;
    detectedLanguage: NewsLanguage;
    category?: NewsCategory;
    translateToEnglish: boolean;
    saveRecord?: boolean;
  }
): Promise<TextAnalyzeResponse> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const builtIn = isBuiltInExpressUrl(cleanUrl);

  if (builtIn) {
    const authHeaders = await getOptionalAuthHeader();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 75000);
    let res: Response;
    try {
      res = await fetch('/api/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          text: payload.text,
          language: payload.language,
          category: payload.category,
          translateToEnglish: payload.translateToEnglish,
          saveRecord: payload.saveRecord !== false,
        }),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
        throw new ApiRequestError(
          'Text analysis request timed out after 75s waiting for Gemini AI.',
          504,
          'GEMINI_TIMEOUT'
        );
      }
      throw new ApiRequestError(
        fetchErr instanceof Error ? fetchErr.message : 'Network error reaching /api/analyze/text.',
        502,
        'NETWORK_ERROR'
      );
    } finally {
      window.clearTimeout(timer);
    }

    const rawBody = await res.text().catch(() => '');
    let body: {
      record?: AnalysisRecord;
      persisted?: boolean;
      deduplicated?: boolean;
      persistenceWarning?: string;
      error?: string;
      code?: string;
    } = {};
    try {
      body = rawBody ? (JSON.parse(rawBody) as typeof body) : {};
    } catch {
      body = {};
    }
    if (!res.ok) {
      const contentType = res.headers.get('content-type') || 'unknown';
      const fallbackMsg = rawBody.trim().startsWith('<')
        ? `/api/analyze/text was intercepted with HTTP ${res.status} (${contentType}) before reaching JSON API.`
        : `/api/analyze/text returned HTTP ${res.status}`;
      throw new ApiRequestError(
        body.error || fallbackMsg,
        res.status,
        body.code || 'TEXT_ANALYSIS_ERROR'
      );
    }
    if (!body.record) {
      throw new ApiRequestError('Server returned empty analysis response.', 502, 'EMPTY_RESPONSE');
    }
    return {
      record: body.record,
      persisted: Boolean(body.persisted),
      deduplicated: Boolean(body.deduplicated),
      persistenceWarning: body.persistenceWarning,
    };
  }

  const endpoint = `${cleanUrl}/api/v1/analyze/text`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: payload.text,
      language: payload.language === 'Auto' ? 'auto' : LANGUAGE_REGISTRY[payload.language].iso639_1,
      auto_detect: payload.language === 'Auto',
      category: payload.category,
      translate_to_english: payload.translateToEnglish,
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      detail?: { error?: string; code?: string } | string;
    };
    const detailObj = typeof body.detail === 'object' && body.detail !== null ? body.detail : null;
    const message =
      detailObj?.error ||
      (typeof body.detail === 'string' ? body.detail : undefined) ||
      body.error ||
      `${endpoint} returned HTTP ${res.status}`;
    throw new ApiRequestError(
      message,
      res.status,
      detailObj?.code || body.code || 'FASTAPI_ERROR'
    );
  }
  const json = (await res.json()) as { record?: AnalysisRecord } & Partial<AnalysisRecord>;
  const rec = (json.record || json) as AnalysisRecord;
  return { record: rec, persisted: false, deduplicated: false };
}

export async function analyzeUrlLive(
  baseUrl: string,
  payload: {
    url: string;
    language: LanguageSelection;
    category?: NewsCategory;
    translateToEnglish: boolean;
    overrideTitle?: string;
    overrideBody?: string;
    overridePublisher?: string;
    overrideAuthor?: string;
    overridePublishedDate?: string;
    overrideDescription?: string;
    saveRecord?: boolean;
  }
): Promise<UrlAnalyzeResponse> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const builtIn = isBuiltInExpressUrl(cleanUrl);

  if (builtIn) {
    const authHeaders = await getOptionalAuthHeader();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 75000);
    let res: Response;
    try {
      res = await fetch('/api/analyze/url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          url: payload.url,
          language: payload.language,
          category: payload.category,
          translateToEnglish: payload.translateToEnglish,
          overrideTitle: payload.overrideTitle,
          overrideBody: payload.overrideBody,
          overridePublisher: payload.overridePublisher,
          overrideAuthor: payload.overrideAuthor,
          overridePublishedDate: payload.overridePublishedDate,
          overrideDescription: payload.overrideDescription,
          saveRecord: payload.saveRecord !== false,
        }),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
        throw new ApiRequestError(
          'URL extraction & AI analysis request timed out after 75s.',
          504,
          'URL_TIMEOUT'
        );
      }
      throw new ApiRequestError(
        fetchErr instanceof Error ? fetchErr.message : 'Network error reaching /api/analyze/url.',
        502,
        'NETWORK_ERROR'
      );
    } finally {
      window.clearTimeout(timer);
    }

    const rawBody = await res.text().catch(() => '');
    let body: Partial<UrlAnalyzeResponse> & {
      error?: string;
      code?: string;
      httpStatus?: number;
      mimeType?: string;
    } = {};
    try {
      body = rawBody ? (JSON.parse(rawBody) as typeof body) : {};
    } catch {
      body = {};
    }

    if (!res.ok) {
      const contentType = res.headers.get('content-type') || 'unknown';
      const fallbackMsg = rawBody.trim().startsWith('<')
        ? `/api/analyze/url returned non-JSON HTTP ${res.status} (${contentType}). Check proxy/auth session or refresh the page.`
        : `/api/analyze/url returned HTTP ${res.status}`;
      throw new ApiRequestError(
        body.error || fallbackMsg,
        res.status,
        body.code || 'URL_ANALYSIS_ERROR',
        { httpStatus: body.httpStatus ?? (res.status === 403 ? 403 : undefined), mimeType: body.mimeType }
      );
    }
    if (!body.record || !body.extractedArticle) {
      throw new ApiRequestError(
        'Server returned incomplete URL analysis response.',
        502,
        'INCOMPLETE_RESPONSE'
      );
    }
    return {
      record: body.record,
      extractedArticle: body.extractedArticle,
      persisted: Boolean(body.persisted),
      deduplicated: Boolean(body.deduplicated),
      persistenceWarning: body.persistenceWarning,
    };
  }

  const endpoint = `${cleanUrl}/api/v1/analyze/url`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: payload.url,
      language: payload.language === 'Auto' ? 'auto' : LANGUAGE_REGISTRY[payload.language].iso639_1,
      auto_detect: payload.language === 'Auto',
      translate_to_english: payload.translateToEnglish,
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    throw new ApiRequestError(
      body.error || `${endpoint} returned HTTP ${res.status}`,
      res.status,
      body.code || 'FASTAPI_ERROR'
    );
  }
  const rec = (await res.json()) as AnalysisRecord;
  const parsed = new URL(payload.url);
  return {
    record: rec,
    extractedArticle: {
      url: payload.url,
      finalUrl: payload.url,
      domain: rec.source || parsed.hostname,
      protocol: parsed.protocol.replace(':', '').toUpperCase(),
      pathname: parsed.pathname || '/',
      title: rec.title,
      publisher: rec.source || parsed.hostname,
      author: 'Provided by FastAPI extractor',
      publishedDate: rec.timestamp || 'Unspecified',
      description: '',
      body: rec.excerpt,
      language: rec.language,
      detectedScript: LANGUAGE_REGISTRY[rec.language].script,
      rtl: LANGUAGE_REGISTRY[rec.language].rtl,
      englishTranslation: rec.englishTranslation,
      status: 'Accessible',
      httpStatus: 200,
      mimeType: 'text/html',
    },
    persisted: false,
    deduplicated: false,
  };
}

export interface ImageAnalyzeResponse {
  record: AnalysisRecord;
  extractedText: {
    headline: string;
    caption: string;
    claims: string[];
    fullText: string;
    language: NewsLanguage;
    detectedScript: string;
    rtl: boolean;
    englishTranslation?: string;
    hasReadableText: boolean;
  };
  persisted: boolean;
  deduplicated: boolean;
  persistenceWarning?: string;
}

export async function analyzeImageLive(
  baseUrl: string,
  payload: {
    imageDataUrl: string;
    filename?: string;
    language: LanguageSelection;
    category?: NewsCategory;
    translateToEnglish: boolean;
    additionalText?: string;
    saveRecord?: boolean;
  }
): Promise<ImageAnalyzeResponse> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const builtIn = isBuiltInExpressUrl(cleanUrl);

  if (builtIn) {
    const authHeaders = await getOptionalAuthHeader();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 75000);
    let res: Response;
    try {
      res = await fetch('/api/analyze/image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          imageDataUrl: payload.imageDataUrl,
          filename: payload.filename || 'uploaded_image.png',
          language: payload.language,
          category: payload.category,
          translateToEnglish: payload.translateToEnglish,
          additionalText: payload.additionalText,
          saveRecord: payload.saveRecord !== false,
        }),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
        throw new ApiRequestError(
          'Image OCR & AI analysis timed out after 75s.',
          504,
          'GEMINI_TIMEOUT'
        );
      }
      throw new ApiRequestError(
        fetchErr instanceof Error ? fetchErr.message : 'Network error reaching /api/analyze/image.',
        502,
        'NETWORK_ERROR'
      );
    } finally {
      window.clearTimeout(timer);
    }

    const rawBody = await res.text().catch(() => '');
    let body: Partial<ImageAnalyzeResponse> & {
      error?: string;
      code?: string;
    } = {};
    try {
      body = rawBody ? (JSON.parse(rawBody) as typeof body) : {};
    } catch {
      body = {};
    }

    if (!res.ok) {
      const contentType = res.headers.get('content-type') || 'unknown';
      const fallbackMsg = rawBody.trim().startsWith('<')
        ? `/api/analyze/image returned non-JSON HTTP ${res.status} (${contentType}).`
        : `/api/analyze/image returned HTTP ${res.status}`;
      throw new ApiRequestError(
        body.error || fallbackMsg,
        res.status,
        body.code || 'IMAGE_ANALYSIS_ERROR'
      );
    }

    if (!body.record || !body.extractedText) {
      throw new ApiRequestError(
        'Server returned incomplete image analysis response.',
        502,
        'INCOMPLETE_RESPONSE'
      );
    }

    return {
      record: body.record,
      extractedText: body.extractedText,
      persisted: Boolean(body.persisted),
      deduplicated: Boolean(body.deduplicated),
      persistenceWarning: body.persistenceWarning,
    };
  }

  throw new ApiRequestError(
    'External FastAPI image upload requires multipart file submission via submitMediaToFastApi.',
    400,
    'EXTERNAL_FASTAPI_FILE_REQUIRED'
  );
}

export interface VideoFrameInsightResponse {
  timestamp: string;
  seconds: number;
  ocrText: string;
  speechText?: string;
  visualObservation: string;
  segmentLabel: 'Fake Pattern' | 'Genuine Pattern' | 'Suspicious Pattern' | 'Pending ML Inference';
}

export interface VideoFrameAnalyzeResponse {
  videoAssessment: {
    classification: 'FAKE' | 'GENUINE' | 'SUSPICIOUS' | 'INSUFFICIENT EVIDENCE';
    assessmentLabel: AiClassificationLabel;
    confidence: number | null;
    explanation: string;
    supportingEvidence: string[];
    suspiciousIndicators: string[];
    limitations: string[];
    analysisMethod: 'Gemini AI Multimodal Assessment';
    model: string;
    analyzedAt: string;
  };
  frameInsights: VideoFrameInsightResponse[];
  speechDetected: boolean;
  spokenTranscript: string;
  detectedLanguage: NewsLanguage;
  script: string;
  rtl: boolean;
  englishTranslation?: string;
  record: AnalysisRecord;
  persisted: boolean;
  deduplicated: boolean;
  persistenceWarning?: string;
}

export async function analyzeVideoFramesLive(
  baseUrl: string,
  payload: {
    frames: Array<{
      timestamp: string;
      seconds: number;
      mimeType?: string;
      imageBase64: string;
    }>;
    audioBase64?: string;
    audioMimeType?: string;
    filename?: string;
    sourceUrl?: string;
    durationSec?: number;
    transcript?: string;
    language: LanguageSelection;
    category?: NewsCategory;
    contentType?: 'video' | 'screen_recording';
    translateToEnglish: boolean;
    saveRecord?: boolean;
  }
): Promise<VideoFrameAnalyzeResponse> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const endpoint = isBuiltInExpressUrl(cleanUrl)
    ? '/api/analyze/video-frames'
    : `${cleanUrl}/api/analyze/video-frames`;

  const authHeaders = await getOptionalAuthHeader();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 95000);
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        frames: payload.frames,
        ...(payload.audioBase64
          ? {
              audioBase64: payload.audioBase64,
              audioMimeType: payload.audioMimeType || 'audio/wav',
            }
          : {}),
        filename: payload.filename,
        sourceUrl: payload.sourceUrl,
        durationSec: payload.durationSec,
        transcript: payload.transcript,
        language: payload.language,
        category: payload.category,
        ...(payload.contentType ? { contentType: payload.contentType } : {}),
        translateToEnglish: payload.translateToEnglish,
        saveRecord: payload.saveRecord !== false,
      }),
      signal: controller.signal,
    });
  } catch (fetchErr) {
    if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
      throw new ApiRequestError(
        'Video keyframe & multimodal AI analysis timed out after 95s.',
        504,
        'GEMINI_TIMEOUT'
      );
    }
    throw new ApiRequestError(
      fetchErr instanceof Error ? fetchErr.message : 'Network error reaching /api/analyze/video-frames.',
      502,
      'NETWORK_ERROR'
    );
  } finally {
    window.clearTimeout(timer);
  }

  const rawBody = await res.text().catch(() => '');
  let body: Partial<VideoFrameAnalyzeResponse> & {
    error?: string;
    code?: string;
  } = {};
  try {
    body = rawBody ? (JSON.parse(rawBody) as typeof body) : {};
  } catch {
    body = {};
  }

  if (!res.ok) {
    const contentType = res.headers.get('content-type') || 'unknown';
    const fallbackMsg = rawBody.trim().startsWith('<')
      ? `/api/analyze/video-frames returned non-JSON HTTP ${res.status} (${contentType}).`
      : `/api/analyze/video-frames returned HTTP ${res.status}`;
    throw new ApiRequestError(
      body.error || fallbackMsg,
      res.status,
      body.code || 'VIDEO_FRAME_ANALYSIS_ERROR'
    );
  }

  if (!body.record || !body.videoAssessment) {
    throw new ApiRequestError(
      'Server returned incomplete video keyframe analysis response.',
      502,
      'INCOMPLETE_RESPONSE'
    );
  }

  return {
    videoAssessment: body.videoAssessment,
    frameInsights: Array.isArray(body.frameInsights) ? body.frameInsights : [],
    speechDetected: Boolean(body.speechDetected),
    spokenTranscript: typeof body.spokenTranscript === 'string' ? body.spokenTranscript : '',
    detectedLanguage: body.detectedLanguage || 'English',
    script: body.script || 'Latin',
    rtl: Boolean(body.rtl),
    englishTranslation: body.englishTranslation,
    record: body.record,
    persisted: Boolean(body.persisted),
    deduplicated: Boolean(body.deduplicated),
    persistenceWarning: body.persistenceWarning,
  };
}

export interface ServerAudioExtractionResponse {
  hasAudioStream: boolean;
  extracted: boolean;
  base64?: string;
  mimeType: 'audio/wav';
  durationSec: number;
  videoDurationSec?: number;
  sampleRate: number;
  sizeKB: number;
  hasAudibleSignal: boolean;
  reason: string;
  frames?: Array<{ timestamp: string; seconds: number; url: string }>;
}

export async function extractServerAudioWav16kHz(
  fileBlob: Blob,
  filename = 'video.mp4',
  options?: { includeFrames?: boolean }
): Promise<ServerAudioExtractionResponse | null> {
  try {
    const formData = new FormData();
    formData.append('file', fileBlob, filename);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 45000);
    const query = options?.includeFrames ? '?includeFrames=1' : '';
    let res: Response;
    try {
      res = await fetch(`/api/video/extract-audio${query}`, {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timer);
    }

    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as Partial<ServerAudioExtractionResponse>;
    return {
      hasAudioStream: Boolean(json.hasAudioStream),
      extracted: Boolean(json.extracted),
      base64: typeof json.base64 === 'string' ? json.base64 : undefined,
      mimeType: 'audio/wav',
      durationSec: Number(json.durationSec) || 0,
      videoDurationSec: Number(json.videoDurationSec) || undefined,
      sampleRate: Number(json.sampleRate) || 16000,
      sizeKB: Number(json.sizeKB) || 0,
      hasAudibleSignal: Boolean(json.hasAudibleSignal),
      reason: json.reason || 'FFmpeg server extraction checked video container.',
      frames: Array.isArray(json.frames) ? json.frames : undefined,
    };
  } catch {
    return null;
  }
}

export async function submitTextToFastApi(
  baseUrl: string,
  payload: {
    text: string;
    language: LanguageSelection;
    detectedLanguage: NewsLanguage;
    translateToEnglish: boolean;
  }
): Promise<AnalysisRecord> {
  const result = await analyzeTextLive(baseUrl, {
    ...payload,
    saveRecord: true,
  });
  return result.record;
}

export async function submitUrlToFastApi(
  baseUrl: string,
  payload: {
    url: string;
    language: LanguageSelection;
    translateToEnglish: boolean;
  }
): Promise<AnalysisRecord> {
  const result = await analyzeUrlLive(baseUrl, {
    ...payload,
    saveRecord: true,
  });
  return result.record;
}

export async function submitMediaToFastApi(
  baseUrl: string,
  endpoint: 'image' | 'video' | 'screen-recording',
  file: File,
  options?: {
    language?: LanguageSelection;
    translateToEnglish?: boolean;
    videoUrl?: string;
  }
): Promise<AnalysisRecord> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const formData = new FormData();
  formData.append('file', file);

  const lang = options?.language || 'Auto';
  formData.append('auto_detect', String(lang === 'Auto'));
  if (lang !== 'Auto') {
    const meta = LANGUAGE_REGISTRY[lang];
    formData.append('language', meta.iso639_1);
    formData.append('ocr_language', meta.ocrCode);
    formData.append('asr_language', meta.asrCode);
  } else {
    formData.append('language', 'auto');
    formData.append('ocr_language', 'eng+tel+hin+tam+kan+mal+mar+ben+guj+pan+urd');
    formData.append('asr_language', 'auto');
  }

  formData.append('translate_to_english', String(Boolean(options?.translateToEnglish)));
  if (options?.videoUrl) {
    formData.append('video_url', options.videoUrl);
  }

  const target = isBuiltInExpressUrl(cleanUrl)
    ? `/api/v1/analyze/${endpoint}`
    : `${cleanUrl}/api/v1/analyze/${endpoint}`;
  const res = await fetch(target, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const errText = (body as { error?: string }).error || `${target} returned HTTP ${res.status}`;
    if (res.status === 413) {
      throw new Error(`HTTP 413 Payload Too Large: Hosting proxy limits raw video uploads to ~32MB. Automatically falling back to browser-side keyframe extraction.`);
    }
    throw new Error(errText);
  }
  return res.json();
}

export async function submitVideoUrlToFastApi(
  baseUrl: string,
  payload: {
    videoUrl: string;
    language: LanguageSelection;
    translateToEnglish: boolean;
  }
): Promise<AnalysisRecord> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const target = isBuiltInExpressUrl(cleanUrl)
    ? '/api/v1/analyze/video-url'
    : `${cleanUrl}/api/v1/analyze/video-url`;
  const res = await fetch(target, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      video_url: payload.videoUrl,
      auto_detect: payload.language === 'Auto',
      asr_language:
        payload.language === 'Auto'
          ? 'auto'
          : LANGUAGE_REGISTRY[payload.language].asrCode,
      translate_to_english: payload.translateToEnglish,
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      (body as { error?: string }).error || `${target} returned HTTP ${res.status}`
    );
  }
  return res.json();
}

export async function translateTextViaFastApi(
  baseUrl: string,
  payload: { text: string; sourceLanguage: NewsLanguage }
): Promise<{ translatedText: string; engine: string }> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  if (isBuiltInExpressUrl(cleanUrl)) {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: payload.text,
        sourceLanguage: payload.sourceLanguage,
        targetLanguage: 'English',
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      translatedText?: string;
      engine?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(body.error || `/api/translate returned HTTP ${res.status}`);
    }
    return {
      translatedText: body.translatedText || '',
      engine: body.engine || 'Gemini API (gemini-3.1-flash-lite)',
    };
  }

  const res = await fetch(`${cleanUrl}/api/v1/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: payload.text,
      source_language: LANGUAGE_REGISTRY[payload.sourceLanguage].iso639_1,
      target_language: 'en',
    }),
  });
  if (!res.ok) {
    throw new Error(`FastAPI /api/v1/translate returned HTTP ${res.status}`);
  }
  return res.json();
}

export async function fetchLanguageAnalyticsFromFastApi(
  baseUrl: string
): Promise<Record<string, unknown>> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const target = isBuiltInExpressUrl(cleanUrl)
    ? '/api/v1/analytics/languages'
    : `${cleanUrl}/api/v1/analytics/languages`;
  const res = await fetch(target);
  if (!res.ok) {
    throw new Error(`${target} returned HTTP ${res.status}`);
  }
  return res.json();
}

export async function fetchLanguageReportFromFastApi(
  baseUrl: string,
  language: NewsLanguage
): Promise<Record<string, unknown>> {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const iso = LANGUAGE_REGISTRY[language].iso639_1;
  const target = isBuiltInExpressUrl(cleanUrl)
    ? `/api/v1/reports/language/${iso}`
    : `${cleanUrl}/api/v1/reports/language/${iso}`;
  const res = await fetch(target);
  if (!res.ok) {
    throw new Error(`${target} returned HTTP ${res.status}`);
  }
  return res.json();
}

export const FASTAPI_ENDPOINTS_SPEC = [
  { method: 'GET', path: '/api/health', purpose: 'Express, Gemini API & Firestore connectivity verification' },
  { method: 'POST', path: '/api/analyze/text', purpose: 'Multilingual Unicode preprocessing, Gemini analysis & optional Firestore save' },
  { method: 'POST', path: '/api/v1/analyze/text', purpose: 'FastAPI-compatible multilingual text classification & script telemetry endpoint' },
  { method: 'POST', path: '/api/analyze/url', purpose: 'Public URL extraction, SSRF protection, Gemini analysis & optional Firestore save' },
  { method: 'POST', path: '/api/analyze/image', purpose: 'Gemini Vision OCR extraction, language detection, claims & risk analysis' },
  { method: 'POST', path: '/api/analyze/video-frames', purpose: 'Gemini Vision multimodal assessment across decoded video keyframes & optional transcript' },
  { method: 'POST', path: '/api/translate', purpose: 'Multilingual translation into English via Gemini API (11 languages)' },
  { method: 'GET', path: '/api/records', purpose: 'List persisted user analysis records from Firebase Firestore' },
  { method: 'POST', path: '/api/records', purpose: 'Save / deduplicate an analysis record in Firebase Firestore' },
  { method: 'PATCH', path: '/api/records/:id', purpose: 'Update editable metadata fields (title, category, notes, translation)' },
  { method: 'DELETE', path: '/api/records/:id', purpose: 'Delete a persisted analysis record from Firestore' },
];
