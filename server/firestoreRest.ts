import fs from 'fs';
import path from 'path';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

export interface TokenClaimsSummary {
  audMatch: boolean;
  issMatch: boolean;
  subMatch: boolean;
  emailVerified: boolean;
  signInProvider: string | null;
  expIso: string | null;
  expired: boolean;
}

export interface PayloadValidationSummary {
  valid: boolean;
  documentIdValid: boolean;
  ownerIdMatch: boolean;
  missingRequiredKeys: string[];
  disallowedKeys: string[];
  aiAnalysisDisallowedKeys: string[];
  boundsErrors: string[];
  hasServerTimestamps: boolean;
}

export interface FirestoreDiagnosticEntry {
  timestamp: string;
  operation: 'create' | 'get' | 'list' | 'update' | 'delete' | 'auth';
  stage:
    | 'token_verify'
    | 'payload_validate'
    | 'commit_create'
    | 'batch_get_dedup'
    | 'get_by_id'
    | 'post_commit_read'
    | 'run_query'
    | 'commit_update'
    | 'delete';
  verifiedUid: string | null;
  claimsSummary?: TokenClaimsSummary;
  targetProjectId: string | null;
  targetDatabaseId: string | null;
  collection: string;
  documentId: string | null;
  documentPath: string | null;
  ownerIdMatch: boolean | null;
  validation?: PayloadValidationSummary;
  firestoreHttpStatus: number | null;
  firestoreResponseBody: string | null;
  outcome: 'success' | 'deduplicated' | 'error';
}

const MAX_DIAGNOSTIC_ENTRIES = 25;
const diagnosticHistory: FirestoreDiagnosticEntry[] = [];

function sanitizeForLog(raw: string | null | undefined, maxLen = 600): string | null {
  if (!raw) return null;
  // Redact anything resembling JWTs, Bearer tokens, or Google API keys
  const redacted = raw
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/eyJ[A-Za-z0-9\-_]+\.eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g, '[REDACTED_JWT]');
  return redacted.length > maxLen ? `${redacted.slice(0, maxLen)}…` : redacted;
}

function recordDiagnostic(entry: FirestoreDiagnosticEntry): FirestoreDiagnosticEntry {
  diagnosticHistory.unshift(entry);
  if (diagnosticHistory.length > MAX_DIAGNOSTIC_ENTRIES) {
    diagnosticHistory.length = MAX_DIAGNOSTIC_ENTRIES;
  }
  if (entry.outcome === 'error') {
    console.warn('[firestoreRest][diag]', JSON.stringify(entry));
  }
  return entry;
}

export function getRecentFirestoreDiagnostics(): FirestoreDiagnosticEntry[] {
  return [...diagnosticHistory];
}

export class FirestoreHttpError extends Error {
  status: number;
  code: string;
  diagnostics?: FirestoreDiagnosticEntry;

  constructor(
    message: string,
    status = 500,
    code = 'FIRESTORE_ERROR',
    diagnostics?: FirestoreDiagnosticEntry
  ) {
    super(message);
    this.name = 'FirestoreHttpError';
    this.status = status;
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) return null;
  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
    return cachedConfig;
  } catch {
    return null;
  }
}

function getDatabaseResourcePath(config: FirebaseAppletConfig): string {
  const dbId = config.firestoreDatabaseId || '(default)';
  return `projects/${encodeURIComponent(config.projectId)}/databases/${encodeURIComponent(dbId)}`;
}

function getFirestoreBaseUrl(config: FirebaseAppletConfig): string {
  return `https://firestore.googleapis.com/v1/${getDatabaseResourcePath(config)}/documents`;
}

function buildFirestoreUrl(config: FirebaseAppletConfig, suffix: string): string {
  const base = `${getFirestoreBaseUrl(config)}${suffix}`;
  if (config.apiKey) {
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}key=${encodeURIComponent(config.apiKey)}`;
  }
  return base;
}

function buildFirestoreHeaders(
  config: FirebaseAppletConfig,
  idToken?: string,
  hasJsonBody = false
): Record<string, string> {
  const dbId = config.firestoreDatabaseId || '(default)';
  const encodedProject = encodeURIComponent(config.projectId);
  const encodedDb = encodeURIComponent(dbId);
  const headers: Record<string, string> = {
    'google-cloud-resource-prefix': `projects/${encodedProject}/databases/${encodedDb}`,
    'x-goog-request-params':
      dbId === '(default)'
        ? `project_id=${encodedProject}`
        : `project_id=${encodedProject}&database_id=${encodedDb}`,
    'X-Goog-Api-Client': 'gl-js/ fire/13.4.0',
  };
  if (config.appId) {
    headers['X-Firebase-GMPID'] = config.appId;
  }
  if (hasJsonBody) {
    // Matches @firebase/firestore/lite RestConnection wire format
    headers['Content-Type'] = 'application/json';
  }
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

function getDocResourcePath(config: FirebaseAppletConfig, recordId: string): string {
  const dbId = config.firestoreDatabaseId || '(default)';
  return `projects/${config.projectId}/databases/${dbId}/documents/analysisRecords/${recordId}`;
}

export interface VerifiedUser {
  uid: string;
  emailVerified: boolean;
  claimsSummary: TokenClaimsSummary;
}

function decodeJwtPayloadUnsafe(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const jsonStr = Buffer.from(`${b64}${pad}`, 'base64').toString('utf8');
    return JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedUser> {
  const config = getFirebaseConfig();
  if (!config) {
    throw new FirestoreHttpError(
      'firebase-applet-config.json is missing on the server.',
      503,
      'FIREBASE_NOT_CONFIGURED'
    );
  }
  const cleanToken = idToken.trim();
  if (!cleanToken) {
    throw new FirestoreHttpError(
      'Authentication required. Sign in with Google to access persistent Firestore records.',
      401,
      'AUTH_REQUIRED'
    );
  }

  const decodedPayload = decodeJwtPayloadUnsafe(cleanToken);
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
      config.apiKey
    )}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: cleanToken }),
    }
  );

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const diag = recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'auth',
      stage: 'token_verify',
      verifiedUid: null,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: null,
      documentPath: null,
      ownerIdMatch: null,
      firestoreHttpStatus: res.status,
      firestoreResponseBody: sanitizeForLog(bodyText),
      outcome: 'error',
    });
    throw new FirestoreHttpError(
      `Invalid or expired Firebase authentication token (HTTP ${res.status}): ${sanitizeForLog(bodyText) || 'Verification rejected'}`,
      401,
      'INVALID_AUTH_TOKEN',
      diag
    );
  }

  const data = (await res.json()) as {
    users?: Array<{ localId?: string; emailVerified?: boolean }>;
  };
  const user = data.users?.[0];
  if (!user?.localId) {
    throw new FirestoreHttpError(
      'Unable to verify Firebase user identity.',
      401,
      'USER_NOT_FOUND'
    );
  }

  const expectedIssuer = `https://securetoken.google.com/${config.projectId}`;
  const audMatch = decodedPayload ? decodedPayload.aud === config.projectId : true;
  const issMatch = decodedPayload ? decodedPayload.iss === expectedIssuer : true;
  const subMatch = decodedPayload ? decodedPayload.sub === user.localId : true;
  const expNum =
    decodedPayload && typeof decodedPayload.exp === 'number' ? decodedPayload.exp : null;
  const expired = expNum !== null ? expNum <= Math.floor(Date.now() / 1000) : false;
  const tokenEmailVerified =
    decodedPayload && typeof decodedPayload.email_verified === 'boolean'
      ? decodedPayload.email_verified
      : Boolean(user.emailVerified);
  const firebaseMeta =
    decodedPayload &&
    typeof decodedPayload.firebase === 'object' &&
    decodedPayload.firebase !== null
      ? (decodedPayload.firebase as Record<string, unknown>)
      : null;

  const claimsSummary: TokenClaimsSummary = {
    audMatch,
    issMatch,
    subMatch,
    emailVerified: Boolean(user.emailVerified && tokenEmailVerified),
    signInProvider:
      firebaseMeta && typeof firebaseMeta.sign_in_provider === 'string'
        ? firebaseMeta.sign_in_provider
        : null,
    expIso: expNum !== null ? new Date(expNum * 1000).toISOString() : null,
    expired,
  };

  if (!audMatch || !issMatch || !subMatch || expired) {
    const diag = recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'auth',
      stage: 'token_verify',
      verifiedUid: user.localId,
      claimsSummary,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: null,
      documentPath: null,
      ownerIdMatch: null,
      firestoreHttpStatus: 401,
      firestoreResponseBody: 'Token claims mismatch (aud/iss/sub/exp)',
      outcome: 'error',
    });
    throw new FirestoreHttpError(
      'Firebase ID token claims do not match the configured Firebase project or have expired.',
      401,
      'TOKEN_CLAIMS_MISMATCH',
      diag
    );
  }

  if (!claimsSummary.emailVerified) {
    const diag = recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'auth',
      stage: 'token_verify',
      verifiedUid: user.localId,
      claimsSummary,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: null,
      documentPath: null,
      ownerIdMatch: null,
      firestoreHttpStatus: 403,
      firestoreResponseBody: 'email_verified claim is false',
      outcome: 'error',
    });
    throw new FirestoreHttpError(
      'Verified Google account email is required for Firestore persistence.',
      403,
      'EMAIL_NOT_VERIFIED',
      diag
    );
  }

  return {
    uid: user.localId,
    emailVerified: true,
    claimsSummary,
  };
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: 'NULL_VALUE' | null }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: 'NULL_VALUE' };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { doubleValue: 0 };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

function mapDocToRecord(doc: FirestoreDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  if (!out.id && doc.name) {
    const parts = doc.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{2,128}$/;
const VALID_CONTENT_TYPES = new Set(['url', 'video', 'image', 'screen_recording', 'text']);
const VALID_CATEGORIES = new Set([
  'Politics',
  'Health',
  'Finance',
  'Science & Tech',
  'Climate',
  'Entertainment',
]);
const VALID_LANGUAGES = new Set([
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
]);
const VALID_CLASSIFICATIONS = new Set([
  'Fake Pattern',
  'Genuine Pattern',
  'Suspicious Pattern',
  'Pending ML Inference',
  'FAKE',
  'GENUINE',
  'SUSPICIOUS',
  'INSUFFICIENT EVIDENCE',
]);
const VALID_ASSESSMENT_LABELS = new Set([
  'Likely Genuine',
  'Likely Misleading',
  'Likely Fake',
  'Inconclusive',
  'FAKE',
  'GENUINE',
  'SUSPICIOUS',
  'INSUFFICIENT EVIDENCE',
]);
const VALID_ORIGINS = new Set([
  'sample_reference',
  'gemini_live',
  'fastapi_live',
  'client_preprocessed',
]);

// Mirror firestore.rules allowlists verbatim to guarantee rule/schema parity before write
const REQUIRED_NON_TIMESTAMP_KEYS = [
  'id',
  'ownerId',
  'title',
  'contentType',
  'category',
  'language',
  'classification',
  'wordCount',
  'punctuationDensity',
  'claimCount',
  'inferenceOrigin',
  'excerpt',
  'evidenceDisclaimer',
];

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'id',
  'ownerId',
  'title',
  'contentType',
  'category',
  'language',
  'detectedScript',
  'source',
  'sourceUrl',
  'timestamp',
  'classification',
  'assessmentLabel',
  'confidence',
  'sensationalismIndex',
  'wordCount',
  'punctuationDensity',
  'claimCount',
  'inferenceOrigin',
  'excerpt',
  'englishTranslation',
  'importantTokens',
  'preprocessing',
  'timestamps',
  'extractionStatus',
  'evidenceDisclaimer',
  'aiAnalysis',
  'notes',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_AI_ANALYSIS_KEYS = new Set([
  'assessmentLabel',
  'confidence',
  'explanation',
  'supportingEvidence',
  'extractedClaims',
  'namedEntities',
  'datesFound',
  'numbersFound',
  'suspiciousPhrases',
  'riskIndicators',
  'normalizedText',
  'factCheckBoundary',
  'aiModel',
  'analyzedAt',
  'publisher',
  'author',
  'publishedDate',
  'articleDescription',
]);

function validatePayloadAgainstRules(
  payload: Record<string, unknown>,
  verifiedUid: string,
  docId: string
): PayloadValidationSummary {
  const documentIdValid = VALID_ID_REGEX.test(docId) && payload.id === docId;
  const ownerIdMatch =
    typeof payload.ownerId === 'string' &&
    payload.ownerId.length >= 1 &&
    payload.ownerId.length <= 128 &&
    payload.ownerId === verifiedUid;

  const missingRequiredKeys = REQUIRED_NON_TIMESTAMP_KEYS.filter(
    (k) => !(k in payload) || payload[k] === undefined
  );
  const disallowedKeys = Object.keys(payload).filter((k) => !ALLOWED_TOP_LEVEL_KEYS.has(k));

  const aiAnalysisDisallowedKeys: string[] = [];
  const boundsErrors: string[] = [];

  if (typeof payload.title !== 'string' || payload.title.length < 1 || payload.title.length > 500) {
    boundsErrors.push('title');
  }
  if (typeof payload.excerpt !== 'string' || payload.excerpt.length > 20000) {
    boundsErrors.push('excerpt');
  }
  if (
    typeof payload.evidenceDisclaimer !== 'string' ||
    payload.evidenceDisclaimer.length < 1 ||
    payload.evidenceDisclaimer.length > 1000
  ) {
    boundsErrors.push('evidenceDisclaimer');
  }
  if (
    'importantTokens' in payload &&
    (!Array.isArray(payload.importantTokens) || payload.importantTokens.length > 50)
  ) {
    boundsErrors.push('importantTokens');
  }
  if (
    'timestamps' in payload &&
    (!Array.isArray(payload.timestamps) || payload.timestamps.length > 100)
  ) {
    boundsErrors.push('timestamps');
  }

  if ('aiAnalysis' in payload) {
    const ai = payload.aiAnalysis;
    if (!ai || typeof ai !== 'object' || Array.isArray(ai)) {
      boundsErrors.push('aiAnalysis');
    } else {
      const aiObj = ai as Record<string, unknown>;
      for (const k of Object.keys(aiObj)) {
        if (!ALLOWED_AI_ANALYSIS_KEYS.has(k)) {
          aiAnalysisDisallowedKeys.push(k);
        }
      }
    }
  }

  const valid =
    documentIdValid &&
    ownerIdMatch &&
    missingRequiredKeys.length === 0 &&
    disallowedKeys.length === 0 &&
    aiAnalysisDisallowedKeys.length === 0 &&
    boundsErrors.length === 0;

  return {
    valid,
    documentIdValid,
    ownerIdMatch,
    missingRequiredKeys,
    disallowedKeys,
    aiAnalysisDisallowedKeys,
    boundsErrors,
    hasServerTimestamps: true,
  };
}

function sanitizeRecordForCreate(
  input: Record<string, unknown>,
  ownerId: string
): {
  id: string;
  payload: Record<string, unknown>;
  fields: Record<string, FirestoreValue>;
} {
  const rawId =
    typeof input.id === 'string' && VALID_ID_REGEX.test(input.id.trim())
      ? input.id.trim()
      : `REC-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const title = String(input.title || 'Untitled Analysis')
    .trim()
    .slice(0, 500);
  if (!title) {
    throw new FirestoreHttpError('Record title is required.', 400, 'INVALID_RECORD');
  }

  const contentType = VALID_CONTENT_TYPES.has(String(input.contentType))
    ? String(input.contentType)
    : 'text';
  const category = VALID_CATEGORIES.has(String(input.category))
    ? String(input.category)
    : 'Politics';
  const language = VALID_LANGUAGES.has(String(input.language))
    ? String(input.language)
    : 'English';
  const classification = VALID_CLASSIFICATIONS.has(String(input.classification))
    ? String(input.classification)
    : 'Pending ML Inference';
  const inferenceOrigin = VALID_ORIGINS.has(String(input.inferenceOrigin))
    ? String(input.inferenceOrigin)
    : 'client_preprocessed';

  const excerpt = String(input.excerpt || '').slice(0, 20000);
  const evidenceDisclaimer = (
    String(
      input.evidenceDisclaimer ||
        'Persisted analysis record; automated pattern indicators do not replace independent source verification.'
    ).trim() ||
    'Persisted analysis record; automated pattern indicators do not replace independent source verification.'
  ).slice(0, 1000);

  const wordCount = Math.max(0, Math.min(500000, Number(input.wordCount) || 0));
  const punctuationDensity = Math.max(
    0,
    Math.min(100, Number(input.punctuationDensity) || 0)
  );
  const claimCount = Math.max(0, Math.min(10000, Number(input.claimCount) || 0));

  const parsedConfidence =
    input.confidence === null || input.confidence === undefined || input.confidence === ''
      ? null
      : Number(input.confidence);
  const parsedSensationalism =
    input.sensationalismIndex === null ||
    input.sensationalismIndex === undefined ||
    input.sensationalismIndex === ''
      ? null
      : Number(input.sensationalismIndex);

  const payload: Record<string, unknown> = {
    id: rawId,
    ownerId,
    title,
    contentType,
    category,
    language,
    classification,
    confidence:
      parsedConfidence !== null && Number.isFinite(parsedConfidence)
        ? Math.max(0, Math.min(100, parsedConfidence))
        : null,
    sensationalismIndex:
      parsedSensationalism !== null && Number.isFinite(parsedSensationalism)
        ? Math.max(0, Math.min(100, parsedSensationalism))
        : null,
    wordCount,
    punctuationDensity,
    claimCount,
    inferenceOrigin,
    excerpt,
    evidenceDisclaimer,
    timestamp:
      typeof input.timestamp === 'string' && input.timestamp.trim()
        ? input.timestamp.trim().slice(0, 64)
        : new Date().toISOString(),
  };

  if (typeof input.detectedScript === 'string' && input.detectedScript.trim()) {
    payload.detectedScript = input.detectedScript.trim().slice(0, 100);
  }
  if (typeof input.source === 'string' && input.source.trim()) {
    payload.source = input.source.trim().slice(0, 300);
  }
  if (typeof input.sourceUrl === 'string' && input.sourceUrl.trim()) {
    payload.sourceUrl = input.sourceUrl.trim().slice(0, 1000);
  }
  if (
    typeof input.assessmentLabel === 'string' &&
    VALID_ASSESSMENT_LABELS.has(input.assessmentLabel)
  ) {
    payload.assessmentLabel = input.assessmentLabel;
  }
  if (typeof input.englishTranslation === 'string' && input.englishTranslation.trim()) {
    payload.englishTranslation = input.englishTranslation.trim().slice(0, 20000);
  }
  if (Array.isArray(input.importantTokens)) {
    payload.importantTokens = input.importantTokens
      .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      .slice(0, 50);
  }
  if (
    input.preprocessing &&
    typeof input.preprocessing === 'object' &&
    !Array.isArray(input.preprocessing)
  ) {
    payload.preprocessing = input.preprocessing;
  }
  if (Array.isArray(input.timestamps)) {
    payload.timestamps = input.timestamps
      .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      .slice(0, 100);
  }
  if (
    typeof input.extractionStatus === 'string' &&
    ['Accessible', 'Partial', 'Blocked', 'Extracted'].includes(input.extractionStatus)
  ) {
    payload.extractionStatus = input.extractionStatus;
  }
  if (input.aiAnalysis && typeof input.aiAnalysis === 'object' && !Array.isArray(input.aiAnalysis)) {
    const rawAi = input.aiAnalysis as Record<string, unknown>;
    const sanitizedAi: Record<string, unknown> = {};
    if (
      typeof rawAi.assessmentLabel === 'string' &&
      VALID_ASSESSMENT_LABELS.has(rawAi.assessmentLabel)
    ) {
      sanitizedAi.assessmentLabel = rawAi.assessmentLabel;
    }
    if (typeof rawAi.confidence === 'number' && Number.isFinite(rawAi.confidence)) {
      sanitizedAi.confidence = Math.max(0, Math.min(100, rawAi.confidence));
    }
    if (typeof rawAi.explanation === 'string') {
      sanitizedAi.explanation = rawAi.explanation.slice(0, 5000);
    }
    if (Array.isArray(rawAi.supportingEvidence)) {
      sanitizedAi.supportingEvidence = rawAi.supportingEvidence.slice(0, 20);
    }
    if (Array.isArray(rawAi.extractedClaims)) {
      sanitizedAi.extractedClaims = rawAi.extractedClaims.slice(0, 25);
    }
    if (Array.isArray(rawAi.namedEntities)) {
      sanitizedAi.namedEntities = rawAi.namedEntities.slice(0, 40);
    }
    if (Array.isArray(rawAi.datesFound)) {
      sanitizedAi.datesFound = rawAi.datesFound.slice(0, 30);
    }
    if (Array.isArray(rawAi.numbersFound)) {
      sanitizedAi.numbersFound = rawAi.numbersFound.slice(0, 40);
    }
    if (Array.isArray(rawAi.suspiciousPhrases)) {
      sanitizedAi.suspiciousPhrases = rawAi.suspiciousPhrases.slice(0, 30);
    }
    if (Array.isArray(rawAi.riskIndicators)) {
      sanitizedAi.riskIndicators = rawAi.riskIndicators.slice(0, 20);
    }
    if (typeof rawAi.normalizedText === 'string') {
      sanitizedAi.normalizedText = rawAi.normalizedText.slice(0, 20000);
    }
    if (typeof rawAi.factCheckBoundary === 'string') {
      sanitizedAi.factCheckBoundary = rawAi.factCheckBoundary.slice(0, 1500);
    }
    if (typeof rawAi.aiModel === 'string') {
      sanitizedAi.aiModel = rawAi.aiModel.slice(0, 100);
    }
    if (typeof rawAi.analyzedAt === 'string') {
      sanitizedAi.analyzedAt = rawAi.analyzedAt.slice(0, 64);
    }
    if (typeof rawAi.publisher === 'string' && rawAi.publisher.trim()) {
      sanitizedAi.publisher = rawAi.publisher.trim().slice(0, 300);
    }
    if (typeof rawAi.author === 'string' && rawAi.author.trim()) {
      sanitizedAi.author = rawAi.author.trim().slice(0, 300);
    }
    if (typeof rawAi.publishedDate === 'string' && rawAi.publishedDate.trim()) {
      sanitizedAi.publishedDate = rawAi.publishedDate.trim().slice(0, 64);
    }
    if (typeof rawAi.articleDescription === 'string' && rawAi.articleDescription.trim()) {
      sanitizedAi.articleDescription = rawAi.articleDescription.trim().slice(0, 2000);
    }
    payload.aiAnalysis = sanitizedAi;
  }
  if (typeof input.notes === 'string' && input.notes.trim()) {
    payload.notes = input.notes.trim().slice(0, 2000);
  }

  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(payload)) {
    fields[k] = toFirestoreValue(v);
  }
  return { id: rawId, payload, fields };
}

function parseFirestoreErrorResponse(
  status: number,
  bodyText: string,
  diagnostics?: FirestoreDiagnosticEntry
): FirestoreHttpError {
  const safeBody = sanitizeForLog(bodyText) || '';
  if (status === 401) {
    return new FirestoreHttpError(
      'Authentication token expired or invalid.',
      401,
      'UNAUTHENTICATED',
      diagnostics
    );
  }
  if (status === 403) {
    return new FirestoreHttpError(
      `Firestore permission denied: ${safeBody || 'Check Firestore security rules and signed-in ownership.'}`,
      403,
      'PERMISSION_DENIED',
      diagnostics
    );
  }
  if (status === 404) {
    return new FirestoreHttpError(
      'Requested Firestore record not found.',
      404,
      'NOT_FOUND',
      diagnostics
    );
  }
  if (status === 409) {
    return new FirestoreHttpError(
      'A record with that ID already exists.',
      409,
      'ALREADY_EXISTS',
      diagnostics
    );
  }
  if (status === 429) {
    return new FirestoreHttpError(
      'Firestore free-tier quota exceeded. Quota resets daily.',
      429,
      'QUOTA_EXCEEDED',
      diagnostics
    );
  }
  return new FirestoreHttpError(
    `Firestore HTTP ${status}: ${safeBody || 'Request failed.'}`,
    status >= 400 ? status : 502,
    'FIRESTORE_HTTP_ERROR',
    diagnostics
  );
}

export async function verifyFirestoreHealth(): Promise<{
  configured: boolean;
  reachable: boolean;
  projectId: string | null;
  databaseId: string | null;
  message: string;
}> {
  const config = getFirebaseConfig();
  if (!config) {
    return {
      configured: false,
      reachable: false,
      projectId: null,
      databaseId: null,
      message: 'firebase-applet-config.json not found.',
    };
  }

  try {
    // Unauthenticated probe to verify Firestore REST endpoint responds cleanly (rules reject 403 or 200)
    const res = await fetch(buildFirestoreUrl(config, '/test/connection'), {
      method: 'GET',
      headers: buildFirestoreHeaders(config),
      signal: AbortSignal.timeout(4000),
    });
    const reachable =
      res.status === 200 || res.status === 401 || res.status === 403 || res.status === 404;
    return {
      configured: true,
      reachable,
      projectId: config.projectId,
      databaseId: config.firestoreDatabaseId,
      message: reachable
        ? `Firestore database (${config.firestoreDatabaseId}) reachable.`
        : `Firestore returned unexpected status ${res.status}.`,
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      projectId: config.projectId,
      databaseId: config.firestoreDatabaseId,
      message: err instanceof Error ? err.message : 'Unable to reach Firestore REST API.',
    };
  }
}

export async function listUserRecords(
  idToken: string,
  ownerId: string
): Promise<Record<string, unknown>[]> {
  const config = getFirebaseConfig();
  if (!config) {
    throw new FirestoreHttpError('Firebase is not configured.', 503, 'FIREBASE_NOT_CONFIGURED');
  }
  const res = await fetch(buildFirestoreUrl(config, ':runQuery'), {
    method: 'POST',
    headers: buildFirestoreHeaders(config, idToken, true),
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'analysisRecords' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'ownerId' },
            op: 'EQUAL',
            value: { stringValue: ownerId },
          },
        },
        limit: 200,
      },
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const diag = recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'list',
      stage: 'run_query',
      verifiedUid: ownerId,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: null,
      documentPath: 'analysisRecords',
      ownerIdMatch: true,
      firestoreHttpStatus: res.status,
      firestoreResponseBody: sanitizeForLog(bodyText),
      outcome: 'error',
    });
    throw parseFirestoreErrorResponse(res.status, bodyText, diag);
  }

  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  const mapped = rows
    .filter((row) => Boolean(row.document))
    .map((row) => mapDocToRecord(row.document!));

  mapped.sort((a, b) => {
    const ta = Date.parse(String(a.createdAt || a.timestamp || '')) || 0;
    const tb = Date.parse(String(b.createdAt || b.timestamp || '')) || 0;
    return tb - ta;
  });

  recordDiagnostic({
    timestamp: new Date().toISOString(),
    operation: 'list',
    stage: 'run_query',
    verifiedUid: ownerId,
    targetProjectId: config.projectId,
    targetDatabaseId: config.firestoreDatabaseId,
    collection: 'analysisRecords',
    documentId: null,
    documentPath: 'analysisRecords',
    ownerIdMatch: true,
    firestoreHttpStatus: res.status,
    firestoreResponseBody: `returned ${mapped.length} record(s)`,
    outcome: 'success',
  });

  return mapped;
}

async function batchGetRecordById(
  config: FirebaseAppletConfig,
  idToken: string,
  recordId: string
): Promise<{ found: boolean; record?: Record<string, unknown>; status: number; bodyText: string }> {
  const docName = getDocResourcePath(config, recordId);
  const res = await fetch(buildFirestoreUrl(config, ':batchGet'), {
    method: 'POST',
    headers: buildFirestoreHeaders(config, idToken, true),
    body: JSON.stringify({
      documents: [docName],
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    return { found: false, status: res.status, bodyText };
  }

  const entries = (await res.json()) as Array<{
    found?: FirestoreDocument;
    missing?: string;
  }>;
  const first = entries?.[0];
  if (first?.found) {
    return {
      found: true,
      record: mapDocToRecord(first.found),
      status: res.status,
      bodyText: 'found',
    };
  }
  return { found: false, status: 404, bodyText: 'missing' };
}

export async function getUserRecordById(
  idToken: string,
  recordId: string
): Promise<Record<string, unknown>> {
  if (!VALID_ID_REGEX.test(recordId)) {
    throw new FirestoreHttpError('Invalid record ID format.', 400, 'INVALID_ID');
  }
  const config = getFirebaseConfig();
  if (!config) {
    throw new FirestoreHttpError('Firebase is not configured.', 503, 'FIREBASE_NOT_CONFIGURED');
  }

  // Primary read via REST GET; if missing or blocked on non-existent check, verify via :batchGet (SDK wire method)
  const res = await fetch(
    buildFirestoreUrl(config, `/analysisRecords/${encodeURIComponent(recordId)}`),
    {
      method: 'GET',
      headers: buildFirestoreHeaders(config, idToken),
    }
  );

  if (res.ok) {
    const doc = (await res.json()) as FirestoreDocument;
    return mapDocToRecord(doc);
  }

  const getBodyText = await res.text().catch(() => '');
  if (res.status === 403 || res.status === 404) {
    const batch = await batchGetRecordById(config, idToken, recordId);
    if (batch.found && batch.record) {
      return batch.record;
    }
    if (batch.status === 404) {
      throw parseFirestoreErrorResponse(404, 'Requested Firestore record not found.');
    }
    if (batch.status >= 400) {
      const diag = recordDiagnostic({
        timestamp: new Date().toISOString(),
        operation: 'get',
        stage: 'get_by_id',
        verifiedUid: null,
        targetProjectId: config.projectId,
        targetDatabaseId: config.firestoreDatabaseId,
        collection: 'analysisRecords',
        documentId: recordId,
        documentPath: `analysisRecords/${recordId}`,
        ownerIdMatch: null,
        firestoreHttpStatus: batch.status,
        firestoreResponseBody: sanitizeForLog(batch.bodyText),
        outcome: 'error',
      });
      throw parseFirestoreErrorResponse(batch.status, batch.bodyText, diag);
    }
  }

  const diag = recordDiagnostic({
    timestamp: new Date().toISOString(),
    operation: 'get',
    stage: 'get_by_id',
    verifiedUid: null,
    targetProjectId: config.projectId,
    targetDatabaseId: config.firestoreDatabaseId,
    collection: 'analysisRecords',
    documentId: recordId,
    documentPath: `analysisRecords/${recordId}`,
    ownerIdMatch: null,
    firestoreHttpStatus: res.status,
    firestoreResponseBody: sanitizeForLog(getBodyText),
    outcome: 'error',
  });
  throw parseFirestoreErrorResponse(res.status, getBodyText, diag);
}

export async function createUserRecord(
  idToken: string,
  ownerId: string,
  input: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const { record } = await createOrDeduplicateUserRecord(idToken, ownerId, input);
  return record;
}

export async function createOrDeduplicateUserRecord(
  idToken: string,
  ownerId: string,
  input: Record<string, unknown>,
  claimsSummary?: TokenClaimsSummary
): Promise<{ record: Record<string, unknown>; deduplicated: boolean }> {
  const config = getFirebaseConfig();
  if (!config) {
    throw new FirestoreHttpError('Firebase is not configured.', 503, 'FIREBASE_NOT_CONFIGURED');
  }

  const { id, payload, fields } = sanitizeRecordForCreate(input, ownerId);
  const validation = validatePayloadAgainstRules(payload, ownerId, id);
  const docRelPath = `analysisRecords/${id}`;
  const docName = getDocResourcePath(config, id);

  if (!validation.valid) {
    const diag = recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'create',
      stage: 'payload_validate',
      verifiedUid: ownerId,
      claimsSummary,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: id,
      documentPath: docRelPath,
      ownerIdMatch: validation.ownerIdMatch,
      validation,
      firestoreHttpStatus: 400,
      firestoreResponseBody: 'Pre-flight blueprint/rules validation failed.',
      outcome: 'error',
    });
    throw new FirestoreHttpError(
      'Record payload failed Firestore security blueprint validation.',
      400,
      'INVALID_RECORD_SCHEMA',
      diag
    );
  }

  // Send :commit directly with currentDocument: { exists: false } + server REQUEST_TIME transforms.
  // Never issue an unguarded GET before :commit so missing documents do not fail allow-get checks.
  const res = await fetch(buildFirestoreUrl(config, ':commit'), {
    method: 'POST',
    headers: buildFirestoreHeaders(config, idToken, true),
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields,
          },
          currentDocument: { exists: false },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        },
      ],
    }),
  });

  if (res.ok) {
    const commitBody = (await res.json().catch(() => ({}))) as {
      commitTime?: string;
      writeResults?: Array<{ updateTime?: string }>;
    };
    const serverTime =
      commitBody.writeResults?.[0]?.updateTime ||
      commitBody.commitTime ||
      new Date().toISOString();

    recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'create',
      stage: 'commit_create',
      verifiedUid: ownerId,
      claimsSummary,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: id,
      documentPath: docRelPath,
      ownerIdMatch: validation.ownerIdMatch,
      validation,
      firestoreHttpStatus: res.status,
      firestoreResponseBody: `committed at ${serverTime}`,
      outcome: 'success',
    });

    try {
      const created = await getUserRecordById(idToken, id);
      return { record: created, deduplicated: false };
    } catch {
      return {
        record: {
          ...payload,
          createdAt: serverTime,
          updatedAt: serverTime,
        },
        deduplicated: false,
      };
    }
  }

  const bodyText = await res.text().catch(() => '');
  const isDuplicateConflict =
    res.status === 409 ||
    bodyText.includes('ALREADY_EXISTS') ||
    bodyText.includes('FAILED_PRECONDITION');

  if (isDuplicateConflict) {
    try {
      const existingRecord = await getUserRecordById(idToken, id);
      if (existingRecord.ownerId === ownerId) {
        recordDiagnostic({
          timestamp: new Date().toISOString(),
          operation: 'create',
          stage: 'batch_get_dedup',
          verifiedUid: ownerId,
          claimsSummary,
          targetProjectId: config.projectId,
          targetDatabaseId: config.firestoreDatabaseId,
          collection: 'analysisRecords',
          documentId: id,
          documentPath: docRelPath,
          ownerIdMatch: true,
          validation,
          firestoreHttpStatus: res.status,
          firestoreResponseBody: sanitizeForLog(bodyText),
          outcome: 'deduplicated',
        });
        return { record: existingRecord, deduplicated: true };
      }
      const diag = recordDiagnostic({
        timestamp: new Date().toISOString(),
        operation: 'create',
        stage: 'batch_get_dedup',
        verifiedUid: ownerId,
        claimsSummary,
        targetProjectId: config.projectId,
        targetDatabaseId: config.firestoreDatabaseId,
        collection: 'analysisRecords',
        documentId: id,
        documentPath: docRelPath,
        ownerIdMatch: false,
        validation,
        firestoreHttpStatus: 403,
        firestoreResponseBody: 'Existing document belongs to another ownerId.',
        outcome: 'error',
      });
      throw new FirestoreHttpError(
        'You do not have permission to overwrite this record.',
        403,
        'PERMISSION_DENIED',
        diag
      );
    } catch (dedupErr) {
      if (dedupErr instanceof FirestoreHttpError && dedupErr.code === 'PERMISSION_DENIED') {
        throw dedupErr;
      }
      // Fall through to report the original :commit conflict
    }
  }

  const diag = recordDiagnostic({
    timestamp: new Date().toISOString(),
    operation: 'create',
    stage: 'commit_create',
    verifiedUid: ownerId,
    claimsSummary,
    targetProjectId: config.projectId,
    targetDatabaseId: config.firestoreDatabaseId,
    collection: 'analysisRecords',
    documentId: id,
    documentPath: docRelPath,
    ownerIdMatch: validation.ownerIdMatch,
    validation,
    firestoreHttpStatus: res.status,
    firestoreResponseBody: sanitizeForLog(bodyText),
    outcome: 'error',
  });
  throw parseFirestoreErrorResponse(res.status, bodyText, diag);
}

export async function updateUserRecord(
  idToken: string,
  ownerId: string,
  recordId: string,
  patch: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (!VALID_ID_REGEX.test(recordId)) {
    throw new FirestoreHttpError('Invalid record ID format.', 400, 'INVALID_ID');
  }
  const config = getFirebaseConfig();
  if (!config) {
    throw new FirestoreHttpError('Firebase is not configured.', 503, 'FIREBASE_NOT_CONFIGURED');
  }

  const existingRecord = await getUserRecordById(idToken, recordId);
  if (existingRecord.ownerId !== ownerId) {
    throw new FirestoreHttpError('You do not own this record.', 403, 'PERMISSION_DENIED');
  }

  const mergedFields: Record<string, FirestoreValue> = {};
  const editableKeys = new Set(['title', 'category', 'notes', 'englishTranslation', 'excerpt']);
  const updatePaths: string[] = [];

  for (const [k, v] of Object.entries(patch)) {
    if (!editableKeys.has(k) || v === undefined) continue;
    if (k === 'title') {
      const clean = String(v).trim().slice(0, 500);
      if (!clean) throw new FirestoreHttpError('Title cannot be empty.', 400, 'INVALID_TITLE');
      mergedFields.title = toFirestoreValue(clean);
      updatePaths.push('title');
    } else if (k === 'category') {
      const cat = String(v);
      if (!VALID_CATEGORIES.has(cat)) {
        throw new FirestoreHttpError('Invalid category.', 400, 'INVALID_CATEGORY');
      }
      mergedFields.category = toFirestoreValue(cat);
      updatePaths.push('category');
    } else if (k === 'notes') {
      mergedFields.notes = toFirestoreValue(String(v).slice(0, 2000));
      updatePaths.push('notes');
    } else if (k === 'englishTranslation') {
      mergedFields.englishTranslation = toFirestoreValue(String(v).slice(0, 20000));
      updatePaths.push('englishTranslation');
    } else if (k === 'excerpt') {
      mergedFields.excerpt = toFirestoreValue(String(v).slice(0, 20000));
      updatePaths.push('excerpt');
    }
  }

  if (updatePaths.length === 0) {
    return existingRecord;
  }

  const docName = getDocResourcePath(config, recordId);

  const res = await fetch(buildFirestoreUrl(config, ':commit'), {
    method: 'POST',
    headers: buildFirestoreHeaders(config, idToken, true),
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: mergedFields,
          },
          updateMask: {
            fieldPaths: updatePaths,
          },
          currentDocument: { exists: true },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const diag = recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'update',
      stage: 'commit_update',
      verifiedUid: ownerId,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: recordId,
      documentPath: `analysisRecords/${recordId}`,
      ownerIdMatch: true,
      firestoreHttpStatus: res.status,
      firestoreResponseBody: sanitizeForLog(bodyText),
      outcome: 'error',
    });
    throw parseFirestoreErrorResponse(res.status, bodyText, diag);
  }

  return getUserRecordById(idToken, recordId);
}

export async function deleteUserRecord(
  idToken: string,
  ownerId: string,
  recordId: string
): Promise<void> {
  if (!VALID_ID_REGEX.test(recordId)) {
    throw new FirestoreHttpError('Invalid record ID format.', 400, 'INVALID_ID');
  }
  const config = getFirebaseConfig();
  if (!config) {
    throw new FirestoreHttpError('Firebase is not configured.', 503, 'FIREBASE_NOT_CONFIGURED');
  }
  const existingRecord = await getUserRecordById(idToken, recordId);
  if (existingRecord.ownerId !== ownerId) {
    throw new FirestoreHttpError('You do not own this record.', 403, 'PERMISSION_DENIED');
  }
  const res = await fetch(
    buildFirestoreUrl(config, `/analysisRecords/${encodeURIComponent(recordId)}`),
    {
      method: 'DELETE',
      headers: buildFirestoreHeaders(config, idToken),
    }
  );

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const diag = recordDiagnostic({
      timestamp: new Date().toISOString(),
      operation: 'delete',
      stage: 'delete',
      verifiedUid: ownerId,
      targetProjectId: config.projectId,
      targetDatabaseId: config.firestoreDatabaseId,
      collection: 'analysisRecords',
      documentId: recordId,
      documentPath: `analysisRecords/${recordId}`,
      ownerIdMatch: true,
      firestoreHttpStatus: res.status,
      firestoreResponseBody: sanitizeForLog(bodyText),
      outcome: 'error',
    });
    throw parseFirestoreErrorResponse(res.status, bodyText, diag);
  }
}
