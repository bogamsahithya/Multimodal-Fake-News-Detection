import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import multer from 'multer';

const execFileAsync = promisify(execFile);
import {
  analyzeContentWithGemini,
  analyzeImageWithGemini,
  analyzeVideoFramesWithGemini,
  type AiAssessmentLabel,
  GeminiServiceError,
  isGeminiConfigured,
  probeGeminiConnection,
  translateTextWithGemini,
  type VideoVerdictLabel,
} from './server/geminiClient.ts';
import {
  createOrDeduplicateUserRecord,
  deleteUserRecord,
  type FirestoreDiagnosticEntry,
  FirestoreHttpError,
  getFirebaseConfig,
  getRecentFirestoreDiagnostics,
  getUserRecordById,
  listUserRecords,
  type VerifiedUser,
  updateUserRecord,
  verifyFirebaseIdToken,
  verifyFirestoreHealth,
} from './server/firestoreRest.ts';
import {
  buildDeterministicRecordId,
  preprocessUnicodeTextServer,
  resolveSupportedLanguage,
  SERVER_LANGUAGE_REGISTRY,
} from './server/textPreprocessing.ts';
import {
  fetchAndExtractPublicArticle,
  UrlExtractionError,
  validatePublicUrlSafe,
} from './server/urlFetcher.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const MAX_TEXT_CHARS = 25000;

function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return '';
  }
  return authHeader.slice('Bearer '.length).trim();
}

function mapAssessmentToClassification(
  label: AiAssessmentLabel | string
): 'Fake Pattern' | 'Genuine Pattern' | 'Suspicious Pattern' {
  const norm = String(label || '').trim().toUpperCase();
  if (norm === 'GENUINE' || norm === 'LIKELY GENUINE') return 'Genuine Pattern';
  if (norm === 'SUSPICIOUS' || norm === 'LIKELY MISLEADING') return 'Suspicious Pattern';
  if (norm === 'FAKE' || norm === 'LIKELY FAKE') return 'Fake Pattern';
  return 'Suspicious Pattern';
}

function mapVideoVerdictToCorpusBucket(
  verdict: VideoVerdictLabel | string
): 'Fake Pattern' | 'Genuine Pattern' | 'Suspicious Pattern' | 'Pending ML Inference' {
  const norm = String(verdict || '').trim().toUpperCase();
  if (norm === 'GENUINE') return 'Genuine Pattern';
  if (norm === 'SUSPICIOUS') return 'Suspicious Pattern';
  if (norm === 'FAKE') return 'Fake Pattern';
  return 'Pending ML Inference';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '24mb' }));

  app.get('/api/health', async (req, res) => {
    const shouldProbeGemini = req.query.probeGemini === '1' || req.query.probeGemini === 'true';
    const [firestoreStatus, geminiProbe] = await Promise.all([
      verifyFirestoreHealth(),
      shouldProbeGemini ? probeGeminiConnection() : Promise.resolve(null),
    ]);

    const geminiConfigured = isGeminiConfigured();
    res.json({
      status: 'ok',
      backend: 'express-node',
      phase: 2,
      timestamp: new Date().toISOString(),
      supportedLanguages: ['en', 'te', 'hi', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'ur'],
      gemini: {
        configured: geminiConfigured,
        model: 'gemini-3.1-flash-lite',
        ...(geminiProbe ? { probe: geminiProbe } : {}),
      },
      firestore: firestoreStatus,
    });
  });

  const respondFirestoreError = (res: express.Response, err: FirestoreHttpError) => {
    // Prevent nginx proxy_intercept_errors from stripping 403/502/503/504 JSON error bodies
    const safeStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
    res.status(safeStatus).json({
      error: err.message,
      code: err.code,
      upstreamStatus: err.status,
      ...(err.diagnostics ? { diagnostics: err.diagnostics } : {}),
    });
  };

  app.get('/api/records/diagnostics', (_req, res) => {
    const cfg = getFirebaseConfig();
    res.json({
      projectId: cfg?.projectId || null,
      databaseId: cfg?.firestoreDatabaseId || null,
      collection: 'analysisRecords',
      recentDiagnostics: getRecentFirestoreDiagnostics(),
    });
  });

  app.get('/api/records', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await verifyFirebaseIdToken(token);
      const records = await listUserRecords(token, user.uid);
      res.json({
        records,
        count: records.length,
        origin: 'firestore',
      });
    } catch (err) {
      if (err instanceof FirestoreHttpError) {
        respondFirestoreError(res, err);
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch Firestore records.',
      });
    }
  });

  app.post('/api/records', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await verifyFirebaseIdToken(token);
      const { record, deduplicated } = await createOrDeduplicateUserRecord(
        token,
        user.uid,
        req.body || {},
        user.claimsSummary
      );
      res.status(deduplicated ? 200 : 201).json({
        record,
        deduplicated,
        origin: 'firestore',
      });
    } catch (err) {
      if (err instanceof FirestoreHttpError) {
        respondFirestoreError(res, err);
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to persist record to Firestore.',
      });
    }
  });

  app.get('/api/records/:id', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await verifyFirebaseIdToken(token);
      const record = await getUserRecordById(token, req.params.id);
      if (record.ownerId !== user.uid) {
        throw new FirestoreHttpError('You do not own this record.', 403, 'PERMISSION_DENIED');
      }
      res.json({ record, origin: 'firestore' });
    } catch (err) {
      if (err instanceof FirestoreHttpError) {
        respondFirestoreError(res, err);
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to retrieve Firestore record.',
      });
    }
  });

  app.patch('/api/records/:id', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await verifyFirebaseIdToken(token);
      const record = await updateUserRecord(token, user.uid, req.params.id, req.body || {});
      res.json({ record, origin: 'firestore' });
    } catch (err) {
      if (err instanceof FirestoreHttpError) {
        respondFirestoreError(res, err);
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update Firestore record.',
      });
    }
  });

  app.delete('/api/records/:id', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = await verifyFirebaseIdToken(token);
      await deleteUserRecord(token, user.uid, req.params.id);
      res.json({ deleted: true, id: req.params.id });
    } catch (err) {
      if (err instanceof FirestoreHttpError) {
        respondFirestoreError(res, err);
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete Firestore record.',
      });
    }
  });

  app.post('/api/translate', async (req, res) => {
    try {
      const { text, sourceLanguage, source_language, targetLanguage, target_language } =
        req.body || {};
      const cleanText = typeof text === 'string' ? text.trim() : '';
      if (!cleanText) {
        res.status(400).json({ error: 'Text to translate cannot be empty.', code: 'EMPTY_TEXT' });
        return;
      }
      if (cleanText.length > MAX_TEXT_CHARS) {
        res.status(413).json({
          error: `Text exceeds maximum translation length of ${MAX_TEXT_CHARS} characters.`,
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }
      const result = await translateTextWithGemini({
        text: cleanText,
        sourceLanguage: sourceLanguage || source_language || 'auto',
        targetLanguage: targetLanguage || target_language || 'English',
      });
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Translation request failed.',
      });
    }
  });

  // Phase 2 Text Analysis Endpoint (Express + Gemini AI; persists to Firestore when authenticated)
  const handleAnalyzeText = async (req: express.Request, res: express.Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (typeof body.text !== 'string') {
        res.status(400).json({
          error: 'Invalid request payload: "text" must be a UTF-8 string.',
          code: 'INVALID_PAYLOAD',
        });
        return;
      }

      const rawText = body.text.trim();
      if (!rawText) {
        res.status(400).json({
          error: 'Text input cannot be empty.',
          code: 'EMPTY_TEXT',
        });
        return;
      }

      if (rawText.length > MAX_TEXT_CHARS) {
        res.status(413).json({
          error: `Submitted text (${rawText.length} characters) exceeds the ${MAX_TEXT_CHARS}-character limit.`,
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }

      const token = extractBearerToken(req.headers.authorization);
      let user: VerifiedUser | null = null;
      let authWarning: string | null = null;
      if (token) {
        try {
          user = await verifyFirebaseIdToken(token);
        } catch (authErr) {
          if (body.requireAuth === true) {
            throw authErr;
          }
          authWarning =
            authErr instanceof Error ? authErr.message : 'Firebase session token could not be verified.';
          console.warn(`[api/analyze/text] Optional auth verification skipped: ${authWarning}`);
        }
      } else if (body.requireAuth === true) {
        res.status(401).json({
          error: 'Authentication required. Sign in with Google to save records to Firebase Firestore.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }

      const requestedLang = typeof body.language === 'string' ? body.language : 'Auto';
      const translateToEnglish =
        body.translateToEnglish !== undefined
          ? Boolean(body.translateToEnglish)
          : body.translate_to_english !== undefined
          ? Boolean(body.translate_to_english)
          : true;
      const requestedCategory =
        typeof body.category === 'string' ? body.category : undefined;
      const shouldSave = Boolean(user && body.saveRecord !== false);

      const prep = preprocessUnicodeTextServer(rawText, requestedLang);
      const langMeta = SERVER_LANGUAGE_REGISTRY[prep.effectiveLanguage];

      const geminiResult = await analyzeContentWithGemini({
        mode: 'text',
        text: prep.normalizedText,
        detectedLanguage: prep.effectiveLanguage,
        detectedScript: langMeta.script,
        translateToEnglish,
        preferredCategory: requestedCategory,
      });

      const resolvedFinalLang =
        resolveSupportedLanguage(requestedLang) === 'Auto'
          ? resolveSupportedLanguage(geminiResult.detectedLanguage) === 'Auto'
            ? prep.effectiveLanguage
            : (resolveSupportedLanguage(geminiResult.detectedLanguage) as keyof typeof SERVER_LANGUAGE_REGISTRY)
          : prep.effectiveLanguage;

      const finalMeta = SERVER_LANGUAGE_REGISTRY[resolvedFinalLang];
      const recordId = buildDeterministicRecordId(
        'TXT',
        `${user?.uid || 'anon'}|${prep.normalizedText}|${resolvedFinalLang}|${geminiResult.suggestedCategory}`
      );
      const processingStatus = `${prep.summary.preprocessingStatus} · Analysis Complete`;
      const modelDisplay = `${geminiResult.model} (instruction-tuned zero-shot)`;

      const preparedFastApiPayload = {
        submittedToFastApi: false,
        status: 'Served via built-in Express + Gemini endpoint (or compatible with backend/main.py FastAPI)',
        endpoint: '/api/v1/analyze/text',
        text: prep.originalText,
        normalized_text: prep.normalizedText,
        language: requestedLang === 'Auto' ? 'auto' : finalMeta.iso639_1,
        auto_detect: resolveSupportedLanguage(requestedLang) === 'Auto',
        detected_language: resolvedFinalLang,
        detected_script: finalMeta.script,
        detection_confidence: prep.detected.confidence,
        translate_to_english: translateToEnglish,
        preprocessed_token_count: prep.summary.cleanedWordCount,
      };

      const candidateRecord: Record<string, unknown> = {
        id: recordId,
        title:
          geminiResult.headlineSummary ||
          prep.originalText.slice(0, 80) + (prep.originalText.length > 80 ? '…' : ''),
        contentType: 'text',
        category: geminiResult.suggestedCategory,
        language: resolvedFinalLang,
        detectedScript: finalMeta.script,
        source: 'Direct Multilingual Text Input',
        timestamp: geminiResult.analyzedAt,
        classification: mapAssessmentToClassification(geminiResult.assessmentLabel),
        assessmentLabel: geminiResult.assessmentLabel,
        confidence: geminiResult.confidence,
        sensationalismIndex: geminiResult.sensationalismScore,
        wordCount: prep.summary.rawWordCount,
        punctuationDensity: prep.punctuationDensity,
        claimCount: Math.max(1, geminiResult.extractedClaims.length),
        inferenceOrigin: 'gemini_live',
        extractionStatus: 'Extracted',
        excerpt: prep.originalText.slice(0, 20000),
        ...(geminiResult.englishTranslation
          ? { englishTranslation: geminiResult.englishTranslation.slice(0, 20000) }
          : {}),
        importantTokens: geminiResult.importantTokens,
        preprocessing: prep.summary,
        evidenceDisclaimer: geminiResult.factCheckBoundary.slice(0, 990),
        aiAnalysis: {
          assessmentLabel: geminiResult.assessmentLabel,
          confidence: geminiResult.confidence,
          explanation: geminiResult.explanation,
          supportingEvidence: geminiResult.supportingEvidence,
          extractedClaims: geminiResult.extractedClaims,
          namedEntities: geminiResult.namedEntities,
          datesFound: geminiResult.datesFound,
          numbersFound: geminiResult.numbersFound,
          suspiciousPhrases: geminiResult.suspiciousPhrases,
          riskIndicators: geminiResult.riskIndicators,
          normalizedText: prep.normalizedText.slice(0, 20000),
          factCheckBoundary: geminiResult.factCheckBoundary,
          aiModel: modelDisplay.slice(0, 100),
          analyzedAt: geminiResult.analyzedAt,
        },
      };

      let savedRecord = candidateRecord;
      let deduplicated = false;
      let persisted = false;
      let persistenceWarning: string | undefined = authWarning || undefined;
      let persistenceDiagnostics: FirestoreDiagnosticEntry | undefined;

      if (shouldSave && user) {
        try {
          const result = await createOrDeduplicateUserRecord(
            token,
            user.uid,
            candidateRecord,
            user.claimsSummary
          );
          savedRecord = result.record;
          deduplicated = result.deduplicated;
          persisted = true;
        } catch (persistErr) {
          persistenceWarning =
            persistErr instanceof Error
              ? persistErr.message
              : 'Firestore persistence failed.';
          if (persistErr instanceof FirestoreHttpError) {
            persistenceDiagnostics = persistErr.diagnostics;
          }
          console.warn(`[api/analyze/text] Non-fatal Firestore save error: ${persistenceWarning}`);
        }
      }

      res.json({
        classification: geminiResult.assessmentLabel,
        assessmentLabel: geminiResult.assessmentLabel,
        confidence: geminiResult.confidence,
        confidenceType: geminiResult.confidenceType,
        explanation: geminiResult.explanation,
        extractedClaims: geminiResult.extractedClaims,
        riskIndicators: geminiResult.riskIndicators,
        namedEntities: geminiResult.namedEntities,
        datesFound: geminiResult.datesFound,
        numbersFound: geminiResult.numbersFound,
        suspiciousPhrases: geminiResult.suspiciousPhrases,
        detectedLanguage: resolvedFinalLang,
        script: finalMeta.script,
        rtl: finalMeta.rtl,
        processingStatus,
        modelName: geminiResult.model,
        modelVersion: geminiResult.modelVersion,
        modelTrainedStatus: geminiResult.modelTrainedStatus,
        englishTranslation: geminiResult.englishTranslation,
        factCheckBoundary: geminiResult.factCheckBoundary,
        record: {
          ...savedRecord,
          preparedFastApiPayload,
        },
        persisted,
        deduplicated,
        ...(persistenceWarning ? { persistenceWarning } : {}),
        ...(persistenceDiagnostics ? { persistenceDiagnostics } : {}),
        persistenceStatus: persisted
          ? deduplicated
            ? 'Matched existing Firestore record'
            : 'Saved to Firebase Firestore'
          : persistenceWarning
          ? `Analysis succeeded, but Firestore persistence failed: ${persistenceWarning}`
          : 'Not persisted to Firestore (sign in with Google and send Firebase ID token to persist)',
      });
    } catch (err) {
      if (err instanceof FirestoreHttpError) {
        const safeStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
        res.status(safeStatus).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof GeminiServiceError) {
        const safeStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
        res.status(safeStatus).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Text analysis failed unexpectedly.',
        code: 'TEXT_ANALYSIS_ERROR',
      });
    }
  };

  app.post('/api/analyze/text', handleAnalyzeText);
  app.post('/api/v1/analyze/text', handleAnalyzeText);

  // Phase 2 URL Extraction & Analysis Endpoint (Express + Gemini AI; persists to Firestore when authenticated)
  const handleAnalyzeUrl = async (req: express.Request, res: express.Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (typeof body.url !== 'string' || !body.url.trim()) {
        res.status(400).json({
          error: 'Invalid request payload: "url" must be a non-empty HTTP or HTTPS URL.',
          code: 'EMPTY_URL',
        });
        return;
      }

      const rawUrl = body.url.trim();
      const validated = await validatePublicUrlSafe(rawUrl);

      const token = extractBearerToken(req.headers.authorization);
      let user: VerifiedUser | null = null;
      let authWarning: string | null = null;
      if (token) {
        try {
          user = await verifyFirebaseIdToken(token);
        } catch (authErr) {
          if (body.requireAuth === true) {
            throw authErr;
          }
          authWarning =
            authErr instanceof Error ? authErr.message : 'Firebase session token could not be verified.';
          console.warn(`[api/analyze/url] Optional auth verification skipped: ${authWarning}`);
        }
      } else if (body.requireAuth === true) {
        res.status(401).json({
          error: 'Authentication required. Sign in with Google to save URL analysis records to Firebase Firestore.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }

      const requestedLang = typeof body.language === 'string' ? body.language : 'Auto';
      const translateToEnglish =
        body.translateToEnglish !== undefined
          ? Boolean(body.translateToEnglish)
          : body.translate_to_english !== undefined
          ? Boolean(body.translate_to_english)
          : true;
      const requestedCategory =
        typeof body.category === 'string' ? body.category : undefined;
      const shouldSave = Boolean(user && body.saveRecord !== false);

      const overrideBody =
        typeof body.overrideBody === 'string' ? body.overrideBody.trim() : '';
      const overrideTitle =
        typeof body.overrideTitle === 'string' ? body.overrideTitle.trim() : '';

      let extracted;
      if (overrideBody) {
        const wordCount = overrideBody.split(/\s+/).length;
        if (overrideBody.length < 60 || wordCount < 15) {
          res.status(422).json({
            error: `Edited article text contains only ${wordCount} words (${overrideBody.length} chars). Provide at least 15 words and 60 characters.`,
            code: 'INSUFFICIENT_ARTICLE_TEXT',
          });
          return;
        }
        extracted = {
          url: rawUrl,
          finalUrl: validated.toString(),
          domain: validated.hostname,
          protocol: validated.protocol.replace(':', '').toUpperCase(),
          pathname: validated.pathname || '/',
          title: overrideTitle || `Article from ${validated.hostname}`,
          publisher:
            typeof body.overridePublisher === 'string' && body.overridePublisher.trim()
              ? body.overridePublisher.trim()
              : validated.hostname,
          author:
            typeof body.overrideAuthor === 'string' && body.overrideAuthor.trim()
              ? body.overrideAuthor.trim()
              : 'User-refined metadata',
          publishedDate:
            typeof body.overridePublishedDate === 'string' &&
            body.overridePublishedDate.trim()
              ? body.overridePublishedDate.trim()
              : 'Not specified',
          description:
            typeof body.overrideDescription === 'string'
              ? body.overrideDescription.trim()
              : '',
          body: overrideBody.slice(0, MAX_TEXT_CHARS),
          httpStatus: 200,
          mimeType: 'text/html',
          extractionMethod: 'html_scraper' as const,
        };
      } else {
        extracted = await fetchAndExtractPublicArticle(rawUrl);
      }

      const combinedForLang = `${extracted.title}\n${extracted.body}`;
      const prep = preprocessUnicodeTextServer(combinedForLang, requestedLang);
      const bodyOnlyPrep = preprocessUnicodeTextServer(extracted.body, requestedLang);
      const langMeta = SERVER_LANGUAGE_REGISTRY[prep.effectiveLanguage];

      const geminiResult = await analyzeContentWithGemini({
        mode: 'url',
        text: bodyOnlyPrep.normalizedText,
        title: extracted.title,
        sourceUrl: extracted.finalUrl,
        publisher: extracted.publisher,
        author: extracted.author,
        publishedDate: extracted.publishedDate,
        detectedLanguage: prep.effectiveLanguage,
        detectedScript: langMeta.script,
        translateToEnglish,
        preferredCategory: requestedCategory,
      });

      const resolvedFinalLang =
        resolveSupportedLanguage(requestedLang) === 'Auto'
          ? resolveSupportedLanguage(geminiResult.detectedLanguage) === 'Auto'
            ? prep.effectiveLanguage
            : (resolveSupportedLanguage(geminiResult.detectedLanguage) as keyof typeof SERVER_LANGUAGE_REGISTRY)
          : prep.effectiveLanguage;

      const finalMeta = SERVER_LANGUAGE_REGISTRY[resolvedFinalLang];
      const recordId = buildDeterministicRecordId(
        'URL',
        `${user?.uid || 'anon'}|${extracted.finalUrl}|${bodyOnlyPrep.normalizedText}|${resolvedFinalLang}|${geminiResult.suggestedCategory}`
      );
      const processingStatus = `${bodyOnlyPrep.summary.preprocessingStatus} · URL Extracted & Analyzed`;
      const modelDisplay = `${geminiResult.model} (instruction-tuned zero-shot)`;

      const preparedFastApiPayload = {
        submittedToFastApi: false,
        status: 'Served via built-in Express + Gemini endpoint (or compatible with backend/main.py FastAPI)',
        endpoint: '/api/v1/analyze/url',
        url: extracted.finalUrl,
        domain: extracted.domain,
        publisher: extracted.publisher,
        extracted_title: extracted.title,
        extracted_author: extracted.author,
        published_date: extracted.publishedDate,
        extracted_text: extracted.body,
        normalized_text: bodyOnlyPrep.normalizedText,
        language: requestedLang === 'Auto' ? 'auto' : finalMeta.iso639_1,
        auto_detect: resolveSupportedLanguage(requestedLang) === 'Auto',
        detected_language: resolvedFinalLang,
        detected_script: finalMeta.script,
        translate_to_english: translateToEnglish,
      };

      const candidateRecord: Record<string, unknown> = {
        id: recordId,
        title: extracted.title.slice(0, 480),
        contentType: 'url',
        category: geminiResult.suggestedCategory,
        language: resolvedFinalLang,
        detectedScript: finalMeta.script,
        source: extracted.domain,
        sourceUrl: extracted.finalUrl.slice(0, 1000),
        timestamp:
          extracted.publishedDate &&
          extracted.publishedDate !== 'Not specified' &&
          !Number.isNaN(Date.parse(extracted.publishedDate))
            ? new Date(extracted.publishedDate).toISOString()
            : geminiResult.analyzedAt,
        classification: mapAssessmentToClassification(geminiResult.assessmentLabel),
        assessmentLabel: geminiResult.assessmentLabel,
        confidence: geminiResult.confidence,
        sensationalismIndex: geminiResult.sensationalismScore,
        wordCount: bodyOnlyPrep.summary.rawWordCount,
        punctuationDensity: bodyOnlyPrep.punctuationDensity,
        claimCount: Math.max(1, geminiResult.extractedClaims.length),
        inferenceOrigin: 'gemini_live',
        extractionStatus: 'Accessible',
        excerpt: extracted.body.slice(0, 20000),
        ...(geminiResult.englishTranslation
          ? { englishTranslation: geminiResult.englishTranslation.slice(0, 20000) }
          : {}),
        importantTokens: geminiResult.importantTokens,
        preprocessing: bodyOnlyPrep.summary,
        evidenceDisclaimer: geminiResult.factCheckBoundary.slice(0, 990),
        aiAnalysis: {
          assessmentLabel: geminiResult.assessmentLabel,
          confidence: geminiResult.confidence,
          explanation: geminiResult.explanation,
          supportingEvidence: geminiResult.supportingEvidence,
          extractedClaims: geminiResult.extractedClaims,
          namedEntities: geminiResult.namedEntities,
          datesFound: geminiResult.datesFound,
          numbersFound: geminiResult.numbersFound,
          suspiciousPhrases: geminiResult.suspiciousPhrases,
          riskIndicators: geminiResult.riskIndicators,
          normalizedText: bodyOnlyPrep.normalizedText.slice(0, 20000),
          factCheckBoundary: geminiResult.factCheckBoundary,
          aiModel: modelDisplay.slice(0, 100),
          analyzedAt: geminiResult.analyzedAt,
          publisher: extracted.publisher,
          author: extracted.author,
          publishedDate: extracted.publishedDate,
          articleDescription: extracted.description,
        },
      };

      let savedRecord = candidateRecord;
      let deduplicated = false;
      let persisted = false;
      let persistenceWarning: string | undefined = authWarning || undefined;
      let persistenceDiagnostics: FirestoreDiagnosticEntry | undefined;

      if (shouldSave && user) {
        try {
          const result = await createOrDeduplicateUserRecord(
            token,
            user.uid,
            candidateRecord,
            user.claimsSummary
          );
          savedRecord = result.record;
          deduplicated = result.deduplicated;
          persisted = true;
        } catch (persistErr) {
          persistenceWarning =
            persistErr instanceof Error
              ? persistErr.message
              : 'Firestore persistence failed.';
          if (persistErr instanceof FirestoreHttpError) {
            persistenceDiagnostics = persistErr.diagnostics;
          }
          console.warn(`[api/analyze/url] Non-fatal Firestore save error: ${persistenceWarning}`);
        }
      }

      res.json({
        classification: geminiResult.assessmentLabel,
        assessmentLabel: geminiResult.assessmentLabel,
        confidence: geminiResult.confidence,
        confidenceType: geminiResult.confidenceType,
        explanation: geminiResult.explanation,
        extractedClaims: geminiResult.extractedClaims,
        riskIndicators: geminiResult.riskIndicators,
        detectedLanguage: resolvedFinalLang,
        script: finalMeta.script,
        rtl: finalMeta.rtl,
        processingStatus,
        modelName: geminiResult.model,
        modelVersion: geminiResult.modelVersion,
        modelTrainedStatus: geminiResult.modelTrainedStatus,
        englishTranslation: geminiResult.englishTranslation,
        factCheckBoundary: geminiResult.factCheckBoundary,
        record: {
          ...savedRecord,
          preparedFastApiPayload,
        },
        extractedArticle: {
          ...extracted,
          language: resolvedFinalLang,
          detectedScript: finalMeta.script,
          rtl: finalMeta.rtl,
          englishTranslation: geminiResult.englishTranslation,
          status: 'Accessible',
        },
        persisted,
        deduplicated,
        ...(persistenceWarning ? { persistenceWarning } : {}),
        ...(persistenceDiagnostics ? { persistenceDiagnostics } : {}),
        persistenceStatus: persisted
          ? deduplicated
            ? 'Matched existing Firestore record'
            : 'Saved to Firebase Firestore'
          : persistenceWarning
          ? `Analysis succeeded, but Firestore persistence failed: ${persistenceWarning}`
          : 'Not persisted to Firestore (sign in with Google and send Firebase ID token to persist)',
      });
    } catch (err) {
      if (err instanceof UrlExtractionError) {
        console.warn(
          `[api/analyze/url] code=${err.code} status=${err.status} upstreamHttp=${
            err.httpStatus ?? 'n/a'
          } message=${err.message}`
        );
        // Avoid returning raw 403/502/503/504 directly to nginx proxy_intercept_errors,
        // which strips JSON error bodies and substitutes HTML (/forbidden.html or /warmup.html).
        // Upstream HTTP status remains preserved in `httpStatus` and `code`.
        const safeApiStatus =
          err.status === 403
            ? 422
            : err.status === 502 || err.status === 503 || err.status === 504
            ? 424
            : err.status;
        res.status(safeApiStatus).json({
          error: err.message,
          code: err.code,
          httpStatus: err.httpStatus,
          mimeType: err.mimeType,
        });
        return;
      }
      if (err instanceof FirestoreHttpError) {
        const safeApiStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
        res.status(safeApiStatus).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof GeminiServiceError) {
        const safeApiStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
        res.status(safeApiStatus).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'URL analysis failed unexpectedly.',
        code: 'URL_ANALYSIS_ERROR',
      });
    }
  };

  app.post('/api/analyze/url', handleAnalyzeUrl);
  app.post('/api/v1/analyze/url', handleAnalyzeUrl);

  // Image OCR & Gemini Vision Analysis Endpoint
  const handleAnalyzeImage = async (req: express.Request, res: express.Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawDataUrl =
        typeof body.imageDataUrl === 'string'
          ? body.imageDataUrl.trim()
          : typeof body.imageBase64 === 'string'
          ? body.imageBase64.trim()
          : '';
      if (!rawDataUrl) {
        res.status(400).json({
          error: 'Image payload is required (imageDataUrl or imageBase64).',
          code: 'EMPTY_IMAGE',
        });
        return;
      }

      let imageBase64 = rawDataUrl;
      let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'image/jpeg';
      const dataUrlMatch = rawDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s);
      if (dataUrlMatch) {
        mimeType = dataUrlMatch[1];
        imageBase64 = dataUrlMatch[2];
      }

      const filename =
        typeof body.filename === 'string' && body.filename.trim()
          ? body.filename.trim().slice(0, 200)
          : 'uploaded-screenshot.jpg';
      const requestedLang = typeof body.language === 'string' ? body.language : 'Auto';
      const translateToEnglish =
        body.translateToEnglish !== undefined ? Boolean(body.translateToEnglish) : true;
      const requestedCategory =
        typeof body.category === 'string' ? body.category : undefined;
      const additionalText =
        typeof body.additionalText === 'string' ? body.additionalText.trim() : undefined;

      const token = extractBearerToken(req.headers.authorization);
      let user: VerifiedUser | null = null;
      let authWarning: string | null = null;
      if (token) {
        try {
          user = await verifyFirebaseIdToken(token);
        } catch (authErr) {
          authWarning =
            authErr instanceof Error ? authErr.message : 'Firebase session token could not be verified.';
        }
      }
      const shouldSave = Boolean(user && body.saveRecord !== false);

      const visionResult = await analyzeImageWithGemini({
        imageBase64,
        mimeType,
        filename,
        detectedLanguage: requestedLang,
        translateToEnglish,
        preferredCategory: requestedCategory,
        additionalText,
      });

      const prep = preprocessUnicodeTextServer(
        visionResult.extractedText,
        requestedLang === 'Auto' ? visionResult.detectedLanguage : requestedLang
      );

      const resolvedFinalLang =
        resolveSupportedLanguage(requestedLang) === 'Auto'
          ? resolveSupportedLanguage(visionResult.detectedLanguage) === 'Auto'
            ? prep.effectiveLanguage
            : (resolveSupportedLanguage(visionResult.detectedLanguage) as keyof typeof SERVER_LANGUAGE_REGISTRY)
          : prep.effectiveLanguage;

      const finalMeta = SERVER_LANGUAGE_REGISTRY[resolvedFinalLang];
      const recordId = buildDeterministicRecordId(
        'IMG',
        `${user?.uid || 'anon'}|${filename}|${prep.normalizedText}|${resolvedFinalLang}`
      );
      const processingStatus = `${prep.summary.preprocessingStatus} · Vision OCR & Analysis Complete`;
      const modelDisplay = `${visionResult.model} (multimodal vision OCR)`;

      const candidateRecord: Record<string, unknown> = {
        id: recordId,
        title: (visionResult.extractedHeadline || visionResult.headlineSummary || filename).slice(0, 480),
        contentType: 'image',
        category: visionResult.suggestedCategory,
        language: resolvedFinalLang,
        detectedScript: finalMeta.script,
        source: filename,
        timestamp: visionResult.analyzedAt,
        classification: mapAssessmentToClassification(visionResult.assessmentLabel),
        assessmentLabel: visionResult.assessmentLabel,
        confidence: visionResult.confidence,
        sensationalismIndex: visionResult.sensationalismScore,
        wordCount: prep.summary.rawWordCount,
        punctuationDensity: prep.punctuationDensity,
        claimCount: Math.max(1, visionResult.extractedClaims.length),
        inferenceOrigin: 'gemini_live',
        extractionStatus: 'Extracted',
        excerpt: visionResult.extractedText.slice(0, 20000),
        ...(visionResult.englishTranslation
          ? { englishTranslation: visionResult.englishTranslation.slice(0, 20000) }
          : {}),
        importantTokens: visionResult.importantTokens,
        preprocessing: prep.summary,
        evidenceDisclaimer: visionResult.factCheckBoundary.slice(0, 990),
        aiAnalysis: {
          assessmentLabel: visionResult.assessmentLabel,
          confidence: visionResult.confidence,
          explanation: visionResult.explanation,
          supportingEvidence: visionResult.supportingEvidence,
          extractedClaims: visionResult.extractedClaims,
          namedEntities: visionResult.namedEntities,
          datesFound: visionResult.datesFound,
          numbersFound: visionResult.numbersFound,
          suspiciousPhrases: visionResult.suspiciousPhrases,
          riskIndicators: visionResult.riskIndicators,
          normalizedText: prep.normalizedText.slice(0, 20000),
          factCheckBoundary: visionResult.factCheckBoundary,
          aiModel: modelDisplay.slice(0, 100),
          analyzedAt: visionResult.analyzedAt,
        },
      };

      let savedRecord = candidateRecord;
      let deduplicated = false;
      let persisted = false;
      let persistenceWarning: string | undefined = authWarning || undefined;
      let persistenceDiagnostics: FirestoreDiagnosticEntry | undefined;

      if (shouldSave && user) {
        try {
          const result = await createOrDeduplicateUserRecord(
            token,
            user.uid,
            candidateRecord,
            user.claimsSummary
          );
          savedRecord = result.record;
          deduplicated = result.deduplicated;
          persisted = true;
        } catch (persistErr) {
          persistenceWarning =
            persistErr instanceof Error ? persistErr.message : 'Firestore persistence failed.';
          if (persistErr instanceof FirestoreHttpError) {
            persistenceDiagnostics = persistErr.diagnostics;
          }
          console.warn(`[api/analyze/image] Non-fatal Firestore save error: ${persistenceWarning}`);
        }
      }

      res.json({
        classification: visionResult.assessmentLabel,
        assessmentLabel: visionResult.assessmentLabel,
        confidence: visionResult.confidence,
        detectedLanguage: resolvedFinalLang,
        script: finalMeta.script,
        rtl: finalMeta.rtl,
        processingStatus,
        modelName: visionResult.model,
        extractedText: {
          headline: visionResult.extractedHeadline,
          caption: visionResult.extractedCaption,
          claims: visionResult.extractedClaims.map((c) => c.claim),
          fullText: visionResult.extractedText,
          language: resolvedFinalLang,
          detectedScript: finalMeta.script,
          rtl: finalMeta.rtl,
          englishTranslation: visionResult.englishTranslation,
          hasReadableText: true,
        },
        extractedImage: {
          headline: visionResult.extractedHeadline,
          caption: visionResult.extractedCaption,
          body: visionResult.extractedText,
          claimsText: visionResult.extractedClaims.map((c) => c.claim).join('\n'),
          language: resolvedFinalLang,
          detectedScript: finalMeta.script,
          rtl: finalMeta.rtl,
          englishTranslation: visionResult.englishTranslation,
        },
        record: savedRecord,
        persisted,
        deduplicated,
        ...(persistenceWarning ? { persistenceWarning } : {}),
        ...(persistenceDiagnostics ? { persistenceDiagnostics } : {}),
      });
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        const safeApiStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
        res.status(safeApiStatus).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Image analysis failed unexpectedly.',
        code: 'IMAGE_ANALYSIS_ERROR',
      });
    }
  };

  app.post('/api/analyze/image', handleAnalyzeImage);
  app.post('/api/v1/analyze/image', handleAnalyzeImage);

  const upload = multer({
    limits: { fileSize: 250 * 1024 * 1024 },
    storage: multer.memoryStorage(),
  });

  // Multimodal Video Keyframe Vision Assessment Endpoint (real extracted frames + genuine optional transcript)
  const handleAnalyzeVideoFrames = async (req: express.Request, res: express.Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawFrames = Array.isArray(body.frames) ? body.frames : [];
      if (rawFrames.length === 0) {
        res.status(400).json({
          error: 'At least one decoded video keyframe image is required in "frames".',
          code: 'EMPTY_VIDEO_FRAMES',
        });
        return;
      }

      const frames = rawFrames
        .slice(0, 8)
        .map((item, idx) => {
          if (typeof item === 'string') {
            return {
              timestamp: `00:${String(idx * 4).padStart(2, '0')}`,
              seconds: idx * 4,
              mimeType: 'image/jpeg',
              imageBase64: item,
            };
          }
          const obj = (item || {}) as Record<string, unknown>;
          return {
            timestamp:
              typeof obj.timestamp === 'string' && obj.timestamp.trim()
                ? obj.timestamp.trim()
                : `00:${String(idx * 4).padStart(2, '0')}`,
            seconds: Number.isFinite(Number(obj.seconds)) ? Math.round(Number(obj.seconds)) : idx * 4,
            mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : 'image/jpeg',
            imageBase64:
              typeof obj.imageBase64 === 'string'
                ? obj.imageBase64
                : typeof obj.url === 'string'
                ? obj.url
                : typeof obj.imageDataUrl === 'string'
                ? obj.imageDataUrl
                : '',
          };
        })
        .filter((f) => f.imageBase64.trim().length > 0);

      if (frames.length === 0) {
        res.status(400).json({
          error: 'Provided keyframe entries do not contain valid base64 or data URL image payloads.',
          code: 'EMPTY_VIDEO_FRAMES',
        });
        return;
      }

      const filename =
        typeof body.filename === 'string' && body.filename.trim()
          ? body.filename.trim().slice(0, 240)
          : undefined;
      const sourceUrl =
        typeof body.sourceUrl === 'string' && /^https?:\/\//i.test(body.sourceUrl.trim())
          ? body.sourceUrl.trim().slice(0, 1000)
          : undefined;
      const durationSec = Number.isFinite(Number(body.durationSec))
        ? Math.max(0, Number(body.durationSec))
        : undefined;
      const cleanTranscript =
        typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 8000) : '';
      const requestedLang = typeof body.language === 'string' ? body.language : 'Auto';
      const translateToEnglish =
        body.translateToEnglish !== undefined ? Boolean(body.translateToEnglish) : true;
      const requestedCategory =
        typeof body.category === 'string' ? body.category : undefined;
      const resolvedContentType =
        body.contentType === 'screen_recording' ? 'screen_recording' : 'video';
      const audioBase64 =
        typeof body.audioBase64 === 'string' && body.audioBase64.trim().length > 32
          ? body.audioBase64.trim()
          : undefined;
      const audioMimeType =
        typeof body.audioMimeType === 'string' && body.audioMimeType.trim()
          ? body.audioMimeType.trim()
          : 'audio/wav';

      const token = extractBearerToken(req.headers.authorization);
      let user: VerifiedUser | null = null;
      let authWarning: string | null = null;
      if (token) {
        try {
          user = await verifyFirebaseIdToken(token);
        } catch (authErr) {
          authWarning =
            authErr instanceof Error ? authErr.message : 'Firebase session token could not be verified.';
        }
      }
      const shouldSave = Boolean(user && body.saveRecord !== false);

      const videoResult = await analyzeVideoFramesWithGemini({
        frames,
        ...(audioBase64 ? { audio: { mimeType: audioMimeType, data: audioBase64 } } : {}),
        filename,
        sourceUrl,
        durationSec,
        transcript: cleanTranscript || undefined,
        detectedLanguage: requestedLang,
        translateToEnglish,
        preferredCategory: requestedCategory,
      });

      const effectiveTranscript = cleanTranscript || videoResult.spokenTranscript || '';
      const combinedOcr = videoResult.frameInsights
        .map((fi) => fi.ocrText)
        .filter(Boolean)
        .join('\n');
      const textForPrep =
        effectiveTranscript ||
        combinedOcr ||
        videoResult.frameInsights.map((fi) => fi.visualObservation).join('\n') ||
        videoResult.explanation;

      const prep = preprocessUnicodeTextServer(
        textForPrep,
        requestedLang === 'Auto' ? videoResult.detectedLanguage : requestedLang
      );

      const resolvedFinalLang =
        resolveSupportedLanguage(requestedLang) === 'Auto'
          ? resolveSupportedLanguage(videoResult.detectedLanguage) === 'Auto'
            ? prep.effectiveLanguage
            : (resolveSupportedLanguage(videoResult.detectedLanguage) as keyof typeof SERVER_LANGUAGE_REGISTRY)
          : prep.effectiveLanguage;

      const finalMeta = SERVER_LANGUAGE_REGISTRY[resolvedFinalLang];
      const mediaSource = filename || sourceUrl || (resolvedContentType === 'screen_recording' ? 'Uploaded Screen Recording' : 'Uploaded Video');
      const recordId = buildDeterministicRecordId(
        resolvedContentType === 'screen_recording' ? 'SCR' : 'VID',
        `${user?.uid || 'anon'}|${mediaSource}|${frames.map((f) => f.timestamp).join(',')}|${effectiveTranscript.slice(0, 200)}`
      );

      // Strip base64 keyframeUrl before Firestore persistence to keep documents tiny and rule-compliant
      const sanitizedTimestamps = videoResult.frameInsights.map((fi) => ({
        timestamp: fi.timestamp,
        seconds: fi.seconds,
        language: resolvedFinalLang,
        ...(fi.ocrText ? { ocrText: fi.ocrText.slice(0, 2000) } : {}),
        ...(fi.speechText ? { speechText: fi.speechText.slice(0, 2000) } : {}),
        segmentLabel: fi.segmentLabel,
        confidence: null,
        notes: fi.visualObservation.slice(0, 500),
      }));

      const mappedRiskIndicators =
        videoResult.riskIndicators.length > 0
          ? videoResult.riskIndicators
          : videoResult.suspiciousIndicators.map((ind) => ({
              indicator: ind.slice(0, 200),
              severity: (videoResult.classification === 'FAKE'
                ? 'high'
                : videoResult.classification === 'SUSPICIOUS'
                ? 'medium'
                : 'low') as 'low' | 'medium' | 'high',
              rationale: 'Observed by Gemini AI Vision across extracted keyframes.',
            }));

      const combinedDisclaimer = [
        ...videoResult.limitations,
        videoResult.factCheckBoundary,
      ]
        .filter(Boolean)
        .join(' ')
        .slice(0, 990);

      const excerptText = (
        effectiveTranscript ||
        combinedOcr ||
        videoResult.frameInsights.map((fi) => `[${fi.timestamp}] ${fi.visualObservation}`).join('\n') ||
        videoResult.explanation
      ).slice(0, 20000);

      const modelDisplay = `${videoResult.model} (Gemini AI Multimodal Assessment)`;

      const preparedFastApiPayload = {
        submittedToFastApi: false,
        status: 'Served via built-in Express + Gemini Multimodal (/api/analyze/video-frames)',
        endpoint: '/api/analyze/video-frames',
        filename: mediaSource,
        duration_seconds: durationSec ? Math.round(durationSec) : undefined,
        frames_analyzed: frames.length,
        has_audio_track: Boolean(audioBase64),
        speech_detected: videoResult.speechDetected,
        has_audio_transcript: effectiveTranscript.length > 0,
        detected_language: resolvedFinalLang,
        detected_script: finalMeta.script,
        translate_to_english: translateToEnglish,
      };

      const aiAnalysisPayload: Record<string, unknown> = {
        assessmentLabel: videoResult.assessmentLabel,
        ...(videoResult.confidence !== null ? { confidence: videoResult.confidence } : {}),
        explanation: videoResult.explanation.slice(0, 5000),
        supportingEvidence: videoResult.supportingEvidence.slice(0, 20),
        extractedClaims: videoResult.extractedClaims.slice(0, 25),
        namedEntities: videoResult.namedEntities.slice(0, 40),
        datesFound: videoResult.datesFound.slice(0, 30),
        numbersFound: videoResult.numbersFound.slice(0, 40),
        suspiciousPhrases: videoResult.suspiciousPhrases.slice(0, 30),
        riskIndicators: mappedRiskIndicators.slice(0, 20),
        normalizedText: prep.normalizedText.slice(0, 20000),
        factCheckBoundary: [...videoResult.limitations, videoResult.factCheckBoundary]
          .filter(Boolean)
          .join(' | ')
          .slice(0, 1500),
        aiModel: modelDisplay.slice(0, 100),
        analyzedAt: videoResult.analyzedAt,
      };

      const candidateRecord: Record<string, unknown> = {
        id: recordId,
        title: (videoResult.headlineSummary || `${resolvedContentType === 'screen_recording' ? 'Screen Recording' : 'Video Analysis'}: ${mediaSource}`).slice(0, 480),
        contentType: resolvedContentType,
        category: videoResult.suggestedCategory,
        language: resolvedFinalLang,
        detectedScript: finalMeta.script,
        source: mediaSource.slice(0, 300),
        ...(sourceUrl ? { sourceUrl } : {}),
        timestamp: videoResult.analyzedAt,
        classification: mapVideoVerdictToCorpusBucket(videoResult.classification),
        assessmentLabel: videoResult.assessmentLabel,
        confidence: videoResult.confidence,
        sensationalismIndex: videoResult.sensationalismScore,
        wordCount: effectiveTranscript ? prep.summary.rawWordCount : combinedOcr ? prep.summary.rawWordCount : 0,
        punctuationDensity: prep.punctuationDensity,
        claimCount: videoResult.extractedClaims.length,
        inferenceOrigin: 'gemini_live',
        extractionStatus: 'Extracted',
        excerpt: excerptText,
        ...(videoResult.englishTranslation
          ? { englishTranslation: videoResult.englishTranslation.slice(0, 20000) }
          : {}),
        importantTokens: videoResult.importantTokens,
        preprocessing: prep.summary,
        timestamps: sanitizedTimestamps,
        evidenceDisclaimer: combinedDisclaimer,
        aiAnalysis: aiAnalysisPayload,
      };

      let savedRecord = candidateRecord;
      let persisted = false;
      let deduplicated = false;
      let persistenceWarning: string | undefined = authWarning || undefined;
      let persistenceDiagnostics: FirestoreDiagnosticEntry | undefined;

      if (shouldSave && user) {
        try {
          const result = await createOrDeduplicateUserRecord(
            token,
            user.uid,
            candidateRecord,
            user.claimsSummary
          );
          savedRecord = result.record;
          deduplicated = result.deduplicated;
          persisted = true;
        } catch (persistErr) {
          persistenceWarning =
            persistErr instanceof Error ? persistErr.message : 'Firestore persistence failed.';
          if (persistErr instanceof FirestoreHttpError) {
            persistenceDiagnostics = persistErr.diagnostics;
          }
          console.warn(`[api/analyze/video-frames] Non-fatal Firestore save error: ${persistenceWarning}`);
        }
      }

      res.json({
        videoAssessment: {
          classification: videoResult.classification,
          assessmentLabel: videoResult.assessmentLabel,
          confidence: videoResult.confidence,
          explanation: videoResult.explanation,
          supportingEvidence: videoResult.supportingEvidence,
          suspiciousIndicators: videoResult.suspiciousIndicators,
          limitations: videoResult.limitations,
          analysisMethod: videoResult.analysisMethod,
          model: videoResult.model,
          analyzedAt: videoResult.analyzedAt,
        },
        frameInsights: videoResult.frameInsights,
        speechDetected: videoResult.speechDetected,
        spokenTranscript: videoResult.spokenTranscript,
        classification: videoResult.classification,
        assessmentLabel: videoResult.assessmentLabel,
        confidence: videoResult.confidence,
        detectedLanguage: resolvedFinalLang,
        script: finalMeta.script,
        rtl: finalMeta.rtl,
        englishTranslation: videoResult.englishTranslation,
        record: {
          ...savedRecord,
          preparedFastApiPayload,
        },
        persisted,
        deduplicated,
        ...(persistenceWarning ? { persistenceWarning } : {}),
        ...(persistenceDiagnostics ? { persistenceDiagnostics } : {}),
        persistenceStatus: persisted
          ? deduplicated
            ? 'Matched existing Firestore record'
            : 'Saved to Firebase Firestore'
          : persistenceWarning
          ? `Analysis succeeded, but Firestore persistence failed: ${persistenceWarning}`
          : 'Not persisted to Firestore (sign in with Google and send Firebase ID token to persist)',
      });
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        const safeApiStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
        res.status(safeApiStatus).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof FirestoreHttpError) {
        const safeApiStatus = [403, 502, 503, 504].includes(err.status) ? 424 : err.status;
        res.status(safeApiStatus).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Video keyframe analysis failed unexpectedly.',
        code: 'VIDEO_FRAME_ANALYSIS_ERROR',
      });
    }
  };

  app.post('/api/analyze/video-frames', handleAnalyzeVideoFrames);
  app.post('/api/v1/analyze/video-frames', handleAnalyzeVideoFrames);

  const handleAnalyzeVideo = async (_req: express.Request, res: express.Response) => {
    res.status(422).json({
      error:
        'Raw video binary or social link ingestion requires the Python FastAPI backend (FFmpeg + Whisper ASR + yt-dlp). For built-in Gemini Vision analysis, submit decoded video keyframes to POST /api/analyze/video-frames.',
      code: 'VIDEO_FRAMES_REQUIRED',
    });
  };

  const diskUpload = multer({
    dest: os.tmpdir(),
    limits: { fileSize: 250 * 1024 * 1024 },
  });

  // Real FFprobe / FFmpeg 16kHz Mono PCM WAV audio extraction (+ optional fallback keyframes) endpoint
  app.post('/api/video/extract-audio', diskUpload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Uploaded video file is required in "file".', code: 'MISSING_FILE' });
      return;
    }

    const includeFrames =
      req.query.includeFrames === '1' || req.query.includeFrames === 'true';
    const inputPath = file.path;
    const tempId = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const outWavPath = path.join(os.tmpdir(), `extracted_${tempId}.wav`);
    const framePaths: string[] = [];

    try {
      let audioStreams: Array<{
        index?: number;
        codec_name?: string;
        sample_rate?: string;
        channels?: number;
        duration?: string;
      }> = [];
      let videoDurationSec = 0;

      try {
        const probeOut = await execFileAsync(
          'ffprobe',
          [
            '-v',
            'error',
            '-show_entries',
            'stream=index,codec_type,codec_name,sample_rate,channels,duration:format=duration',
            '-of',
            'json',
            inputPath,
          ],
          { timeout: 15000 }
        );
        const parsedProbe = JSON.parse(probeOut.stdout || '{}') as {
          streams?: Array<{
            index?: number;
            codec_type?: string;
            codec_name?: string;
            sample_rate?: string;
            channels?: number;
            duration?: string;
          }>;
          format?: { duration?: string };
        };
        const allStreams = Array.isArray(parsedProbe.streams) ? parsedProbe.streams : [];
        audioStreams = allStreams.filter((s) => s.codec_type === 'audio');
        const durCandidates = [
          Number(parsedProbe.format?.duration),
          ...allStreams.map((s) => Number(s.duration)),
        ].filter((n) => Number.isFinite(n) && n > 0);
        if (durCandidates.length > 0) {
          videoDurationSec = Number(Math.max(...durCandidates).toFixed(2));
        }
      } catch (probeErr) {
        res.status(422).json({
          hasAudioStream: false,
          extracted: false,
          hasAudibleSignal: false,
          error:
            probeErr instanceof Error
              ? `FFprobe could not inspect video streams: ${probeErr.message}`
              : 'FFprobe inspection failed.',
          code: 'FFPROBE_FAILED',
        });
        return;
      }

      const extractFallbackFrames = async (): Promise<
        Array<{ timestamp: string; seconds: number; url: string }>
      > => {
        if (!includeFrames) return [];
        const dur = videoDurationSec > 0 ? videoDurationSec : 16;
        const ratios = dur < 3 ? [0.15, 0.5, 0.85] : [0.08, 0.32, 0.62, 0.88];
        const seekTimes = Array.from(
          new Set(
            ratios.map((r) =>
              Math.max(0.05, Math.min(Math.max(0.1, dur - 0.05), Number((dur * r).toFixed(2))))
            )
          )
        );
        const extracted: Array<{ timestamp: string; seconds: number; url: string }> = [];
        for (let i = 0; i < seekTimes.length; i++) {
          const sec = seekTimes[i];
          const framePath = path.join(os.tmpdir(), `frame_${tempId}_${i}.jpg`);
          framePaths.push(framePath);
          try {
            await execFileAsync(
              'ffmpeg',
              [
                '-y',
                '-ss',
                String(sec),
                '-i',
                inputPath,
                '-frames:v',
                '1',
                '-vf',
                "scale='if(gte(iw,ih),min(640,iw),-2)':'if(gte(iw,ih),-2,min(640,ih))'",
                '-q:v',
                '4',
                framePath,
              ],
              { timeout: 12000 }
            );
            const buf = await fs.promises.readFile(framePath);
            if (buf.byteLength > 0) {
              const rounded = Math.round(sec);
              const mins = Math.floor(rounded / 60);
              const rem = rounded % 60;
              extracted.push({
                timestamp: `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`,
                seconds: rounded,
                url: `data:image/jpeg;base64,${buf.toString('base64')}`,
              });
            }
          } catch {
            // Skip unreadable frame timestamp cleanly
          }
        }
        return extracted;
      };

      if (audioStreams.length === 0) {
        const frames = await extractFallbackFrames();
        res.json({
          hasAudioStream: false,
          extracted: false,
          mimeType: 'audio/wav',
          durationSec: videoDurationSec,
          videoDurationSec,
          sampleRate: 16000,
          sizeKB: 0,
          hasAudibleSignal: false,
          reason: 'FFprobe verified 0 audio streams in container (silent visual video).',
          ...(frames.length > 0 ? { frames } : {}),
        });
        return;
      }

      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          inputPath,
          '-t',
          '25',
          '-vn',
          '-acodec',
          'pcm_s16le',
          '-ar',
          '16000',
          '-ac',
          '1',
          outWavPath,
        ],
        { timeout: 25000 }
      );

      const wavBuf = await fs.promises.readFile(outWavPath);
      const dataStart = 44;
      const sampleCount = Math.max(0, Math.floor((wavBuf.byteLength - dataStart) / 2));
      let sumSq = 0;
      for (let i = 0; i < sampleCount; i++) {
        const sample = wavBuf.readInt16LE(dataStart + i * 2) / 32768;
        sumSq += sample * sample;
      }
      const rms = sampleCount > 0 ? Math.sqrt(sumSq / sampleCount) : 0;
      const hasAudibleSignal = rms > 0.0005;
      const durationSec = Number((sampleCount / 16000).toFixed(1));
      const sizeKB = Math.round(wavBuf.byteLength / 1024);
      const codecName = audioStreams[0]?.codec_name || 'pcm';
      const frames = await extractFallbackFrames();

      res.json({
        hasAudioStream: true,
        extracted: true,
        base64: wavBuf.toString('base64'),
        mimeType: 'audio/wav',
        durationSec,
        videoDurationSec: videoDurationSec || durationSec,
        sampleRate: 16000,
        sizeKB,
        codec: codecName,
        hasAudibleSignal,
        reason: hasAudibleSignal
          ? `FFmpeg extracted ${durationSec}s 16kHz Mono PCM WAV (${sizeKB} KB · ${codecName})`
          : `FFmpeg extracted ${durationSec}s silent audio track (${codecName})`,
        ...(frames.length > 0 ? { frames } : {}),
      });
    } catch (err) {
      res.status(500).json({
        hasAudioStream: true,
        extracted: false,
        hasAudibleSignal: false,
        error: err instanceof Error ? err.message : 'FFmpeg audio extraction failed.',
        code: 'FFMPEG_EXTRACTION_ERROR',
      });
    } finally {
      await fs.promises.unlink(inputPath).catch(() => {});
      await fs.promises.unlink(outWavPath).catch(() => {});
      for (const fp of framePaths) {
        await fs.promises.unlink(fp).catch(() => {});
      }
    }
  });

  app.post('/api/analyze/video', upload.single('file'), handleAnalyzeVideo);
  app.post('/api/v1/analyze/video', upload.single('file'), handleAnalyzeVideo);
  app.post('/api/analyze/video-url', handleAnalyzeVideo);
  app.post('/api/v1/analyze/video-url', handleAnalyzeVideo);

  // SSRF-safe proxy for public direct MP4/WebM/MOV streams so browser audio & canvas frame capture work despite remote CORS
  app.get('/api/proxy/video', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Query parameter "url" is required.', code: 'MISSING_URL' });
      return;
    }

    try {
      const safeUrl = await validatePublicUrlSafe(rawUrl);
      const upstream = await fetch(safeUrl.toString(), {
        headers: { 'User-Agent': 'MultimodalVideoAnalyzer/1.0' },
        signal: AbortSignal.timeout(25000),
      });

      if (!upstream.ok) {
        res.status(upstream.status >= 400 ? upstream.status : 502).json({
          error: `Upstream server returned HTTP ${upstream.status} while fetching direct video stream.`,
          code: 'VIDEO_PROXY_UPSTREAM_ERROR',
        });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || 'video/mp4').toLowerCase();
      if (
        !contentType.startsWith('video/') &&
        !contentType.includes('octet-stream') &&
        !/\.(mp4|webm|mov)(\?|$)/i.test(safeUrl.pathname)
      ) {
        res.status(415).json({
          error: `Target URL returned non-video MIME type "${contentType}".`,
          code: 'NOT_A_VIDEO_STREAM',
        });
        return;
      }

      const maxBytes = 40 * 1024 * 1024;
      const contentLenHeader = Number(upstream.headers.get('content-length') || 0);
      if (contentLenHeader > maxBytes) {
        res.status(413).json({
          error: 'Remote video stream exceeds the 40 MB proxy cap. Download and upload the file directly instead.',
          code: 'VIDEO_STREAM_TOO_LARGE',
        });
        return;
      }

      const reader = upstream.body?.getReader();
      if (!reader) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.byteLength > maxBytes) {
          res.status(413).json({ error: 'Remote video exceeds 40 MB proxy limit.', code: 'VIDEO_STREAM_TOO_LARGE' });
          return;
        }
        res.setHeader('Content-Type', contentType.startsWith('video/') ? contentType : 'video/mp4');
        res.send(buf);
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            res.status(413).json({
              error: 'Remote video stream exceeds the 40 MB proxy cap. Download and upload the file directly instead.',
              code: 'VIDEO_STREAM_TOO_LARGE',
            });
            return;
          }
          chunks.push(Buffer.from(value));
        }
      }

      res.setHeader('Content-Type', contentType.startsWith('video/') ? contentType : 'video/mp4');
      res.send(Buffer.concat(chunks));
    } catch (err) {
      if (err instanceof UrlExtractionError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch remote video stream.',
        code: 'VIDEO_PROXY_ERROR',
      });
    }
  });

  // Ensure unknown /api/* routes return JSON 404 rather than HTML SPA fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error:
        'API endpoint not found (supported: /api/health, /api/records, /api/records/:id, /api/translate, /api/analyze/text, /api/analyze/url, /api/analyze/image, /api/analyze/video-frames, /api/video/extract-audio, and /api/proxy/video).',
      code: 'ENDPOINT_NOT_FOUND',
    });
  });

  if (IS_PRODUCTION) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Express server (${IS_PRODUCTION ? 'production' : 'development'}) running at http://0.0.0.0:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
