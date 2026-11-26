import React, { useState } from 'react';
import {
  LayoutDashboard,
  Link2,
  Video,
  Image as ImageIcon,
  MonitorPlay,
  FileText,
  BarChart3,
  Network,
  Gauge,
  FileSpreadsheet,
  Menu,
  X,
  Server,
} from 'lucide-react';
import { FastApiConnectionState, PageId } from '../../types/analysis';

interface NavItem {
  id: PageId;
  label: string;
  group: 'Overview' | 'Multimodal Analyzers' | 'Statistics & Evaluation';
  icon: React.FC<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview', icon: LayoutDashboard },
  { id: 'url-analyzer', label: 'URL Analyzer', group: 'Multimodal Analyzers', icon: Link2 },
  { id: 'video-analyzer', label: 'Video Analyzer', group: 'Multimodal Analyzers', icon: Video },
  { id: 'image-analyzer', label: 'Screenshot / Image', group: 'Multimodal Analyzers', icon: ImageIcon },
  { id: 'screen-recording-analyzer', label: 'Screen Recording', group: 'Multimodal Analyzers', icon: MonitorPlay },
  { id: 'text-analyzer', label: 'Text Analyzer', group: 'Multimodal Analyzers', icon: FileText },
  { id: 'statistical-analysis', label: 'Statistical Analysis', group: 'Statistics & Evaluation', icon: BarChart3 },
  { id: 'pattern-analysis', label: 'Pattern Analysis', group: 'Statistics & Evaluation', icon: Network },
  { id: 'model-performance', label: 'Model Performance', group: 'Statistics & Evaluation', icon: Gauge },
  { id: 'reports', label: 'Reports & History', group: 'Statistics & Evaluation', icon: FileSpreadsheet },
];

import {
  Database,
  LogIn,
  LogOut,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { DatasetScope } from '../../types/analysis';
import type { RecordStorageMode } from '../../services/recordsApi';

interface SidebarLayoutProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  connection: FastApiConnectionState;
  onOpenFastApiModal: () => void;
  datasetScope: DatasetScope;
  onChangeDatasetScope: (scope: DatasetScope) => void;
  liveCount: number;
  sampleCount: number;
  user: User | null;
  authLoading: boolean;
  firestoreSyncing: boolean;
  firestoreError: string | null;
  storageMode?: RecordStorageMode;
  onDismissFirestoreError: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  children: React.ReactNode;
}

export const SidebarLayout: React.FC<SidebarLayoutProps> = ({
  activePage,
  onSelectPage,
  connection,
  onOpenFastApiModal,
  datasetScope,
  onChangeDatasetScope,
  liveCount,
  sampleCount,
  user,
  authLoading,
  firestoreSyncing,
  firestoreError,
  storageMode = 'none',
  onDismissFirestoreError,
  onSignIn,
  onSignOut,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];
  const groups: NavItem['group'][] = [
    'Overview',
    'Multimodal Analyzers',
    'Statistics & Evaluation',
  ];

  const handleNavClick = (id: PageId) => {
    onSelectPage(id);
    setMobileMenuOpen(false);
  };

  const renderNavLinks = () => (
    <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
      {groups.map((group) => (
        <div key={group}>
          <p className="px-3 mb-2 text-[11px] font-semibold tracking-wider text-slate-400">
            {group}
          </p>
          <div className="space-y-1">
            {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
              const Icon = item.icon;
              const isActive = item.id === activePage;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors text-left whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-cyan-200' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  const backendLabel = connection.connected
    ? connection.backendMode === 'express_gemini'
      ? 'Express + Gemini API Connected'
      : 'FastAPI Backend Active'
    : 'Backend Disconnected';

  return (
    <div className="min-h-screen flex bg-slate-100 text-slate-900">
      {/* Desktop Dark Navy Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#081122] border-r border-slate-800 text-white z-30">
        <div className="px-5 py-5 border-b border-slate-800/90">
          <div className="text-sm font-bold tracking-tight text-white leading-snug">
            Multimodal Misinformation Lab
          </div>
          <div className="text-xs text-cyan-400 mt-1">
            Data Science &amp; ML Workbench
          </div>
        </div>

        {renderNavLinks()}

        <div className="p-4 border-t border-slate-800/90 text-xs text-slate-400 space-y-1">
          <div className="font-medium text-slate-200">{backendLabel}</div>
          <div className="truncate font-mono text-[11px] text-slate-400">
            {connection.baseUrl ? connection.baseUrl : '/api (Relative Express)'}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-[#081122] text-white flex flex-col h-full z-50">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold">Multimodal Misinformation Lab</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavLinks()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-slate-500 truncate">
                {currentNav.group} / {currentNav.label}
              </div>
            </div>
          </div>

          <div className="hidden md:block text-xs text-slate-500 truncate">
            {connection.connected
              ? connection.backendMode === 'express_gemini'
                ? 'Express /api + Gemini Runtime Connected'
                : 'External FastAPI Inference Connected'
              : 'Sample Dataset Mode (Awaiting Backend Connection)'}
          </div>

          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenFastApiModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#0B162C] hover:bg-blue-900 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Server className="w-3.5 h-3.5 text-cyan-400" />
              Backend Config
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1380px] w-full mx-auto space-y-5">
          {/* Dataset Scope & Firestore Persistence Controls */}
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <Database className="w-3.5 h-3.5 text-blue-600" />
                Dataset Scope:
              </span>
              <div className="flex items-center p-0.5 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'all', label: `All Records (${liveCount + sampleCount})` },
                    { id: 'live', label: `Live Analyzed Only (${liveCount})` },
                    { id: 'sample', label: `Sample Demo Only (${sampleCount})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeDatasetScope(item.id)}
                    className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      datasetScope === item.id
                        ? 'bg-[#0B162C] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {firestoreSyncing && (
                <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Syncing Storage...
                </span>
              )}

              {authLoading ? (
                <span className="text-slate-500 inline-flex items-center gap-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Checking auth...
                </span>
              ) : user ? (
                <div className="flex items-center gap-2">
                  <span
                    className={`font-medium ${
                      storageMode === 'local_fallback'
                        ? 'text-amber-700'
                        : storageMode === 'firestore'
                        ? 'text-emerald-700'
                        : 'text-slate-700'
                    }`}
                  >
                    {storageMode === 'local_fallback'
                      ? `Local UID Fallback — Not in Firestore (${user.displayName || user.email || 'Signed In'})`
                      : storageMode === 'firestore'
                      ? `Firestore Synced (${user.displayName || user.email || 'Signed In'})`
                      : `Signed In (${user.displayName || user.email || 'User'})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    Sign Out
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void onSignIn()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-colors cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign In with Google (Firestore Persistence)
                </button>
              )}
            </div>
          </div>

          {firestoreError && (
            <div className="flex items-start justify-between gap-3 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{firestoreError}</span>
              </div>
              <button
                type="button"
                onClick={onDismissFirestoreError}
                className="text-red-700 font-semibold hover:underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
};
