import React from 'react';
import { CheckCircle2, Circle, Loader2, AlertTriangle, XCircle } from 'lucide-react';

export type UrlStageStatus =
  | 'idle'
  | 'processing'
  | 'completed'
  | 'warning'
  | 'error';

export interface UrlPipelineStage {
  id:
    | 'url_validation'
    | 'article_fetching'
    | 'metadata_extraction'
    | 'language_detection'
    | 'content_extraction'
    | 'preprocessing'
    | 'ml_classification'
    | 'result_generation';
  label: string;
  detail: string;
  status: UrlStageStatus;
}

export const INITIAL_URL_PIPELINE: UrlPipelineStage[] = [
  { id: 'url_validation', label: 'URL Validation', detail: 'Awaiting article URL', status: 'idle' },
  { id: 'article_fetching', label: 'Article Fetching', detail: 'HTTP / FastAPI fetch', status: 'idle' },
  { id: 'metadata_extraction', label: 'Metadata Extraction', detail: 'Title, author, date, description', status: 'idle' },
  { id: 'language_detection', label: 'Language Detection', detail: '11-language script classifier', status: 'idle' },
  { id: 'content_extraction', label: 'Content Extraction', detail: 'Full accessible article text', status: 'idle' },
  { id: 'preprocessing', label: 'Preprocessing', detail: 'Unicode tokenization & claims', status: 'idle' },
  { id: 'ml_classification', label: 'AI Classification', detail: 'Likely Genuine / Misleading / Fake', status: 'idle' },
  { id: 'result_generation', label: 'Result Generation', detail: 'Report, evidence & PDF ready', status: 'idle' },
];

export const UrlPipelineTracker: React.FC<{ stages: UrlPipelineStage[] }> = ({
  stages,
}) => {
  const completedCount = stages.filter((s) => s.status === 'completed').length;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            8-Stage URL Extraction &amp; Classification Pipeline
          </h2>
          <p className="text-xs text-slate-500">
            Real-time stage progression from URL validation to multilingual result generation
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600">
          {completedCount}/{stages.length} stages completed
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
