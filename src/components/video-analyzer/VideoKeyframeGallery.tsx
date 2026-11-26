import React, { useState } from 'react';
import { Clock, Eye, X, ScanText } from 'lucide-react';
import { TimestampedSegment } from '../../types/analysis';
import { isRtlLanguage, LANGUAGE_REGISTRY } from '../../utils/languageSupport';

interface VideoKeyframeGalleryProps {
  segments: TimestampedSegment[];
  onSeekVideo: (seconds: number) => void;
  intervalLabel: string;
}

export const VideoKeyframeGallery: React.FC<VideoKeyframeGalleryProps> = ({
  segments,
  onSeekVideo,
  intervalLabel,
}) => {
  const [inspectedIdx, setInspectedIdx] = useState<number | null>(null);

  if (segments.length === 0) return null;

  const inspectedSeg =
    inspectedIdx !== null ? segments[inspectedIdx] || null : null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Extracted Keyframes &amp; Timestamped Video OCR Gallery
          </h2>
          <p className="text-xs text-slate-500">
            Sampling interval: {intervalLabel} · Click any timestamp to seek video or Inspect Frame for full OCR details
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600">
          {segments.length} frame(s)
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {segments.map((seg, idx) => {
          const lang = seg.language || 'English';
          const rtl = isRtlLanguage(lang);
          const langMeta = LANGUAGE_REGISTRY[lang];

          return (
            <div
              key={`${seg.timestamp}-${idx}`}
              className="border border-slate-200 rounded-md overflow-hidden bg-slate-50/60 flex flex-col"
            >
              {seg.keyframeUrl && (
                <div className="relative bg-slate-950">
                  <img
                    src={seg.keyframeUrl}
                    alt={`Video keyframe at ${seg.timestamp}`}
                    referrerPolicy="no-referrer"
                    className="w-full aspect-video object-cover border-b border-slate-200"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/85 text-cyan-300 font-mono text-[11px] font-semibold">
                    {seg.timestamp}
                  </span>
                </div>
              )}

              <div className="p-3 space-y-2 flex-1 flex flex-col justify-between text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSeekVideo(seg.seconds)}
                      className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Seek {seg.timestamp}
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectedIdx(idx)}
                      className="inline-flex items-center gap-1 text-slate-700 hover:text-blue-700 font-medium cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Inspect
                    </button>
                  </div>

                  <div className="text-[11px] font-mono text-slate-500">
                    OCR Script: {langMeta.script} ({langMeta.ocrCode})
                  </div>

                  {seg.ocrText && (
                    <div
                      dir={rtl ? 'rtl' : 'ltr'}
                      className={`p-2 rounded bg-white border border-slate-200 text-slate-800 leading-snug ${
                        rtl ? 'text-right' : 'text-left'
                      }`}
                    >
                      <span className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                        Visible Frame OCR:
                      </span>
                      {seg.ocrText}
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-200">
                  {seg.notes}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Individual Frame Inspector */}
      {inspectedSeg && (
        <div className="border border-blue-200 bg-blue-50/30 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-blue-200/60">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <ScanText className="w-4 h-4 text-blue-600" />
              Individual Frame Inspector — Timestamp {inspectedSeg.timestamp}
            </div>
            <button
              type="button"
              onClick={() => setInspectedIdx(null)}
              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              aria-label="Close Frame Inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            {inspectedSeg.keyframeUrl && (
              <img
                src={inspectedSeg.keyframeUrl}
                alt={`Inspected frame at ${inspectedSeg.timestamp}`}
                referrerPolicy="no-referrer"
                className="w-full rounded-md border border-slate-300 bg-slate-950"
              />
            )}

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded bg-white border border-slate-200">
                <span className="font-semibold text-slate-700 block mb-1">
                  Extracted Frame OCR Text ({inspectedSeg.language || 'English'})
                </span>
                <p
                  dir={isRtlLanguage(inspectedSeg.language || 'English') ? 'rtl' : 'ltr'}
                  className="text-slate-900 leading-relaxed"
                >
                  {inspectedSeg.ocrText || 'No readable on-screen text detected in frame'}
                </p>
              </div>

              <div className="p-3 rounded bg-white border border-slate-200">
                <span className="font-semibold text-slate-700 block mb-1">
                  Aligned Spoken Segment ({inspectedSeg.timestamp})
                </span>
                <p
                  dir={isRtlLanguage(inspectedSeg.language || 'English') ? 'rtl' : 'ltr'}
                  className="text-slate-800 leading-relaxed"
                >
                  {inspectedSeg.speechText || 'Audio transcription unavailable (visual-only mode)'}
                </p>
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono text-slate-600">
                <span>Segment Pattern: {inspectedSeg.segmentLabel}</span>
                <span>
                  Segment Score:{' '}
                  {inspectedSeg.confidence !== null
                    ? `${inspectedSeg.confidence.toFixed(1)}%`
                    : 'Visual-Only / Overall Verdict'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
