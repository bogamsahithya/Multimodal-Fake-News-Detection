import React from 'react';
import { CheckCircle2, Circle, Loader2, AlertTriangle, XCircle } from 'lucide-react';

export type VideoStageStatus =
  | 'idle'
  | 'processing'
  | 'completed'
  | 'warning'
  | 'error';

export interface VideoPipelineStage {
  id:
    | 'video_ingestion'
    | 'audio_extraction'
    | 'speech_recognition'
    | 'keyframe_extraction'
    | 'ocr_processing'
    | 'transcript_preprocessing'
    | 'multimodal_analysis'
    | 'ml_classification'
    | 'result_generation';
  label: string;
  detail: string;
  status: VideoStageStatus;
}

export const INITIAL_VIDEO_PIPELINE: VideoPipelineStage[] = [
  { id: 'video_ingestion', label: 'Video Ingestion', detail: 'MP4/WebM/MOV or public URL', status: 'idle' },
  { id: 'audio_extraction', label: 'Audio Extraction', detail: 'FFmpeg 16kHz PCM prep', status: 'idle' },
  { id: 'speech_recognition', label: 'Speech Recognition', detail: '11-language Whisper ASR', status: 'idle' },
  { id: 'keyframe_extraction', label: 'Keyframe Extraction', detail: 'Interval frame sampling', status: 'idle' },
  { id: 'ocr_processing', label: 'OCR Processing', detail: 'Multilingual visual script OCR', status: 'idle' },
  { id: 'transcript_preprocessing', label: 'Transcript Preprocessing', detail: 'Tokens & claim extraction', status: 'idle' },
  { id: 'multimodal_analysis', label: 'Multimodal Analysis', detail: 'Speech vs. visual OCR fusion', status: 'idle' },
  { id: 'ml_classification', label: 'ML Classification', detail: 'Fake / Genuine / Suspicious', status: 'idle' },
  { id: 'result_generation', label: 'Result Generation', detail: 'Report, timestamps & PDF', status: 'idle' },
];

export const VideoPipelineTracker: React.FC<{ stages: VideoPipelineStage[] }> = ({
  stages,
}) => {
  const completed = stages.filter((s) => s.status === 'completed').length;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            9-Stage Multimodal Video Processing Pipeline
          </h2>
          <p className="text-xs text-slate-500">
            FFmpeg audio prep, Whisper multilingual ASR, keyframe extraction, OCR, and multimodal fusion
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600">
          {completed}/{stages.length} stages completed
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {stages.map((stage, idx) => {
          const isDone = stage.status === 'completed';
          const isProc = stage.status === 'processing';
          const isWarn = stage.status === 'warning';
          const isErr = stage.status === 'error';

          return (
            <div
              key={stage.id}
              className={`p-3 rounded-md border text-xs transition-colors ${
                isDone
                  ? 'border-blue-200 bg-blue-50/40'
                  : isProc
                  ? 'border-cyan-300 bg-cyan-50/60'
                  : isErr
                  ? 'border-red-300 bg-red-50/60'
                  : isWarn
                  ? 'border-amber-300 bg-amber-50/60'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="flex items-center gap-2 mb-1">
                {isDone && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
                {isProc && <Loader2 className="w-4 h-4 text-cyan-600 animate-spin shrink-0" />}
                {isWarn && <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />}
                {isErr && <XCircle className="w-4 h-4 text-red-600 shrink-0" />}
                {stage.status === 'idle' && (
                  <Circle className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className="font-semibold text-slate-900 truncate">
                  {idx + 1}. {stage.label}
                </span>
              </div>
              <p className="text-slate-600 leading-relaxed pl-6">{stage.detail}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
