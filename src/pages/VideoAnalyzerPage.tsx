import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Video,
  Link2,
  Play,
  Volume2,
  XCircle,
  Film,
  Terminal,
  CheckCircle2,
  AlertCircle,
  LogIn,
} from 'lucide-react';
import {
  AnalysisRecord,
  FastApiConnectionState,
  LanguageSelection,
  NewsCategory,
  TimestampedSegment,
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
  submitVideoUrlToFastApi,
} from '../services/fastApiClient';
import type { SaveRecordOutcome } from '../services/recordsApi';
import {
  INITIAL_VIDEO_PIPELINE,
  VideoPipelineStage,
  VideoPipelineTracker,
} from '../components/video-analyzer/VideoPipelineTracker';
import { VideoKeyframeGallery } from '../components/video-analyzer/VideoKeyframeGallery';
import { VideoTranscriptEditor } from '../components/video-analyzer/VideoTranscriptEditor';
import { VideoAnalysisResults } from '../components/video-analyzer/VideoAnalysisResults';
import {
  BrowserAudioExtractionResult,
  buildVideoMultimodalReport,
  extractBrowserAudioWav16kHz,
  extractBrowserVideoKeyframes,
  formatVideoTimestamp,
  KeyframeIntervalOption,
  loadImageAsDataUrl,
  probeMp4HasAudioTrack,
  SAMPLE_VIDEO_PRESETS,
  validatePublicVideoUrl,
  validateVideoFile,
  VideoMultimodalReportData,
  VideoSamplePreset,
} from '../components/video-analyzer/videoAnalysisUtils';

interface VideoAnalyzerPageProps {
  connection: FastApiConnectionState;
  onSaveRecord: (
    record: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ) => Promise<SaveRecordOutcome>;
  savedIds: Set<string>;
  isSignedIn?: boolean;
  onSignIn?: () => void;
}

const INTERVAL_LABELS: Record<KeyframeIntervalOption, string> = {
  '2': 'Every 2 seconds',
  '5': 'Every 5 seconds',
  '10': 'Every 10 seconds',
  spread: 'Smart 4-Frame Spread',
};

export const VideoAnalyzerPage: React.FC<VideoAnalyzerPageProps> = ({
  connection,
  onSaveRecord,
  savedIds,
  isSignedIn = false,
  onSignIn,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inputTab, setInputTab] = useState<'upload' | 'url'>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [publicVideoUrl, setPublicVideoUrl] = useState('');
  const [category, setCategory] = useState<NewsCategory>('Science & Tech');
  const [languageSelection, setLanguageSelection] =
    useState<LanguageSelection>('Auto');
  const [translateToEnglish, setTranslateToEnglish] = useState<boolean>(true);
  const [showTranslations, setShowTranslations] = useState<boolean>(true);
  const [intervalOption, setIntervalOption] =
    useState<KeyframeIntervalOption>('spread');

  const [durationSec, setDurationSec] = useState<number>(0);
  const [activeOrigin, setActiveOrigin] = useState<
    'none' | 'upload' | 'url' | 'sample'
  >('none');
  const [activeTitle, setActiveTitle] = useState<string>('');
  const [activeSource, setActiveSource] = useState<string | undefined>(undefined);
  const [activeSamplePresetId, setActiveSamplePresetId] = useState<
    VideoSamplePreset['id'] | null
  >(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isAnalyzingTranscript, setIsAnalyzingTranscript] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<SaveRecordOutcome | null>(null);
  const [audioStatus, setAudioStatus] = useState<string>(
    'Awaiting video file or public URL'
  );

  const [stages, setStages] = useState<VideoPipelineStage[]>(
    INITIAL_VIDEO_PIPELINE
  );
  const [segments, setSegments] = useState<TimestampedSegment[]>([]);
  const [editedTranscript, setEditedTranscript] = useState<string>('');
  const [reportData, setReportData] =
    useState<VideoMultimodalReportData | null>(null);

  const urlValidation = useMemo(
    () => validatePublicVideoUrl(publicVideoUrl),
    [publicVideoUrl]
  );

  useEffect(() => {
    return () => {
      if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    };
  }, [videoObjectUrl]);

  const setStageList = (
    overrides: Partial<
      Record<
        VideoPipelineStage['id'],
        { status: VideoPipelineStage['status']; detail: string }
      >
    >
  ) => {
    setStages(
      INITIAL_VIDEO_PIPELINE.map((s) => {
        const patch = overrides[s.id];
        return patch ? { ...s, status: patch.status, detail: patch.detail } : s;
      })
    );
  };

  const resetOutputs = () => {
    setErrorMsg(null);
    setSaveNotice(null);
    setSegments([]);
    setEditedTranscript('');
    setReportData(null);
    setStages(INITIAL_VIDEO_PIPELINE);
  };

  const handleSelectedFile = (file: File | null) => {
    if (!file) return;
    resetOutputs();
    setActiveSamplePresetId(null);

    const validation = validateVideoFile(file);
    if (!validation.valid) {
      setVideoFile(null);
      if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
      setVideoObjectUrl(null);
      setUploadProgress(0);
      setDurationSec(0);
      setErrorMsg(validation.reason || 'Unsupported video file.');
      setAudioStatus('File validation failed');
      setStageList({
        video_ingestion: {
          status: 'error',
          detail: validation.reason || 'Unsupported file',
        },
      });
      return;
    }

    if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    const objUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoObjectUrl(objUrl);
    setActiveOrigin('upload');
    setActiveTitle(`Uploaded Video: ${file.name}`);
    setActiveSource(file.name);
    setInputTab('upload');
    setUploadProgress(100);
    setAudioStatus(
      `Loaded ${file.name} (${validation.sizeMB} MB) — Ready for FFmpeg 16kHz audio extraction`
    );
    setStageList({
      video_ingestion: {
        status: 'completed',
        detail: `${file.name} (${validation.sizeMB} MB)`,
      },
    });
  };

  const handleLoadSamplePreset = (presetId: VideoSamplePreset['id']) => {
    const preset = SAMPLE_VIDEO_PRESETS[presetId];
    resetOutputs();
    if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    setVideoObjectUrl(null);
    setVideoFile(null);
    setUploadProgress(0);

    setActiveOrigin('sample');
    setActiveSamplePresetId(presetId);
    setActiveTitle(preset.title);
    setActiveSource(preset.source);
    setCategory(preset.category);
    setDurationSec(preset.durationSec);
    setSegments(preset.segments);

    const fullSpeech = preset.segments
      .map((s) => s.speechText || '')
      .filter(Boolean)
      .join(' ');
    setEditedTranscript(fullSpeech);
    setAudioStatus(
      `Demo Fixture: 16kHz PCM audio track simulated (${formatVideoTimestamp(
        preset.durationSec
      )})`
    );

    const prep = preprocessTextClient(fullSpeech);
    const meta = LANGUAGE_REGISTRY[preset.language];

    setStageList({
      video_ingestion: {
        status: 'completed',
        detail: `Sample Demo: ${preset.label}`,
      },
      audio_extraction: {
        status: 'completed',
        detail: `Demo FFmpeg 16kHz audio (${formatVideoTimestamp(preset.durationSec)})`,
      },
      speech_recognition: {
        status: 'completed',
        detail: `Demo ASR in ${preset.language} (${meta.asrCode})`,
      },
      keyframe_extraction: {
        status: 'completed',
        detail: `${preset.segments.length} demo keyframe(s)`,
      },
      ocr_processing: {
        status: 'completed',
        detail: `${meta.script} (${meta.ocrCode}) OCR text loaded`,
      },
      transcript_preprocessing: {
        status: 'completed',
        detail: `${prep.rawWordCount} words · ${prep.cleanedWordCount} tokens`,
      },
      multimodal_analysis: {
        status: 'completed',
        detail: 'Speech vs. OCR alignment ready',
      },
      ml_classification: {
        status: 'warning',
        detail: 'Demo / Backend Not Connected',
      },
      result_generation: {
        status: 'completed',
        detail: 'Demo multimodal report ready',
      },
    });

    const initialReport = buildVideoMultimodalReport({
      title: preset.title,
      source: preset.source,
      durationSec: preset.durationSec,
      segments: preset.segments,
      editedTranscript: fullSpeech,
      languageSelection,
      category: preset.category,
      translateToEnglish,
      inferenceOrigin: 'sample_reference',
    });
    setReportData(initialReport);
  };

  const handleProcessVideo = async () => {
    setErrorMsg(null);
    setSaveNotice(null);
    setReportData(null);

    const runningSampleDemo =
      inputTab === 'upload' && !videoFile && activeOrigin === 'sample' && activeSamplePresetId !== null;

    if (inputTab === 'upload' && !videoFile && !runningSampleDemo) {
      setErrorMsg('Please upload an MP4, WebM, or MOV video file first (or select a Sample Demo preset above).');
      return;
    }

    if (inputTab === 'url') {
      if (!urlValidation.valid) {
        setErrorMsg(urlValidation.reason);
        setStageList({
          video_ingestion: {
            status: 'error',
            detail: urlValidation.statusLabel,
          },
        });
        return;
      }

      const hasExternalFastApi =
        connection.connected && connection.backendMode === 'external_fastapi';
      if (!hasExternalFastApi && !urlValidation.isDirectStream) {
        setErrorMsg(
          `Cannot extract "${urlValidation.domain}" directly in the browser without the Python FastAPI backend (yt-dlp + FFmpeg). Connect FastAPI or upload an MP4/WebM/MOV file or direct .mp4/.webm URL. No fake extraction or transcript was generated.`
        );
        setStageList({
          video_ingestion: {
            status: 'completed',
            detail: `${urlValidation.platform} link validated`,
          },
          audio_extraction: {
            status: 'error',
            detail: 'Requires FastAPI backend (yt-dlp + FFmpeg)',
          },
        });
        return;
      }
    }

    setIsProcessing(true);

    // Path A: External Python FastAPI backend explicitly connected
    if (connection.connected && connection.backendMode === 'external_fastapi') {
      setStageList({
        video_ingestion: {
          status: 'completed',
          detail: inputTab === 'upload' && videoFile ? videoFile.name : publicVideoUrl.trim(),
        },
        audio_extraction: {
          status: 'processing',
          detail: 'Running server FFmpeg 16kHz audio extraction...',
        },
        keyframe_extraction: {
          status: 'processing',
          detail: `Sampling keyframes (${INTERVAL_LABELS[intervalOption]})...`,
        },
      });

      try {
        const liveRes =
          inputTab === 'upload' && videoFile
            ? await submitMediaToFastApi(connection.baseUrl, 'video', videoFile, {
                language: languageSelection,
                translateToEnglish,
              })
            : await submitVideoUrlToFastApi(connection.baseUrl, {
                videoUrl: publicVideoUrl.trim(),
                language: languageSelection,
                translateToEnglish,
              });

        const liveSegs = liveRes.timestamps || [];
        const fullSpeech =
          liveSegs
            .map((s) => s.speechText || '')
            .filter(Boolean)
            .join(' ') || liveRes.excerpt;

        setSegments(liveSegs);
        setEditedTranscript(fullSpeech);
        setAudioStatus('FFmpeg 16kHz WAV extracted and transcribed via Whisper ASR');
        const effectiveDuration =
          durationSec > 0
            ? durationSec
            : liveSegs.length > 0
            ? Math.max(...liveSegs.map((s) => s.seconds)) + 4
            : 24;

        const liveReport = buildVideoMultimodalReport({
          title: liveRes.title,
          source: liveRes.source,
          durationSec: effectiveDuration,
          segments: liveSegs,
          editedTranscript: fullSpeech,
          languageSelection,
          category,
          translateToEnglish,
          inferenceOrigin: 'fastapi_live',
          existingRecord: liveRes,
        });
        setReportData(liveReport);

        const outcome = await onSaveRecord(liveReport.record);
        setSaveNotice(outcome);

        setStageList({
          video_ingestion: { status: 'completed', detail: 'Video ingested by FastAPI' },
          audio_extraction: { status: 'completed', detail: 'FFmpeg 16kHz PCM complete' },
          speech_recognition: { status: 'completed', detail: `ASR: ${liveRes.language}` },
          keyframe_extraction: { status: 'completed', detail: `${liveSegs.length} frames extracted` },
          ocr_processing: { status: 'completed', detail: 'Multilingual OCR complete' },
          transcript_preprocessing: { status: 'completed', detail: `${liveRes.wordCount} words` },
          multimodal_analysis: { status: 'completed', detail: 'Audio + visual fusion complete' },
          ml_classification: {
            status: 'completed',
            detail:
              liveRes.confidence !== null
                ? `${liveRes.classification} (${liveRes.confidence.toFixed(1)}%)`
                : liveRes.classification,
          },
          result_generation: { status: 'completed', detail: 'Live FastAPI report & PDF ready' },
        });
        setIsProcessing(false);
        return;
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `FastAPI backend error: ${err.message}`
            : 'Video processing failed.'
        );
        setStageList({
          video_ingestion: { status: 'completed', detail: 'Input received' },
          audio_extraction: { status: 'error', detail: 'FastAPI processing failed' },
        });
        setIsProcessing(false);
        return;
      }
    }

    // Path B: Built-in Express + Real Browser Audio/Keyframe Extraction + Gemini Multimodal ASR & Vision
    const mediaSourceLabel = runningSampleDemo
      ? activeTitle || 'Sample Demo Fixture'
      : inputTab === 'upload' && videoFile
      ? videoFile.name
      : publicVideoUrl.trim();

    let measuredDuration =
      videoRef.current?.duration && Number.isFinite(videoRef.current.duration)
        ? videoRef.current.duration
        : durationSec > 0
        ? durationSec
        : 20;

    let audioResult: BrowserAudioExtractionResult = {
      extracted: false,
      mimeType: 'audio/wav',
      durationSec: 0,
      sampleRate: 16000,
      sizeKB: 0,
      hasAudibleSignal: false,
      reason: 'Audio extraction pending',
    };
    let extractedFrames: { timestamp: string; seconds: number; url: string }[] = [];
    let tempProxiedObjectUrl: string | null = null;

    let audioContainerChecked = false;

    if (runningSampleDemo) {
      setStageList({
        video_ingestion: { status: 'completed', detail: mediaSourceLabel },
        audio_extraction: { status: 'completed', detail: 'Sample 16kHz PCM transcript context loaded' },
        speech_recognition: { status: 'completed', detail: 'Using loaded sample dialogue transcript' },
        keyframe_extraction: { status: 'processing', detail: 'Loading sample keyframes for Gemini Vision...' },
      });
      const sampleDataUrl = await loadImageAsDataUrl(SAMPLE_IMAGES.videoKeyframe);
      if (sampleDataUrl) {
        const sampleSegs = segments.length > 0 ? segments : SAMPLE_VIDEO_PRESETS[activeSamplePresetId!].segments;
        extractedFrames = sampleSegs.map((s) => ({
          timestamp: s.timestamp,
          seconds: s.seconds,
          url: s.keyframeUrl?.startsWith('data:image/') ? s.keyframeUrl : sampleDataUrl,
        }));
      }
    } else {
      // Step B.1 & B.2: Obtain blob & extract genuine 16kHz Mono PCM WAV audio track via FFmpeg + Web Audio fallback
      setStageList({
        video_ingestion: { status: 'completed', detail: mediaSourceLabel },
        audio_extraction: {
          status: 'processing',
          detail: 'Probing container & extracting 16kHz Mono PCM WAV (FFmpeg + Web Audio)...',
        },
        keyframe_extraction: {
          status: 'processing',
          detail: `Preparing keyframe decoder (${INTERVAL_LABELS[intervalOption]})...`,
        },
      });
      setAudioStatus('Probing audio stream & extracting 16kHz Mono PCM track...');

      let mediaBlob: Blob | null = inputTab === 'upload' ? videoFile : null;
      let targetVideoSrc = inputTab === 'upload' ? videoObjectUrl : publicVideoUrl.trim();

      if (inputTab === 'url' && urlValidation.isDirectStream) {
        try {
          const proxyRes = await fetch(
            `/api/proxy/video?url=${encodeURIComponent(publicVideoUrl.trim())}`
          );
          if (proxyRes.ok) {
            mediaBlob = await proxyRes.blob();
            tempProxiedObjectUrl = URL.createObjectURL(mediaBlob);
            targetVideoSrc = tempProxiedObjectUrl;
          }
        } catch {
          // Will attempt direct browser playback capture below if remote sends CORS headers
        }
      }

      let serverFallbackFrames: { timestamp: string; seconds: number; url: string }[] = [];

      if (mediaBlob) {
        const blobFilename =
          inputTab === 'upload' && videoFile?.name ? videoFile.name : 'video.mp4';
        const isLocalHost =
          typeof window !== 'undefined' &&
          (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
        const canUploadToServer =
          mediaBlob.size <= 28 * 1024 * 1024 ||
          (isLocalHost && mediaBlob.size <= 240 * 1024 * 1024);

        if (mediaBlob.size <= 28 * 1024 * 1024) {
          const serverAudio = await extractServerAudioWav16kHz(mediaBlob, blobFilename, {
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
            audioResult = await extractBrowserAudioWav16kHz(mediaBlob);
          }
        } else {
          const isMp4OrMov = /\.(mp4|mov)$/i.test(blobFilename) || /mp4|quicktime/i.test(mediaBlob.type);
          const mp4AudioFlag = isMp4OrMov ? await probeMp4HasAudioTrack(mediaBlob) : null;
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
              reason: 'MP4 container verified 0 audio tracks (silent visual clip).',
            };
          } else {
            audioResult = await extractBrowserAudioWav16kHz(mediaBlob);
            if (!audioResult.extracted && canUploadToServer) {
              const serverAudio = await extractServerAudioWav16kHz(mediaBlob, blobFilename, {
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
      } else {
        audioResult = {
          extracted: false,
          mimeType: 'audio/wav',
          durationSec: 0,
          sampleRate: 16000,
          sizeKB: 0,
          hasAudibleSignal: false,
          reason: 'Remote stream audio could not be fetched for decoding (CORS / proxy cap).',
        };
      }

      const silentContainerVerified =
        audioContainerChecked && audioResult.hasAudioStream === false;

      setAudioStatus(audioResult.reason);
      setStageList({
        video_ingestion: { status: 'completed', detail: mediaSourceLabel },
        audio_extraction:
          audioResult.extracted || silentContainerVerified
            ? { status: 'completed', detail: audioResult.reason }
            : { status: 'warning', detail: audioResult.reason },
        speech_recognition: audioResult.extracted
          ? { status: 'processing', detail: 'Queued extracted 16kHz WAV for Gemini ASR...' }
          : silentContainerVerified
          ? { status: 'completed', detail: 'Silent visual clip verified (0 audio tracks)' }
          : { status: 'warning', detail: 'Audio stream unavailable (analyzing keyframes)' },
        keyframe_extraction: {
          status: 'processing',
          detail: `Decoding real video keyframes (${INTERVAL_LABELS[intervalOption]})...`,
        },
      });

      if (targetVideoSrc) {
        extractedFrames = await extractBrowserVideoKeyframes(
          targetVideoSrc,
          measuredDuration,
          intervalOption
        );
      }
      if (extractedFrames.length === 0 && serverFallbackFrames.length > 0) {
        extractedFrames = serverFallbackFrames;
      }
      if (tempProxiedObjectUrl) {
        URL.revokeObjectURL(tempProxiedObjectUrl);
        tempProxiedObjectUrl = null;
      }
    }

    if (extractedFrames.length === 0) {
      setErrorMsg(
        'Could not decode any video keyframes in your browser codec (or remote server blocked stream access). Try a standard H.264 MP4/WebM file.'
      );
      setAudioStatus('Browser keyframe decoding failed');
      const silentContainerVerified =
        audioContainerChecked && audioResult.hasAudioStream === false;
      setStageList({
        video_ingestion: { status: 'completed', detail: mediaSourceLabel },
        audio_extraction:
          audioResult.extracted || silentContainerVerified
            ? { status: 'completed', detail: audioResult.reason }
            : { status: 'warning', detail: audioResult.reason },
        speech_recognition: { status: 'warning', detail: 'Skipped due to keyframe decode error' },
        keyframe_extraction: { status: 'error', detail: '0 browser frames decoded' },
      });
      setIsProcessing(false);
      return;
    }

    if (extractedFrames.length > 0 && durationSec <= 0) {
      const maxFrameSec = Math.max(...extractedFrames.map((f) => f.seconds));
      if (maxFrameSec > measuredDuration) measuredDuration = maxFrameSec;
    }

    const userTypedTranscript = editedTranscript.trim();
    const shouldSendAudio = Boolean(audioResult.extracted && audioResult.base64 && audioResult.hasAudibleSignal);
    const silentContainerVerified =
      audioContainerChecked && audioResult.hasAudioStream === false;

    setStageList({
      video_ingestion: { status: 'completed', detail: mediaSourceLabel },
      audio_extraction:
        runningSampleDemo || audioResult.extracted || silentContainerVerified
          ? {
              status: 'completed',
              detail: runningSampleDemo ? 'Sample 16kHz PCM audio context ready' : audioResult.reason,
            }
          : { status: 'warning', detail: audioResult.reason },
      speech_recognition: shouldSendAudio
        ? { status: 'processing', detail: 'Transcribing spoken audio via Gemini Multimodal ASR...' }
        : userTypedTranscript
        ? { status: 'completed', detail: 'Using supplied/loaded transcript text' }
        : audioResult.extracted
        ? { status: 'completed', detail: 'Silent/instrumental track (no spoken speech)' }
        : silentContainerVerified
        ? { status: 'completed', detail: 'Silent visual clip verified (0 audio streams)' }
        : { status: 'warning', detail: 'Audio stream unavailable (visual-only)' },
      keyframe_extraction: {
        status: 'completed',
        detail: `${extractedFrames.length} real keyframe(s) captured`,
      },
      ocr_processing: {
        status: 'processing',
        detail: 'Running Gemini Vision multilingual OCR on keyframes...',
      },
      transcript_preprocessing: {
        status: 'processing',
        detail: 'Preparing tokenization & claim extraction...',
      },
      multimodal_analysis: {
        status: 'processing',
        detail: shouldSendAudio
          ? 'Aligning spoken audio transcript with visual keyframes...'
          : 'Evaluating visual keyframes with Gemini AI Vision...',
      },
      ml_classification: {
        status: 'processing',
        detail: 'Evaluating misinformation patterns & verdict...',
      },
      result_generation: {
        status: 'processing',
        detail: 'Building structured report & exports...',
      },
    });
    setAudioStatus(
      shouldSendAudio
        ? `Extracted ${audioResult.durationSec}s audio track & ${extractedFrames.length} keyframe(s). Running Gemini Multimodal Audio + Vision assessment...`
        : silentContainerVerified
        ? `FFprobe verified 0 audio streams (visual-only). Captured ${extractedFrames.length} genuine keyframe(s) for Gemini Vision assessment...`
        : `Captured ${extractedFrames.length} genuine keyframe(s). Running Gemini AI multimodal vision assessment...`
    );

    try {
      const liveRes = await analyzeVideoFramesLive(connection.baseUrl, {
        frames: extractedFrames.map((f) => ({
          timestamp: f.timestamp,
          seconds: f.seconds,
          mimeType: 'image/jpeg',
          imageBase64: f.url,
        })),
        ...(shouldSendAudio ? { audioBase64: audioResult.base64, audioMimeType: 'audio/wav' } : {}),
        filename:
          runningSampleDemo
            ? activeTitle
            : inputTab === 'upload' && videoFile
            ? videoFile.name
            : undefined,
        sourceUrl: inputTab === 'url' ? publicVideoUrl.trim() : undefined,
        durationSec: measuredDuration,
        transcript: userTypedTranscript || undefined,
        language: languageSelection,
        category,
        translateToEnglish,
        saveRecord: true,
      });

      const resolvedTranscript =
        userTypedTranscript || (liveRes.speechDetected ? liveRes.spokenTranscript.trim() : '');
      if (!userTypedTranscript && resolvedTranscript) {
        setEditedTranscript(resolvedTranscript);
      }

      const mergedSegments: TimestampedSegment[] = extractedFrames.map((f, idx) => {
        const insight = liveRes.frameInsights[idx];
        const origSeg = runningSampleDemo ? segments[idx] : undefined;
        return {
          timestamp: f.timestamp,
          seconds: f.seconds,
          language: liveRes.detectedLanguage,
          keyframeUrl: f.url,
          ocrText: insight?.ocrText || origSeg?.ocrText || '',
          speechText:
            (liveRes.speechDetected ? insight?.speechText : '') || origSeg?.speechText || '',
          segmentLabel: insight?.segmentLabel || 'Pending ML Inference',
          confidence: null,
          notes: insight?.visualObservation || `Keyframe captured at ${f.timestamp}.`,
        };
      });

      const mergedRecord: AnalysisRecord = {
        ...liveRes.record,
        timestamps: mergedSegments,
      };

      const report = buildVideoMultimodalReport({
        title: liveRes.record.title || activeTitle || mediaSourceLabel,
        source: liveRes.record.source || mediaSourceLabel,
        durationSec: measuredDuration,
        segments: mergedSegments,
        editedTranscript: resolvedTranscript,
        languageSelection,
        category: liveRes.record.category || category,
        translateToEnglish,
        inferenceOrigin: 'gemini_live',
        existingRecord: mergedRecord,
        videoAssessment: liveRes.videoAssessment,
        audioExtracted: audioResult.extracted || runningSampleDemo,
      });

      const framesWithOcr = mergedSegments.filter((s) => Boolean(s.ocrText?.trim())).length;
      const combinedTextPrep = preprocessTextClient(
        [resolvedTranscript, mergedSegments.map((s) => s.ocrText || '').join(' ')].join(' ').trim()
      );

      setDurationSec(measuredDuration);
      setSegments(mergedSegments);
      setReportData(report);
      setAudioStatus(
        liveRes.speechDetected
          ? `Audio extracted (${audioResult.durationSec}s WAV) & transcribed (${combinedTextPrep.rawWordCount} words) via ${liveRes.videoAssessment.model}.`
          : resolvedTranscript
          ? `Assessed ${extractedFrames.length} keyframe(s) + transcript via ${liveRes.videoAssessment.model}.`
          : audioResult.extracted
          ? `Audio track analyzed (no spoken dialogue detected); assessed ${extractedFrames.length} keyframe(s) visually via ${liveRes.videoAssessment.model}.`
          : `Visual-only assessment completed across ${extractedFrames.length} real keyframe(s) via ${liveRes.videoAssessment.model}.`
      );

      const outcome = await onSaveRecord(report.record, {
        alreadyPersisted: liveRes.persisted,
      });
      setSaveNotice(outcome);

      const confTag =
        liveRes.videoAssessment.confidence !== null
          ? ` (${liveRes.videoAssessment.confidence.toFixed(1)}% AI score)`
          : ' (Confidence not quantified)';

      const audioStageComplete =
        runningSampleDemo ||
        audioResult.extracted ||
        silentContainerVerified ||
        Boolean(resolvedTranscript);
      const speechWordCount = resolvedTranscript
        ? resolvedTranscript.trim().split(/\s+/).filter(Boolean).length
        : 0;

      setStageList({
        video_ingestion: { status: 'completed', detail: mediaSourceLabel },
        audio_extraction: audioStageComplete
          ? {
              status: 'completed',
              detail: runningSampleDemo
                ? 'Demo audio context loaded'
                : audioResult.extracted || silentContainerVerified
                ? audioResult.reason
                : 'User transcript supplied',
            }
          : {
              status: 'warning',
              detail: audioResult.reason,
            },
        speech_recognition: liveRes.speechDetected
          ? {
              status: 'completed',
              detail: `Transcribed ${speechWordCount} spoken word(s) (${liveRes.detectedLanguage}) via Gemini ASR`,
            }
          : resolvedTranscript
          ? {
              status: 'completed',
              detail: `Analyzed ${speechWordCount} transcript word(s) (${liveRes.detectedLanguage})`,
            }
          : audioResult.extracted
          ? {
              status: 'completed',
              detail: 'Audio track scanned — no spoken words detected',
            }
          : silentContainerVerified
          ? {
              status: 'completed',
              detail: 'Silent visual clip verified (0 audio streams)',
            }
          : {
              status: 'warning',
              detail: 'Audio track absent in container (visual-only)',
            },
        keyframe_extraction: {
          status: 'completed',
          detail: `${extractedFrames.length} real keyframe(s) captured`,
        },
        ocr_processing: {
          status: 'completed',
          detail:
            framesWithOcr > 0
              ? `Gemini Vision OCR read text in ${framesWithOcr}/${extractedFrames.length} frame(s)`
              : 'Keyframe visual inspection completed (no on-screen text overlays)',
        },
        transcript_preprocessing: {
          status: 'completed',
          detail: `${combinedTextPrep.cleanedWordCount} tokens · ${report.claims.length} claim(s) (${liveRes.detectedLanguage})`,
        },
        multimodal_analysis: {
          status: 'completed',
          detail:
            liveRes.speechDetected || resolvedTranscript
              ? `Speech vs. visual OCR fusion (${liveRes.videoAssessment.model})`
              : `Gemini Vision (${liveRes.videoAssessment.model}) multimodal frame check`,
        },
        ml_classification: {
          status: 'completed',
          detail: `Gemini AI: ${liveRes.videoAssessment.classification}${confTag} · Trained ML separate`,
        },
        result_generation: {
          status: 'completed',
          detail: liveRes.persisted
            ? 'Result card ready & saved to Firestore'
            : 'Result card & PDF/JSON exports ready',
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gemini AI video keyframe analysis failed unexpectedly.';
      setErrorMsg(
        `Gemini AI Video Analysis Failed: ${msg}. No fallback verdict, transcript, or confidence score was fabricated.`
      );
      setAudioStatus('Gemini AI multimodal analysis failed');
      setStageList({
        video_ingestion: { status: 'completed', detail: mediaSourceLabel },
        audio_extraction: audioResult.extracted
          ? { status: 'completed', detail: audioResult.reason }
          : { status: 'warning', detail: audioResult.reason },
        speech_recognition: { status: 'error', detail: 'Aborted during Gemini multimodal call' },
        keyframe_extraction: { status: 'completed', detail: `${extractedFrames.length} frame(s) captured` },
        ocr_processing: { status: 'error', detail: 'Gemini Vision request failed' },
        multimodal_analysis: { status: 'error', detail: msg.slice(0, 120) },
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRunTranscriptAndMultimodalAnalysis = async () => {
    if (segments.length === 0 && !editedTranscript.trim()) return;
    setErrorMsg(null);
    setSaveNotice(null);
    setIsAnalyzingTranscript(true);

    const detected = detectLanguageDetails(editedTranscript);
    const activeLang =
      languageSelection === 'Auto' ? detected.language : languageSelection;
    const prep = preprocessTextClient(editedTranscript);

    // Prepare captured data-URL frames OR load sample preset frame image to run live Gemini Vision + transcript alignment
    let realKeyframes: TimestampedSegment[] = segments.filter(
      (s) => s.keyframeUrl && s.keyframeUrl.startsWith('data:image')
    );

    if (realKeyframes.length === 0 && activeOrigin === 'sample' && segments.length > 0) {
      const sampleDataUrl = await loadImageAsDataUrl(SAMPLE_IMAGES.videoKeyframe);
      if (sampleDataUrl) {
        realKeyframes = segments.map((s) => ({
          ...s,
          keyframeUrl: s.keyframeUrl?.startsWith('data:image/') ? s.keyframeUrl : sampleDataUrl,
        }));
      }
    }

    if (
      realKeyframes.length > 0 &&
      !(connection.connected && connection.backendMode === 'external_fastapi')
    ) {
      try {
        const liveRes = await analyzeVideoFramesLive(connection.baseUrl, {
          frames: realKeyframes.map((s) => ({
            timestamp: s.timestamp,
            seconds: s.seconds,
            mimeType: 'image/jpeg',
            imageBase64: s.keyframeUrl!,
          })),
          filename: videoFile?.name || (activeOrigin === 'sample' ? activeTitle : undefined),
          sourceUrl: activeOrigin === 'url' ? publicVideoUrl.trim() : undefined,
          durationSec: durationSec || 20,
          transcript: editedTranscript.trim() || undefined,
          language: languageSelection,
          category,
          translateToEnglish,
          saveRecord: true,
        });

        const updatedSegs: TimestampedSegment[] = realKeyframes.map((orig, idx) => {
          const insight = liveRes.frameInsights[idx];
          return {
            ...orig,
            language: liveRes.detectedLanguage,
            ocrText: insight?.ocrText ?? orig.ocrText ?? '',
            speechText: orig.speechText || '',
            segmentLabel: insight?.segmentLabel || 'Pending ML Inference',
            confidence: null,
            notes: insight?.visualObservation || orig.notes,
          };
        });

        const updatedReport = buildVideoMultimodalReport({
          title: liveRes.record.title || activeTitle || videoFile?.name || 'Analyzed Video',
          source: liveRes.record.source || activeSource,
          durationSec: durationSec || 20,
          segments: updatedSegs,
          editedTranscript: editedTranscript.trim(),
          languageSelection,
          category: liveRes.record.category || category,
          translateToEnglish,
          inferenceOrigin: 'gemini_live',
          existingRecord: { ...liveRes.record, timestamps: updatedSegs },
          videoAssessment: liveRes.videoAssessment,
          audioExtracted: Boolean(editedTranscript.trim()),
        });

        setSegments(updatedSegs);
        setReportData(updatedReport);
        const outcome = await onSaveRecord(updatedReport.record, {
          alreadyPersisted: liveRes.persisted,
        });
        setSaveNotice(outcome);

        const confTag =
          liveRes.videoAssessment.confidence !== null
            ? ` (${liveRes.videoAssessment.confidence.toFixed(1)}% AI score)`
            : '';

        setStageList({
          video_ingestion: { status: 'completed', detail: activeSource || 'Video loaded' },
          audio_extraction: {
            status: 'completed',
            detail: activeOrigin === 'sample' ? 'Sample transcript context loaded' : 'Transcript updated by user',
          },
          speech_recognition: editedTranscript.trim()
            ? { status: 'completed', detail: `Edited transcript (${prep.rawWordCount} words)` }
            : { status: 'warning', detail: 'Audio transcription unavailable' },
          keyframe_extraction: { status: 'completed', detail: `${updatedSegs.length} frame(s)` },
          ocr_processing: { status: 'completed', detail: `${liveRes.detectedLanguage} Vision OCR` },
          transcript_preprocessing: {
            status: 'completed',
            detail: `${updatedReport.claims.length} claim(s) · ${prep.cleanedWordCount} tokens`,
          },
          multimodal_analysis: {
            status: 'completed',
            detail: `Re-evaluated via ${liveRes.videoAssessment.model}`,
          },
          ml_classification: {
            status: 'completed',
            detail: `Gemini AI: ${liveRes.videoAssessment.classification}${confTag} · Trained ML separate`,
          },
          result_generation: { status: 'completed', detail: 'Updated result & PDF ready' },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Re-analysis failed.';
        setErrorMsg(`Gemini AI Re-analysis Failed: ${msg}`);
      } finally {
        setIsAnalyzingTranscript(false);
      }
      return;
    }

    // Fallback offline prep when FastAPI external mode hasn't returned live frames
    const nextOrigin: AnalysisRecord['inferenceOrigin'] =
      activeOrigin === 'sample' ? 'sample_reference' : 'client_preprocessed';

    const updatedReport = buildVideoMultimodalReport({
      title: activeTitle || videoFile?.name || publicVideoUrl || 'Analyzed Video',
      source: activeSource,
      durationSec: durationSec || 20,
      segments,
      editedTranscript,
      languageSelection,
      category,
      translateToEnglish,
      inferenceOrigin: nextOrigin,
    });

    setReportData(updatedReport);
    setStageList({
      video_ingestion: { status: 'completed', detail: activeSource || 'Input loaded' },
      audio_extraction: { status: 'completed', detail: 'Audio context prepared' },
      speech_recognition: { status: 'completed', detail: `${activeLang} transcript (${prep.rawWordCount} words)` },
      keyframe_extraction: { status: 'completed', detail: `${segments.length} frame(s)` },
      ocr_processing: { status: 'completed', detail: `${LANGUAGE_REGISTRY[activeLang].script} OCR loaded` },
      transcript_preprocessing: {
        status: 'completed',
        detail: `${updatedReport.claims.length} claims · ${prep.cleanedWordCount} tokens`,
      },
      multimodal_analysis: {
        status: 'completed',
        detail: `${updatedReport.multimodalComparisons.length} segment(s) aligned`,
      },
      ml_classification: {
        status: 'warning',
        detail: 'Upload real video or reconnect backend for live classification',
      },
      result_generation: { status: 'completed', detail: 'Multimodal report ready' },
    });
    setIsAnalyzingTranscript(false);
  };

  const seekVideoTo = (seconds: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
      videoRef.current.play().catch(() => {});
    }
  };

  const detectedFromTranscript = editedTranscript.trim()
    ? detectLanguageDetails(editedTranscript)
    : undefined;

  return (
    <div className="space-y-6">
      {/* Page Header & Demo Sample Presets */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Multimodal Video &amp; Speech-to-Text Analyzer
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Upload MP4/WebM/MOV videos or validate public video URLs for FFmpeg audio extraction, 11-language Whisper ASR, keyframe OCR, transcript editing, and multimodal comparison.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 shrink-0">
          {(['english', 'hindi', 'tamil', 'urdu'] as const).map((key) => {
            const preset = SAMPLE_VIDEO_PRESETS[key];
            const isSelected = activeSamplePresetId === key;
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
          })}
        </div>
      </div>

      {/* Main Input & Video Player Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Card: Upload / Public URL + Config */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md text-xs">
              <button
                type="button"
                onClick={() => {
                  setInputTab('upload');
                  setErrorMsg(null);
                }}
                className={`px-3 py-1.5 rounded font-semibold transition-colors cursor-pointer ${
                  inputTab === 'upload'
                    ? 'bg-[#0B162C] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                1. Video Upload (MP4/WebM/MOV)
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputTab('url');
                  setErrorMsg(null);
                }}
                className={`px-3 py-1.5 rounded font-semibold transition-colors cursor-pointer ${
                  inputTab === 'url'
                    ? 'bg-[#0B162C] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                2. Public Video URL
              </button>
            </div>

            <span className="text-[11px] font-semibold text-blue-700">
              {connection.connected && connection.backendMode === 'external_fastapi'
                ? 'FastAPI Live'
                : 'Built-in Express + Gemini Vision'}
            </span>
          </div>

          {inputTab === 'upload' ? (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const dropped = e.dataTransfer.files?.[0] || null;
                  handleSelectedFile(dropped);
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
                  {videoFile
                    ? videoFile.name
                    : 'Drag & drop MP4, WebM, or MOV video here, or click to browse'}
                </span>
                <span className="text-xs text-slate-500 mt-1 text-center">
                  Supported: .mp4, .webm, .mov (max 250 MB)
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
                  onChange={(e) => handleSelectedFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </div>

              {videoFile && (
                <div className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                    <div>
                      <span className="text-slate-400 font-sans block">Filename</span>
                      <span className="text-slate-900 font-semibold truncate block">
                        {videoFile.name}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans block">File Size</span>
                      <span className="text-slate-900 font-semibold">
                        {(videoFile.size / (1024 * 1024)).toFixed(2)} MB
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans block">Duration</span>
                      <span className="text-slate-900 font-semibold">
                        {durationSec > 0 ? formatVideoTimestamp(durationSec) : 'Reading...'}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-600">
                      <span>Client File Ingestion Progress</span>
                      <span className="font-mono">{uploadProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-200 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all duration-300"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative">
                <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={publicVideoUrl}
                  onChange={(e) => {
                    setPublicVideoUrl(e.target.value);
                    setActiveOrigin('url');
                  }}
                  placeholder="https://example.org/videos/news-clip.mp4 or YouTube/Vimeo link"
                  className="w-full pl-9 pr-3 py-2.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900"
                />
              </div>

              <div
                className={`p-3 rounded-md border text-xs ${
                  !publicVideoUrl.trim()
                    ? 'bg-slate-50 border-slate-200 text-slate-600'
                    : urlValidation.valid
                    ? 'bg-blue-50/50 border-blue-200 text-slate-800'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="font-semibold mb-0.5">
                  URL Status: {urlValidation.statusLabel}
                </div>
                <p className="leading-relaxed">{urlValidation.reason}</p>
              </div>
            </div>
          )}

          {/* Language, Keyframe Interval, Category & Translation Controls */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <LanguageSelector
              value={languageSelection}
              onChange={setLanguageSelection}
              detected={detectedFromTranscript}
              modeLabel="Speech & OCR Language"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Keyframe Sampling Interval
                </label>
                <select
                  value={intervalOption}
                  onChange={(e) =>
                    setIntervalOption(e.target.value as KeyframeIntervalOption)
                  }
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white text-slate-900"
                >
                  <option value="spread">Smart 4-Frame Spread</option>
                  <option value="2">Every 2 seconds (up to 8 frames)</option>
                  <option value="5">Every 5 seconds (up to 8 frames)</option>
                  <option value="10">Every 10 seconds (up to 8 frames)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  News Topic Category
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

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={translateToEnglish}
                  onChange={(e) => setTranslateToEnglish(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Translate non-English frame/transcript text to English
              </label>

              <button
                type="button"
                onClick={handleProcessVideo}
                disabled={isProcessing}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-4 h-4" />
                {isProcessing ? 'Analyzing Video Frames...' : 'Run 9-Stage Video Analysis'}
              </button>
            </div>
          </div>
        </div>

        {/* Right Card: Playback & FFmpeg Audio Extraction Status */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
              <Film className="w-4 h-4 text-blue-600" />
              Video Playback &amp; Audio Track Monitor
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-600">
              <Volume2 className="w-3.5 h-3.5 text-cyan-600" />
              Duration: {durationSec > 0 ? formatVideoTimestamp(durationSec) : '--:--'}
            </span>
          </div>

          {videoObjectUrl ||
          (inputTab === 'url' && urlValidation.valid && urlValidation.isDirectStream) ? (
            <video
              ref={videoRef}
              src={videoObjectUrl || publicVideoUrl.trim()}
              controls
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  setDurationSec(dur);
                }
              }}
              onError={() => {
                if (inputTab === 'url' && publicVideoUrl.trim()) {
                  setErrorMsg(
                    'Video stream could not be played in browser (CORS policy, private URL, or invalid stream).'
                  );
                }
              }}
              className="w-full aspect-video rounded-md bg-slate-950"
            />
          ) : activeOrigin === 'sample' ? (
            <div className="relative rounded-md overflow-hidden border border-slate-200 bg-slate-950">
              <img
                src={SAMPLE_IMAGES.videoKeyframe}
                alt="Sample multilingual newsroom video keyframe"
                referrerPolicy="no-referrer"
                className="w-full aspect-video object-cover"
              />
              <div className="bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent p-3 text-xs text-white absolute bottom-0 inset-x-0">
                Sample Demo Keyframe Preview — {activeTitle}
              </div>
            </div>
          ) : (
            <div className="w-full aspect-video rounded-md bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-slate-500 text-xs p-4 text-center">
              <Video className="w-8 h-8 text-slate-400 mb-2" />
              <span>
                Upload an MP4/WebM/MOV file, paste a direct stream URL, or choose a Sample Demo preset above
              </span>
            </div>
          )}

          {/* FFmpeg Audio Extraction Prep Box */}
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-cyan-700" />
                FFmpeg Audio Extraction Preparation
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                16kHz · Mono PCM
              </span>
            </div>
            <p className="text-slate-700">{audioStatus}</p>
            <code className="block text-[11px] font-mono bg-slate-900 text-cyan-200 px-2.5 py-1.5 rounded overflow-x-auto">
              ffmpeg -i input_video -vn -acodec pcm_s16le -ar 16000 -ac 1 audio_16khz.wav
            </code>
          </div>
        </div>
      </div>

      {/* Honest Error Banner */}
      {errorMsg && (
        <div className="bg-white border border-red-200 rounded-lg p-4 flex items-start gap-3">
          <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <h3 className="font-bold text-slate-900">
              Video Extraction / Validation Error
            </h3>
            <p className="text-slate-700 leading-relaxed">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* 9-Stage Video Pipeline */}
      <VideoPipelineTracker stages={stages} />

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

      {/* Results Panel & PDF/JSON Report */}
      {reportData && (
        <VideoAnalysisResults
          report={reportData}
          connection={connection}
          onSaveToHistory={(rec) => {
            void onSaveRecord(rec).then((outcome) => setSaveNotice(outcome));
          }}
          savedInHistory={savedIds.has(reportData.record.id)}
          onSeekVideo={seekVideoTo}
        />
      )}

      {/* Extracted Keyframes & Timestamped OCR Gallery */}
      <VideoKeyframeGallery
        segments={segments}
        onSeekVideo={seekVideoTo}
        intervalLabel={INTERVAL_LABELS[intervalOption]}
      />

      {/* Complete Editable Multilingual Transcript & Claims */}
      {(segments.length > 0 || editedTranscript.trim().length > 0) && (
        <VideoTranscriptEditor
          segments={segments}
          editedTranscript={editedTranscript}
          onChangeTranscript={setEditedTranscript}
          languageSelection={languageSelection}
          onChangeLanguageSelection={setLanguageSelection}
          showTranslations={showTranslations}
          onToggleTranslations={() => setShowTranslations((s) => !s)}
          onSeekVideo={seekVideoTo}
          onGenerateAnalysis={handleRunTranscriptAndMultimodalAnalysis}
          isAnalyzing={isAnalyzingTranscript}
          connection={connection}
        />
      )}
    </div>
  );
};
