import React, { useState } from 'react';
import { X, Server, CheckCircle2, AlertTriangle, Copy, Check } from 'lucide-react';
import { FastApiConnectionState } from '../../types/analysis';
import { FASTAPI_ENDPOINTS_SPEC } from '../../services/fastApiClient';

interface FastApiModalProps {
  isOpen: boolean;
  onClose: () => void;
  connection: FastApiConnectionState;
  onTestConnection: (url: string) => Promise<void>;
  testing: boolean;
}

const FASTAPI_SNIPPET = `# Full implementation included in /backend/main.py
# Start locally with:
#   pip install -r backend/requirements.txt
#   uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload

from fastapi import FastAPI
from backend.preprocessing import preprocess_unicode_text
from backend.model_interface import GeminiClassifierAdapter, LocalTransformerAdapter

# Active classifier: GeminiClassifierAdapter (instruction-tuned zero-shot via GEMINI_API_KEY)
# Prepared slot: LocalTransformerAdapter (awaiting fine-tuned IndicBERT / XLM-RoBERTa weights)`;

export const FastApiModal: React.FC<FastApiModalProps> = ({
  isOpen,
  onClose,
  connection,
  onTestConnection,
  testing,
}) => {
  const [urlInput, setUrlInput] = useState(connection.baseUrl);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(FASTAPI_SNIPPET);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
      <div className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="bg-[#0B162C] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Server className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-semibold">
                Express + Gemini / Optional Python FastAPI Backend
              </h2>
              <p className="text-xs text-slate-300">
                Built-in Express + Gemini API active on /api · Optional Python FastAPI server included in /backend/main.py
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700">
                Backend API Base URL (Leave blank for built-in Express + Gemini /api routes)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setUrlInput('');
                    void onTestConnection('');
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 cursor-pointer"
                >
                  Use Built-in /api
                </button>
                <button
                  type="button"
                  onClick={() => setUrlInput('http://localhost:8000')}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  External FastAPI Preset
                </button>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Built-in relative /api (or optional http://localhost:8000)"
                className="flex-1 px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => onTestConnection(urlInput)}
                disabled={testing}
                className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {testing ? 'Checking /api/health...' : 'Test Connection'}
              </button>
            </div>
            <div
              className={`flex items-center gap-2 p-3 rounded-md border text-xs ${
                connection.connected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {connection.connected ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <span>{connection.statusMessage}</span>
            </div>

            {connection.backendMode === 'express_gemini' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                  <span className="text-slate-500 block">Express /api Server</span>
                  <span className="font-semibold text-slate-900">
                    {connection.connected ? 'Online (Port 3000)' : 'Offline'}
                  </span>
                </div>
                <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                  <span className="text-slate-500 block">Gemini API</span>
                  <span
                    className={`font-semibold ${
                      connection.geminiConnected
                        ? 'text-emerald-700'
                        : connection.geminiConfigured
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }`}
                  >
                    {connection.geminiConnected
                      ? `Connected (${connection.geminiModel || 'gemini-3.1-flash-lite'})`
                      : connection.geminiConfigured
                      ? 'Configured (Probe Failed)'
                      : 'GEMINI_API_KEY Unset'}
                  </span>
                </div>
                <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                  <span className="text-slate-500 block">Firebase Firestore</span>
                  <span
                    className={`font-semibold ${
                      connection.firestoreReachable ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {connection.firestoreReachable
                      ? 'Configured & Reachable'
                      : connection.firestoreConfigured
                      ? 'Configured (Unreachable)'
                      : 'Not Configured'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-800 mb-2">
              Expected Multilingual FastAPI Endpoint Contracts
            </h3>
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Method</th>
                    <th className="py-2 px-3 font-semibold">Path</th>
                    <th className="py-2 px-3 font-semibold">Multilingual Backend Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {FASTAPI_ENDPOINTS_SPEC.map((ep) => (
                    <tr key={ep.path} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono font-semibold text-blue-700">
                        {ep.method}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-900">{ep.path}</td>
                      <td className="py-2 px-3 text-slate-600">{ep.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Python FastAPI Multilingual Starter (app/main.py)
              </h3>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Snippet'}
              </button>
            </div>
            <pre className="p-3.5 rounded-md bg-[#0B162C] text-cyan-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {FASTAPI_SNIPPET}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
