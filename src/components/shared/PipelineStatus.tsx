import React from 'react';
import { CheckCircle2, Circle, Loader2, AlertTriangle } from 'lucide-react';

export interface PipelineStep {
  id: string;
  label: string;
  detail: string;
  status: 'idle' | 'processing' | 'completed' | 'warning';
}

export const PipelineStatus: React.FC<{
  title?: string;
  steps: PipelineStep[];
}> = ({ title = 'Extraction & Processing Pipeline', steps }) => {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {steps.filter((s) => s.status === 'completed').length}/{steps.length} stages
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {steps.map((step, idx) => {
          const isDone = step.status === 'completed';
          const isProc = step.status === 'processing';
          const isWarn = step.status === 'warning';
          return (
            <div
              key={step.id}
              className={`p-3 rounded-md border text-xs transition-colors ${
                isDone
                  ? 'border-blue-200 bg-blue-50/40'
                  : isProc
                  ? 'border-cyan-300 bg-cyan-50/50'
                  : isWarn
                  ? 'border-amber-300 bg-amber-50/60'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="flex items-center gap-2 mb-1">
                {isDone && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
                {isProc && <Loader2 className="w-4 h-4 text-cyan-600 animate-spin shrink-0" />}
                {isWarn && <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />}
                {step.status === 'idle' && (
                  <Circle className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className="font-semibold text-slate-900 truncate">
                  {idx + 1}. {step.label}
                </span>
              </div>
              <p className="text-slate-600 leading-relaxed pl-6">{step.detail}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
