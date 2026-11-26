import React, { useState } from 'react';
import { SAMPLE_MODEL_BENCHMARKS } from '../data/sampleDataset';
import { GroupedBarChart } from '../components/charts/InteractiveCharts';

export const ModelPerformancePage: React.FC = () => {
  const [selectedModelId, setSelectedModelId] = useState(
    SAMPLE_MODEL_BENCHMARKS[3].id
  );
  const [normalizeMatrix, setNormalizeMatrix] = useState(false);

  const selectedModel =
    SAMPLE_MODEL_BENCHMARKS.find((m) => m.id === selectedModelId) ||
    SAMPLE_MODEL_BENCHMARKS[0];

  const cm = selectedModel.confusionMatrix;
  const totalValidationSamples =
    cm.truePositive + cm.falsePositive + cm.falseNegative + cm.trueNegative;

  const formatCell = (val: number) =>
    normalizeMatrix
      ? `${((val / totalValidationSamples) * 100).toFixed(1)}%`
      : String(val);

  const comparisonData = SAMPLE_MODEL_BENCHMARKS.map((m) => ({
    label: m.modelName,
    primary: m.accuracy,
    secondary: m.f1Score,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Model Performance &amp; Validation Benchmarks
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Clearly labelled sample validation-split metrics (n = {totalValidationSamples} held-out records) prepared to sync with Python FastAPI <code className="font-mono text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">/api/v1/models/metrics</code>.
          </p>
        </div>

        <select
          value={selectedModelId}
          onChange={(e) => setSelectedModelId(e.target.value)}
          className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-md bg-white text-slate-900"
          aria-label="Select Model Benchmark"
        >
          {SAMPLE_MODEL_BENCHMARKS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.modelName}
            </option>
          ))}
        </select>
      </div>

      {/* Primary Evaluation KPIs */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Accuracy (Sample)', value: `${selectedModel.accuracy.toFixed(1)}%` },
          { label: 'Precision (Sample)', value: `${selectedModel.precision.toFixed(1)}%` },
          { label: 'Recall (Sample)', value: `${selectedModel.recall.toFixed(1)}%` },
          { label: 'F1-Score (Sample)', value: `${selectedModel.f1Score.toFixed(1)}%` },
          { label: 'ROC-AUC (Sample)', value: `${selectedModel.rocAuc.toFixed(1)}%` },
          { label: 'Mean Latency', value: `${selectedModel.inferenceLatencyMs} ms` },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white border border-slate-200 rounded-lg p-4"
          >
            <span className="text-xs text-slate-500 block mb-1">{kpi.label}</span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
              {kpi.value}
            </span>
          </div>
        ))}
      </section>

      {/* Confusion Matrix + Model Comparison Chart */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Confusion Matrix — {selectedModel.modelName}
              </h2>
              <p className="text-xs text-slate-500">
                Sample validation split (N = {totalValidationSamples}) · Modality: {selectedModel.modality}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNormalizeMatrix((prev) => !prev)}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
            >
              {normalizeMatrix ? 'Show Raw Counts' : 'Show Normalized %'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs items-center">
            <div />
            <div className="text-center font-semibold text-slate-700 py-1">
              Predicted: Fake Pattern
            </div>
            <div className="text-center font-semibold text-slate-700 py-1">
              Predicted: Genuine Pattern
            </div>

            <div className="font-semibold text-slate-700 pr-2 text-right">
              Actual: Fake Pattern
            </div>
            <div className="p-4 rounded-md bg-blue-50 border border-blue-200 text-center">
              <div className="text-[11px] font-semibold text-blue-700">
                True Positive (TP)
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-blue-950 mt-1">
                {formatCell(cm.truePositive)}
              </div>
            </div>
            <div className="p-4 rounded-md bg-amber-50 border border-amber-200 text-center">
              <div className="text-[11px] font-semibold text-amber-800">
                False Negative (FN)
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-950 mt-1">
                {formatCell(cm.falseNegative)}
              </div>
            </div>

            <div className="font-semibold text-slate-700 pr-2 text-right">
              Actual: Genuine Pattern
            </div>
            <div className="p-4 rounded-md bg-red-50 border border-red-200 text-center">
              <div className="text-[11px] font-semibold text-red-700">
                False Positive (FP)
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-red-950 mt-1">
                {formatCell(cm.falsePositive)}
              </div>
            </div>
            <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 text-center">
              <div className="text-[11px] font-semibold text-emerald-700">
                True Negative (TN)
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-950 mt-1">
                {formatCell(cm.trueNegative)}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Model Architecture Comparison
            </h2>
            <p className="text-xs text-slate-500">
              Accuracy vs. F1-Score across baseline, sequential, transformer, and multimodal fusion models
            </p>
          </div>
          <GroupedBarChart
            data={comparisonData}
            primaryLabel="Accuracy (%)"
            secondaryLabel="F1-Score (%)"
            primaryColor="#2563EB"
            secondaryColor="#06B6D4"
            unit="%"
          />
        </div>
      </section>

      {/* Full Comparison Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Quantitative Model Benchmark Matrix (Sample Reference Metrics)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Model Architecture</th>
                <th className="py-2.5 px-4 font-semibold">Input Modality</th>
                <th className="py-2.5 px-4 font-semibold text-right">Accuracy</th>
                <th className="py-2.5 px-4 font-semibold text-right">Precision</th>
                <th className="py-2.5 px-4 font-semibold text-right">Recall</th>
                <th className="py-2.5 px-4 font-semibold text-right">F1-Score</th>
                <th className="py-2.5 px-4 font-semibold text-right">ROC-AUC</th>
                <th className="py-2.5 px-4 font-semibold text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {SAMPLE_MODEL_BENCHMARKS.map((m) => {
                const isSelected = m.id === selectedModelId;
                return (
                  <tr
                    key={m.id}
                    onClick={() => setSelectedModelId(m.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {m.modelName}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{m.modality}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {m.accuracy.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {m.precision.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {m.recall.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-blue-700">
                      {m.f1Score.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {m.rocAuc.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                      {m.inferenceLatencyMs} ms
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
