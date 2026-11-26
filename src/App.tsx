import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  AnalysisRecord,
  DatasetScope,
  FastApiConnectionState,
  PageId,
} from './types/analysis';
import { SAMPLE_RECORDS } from './data/sampleDataset';
import {
  checkFastApiHealth,
  getDefaultFastApiUrl,
} from './services/fastApiClient';
import { auth, googleProvider } from './lib/firebase';
import {
  createRecordForUser,
  deleteRecordForUser,
  listRecordsForUser,
  RecordStorageMode,
  SaveRecordOutcome,
  updateRecordForUser,
} from './services/recordsApi';
import { SidebarLayout } from './components/layout/SidebarLayout';
import { FastApiModal } from './components/shared/FastApiModal';
import { DashboardPage } from './pages/DashboardPage';
import { UrlAnalyzerPage } from './pages/UrlAnalyzerPage';
import { VideoAnalyzerPage } from './pages/VideoAnalyzerPage';
import { ImageAnalyzerPage } from './pages/ImageAnalyzerPage';
import { ScreenRecordingAnalyzerPage } from './pages/ScreenRecordingAnalyzerPage';
import { TextAnalyzerPage } from './pages/TextAnalyzerPage';
import { StatisticalAnalysisPage } from './pages/StatisticalAnalysisPage';
import { PatternAnalysisPage } from './pages/PatternAnalysisPage';
import { ModelPerformancePage } from './pages/ModelPerformancePage';
import { ReportsPage } from './pages/ReportsPage';

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [datasetScope, setDatasetScope] = useState<DatasetScope>('all');
  const [liveRecords, setLiveRecords] = useState<AnalysisRecord[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>(
    SAMPLE_RECORDS[0].id
  );
  const [fastApiModalOpen, setFastApiModalOpen] = useState(false);
  const [testingFastApi, setTestingFastApi] = useState(false);
  const [connection, setConnection] = useState<FastApiConnectionState>({
    baseUrl: getDefaultFastApiUrl(),
    backendMode: 'express_gemini',
    connected: false,
    lastChecked: null,
    statusMessage: 'Connecting to built-in Express + Gemini /api backend...',
  });

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [firestoreSyncing, setFirestoreSyncing] = useState<boolean>(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<RecordStorageMode>('none');

  // Check Express /api/health automatically on mount
  useEffect(() => {
    let active = true;
    void checkFastApiHealth(getDefaultFastApiUrl()).then((state) => {
      if (active) setConnection(state);
    });
    return () => {
      active = false;
    };
  }, []);

  const lastSignedInUidRef = useRef<string | null>(null);

  // Listen to Firebase Auth state and load persisted records (Firestore with UID-scoped localStorage fallback)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      if (!nextUser) {
        lastSignedInUidRef.current = null;
        setStorageMode('none');
        return;
      }

      const switchedAccount =
        lastSignedInUidRef.current !== null &&
        lastSignedInUidRef.current !== nextUser.uid;
      lastSignedInUidRef.current = nextUser.uid;
      if (switchedAccount) {
        setLiveRecords([]);
      }

      setFirestoreSyncing(true);
      setFirestoreError(null);
      try {
        const result = await listRecordsForUser(nextUser.uid);
        setStorageMode(result.storageMode);
        if (result.warning) {
          setFirestoreError(result.warning);
        }
        setLiveRecords((prev) => {
          const map = new Map<string, AnalysisRecord>();
          for (const item of result.records) map.set(item.id, item);
          if (!switchedAccount) {
            for (const item of prev) {
              if (!map.has(item.id)) map.set(item.id, item);
            }
          }
          return Array.from(map.values());
        });
      } catch (err) {
        setStorageMode('local_fallback');
        setFirestoreError(
          err instanceof Error
            ? `Failed to load persisted records: ${err.message}`
            : 'Failed to load persisted records.'
        );
      } finally {
        setFirestoreSyncing(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const scopedRecords = useMemo(() => {
    if (datasetScope === 'live') return liveRecords;
    if (datasetScope === 'sample') return SAMPLE_RECORDS;
    return [...liveRecords, ...SAMPLE_RECORDS];
  }, [datasetScope, liveRecords]);

  const savedIds = useMemo(
    () => new Set(liveRecords.map((r) => r.id).concat(SAMPLE_RECORDS.map((r) => r.id))),
    [liveRecords]
  );

  const handleSelectPage = (page: PageId) => {
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSignIn = async () => {
    setFirestoreError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setFirestoreError(
        err instanceof Error
          ? `Google sign-in failed: ${err.message}`
          : 'Google sign-in failed.'
      );
    }
  };

  const handleSignOut = async () => {
    setFirestoreError(null);
    try {
      await signOut(auth);
      setLiveRecords([]);
      setStorageMode('none');
    } catch (err) {
      setFirestoreError(
        err instanceof Error ? err.message : 'Sign-out failed.'
      );
    }
  };

  const handleSaveRecord = async (
    newRecord: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ): Promise<SaveRecordOutcome> => {
    const cleanRecord: AnalysisRecord = {
      ...newRecord,
      inferenceOrigin:
        newRecord.inferenceOrigin === 'sample_reference'
          ? 'client_preprocessed'
          : newRecord.inferenceOrigin,
    };

    const initialOrigin: SaveRecordOutcome['storageOrigin'] = options?.alreadyPersisted
      ? 'firestore'
      : auth.currentUser
      ? 'firestore'
      : 'session_only';

    const sessionMarked: AnalysisRecord = {
      ...cleanRecord,
      storageOrigin: initialOrigin,
    };

    // Always keep immediate session state responsive and deduplicated
    setLiveRecords((prev) => {
      const idx = prev.findIndex((r) => r.id === sessionMarked.id);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = sessionMarked;
        return next;
      }
      return [sessionMarked, ...prev];
    });
    setSelectedReportId(sessionMarked.id);

    if (options?.alreadyPersisted) {
      setStorageMode('firestore');
      setFirestoreError(null);
      return {
        storageOrigin: 'firestore',
        message: `Saved to Firebase Firestore (ID: ${cleanRecord.id}).`,
      };
    }

    const currentUser = auth.currentUser;
    if (!currentUser) {
      const msg =
        'Saved in current browser session only (NOT saved in Firestore or browser storage). Sign in with Google above to persist records across refreshes.';
      setFirestoreError(msg);
      return {
        storageOrigin: 'session_only',
        message: msg,
      };
    }

    setFirestoreSyncing(true);
    setFirestoreError(null);
    try {
      const outcome = await createRecordForUser(currentUser.uid, cleanRecord);
      setLiveRecords((prev) =>
        prev.map((r) => (r.id === cleanRecord.id ? outcome.record : r))
      );
      setStorageMode(outcome.storageOrigin);

      if (outcome.storageOrigin === 'local_fallback') {
        const msg =
          outcome.warning ||
          `Firestore permission denied/unavailable. Saved record ${cleanRecord.id} in UID-scoped browser localStorage fallback only (NOT saved in Firestore).`;
        setFirestoreError(msg);
        return {
          storageOrigin: 'local_fallback',
          message: msg,
        };
      }

      return {
        storageOrigin: 'firestore',
        message: outcome.deduplicated
          ? `Matched existing persisted record (${cleanRecord.id}) in Firebase Firestore.`
          : `Saved to Firebase Firestore (ID: ${cleanRecord.id}).`,
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? `Record persistence warning: ${err.message}`
          : 'Failed to persist record.';
      setFirestoreError(msg);
      return {
        storageOrigin: 'session_only',
        message: msg,
      };
    } finally {
      setFirestoreSyncing(false);
    }
  };

  const handleUpdateRecord = async (
    id: string,
    patch: Partial<Pick<AnalysisRecord, 'title' | 'category' | 'notes'>>
  ) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setLiveRecords((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
      );
      return;
    }

    const existingRec = liveRecords.find((r) => r.id === id);
    setFirestoreSyncing(true);
    setFirestoreError(null);
    try {
      const outcome = await updateRecordForUser(
        currentUser.uid,
        id,
        patch,
        existingRec
      );
      setLiveRecords((prev) => prev.map((r) => (r.id === id ? outcome.record : r)));
      if (outcome.warning) {
        setFirestoreError(outcome.warning);
      }
    } finally {
      setFirestoreSyncing(false);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    const currentUser = auth.currentUser;
    const existingRec = liveRecords.find((r) => r.id === id);
    setFirestoreSyncing(true);
    setFirestoreError(null);
    try {
      if (currentUser) {
        const res = await deleteRecordForUser(currentUser.uid, id, existingRec);
        if (res.warning) {
          setFirestoreError(res.warning);
        }
      }
      setLiveRecords((prev) => prev.filter((r) => r.id !== id));
    } finally {
      setFirestoreSyncing(false);
    }
  };

  const handleInspectRecord = (recordId: string) => {
    setSelectedReportId(recordId);
    handleSelectPage('reports');
  };

  const handleTestFastApi = async (url: string) => {
    setTestingFastApi(true);
    const nextState = await checkFastApiHealth(url, { probeGemini: true });
    setConnection(nextState);
    setTestingFastApi(false);
  };

  return (
    <>
      <SidebarLayout
        activePage={activePage}
        onSelectPage={handleSelectPage}
        connection={connection}
        onOpenFastApiModal={() => setFastApiModalOpen(true)}
        datasetScope={datasetScope}
        onChangeDatasetScope={setDatasetScope}
        liveCount={liveRecords.length}
        sampleCount={SAMPLE_RECORDS.length}
        user={user}
        authLoading={authLoading}
        firestoreSyncing={firestoreSyncing}
        firestoreError={firestoreError}
        storageMode={storageMode}
        onDismissFirestoreError={() => setFirestoreError(null)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            records={scopedRecords}
            datasetScope={datasetScope}
            onNavigate={handleSelectPage}
            onInspectRecord={handleInspectRecord}
          />
        )}
        {activePage === 'url-analyzer' && (
          <UrlAnalyzerPage
            connection={connection}
            onSaveRecord={handleSaveRecord}
            savedIds={savedIds}
            isSignedIn={Boolean(user)}
            onSignIn={handleSignIn}
          />
        )}
        {activePage === 'video-analyzer' && (
          <VideoAnalyzerPage
            connection={connection}
            onSaveRecord={handleSaveRecord}
            savedIds={savedIds}
            isSignedIn={Boolean(user)}
            onSignIn={handleSignIn}
          />
        )}
        {activePage === 'image-analyzer' && (
          <ImageAnalyzerPage
            connection={connection}
            onSaveRecord={handleSaveRecord}
            savedIds={savedIds}
            isSignedIn={Boolean(user)}
            onSignIn={handleSignIn}
          />
        )}
        {activePage === 'screen-recording-analyzer' && (
          <ScreenRecordingAnalyzerPage
            connection={connection}
            onSaveRecord={handleSaveRecord}
            savedIds={savedIds}
            isSignedIn={Boolean(user)}
            onSignIn={handleSignIn}
          />
        )}
        {activePage === 'text-analyzer' && (
          <TextAnalyzerPage
            connection={connection}
            onSaveRecord={handleSaveRecord}
            savedIds={savedIds}
            isSignedIn={Boolean(user)}
            onSignIn={handleSignIn}
          />
        )}
        {activePage === 'statistical-analysis' && (
          <StatisticalAnalysisPage records={scopedRecords} />
        )}
        {activePage === 'pattern-analysis' && (
          <PatternAnalysisPage records={scopedRecords} />
        )}
        {activePage === 'model-performance' && <ModelPerformancePage />}
        {activePage === 'reports' && (
          <ReportsPage
            records={scopedRecords}
            selectedRecordId={selectedReportId}
            onSelectRecordId={setSelectedReportId}
            connection={connection}
            onUpdateRecord={handleUpdateRecord}
            onDeleteRecord={handleDeleteRecord}
          />
        )}
      </SidebarLayout>

      <FastApiModal
        isOpen={fastApiModalOpen}
        onClose={() => setFastApiModalOpen(false)}
        connection={connection}
        onTestConnection={handleTestFastApi}
        testing={testingFastApi}
      />
    </>
  );
}
