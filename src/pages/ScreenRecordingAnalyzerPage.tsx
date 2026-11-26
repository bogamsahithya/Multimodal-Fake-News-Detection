import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  MonitorPlay,
  Play,
  XCircle,
  Terminal,
  Film,
  Volume2,
  CheckCircle2,
  AlertCircle,
  LogIn,
} from 'lucide-react';
import {
  AnalysisRecord,
  FastApiConnectionState,
  LanguageSelection,
  NewsCategory,
  NewsLanguage,
} from '../types/analysis';
import { SAMPLE_IMAGES } from '../data/sampleDataset';
import { LanguageSelector } from '../components/shared/LanguageSelector';
import { LANGUAGE_REGISTRY } from '../utils/languageSupport';
import {
  detectLanguageDetails,
  preprocessTextClient,
} from '../utils/textProcessing';
import {
  analyzeVideoFramesLive,
  extractServerAudioWav16kHz,
  submitMediaToFastApi,
} from '../services/fastApiClient';
import type { SaveRecordOutcome } from '../services/recordsApi';
import {
  BrowserAudioExtractionResult,
  extractBrowserAudioWav16kHz,
  loadImageAsDataUrl,
  probeMp4HasAudioTrack,
} from '../components/video-analyzer/videoAnalysisUtils';
import {
  INITIAL_SCREEN_PIPELINE,
  ScreenPipelineStage,
  ScreenRecordingPipeline,
} from '../components/screen-recording-analyzer/ScreenRecordingPipeline';
import { RecordingFrameTimeline } from '../components/screen-recording-analyzer/RecordingFrameTimeline';
import { RecordingTranscriptClaims } from '../components/screen-recording-analyzer/RecordingTranscriptClaims';
import { RecordingAnalysisDashboard } from '../components/screen-recording-analyzer/RecordingAnalysisDashboard';
import {
  buildScreenRecordingReport,
  extractClaimsAndOpinions,
  extractDeduplicatedRecordingFrames,
  ExtractedScreenFrame,
  formatRecordingTime,
  FrameExtractionIntervalSec,
  OcrEngineChoice,
  RecordingClaimItem,
  RecordingSamplePreset,
  SAMPLE_SCREEN_RECORDING_PRESETS,
  ScreenRecordingReportData,
  validateRecordingFile,
} from '../components/screen-recording-analyzer/screenRecordingUtils';

interface ScreenRecordingAnalyzerPageProps {
  connection: FastApiConnectionState;
  onSaveRecord: (
    record: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ) => Promise<SaveRecordOutcome>;
  savedIds: Set<string>;
  isSignedIn?: boolean;
  onSignIn?: () => void;
}

export const ScreenRecordingAnalyzerPage: React.FC<
  ScreenRecordingAnalyzerPageProps
> = ({ connection, onSaveRecord, savedIds, isSignedIn = false, onSignIn }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [recordingFile, setRecordingFile] = useState<File | null>(null);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [resolution, setResolution] = useState<string>('-- × --');

  const [intervalSec, setIntervalSec] = useState<FrameExtractionIntervalSec>(2);
  const [ocrEngine, setOcrEngine] = useState<OcrEngineChoice>(
    'paddleocr+tesseract'
  );
  const [category, setCategory] = useState<NewsCategory>('Health');
  const [languageSelection, setLanguageSelection] =
    useState<LanguageSelection>('Auto');
  const [translateToEnglish, setTranslateToEnglish] = useState<boolean>(true);
  const [showTranslations, setShowTranslations] = useState<boolean>(true);

  const [activeMode, setActiveMode] = useState<'none' | 'upload' | 'sample'>(
    'none'
  );
  const [activeSampleId, setActiveSampleId] = useState<
    RecordingSamplePreset['id'] | null
  >(null);
  const [activeTitle, setActiveTitle] = useState<string>('');
  const [activeFileSizeLabel, setActiveFileSizeLabel] = useState<string>('--');

  const [isExtracting, setIsExtracting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<SaveRecordOutcome | null>(null);
  const [audioStatus, setAudioStatus] = useState<string>(
    'Awaiting screen recording upload or demo fixture'
  );

  const [stages, setStages] = useState<ScreenPipelineStage[]>(
    INITIAL_SCREEN_PIPELINE
  );
  const [frames, setFrames] = useState<ExtractedScreenFrame[]>([]);
  const [duplicateSkipped, setDuplicateSkipped] = useState<number>(0);
  const [editedTranscript, setEditedTranscript] = useState<string>('');
  const [claims, setClaims] = useState<RecordingClaimItem[]>([]);
  const [reportData, setReportData] =
    useState<ScreenRecordingReportData | null>(null);

  useEffect(() => {
    return () => {
      if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    };
  }, [recordingUrl]);

  const setStageList = (
    overrides: Partial<
      Record<
        ScreenPipelineStage['id'],
        { status: ScreenPipelineStage['status']; detail: string }
      >
    >
  ) => {
    setStages(
      INITIAL_SCREEN_PIPELINE.map((s) => {
        const patch = overrides[s.id];
        return patch ? { ...s, status: patch.status, detail: patch.detail } : s;
      })
    );
  };

  const resetAnalysisState = () => {
    setErrorMsg(null);
    setSaveNotice(null);
    setFrames([]);
    setDuplicateSkipped(0);
    setEditedTranscript('');
    setClaims([]);
    setReportData(null);
    setStages(INITIAL_SCREEN_PIPELINE);
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    resetAnalysisState();
    setActiveSampleId(null);

    const check = validateRecordingFile(file);
    if (!check.valid) {
      if (recordingUrl) URL.revokeObjectURL(recordingUrl);
      setRecordingFile(null);
      setRecordingUrl(null);
      setDurationSec(0);
      setResolution('-- × --');
      setActiveMode('none');
      setErrorMsg(check.reason || 'Unsupported recording file.');
      setAudioStatus('File validation failed');
      setStageList({
        upload: { status: 'error', detail: check.reason || 'Validation failed' },
      });
      return;
    }

    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    const objUrl = URL.createObjectURL(file);
    setRecordingFile(file);
    setRecordingUrl(objUrl);
    setDurationSec(0);
    setResolution('Reading metadata...');
    setActiveMode('upload');
    setActiveTitle(file.name);
    setActiveFileSizeLabel(`${check.sizeMB} MB`);
    setAudioStatus(
      `Loaded ${file.name} (${check.sizeMB} MB) — Ready for FFmpeg 16kHz audio + Gemini Vision extraction`
    );
    setStageList({
      upload: { status: 'completed', detail: `${file.name} (${check.sizeMB} MB)` },
    });
  };

  const handleLoadSamplePreset = (key: RecordingSamplePreset['id']) => {
    const preset = SAMPLE_SCREEN_RECORDING_PRESETS[key];
    resetAnalysisState();
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    setRecordingUrl(null);
    setRecordingFile(null);

    setActiveMode('sample');
    setActiveSampleId(key);
    setActiveTitle(preset.title);
    setCategory(preset.category);
    setDurationSec(preset.durationSec);
    setResolution(preset.resolution);
    setActiveFileSizeLabel('Demo Fixture');

    const fullSpeech = preset.frames
      .map((f) => f.speechText)
      .filter(Boolean)
      .join(' ');
    const extractedClaims = extractClaimsAndOpinions(preset.frames, fullSpeech);

    setFrames(preset.frames);
    setDuplicateSkipped(2);
    setEditedTranscript(fullSpeech);
    setClaims(extractedClaims);
    setAudioStatus(
      `Demo Fixture Loaded (${formatRecordingTime(
        preset.durationSec
      )}) — Click Extract & Analyze or Analyze Multimodal Evidence below to evaluate via Gemini AI`
    );

    const meta = LANGUAGE_REGISTRY[preset.language];
    setStageList({
      upload: { status: 'completed', detail: `Demo: ${preset.label}` },
      frame_extraction: {
        status: 'completed',
        detail: `${preset.frames.length} demo frame(s) · 2 duplicates skipped`,
      },
      ocr: {
        status: 'completed',
        detail: `${preset.language} (${meta.ocrCode}) demo OCR`,
      },
      audio_extraction: {
        status: 'completed',
        detail: `Demo audio context (${formatRecordingTime(preset.durationSec)})`,
      },
      speech_recognition: {
        status: 'completed',
        detail: `Demo transcript (${meta.asrCode})`,
      },
      multimodal_fusion: {
        status: 'completed',
        detail: 'Headlines, sources & conflicts mapped',
      },
      claim_extraction: {
        status: 'completed',
        detail: `${extractedClaims.length} statement(s) extracted`,
      },
      ml_classification: {
        status: 'warning',
        detail: 'Demo Fixture · Click Analyze for Gemini AI verdict',
      },
      report_generation: {
        status: 'completed',
        detail: 'Demo preview ready',
      },
    });

    const initialReport = buildScreenRecordingReport({
      filename: preset.title,
      durationSec: preset.durationSec,
      resolution: preset.resolution,
      fileSizeLabel: 'Demo Fixture',
      intervalSec,
      ocrEngine,
      duplicateFramesSkipped: 2,
      frames: preset.frames,
      editedTranscript: fullSpeech,
      editedClaims: extractedClaims,
      languageSelection,
      category: preset.category,
      translateToEnglish,
      isDemoMode: true,
    });
    setReportData(initialReport);
  };

  const handleExtractFramesAndAnalyze = async () => {
    const runningSampleDemo =
      !recordingFile && activeMode === 'sample' && activeSampleId !== null;

    if (!recordingFile && !runningSampleDemo) {
      setErrorMsg('Upload an MP4, WebM, or MOV screen recording first (or pick a Demo preset above).');
      return;
    }

    setErrorMsg(null);
    setSaveNotice(null);
    setIsExtracting(true);
    setReportData(null);

    // Path A: External Python FastAPI Backend
    if (connection.connected && connection.backendMode === 'external_fastapi' && recordingFile) {
      setStageList({
        upload: { status: 'completed', detail: recordingFile.name },
        frame_extraction: {
          status: 'processing',
          detail: `Sampling every ${intervalSec}s with deduplication...`,
        },
        audio_extraction: {
          status: 'processing',
          detail: 'Running server FFmpeg 16kHz mono stream...',
        },
      });
      try {
        const liveRes = await submitMediaToFastApi(
          connection.baseUrl,
          'screen-recording',
          recordingFile,
          { language: languageSelection, translateToEnglish }
        );

        const langMeta = LANGUAGE_REGISTRY[liveRes.language];
        const liveFrames: ExtractedScreenFrame[] = (liveRes.timestamps || []).map(
          (seg, idx) => ({
            id: `FRM-${idx + 1}`,
            timestamp: seg.timestamp,
            seconds: seg.seconds,
            imageUrl: seg.keyframeUrl || SAMPLE_IMAGES.screenFrame,
            visualDeltaPct: 100,
            ocrText: seg.ocrText || '',
            ocrConfidence: seg.confidence,
            speechText: seg.speechText || '',
            englishTranslation: seg.englishTranslation,
            language: seg.language || liveRes.language,
            script: LANGUAGE_REGISTRY[seg.language || liveRes.language].script,
            ocrEngineNote: `Live FastAPI (${ocrEngine})`,
          })
        );

        const fullSpeech =
          liveFrames
            .map((f) => f.speechText)
            .filter(Boolean)
            .join(' ') || liveRes.excerpt;
        const extractedClaims = extractClaimsAndOpinions(liveFrames, fullSpeech);

        setFrames(liveFrames);
        setDuplicateSkipped(0);
        setEditedTranscript(fullSpeech);
        setClaims(extractedClaims);
        setAudioStatus('FFmpeg audio extracted & Whisper ASR completed (FastAPI)');

        const liveReport = buildScreenRecordingReport({
          filename: recordingFile.name,
          durationSec: durationSec || 16,
          resolution,
          fileSizeLabel: activeFileSizeLabel,
          intervalSec,
          ocrEngine,
          duplicateFramesSkipped: 0,
          frames: liveFrames,
          editedTranscript: fullSpeech,
          editedClaims: extractedClaims,
          languageSelection,
          category,
          translateToEnglish,
          isDemoMode: false,
          liveRecord: liveRes,
        });
        setReportData(liveReport);
        const outcome = await onSaveRecord(liveReport.record);
        setSaveNotice(outcome);

        setStageList({
          upload: { status: 'completed', detail: recordingFile.name },
          frame_extraction: {
            status: 'completed',
            detail: `${liveFrames.length} frames processed`,
          },
          ocr: {
            status: 'completed',
            detail: `${liveRes.language} (${langMeta.script}) OCR complete`,
          },
          audio_extraction: { status: 'completed', detail: 'FFmpeg WAV extracted' },
          speech_recognition: {
            status: 'completed',
            detail: `Whisper (${langMeta.asrCode}) complete`,
          },
          multimodal_fusion: {
            status: 'completed',
            detail: 'Visual + speech contradictions checked',
          },
          claim_extraction: {
            status: 'completed',
            detail: `${extractedClaims.length} claims/opinions extracted`,
          },
          ml_classification: {
            status: 'completed',
            detail:
              liveRes.confidence !== null
                ? `${liveRes.classification} (${liveRes.confidence.toFixed(1)}%)`
                : liveRes.classification,
          },
          report_generation: {
            status: 'completed',
            detail: 'Live Dashboard & PDF ready',
          },
        });
        setIsExtracting(false);
        return;
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `FastAPI backend error: ${err.message}`
            : 'FastAPI screen recording processing failed.'
        );
        setStageList({
          upload: { status: 'completed', detail: recordingFile.name },
          frame_extraction: { status: 'error', detail: 'FastAPI request failed' },
        });
        setIsExtracting(false);
        return;
      }
    }

    // Path B: Built-in Express + FFmpeg/Web Audio + Deduplicated Frame Capture + Gemini Multimodal AI
    const sourceTitle = runningSampleDemo
      ? activeTitle || 'Sample Screen Recording'
      : recordingFile?.name || 'Screen Recording';

    let measuredDuration =
      videoRef.current?.duration && Number.isFinite(videoRef.current.duration)
        ? videoRef.current.duration
        : durationSec > 0
        ? durationSec
        : 14;

    let measuredRes = resolution;
    let rawFrames: { timestamp: string; seconds: number; imageUrl: string; visualDeltaPct: number }[] = [];
    let dupSkippedCount = duplicateSkipped;
    let audioResult: BrowserAudioExtractionResult = {
      extracted: false,
      mimeType: 'audio/wav',
      durationSec: 0,
      sampleRate: 16000,
      sizeKB: 0,
      hasAudibleSignal: false,
      reason: 'Audio extraction pending',
    };
    let audioContainerChecked = false;

    if (runningSampleDemo && activeSampleId) {
      const sampleDataUrl = await loadImageAsDataUrl(SAMPLE_IMAGES.screenFrame);
      const preset = SAMPLE_SCREEN_RECORDING_PRESETS[activeSampleId];
      rawFrames = (frames.length > 0 ? frames : preset.frames).map((f) => ({
        timestamp: f.timestamp,
        seconds: f.seconds,
        imageUrl: f.imageUrl.startsWith('data:image/') ? f.imageUrl : sampleDataUrl || f.imageUrl,
        visualDeltaPct: f.visualDeltaPct,
      }));
      audioContainerChecked = true;
      audioResult = {
        extracted: true,
        hasAudioStream: true,
        mimeType: 'audio/wav',
        durationSec: preset.durationSec,
        sampleRate: 16000,
        sizeKB: 0,
        hasAudibleSignal: false,
        reason: 'Demo transcript & capture frames ready for Gemini Vision evaluation',
      };
    } else if (recordingFile && recordingUrl) {
      setStageList({
        upload: { status: 'completed', detail: recordingFile.name },
        audio_extraction: {
          status: 'processing',
          detail: 'Probing container & extracting 16kHz Mono PCM WAV (FFmpeg + Web Audio)...',
        },
        frame_extraction: {
          status: 'processing',
          detail: `Sampling deduplicated frames every ${intervalSec}s...`,
        },
      });
      setAudioStatus('Probing audio stream & extracting 16kHz Mono PCM track...');

      const isLocalHost =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
      const canUploadToServer =
        recordingFile.size <= 28 * 1024 * 1024 ||
        (isLocalHost && recordingFile.size <= 240 * 1024 * 1024);

      let serverFallbackFrames: { timestamp: string; seconds: number; url: string }[] = [];

      if (recordingFile.size <= 28 * 1024 * 1024) {
        const serverAudio = await extractServerAudioWav16kHz(recordingFile, recordingFile.name, {
          includeFrames: true,
        });
        if (serverAudio) {
          audioContainerChecked = true;
          if (serverAudio.videoDurationSec && serverAudio.videoDurationSec > 0) {
            measuredDuration = serverAudio.videoDurationSec;
          }
          if (serverAudio.frames && serverAudio.frames.length > 0) {
            serverFallbackFrames = serverAudio.frames;
          }
          audioResult = {
            extracted: serverAudio.extracted,
            hasAudioStream: serverAudio.hasAudioStream,
            base64: serverAudio.base64,
            mimeType: 'audio/wav',
            durationSec: serverAudio.durationSec,
            sampleRate: serverAudio.sampleRate,
            sizeKB: serverAudio.sizeKB,
            hasAudibleSignal: serverAudio.hasAudibleSignal,
            reason: serverAudio.reason,
          };
        } else {
          audioResult = await extractBrowserAudioWav16kHz(recordingFile);
        }
      } else {
        const isMp4OrMov =
          /\.(mp4|mov)$/i.test(recordingFile.name) || /mp4|quicktime/i.test(recordingFile.type);
        const mp4AudioFlag = isMp4OrMov ? await probeMp4HasAudioTrack(recordingFile) : null;
        if (mp4AudioFlag === false) {
          audioContainerChecked = true;
          audioResult = {
            extracted: false,
            hasAudioStream: false,
            mimeType: 'audio/wav',
            durationSec: 0,
            sampleRate: 16000,
            sizeKB: 0,
            hasAudibleSignal: false,
            reason: 'MP4 container verified 0 audio tracks (silent screen recording).',
          };
        } else {
          audioResult = await extractBrowserAudioWav16kHz(recordingFile);
          if (!audioResult.extracted && canUploadToServer) {
            const serverAudio = await extractServerAudioWav16kHz(recordingFile, recordingFile.name, {
              includeFrames: true,
            });
            if (serverAudio) {
              audioContainerChecked = true;
              if (serverAudio.videoDurationSec && serverAudio.videoDurationSec > 0) {
                measuredDuration = serverAudio.videoDurationSec;
              }
              if (serverAudio.frames && serverAudio.frames.length > 0) {
                serverFallbackFrames = serverAudio.frames;
              }
              audioResult = {
                extracted: serverAudio.extracted,
                hasAudioStream: serverAudio.hasAudioStream,
                base64: serverAudio.base64,
                mimeType: 'audio/wav',
                durationSec: serverAudio.durationSec,
                sampleRate: serverAudio.sampleRate,
                sizeKB: serverAudio.sizeKB,
                hasAudibleSignal: serverAudio.hasAudibleSignal,
                reason: serverAudio.reason,
              };
            }
          }
        }
      }

      const extraction = await extractDeduplicatedRecordingFrames({
        objectUrl: recordingUrl,
        durationSec: measuredDuration,
        intervalSec,
      });

      if (extraction.ok && extraction.frames.length > 0) {
        rawFrames = extraction.frames;
        dupSkippedCount = extraction.duplicateSkipped;
        if (extraction.width > 0 && extraction.height > 0) {
          measuredRes = `${extraction.width} × ${extraction.height}`;
        }
      } else if (serverFallbackFrames.length > 0) {
        rawFrames = serverFallbackFrames.map((sf, i) => ({
          timestamp: sf.timestamp,
          seconds: sf.seconds,
          imageUrl: sf.url,
          visualDeltaPct: i === 0 ? 100 : 25,
        }));
        dupSkippedCount = 0;
      } else {
        const silentContainerVerified =
          audioContainerChecked && audioResult.hasAudioStream === false;
        setErrorMsg(
          extraction.error ||
            'Failed to decode frames from this screen recording. Try a standard H.264 MP4 or WebM file.'
        );
        setAudioStatus('Frame decoding failed');
        setStageList({
          upload: { status: 'completed', detail: recordingFile.name },
          audio_extraction:
            audioResult.extracted || silentContainerVerified
              ? { status: 'completed', detail: audioResult.reason }
              : { status: 'warning', detail: audioResult.reason },
          frame_extraction: {
            status: 'error',
            detail: '0 frames decoded (unsupported/corrupted codec)',
          },
        });
        setIsExtracting(false);
        return;
      }

      setResolution(measuredRes);
      setDurationSec(measuredDuration);
    }

    const validDataFrames = rawFrames.filter((f) => f.imageUrl.startsWith('data:image/'));
    if (validDataFrames.length === 0) {
      setErrorMsg('No decodable image frames were obtained for Gemini Vision analysis.');
      setIsExtracting(false);
      return;
    }

    // Send up to 6 representative deduplicated frames to stay fast inside Gemini vision latency budget
    const framesToAnalyze = validDataFrames.slice(0, 6);
    const shouldSendAudio = Boolean(
      audioResult.extracted && audioResult.base64 && audioResult.hasAudibleSignal
    );
    const silentContainerVerified =
      audioContainerChecked && audioResult.hasAudioStream === false;
    const userTypedTranscript = editedTranscript.trim();

    setStageList({
      upload: { status: 'completed', detail: sourceTitle },
      frame_extraction: {
        status: 'completed',
        detail: `${rawFrames.length} unique frame(s) · ${dupSkippedCount} duplicate(s) skipped`,
      },
      ocr: {
        status: 'processing',
        detail: `Running Gemini Vision multilingual OCR on ${framesToAnalyze.length} frame(s)...`,
      },
      audio_extraction:
        runningSampleDemo || audioResult.extracted || silentContainerVerified
          ? { status: 'completed', detail: audioResult.reason }
          : { status: 'warning', detail: audioResult.reason },
      speech_recognition: shouldSendAudio
        ? { status: 'processing', detail: 'Transcribing 16kHz WAV speech via Gemini ASR...' }
        : userTypedTranscript
        ? { status: 'completed', detail: 'Using loaded/supplied transcript text' }
        : audioResult.extracted
        ? { status: 'completed', detail: 'Audio scanned (silent/non-verbal)' }
        : silentContainerVerified
        ? { status: 'completed', detail: 'Silent capture verified (0 audio tracks)' }
        : { status: 'warning', detail: 'Audio stream unavailable (visual-only)' },
      multimodal_fusion: {
        status: 'processing',
        detail: 'Checking spoken vs. displayed on-screen claims...',
      },
      claim_extraction: {
        status: 'processing',
        detail: 'Separating factual claims from opinions...',
      },
      ml_classification: {
        status: 'processing',
        detail: 'Running Gemini AI multimodal assessment...',
      },
      report_generation: {
        status: 'processing',
        detail: 'Building dashboard, PDF & JSON reports...',
      },
    });
    setAudioStatus(audioResult.reason);

    try {
      const liveRes = await analyzeVideoFramesLive(connection.baseUrl, {
        frames: framesToAnalyze.map((f) => ({
          timestamp: f.timestamp,
          seconds: f.seconds,
          mimeType: 'image/jpeg',
          imageBase64: f.imageUrl,
        })),
        ...(shouldSendAudio
          ? { audioBase64: audioResult.base64, audioMimeType: 'audio/wav' }
          : {}),
        filename: sourceTitle,
        durationSec: measuredDuration,
        transcript: userTypedTranscript || undefined,
        language: languageSelection,
        category,
        contentType: 'screen_recording',
        translateToEnglish,
        saveRecord: true,
      });

      const resolvedLang = liveRes.detectedLanguage;
      const resolvedScript = LANGUAGE_REGISTRY[resolvedLang].script;

      const enrichedFrames: ExtractedScreenFrame[] = rawFrames.map((f, idx) => {
        const insight = liveRes.frameInsights[idx];
        const origSample = runningSampleDemo ? frames[idx] : undefined;
        const ocrText =
          insight?.ocrText || origSample?.ocrText || '';
        const speechText =
          (liveRes.speechDetected ? insight?.speechText : '') ||
          origSample?.speechText ||
          '';
        return {
          id: `FRM-${idx + 1}`,
          timestamp: f.timestamp,
          seconds: f.seconds,
          imageUrl: f.imageUrl,
          visualDeltaPct: f.visualDeltaPct,
          ocrText,
          ocrConfidence: null,
          speechText,
          englishTranslation: origSample?.englishTranslation,
          language: resolvedLang,
          script: resolvedScript,
          ocrEngineNote: `Gemini Vision OCR (${liveRes.videoAssessment.model}) · Δ ${f.visualDeltaPct.toFixed(1)}%`,
        };
      });

      const resolvedTranscript =
        userTypedTranscript ||
        (liveRes.speechDetected ? liveRes.spokenTranscript.trim() : '');
      const extractedClaims = extractClaimsAndOpinions(
        enrichedFrames,
        resolvedTranscript
      );

      setFrames(enrichedFrames);
      setDuplicateSkipped(dupSkippedCount);
      setEditedTranscript(resolvedTranscript);
      setClaims(extractedClaims);
      setAudioStatus(
        liveRes.speechDetected
          ? `Audio extracted (${audioResult.durationSec}s WAV) & transcribed via ${liveRes.videoAssessment.model}.`
          : resolvedTranscript
          ? `Assessed ${framesToAnalyze.length} screen capture frame(s) + transcript via ${liveRes.videoAssessment.model}.`
          : audioResult.extracted
          ? `Audio scanned (no spoken dialogue detected); assessed ${framesToAnalyze.length} screen frame(s) via ${liveRes.videoAssessment.model}.`
          : `Visual-only assessment completed across ${framesToAnalyze.length} deduplicated screen frame(s) via ${liveRes.videoAssessment.model}.`
      );

      const finalReport = buildScreenRecordingReport({
        filename: sourceTitle,
        durationSec: measuredDuration,
        resolution: measuredRes,
        fileSizeLabel: activeFileSizeLabel,
        intervalSec,
        ocrEngine,
        duplicateFramesSkipped: dupSkippedCount,
        frames: enrichedFrames,
        editedTranscript: resolvedTranscript,
        editedClaims: extractedClaims,
        languageSelection,
        category,
        translateToEnglish,
        isDemoMode: false,
        liveRecord: liveRes.record,
        videoAssessment: liveRes.videoAssessment,
        audioStatusOverride: liveRes.speechDetected
          ? `FFmpeg/WebAudio 16kHz PCM (${audioResult.durationSec}s) + Gemini ASR Complete`
          : silentContainerVerified
          ? 'Silent capture verified (0 audio tracks) · Gemini Vision OCR Complete'
          : `Gemini Vision (${liveRes.videoAssessment.model}) Visual Analysis Complete`,
      });
      setReportData(finalReport);

      const outcome = await onSaveRecord(finalReport.record, {
        alreadyPersisted: liveRes.persisted,
      });
      setSaveNotice(outcome);

      const framesWithOcr = enrichedFrames.filter((f) => Boolean(f.ocrText.trim())).length;
      const speechWordCount = resolvedTranscript
        ? resolvedTranscript.trim().split(/\s+/).filter(Boolean).length
        : 0;
      const confTag =
        liveRes.videoAssessment.confidence !== null
          ? ` (${liveRes.videoAssessment.confidence.toFixed(1)}% AI score)`
          : ' (Confidence not quantified)';

      const audioStageComplete =
        runningSampleDemo ||
        audioResult.extracted ||
        silentContainerVerified ||
        Boolean(resolvedTranscript);

      setStageList({
        upload: { status: 'completed', detail: sourceTitle },
        frame_extraction: {
          status: 'completed',
          detail: `${enrichedFrames.length} unique · ${dupSkippedCount} duplicate(s) skipped`,
        },
        ocr: {
          status: 'completed',
          detail:
            framesWithOcr > 0
              ? `Gemini Vision OCR read text in ${framesWithOcr}/${enrichedFrames.length} frame(s)`
              : `Gemini Vision inspected ${enrichedFrames.length} frame(s) (minimal text overlays)`,
        },
        audio_extraction: audioStageComplete
          ? { status: 'completed', detail: audioResult.reason }
          : { status: 'warning', detail: audioResult.reason },
        speech_recognition: liveRes.speechDetected
          ? {
              status: 'completed',
              detail: `Transcribed ${speechWordCount} word(s) (${resolvedLang}) via Gemini ASR`,
            }
          : resolvedTranscript
          ? {
              status: 'completed',
              detail: `Evaluated ${speechWordCount} transcript word(s) (${resolvedLang})`,
            }
          : audioResult.extracted
          ? {
              status: 'completed',
              detail: 'Audio track scanned — no spoken words detected',
            }
          : silentContainerVerified
          ? {
              status: 'completed',
              detail: 'Silent capture verified (0 audio tracks)',
            }
          : {
              status: 'warning',
              detail: 'Audio track absent (visual-only capture)',
            },
        multimodal_fusion: {
          status: 'completed',
          detail: `${finalReport.multimodalSummary.contradictions.length} conflict(s) · ${finalReport.multimodalSummary.contentChanges.length} transition(s)`,
        },
        claim_extraction: {
          status: 'completed',
          detail: `${extractedClaims.length} claim(s)/opinion(s) extracted`,
        },
        ml_classification: {
          status: 'completed',
          detail: `Gemini AI: ${liveRes.videoAssessment.classification}${confTag} · Trained ML separate`,
        },
        report_generation: {
          status: 'completed',
          detail: liveRes.persisted
            ? 'Verdict card ready & saved to Firestore'
            : 'Dashboard, PDF & JSON exports ready',
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gemini Vision screen analysis failed.';
      setErrorMsg(
        `Gemini AI Screen Recording Analysis Failed: ${msg}. No verdict, transcript, or confidence score was fabricated.`
      );
      setStageList({
        upload: { status: 'completed', detail: sourceTitle },
        frame_extraction: {
          status: 'completed',
          detail: `${rawFrames.length} unique frame(s) captured`,
        },
        ocr: { status: 'error', detail: 'Gemini Vision call failed' },
        ml_classification: { status: 'error', detail: msg.slice(0, 110) },
      });
    } finally {
      setIsExtracting(false);
    }
  };

  const handleUpdateFrameOcr = (frameId: string, nextOcrText: string) => {
    const det = detectLanguageDetails(nextOcrText);
    const updated = frames.map((f) =>
      f.id === frameId
        ? {
            ...f,
            ocrText: nextOcrText,
            language: languageSelection === 'Auto' ? det.language : languageSelection,
            script:
              LANGUAGE_REGISTRY[
                languageSelection === 'Auto' ? det.language : languageSelection
              ].script,
          }
        : f
    );
    setFrames(updated);
    setClaims(extractClaimsAndOpinions(updated, editedTranscript));
  };

  const handleTranscriptChange = (nextTranscript: string) => {
    setEditedTranscript(nextTranscript);
    setClaims(extractClaimsAndOpinions(frames, nextTranscript));
  };

  const handleRunMultimodalUpdate = async () => {
    if (frames.length === 0 && !editedTranscript.trim()) return;
    setErrorMsg(null);
    setSaveNotice(null);
    setIsAnalyzing(true);

    // Prepare real data URLs if available or load demo image for Express + Gemini evaluation
    let analyzableFrames = frames.filter((f) => f.imageUrl.startsWith('data:image/'));
    if (analyzableFrames.length === 0 && activeMode === 'sample' && frames.length > 0) {
      const sampleDataUrl = await loadImageAsDataUrl(SAMPLE_IMAGES.screenFrame);
      if (sampleDataUrl) {
        analyzableFrames = frames.map((f) => ({ ...f, imageUrl: sampleDataUrl }));
      }
    }

    if (
      analyzableFrames.length > 0 &&
      !(connection.connected && connection.backendMode === 'external_fastapi')
    ) {
      try {
        const subset = analyzableFrames.slice(0, 6);
        const liveRes = await analyzeVideoFramesLive(connection.baseUrl, {
          frames: subset.map((f) => ({
            timestamp: f.timestamp,
            seconds: f.seconds,
            mimeType: 'image/jpeg',
            imageBase64: f.imageUrl,
          })),
          filename: activeTitle || recordingFile?.name || 'Screen Recording',
          durationSec: durationSec || 15,
          transcript: editedTranscript.trim() || undefined,
          language: languageSelection,
          category,
          contentType: 'screen_recording',
          translateToEnglish,
          saveRecord: true,
        });

        const resolvedLang = liveRes.detectedLanguage;
        const updatedFrames: ExtractedScreenFrame[] = frames.map((orig, idx) => {
          const insight = liveRes.frameInsights[idx];
          return {
            ...orig,
            language: resolvedLang,
            script: LANGUAGE_REGISTRY[resolvedLang].script,
            ocrText: orig.ocrText || insight?.ocrText || '',
            ocrEngineNote: `Re-evaluated via Gemini Vision (${liveRes.videoAssessment.model})`,
          };
        });

        const updatedClaims = extractClaimsAndOpinions(updatedFrames, editedTranscript);
        setFrames(updatedFrames);
        setClaims(updatedClaims);

        const updatedReport = buildScreenRecordingReport({
          filename: activeTitle || recordingFile?.name || 'Screen Recording',
          durationSec: durationSec || 15,
          resolution,
          fileSizeLabel: activeFileSizeLabel,
          intervalSec,
          ocrEngine,
          duplicateFramesSkipped: duplicateSkipped,
          frames: updatedFrames,
          editedTranscript,
          editedClaims: updatedClaims,
          languageSelection,
          category,
          translateToEnglish,
          isDemoMode: false,
          liveRecord: liveRes.record,
          videoAssessment: liveRes.videoAssessment,
        });

        setReportData(updatedReport);
        const outcome = await onSaveRecord(updatedReport.record, {
          alreadyPersisted: liveRes.persisted,
        });
        setSaveNotice(outcome);

        const prep = preprocessTextClient(editedTranscript);
        const confTag =
          liveRes.videoAssessment.confidence !== null
            ? ` (${liveRes.videoAssessment.confidence.toFixed(1)}% AI score)`
            : '';

        setStageList({
          upload: { status: 'completed', detail: updatedReport.videoDetails.filename },
          frame_extraction: {
            status: 'completed',
            detail: `${updatedFrames.length} unique · ${duplicateSkipped} skipped`,
          },
          ocr: {
            status: 'completed',
            detail: `${resolvedLang} Gemini Vision OCR synced`,
          },
          audio_extraction: {
            status: 'completed',
            detail: updatedReport.audioDetails.status,
          },
          speech_recognition: editedTranscript.trim()
            ? { status: 'completed', detail: `${prep.rawWordCount} transcript word(s)` }
            : { status: 'completed', detail: 'Visual-only re-check' },
          multimodal_fusion: {
            status: 'completed',
            detail: `${updatedReport.multimodalSummary.contradictions.length} conflict(s) · ${updatedReport.multimodalSummary.contentChanges.length} transition(s)`,
          },
          claim_extraction: {
            status: 'completed',
            detail: `${updatedClaims.length} factual/opinion statement(s)`,
          },
          ml_classification: {
            status: 'completed',
            detail: `Gemini AI: ${liveRes.videoAssessment.classification}${confTag} · Trained ML separate`,
          },
          report_generation: {
            status: 'completed',
            detail: 'Updated dashboard & PDF ready',
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Multimodal re-analysis failed.';
        setErrorMsg(`Gemini AI Re-analysis Failed: ${msg}`);
      } finally {
        setIsAnalyzing(false);
      }
      return;
    }

    const updatedReport = buildScreenRecordingReport({
      filename: activeTitle || recordingFile?.name || 'Screen Recording',
      durationSec: durationSec || 15,
      resolution,
      fileSizeLabel: activeFileSizeLabel,
      intervalSec,
      ocrEngine,
      duplicateFramesSkipped: duplicateSkipped,
      frames,
      editedTranscript,
      editedClaims: claims,
      languageSelection,
      category,
      translateToEnglish,
      isDemoMode: activeMode === 'sample',
    });

    setReportData(updatedReport);
    const prep = preprocessTextClient(editedTranscript);

    setStageList({
      upload: { status: 'completed', detail: updatedReport.videoDetails.filename },
      frame_extraction: {
        status: 'completed',
        detail: `${frames.length} unique · ${duplicateSkipped} skipped`,
      },
      ocr: {
        status: activeMode === 'sample' ? 'completed' : 'warning',
        detail:
          activeMode === 'sample'
            ? 'Demo OCR frames loaded'
            : `Prepared for ${ocrEngine}`,
      },
      audio_extraction: {
        status: activeMode === 'sample' ? 'completed' : 'warning',
        detail: updatedReport.audioDetails.status,
      },
      speech_recognition: {
        status: editedTranscript.trim() ? 'completed' : 'warning',
        detail: editedTranscript.trim()
          ? `${prep.rawWordCount} transcript words`
          : 'Awaiting audio/transcript',
      },
      multimodal_fusion: {
        status: 'completed',
        detail: `${updatedReport.multimodalSummary.contradictions.length} conflict(s) · ${updatedReport.multimodalSummary.contentChanges.length} transition(s)`,
      },
      claim_extraction: {
        status: 'completed',
        detail: `${claims.length} factual/opinion statement(s)`,
      },
      ml_classification: {
        status: 'warning',
        detail:
          activeMode === 'sample'
            ? 'Demo Fixture · Pending AI/ML Call'
            : 'Backend Not Connected — Pending ML',
      },
      report_generation: {
        status: 'completed',
        detail: 'Analysis Dashboard & PDF ready',
      },
    });
    setIsAnalyzing(false);
  };

  const seekRecordingTo = (seconds: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
      videoRef.current.play().catch(() => {});
    }
  };

  const detectedAll =
    editedTranscript.trim() || frames.length > 0
      ? detectLanguageDetails(
          `${editedTranscript}\n${frames.map((f) => f.ocrText).join('\n')}`
        )
      : undefined;

  return (
    <div className="space-y-6">
      {/* Page Header & Demo Presets */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Multilingual Screen Recording Analyzer
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Upload MP4/WebM/MOV captures for deduplicated interval frame extraction, 11-script PaddleOCR/Tesseract prep, FFmpeg &amp; Whisper ASR, factual vs. opinion claim extraction, and multimodal conflict analysis.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 shrink-0">
          {(['english', 'malayalam', 'gujarati', 'telugu'] as const).map(
            (key) => {
              const preset = SAMPLE_SCREEN_RECORDING_PRESETS[key];
              const isSelected = activeSampleId === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleLoadSamplePreset(key)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0B162C] text-white border-[#0B162C]'
                      : 'border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800'
                  }`}
                >
                  {preset.label}
                </button>
              );
            }
          )}
        </div>
      </div>

      {/* Upload & Video Preview Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Drag-and-Drop Upload + Interval & OCR Config */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">
              1. Upload Screen Recording &amp; Extraction Config
            </h2>
            <span className="text-[11px] font-semibold text-blue-700">
              {connection.connected && connection.backendMode === 'external_fastapi'
                ? 'FastAPI Live Mode'
                : 'Built-in Express + Gemini Vision'}
            </span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFileUpload(e.dataTransfer.files?.[0] || null);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-5 cursor-pointer transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/70'
                : 'border-slate-300 hover:border-blue-500 bg-slate-50/60'
            }`}
          >
            <Upload className="w-6 h-6 text-blue-600 mb-1.5" />
            <span className="text-sm font-semibold text-slate-900 text-center">
              {recordingFile
                ? recordingFile.name
                : 'Drag & drop MP4, WebM, or MOV screen recording, or click to upload'}
            </span>
            <span className="text-xs text-slate-500 mt-1 text-center">
              Supports .mp4, .webm, .mov (max 250 MB) · Automatic static-frame deduplication
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
              onChange={(e) => handleFileUpload(e.target.files?.[0] || null)}
              className="hidden"
            />
          </div>

          {/* Uploaded Video Metadata Details */}
          {(recordingFile || activeMode === 'sample') && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-md bg-slate-50 border border-slate-200 text-xs font-mono tabular-nums">
              <div>
                <span className="text-slate-400 font-sans block text-[11px]">
                  Filename
                </span>
                <span className="text-slate-900 font-semibold truncate block">
                  {activeTitle}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-sans block text-[11px]">
                  Duration
                </span>
                <span className="text-slate-900 font-semibold">
                  {durationSec > 0 ? formatRecordingTime(durationSec) : '--:--'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-sans block text-[11px]">
                  Resolution
                </span>
                <span className="text-slate-900 font-semibold">{resolution}</span>
              </div>
              <div>
                <span className="text-slate-400 font-sans block text-[11px]">
                  File Size
                </span>
                <span className="text-slate-900 font-semibold">
                  {activeFileSizeLabel}
                </span>
              </div>
            </div>
          )}

          {/* Language Selector + Intervals + OCR Engine */}
          <LanguageSelector
            value={languageSelection}
            onChange={setLanguageSelection}
            detected={detectedAll}
            modeLabel="OCR & Speech Language"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Frame Interval
              </label>
              <select
                value={intervalSec}
                onChange={(e) =>
                  setIntervalSec(
                    Number(e.target.value) as FrameExtractionIntervalSec
                  )
                }
                className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white text-slate-900"
              >
                <option value={1}>Every 1 second</option>
                <option value={2}>Every 2 seconds</option>
                <option value={5}>Every 5 seconds</option>
                <option value={10}>Every 10 seconds</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                OCR Integration
              </label>
              <select
                value={ocrEngine}
                onChange={(e) =>
                  setOcrEngine(e.target.value as OcrEngineChoice)
                }
                className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white text-slate-900"
              >
                <option value="paddleocr+tesseract">PaddleOCR + Tesseract</option>
                <option value="paddleocr">PaddleOCR (11 scripts)</option>
                <option value="tesseract">Tesseract OCR</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as NewsCategory)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white text-slate-900"
              >
                <option value="Politics">Politics</option>
                <option value="Health">Health</option>
                <option value="Finance">Finance</option>
                <option value="Science & Tech">Science &amp; Tech</option>
                <option value="Climate">Climate</option>
                <option value="Entertainment">Entertainment</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={translateToEnglish}
                onChange={(e) => setTranslateToEnglish(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Translate non-English OCR &amp; transcript to English
            </label>

            <button
              type="button"
              onClick={handleExtractFramesAndAnalyze}
              disabled={
                (!recordingFile && !(activeMode === 'sample' && activeSampleId !== null)) ||
                isExtracting
              }
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {isExtracting
                ? 'Analyzing Screen Frames...'
                : 'Run 9-Stage Screen Analysis'}
            </button>
          </div>
        </div>

        {/* Right: Video Playback Preview + FFmpeg Audio Extraction Monitor */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
              <Film className="w-4 h-4 text-blue-600" />
              Screen Recording Playback &amp; Preview
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-600">
              <Volume2 className="w-3.5 h-3.5 text-cyan-600" />
              {durationSec > 0 ? formatRecordingTime(durationSec) : '--:--'} · {resolution}
            </span>
          </div>

          {recordingUrl ? (
            <video
              ref={videoRef}
              src={recordingUrl}
              controls
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (Number.isFinite(v.duration) && v.duration > 0) {
                  setDurationSec(v.duration);
                }
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setResolution(`${v.videoWidth} × ${v.videoHeight}`);
                }
              }}
              onError={() => {
                setErrorMsg(
                  'Browser cannot decode this screen recording (corrupted file or unsupported codec). Connect Python FastAPI for FFmpeg decoding.'
                );
              }}
              className="w-full aspect-video rounded-md bg-slate-950"
            />
          ) : activeMode === 'sample' ? (
            <div className="relative rounded-md overflow-hidden border border-slate-200 bg-slate-950">
              <img
                src={SAMPLE_IMAGES.screenFrame}
                alt="Demo screen recording frame preview"
                referrerPolicy="no-referrer"
                className="w-full aspect-video object-cover"
              />
              <div className="bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent p-3 text-xs text-white absolute bottom-0 inset-x-0">
                Demo Mode Preview — {activeTitle}
              </div>
            </div>
          ) : (
            <div className="w-full aspect-video rounded-md bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-slate-500 text-xs p-4 text-center">
              <MonitorPlay className="w-8 h-8 text-slate-400 mb-2" />
              <span>
                Upload an MP4/WebM/MOV screen recording or choose a Demo Fixture preset above
              </span>
            </div>
          )}

          {/* FFmpeg Audio Extraction Spec */}
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-cyan-700" />
                FFmpeg Audio Extraction &amp; Whisper ASR Prep
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                16kHz · Mono PCM
              </span>
            </div>
            <p className="text-slate-700">{audioStatus}</p>
            <code className="block text-[11px] font-mono bg-slate-900 text-cyan-200 px-2.5 py-1.5 rounded overflow-x-auto">
              ffmpeg -i screen_capture.mp4 -vn -acodec pcm_s16le -ar 16000 -ac 1 audio_16khz.wav
            </code>
          </div>
        </div>
      </div>

      {/* Honest Error Diagnostic Card */}
      {errorMsg && (
        <div className="bg-white border border-red-200 rounded-lg p-4 flex items-start gap-3">
          <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <h3 className="font-bold text-slate-900">
              Screen Recording Extraction Error
            </h3>
            <p className="text-slate-700 leading-relaxed">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* 9-Stage Processing Status */}
      <ScreenRecordingPipeline stages={stages} />

      {/* Persistence Status Banner */}
      {saveNotice && (
        <div
          className={`rounded-lg border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
            saveNotice.storageOrigin === 'firestore'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {saveNotice.storageOrigin === 'firestore' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            )}
            <span>{saveNotice.message}</span>
          </div>
          {!isSignedIn && onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In to Persist
            </button>
          )}
        </div>
      )}

      {/* Analysis Dashboard & Verdict Card (placed right under 9-Stage Pipeline) */}
      {reportData && (
        <RecordingAnalysisDashboard
          report={reportData}
          connection={connection}
          onSaveToHistory={(rec) => {
            void onSaveRecord(rec).then((outcome) => setSaveNotice(outcome));
          }}
          savedInHistory={savedIds.has(reportData.record.id)}
          onSeekVideo={seekRecordingTo}
        />
      )}

      {/* Deduplicated Visual Frame Timeline & Multilingual OCR */}
      <RecordingFrameTimeline
        frames={frames}
        duplicateSkipped={duplicateSkipped}
        intervalSec={intervalSec}
        ocrEngine={ocrEngine}
        onSeekVideo={seekRecordingTo}
        onUpdateFrameOcr={handleUpdateFrameOcr}
      />

      {/* Whisper Transcript, Separated Segments, Optional Translation & Editable Claims */}
      {(frames.length > 0 || editedTranscript.trim().length > 0) && (
        <RecordingTranscriptClaims
          frames={frames}
          editedTranscript={editedTranscript}
          onChangeTranscript={handleTranscriptChange}
          claims={claims}
          onChangeClaims={setClaims}
          languageSelection={languageSelection}
          onChangeLanguageSelection={setLanguageSelection}
          showTranslations={showTranslations}
          onToggleTranslations={() => setShowTranslations((s) => !s)}
          onSeekVideo={seekRecordingTo}
          onRunMultimodalAnalysis={handleRunMultimodalUpdate}
          isAnalyzing={isAnalyzing}
          connection={connection}
        />
      )}
    </div>
  );
};
