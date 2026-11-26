import React, { useState } from 'react';
import { Clock, Eye, X, ScanText, Edit3 } from 'lucide-react';
import { ExtractedScreenFrame, OcrEngineChoice } from './screenRecordingUtils';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';

interface RecordingFrameTimelineProps {
  frames: ExtractedScreenFrame[];
  duplicateSkipped: number;
  intervalSec: number;
  ocrEngine: OcrEngineChoice;
  onSeekVideo: (seconds: number) => void;
  onUpdateFrameOcr: (frameId: string, nextOcrText: string) => void;
}

export const RecordingFrameTimeline: React.FC<RecordingFrameTimelineProps> = ({
  frames,
  duplicateSkipped,
  intervalSec,
  ocrEngine,
  onSeekVideo,
  onUpdateFrameOcr,
}) => {
  const [inspectedFrameId, setInspectedFrameId] = useState<string | null>(null);
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);

  if (frames.length === 0) return null;

  const inspectedFrame =
    frames.find((f) => f.id === inspectedFrameId) || null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Visual Frame Timeline &amp; Multilingual OCR Extraction
          </h2>
          <p className="text-xs text-slate-500">
            Sampling every {intervalSec}s · OCR Engine: {ocrEngine} · Separate OCR confidence shown per frame
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
          <span>
            Unique Frames: <strong className="text-slate-900">{frames.length}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Static Duplicates Skipped:{' '}
            <strong className="text-blue-700">{duplicateSkipped}</strong>
          </span>
        </div>
      </div>

      {/* Horizontal / Responsive Visual Timeline Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {frames.map((frame) => {
          const rtl = isRtlLanguage(frame.language);
          const langMeta = LANGUAGE_REGISTRY[frame.language];
          const isEditing = editingFrameId === frame.id;

          return (
            <div
              key={frame.id}
              className="border border-slate-200 rounded-md overflow-hidden bg-slate-50/60 flex flex-col"
            >
              <div className="relative bg-slate-950">
                <img
                  src={frame.imageUrl}
                  alt={`Screen recording frame at ${frame.timestamp}`}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-video object-cover border-b border-slate-200"
                />
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/85 text-cyan-300 font-mono text-[11px] font-semibold">
                  {frame.timestamp}
                </span>
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-slate-950/85 text-slate-200 font-mono text-[10px]">
                  Δ {frame.visualDeltaPct.toFixed(1)}%
                </span>
              </div>

              <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between text-xs">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSeekVideo(frame.seconds)}
                      className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {frame.timestamp}
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingFrameId(isEditing ? null : frame.id)
                        }
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-700 font-medium cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        {isEditing ? 'Done' : 'Edit OCR'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectedFrameId(frame.id)}
                        className="inline-flex items-center gap-1 text-slate-700 hover:text-blue-700 font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Inspect
                      </button>
                    </div>
                  </div>

                  {/* Language & Separate OCR Confidence */}
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono text-slate-600">
                    <span>
                      {frame.language} ({langMeta.script})
                    </span>
                    <span
                      className={
                        frame.ocrConfidence !== null
                          ? 'text-emerald-700 font-semibold'
                          : 'text-amber-700'
                      }
                    >
                      OCR Conf:{' '}
                      {frame.ocrConfidence !== null
                        ? `${frame.ocrConfidence.toFixed(1)}%`
                        : frame.ocrText
                        ? 'Gemini Vision Read'
                        : 'Pending'}
                    </span>
                  </div>

                  {/* OCR Text Display / Editor */}
                  {isEditing ? (
                    <textarea
                      rows={3}
                      dir={rtl ? 'rtl' : 'ltr'}
                      value={frame.ocrText}
                      onChange={(e) => onUpdateFrameOcr(frame.id, e.target.value)}
                      className="w-full p-2 text-xs border border-blue-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  ) : (
                    <div
                      dir={rtl ? 'rtl' : 'ltr'}
                      className={`p-2.5 rounded bg-white border border-slate-200 text-slate-800 leading-relaxed ${
                        rtl ? 'text-right' : 'text-left'
                      }`}
                    >
                      <span className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                        Extracted Frame OCR ({langMeta.ocrCode}):
                      </span>
                      {frame.ocrText}
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-200">
                  {frame.ocrEngineNote}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Individual Frame Inspector Panel */}
      {inspectedFrame && (
        <div className="border border-blue-200 bg-blue-50/30 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-blue-200/70">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <ScanText className="w-4 h-4 text-blue-600" />
              Individual Frame Inspector — {inspectedFrame.id} @ {inspectedFrame.timestamp}
            </div>
            <button
              type="button"
              onClick={() => setInspectedFrameId(null)}
              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              aria-label="Close Frame Inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <img
              src={inspectedFrame.imageUrl}
              alt={`Inspected screen frame at ${inspectedFrame.timestamp}`}
              referrerPolicy="no-referrer"
              className="w-full rounded-md border border-slate-300 bg-slate-950"
            />
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="p-2.5 rounded bg-white border border-slate-200">
                  <span className="text-slate-400 font-sans block">Language &amp; Script</span>
                  <strong className="text-slate-900">
                    {inspectedFrame.language} ({inspectedFrame.script})
                  </strong>
                </div>
                <div className="p-2.5 rounded bg-white border border-slate-200">
                  <span className="text-slate-400 font-sans block">OCR Confidence</span>
                  <strong className="text-slate-900">
                    {inspectedFrame.ocrConfidence !== null
                      ? `${inspectedFrame.ocrConfidence.toFixed(1)}%`
                      : inspectedFrame.ocrText
                      ? 'Gemini Vision Read'
                      : 'Pending'}
                  </strong>
                </div>
              </div>

              <div className="p-3 rounded bg-white border border-slate-200">
                <span className="font-semibold text-slate-700 block mb-1">
                  Original-Language Frame OCR
                </span>
                <p
                  dir={isRtlLanguage(inspectedFrame.language) ? 'rtl' : 'ltr'}
                  className="text-slate-900 leading-relaxed"
                >
                  {inspectedFrame.ocrText}
                </p>
              </div>

              <div className="p-3 rounded bg-white border border-slate-200">
                <span className="font-semibold text-slate-700 block mb-1">
                  Synchronized Speech Segment ({inspectedFrame.timestamp})
                </span>
                <p
                  dir={isRtlLanguage(inspectedFrame.language) ? 'rtl' : 'ltr'}
                  className="text-slate-800 leading-relaxed"
                >
                  {inspectedFrame.speechText}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
