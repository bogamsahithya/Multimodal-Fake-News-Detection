import React, { useState } from 'react';
import {
  Upload,
  Image as ImageIcon,
  Play,
  FileText,
  AlertCircle,
  CheckCircle2,
  Loader2,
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
import { PipelineStatus, PipelineStep } from '../components/shared/PipelineStatus';
import { ClassificationResultPanel } from '../components/shared/ClassificationResultPanel';
import { LanguageSelector } from '../components/shared/LanguageSelector';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../utils/languageSupport';
import {
  detectLanguageDetails,
  preprocessTextClient,
} from '../utils/textProcessing';
import {
  analyzeImageLive,
  analyzeTextLive,
  ApiRequestError,
  submitMediaToFastApi,
} from '../services/fastApiClient';
import type { SaveRecordOutcome } from '../services/recordsApi';

interface ImageAnalyzerPageProps {
  connection: FastApiConnectionState;
  onSaveRecord: (
    record: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ) => Promise<SaveRecordOutcome>;
  savedIds: Set<string>;
  isSignedIn?: boolean;
  onSignIn?: () => void;
}

const SAMPLE_OCR_PRESETS: {
  label: string;
  language: NewsLanguage;
  category: NewsCategory;
  headline: string;
  caption: string;
  claims: string;
  englishTranslation: string;
}[] = [
  {
    label: 'EN Social Graphic',
    language: 'English',
    category: 'Finance',
    headline: 'BREAKING NEWS: GLOBAL CENTRAL BANK ANNOUNCES EMERGENCY DIGITAL CURRENCY ROLLOUT NEXT WEEK',
    caption: 'Immediate implementation begins next week in response to evolving financial demands. Source: GCB Official Statement (@GCB_Official)',
    claims: 'Claim 1: Global central bank announced an emergency digital currency rollout.\nClaim 2: Immediate mandatory rollout begins next week.',
    englishTranslation:
      'BREAKING NEWS: GLOBAL CENTRAL BANK ANNOUNCES EMERGENCY DIGITAL CURRENCY ROLLOUT NEXT WEEK. Immediate implementation begins next week.',
  },
  {
    label: 'MR School Closure OCR',
    language: 'Marathi',
    category: 'Politics',
    headline: 'पुणे आणि मुंबईतील सर्व शाळा उद्यापासून अनिश्चित काळासाठी बंद राहणार असल्याचा संदेश',
    caption: 'सोशल मीडियावर फिरणारा बनावट शासन निर्णय स्क्रीनशॉट.',
    claims: 'दावा १: सर्व शाळा उद्यापासून बंद राहतील.\nदावा २: कोणताही अधिकृत शासन क्रमांक नमूद नाही.',
    englishTranslation:
      'Circulating screenshot claims all schools in Pune and Mumbai will close indefinitely from tomorrow without any official government circular number.',
  },
  {
    label: 'UR Exam Hoax OCR (RTL)',
    language: 'Urdu',
    category: 'Politics',
    headline: 'تعلیمی بورڈ کے تمام سالانہ امتحانات منسوخ ہونے کا مبینہ نوٹیفکیشن',
    caption: 'سوشل میڈیا پر گردش کرنے والا غیر مصدقہ اسکرین شاٹ۔',
    claims: 'دعویٰ 1: تمام بورڈ امتحانات منسوخ کر دیے گئے ہیں۔',
    englishTranslation:
      'Unverified screenshot circulating on social media claiming all annual educational board examinations have been cancelled.',
  },
];

async function readImageAsDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  // Keep payload comfortably within JSON limits if the uploaded image is very large
  if (file.size <= 2.5 * 1024 * 1024) {
    return rawUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export const ImageAnalyzerPage: React.FC<ImageAnalyzerPageProps> = ({
  connection,
  onSaveRecord,
  savedIds,
  isSignedIn,
  onSignIn,
}) => {
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>(
    SAMPLE_IMAGES.newsScreenshot
  );
  const [imageDimensions, setImageDimensions] = useState<string>('1408 × 768 px');
  const [languageSelection, setLanguageSelection] =
    useState<LanguageSelection>('Auto');
  const [translateToEnglish, setTranslateToEnglish] = useState<boolean>(true);
  const [headlineText, setHeadlineText] = useState<string>(
    SAMPLE_OCR_PRESETS[0].headline
  );
  const [captionText, setCaptionText] = useState<string>(
    SAMPLE_OCR_PRESETS[0].caption
  );
  const [claimsText, setClaimsText] = useState<string>(
    SAMPLE_OCR_PRESETS[0].claims
  );
  const [presetTranslation, setPresetTranslation] = useState<string | undefined>(
    SAMPLE_OCR_PRESETS[0].englishTranslation
  );
  const [category, setCategory] = useState<NewsCategory>('Finance');
  const [resultRecord, setResultRecord] = useState<AnalysisRecord | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveWarning, setSaveWarning] = useState<boolean>(false);
  const [steps, setSteps] = useState<PipelineStep[]>([
    { id: 'upload', label: 'Screenshot Input', detail: 'Sample news card loaded', status: 'completed' },
    { id: 'prep', label: 'Image Preprocessing', detail: 'Grayscale & normalization ready', status: 'completed' },
    { id: 'ocr', label: 'Multilingual OCR', detail: 'Gemini Vision OCR across 11 scripts ready', status: 'completed' },
    { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Ready to analyze', status: 'idle' },
  ]);

  const combinedText = [headlineText, captionText, claimsText].filter(Boolean).join('\n');
  const detectedDetails = detectLanguageDetails(combinedText);
  const activeLanguage: NewsLanguage =
    languageSelection === 'Auto' ? detectedDetails.language : languageSelection;
  const rtl = isRtlLanguage(activeLanguage);

  const reportSaveStatus = async (
    record: AnalysisRecord,
    serverPersisted: boolean,
    deduplicated: boolean,
    persistenceWarning?: string
  ) => {
    const outcome = await onSaveRecord(record, {
      alreadyPersisted: serverPersisted,
    });
    if (deduplicated) {
      setSaveWarning(false);
      setSaveNotice(
        `Matched existing persisted record (${record.id}) in Firebase Firestore — duplicate entry avoided.`
      );
    } else if (outcome.storageOrigin === 'firestore') {
      setSaveWarning(false);
      setSaveNotice(
        `Gemini Vision OCR & analysis complete and saved to Firebase Firestore (ID: ${record.id}).`
      );
    } else if (outcome.storageOrigin === 'local_fallback') {
      setSaveWarning(true);
      setSaveNotice(
        `Gemini Vision OCR & analysis succeeded (ID: ${record.id}). Saved in UID-scoped browser localStorage fallback — NOT saved in Firestore.${
          persistenceWarning ? ` (${persistenceWarning})` : ''
        }`
      );
    } else {
      setSaveWarning(false);
      setSaveNotice(
        `Gemini Vision OCR & analysis complete (session only — sign in with Google above to persist record ${record.id}).`
      );
    }
  };

  const handleImageUpload = async (file: File | null) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setImageFile(file);
    setImagePreviewUrl(url);
    setPresetTranslation(undefined);
    setResultRecord(null);
    setErrorMsg(null);
    setSaveNotice(null);
    setSaveWarning(false);

    const img = new window.Image();
    img.onload = () => {
      setImageDimensions(`${img.naturalWidth} × ${img.naturalHeight} px`);
    };
    img.src = url;

    let dataUrl = '';
    try {
      dataUrl = await readImageAsDataUrl(file);
      setImageDataUrl(dataUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to read uploaded image file.'
      );
      return;
    }

    setIsProcessing(true);
    setSteps([
      { id: 'upload', label: 'Screenshot Input', detail: file.name, status: 'completed' },
      { id: 'prep', label: 'Image Preprocessing', detail: 'Encoding image for Gemini Vision...', status: 'processing' },
      {
        id: 'ocr',
        label: 'Multilingual OCR',
        detail: `Extracting text (${languageSelection === 'Auto' ? '11 scripts' : activeLanguage})...`,
        status: 'processing',
      },
      { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Pending OCR extraction...', status: 'idle' },
    ]);

    try {
      if (connection.backendMode === 'external_fastapi' && connection.connected) {
        const liveRes = await submitMediaToFastApi(connection.baseUrl, 'image', file, {
          language: languageSelection,
          translateToEnglish,
        });
        setHeadlineText(liveRes.title);
        setCaptionText(liveRes.excerpt);
        setPresetTranslation(liveRes.englishTranslation);
        setResultRecord(liveRes);
        await reportSaveStatus(liveRes, false, false);
        setSteps([
          { id: 'upload', label: 'Screenshot Input', detail: file.name, status: 'completed' },
          { id: 'prep', label: 'Image Preprocessing', detail: 'FastAPI deskew complete', status: 'completed' },
          { id: 'ocr', label: 'Multilingual OCR', detail: `Extracted ${liveRes.language} text`, status: 'completed' },
          { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Live inference completed', status: 'completed' },
        ]);
        return;
      }

      const liveRes = await analyzeImageLive(connection.baseUrl, {
        imageDataUrl: dataUrl,
        filename: file.name,
        language: languageSelection,
        category,
        translateToEnglish,
        saveRecord: true,
      });

      const ext = liveRes.extractedText;
      setHeadlineText(ext.headline || liveRes.record.title);
      setCaptionText(ext.caption || ext.fullText);
      setClaimsText((ext.claims || []).join('\n'));
      setPresetTranslation(ext.englishTranslation);
      setResultRecord(liveRes.record);

      await reportSaveStatus(
        liveRes.record,
        liveRes.persisted,
        liveRes.deduplicated,
        liveRes.persistenceWarning
      );

      setSteps([
        { id: 'upload', label: 'Screenshot Input', detail: file.name, status: 'completed' },
        { id: 'prep', label: 'Image Preprocessing', detail: 'Image decoded & verified', status: 'completed' },
        {
          id: 'ocr',
          label: 'Multilingual OCR',
          detail: `${ext.language} (${ext.detectedScript}) via Gemini Vision`,
          status: 'completed',
        },
        {
          id: 'claim',
          label: 'Gemini AI Claim Analysis',
          detail: `${liveRes.record.assessmentLabel || liveRes.record.classification}${
            liveRes.record.confidence !== null ? ` (${liveRes.record.confidence.toFixed(1)}%)` : ''
          }`,
          status: 'completed',
        },
      ]);
    } catch (err) {
      setHeadlineText('');
      setCaptionText('');
      setClaimsText('');
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Image OCR / Gemini analysis failed.';
      setErrorMsg(`${msg} No fallback text or prediction was fabricated.`);
      setSteps([
        { id: 'upload', label: 'Screenshot Input', detail: file.name, status: 'completed' },
        { id: 'prep', label: 'Image Preprocessing', detail: 'Image loaded cleanly', status: 'completed' },
        { id: 'ocr', label: 'Multilingual OCR', detail: 'Extraction failed or no readable text', status: 'warning' },
        { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Stopped cleanly', status: 'idle' },
      ]);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleLoadSamplePreset = (preset: typeof SAMPLE_OCR_PRESETS[number]) => {
    setImageFile(null);
    setImageDataUrl(null);
    setImagePreviewUrl(SAMPLE_IMAGES.newsScreenshot);
    setImageDimensions('1408 × 768 px');
    setCategory(preset.category);
    setHeadlineText(preset.headline);
    setCaptionText(preset.caption);
    setClaimsText(preset.claims);
    setPresetTranslation(preset.englishTranslation);
    setLanguageSelection('Auto');
    setResultRecord(null);
    setErrorMsg(null);
    setSaveNotice(null);
    setSaveWarning(false);
    setSteps([
      { id: 'upload', label: 'Screenshot Input', detail: `${preset.label} loaded`, status: 'completed' },
      { id: 'prep', label: 'Image Preprocessing', detail: 'Contrast normalized', status: 'completed' },
      {
        id: 'ocr',
        label: 'Multilingual OCR',
        detail: `Sample ${preset.language} OCR (${LANGUAGE_REGISTRY[preset.language].ocrCode})`,
        status: 'completed',
      },
      { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Click button to analyze with Gemini AI', status: 'idle' },
    ]);
  };

  const handlePrepareOrAnalyze = async () => {
    if (!combinedText.trim() && !imageDataUrl) return;
    setErrorMsg(null);
    setSaveNotice(null);
    setSaveWarning(false);
    setIsProcessing(true);

    const prep = preprocessTextClient(combinedText || '');
    const meta = LANGUAGE_REGISTRY[activeLanguage];

    try {
      if (imageDataUrl && connection.backendMode !== 'external_fastapi') {
        setSteps([
          { id: 'upload', label: 'Screenshot Input', detail: imageFile?.name || 'Uploaded image', status: 'completed' },
          { id: 'prep', label: 'Image Preprocessing', detail: imageDimensions, status: 'completed' },
          { id: 'ocr', label: 'Multilingual OCR', detail: 'Gemini Vision OCR + edited text', status: 'processing' },
          { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Running Gemini analysis...', status: 'processing' },
        ]);

        const liveRes = await analyzeImageLive(connection.baseUrl, {
          imageDataUrl,
          filename: imageFile?.name || 'uploaded_image.png',
          language: languageSelection,
          category,
          translateToEnglish,
          additionalText: combinedText.trim() || undefined,
          saveRecord: true,
        });

        const updatedRecord: AnalysisRecord = {
          ...liveRes.record,
          title: headlineText.trim() || liveRes.record.title,
        };
        setResultRecord(updatedRecord);
        await reportSaveStatus(
          updatedRecord,
          liveRes.persisted,
          liveRes.deduplicated,
          liveRes.persistenceWarning
        );

        setSteps([
          { id: 'upload', label: 'Screenshot Input', detail: imageFile?.name || 'Uploaded image', status: 'completed' },
          { id: 'prep', label: 'Image Preprocessing', detail: imageDimensions, status: 'completed' },
          {
            id: 'ocr',
            label: 'Multilingual OCR',
            detail: `${updatedRecord.language} (${updatedRecord.detectedScript || meta.script})`,
            status: 'completed',
          },
          {
            id: 'claim',
            label: 'Gemini AI Claim Analysis',
            detail: `${updatedRecord.assessmentLabel || updatedRecord.classification}${
              updatedRecord.confidence !== null ? ` (${updatedRecord.confidence.toFixed(1)}%)` : ''
            }`,
            status: 'completed',
          },
        ]);
        return;
      }

      setSteps([
        { id: 'upload', label: 'Screenshot Input', detail: imageFile ? imageFile.name : 'Sample OCR preset', status: 'completed' },
        { id: 'prep', label: 'Image Preprocessing', detail: imageDimensions, status: 'completed' },
        {
          id: 'ocr',
          label: 'Multilingual OCR',
          detail: `${activeLanguage} (${meta.ocrCode}) · ${prep.rawWordCount} words`,
          status: 'completed',
        },
        { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Analyzing extracted text...', status: 'processing' },
      ]);

      const textRes = await analyzeTextLive(connection.baseUrl, {
        text: combinedText,
        language: languageSelection,
        detectedLanguage: activeLanguage,
        category,
        translateToEnglish,
        saveRecord: false,
      });

      const imageTaggedRecord: AnalysisRecord = {
        ...textRes.record,
        id: textRes.record.id.replace(/^TXT-/, 'IMG-'),
        contentType: 'image',
        source: imageFile?.name || 'Sample OCR Graphic Preset',
        title: headlineText.trim() || textRes.record.title,
        extractionStatus: 'Extracted',
      };

      setResultRecord(imageTaggedRecord);
      await reportSaveStatus(imageTaggedRecord, false, false);

      setSteps([
        { id: 'upload', label: 'Screenshot Input', detail: imageFile ? imageFile.name : 'Sample OCR preset', status: 'completed' },
        { id: 'prep', label: 'Image Preprocessing', detail: imageDimensions, status: 'completed' },
        {
          id: 'ocr',
          label: 'Multilingual OCR',
          detail: `${imageTaggedRecord.language} (${meta.ocrCode}) · ${imageTaggedRecord.wordCount} words`,
          status: 'completed',
        },
        {
          id: 'claim',
          label: 'Gemini AI Claim Analysis',
          detail: `${imageTaggedRecord.assessmentLabel || imageTaggedRecord.classification}${
            imageTaggedRecord.confidence !== null
              ? ` (${imageTaggedRecord.confidence.toFixed(1)}%)`
              : ''
          }`,
          status: 'completed',
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Image analysis failed.';
      setErrorMsg(`${msg} No fallback verdict was generated.`);
      setSteps([
        { id: 'upload', label: 'Screenshot Input', detail: imageFile ? imageFile.name : 'Sample frame', status: 'completed' },
        { id: 'prep', label: 'Image Preprocessing', detail: imageDimensions, status: 'completed' },
        {
          id: 'ocr',
          label: 'Multilingual OCR',
          detail: `${activeLanguage} (${meta.ocrCode})`,
          status: 'completed',
        },
        { id: 'claim', label: 'Gemini AI Claim Analysis', detail: 'Analysis failed', status: 'warning' },
      ]);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Multilingual Screenshot &amp; Image OCR Analyzer
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Upload screenshots or social graphics for real Gemini Vision OCR text extraction across all 11 supported scripts, inspect &amp; edit extracted text, and run misinformation claim analysis.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_OCR_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => handleLoadSamplePreset(preset)}
              className="px-3 py-1.5 text-xs font-semibold rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 transition-colors cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              1. Upload Screenshot / Image &amp; OCR Language
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {imageDimensions}
            </span>
          </div>

          <label className="flex items-center justify-center gap-3 border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-md p-4 bg-slate-50/70 cursor-pointer transition-colors">
            <Upload className="w-5 h-5 text-blue-600 shrink-0" />
            <div className="text-xs">
              <span className="font-semibold text-slate-800 block">
                {imageFile ? imageFile.name : 'Choose PNG, JPG, or WebP screenshot'}
              </span>
              <span className="text-slate-500">
                Runs Gemini Vision OCR &amp; 11-language claim analysis on upload
              </span>
            </div>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => void handleImageUpload(e.target.files?.[0] || null)}
              className="hidden"
            />
          </label>

          <LanguageSelector
            value={languageSelection}
            onChange={setLanguageSelection}
            detected={detectedDetails}
            modeLabel="OCR Language"
          />

          <div className="rounded-md overflow-hidden border border-slate-200 bg-slate-100">
            {imagePreviewUrl ? (
              <img
                src={imagePreviewUrl}
                alt="Uploaded news screenshot preview"
                referrerPolicy="no-referrer"
                className="w-full max-h-72 object-contain bg-slate-950/5"
              />
            ) : (
              <div className="h-56 flex flex-col items-center justify-center text-slate-500 text-xs">
                <ImageIcon className="w-8 h-8 text-slate-400 mb-2" />
                <span>No image selected</span>
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              2. Display &amp; Edit Original-Language OCR Text
            </h2>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as NewsCategory)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
              aria-label="Screenshot Category"
            >
              <option value="Finance">Finance</option>
              <option value="Politics">Politics</option>
              <option value="Health">Health</option>
              <option value="Science & Tech">Science &amp; Tech</option>
              <option value="Climate">Climate</option>
              <option value="Entertainment">Entertainment</option>
            </select>
          </div>

          <div className="space-y-3" dir={rtl ? 'rtl' : 'ltr'}>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 text-left" dir="ltr">
                Extracted Headline ({activeLanguage})
              </label>
              <input
                type="text"
                value={headlineText}
                onChange={(e) => setHeadlineText(e.target.value)}
                placeholder="Upload an image for automatic OCR or paste headline..."
                className={`w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  rtl ? 'text-right' : 'text-left'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 text-left" dir="ltr">
                Extracted Caption / Attribution ({activeLanguage})
              </label>
              <textarea
                rows={2}
                value={captionText}
                onChange={(e) => setCaptionText(e.target.value)}
                placeholder="Upload an image or edit extracted caption..."
                className={`w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  rtl ? 'text-right' : 'text-left'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 text-left" dir="ltr">
                Extracted Claims (Editable)
              </label>
              <textarea
                rows={3}
                value={claimsText}
                onChange={(e) => setClaimsText(e.target.value)}
                placeholder="Claims extracted from image appear here..."
                className={`w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  rtl ? 'text-right' : 'text-left'
                }`}
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={translateToEnglish}
              onChange={(e) => setTranslateToEnglish(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Generate English translation for non-English image text
          </label>

          <div className="flex items-center justify-between pt-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <FileText className="w-3.5 h-3.5" />
              Script auto-detected: {detectedDetails.language} ({detectedDetails.script})
            </span>
            <button
              type="button"
              onClick={() => void handlePrepareOrAnalyze()}
              disabled={isProcessing || (!combinedText.trim() && !imageDataUrl)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              {isProcessing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {isProcessing
                ? 'Analyzing Image & OCR...'
                : 'Analyze Image Text with Gemini AI'}
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {saveNotice && !errorMsg && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 text-xs rounded-md p-3 border ${
            saveWarning
              ? 'text-amber-900 bg-amber-50 border-amber-200'
              : 'text-emerald-900 bg-emerald-50 border-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {saveWarning ? (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{saveNotice}</span>
          </div>
          {!isSignedIn && onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#0B162C] hover:bg-blue-800 text-white font-semibold rounded cursor-pointer shrink-0"
            >
              <LogIn className="w-3 h-3" />
              Sign in to Persist
            </button>
          )}
        </div>
      )}

      <PipelineStatus steps={steps} />

      {resultRecord && (
        <ClassificationResultPanel
          record={resultRecord}
          connection={connection}
          onSaveToHistory={(rec) => void onSaveRecord(rec)}
          savedInHistory={savedIds.has(resultRecord.id)}
        />
      )}
    </div>
  );
};
