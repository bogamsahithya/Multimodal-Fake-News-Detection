import React, { useState } from 'react';
import {
  FileText,
  Play,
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
import {
  detectLanguageDetails,
  preprocessTextClient,
} from '../utils/textProcessing';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../utils/languageSupport';
import { LanguageSelector } from '../components/shared/LanguageSelector';
import { ClassificationResultPanel } from '../components/shared/ClassificationResultPanel';
import { analyzeTextLive, ApiRequestError } from '../services/fastApiClient';

import type { SaveRecordOutcome } from '../services/recordsApi';

interface TextAnalyzerPageProps {
  connection: FastApiConnectionState;
  onSaveRecord: (
    record: AnalysisRecord,
    options?: { alreadyPersisted?: boolean }
  ) => Promise<SaveRecordOutcome>;
  savedIds: Set<string>;
  isSignedIn?: boolean;
  onSignIn?: () => void;
}

const MULTILINGUAL_TEXT_SAMPLES: {
  label: string;
  category: NewsCategory;
  text: string;
  englishTranslation?: string;
}[] = [
  {
    label: 'English',
    category: 'Finance',
    text: 'The Monetary Policy Committee voted 7-2 on Thursday to hold the benchmark overnight rate steady at 4.25 percent, citing moderating core services inflation.',
    englishTranslation:
      'The Monetary Policy Committee voted 7-2 on Thursday to hold the benchmark overnight rate steady at 4.25 percent, citing moderating core services inflation.',
  },
  {
    label: 'Telugu (తెలుగు)',
    category: 'Politics',
    text: 'తక్షణమే బ్యాంకు ఖాతా వివరాలు నమోదు చేస్తే 24 గంటల్లో రుణమాఫీ జమ అవుతుందని తప్పుడు సందేశం వైరల్ అవుతోంది.',
    englishTranslation:
      'A misleading message is circulating claiming bank account details submitted immediately will credit loan waiver funds within 24 hours.',
  },
  {
    label: 'Hindi (हिन्दी)',
    category: 'Politics',
    text: 'आधिकारिक प्रेस विज्ञप्ति के अनुसार, सौर पैनल सब्सिडी के लिए केवल आधिकारिक सरकारी पोर्टल ही मान्य है और निजी लिंक से सावधान रहें।',
    englishTranslation:
      'According to the official press release, only the official government portal is valid for solar panel subsidies.',
  },
  {
    label: 'Tamil (தமிழ்)',
    category: 'Science & Tech',
    text: 'மெட்ரோ ரயில் நிறுவனம் வெளியிட்ட பொறியியல் அறிக்கையில் இரண்டாம் கட்ட சுரங்கப்பாதை பணிகளில் 64 சதவீத கட்டமைப்பு சோதனைகள் நிறைவடைந்துள்ளதாக தெரிவிக்கப்பட்டுள்ளது.',
    englishTranslation:
      'An engineering report by the Metro Rail Corporation states 64% of Phase 2 tunneling structural tests are complete.',
  },
  {
    label: 'Kannada (ಕನ್ನಡ)',
    category: 'Climate',
    text: 'ಭಾರತೀಯ ಹವಾಮಾನ ಇಲಾಖೆಯ ದೈನಂದಿನ ವರದಿಯ ಪ್ರಕಾರ ಕರಾವಳಿ ಜಿಲ್ಲೆಗಳಲ್ಲಿ ಮುಂದಿನ 48 ಗಂಟೆಗಳಲ್ಲಿ ಸಾಧಾರಣ ಮಳೆಯಾಗುವ ಸಾಧ್ಯತೆ ಇದೆ.',
    englishTranslation:
      'According to the IMD daily report, moderate rainfall is expected in coastal districts over the next 48 hours.',
  },
  {
    label: 'Malayalam (മലയാളം)',
    category: 'Finance',
    text: 'തുറമുഖ അതോറിറ്റിയുടെ ത്രൈമാസിക അവലോകനത്തിൽ കണ്ടെയ്നർ കൈകാര്യം ചെയ്യൽ മുൻ വർഷത്തെ അപേക്ഷിച്ച് 6.2 ശതമാനം വർദ്ധിച്ചതായി രേഖപ്പെടുത്തി.',
    englishTranslation:
      'The port authority quarterly review recorded a 6.2 percent year-over-year increase in container throughput.',
  },
  {
    label: 'Marathi (मराठी)',
    category: 'Climate',
    text: 'कृषी हवामान मंडळाने प्रसिद्ध केलेल्या साप्ताहिक अहवालात विदर्भ आणि मराठवाडा विभागातील खरीप पिकांच्या स्थितीचा तपशील देण्यात आला आहे.',
    englishTranslation:
      'The weekly report published by the Agro-Meteorological Board details kharif crop conditions across Vidarbha and Marathwada divisions.',
  },
  {
    label: 'Bengali (বাংলা)',
    category: 'Finance',
    text: 'আজ রাতের মধ্যে ফর্ম পূরণ করলে সমস্ত বকেয়া বিদ্যুৎ বিল মওকুফ হবে বলে একটি ভুয়া বার্তা দ্রুত ছড়িয়ে পড়ছে!',
    englishTranslation:
      'A false message is spreading claiming all pending electricity bills will be waived if an online form is filled out tonight!',
  },
  {
    label: 'Gujarati (ગુજરાતી)',
    category: 'Climate',
    text: 'રાજ્ય ઊર્જા વિભાગની વાર્ષિક સમીક્ષા મુજબ ગ્રીડ-કનેક્ટેડ સોલાર પાર્કની કુલ સ્થાપિત ક્ષમતામાં 14.5 ટકાનો વધારો નોંધાયો છે.',
    englishTranslation:
      'According to the state energy department annual review, total installed grid-connected solar park capacity rose by 14.5 percent.',
  },
  {
    label: 'Punjabi (ਪੰਜਾਬੀ)',
    category: 'Climate',
    text: 'ਖੇਤੀਬਾੜੀ ਯੂਨੀਵਰਸਿਟੀ ਦੇ ਮਾਹਿਰਾਂ ਵੱਲੋਂ ਜਾਰੀ ਬੁਲੇਟਿਨ ਵਿੱਚ ਨਵੰਬਰ ਦੇ ਪਹਿਲੇ ਪੰਦਰਵਾੜੇ ਦੌਰਾਨ ਪ੍ਰਮਾਣਿਤ ਬੀਜਾਂ ਦੀ ਵਰਤੋਂ ਦੀ ਸਿਫ਼ਾਰਸ਼ ਕੀਤੀ ਗਈ ਹੈ।',
    englishTranslation:
      'The agricultural university bulletin recommends certified seed varieties during the first fortnight of November.',
  },
  {
    label: 'Urdu (اردو)',
    category: 'Politics',
    text: 'سوشل میڈیا پر گردش کرنے والا نوٹیفکیشن جس میں تمام سالانہ امتحانات منسوخ ہونے کا دعویٰ کیا گیا ہے، مکمل طور پر جعلی اور بے بنیاد ہے۔',
    englishTranslation:
      'The notification circulating on social media claiming all annual examinations are cancelled is fabricated and baseless.',
  },
];

export const TextAnalyzerPage: React.FC<TextAnalyzerPageProps> = ({
  connection,
  onSaveRecord,
  savedIds,
  isSignedIn,
  onSignIn,
}) => {
  const [textInput, setTextInput] = useState(MULTILINGUAL_TEXT_SAMPLES[0].text);
  const [selectedLang, setSelectedLang] = useState<LanguageSelection>('Auto');
  const [translateToEnglish, setTranslateToEnglish] = useState<boolean>(true);
  const [category, setCategory] = useState<NewsCategory>('Politics');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    code?: string;
  } | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveWarning, setSaveWarning] = useState<boolean>(false);
  const [resultRecord, setResultRecord] = useState<AnalysisRecord | null>(null);

  const detected = detectLanguageDetails(textInput);
  const effectiveLanguage: NewsLanguage =
    selectedLang === 'Auto' ? detected.language : selectedLang;
  const rtl = isRtlLanguage(effectiveLanguage);
  const livePreprocessing = preprocessTextClient(textInput);

  const displayedPrep = resultRecord?.preprocessing || livePreprocessing;

  const handleAnalyzeText = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorState(null);
    setSaveNotice(null);

    if (!textInput.trim()) {
      setResultRecord(null);
      setErrorState({
        message:
          'Please enter or paste text in any of the 11 supported languages before running analysis.',
        code: 'EMPTY_TEXT',
      });
      return;
    }

    setIsAnalyzing(true);
    try {
      const response = await analyzeTextLive(connection.baseUrl, {
        text: textInput,
        language: selectedLang,
        detectedLanguage: effectiveLanguage,
        category,
        translateToEnglish,
        saveRecord: true,
      });

      setResultRecord(response.record);
      const saveOutcome = await onSaveRecord(response.record, {
        alreadyPersisted: response.persisted,
      });

      if (response.deduplicated) {
        setSaveWarning(false);
        setSaveNotice(
          `Matched existing persisted record (${response.record.id}) in Firebase Firestore — duplicate entry avoided.`
        );
      } else if (saveOutcome.storageOrigin === 'firestore') {
        setSaveWarning(false);
        setSaveNotice(
          `Real Gemini AI analysis complete and saved to Firebase Firestore (ID: ${response.record.id}).`
        );
      } else if (saveOutcome.storageOrigin === 'local_fallback') {
        setSaveWarning(true);
        setSaveNotice(
          `Real Gemini AI analysis succeeded (record ${response.record.id}). Saved in UID-scoped browser localStorage fallback only — NOT saved in Firestore.${
            response.persistenceWarning ? ` (${response.persistenceWarning})` : ''
          }`
        );
      } else {
        setSaveWarning(false);
        setSaveNotice(
          `Real Gemini AI analysis complete (session only — sign in with Google above to persist record ${response.record.id}).`
        );
      }
    } catch (err) {
      setResultRecord(null);
      if (err instanceof ApiRequestError) {
        setErrorState({
          message: err.message,
          code: err.code,
        });
      } else {
        setErrorState({
          message:
            err instanceof Error
              ? err.message
              : 'Text analysis request failed. No fallback prediction was fabricated.',
          code: 'REQUEST_FAILED',
        });
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Multilingual Text &amp; Script Analyzer
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Supports English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu (RTL) with automatic language detection, Unicode-safe NFC preprocessing, real server-side Gemini claim analysis, and Firestore persistence.
          </p>
        </div>

        <div className="text-xs font-medium px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 shrink-0">
          AI Engine:{' '}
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

      <form
        onSubmit={handleAnalyzeText}
        noValidate
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-semibold text-slate-700">
            Multilingual Text Input (Sample Fixtures &amp; Custom Input)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {MULTILINGUAL_TEXT_SAMPLES.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setTextInput(preset.text);
                  setCategory(preset.category);
                  setResultRecord(null);
                  setErrorState(null);
                  setSaveNotice(null);
                }}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700 transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <textarea
          rows={5}
          dir={rtl ? 'rtl' : 'ltr'}
          value={textInput}
          onChange={(e) => {
            setTextInput(e.target.value);
            if (errorState?.code === 'EMPTY_TEXT') setErrorState(null);
          }}
          placeholder="Enter or paste news claims, social posts, or headlines in any of the 11 supported languages..."
          className={`w-full p-3.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 leading-relaxed ${
            rtl ? 'text-right' : 'text-left'
          }`}
        />

        <div className="space-y-3 pt-1">
          <LanguageSelector
            value={selectedLang}
            onChange={setSelectedLang}
            detected={detected}
            modeLabel="Input Language"
          />

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-4">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as NewsCategory)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
                aria-label="Text Category"
              >
                <option value="Politics">Politics</option>
                <option value="Health">Health</option>
                <option value="Finance">Finance</option>
                <option value="Science & Tech">Science &amp; Tech</option>
                <option value="Climate">Climate</option>
                <option value="Entertainment">Entertainment</option>
              </select>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={translateToEnglish}
                  onChange={(e) => setTranslateToEnglish(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Generate English translation when non-English
              </label>
            </div>

            <button
              type="submit"
              disabled={isAnalyzing}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {isAnalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {isAnalyzing ? 'Analyzing with Gemini AI...' : 'Analyze Text with Gemini AI'}
            </button>
          </div>
        </div>

        {errorState && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-md p-3">
            <div className="flex items-start gap-2 flex-1">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorState.message}</span>
            </div>
            {errorState.code === 'AUTH_REQUIRED' && !isSignedIn && onSignIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B162C] hover:bg-blue-800 text-white font-semibold rounded-md cursor-pointer shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign in with Google
              </button>
            )}
          </div>
        )}

        {saveNotice && !errorState && (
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
      </form>

      {/* Live Unicode-Aware Preprocessing Inspection */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Unicode-Aware Preprocessing &amp; Script Telemetry
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-600">
            <span>
              Language: <strong className="text-slate-900">{effectiveLanguage}</strong> · Script:{' '}
              <strong className="text-slate-900">{LANGUAGE_REGISTRY[effectiveLanguage].script}</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800">
              {displayedPrep.preprocessingStatus || 'Ready'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Raw Unicode Chars</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {displayedPrep.rawCharacterCount}
            </span>
          </div>
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Normalized Length</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {displayedPrep.normalizedCharacterCount ?? displayedPrep.rawCharacterCount}
            </span>
          </div>
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Raw Words</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {displayedPrep.rawWordCount}
            </span>
          </div>
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Cleaned Tokens</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {displayedPrep.cleanedWordCount}
            </span>
          </div>
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Stopwords Removed</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {displayedPrep.stopwordsRemoved}
            </span>
          </div>
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Lexical Diversity</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {displayedPrep.lexicalDiversity}%
            </span>
          </div>
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Detect Confidence</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {detected.confidence.toFixed(1)}%
            </span>
          </div>
          <div className="p-3 rounded bg-slate-50 border border-slate-200">
            <span className="text-slate-500 block">Exclamations</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
              {displayedPrep.exclamationCount}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <span className="text-xs font-semibold text-slate-700 block mb-1.5">
              Separate NFC Normalized Copy (Original Input Preserved Unmodified)
            </span>
            <div
              dir={rtl ? 'rtl' : 'ltr'}
              className={`p-3 rounded-md bg-slate-50 border border-slate-200 text-slate-800 text-xs leading-relaxed min-h-[56px] whitespace-pre-wrap ${
                rtl ? 'text-right' : 'text-left'
              }`}
            >
              {displayedPrep.normalizedText || 'Enter text to generate separate Unicode NFC normalized copy.'}
            </div>
          </div>

          <div>
            <span className="text-xs font-semibold text-slate-700 block mb-1.5">
              Normalized Unicode Token Stream (Preserving Indic &amp; Perso-Arabic Marks)
            </span>
            <div
              dir={rtl ? 'rtl' : 'ltr'}
              className={`p-3 rounded-md bg-slate-950 text-cyan-200 font-mono text-xs leading-relaxed overflow-x-auto min-h-[56px] ${
                rtl ? 'text-right' : 'text-left'
              }`}
            >
              {displayedPrep.normalizedTokens.length > 0
                ? displayedPrep.normalizedTokens.join(' · ')
                : 'No normalized tokens yet.'}
            </div>
          </div>
        </div>
      </div>

      {resultRecord && (
        <ClassificationResultPanel
          record={resultRecord}
          connection={connection}
          onSaveToHistory={onSaveRecord}
          savedInHistory={savedIds.has(resultRecord.id)}
        />
      )}
    </div>
  );
};

