import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, type FirestoreErrorInfo, OperationType } from '../lib/firebase';
import {
  AiTextAnalysisDetails,
  AnalysisRecord,
} from '../types/analysis';

const LOCAL_STORAGE_PREFIX = 'mmfn_uid_records_v1_';
const MAX_LOCAL_RECORDS = 100;

export type RecordStorageMode = 'none' | 'firestore' | 'local_fallback';

export interface SaveRecordOutcome {
  storageOrigin: 'firestore' | 'local_fallback' | 'session_only';
  message: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{2,128}$/;

function normalizeRecordId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned.length >= 2 && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `REC-${Date.now().toString(36)}`;
}

function getLocalStorageKey(uid: string): string {
  return `${LOCAL_STORAGE_PREFIX}${uid}`;
}

function readLocalRecords(uid: string): AnalysisRecord[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(getLocalStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is AnalysisRecord => Boolean(item && typeof item.id === 'string'))
      .map((item) => ({
        ...item,
        ownerId: uid,
        storageOrigin: 'local_fallback' as const,
      }));
  } catch {
    return [];
  }
}

function writeLocalRecords(uid: string, records: AnalysisRecord[]): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const sanitized = records.slice(0, MAX_LOCAL_RECORDS).map((r) => ({
      ...r,
      ownerId: uid,
      storageOrigin: 'local_fallback' as const,
    }));
    window.localStorage.setItem(getLocalStorageKey(uid), JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function upsertLocalRecord(uid: string, record: AnalysisRecord): AnalysisRecord {
  const existing = readLocalRecords(uid);
  const nowIso = new Date().toISOString();
  const nextRec: AnalysisRecord = {
    ...record,
    ownerId: uid,
    createdAt: record.createdAt || nowIso,
    updatedAt: nowIso,
    storageOrigin: 'local_fallback',
  };
  const filtered = existing.filter((r) => r.id !== nextRec.id);
  writeLocalRecords(uid, [nextRec, ...filtered]);
  return nextRec;
}

function removeLocalRecord(uid: string, id: string): void {
  const existing = readLocalRecords(uid);
  const filtered = existing.filter((r) => r.id !== id);
  if (filtered.length !== existing.length) {
    writeLocalRecords(uid, filtered);
  }
}

function logFirestorePermissionDiagnostic(
  err: unknown,
  operationType: OperationType,
  path: string
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: err instanceof Error ? err.message : String(err),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.warn('Firestore operation failed; activating UID-scoped localStorage fallback:', JSON.stringify(errInfo));
  return errInfo;
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function sanitizeAiAnalysisForFirestore(
  ai: AiTextAnalysisDetails | undefined
): Record<string, unknown> | undefined {
  if (!ai) return undefined;
  const out: Record<string, unknown> = {
    assessmentLabel: ai.assessmentLabel || 'Inconclusive',
    ...(typeof ai.confidence === 'number' && Number.isFinite(ai.confidence)
      ? { confidence: clampNum(ai.confidence, 0, 100, 0) }
      : {}),
    explanation: String(ai.explanation || '').slice(0, 5000),
    supportingEvidence: Array.isArray(ai.supportingEvidence)
      ? ai.supportingEvidence.slice(0, 20).map((s) => String(s).slice(0, 500))
      : [],
    extractedClaims: Array.isArray(ai.extractedClaims)
      ? ai.extractedClaims.slice(0, 25).map((c) => ({
          claim: String(c?.claim || '').slice(0, 1000),
          claimType: String(c?.claimType || 'claim').slice(0, 100),
          verificationStatus: String(c?.verificationStatus || 'Unverified').slice(0, 100),
        }))
      : [],
    namedEntities: Array.isArray(ai.namedEntities)
      ? ai.namedEntities.slice(0, 40).map((s) => String(s).slice(0, 200))
      : [],
    datesFound: Array.isArray(ai.datesFound)
      ? ai.datesFound.slice(0, 30).map((s) => String(s).slice(0, 100))
      : [],
    numbersFound: Array.isArray(ai.numbersFound)
      ? ai.numbersFound.slice(0, 40).map((s) => String(s).slice(0, 100))
      : [],
    suspiciousPhrases: Array.isArray(ai.suspiciousPhrases)
      ? ai.suspiciousPhrases.slice(0, 30).map((s) => String(s).slice(0, 200))
      : [],
    riskIndicators: Array.isArray(ai.riskIndicators)
      ? ai.riskIndicators.slice(0, 20).map((r) => ({
          indicator: String(r?.indicator || '').slice(0, 200),
          severity:
            r?.severity === 'high' || r?.severity === 'medium' || r?.severity === 'low'
              ? r.severity
              : 'low',
          rationale: String(r?.rationale || '').slice(0, 500),
        }))
      : [],
    normalizedText: String(ai.normalizedText || '').slice(0, 20000),
    factCheckBoundary: String(ai.factCheckBoundary || '').slice(0, 1500),
    aiModel: String(ai.aiModel || 'gemini').slice(0, 100),
    analyzedAt: String(ai.analyzedAt || new Date().toISOString()).slice(0, 64),
  };

  if (ai.publisher) out.publisher = String(ai.publisher).slice(0, 300);
  if (ai.author) out.author = String(ai.author).slice(0, 300);
  if (ai.publishedDate) out.publishedDate = String(ai.publishedDate).slice(0, 64);
  if (ai.articleDescription) {
    out.articleDescription = String(ai.articleDescription).slice(0, 2000);
  }
  return out;
}

function sanitizeRecordForFirestore(
  record: AnalysisRecord,
  ownerUid: string
): Record<string, unknown> {
  const id = normalizeRecordId(record.id);
  const inferenceOrigin =
    record.inferenceOrigin === 'sample_reference'
      ? 'client_preprocessed'
      : record.inferenceOrigin;

  const docData: Record<string, unknown> = {
    id,
    ownerId: ownerUid,
    title: String(record.title || 'Untitled Analysis').slice(0, 500),
    contentType: record.contentType,
    category: record.category,
    language: record.language,
    classification: record.classification,
    confidence:
      record.confidence === null || record.confidence === undefined
        ? null
        : clampNum(record.confidence, 0, 100, 0),
    sensationalismIndex:
      record.sensationalismIndex === null || record.sensationalismIndex === undefined
        ? null
        : clampNum(record.sensationalismIndex, 0, 100, 0),
    wordCount: clampNum(record.wordCount, 0, 500000, 0),
    punctuationDensity: clampNum(record.punctuationDensity, 0, 100, 0),
    claimCount: clampNum(record.claimCount, 0, 10000, 0),
    inferenceOrigin,
    excerpt: String(record.excerpt || '').slice(0, 20000),
    evidenceDisclaimer: String(
      record.evidenceDisclaimer ||
        'Automated assessment output; independent verification remains authoritative.'
    ).slice(0, 1000),
    importantTokens: Array.isArray(record.importantTokens)
      ? record.importantTokens.slice(0, 50).map((t) => ({
          token: String(t?.token || '').slice(0, 100),
          weight: typeof t?.weight === 'number' && Number.isFinite(t.weight) ? t.weight : 0,
          frequency:
            typeof t?.frequency === 'number' && Number.isFinite(t.frequency)
              ? t.frequency
              : 1,
        }))
      : [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (record.detectedScript) {
    docData.detectedScript = String(record.detectedScript).slice(0, 100);
  }
  if (record.source) {
    docData.source = String(record.source).slice(0, 300);
  }
  if (record.sourceUrl && /^https?:\/\//i.test(record.sourceUrl)) {
    docData.sourceUrl = String(record.sourceUrl).slice(0, 1000);
  }
  if (record.timestamp) {
    docData.timestamp = String(record.timestamp).slice(0, 64);
  }
  if (record.assessmentLabel) {
    docData.assessmentLabel = record.assessmentLabel;
  }
  if (record.englishTranslation) {
    docData.englishTranslation = String(record.englishTranslation).slice(0, 20000);
  }
  if (record.preprocessing) {
    docData.preprocessing = {
      rawCharacterCount: record.preprocessing.rawCharacterCount ?? 0,
      normalizedCharacterCount:
        record.preprocessing.normalizedCharacterCount ??
        record.preprocessing.rawCharacterCount ??
        0,
      rawWordCount: record.preprocessing.rawWordCount ?? 0,
      cleanedWordCount: record.preprocessing.cleanedWordCount ?? 0,
      sentenceCount: record.preprocessing.sentenceCount ?? 0,
      stopwordsRemoved: record.preprocessing.stopwordsRemoved ?? 0,
      lexicalDiversity: record.preprocessing.lexicalDiversity ?? 0,
      exclamationCount: record.preprocessing.exclamationCount ?? 0,
      uppercaseRatio: record.preprocessing.uppercaseRatio ?? 0,
      normalizedTokens: (record.preprocessing.normalizedTokens || []).slice(0, 40),
      normalizedText: (record.preprocessing.normalizedText || '').slice(0, 20000),
      preprocessingStatus: record.preprocessing.preprocessingStatus || 'Completed',
    };
  }
  if (Array.isArray(record.timestamps) && record.timestamps.length > 0) {
    docData.timestamps = record.timestamps.slice(0, 100).map((seg) => ({
      timestamp: String(seg.timestamp || '00:00'),
      seconds: typeof seg.seconds === 'number' ? seg.seconds : 0,
      ...(seg.language ? { language: seg.language } : {}),
      ...(seg.ocrText ? { ocrText: String(seg.ocrText).slice(0, 2000) } : {}),
      ...(seg.speechText ? { speechText: String(seg.speechText).slice(0, 2000) } : {}),
      ...(seg.englishTranslation
        ? { englishTranslation: String(seg.englishTranslation).slice(0, 2000) }
        : {}),
      segmentLabel: seg.segmentLabel,
      confidence: seg.confidence ?? null,
      notes: String(seg.notes || '').slice(0, 500),
    }));
  }
  if (
    record.extractionStatus &&
    ['Accessible', 'Partial', 'Blocked', 'Extracted'].includes(record.extractionStatus)
  ) {
    docData.extractionStatus = record.extractionStatus;
  }
  const cleanAi = sanitizeAiAnalysisForFirestore(record.aiAnalysis);
  if (cleanAi) {
    docData.aiAnalysis = cleanAi;
  }
  if (record.notes) {
    docData.notes = String(record.notes).slice(0, 2000);
  }

  return docData;
}

function docSnapshotToRecord(data: Record<string, unknown>): AnalysisRecord {
  const toIso = (val: unknown): string | undefined => {
    if (typeof val === 'string') return val;
    if (val instanceof Timestamp) return val.toDate().toISOString();
    if (
      val &&
      typeof val === 'object' &&
      'toDate' in val &&
      typeof (val as { toDate?: unknown }).toDate === 'function'
    ) {
      return (val as { toDate: () => Date }).toDate().toISOString();
    }
    return undefined;
  };

  return {
    ...(data as unknown as AnalysisRecord),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    storageOrigin: 'firestore',
  };
}

export async function listRecordsForUser(uid: string): Promise<{
  records: AnalysisRecord[];
  storageMode: RecordStorageMode;
  warning?: string;
}> {
  const localRecords = readLocalRecords(uid);

  try {
    const q = query(
      collection(db, 'analysisRecords'),
      where('ownerId', '==', uid)
    );
    const snap = await getDocs(q);
    const firestoreRecords: AnalysisRecord[] = snap.docs.map((d) =>
      docSnapshotToRecord(d.data() as Record<string, unknown>)
    );

    const byId = new Map<string, AnalysisRecord>();
    for (const r of firestoreRecords) {
      byId.set(r.id, r);
    }
    for (const r of localRecords) {
      if (!byId.has(r.id)) {
        byId.set(r.id, r);
      }
    }

    const merged = Array.from(byId.values()).sort((a, b) => {
      const ta = Date.parse(a.updatedAt || a.createdAt || a.timestamp || '') || 0;
      const tb = Date.parse(b.updatedAt || b.createdAt || b.timestamp || '') || 0;
      return tb - ta;
    });

    return {
      records: merged,
      storageMode: 'firestore',
    };
  } catch (err) {
    const info = logFirestorePermissionDiagnostic(
      err,
      OperationType.LIST,
      'analysisRecords'
    );
    return {
      records: localRecords,
      storageMode: 'local_fallback',
      warning: `Firestore read denied/unavailable (${info.error}). Loaded ${localRecords.length} record(s) from UID-scoped browser localStorage fallback (NOT synced to Firestore).`,
    };
  }
}

export async function createRecordForUser(
  uid: string,
  record: AnalysisRecord
): Promise<{
  record: AnalysisRecord;
  storageOrigin: 'firestore' | 'local_fallback';
  deduplicated?: boolean;
  warning?: string;
}> {
  const id = normalizeRecordId(record.id);
  const normalizedInput: AnalysisRecord = { ...record, id, ownerId: uid };
  const docRef = doc(db, 'analysisRecords', id);

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      if (existingData.ownerId === uid) {
        return {
          record: docSnapshotToRecord(existingData),
          storageOrigin: 'firestore',
          deduplicated: true,
        };
      }
    }

    const sanitized = sanitizeRecordForFirestore(normalizedInput, uid);
    await setDoc(docRef, sanitized);

    const nowIso = new Date().toISOString();
    return {
      record: {
        ...normalizedInput,
        createdAt: normalizedInput.createdAt || nowIso,
        updatedAt: nowIso,
        storageOrigin: 'firestore',
      },
      storageOrigin: 'firestore',
    };
  } catch (err) {
    const info = logFirestorePermissionDiagnostic(
      err,
      OperationType.CREATE,
      `analysisRecords/${id}`
    );
    const localSaved = upsertLocalRecord(uid, normalizedInput);
    return {
      record: localSaved,
      storageOrigin: 'local_fallback',
      warning: `Firestore write denied/unavailable (${info.error}). Saved in UID-scoped browser localStorage fallback only — NOT saved in Firestore.`,
    };
  }
}

export async function updateRecordForUser(
  uid: string,
  id: string,
  patch: Partial<
    Pick<AnalysisRecord, 'title' | 'category' | 'notes' | 'englishTranslation' | 'excerpt'>
  >,
  currentRecord?: AnalysisRecord
): Promise<{
  record: AnalysisRecord;
  storageOrigin: 'firestore' | 'local_fallback';
  warning?: string;
}> {
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.title !== undefined) cleanPatch.title = String(patch.title).slice(0, 500);
  if (patch.category !== undefined) cleanPatch.category = patch.category;
  if (patch.notes !== undefined) cleanPatch.notes = String(patch.notes).slice(0, 2000);
  if (patch.englishTranslation !== undefined) {
    cleanPatch.englishTranslation = String(patch.englishTranslation).slice(0, 20000);
  }
  if (patch.excerpt !== undefined) cleanPatch.excerpt = String(patch.excerpt).slice(0, 20000);

  if (currentRecord?.storageOrigin !== 'local_fallback') {
    try {
      const docRef = doc(db, 'analysisRecords', id);
      await updateDoc(docRef, cleanPatch);
      const updated = {
        ...(currentRecord || ({ id } as AnalysisRecord)),
        ...patch,
        ownerId: uid,
        updatedAt: new Date().toISOString(),
        storageOrigin: 'firestore' as const,
      };
      return { record: updated, storageOrigin: 'firestore' };
    } catch (err) {
      const info = logFirestorePermissionDiagnostic(
        err,
        OperationType.UPDATE,
        `analysisRecords/${id}`
      );
      const localUpdated = upsertLocalRecord(uid, {
        ...(currentRecord || ({ id } as AnalysisRecord)),
        ...patch,
      });
      return {
        record: localUpdated,
        storageOrigin: 'local_fallback',
        warning: `Firestore update denied (${info.error}). Updated in UID-scoped browser localStorage fallback only.`,
      };
    }
  }

  const localUpdated = upsertLocalRecord(uid, {
    ...(currentRecord || ({ id } as AnalysisRecord)),
    ...patch,
  });
  return { record: localUpdated, storageOrigin: 'local_fallback' };
}

export async function deleteRecordForUser(
  uid: string,
  id: string,
  currentRecord?: AnalysisRecord
): Promise<{
  deletedFromFirestore: boolean;
  warning?: string;
}> {
  removeLocalRecord(uid, id);

  if (currentRecord?.storageOrigin === 'local_fallback') {
    return { deletedFromFirestore: false };
  }

  try {
    await deleteDoc(doc(db, 'analysisRecords', id));
    return { deletedFromFirestore: true };
  } catch (err) {
    const info = logFirestorePermissionDiagnostic(
      err,
      OperationType.DELETE,
      `analysisRecords/${id}`
    );
    return {
      deletedFromFirestore: false,
      warning: `Removed from local view/storage, but Firestore delete failed (${info.error}).`,
    };
  }
}
