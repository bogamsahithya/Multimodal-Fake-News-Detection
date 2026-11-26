import React, { useMemo, useState } from 'react';
import {
  Link2,
  Globe,
  AlertTriangle,
  Play,
  XCircle,
  Lock,
  FileWarning,
  ShieldOff,
  ServerOff,
  CheckCircle2,
  LogIn,
  ShieldBan,
} from 'lucide-react';
import {
  AnalysisRecord,
  FastApiConnectionState,
  LanguageSelection,
  NewsCategory,
} from '../types/analysis';
import { LanguageSelector } from '../components/shared/LanguageSelector';
import {
  analyzeTextLive,
  analyzeUrlLive,
  ApiRequestError,
  isBuiltInExpressUrl,
} from '../services/fastApiClient';
import {
  detectLanguageDetails,
  preprocessTextClient,
} from '../utils/textProcessing';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../utils/languageSupport';
import {
  UrlPipelineTracker,
  UrlPipelineStage,
  INITIAL_URL_PIPELINE,
} from '../components/url-analyzer/UrlPipelineTracker';
import { UrlExtractedPreview } from '../components/url-analyzer/UrlExtractedPreview';
import { UrlAnalysisResults } from '../components/url-analyzer/UrlAnalysisResults';
import {
  buildArticleSummary,
  extractClaimsFromText,
  ExtractedArticleData,
  inspectLinguisticCues,
  SAMPLE_URL_PRESETS,
  SampleUrlPreset,
  UrlAnalysisOutput,
  UrlExtractionErrorType,
  validateArticleUrl,
} from '../components/url-analyzer/urlExtractionUtils';

import type { SaveRecordOutcome } from '../services/recordsApi';

interface UrlAnalyzerPageProps {
  connection: FastApiConnectionState;
  onSaveRecord: (
    record: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ) => Promise<SaveRecordOutcome>;
  savedIds: Set<string>;
  isSignedIn?: boolean;
  onSignIn?: () => void;
}

interface ExtractionErrorState {
  type: UrlExtractionErrorType;
  code?: string;
  title: string;
  detail: string;
  httpStatus?: number;
  mimeType?: string;
}

const ERROR_TITLES: Record<UrlExtractionErrorType, string> = {
  invalid_url: 'Invalid URL Format',
  private_blocked: 'Private / Local Network URL Blocked (SSRF Protection)',
  inaccessible: 'Inaccessible URL / Network or DNS Failure',
  blocked: 'Website Blocked Access (HTTP 401 / 403 / Anti-Bot)',
  paywall: 'Paywall or Subscriber Gate Detected',
  unsupported_page: 'Unsupported Non-Article Page Type',
  insufficient_text: 'Insufficient Extracted Text',
  extraction_failed: 'Article Extraction / AI Analysis Failed',
};

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) &&
    /^([a-z0-9-]+\.)+[a-z]{2,}(\/|\?|#|$)/i.test(trimmed)
  ) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export const UrlAnalyzerPage: React.FC<UrlAnalyzerPageProps> = ({
  connection,
  onSaveRecord,
  savedIds,
  isSignedIn,
  onSignIn,
}) => {
  const [urlInput, setUrlInput] = useState(SAMPLE_URL_PRESETS[0].url);
  const [category, setCategory] = useState<NewsCategory>(SAMPLE_URL_PRESETS[0].category);
  const [languageSelection, setLanguageSelection] =
    useState<LanguageSelection>('Auto');
  const [translateToEnglish, setTranslateToEnglish] = useState<boolean>(true);

  const [isExtracting, setIsExtracting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [stages, setStages] = useState<UrlPipelineStage[]>(INITIAL_URL_PIPELINE);
  const [extractionError, setExtractionError] =
    useState<ExtractionErrorState | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveWarning, setSaveWarning] = useState<boolean>(false);

  const [extractedArticle, setExtractedArticle] =
    useState<ExtractedArticleData | null>(null);
  const [originalSnapshot, setOriginalSnapshot] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const [analysisOutput, setAnalysisOutput] =
    useState<UrlAnalysisOutput | null>(null);

  const normalizedInput = useMemo(() => normalizeUrlInput(urlInput), [urlInput]);
  const liveValidation = useMemo(
    () => validateArticleUrl(normalizedInput),
    [normalizedInput]
  );

  const setStageList = (
    overrides: Partial<
      Record<
        UrlPipelineStage['id'],
        { status: UrlPipelineStage['status']; detail: string }
      >
    >
  ) => {
    setStages(
      INITIAL_URL_PIPELINE.map((base) => {
        const patch = overrides[base.id];
        return patch ? { ...base, status: patch.status, detail: patch.detail } : base;
      })
    );
  };

  const handleLoadPreset = (preset: SampleUrlPreset) => {
    setUrlInput(preset.url);
    setCategory(preset.category);
    setExtractionError(null);
    setSaveNotice(null);
    setSaveWarning(false);
  };

  const buildOutputFromLiveRecord = (
    liveRecord: AnalysisRecord,
    article: ExtractedArticleData
  ): UrlAnalysisOutput => {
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
    const score =
      ([isHttps, hasAuthor, hasPublishDate, hasDescription, true].filter(Boolean)
        .length /
        5) *
      100;

    return {
      record: liveRecord,
      article,
      claims,
      linguisticCues,
      summary,
      evidenceStatus: {
        status:
          liveRecord.inferenceOrigin === 'gemini_live'
            ? `Real Gemini AI Assessment (${liveRecord.assessmentLabel || liveRecord.classification})`
            : 'FastAPI Verification Pipeline Active',
        detail: liveRecord.evidenceDisclaimer,
      },
      sourceAudit: {
        domain: article.domain,
        isHttps,
        hasAuthor,
        hasPublishDate,
        hasDescription,
        metadataCompleteness: Math.round(score),
      },
    };
  };

  const isGeminiFailureCode = (code?: string): boolean =>
    Boolean(
      code &&
        /^(GEMINI_|INVALID_GEMINI_JSON|MODEL_NOT_FOUND|MODEL_UNAVAILABLE|RESOURCE_EXHAUSTED|API_KEY_INVALID|PERMISSION_DENIED|EMPTY_RESPONSE|INCOMPLETE_RESPONSE)/.test(
          code
        )
    );

  const mapApiErrorToExtractionError = (err: unknown): ExtractionErrorState => {
    if (err instanceof ApiRequestError) {
      let type: UrlExtractionErrorType = 'extraction_failed';
      let title = ERROR_TITLES.extraction_failed;

      if (err.code === 'PRIVATE_IP_BLOCKED') {
        type = 'private_blocked';
        title = ERROR_TITLES.private_blocked;
      } else if (
        err.code === 'INVALID_URL' ||
        err.code === 'EMPTY_URL' ||
        err.code === 'URL_TOO_LONG' ||
        err.code === 'INVALID_PROTOCOL'
      ) {
        type = 'invalid_url';
        title = ERROR_TITLES.invalid_url;
      } else if (err.code === 'PAYWALL_DETECTED' || err.httpStatus === 402) {
        type = 'paywall';
        title = ERROR_TITLES.paywall;
      } else if (isGeminiFailureCode(err.code)) {
        type = 'extraction_failed';
        if (err.code === 'GEMINI_TIMEOUT') {
          title = 'Gemini AI Analysis Timed Out (Please Retry)';
        } else if (err.code === 'MODEL_UNAVAILABLE') {
          title = 'Gemini AI Model Temporarily Busy (Retry Available)';
        } else if (err.code === 'RESOURCE_EXHAUSTED') {
          title = 'Gemini AI Quota Reached (Try Again Shortly)';
        } else if (err.code === 'API_KEY_INVALID' || err.code === 'GEMINI_KEY_MISSING' || err.code === 'PERMISSION_DENIED') {
          title = 'Gemini API Key / Permission Error';
        } else {
          title = 'Gemini AI Analysis Error (Article Stage)';
        }
      } else if (
        err.code === 'ACCESS_BLOCKED' ||
        err.httpStatus === 401 ||
        err.httpStatus === 403 ||
        err.httpStatus === 429 ||
        err.status === 403
      ) {
        type = 'blocked';
        title = ERROR_TITLES.blocked;
      } else if (err.code === 'UNSUPPORTED_PAGE_TYPE' || err.httpStatus === 415 || err.status === 413) {
        type = 'unsupported_page';
        title = err.status === 413 ? 'Web Page Exceeded 2 MB Extraction Limit' : ERROR_TITLES.unsupported_page;
      } else if (
        err.code === 'INSUFFICIENT_ARTICLE_TEXT' ||
        err.httpStatus === 422
      ) {
        type = 'insufficient_text';
        title = ERROR_TITLES.insufficient_text;
      } else if (
        err.code === 'DNS_RESOLUTION_FAILED' ||
        err.code === 'URL_TIMEOUT' ||
        err.code === 'URL_FETCH_FAILED' ||
        err.code === 'URL_INACCESSIBLE' ||
        err.code === 'TOO_MANY_REDIRECTS' ||
        err.code === 'NETWORK_ERROR' ||
        err.httpStatus === 404 ||
        err.httpStatus === 504
      ) {
        type = 'inaccessible';
        title = ERROR_TITLES.inaccessible;
      } else if (err.code === 'AUTH_REQUIRED') {
        type = 'blocked';
        title = 'Sign-In Required for Live URL Extraction & Firestore Persistence';
      }

      return {
        type,
        code: err.code,
        title,
        detail: `${err.message} No fallback article text or prediction was fabricated.`,
        httpStatus: err.httpStatus,
        mimeType: err.mimeType,
      };
    }

    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        type: 'inaccessible',
        code: 'URL_TIMEOUT',
        title: 'Request Timed Out',
        detail: 'The server request exceeded the timeout window. Please retry or test another public article URL.',
      };
    }

    const msg =
      err instanceof Error ? err.message : 'Article extraction or analysis failed.';
    return {
      type: 'extraction_failed',
      title: ERROR_TITLES.extraction_failed,
      detail: `${msg}. Extraction stopped without fabricating fallback content.`,
    };
  };

  const applyLiveResponse = async (
    res: Awaited<ReturnType<typeof analyzeUrlLive>>,
    parsedUrl: URL,
    isExpress: boolean
  ) => {
    const ext = res.extractedArticle;
    const liveArticle: ExtractedArticleData = {
      url: ext.url || parsedUrl.toString(),
      finalUrl: ext.finalUrl || parsedUrl.toString(),
      domain: ext.domain || parsedUrl.hostname,
      publisher: ext.publisher || ext.domain || parsedUrl.hostname,
      protocol: ext.protocol || parsedUrl.protocol.replace(':', '').toUpperCase(),
      pathname: ext.pathname || parsedUrl.pathname || '/',
      title: ext.title,
      author: ext.author || 'Not specified',
      publishedDate: ext.publishedDate || 'Not specified',
      description: ext.description || '',
      body: ext.body,
      language: ext.language,
      detectedScript: ext.detectedScript,
      rtl: ext.rtl,
      englishTranslation: ext.englishTranslation,
      status: 'Accessible',
      origin: isExpress ? 'express_gemini' : 'fastapi_live',
      httpStatus: ext.httpStatus,
      mimeType: ext.mimeType,
      extractionMethod: ext.extractionMethod,
    };

    const prep =
      res.record.preprocessing || preprocessTextClient(liveArticle.body);

    setExtractedArticle(liveArticle);
    setOriginalSnapshot({ title: liveArticle.title, body: liveArticle.body });
    setAnalysisOutput(buildOutputFromLiveRecord(res.record, liveArticle));
    const saveOutcome = await onSaveRecord(res.record, {
      alreadyPersisted: res.persisted,
    });

    if (res.deduplicated) {
      setSaveWarning(false);
      setSaveNotice(
        `Matched existing persisted URL record (${res.record.id}) in Firebase Firestore — duplicate entry avoided.`
      );
    } else if (saveOutcome.storageOrigin === 'firestore') {
      setSaveWarning(false);
      setSaveNotice(
        `Real Gemini AI URL analysis complete and saved to Firebase Firestore (ID: ${res.record.id}).`
      );
    } else if (saveOutcome.storageOrigin === 'local_fallback') {
      setSaveWarning(true);
      setSaveNotice(
        `Real Gemini AI URL analysis succeeded (record ${res.record.id}). Saved in UID-scoped browser localStorage fallback only — NOT saved in Firestore.${
          res.persistenceWarning ? ` (${res.persistenceWarning})` : ''
        }`
      );
    } else {
      setSaveWarning(false);
      setSaveNotice(
        `Real Gemini AI URL analysis complete (session only — sign in with Google above to persist record ${res.record.id}).`
      );
    }

    const fetchDetail =
      ext.extractionMethod === 'mediawiki_api_fallback'
        ? `MediaWiki API Fallback (HTTP ${ext.httpStatus})`
        : `HTTP ${ext.httpStatus} (${ext.mimeType || 'text/html'})`;

    setStageList({
      url_validation: {
        status: 'completed',
        detail: `Public HTTPS/HTTP verified (${liveArticle.domain})`,
      },
      article_fetching: {
        status: 'completed',
        detail: fetchDetail,
      },
      metadata_extraction: {
        status: 'completed',
        detail: `${liveArticle.publisher || liveArticle.domain} metadata parsed`,
      },
      language_detection: {
        status: 'completed',
        detail: `${ext.language} (${ext.detectedScript})`,
      },
      content_extraction: {
        status: 'completed',
        detail: `${prep.rawWordCount} words · ${prep.rawCharacterCount} chars`,
      },
      preprocessing: {
        status: 'completed',
        detail: `${prep.cleanedWordCount} tokens · ${res.record.claimCount} claims`,
      },
      ml_classification: {
        status: 'completed',
        detail: `${res.record.assessmentLabel || res.record.classification}${
          res.record.confidence !== null
            ? ` (${res.record.confidence.toFixed(1)}%)`
            : ''
        }`,
      },
      result_generation: {
        status: 'completed',
        detail: res.persisted
          ? 'Saved to Firestore & PDF/JSON ready'
          : 'Live report & exports ready',
      },
    });
  };

  const runGeminiOnSampleArticle = async (
    demoArticle: ExtractedArticleData,
    targetCategory: NewsCategory,
    stagePrefixLabel: string
  ) => {
    const prep = preprocessTextClient(demoArticle.body);
    setStageList({
      url_validation: {
        status: 'completed',
        detail: `Sample Demo URL (${demoArticle.domain})`,
      },
      article_fetching: {
        status: 'completed',
        detail: stagePrefixLabel,
      },
      metadata_extraction: {
        status: 'completed',
        detail: 'Title, author, date & description',
      },
      language_detection: {
        status: 'completed',
        detail: `${demoArticle.language} (${demoArticle.detectedScript})`,
      },
      content_extraction: {
        status: 'completed',
        detail: `${prep.rawWordCount} words · ${prep.rawCharacterCount} chars`,
      },
      preprocessing: {
        status: 'processing',
        detail: 'Normalizing Unicode text & claims...',
      },
      ml_classification: {
        status: 'processing',
        detail: 'Running Gemini AI assessment...',
      },
      result_generation: {
        status: 'idle',
        detail: 'Awaiting AI classification...',
      },
    });

    try {
      const liveRes = await analyzeTextLive(connection.baseUrl, {
        text: `Headline: ${demoArticle.title}\nPublisher: ${demoArticle.publisher || demoArticle.domain}\n\n${demoArticle.body}`,
        language: languageSelection,
        detectedLanguage: demoArticle.language,
        category: targetCategory,
        translateToEnglish,
        saveRecord: false,
      });

      const enrichedRecord: AnalysisRecord = {
        ...liveRes.record,
        contentType: 'url',
        title: demoArticle.title,
        source: demoArticle.domain,
        sourceUrl: demoArticle.url,
        excerpt: demoArticle.body,
        extractionStatus: 'Accessible',
        englishTranslation: liveRes.record.englishTranslation || demoArticle.englishTranslation,
      };

      const updatedArticle: ExtractedArticleData = {
        ...demoArticle,
        language: enrichedRecord.language,
        detectedScript: enrichedRecord.detectedScript || demoArticle.detectedScript,
        englishTranslation: enrichedRecord.englishTranslation,
      };

      setExtractedArticle(updatedArticle);
      setAnalysisOutput(buildOutputFromLiveRecord(enrichedRecord, updatedArticle));
      const saveOutcome = await onSaveRecord(enrichedRecord, { alreadyPersisted: false });

      if (saveOutcome.storageOrigin === 'firestore') {
        setSaveWarning(false);
        setSaveNotice(
          `Real Gemini AI analysis complete on sample article and saved to Firebase Firestore (ID: ${enrichedRecord.id}).`
        );
      } else if (saveOutcome.storageOrigin === 'local_fallback') {
        setSaveWarning(true);
        setSaveNotice(
          `Real Gemini AI analysis succeeded on sample article (${enrichedRecord.id}). Saved in UID-scoped browser localStorage fallback only.`
        );
      } else {
        setSaveWarning(false);
        setSaveNotice(
          `Real Gemini AI analysis complete on sample article (session only — sign in with Google above to persist ${enrichedRecord.id}).`
        );
      }

      const finalPrep = enrichedRecord.preprocessing || prep;
      setStageList({
        url_validation: {
          status: 'completed',
          detail: `Sample Demo URL (${demoArticle.domain})`,
        },
        article_fetching: {
          status: 'completed',
          detail: stagePrefixLabel,
        },
        metadata_extraction: {
          status: 'completed',
          detail: 'Title, author, date & meta',
        },
        language_detection: {
          status: 'completed',
          detail: `${updatedArticle.language} (${updatedArticle.detectedScript})`,
        },
        content_extraction: {
          status: 'completed',
          detail: `${finalPrep.rawWordCount} words · ${finalPrep.rawCharacterCount} chars`,
        },
        preprocessing: {
          status: 'completed',
          detail: `${finalPrep.cleanedWordCount} tokens · ${enrichedRecord.claimCount} claims`,
        },
        ml_classification: {
          status: 'completed',
          detail: `${enrichedRecord.assessmentLabel || enrichedRecord.classification}${
            enrichedRecord.confidence !== null
              ? ` (${enrichedRecord.confidence.toFixed(1)}%)`
              : ''
          }`,
        },
        result_generation: {
          status: 'completed',
          detail:
            saveOutcome.storageOrigin === 'firestore'
              ? 'Saved to Firestore & PDF/JSON ready'
              : 'Live Gemini report & PDF/JSON ready',
        },
      });
    } catch (err) {
      const mapped = mapApiErrorToExtractionError(err);
      setExtractionError(mapped);
      setStageList({
        url_validation: {
          status: 'completed',
          detail: `Sample Demo URL (${demoArticle.domain})`,
        },
        article_fetching: {
          status: 'completed',
          detail: stagePrefixLabel,
        },
        metadata_extraction: { status: 'completed', detail: 'Metadata intact' },
        language_detection: {
          status: 'completed',
          detail: `${demoArticle.language} (${demoArticle.detectedScript})`,
        },
        content_extraction: {
          status: 'completed',
          detail: `${prep.rawWordCount} words · ${prep.rawCharacterCount} chars`,
        },
        preprocessing: {
          status: 'completed',
          detail: `${prep.cleanedWordCount} tokens normalized`,
        },
        ml_classification: {
          status: 'error',
          detail: mapped.code || 'AI classification failed',
        },
        result_generation: {
          status: 'idle',
          detail: 'Error diagnostic displayed',
        },
      });
    }
  };

  const handleExtractArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    setExtractionError(null);
    setSaveNotice(null);
    setExtractedArticle(null);
    setOriginalSnapshot(null);
    setAnalysisOutput(null);

    const candidateUrl = normalizeUrlInput(urlInput);
    if (candidateUrl && candidateUrl !== urlInput.trim()) {
      setUrlInput(candidateUrl);
    }

    // 1. URL Validation
    const validation = validateArticleUrl(candidateUrl);
    if (!validation.valid || !validation.parsed || !validation.domain) {
      const reason = validation.reason || 'Malformed URL.';
      setExtractionError({
        type: 'invalid_url',
        title: ERROR_TITLES.invalid_url,
        detail: reason,
      });
      setStageList({
        url_validation: { status: 'error', detail: reason },
      });
      return;
    }

    const parsedUrl = validation.parsed;

    // 2. Client SSRF guard matching server firewall
    if (validation.isPrivateOrLocal) {
      const detail =
        'Private, loopback, link-local, or cloud metadata network hosts (e.g. localhost, 127.0.0.1, 169.254.169.254, 192.168.x.x) are blocked for security.';
      setExtractionError({
        type: 'private_blocked',
        code: 'PRIVATE_IP_BLOCKED',
        title: ERROR_TITLES.private_blocked,
        detail,
      });
      setStageList({
        url_validation: { status: 'error', detail: 'SSRF policy blocked private host' },
      });
      return;
    }

    // 3. Simulated Error Fixtures & Accessible Sample Fixtures
    const matchedPreset = SAMPLE_URL_PRESETS.find(
      (p) => p.url.toLowerCase() === parsedUrl.toString().toLowerCase()
    );

    if (matchedPreset && matchedPreset.kind === 'error') {
      const type = matchedPreset.errorType || 'extraction_failed';
      setExtractionError({
        type,
        title: ERROR_TITLES[type],
        detail:
          matchedPreset.errorDetail ||
          'Target sample URL simulates an extraction failure.',
        httpStatus: matchedPreset.httpStatus,
        mimeType: matchedPreset.mimeType,
      });

      setStageList({
        url_validation: {
          status: 'completed',
          detail: `Sample fixture (${parsedUrl.hostname})`,
        },
        article_fetching:
          type === 'blocked' || type === 'paywall'
            ? {
                status: 'error',
                detail: `HTTP ${matchedPreset.httpStatus || 403} restricted`,
              }
            : type === 'unsupported_page'
            ? {
                status: 'warning',
                detail: `MIME: ${matchedPreset.mimeType || 'binary'}`,
              }
            : { status: 'completed', detail: 'Sample stub loaded' },
        metadata_extraction:
          type === 'insufficient_text'
            ? { status: 'completed', detail: 'Minimal stub metadata' }
            : { status: 'error', detail: 'Aborted before body extraction' },
        language_detection: {
          status: 'idle',
          detail: 'Skipped — no valid text',
        },
        content_extraction:
          type === 'insufficient_text'
            ? { status: 'error', detail: 'Below 15-word minimum threshold' }
            : { status: 'idle', detail: 'No accessible text' },
        preprocessing: { status: 'idle', detail: 'Skipped' },
        ml_classification: { status: 'idle', detail: 'Skipped' },
        result_generation: { status: 'idle', detail: 'Error diagnostic displayed' },
      });
      return;
    }

    if (matchedPreset && matchedPreset.kind === 'accessible') {
      const detected = detectLanguageDetails(
        `${matchedPreset.title}\n${matchedPreset.body}`
      );
      const activeLang =
        languageSelection === 'Auto' ? detected.language : languageSelection;
      const langMeta = LANGUAGE_REGISTRY[activeLang];

      const demoArticle: ExtractedArticleData = {
        url: parsedUrl.toString(),
        finalUrl: parsedUrl.toString(),
        domain: parsedUrl.hostname,
        publisher: parsedUrl.hostname,
        protocol: parsedUrl.protocol.replace(':', '').toUpperCase(),
        pathname: parsedUrl.pathname || '/',
        title: matchedPreset.title,
        author: matchedPreset.author,
        publishedDate: matchedPreset.publishedDate,
        description: matchedPreset.description,
        body: matchedPreset.body,
        language: activeLang,
        detectedScript: langMeta.script,
        rtl: isRtlLanguage(activeLang),
        englishTranslation: matchedPreset.englishTranslation,
        status: 'Accessible',
        origin: 'sample_demo',
        httpStatus: 200,
      };

      setExtractedArticle(demoArticle);
      setOriginalSnapshot({ title: demoArticle.title, body: demoArticle.body });
      setIsExtracting(true);
      try {
        await runGeminiOnSampleArticle(
          demoArticle,
          category || matchedPreset.category,
          'Sample Demo Article loaded'
        );
      } finally {
        setIsExtracting(false);
      }
      return;
    }

    // 4. Live Server-Side URL Extraction & Gemini Analysis
    const isExpress = isBuiltInExpressUrl(connection.baseUrl);
    setIsExtracting(true);
    setStageList({
      url_validation: {
        status: 'completed',
        detail: `Valid public URL: ${parsedUrl.hostname}`,
      },
      article_fetching: {
        status: 'processing',
        detail: isExpress
          ? `Server fetching ${parsedUrl.hostname} with SSRF checks...`
          : `Requesting ${parsedUrl.hostname} via FastAPI...`,
      },
      metadata_extraction: { status: 'idle', detail: 'Waiting for HTML...' },
      language_detection: { status: 'idle', detail: 'Waiting for text...' },
      content_extraction: { status: 'idle', detail: 'Waiting for parser...' },
      preprocessing: { status: 'idle', detail: 'Waiting for Unicode copy...' },
      ml_classification: { status: 'idle', detail: 'Waiting for Gemini AI...' },
      result_generation: { status: 'idle', detail: 'Waiting for persistence...' },
    });

    try {
      const liveRes = await analyzeUrlLive(connection.baseUrl, {
        url: parsedUrl.toString(),
        language: languageSelection,
        category,
        translateToEnglish,
        saveRecord: true,
      });
      await applyLiveResponse(liveRes, parsedUrl, isExpress);
    } catch (err) {
      const mapped = mapApiErrorToExtractionError(err);
      setExtractionError(mapped);

      if (mapped.type === 'invalid_url' || mapped.type === 'private_blocked') {
        setStageList({
          url_validation: {
            status: 'error',
            detail: mapped.code || 'URL validation rejected',
          },
          article_fetching: { status: 'idle', detail: 'Skipped' },
          metadata_extraction: { status: 'idle', detail: 'Skipped' },
          language_detection: { status: 'idle', detail: 'Skipped' },
          content_extraction: { status: 'idle', detail: 'Skipped' },
          preprocessing: { status: 'idle', detail: 'Skipped' },
          ml_classification: { status: 'idle', detail: 'Skipped' },
          result_generation: { status: 'idle', detail: 'Aborted cleanly' },
        });
      } else if (mapped.type === 'insufficient_text') {
        setStageList({
          url_validation: {
            status: 'completed',
            detail: `Valid public URL: ${parsedUrl.hostname}`,
          },
          article_fetching: {
            status: 'completed',
            detail: `HTTP ${mapped.httpStatus || 200} fetched`,
          },
          metadata_extraction: {
            status: 'completed',
            detail: 'HTML headers parsed',
          },
          language_detection: { status: 'idle', detail: 'Skipped — insufficient text' },
          content_extraction: {
            status: 'error',
            detail: mapped.code || 'Below minimum readable threshold',
          },
          preprocessing: { status: 'idle', detail: 'Skipped' },
          ml_classification: { status: 'idle', detail: 'Skipped' },
          result_generation: { status: 'idle', detail: 'Error diagnostic displayed' },
        });
      } else if (mapped.type === 'unsupported_page') {
        setStageList({
          url_validation: {
            status: 'completed',
            detail: `Valid public URL: ${parsedUrl.hostname}`,
          },
          article_fetching: {
            status: 'warning',
            detail: `MIME: ${mapped.mimeType || 'non-HTML'}`,
          },
          metadata_extraction: {
            status: 'error',
            detail: mapped.code || 'Unsupported document type',
          },
          language_detection: { status: 'idle', detail: 'Skipped' },
          content_extraction: { status: 'idle', detail: 'Skipped' },
          preprocessing: { status: 'idle', detail: 'Skipped' },
          ml_classification: { status: 'idle', detail: 'Skipped' },
          result_generation: { status: 'idle', detail: 'Error diagnostic displayed' },
        });
      } else if (isGeminiFailureCode(mapped.code)) {
        setStageList({
          url_validation: {
            status: 'completed',
            detail: `Valid public URL: ${parsedUrl.hostname}`,
          },
          article_fetching: {
            status: 'completed',
            detail: 'Public article retrieved',
          },
          metadata_extraction: {
            status: 'completed',
            detail: 'Metadata parsed',
          },
          language_detection: {
            status: 'completed',
            detail: 'Detected source script',
          },
          content_extraction: {
            status: 'completed',
            detail: 'Article body extracted',
          },
          preprocessing: {
            status: 'completed',
            detail: 'Unicode normalization complete',
          },
          ml_classification: {
            status: 'error',
            detail: mapped.code || 'Gemini AI error',
          },
          result_generation: { status: 'idle', detail: 'Error diagnostic displayed' },
        });
      } else {
        setStageList({
          url_validation: {
            status: 'completed',
            detail: `Valid syntax: ${parsedUrl.hostname}`,
          },
          article_fetching: {
            status: 'error',
            detail: `${mapped.code || 'Fetch failed'}${
              mapped.httpStatus ? ` (HTTP ${mapped.httpStatus})` : ''
            }`,
          },
          metadata_extraction: { status: 'idle', detail: 'Not reached' },
          language_detection: { status: 'idle', detail: 'Not reached' },
          content_extraction: { status: 'idle', detail: 'Not reached' },
          preprocessing: { status: 'idle', detail: 'Not reached' },
          ml_classification: { status: 'idle', detail: 'Not reached' },
          result_generation: { status: 'idle', detail: 'Error diagnostic displayed' },
        });
      }
    } finally {
      setIsExtracting(false);
    }
  };

  const handleAnalyzeExtractedContent = async () => {
    if (!extractedArticle) return;
    setExtractionError(null);
    setSaveNotice(null);
    setIsAnalyzing(true);

    const detected = detectLanguageDetails(
      `${extractedArticle.title}\n${extractedArticle.body}`
    );
    const activeLang =
      languageSelection === 'Auto' ? detected.language : languageSelection;
    const langMeta = LANGUAGE_REGISTRY[activeLang];
    const prep = preprocessTextClient(extractedArticle.body);

    // Run real Gemini AI on edited/reviewed Sample Demo article content too
    if (extractedArticle.origin === 'sample_demo') {
      try {
        await runGeminiOnSampleArticle(
          {
            ...extractedArticle,
            language: activeLang,
            detectedScript: langMeta.script,
            rtl: isRtlLanguage(activeLang),
          },
          category,
          'Edited sample content analyzed'
        );
      } finally {
        setIsAnalyzing(false);
      }
      return;
    }

    // Re-run real Gemini analysis with user's edited headline & body
    const isExpress = isBuiltInExpressUrl(connection.baseUrl);
    setStageList({
      url_validation: {
        status: 'completed',
        detail: `Valid public URL: ${extractedArticle.domain}`,
      },
      article_fetching: {
        status: 'completed',
        detail: 'Using extracted & edited article content',
      },
      metadata_extraction: {
        status: 'completed',
        detail: `${extractedArticle.publisher || extractedArticle.domain}`,
      },
      language_detection: {
        status: 'completed',
        detail: `${activeLang} (${langMeta.script})`,
      },
      content_extraction: {
        status: 'completed',
        detail: `${prep.rawWordCount} words · ${prep.rawCharacterCount} chars`,
      },
      preprocessing: {
        status: 'processing',
        detail: 'Running Unicode normalization...',
      },
      ml_classification: {
        status: 'processing',
        detail: 'Running Gemini AI assessment...',
      },
      result_generation: { status: 'idle', detail: 'Compiling report...' },
    });

    try {
      const liveRes = await analyzeUrlLive(connection.baseUrl, {
        url: extractedArticle.url,
        language: languageSelection,
        category,
        translateToEnglish,
        overrideTitle: extractedArticle.title,
        overrideBody: extractedArticle.body,
        overridePublisher: extractedArticle.publisher,
        overrideAuthor: extractedArticle.author,
        overridePublishedDate: extractedArticle.publishedDate,
        overrideDescription: extractedArticle.description,
        saveRecord: true,
      });

      await applyLiveResponse(liveRes, new URL(extractedArticle.url), isExpress);
    } catch (err) {
      const mapped = mapApiErrorToExtractionError(err);
      setExtractionError(mapped);
      setStageList({
        url_validation: {
          status: 'completed',
          detail: `Valid public URL: ${extractedArticle.domain}`,
        },
        article_fetching: { status: 'completed', detail: 'Extracted content retained' },
        metadata_extraction: { status: 'completed', detail: 'Metadata intact' },
        language_detection: {
          status: 'completed',
          detail: `${activeLang} (${langMeta.script})`,
        },
        content_extraction: {
          status: 'completed',
          detail: `${prep.rawWordCount} words`,
        },
        preprocessing: { status: 'completed', detail: 'Preprocessed locally' },
        ml_classification: {
          status: 'error',
          detail: mapped.code || 'AI classification failed',
        },
        result_generation: { status: 'idle', detail: 'Error diagnostic displayed' },
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const hasEdits = Boolean(
    extractedArticle &&
      originalSnapshot &&
      (extractedArticle.title !== originalSnapshot.title ||
        extractedArticle.body !== originalSnapshot.body)
  );

  const renderErrorIcon = (type: UrlExtractionErrorType) => {
    if (type === 'paywall') return <Lock className="w-5 h-5 text-red-600 shrink-0" />;
    if (type === 'private_blocked')
      return <ShieldBan className="w-5 h-5 text-red-600 shrink-0" />;
    if (type === 'blocked')
      return <ShieldOff className="w-5 h-5 text-red-600 shrink-0" />;
    if (type === 'unsupported_page')
      return <FileWarning className="w-5 h-5 text-amber-600 shrink-0" />;
    if (type === 'inaccessible')
      return <ServerOff className="w-5 h-5 text-red-600 shrink-0" />;
    if (type === 'insufficient_text')
      return <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />;
    return <XCircle className="w-5 h-5 text-red-600 shrink-0" />;
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Multilingual URL News Article Analyzer
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Fetch public news articles safely (with SSRF checks), extract publisher metadata &amp; original-script body across 11 languages, edit extracted content, analyze with Gemini AI, and persist results to Firestore.
          </p>
        </div>

        <div className="text-xs font-medium px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 shrink-0">
          Backend Engine:{' '}
          <strong className={connection.connected ? 'text-emerald-700' : 'text-amber-700'}>
            {connection.backendMode === 'external_fastapi'
              ? connection.connected
                ? 'External FastAPI Live'
                : 'External FastAPI Offline'
              : connection.connected
              ? `Express + Gemini (${connection.geminiModel || 'gemini-3.1-flash-lite'})`
              : 'Express /api Connecting'}
          </strong>
        </div>
      </div>

      {/* URL Input & Options Form */}
      <form
        onSubmit={handleExtractArticle}
        noValidate
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        {/* Sample / Demo URL Presets */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="article-url-input"
              className="text-xs font-semibold text-slate-800"
            >
              Public News Article URL (http:// or https://)
            </label>
            <span className="text-[11px] text-slate-500">
              Enter any public article URL above or test Sample / Demo Error Fixtures below
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_URL_PRESETS.map((preset) => {
              const isSelected =
                urlInput.trim().toLowerCase() === preset.url.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleLoadPreset(preset)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0B162C] text-white border-[#0B162C]'
                      : preset.kind === 'live'
                      ? 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900'
                      : preset.kind === 'error'
                      ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-900'
                      : 'border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Input + Category + Analyze Article CTA */}
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="article-url-input"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.bbc.com/news/... or any public news article URL"
              className="w-full pl-9 pr-3 py-2.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as NewsCategory)}
            className="px-3 py-2.5 text-sm border border-slate-300 rounded-md bg-white text-slate-800"
            aria-label="Article Category"
          >
            <option value="Politics">Politics</option>
            <option value="Health">Health</option>
            <option value="Finance">Finance</option>
            <option value="Science & Tech">Science &amp; Tech</option>
            <option value="Climate">Climate</option>
            <option value="Entertainment">Entertainment</option>
          </select>

          <button
            type="submit"
            disabled={isExtracting}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4" />
            {isExtracting ? 'Fetching & Analyzing...' : 'Analyze Article'}
          </button>
        </div>

        {/* Live Domain & Format Readout */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-md bg-slate-50 border border-slate-200 text-xs">
          {liveValidation.valid && liveValidation.domain ? (
            liveValidation.isPrivateOrLocal ? (
              <div className="flex items-center gap-2 text-red-800">
                <ShieldBan className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span>
                  SSRF Protection Warning: <strong>{liveValidation.domain}</strong> is a local or private network address and will be blocked.
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 text-slate-700">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <Globe className="w-3.5 h-3.5" />
                  Valid Public URL Format
                </span>
                <span className="font-mono">
                  Domain: <strong className="text-slate-900">{liveValidation.domain}</strong>
                </span>
                <span className="font-mono text-slate-500">
                  Protocol: {liveValidation.protocol}
                </span>
                <span className="font-mono text-slate-500 truncate max-w-xs">
                  Path: {liveValidation.parsed?.pathname || '/'}
                </span>
              </div>
            )
          ) : (
            <div className="flex items-center gap-2 text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{liveValidation.reason}</span>
            </div>
          )}
        </div>

        {/* Language Selector & Translation Option */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <LanguageSelector
            value={languageSelection}
            onChange={setLanguageSelection}
            detected={
              extractedArticle
                ? detectLanguageDetails(
                    `${extractedArticle.title}\n${extractedArticle.body}`
                  )
                : undefined
            }
            compact
          />

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={translateToEnglish}
              onChange={(e) => setTranslateToEnglish(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Generate English translation for non-English articles
          </label>
        </div>

        {saveNotice && !extractionError && (
          <div
            className={`flex items-center gap-2 text-xs rounded-md p-3 border ${
              saveWarning
                ? 'text-amber-900 bg-amber-50 border-amber-200'
                : 'text-emerald-900 bg-emerald-50 border-emerald-200'
            }`}
          >
            {saveWarning ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{saveNotice}</span>
          </div>
        )}
      </form>

      {/* Honest Extraction Error Diagnostic Card */}
      {extractionError && (
        <section className="bg-white border border-red-200 rounded-lg p-5 space-y-3">
          <div className="flex items-start gap-3">
            {renderErrorIcon(extractionError.type)}
            <div className="space-y-1 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {extractionError.title}
                </h2>
                <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                  {extractionError.httpStatus && (
                    <span>HTTP {extractionError.httpStatus}</span>
                  )}
                  {extractionError.mimeType && (
                    <span>MIME: {extractionError.mimeType}</span>
                  )}
                </div>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {extractionError.detail}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-slate-500">
                  Extraction integrity rule: No article content or classification was generated because the source failed retrieval or validation.
                </p>
                {extractionError.code === 'AUTH_REQUIRED' &&
                  !isSignedIn &&
                  onSignIn && (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B162C] hover:bg-blue-800 text-white text-xs font-semibold rounded-md cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Sign in with Google
                    </button>
                  )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 8-Stage URL Pipeline */}
      <UrlPipelineTracker stages={stages} />

      {/* Extracted Article Preview (Editable Headline & Body + Analyze Extracted Content Button) */}
      {extractedArticle && (
        <UrlExtractedPreview
          article={extractedArticle}
          languageSelection={languageSelection}
          onChangeLanguageSelection={setLanguageSelection}
          onChangeTitle={(nextTitle) =>
            setExtractedArticle((prev) =>
              prev ? { ...prev, title: nextTitle } : prev
            )
          }
          onChangeBody={(nextBody) =>
            setExtractedArticle((prev) => (prev ? { ...prev, body: nextBody } : prev))
          }
          hasEdits={hasEdits}
          onResetEdits={
            originalSnapshot
              ? () =>
                  setExtractedArticle((prev) =>
                    prev
                      ? {
                          ...prev,
                          title: originalSnapshot.title,
                          body: originalSnapshot.body,
                        }
                      : prev
                  )
              : undefined
          }
          onAnalyzeContent={handleAnalyzeExtractedContent}
          isAnalyzing={isAnalyzing}
          connection={connection}
        />
      )}

      {/* Analysis Results Section */}
      {analysisOutput && (
        <UrlAnalysisResults
          analysis={analysisOutput}
          connection={connection}
          onSaveToHistory={onSaveRecord}
          savedInHistory={savedIds.has(analysisOutput.record.id)}
        />
      )}
    </div>
  );
};

