import { jsPDF } from 'jspdf';
import {
  AnalysisRecord,
  NewsCategory,
  NewsLanguage,
  TimestampedSegment,
} from '../../types/analysis';
import { SAMPLE_IMAGES } from '../../data/sampleDataset';
import {
  isRtlLanguage,
  LANGUAGE_REGISTRY,
} from '../../utils/languageSupport';
import {
  computePunctuationDensity,
  detectLanguageDetails,
  preprocessTextClient,
} from '../../utils/textProcessing';
import type { VideoFrameAnalyzeResponse } from '../../services/fastApiClient';

export const ALLOWED_RECORDING_EXTENSIONS = ['.mp4', '.webm', '.mov'] as const;
export const ALLOWED_RECORDING_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);
export const MAX_RECORDING_SIZE_BYTES = 250 * 1024 * 1024;

export type FrameExtractionIntervalSec = 1 | 2 | 5 | 10;
export type OcrEngineChoice = 'paddleocr+tesseract' | 'paddleocr' | 'tesseract';

export interface RecordingFileValidation {
  valid: boolean;
  reason?: string;
  sizeMB?: number;
}

export interface ExtractedScreenFrame {
  id: string;
  timestamp: string;
  seconds: number;
  imageUrl: string;
  visualDeltaPct: number;
  ocrText: string;
  ocrConfidence: number | null;
  speechText: string;
  englishTranslation?: string;
  language: NewsLanguage;
  script: string;
  ocrEngineNote: string;
}

export interface RecordingClaimItem {
  id: string;
  timestamp: string;
  text: string;
  statementType: 'Factual Claim' | 'Opinion / Commentary';
  verificationStatus: 'Prepared for External Evidence Check' | 'Subjective Opinion (Non-Verifiable)';
}

export interface ScreenContentChange {
  timestamp: string;
  seconds: number;
  changeType: 'Visual Frame Transition' | 'On-Screen Headline / Disclaimer Shift';
  detail: string;
}

export interface MultimodalContradiction {
  timestamp: string;
  seconds: number;
  severity: 'High Discrepancy' | 'Moderate Framing Shift';
  spokenText: string;
  displayedText: string;
  explanation: string;
}

export interface MultimodalContentSummary {
  detectedHeadlines: { timestamp: string; text: string }[];
  detectedCaptions: { timestamp: string; text: string }[];
  visibleSources: string[];
  contentChanges: ScreenContentChange[];
  contradictions: MultimodalContradiction[];
}

export interface ScreenRecordingReportData {
  record: AnalysisRecord;
  aiClassification?: 'FAKE' | 'GENUINE' | 'SUSPICIOUS' | 'INSUFFICIENT EVIDENCE';
  aiConfidence?: number | null;
  analysisMethod?: string;
  supportingEvidence?: string[];
  suspiciousIndicators?: string[];
  limitations?: string[];
  videoDetails: {
    filename: string;
    durationFormatted: string;
    durationSec: number;
    resolution: string;
    fileSizeLabel: string;
    intervalSec: FrameExtractionIntervalSec;
    ocrEngine: OcrEngineChoice;
  };
  frameStats: {
    totalExtractedFrames: number;
    duplicateFramesSkipped: number;
  };
  audioDetails: {
    durationFormatted: string;
    ffmpegCommand: string;
    status: string;
  };
  detectedLanguages: NewsLanguage[];
  frames: ExtractedScreenFrame[];
  fullTranscript: string;
  claims: RecordingClaimItem[];
  multimodalSummary: MultimodalContentSummary;
  analysisExplanation: string;
  isDemoMode: boolean;
}

export function formatRecordingTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function validateRecordingFile(file: File): RecordingFileValidation {
  const lower = file.name.toLowerCase();
  const hasExt = ALLOWED_RECORDING_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const hasMime = ALLOWED_RECORDING_MIMES.has(file.type.toLowerCase());

  if (!hasExt && !hasMime) {
    return {
      valid: false,
      reason: `Unsupported file format "${file.name}" (${file.type || 'unknown MIME'}). Please upload an MP4, WebM, or MOV screen recording.`,
    };
  }
  if (file.size === 0) {
    return {
      valid: false,
      reason: 'The selected recording file is empty (0 bytes) or corrupted.',
    };
  }
  if (file.size > MAX_RECORDING_SIZE_BYTES) {
    return {
      valid: false,
      reason: `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 250 MB client limit.`,
    };
  }

  return {
    valid: true,
    sizeMB: Number((file.size / (1024 * 1024)).toFixed(2)),
  };
}

/**
 * Extracts frames from a browser-playable screen recording at 1s, 2s, 5s, or 10s intervals
 * and skips near-duplicate static frames using a fast 32x18 grayscale MAD comparison.
 */
export async function extractDeduplicatedRecordingFrames(params: {
  objectUrl: string;
  durationSec: number;
  intervalSec: FrameExtractionIntervalSec;
}): Promise<{
  ok: boolean;
  error?: string;
  width: number;
  height: number;
  frames: { timestamp: string; seconds: number; imageUrl: string; visualDeltaPct: number }[];
  duplicateSkipped: number;
}> {
  const { objectUrl, durationSec, intervalSec } = params;

  return new Promise((resolve) => {
    const tempVideo = document.createElement('video');
    tempVideo.src = objectUrl;
    tempVideo.muted = true;
    tempVideo.playsInline = true;

    const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 12;
    const sampleTimes: number[] = [];
    for (let t = 0.2; t < safeDuration && sampleTimes.length < 18; t += intervalSec) {
      sampleTimes.push(Number(t.toFixed(1)));
    }
    if (sampleTimes.length === 0) sampleTimes.push(0.2);

    const frames: {
      timestamp: string;
      seconds: number;
      imageUrl: string;
      visualDeltaPct: number;
    }[] = [];
    let duplicateSkipped = 0;
    let prevGray: Uint8Array | null = null;
    let idx = 0;
    let settled = false;

    const computeGraySignature = (source: HTMLVideoElement): Uint8Array | null => {
      const sigCanvas = document.createElement('canvas');
      sigCanvas.width = 32;
      sigCanvas.height = 18;
      const sCtx = sigCanvas.getContext('2d');
      if (!sCtx) return null;
      sCtx.drawImage(source, 0, 0, 32, 18);
      const data = sCtx.getImageData(0, 0, 32, 18).data;
      const gray = new Uint8Array(32 * 18);
      for (let i = 0; i < gray.length; i++) {
        const o = i * 4;
        gray[i] = Math.round(0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]);
      }
      return gray;
    };

    const finish = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      resolve({
        ok,
        error,
        width: tempVideo.videoWidth || 0,
        height: tempVideo.videoHeight || 0,
        frames,
        duplicateSkipped,
      });
    };

    const seekNext = () => {
      if (idx >= sampleTimes.length) {
        finish(frames.length > 0, frames.length === 0 ? 'No video frames could be decoded.' : undefined);
        return;
      }
      tempVideo.currentTime = sampleTimes[idx];
    };

    tempVideo.onseeked = () => {
      try {
        const w = tempVideo.videoWidth || 640;
        const h = tempVideo.videoHeight || 360;
        const currentGray = computeGraySignature(tempVideo);
        let deltaPct = 100;

        if (prevGray && currentGray) {
          let diffSum = 0;
          for (let i = 0; i < currentGray.length; i++) {
            diffSum += Math.abs(currentGray[i] - prevGray[i]);
          }
          deltaPct = Number(((diffSum / (currentGray.length * 255)) * 100).toFixed(2));
        }

        // Skip static duplicate frames (delta < 1.5%) except the very first frame
        if (frames.length > 0 && deltaPct < 1.5) {
          duplicateSkipped += 1;
        } else {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 640 / Math.max(w, h));
          canvas.width = Math.max(120, Math.round(w * scale));
          canvas.height = Math.max(120, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(tempVideo, 0, 0, canvas.width, canvas.height);
            frames.push({
              timestamp: formatRecordingTime(sampleTimes[idx]),
              seconds: Math.round(sampleTimes[idx]),
              imageUrl: canvas.toDataURL('image/jpeg', 0.78),
              visualDeltaPct: frames.length === 0 ? 100 : deltaPct,
            });
            prevGray = currentGray;
          }
        }
      } catch {
        // Ignore single frame draw failure
      }
      idx += 1;
      if (frames.length >= 8) {
        finish(true);
        return;
      }
      seekNext();
    };

    tempVideo.onloadeddata = () => seekNext();
    tempVideo.onerror = () =>
      finish(
        false,
        'Browser video decoder rejected this screen recording codec. Attempting FFmpeg server extraction.'
      );
    window.setTimeout(() => {
      if (!settled) {
        finish(
          frames.length > 0,
          frames.length === 0
            ? 'Browser frame extraction timed out—attempting FFmpeg server decoding.'
            : undefined
        );
      }
    }, 15000);
  });
}

const OPINION_MARKERS =
  /\b(i think|in my opinion|believe|feels like|best|worst|amazing|terrible|must watch|obviously|personally|amazingly|probably|might be)\b|నా అభిప్రాయం|मुझे लगता है|मेरा मानना|എനിക്ക് തോന്നുന്നു|મારું માનવું|میرا خیال/i;

export function extractClaimsAndOpinions(
  frames: ExtractedScreenFrame[],
  editedTranscript: string
): RecordingClaimItem[] {
  const candidates: { timestamp: string; text: string }[] = [];

  for (const f of frames) {
    if (
      f.ocrText &&
      !f.ocrText.startsWith('Frame #') &&
      !f.ocrText.includes('awaiting FastAPI')
    ) {
      candidates.push({ timestamp: f.timestamp, text: f.ocrText.trim() });
    }
  }

  const transcriptSentences = editedTranscript
    .split(/(?<=[.!?।\u06D4])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16 && s.split(/\s+/).length >= 4);

  transcriptSentences.forEach((sentence, i) => {
    const matchedTs = frames[i]?.timestamp || frames[0]?.timestamp || '00:00';
    candidates.push({ timestamp: matchedTs, text: sentence });
  });

  const seen = new Set<string>();
  const results: RecordingClaimItem[] = [];

  for (const item of candidates) {
    const key = item.text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const isOpinion = OPINION_MARKERS.test(item.text);
    results.push({
      id: `RCLM-${results.length + 1}`,
      timestamp: item.timestamp,
      text: item.text,
      statementType: isOpinion ? 'Opinion / Commentary' : 'Factual Claim',
      verificationStatus: isOpinion
        ? 'Subjective Opinion (Non-Verifiable)'
        : 'Prepared for External Evidence Check',
    });

    if (results.length >= 10) break;
  }

  return results;
}

export function buildMultimodalScreenSummary(
  frames: ExtractedScreenFrame[]
): MultimodalContentSummary {
  const detectedHeadlines: { timestamp: string; text: string }[] = [];
  const detectedCaptions: { timestamp: string; text: string }[] = [];
  const visibleSourcesSet = new Set<string>();
  const contentChanges: ScreenContentChange[] = [];
  const contradictions: MultimodalContradiction[] = [];

  const urlOrHandleRegex =
    /(https?:\/\/[^\s]+|[a-z0-9-]+\.(com|org|in|net|gov|edu)(\/[^\s]*)?|@[a-z0-9_.-]+)/gi;

  frames.forEach((f, idx) => {
    const ocr = f.ocrText.trim();
    const speech = f.speechText.trim();
    const ocrIsPlaceholder =
      !ocr || ocr.startsWith('Frame #') || ocr.includes('awaiting FastAPI');

    if (!ocrIsPlaceholder) {
      if (ocr.length <= 120 || /^[A-Z0-9\s:–—-]+$/.test(ocr)) {
        detectedHeadlines.push({ timestamp: f.timestamp, text: ocr });
      } else {
        detectedCaptions.push({ timestamp: f.timestamp, text: ocr });
      }

      const matches = `${ocr} ${speech}`.match(urlOrHandleRegex);
      if (matches) {
        matches.forEach((m) => visibleSourcesSet.add(m.replace(/[.,;)]+$/, '')));
      }
    }

    if (idx > 0) {
      const prev = frames[idx - 1];
      if (f.visualDeltaPct >= 12) {
        contentChanges.push({
          timestamp: f.timestamp,
          seconds: f.seconds,
          changeType: 'Visual Frame Transition',
          detail: `Screen changed by ${f.visualDeltaPct.toFixed(1)}% compared to ${prev.timestamp} (scroll / tab switch).`,
        });
      } else if (!ocrIsPlaceholder && prev.ocrText !== ocr) {
        contentChanges.push({
          timestamp: f.timestamp,
          seconds: f.seconds,
          changeType: 'On-Screen Headline / Disclaimer Shift',
          detail: `Visible text changed from "${prev.ocrText.slice(0, 48)}..." to "${ocr.slice(0, 48)}..."`,
        });
      }
    }

    // Check spoken vs displayed contradictions
    if (!ocrIsPlaceholder && speech && !speech.includes('Awaiting FastAPI')) {
      const hasMiracleHeadline =
        /\b(miracle|instant|guaranteed|100%|freezes?|cure)\b|चमत्कार|ഉടൻ|ખાતરી/i.test(ocr);
      const hasDisclaimerSpeech =
        /\b(not clinically evaluated|no clinical evidence|without clinical|unverified|disclaimer|footer)\b|पुराव्याशिवाय|തെളിവുകളില്ലാതെ|પુરાવા વગર/i.test(
          speech
        );

      if (hasMiracleHeadline && hasDisclaimerSpeech) {
        contradictions.push({
          timestamp: f.timestamp,
          seconds: f.seconds,
          severity: 'High Discrepancy',
          spokenText: speech,
          displayedText: ocr,
          explanation:
            'Displayed banner makes an absolute/instant guarantee while the narration or footer notes lack clinical/official verification.',
        });
      } else {
        const ocrNums: string[] = ocr.match(/\d+(\.\d+)?/g) ?? [];
        const speechNums: string[] = speech.match(/\d+(\.\d+)?/g) ?? [];
        if (
          ocrNums.length > 0 &&
          speechNums.length > 0 &&
          ocrNums.some((n) => !speechNums.includes(n))
        ) {
          contradictions.push({
            timestamp: f.timestamp,
            seconds: f.seconds,
            severity: 'Moderate Framing Shift',
            spokenText: speech,
            displayedText: ocr,
            explanation: `Numeric figures displayed on screen (${ocrNums.join(', ')}) differ from spoken figures (${speechNums.join(', ')}).`,
          });
        }
      }
    }
  });

  return {
    detectedHeadlines,
    detectedCaptions,
    visibleSources: Array.from(visibleSourcesSet),
    contentChanges,
    contradictions,
  };
}

export interface RecordingSamplePreset {
  id: 'english' | 'malayalam' | 'gujarati' | 'telugu';
  label: string;
  title: string;
  language: NewsLanguage;
  category: NewsCategory;
  source: string;
  durationSec: number;
  resolution: string;
  frames: ExtractedScreenFrame[];
}

export const SAMPLE_SCREEN_RECORDING_PRESETS: Record<
  RecordingSamplePreset['id'],
  RecordingSamplePreset
> = {
  english: {
    id: 'english',
    label: 'Demo: English Webpage Capture',
    title: 'Screen Recording: Health Supplement Webpage Scroll (Demo Fixture)',
    language: 'English',
    category: 'Health',
    source: 'healthpulse-sample.com',
    durationSec: 18,
    resolution: '1920 × 1080',
    frames: [
      {
        id: 'FRM-1',
        timestamp: '00:02',
        seconds: 2,
        imageUrl: SAMPLE_IMAGES.screenFrame,
        visualDeltaPct: 100,
        ocrText: 'MIRACLE SUPPLEMENT CLAIMS INSTANT IMMUNITY BOOST IN 48 HOURS — healthpulse-sample.com',
        ocrConfidence: 95.4,
        speechText: 'The webpage headline promises an instant immunity boost within 48 hours of dosing.',
        language: 'English',
        script: 'Latin',
        ocrEngineNote: 'Demo PaddleOCR + Tesseract reference text',
      },
      {
        id: 'FRM-2',
        timestamp: '00:10',
        seconds: 10,
        imageUrl: SAMPLE_IMAGES.screenFrame,
        visualDeltaPct: 44.2,
        ocrText: 'LIMITED OFFER GUARANTEED CURE — CLICK BEFORE REMOVED',
        ocrConfidence: 93.1,
        speechText: 'I think this countdown banner looks suspiciously aggressive for a medical product.',
        language: 'English',
        script: 'Latin',
        ocrEngineNote: 'Demo PaddleOCR + Tesseract reference text',
      },
      {
        id: 'FRM-3',
        timestamp: '00:16',
        seconds: 16,
        imageUrl: SAMPLE_IMAGES.screenFrame,
        visualDeltaPct: 38.6,
        ocrText: 'SMALL-PRINT FOOTER: Statements have not been clinically evaluated by any regulatory agency.',
        ocrConfidence: 91.8,
        speechText: 'Scrolling to the footer reveals these claims were not clinically evaluated by regulators.',
        language: 'English',
        script: 'Latin',
        ocrEngineNote: 'Demo PaddleOCR + Tesseract reference text',
      },
    ],
  },
  malayalam: {
    id: 'malayalam',
    label: 'Demo: Malayalam KYC Capture',
    title: 'വ്യാജ ബാങ്ക് കെ.വൈ.സി സ്ക്രീൻ റെക്കോർഡിംഗ് (Demo Fixture)',
    language: 'Malayalam',
    category: 'Finance',
    source: 'kerala-fintech-sample.org',
    durationSec: 14,
    resolution: '1080 × 1920',
    frames: [
      {
        id: 'FRM-1',
        timestamp: '00:04',
        seconds: 4,
        imageUrl: SAMPLE_IMAGES.screenFrame,
        visualDeltaPct: 100,
        ocrText: 'അക്കൗണ്ട് ഉടൻ മരവിപ്പിക്കും — 24 മണിക്കൂറിനുള്ളിൽ ഒടിപി പങ്കിടുക (kerala-fintech-sample.org)',
        ocrConfidence: 90.6,
        speechText: 'ബാങ്ക് അക്കൗണ്ട് ഉടൻ മരവിപ്പിക്കുമെന്നും ഒടിപി പങ്കിടണമെന്നും ആവശ്യപ്പെടുന്ന സന്ദേശം സ്ക്രീനിൽ കാണിക്കുന്നു.',
        englishTranslation:
          'Screen displays a message warning the bank account will be frozen within 24 hours unless OTP is shared.',
        language: 'Malayalam',
        script: 'Malayalam',
        ocrEngineNote: 'Demo Malayalam OCR (mal) + Whisper ASR fixture',
      },
    ],
  },
  gujarati: {
    id: 'gujarati',
    label: 'Demo: Gujarati Health Capture',
    title: 'ચમત્કારિક ઔષધિ સ્ક્રીન રેકોર્ડિંગ (Demo Fixture)',
    language: 'Gujarati',
    category: 'Health',
    source: 'health-screen-sample.in',
    durationSec: 16,
    resolution: '1280 × 720',
    frames: [
      {
        id: 'FRM-1',
        timestamp: '00:06',
        seconds: 6,
        imageUrl: SAMPLE_IMAGES.screenFrame,
        visualDeltaPct: 100,
        ocrText: 'ત્રણ દિવસમાં ડાયાબિટીસ સંપૂર્ણ મટી જવાની ખાતરી — health-screen-sample.in',
        ocrConfidence: 91.2,
        speechText: 'સ્ક્રીન રેકોર્ડિંગમાં કોઈ પણ તબીબી પુરાવા વગર ડાયાબિટીસ મટી જવાની ખાતરી આપવામાં આવી છે.',
        englishTranslation:
          'The screen recording guarantees diabetes reversal in three days without clinical evidence.',
        language: 'Gujarati',
        script: 'Gujarati',
        ocrEngineNote: 'Demo Gujarati OCR (guj) + Whisper ASR fixture',
      },
    ],
  },
  telugu: {
    id: 'telugu',
    label: 'Demo: Telugu Social Feed',
    title: 'తెలుగు సోషల్ మీడియా ఫార్వర్డ్ స్క్రీన్ క్యాప్చర్ (Demo Fixture)',
    language: 'Telugu',
    category: 'Politics',
    source: 'telugu-bulletin-sample.in',
    durationSec: 15,
    resolution: '1080 × 1920',
    frames: [
      {
        id: 'FRM-1',
        timestamp: '00:03',
        seconds: 3,
        imageUrl: SAMPLE_IMAGES.screenFrame,
        visualDeltaPct: 100,
        ocrText: 'అధికారిక ప్రకటన: రేపు రాష్ట్రవ్యాప్తంగా రవాణా నిలిపివేత — telugu-bulletin-sample.in',
        ocrConfidence: 92.4,
        speechText: 'సోషల్ మీడియా పోస్ట్ ప్రకారం రేపు రాష్ట్రవ్యాప్తంగా రవాణా నిలిపివేస్తారని ప్రచారం జరుగుతోంది.',
        englishTranslation:
          'A social media post circulating in the capture claims statewide transport suspension tomorrow.',
        language: 'Telugu',
        script: 'Telugu',
        ocrEngineNote: 'Demo Telugu OCR (tel) + Whisper ASR fixture',
      },
    ],
  },
};

export function buildScreenRecordingReport(params: {
  filename: string;
  durationSec: number;
  resolution: string;
  fileSizeLabel: string;
  intervalSec: FrameExtractionIntervalSec;
  ocrEngine: OcrEngineChoice;
  duplicateFramesSkipped: number;
  frames: ExtractedScreenFrame[];
  editedTranscript: string;
  editedClaims: RecordingClaimItem[];
  languageSelection: NewsLanguage | 'Auto';
  category: NewsCategory;
  translateToEnglish: boolean;
  isDemoMode: boolean;
  liveRecord?: AnalysisRecord;
  videoAssessment?: VideoFrameAnalyzeResponse['videoAssessment'];
  audioStatusOverride?: string;
}): ScreenRecordingReportData {
  const {
    filename,
    durationSec,
    resolution,
    fileSizeLabel,
    intervalSec,
    ocrEngine,
    duplicateFramesSkipped,
    frames,
    editedTranscript,
    editedClaims,
    languageSelection,
    category,
    translateToEnglish,
    isDemoMode,
    liveRecord,
    videoAssessment,
    audioStatusOverride,
  } = params;

  const combinedOcr = frames.map((f) => f.ocrText).join('\n');
  const combinedAll = `${editedTranscript}\n${combinedOcr}`.trim();
  const detected = detectLanguageDetails(combinedAll);
  const primaryLang: NewsLanguage =
    liveRecord?.language ||
    (languageSelection === 'Auto' ? detected.language : languageSelection);
  const langMeta = LANGUAGE_REGISTRY[primaryLang];

  const langSet = new Set<NewsLanguage>([primaryLang]);
  frames.forEach((f) => langSet.add(f.language));

  const multimodalSummary = buildMultimodalScreenSummary(frames);
  const prep = preprocessTextClient(combinedAll);
  const durationFormatted = formatRecordingTime(durationSec);

  const ocrCode =
    languageSelection === 'Auto'
      ? 'eng+tel+hin+tam+kan+mal+mar+ben+guj+pan+urd'
      : langMeta.ocrCode;
  const asrCode = languageSelection === 'Auto' ? 'auto' : langMeta.asrCode;

  const timelineSegments: TimestampedSegment[] = frames.map((f) => ({
    timestamp: f.timestamp,
    seconds: f.seconds,
    language: f.language,
    keyframeUrl: f.imageUrl,
    ocrText: f.ocrText,
    speechText: f.speechText,
    englishTranslation: f.englishTranslation,
    segmentLabel: liveRecord?.classification || 'Pending ML Inference',
    confidence: liveRecord?.confidence ?? null,
    notes: `${f.ocrEngineNote} · Visual delta ${f.visualDeltaPct.toFixed(1)}%`,
  }));

  const englishTransCombined = frames
    .map((f) => f.englishTranslation || '')
    .filter(Boolean)
    .join('\n');

  const factualCount = editedClaims.filter((c) => c.statementType === 'Factual Claim').length;
  const opinionCount = editedClaims.length - factualCount;

  const analysisExplanation = videoAssessment?.explanation
    ? videoAssessment.explanation
    : liveRecord?.aiAnalysis?.explanation
    ? liveRecord.aiAnalysis.explanation
    : liveRecord
    ? `Live multimodal classifier returned "${liveRecord.classification}" across ${frames.length} deduplicated frame(s), ${factualCount} factual claim(s), and ${multimodalSummary.contradictions.length} spoken-vs-OCR discrepancy check(s).`
    : `Demo / Prepared Pipeline: Extracted ${frames.length} unique frame(s) (${duplicateFramesSkipped} duplicate static frame(s) skipped), identified ${factualCount} factual claim(s) and ${opinionCount} opinion statement(s), and detected ${multimodalSummary.contradictions.length} potential visual-text contradiction(s). Fake / Genuine / Suspicious classification requires a live AI or ML backend call—zero predictions have been hardcoded.`;

  const preparedPayload = {
    endpoint: '/api/analyze/video-frames',
    filename,
    duration_seconds: Math.round(durationSec),
    resolution,
    frame_interval_seconds: intervalSec,
    unique_frames_extracted: frames.length,
    duplicate_frames_skipped: duplicateFramesSkipped,
    ocr_engine: ocrEngine,
    ocr_languages: ocrCode,
    whisper_asr_language: asrCode,
    auto_detect: languageSelection === 'Auto',
    primary_detected_language: primaryLang,
    detected_script: langMeta.script,
    rtl: isRtlLanguage(primaryLang),
    translate_to_english: translateToEnglish,
    edited_transcript: editedTranscript,
    claims_for_verification: editedClaims,
    visible_sources: multimodalSummary.visibleSources,
    contradictions_detected: multimodalSummary.contradictions.length,
  };

  const record: AnalysisRecord = liveRecord
    ? {
        ...liveRecord,
        contentType: 'screen_recording',
        timestamps: timelineSegments,
        preparedFastApiPayload: preparedPayload,
      }
    : {
        id: `SCR-${Date.now().toString().slice(-4)}`,
        title: filename,
        contentType: 'screen_recording',
        category,
        language: primaryLang,
        detectedScript: langMeta.script,
        source: multimodalSummary.visibleSources[0],
        timestamp: new Date().toISOString(),
        classification: 'Pending ML Inference',
        confidence: null,
        sensationalismIndex: null,
        wordCount: prep.rawWordCount,
        punctuationDensity: computePunctuationDensity(combinedAll),
        claimCount: factualCount,
        inferenceOrigin: isDemoMode ? 'sample_reference' : 'client_preprocessed',
        extractionStatus: isDemoMode ? 'Extracted' : 'Partial',
        excerpt: editedTranscript || combinedOcr || `Screen recording "${filename}" (${frames.length} frames)`,
        englishTranslation: englishTransCombined || undefined,
        importantTokens: [],
        preprocessing: prep,
        timestamps: timelineSegments,
        preparedFastApiPayload: preparedPayload,
        evidenceDisclaimer: analysisExplanation,
      };

  const resolvedAiClassification: ScreenRecordingReportData['aiClassification'] =
    videoAssessment?.classification ||
    (liveRecord?.inferenceOrigin === 'fastapi_live'
      ? liveRecord.classification === 'Fake Pattern'
        ? 'FAKE'
        : liveRecord.classification === 'Genuine Pattern'
        ? 'GENUINE'
        : liveRecord.classification === 'Suspicious Pattern'
        ? 'SUSPICIOUS'
        : 'INSUFFICIENT EVIDENCE'
      : 'INSUFFICIENT EVIDENCE');

  return {
    record,
    aiClassification: resolvedAiClassification,
    aiConfidence: videoAssessment?.confidence ?? liveRecord?.confidence ?? null,
    analysisMethod:
      videoAssessment?.analysisMethod ||
      (liveRecord?.inferenceOrigin === 'fastapi_live'
        ? 'FastAPI Trained Multimodal ML'
        : undefined),
    supportingEvidence: videoAssessment?.supportingEvidence,
    suspiciousIndicators: videoAssessment?.suspiciousIndicators,
    limitations: videoAssessment?.limitations,
    videoDetails: {
      filename,
      durationFormatted,
      durationSec,
      resolution,
      fileSizeLabel,
      intervalSec,
      ocrEngine,
    },
    frameStats: {
      totalExtractedFrames: frames.length,
      duplicateFramesSkipped,
    },
    audioDetails: {
      durationFormatted,
      ffmpegCommand: `ffmpeg -i "${filename}" -vn -acodec pcm_s16le -ar 16000 -ac 1 audio_16khz.wav`,
      status:
        audioStatusOverride ||
        (liveRecord?.inferenceOrigin === 'gemini_live'
          ? 'Express FFmpeg + Web Audio + Gemini Multimodal ASR/Vision Complete'
          : liveRecord
          ? 'FFmpeg Audio Extracted + Whisper ASR Complete (FastAPI)'
          : 'FFmpeg Audio Track Prepared (16kHz Mono PCM — Awaiting Live Analysis)'),
    },
    detectedLanguages: Array.from(langSet),
    frames,
    fullTranscript: editedTranscript,
    claims: editedClaims,
    multimodalSummary,
    analysisExplanation,
    isDemoMode,
  };
}

function safePdfAscii(text: string): string {
  const hasNonLatin = /[^\u0000-\u00FF]/.test(text);
  if (!hasNonLatin) return text;
  const ascii = text.replace(/[^\u0020-\u007E\n]/g, '').trim();
  return ascii.length > 0
    ? `${ascii} [Native Unicode script preserved in Web UI / UTF-8 JSON]`
    : '[Original Unicode script preserved in Web UI / UTF-8 JSON export]';
}

export function downloadScreenRecordingPdf(report: ScreenRecordingReportData): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 52;

  doc.setFillColor(11, 22, 44);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('SCREEN RECORDING MULTIMODAL ANALYSIS REPORT', 40, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(125, 211, 252);
  doc.text(
    `ID: ${report.record.id}  |  Duration: ${report.videoDetails.durationFormatted}  |  Frames: ${report.frameStats.totalExtractedFrames}  |  Mode: ${report.isDemoMode ? 'Demo / Offline' : 'Live / Client'}`,
    40,
    58
  );

  y = 114;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(safePdfAscii(report.videoDetails.filename), 40, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Resolution: ${report.videoDetails.resolution}  |  File Size: ${report.videoDetails.fileSizeLabel}  |  Interval: ${report.videoDetails.intervalSec}s  |  OCR: ${report.videoDetails.ocrEngine}`,
    40,
    y
  );
  y += 15;
  const aiLabel = report.aiClassification || 'INSUFFICIENT EVIDENCE';
  const aiConf =
    report.aiConfidence !== null && report.aiConfidence !== undefined
      ? `${report.aiConfidence.toFixed(1)}%`
      : 'Not quantified';
  doc.text(
    `Gemini AI Verdict: ${aiLabel} (${aiConf})  |  Trained ML: ${report.record.classification}`,
    40,
    y
  );
  y += 16;
  const explLines = doc.splitTextToSize(`Explanation: ${safePdfAscii(report.analysisExplanation)}`, pageWidth - 80);
  doc.text(explLines, 40, y);
  y += explLines.length * 12 + 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Timestamped Frames, OCR Text & Speech Transcript', 40, y);
  y += 15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  for (const f of report.frames.slice(0, 6)) {
    if (y > 620) break;
    const ocrConfLabel =
      f.ocrConfidence !== null ? `OCR Conf ${f.ocrConfidence.toFixed(1)}%` : 'OCR Pending';
    const line = `[${f.timestamp}] (${f.language} · ${ocrConfLabel}) OCR: ${safePdfAscii(f.ocrText)}`;
    const wrapped = doc.splitTextToSize(line, pageWidth - 88);
    doc.text(wrapped, 48, y);
    y += wrapped.length * 11 + 4;
  }

  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(`2. Extracted Factual Claims & Opinions (${report.claims.length})`, 40, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  for (const c of report.claims.slice(0, 6)) {
    if (y > 740) break;
    const line = `[${c.timestamp}] [${c.statementType}] ${safePdfAscii(c.text)}`;
    const wrapped = doc.splitTextToSize(line, pageWidth - 88);
    doc.text(wrapped, 48, y);
    y += wrapped.length * 11 + 4;
  }

  doc.save(`${report.record.id}_screen_recording_report.pdf`);
}
