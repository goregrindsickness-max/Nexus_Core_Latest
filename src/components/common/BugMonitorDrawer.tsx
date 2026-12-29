import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  X,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Server,
  Terminal,
  Trash2,
  Copy,
  Check,
  MousePointer,
  Activity,
  Globe,
  Layers,
  ChevronRight,
  ChevronDown,
  ShieldAlert,
  Sparkles,
  Search,
  FileCode,
  ArrowLeft,
  Wrench,
} from 'lucide-react';
import { bugMonitor, BugReport, BugStatus } from '../../services/bugMonitorService';
import { useModalStore } from '../../store/useModalStore';
import { isClientAdmin } from '../../utils/apiConfig';
import { runBase64StorageMigration, Base64MigrationProgress } from '../../supabase';
import { resolveObsidianWorkspaceTheme } from '../../utils/obsidianWorkspaceTheme';

interface BugMonitorDrawerProps {
  userProfile?: any;
  activeTab?: string;
  activeBand?: any;
  portalRole?: string;
  isOfflineMode?: boolean;
}

export const BugMonitorDrawer: React.FC<BugMonitorDrawerProps> = ({
  userProfile,
  activeTab,
  activeBand,
  portalRole,
  isOfflineMode,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const isStoreOpen = useModalStore((state) => state.isBugMonitorOpen);
  const openBugMonitor = useModalStore((state) => state.openBugMonitor);
  const closeBugMonitor = useModalStore((state) => state.closeBugMonitor);
  const activeOpen = isOpen || isStoreOpen;

  const [reports, setReports] = useState<BugReport[]>([]);
  const [selectedBugId, setSelectedBugId] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<
    'all' | 'non_ui_breaking' | 'silent_api' | 'console_error' | 'runtime_exception'
  >('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unresolved' | 'resolved'>('unresolved');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTabSubView, setActiveTabSubView] = useState<
    'overview' | 'breadcrumbs' | 'network' | 'environment'
  >('overview');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMigratingBase64, setIsMigratingBase64] = useState(false);
  const [base64Progress, setBase64Progress] = useState<Base64MigrationProgress | null>(null);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');

  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  const isOwner = useMemo(() => isClientAdmin(userProfile), [userProfile]);

  const workspaceTheme = useMemo(
    () =>
      resolveObsidianWorkspaceTheme(
        portalRole || userProfile?.account_type,
        userProfile?.active_workspace
      ),
    [portalRole, userProfile?.account_type, userProfile?.active_workspace]
  );

  const effectiveOfflineMode = useMemo(() => {
    if (typeof isOfflineMode === 'boolean') return isOfflineMode;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    return false;
  }, [isOfflineMode]);

  useEffect(() => {
    bugMonitor.setUserContext({
      userId: userProfile?.id || userProfile?.user_id,
      userEmail: userProfile?.email || undefined,
      routeOrTab: activeTab || 'feed',
      activeBandName: activeBand?.name || activeBand?.band_name,
      activeBandId: activeBand?.id,
      isOfflineMode: effectiveOfflineMode,
    });
  }, [userProfile, activeTab, activeBand, effectiveOfflineMode]);

  const refreshReports = useCallback(async () => {
    if (!isOwner || effectiveOfflineMode) {
      setReports(bugMonitor.getCachedReports());
      return;
    }
    setIsRefreshing(true);
    try {
      const live = await bugMonitor.fetchReports();
      setReports(live);
    } catch {
      setReports(bugMonitor.getCachedReports());
    } finally {
      setIsRefreshing(false);
    }
  }, [isOwner, effectiveOfflineMode]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    setIsToolsOpen(false);
    setConfirmClearAll(false);
    closeBugMonitor();
  }, [closeBugMonitor]);

  useEffect(() => {
    setReports(bugMonitor.getCachedReports());
    refreshReports();

    const handleBugReported = () => {
      refreshReports();
    };

    const handleOpenConsole = () => {
      setIsOpen(true);
      openBugMonitor();
      refreshReports();
    };

    window.addEventListener('nexus:bug-reported', handleBugReported);
    window.addEventListener('nexus:open-bug-monitor', handleOpenConsole);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'b') ||
        (e.metaKey && e.altKey && e.key.toLowerCase() === 'b')
      ) {
        e.preventDefault();
        if (activeOpen) {
          handleClose();
        } else {
          setIsOpen(true);
          openBugMonitor();
          refreshReports();
        }
      } else if (e.key === 'Escape' && activeOpen) {
        if (isToolsOpen) {
          setIsToolsOpen(false);
        } else if (confirmClearAll) {
          setConfirmClearAll(false);
        } else {
          handleClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('nexus:bug-reported', handleBugReported);
      window.removeEventListener('nexus:open-bug-monitor', handleOpenConsole);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [refreshReports, activeOpen, openBugMonitor, handleClose, isToolsOpen, confirmClearAll]);

  useEffect(() => {
    if (!isToolsOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setIsToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isToolsOpen]);

  const unresolvedCount = useMemo(
    () => reports.filter((r) => r.status !== 'resolved').length,
    [reports]
  );

  const nonUiBreakingCount = useMemo(
    () => reports.filter((r) => r.isNonUiBreaking && r.status !== 'resolved').length,
    [reports]
  );

  const resolvedCount = useMemo(
    () => reports.filter((r) => r.status === 'resolved').length,
    [reports]
  );

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (statusFilter === 'unresolved' && r.status === 'resolved') return false;
      if (statusFilter === 'resolved' && r.status !== 'resolved') return false;

      if (filterCategory === 'non_ui_breaking' && !r.isNonUiBreaking) return false;
      if (filterCategory === 'silent_api' && r.category !== 'silent_api') return false;
      if (filterCategory === 'console_error' && r.category !== 'console_error') return false;
      if (
        filterCategory === 'runtime_exception' &&
        r.category !== 'runtime_exception' &&
        r.category !== 'unhandled_promise'
      ) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const msg = (r.message || '').toLowerCase();
        const title = (r.title || '').toLowerCase();
        const ep = (r.endpoint || '').toLowerCase();
        if (!msg.includes(q) && !title.includes(q) && !ep.includes(q)) return false;
      }

      return true;
    });
  }, [reports, statusFilter, filterCategory, searchQuery]);

  const activeBug = useMemo(() => {
    return reports.find((r) => r.id === selectedBugId) || filteredReports[0] || null;
  }, [reports, selectedBugId, filteredReports]);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleUpdateStatus = async (id: string, status: BugStatus) => {
    await bugMonitor.updateBugStatus(id, status);
    setReports((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
  };

  const handleDelete = async (id: string) => {
    await bugMonitor.deleteBugReport(id);
    setReports((prev) => prev.filter((r) => r.id !== id));
    if (selectedBugId === id) {
      setSelectedBugId(null);
      setMobileView('list');
    }
  };

  const handleClearAll = async (mode: 'all' | 'resolved_only') => {
    await bugMonitor.clearReports(mode);
    setConfirmClearAll(false);
    setIsToolsOpen(false);
    if (mode === 'all') {
      setReports([]);
      setSelectedBugId(null);
      setMobileView('list');
    } else {
      setReports((prev) => prev.filter((r) => r.status !== 'resolved'));
    }
  };

  const handleResolveAll = async () => {
    const unresolved = reports.filter((r) => r.status !== 'resolved');
    for (const bug of unresolved) {
      await bugMonitor.updateBugStatus(bug.id, 'resolved');
    }
    setReports((prev) => prev.map((r) => ({ ...r, status: 'resolved' })));
  };

  const formatMassDiagnosticMarkdown = () => {
    const unresolved = reports.filter((r) => r.status !== 'resolved');
    if (unresolved.length === 0) return 'No unresolved bug reports found.';

    let summary = `### [MASS BUG DIAGNOSTICS BATCH REPORT] (${unresolved.length} Unresolved Issues)\n\n`;
    unresolved.forEach((bug, index) => {
      summary += `#### ${index + 1}. [${bug.category.toUpperCase()}] ${bug.title}\n`;
      summary += `- **Severity:** ${bug.severity} | **Occurrences:** ${bug.occurrences}\n`;
      summary += `- **Message:** \`${bug.message}\`\n`;
      if (bug.endpoint) {
        summary += `- **Endpoint:** ${bug.httpMethod || 'GET'} ${bug.endpoint} (${bug.httpStatus || 'N/A'})\n`;
      }
      if (bug.stack) {
        summary += `- **Stack snippet:** \`${bug.stack.split('\n')[0]}\`\n`;
      }
      summary += `\n`;
    });
    return summary;
  };

  const handleSimulateBug = (type: 'silent_api' | 'console_error' | 'promise_rejection') => {
    setIsToolsOpen(false);
    bugMonitor.simulateBug(type);
  };

  const handleRunBase64Migration = async () => {
    if (!isOwner || isMigratingBase64) return;
    setIsToolsOpen(false);
    setIsMigratingBase64(true);
    try {
      const result = await runBase64StorageMigration((prog) => {
        setBase64Progress(prog);
      });
      setBase64Progress(result);
    } finally {
      setIsMigratingBase64(false);
    }
  };

  const formatDiagnosticMarkdown = (bug: BugReport) => {
    return `### [AUTOMATED BUG REPORT] ${bug.title}
- **Category:** ${bug.category} (${bug.isNonUiBreaking ? 'Non-UI Breaking / Silent' : 'UI Fatal'})
- **Severity:** ${bug.severity}
- **Occurrences:** ${bug.occurrences}
- **First Seen:** ${bug.firstSeenAt}
- **Last Seen:** ${bug.lastSeenAt}
${bug.endpoint ? `- **Endpoint:** ${bug.httpMethod || 'GET'} ${bug.endpoint} (Status: ${bug.httpStatus || 'N/A'})` : ''}
${bug.routeOrTab ? `- **Active Tab/Portal:** ${bug.routeOrTab}` : ''}
${bug.activeBandName ? `- **Active Band:** ${bug.activeBandName}` : ''}
- **URL:** ${bug.url}
- **User:** ${bug.userEmail || 'Unknown'}

#### Error Message:
\`\`\`
${bug.message}
\`\`\`

${bug.httpResponseBody ? `#### Response Body:\n\`\`\`json\n${bug.httpResponseBody}\n\`\`\`\n` : ''}

${bug.stack ? `#### Stack Trace:\n\`\`\`\n${bug.stack}\n\`\`\`\n` : ''}

#### Preceding User Breadcrumbs (Last Actions):
${bug.breadcrumbs
  .slice(-15)
  .map((b, idx) => `${idx + 1}. [${new Date(b.timestamp).toLocaleTimeString()}] (${b.type}) ${b.message}`)
  .join('\n')}
`;
  };

  if (!activeOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[1000050] flex items-center justify-center p-0 md:p-6 bg-black/85 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Bug Diagnostics"
    >
      <div className="bg-[#070709] border-0 md:border md:border-zinc-800/80 rounded-none md:rounded-xl shadow-2xl w-full max-w-6xl h-[100dvh] md:h-[88vh] flex flex-col overflow-hidden text-zinc-100">
        {/* ROW 1: CLEAN HEADER — TITLE, QUIET METADATA, ONLY REFRESH + CLOSE */}
        <header className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-zinc-800/80 bg-[#0a0a0d] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
            >
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold tracking-tight text-zinc-100 truncate">
                Bug Diagnostics
              </h2>
              <p className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                {unresolvedCount} unresolved
                {nonUiBreakingCount > 0 ? ` · ${nonUiBreakingCount} silent` : ''}
                <span className="hidden sm:inline text-zinc-500">
                  {' '}
                  · Expected blackout &amp; oEmbed noise filtered · Ctrl+Shift+B
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={refreshReports}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/80 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              aria-label="Refresh reports"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleClose}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/80 rounded-lg transition-colors cursor-pointer"
              aria-label="Close Bug Diagnostics"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>
        </header>

        {/* ROW 2: DEDICATED, CLEARLY-LABELED ACTION BAR */}
        <div className="relative grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-between gap-2 px-4 sm:px-6 py-2.5 border-b border-zinc-800/80 bg-[#0d0d11] shrink-0">
          <div className="contents sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <button
              type="button"
              onClick={() => handleCopy(formatMassDiagnosticMarkdown(), 'mass-ai-report')}
              disabled={unresolvedCount === 0}
              className={`w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text} hover:brightness-110`}
            >
              {copiedKey === 'mass-ai-report' ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>Copied Summary</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>Copy Summary</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleResolveAll}
              disabled={unresolvedCount === 0}
              className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-[#0a0a0d] hover:bg-zinc-900 border border-zinc-800/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Resolve All</span>
            </button>

            {confirmClearAll ? (
              <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleClearAll('all')}
                  className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-200 bg-rose-950/60 hover:bg-rose-900/70 border border-rose-700/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Confirm Clear All</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 bg-[#0a0a0d] border border-zinc-800/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsToolsOpen(false);
                  setConfirmClearAll(true);
                }}
                disabled={reports.length === 0}
                className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-rose-300 bg-[#0a0a0d] hover:bg-rose-950/30 border border-zinc-800/80 hover:border-rose-800/50 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Clear Log</span>
              </button>
            )}
          </div>

          {/* TOOLS DROPDOWN FOR SECONDARY MAINTENANCE ACTIONS */}
          <div
            className={`relative w-full sm:w-auto ${confirmClearAll ? 'col-start-2 sm:col-start-auto' : ''}`}
            ref={toolsMenuRef}
          >
            <button
              type="button"
              onClick={() => {
                setConfirmClearAll(false);
                setIsToolsOpen((prev) => !prev);
              }}
              aria-expanded={isToolsOpen}
              aria-haspopup="menu"
              className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-300 bg-[#0a0a0d] hover:bg-zinc-900 border border-zinc-800/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span>Tools</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${
                  isToolsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isToolsOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-[min(18rem,calc(100vw-2rem))] rounded-xl bg-[#0e0e13] border border-zinc-800 shadow-2xl py-1.5 z-50"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleSimulateBug('silent_api')}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-zinc-900/90 transition-colors flex items-start gap-2.5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-medium text-zinc-100">Simulate Test Error</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Logs a sample API 500 error to verify background capture
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={resolvedCount === 0}
                  onClick={() => handleClearAll('resolved_only')}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-zinc-900/90 transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-medium text-zinc-100">
                      Clear Resolved Reports ({resolvedCount})
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Removes resolved items while keeping active issues
                    </div>
                  </div>
                </button>

                {isOwner && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isMigratingBase64}
                    onClick={handleRunBase64Migration}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-zinc-900/90 transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed border-t border-zinc-800/80 mt-1 pt-2.5"
                  >
                    <Layers className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-medium text-zinc-100">
                        {isMigratingBase64
                          ? 'Migrating Base64 Images...'
                          : 'Migrate Base64 Images'}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        Moves inline show &amp; chat images to cloud storage
                      </div>
                    </div>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* OPTIONAL BASE64 MIGRATION PROGRESS BANNER */}
        {isOwner && base64Progress && (
          <div className="px-4 sm:px-6 py-2.5 bg-[#0e0e13] border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs shrink-0">
            <span className="text-emerald-300 font-medium">{base64Progress.statusMessage}</span>
            <span className="text-zinc-400 font-mono tabular-nums">
              Shows: {base64Progress.showsMigrated}/{base64Progress.showsFound} · Chats:{' '}
              {base64Progress.chatsMigrated}/{base64Progress.chatsFound} · Uploads:{' '}
              {base64Progress.uniqueImagesUploaded}
              {base64Progress.errors > 0 ? ` · Errors: ${base64Progress.errors}` : ''}
            </span>
          </div>
        )}

        {/* FILTER & SEARCH STRIP */}
        <div className="bg-[#0a0a0d] border-b border-zinc-800/80 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 px-4 sm:px-6 py-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {(
                [
                  { id: 'all', label: `All (${reports.length})` },
                  {
                    id: 'non_ui_breaking',
                    label: `Silent (${reports.filter((r) => r.isNonUiBreaking).length})`,
                  },
                  {
                    id: 'silent_api',
                    label: `API (${reports.filter((r) => r.category === 'silent_api').length})`,
                  },
                  {
                    id: 'console_error',
                    label: `Console (${reports.filter((r) => r.category === 'console_error').length})`,
                  },
                  {
                    id: 'runtime_exception',
                    label: `Fatal (${
                      reports.filter(
                        (r) =>
                          r.category === 'runtime_exception' || r.category === 'unhandled_promise'
                      ).length
                    })`,
                  },
                ] as const
              ).map((tab) => {
                const isActive = filterCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterCategory(tab.id)}
                    className={`shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap border cursor-pointer ${
                      isActive
                        ? `${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`
                        : 'text-zinc-400 hover:text-zinc-200 bg-[#0d0d11] border-zinc-800/80'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  placeholder="Filter by message or endpoint..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={`w-full pl-8 pr-3 py-1.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none ${workspaceTheme.focusBorder}`}
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'unresolved' | 'resolved')
                }
                aria-label="Filter by status"
                className={`shrink-0 px-2.5 py-1.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg text-xs text-zinc-300 focus:outline-none ${workspaceTheme.focusBorder}`}
              >
                <option value="unresolved">Unresolved</option>
                <option value="all">All Statuses</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
          </div>
        </div>

        {/* MAIN WORKSPACE — MASTER-DETAIL */}
        <div className="flex-1 flex overflow-hidden relative bg-[#070709]">
          {/* REPORT LIST */}
          <div
            className={`w-full md:w-96 md:border-r border-zinc-800/80 flex flex-col bg-[#0a0a0d] shrink-0 ${
              mobileView === 'list' ? 'flex' : 'hidden md:flex'
            }`}
          >
            <div className="px-4 py-2.5 border-b border-zinc-800/60 text-xs text-zinc-400 flex items-center justify-between shrink-0">
              <span className="font-mono tabular-nums">
                {filteredReports.length} {filteredReports.length === 1 ? 'report' : 'reports'}
              </span>
              <span className="text-[11px] text-zinc-500">
                {statusFilter === 'unresolved'
                  ? 'Active issues'
                  : statusFilter === 'resolved'
                    ? 'Resolved'
                    : 'All items'}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/60">
              {filteredReports.length === 0 ? (
                <div className="p-8 text-center space-y-2.5">
                  <CheckCircle2 className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="text-xs font-medium text-zinc-300">No matching issues</p>
                  <p className="text-xs text-zinc-500 leading-relaxed max-w-xs mx-auto">
                    Real crashes, console errors, and unexpected API 5xx failures will appear here
                    automatically. Expected offline and oEmbed noise is filtered out.
                  </p>
                </div>
              ) : (
                filteredReports.map((bug) => {
                  const isSelected = activeBug?.id === bug.id;
                  const isResolved = bug.status === 'resolved';

                  return (
                    <button
                      type="button"
                      key={bug.id}
                      onClick={() => {
                        setSelectedBugId(bug.id);
                        setMobileView('detail');
                      }}
                      className={`w-full p-3.5 sm:p-4 cursor-pointer transition-colors text-left block ${
                        isSelected ? 'bg-[#121218]' : 'hover:bg-[#0e0e13]'
                      } ${isResolved ? 'opacity-55' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 font-mono min-w-0">
                          {bug.category === 'silent_api' ? (
                            <Server className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          ) : bug.category === 'console_error' ? (
                            <Terminal className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          )}
                          <span className="truncate uppercase">
                            {bug.category.replace(/_/g, ' ')}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {bug.occurrences > 1 && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 bg-zinc-900 text-zinc-300 rounded border border-zinc-800 tabular-nums">
                              ×{bug.occurrences}
                            </span>
                          )}
                          <span className="text-[10px] text-zinc-500 font-mono tabular-nums">
                            {new Date(bug.lastSeenAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>

                      <h3 className="text-xs sm:text-sm font-medium text-zinc-100 mt-1.5 line-clamp-2 leading-snug">
                        {bug.title}
                      </h3>

                      <div className="flex items-center gap-2 mt-2 text-[11px] text-zinc-500 font-mono flex-wrap">
                        <span className={bug.isNonUiBreaking ? 'text-amber-400' : 'text-rose-400'}>
                          {bug.isNonUiBreaking ? 'Silent' : 'UI Fatal'}
                        </span>
                        {bug.httpStatus && (
                          <>
                            <span>·</span>
                            <span className="text-zinc-400">HTTP {bug.httpStatus}</span>
                          </>
                        )}
                        {bug.status === 'resolved' && (
                          <>
                            <span>·</span>
                            <span className="text-emerald-400">Resolved</span>
                          </>
                        )}
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-600 ml-auto md:hidden" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* DETAIL INSPECTOR */}
          <div
            className={`flex-1 flex flex-col overflow-y-auto bg-[#070709] ${
              mobileView === 'detail' ? 'flex' : 'hidden md:flex'
            }`}
          >
            {activeBug ? (
              <div className="p-4 sm:p-6 space-y-5">
                {/* MOBILE BACK BAR */}
                <div className="flex md:hidden items-center justify-between pb-3 border-b border-zinc-800/80">
                  <button
                    type="button"
                    onClick={() => setMobileView('list')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white bg-[#0d0d11] border border-zinc-800/80 px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>All Reports ({filteredReports.length})</span>
                  </button>
                  <span className="text-[11px] font-mono text-zinc-500 uppercase">
                    {activeBug.category.replace(/_/g, ' ')}
                  </span>
                </div>

                {/* SELECTED BUG HEADER */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-zinc-800/80">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-mono text-zinc-500 flex-wrap tabular-nums">
                      <span>{new Date(activeBug.firstSeenAt).toLocaleTimeString()}</span>
                      <span>·</span>
                      <span className="text-zinc-300">Seen ×{activeBug.occurrences}</span>
                      <span>·</span>
                      <span className="uppercase">{activeBug.severity}</span>
                    </div>
                    <h1 className="text-sm sm:text-base font-semibold text-zinc-100 mt-1 break-words leading-snug">
                      {activeBug.title}
                    </h1>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleCopy(formatDiagnosticMarkdown(activeBug), 'ai-report')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
                    >
                      {copiedKey === 'ai-report' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === 'ai-report' ? 'Copied Report' : 'Copy Report'}</span>
                    </button>

                    {activeBug.status === 'resolved' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(activeBug.id, 'new')}
                        className="px-3 py-1.5 text-xs font-medium text-zinc-200 bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/80 rounded-lg transition-colors cursor-pointer"
                      >
                        Reopen
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(activeBug.id, 'resolved')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/80 rounded-lg transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Mark Resolved</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDelete(activeBug.id)}
                      className="p-1.5 text-zinc-500 hover:text-rose-400 bg-[#0d0d11] border border-zinc-800/80 rounded-lg transition-colors cursor-pointer"
                      aria-label="Delete report"
                      title="Delete report"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* DETAIL SUB-TABS */}
                <div className="flex items-center gap-5 border-b border-zinc-800/80 text-xs overflow-x-auto no-scrollbar whitespace-nowrap shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTabSubView('overview')}
                    className={`pb-2.5 font-medium transition-colors border-b-2 -mb-px inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      activeTabSubView === 'overview'
                        ? `${workspaceTheme.text} border-current`
                        : 'text-zinc-400 hover:text-zinc-200 border-transparent'
                    }`}
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>Overview &amp; Stack</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTabSubView('breadcrumbs')}
                    className={`pb-2.5 font-medium transition-colors border-b-2 -mb-px inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      activeTabSubView === 'breadcrumbs'
                        ? `${workspaceTheme.text} border-current`
                        : 'text-zinc-400 hover:text-zinc-200 border-transparent'
                    }`}
                  >
                    <MousePointer className="w-3.5 h-3.5" />
                    <span>Breadcrumbs ({activeBug.breadcrumbs.length})</span>
                  </button>
                  {activeBug.endpoint && (
                    <button
                      type="button"
                      onClick={() => setActiveTabSubView('network')}
                      className={`pb-2.5 font-medium transition-colors border-b-2 -mb-px inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                        activeTabSubView === 'network'
                          ? `${workspaceTheme.text} border-current`
                          : 'text-zinc-400 hover:text-zinc-200 border-transparent'
                      }`}
                    >
                      <Server className="w-3.5 h-3.5" />
                      <span>Network Payload</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTabSubView('environment')}
                    className={`pb-2.5 font-medium transition-colors border-b-2 -mb-px inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      activeTabSubView === 'environment'
                        ? `${workspaceTheme.text} border-current`
                        : 'text-zinc-400 hover:text-zinc-200 border-transparent'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Environment</span>
                  </button>
                </div>

                {/* OVERVIEW & STACK */}
                {activeTabSubView === 'overview' && (
                  <div className="space-y-4">
                    <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                      <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                        <span className="font-mono text-zinc-500 uppercase tracking-wider text-[11px]">
                          Error Message
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(activeBug.message, 'msg')}
                          className="text-[11px] text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-zinc-800 cursor-pointer"
                        >
                          {copiedKey === 'msg' ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedKey === 'msg' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="text-xs sm:text-sm font-mono text-rose-300 whitespace-pre-wrap leading-relaxed select-text break-words">
                        {activeBug.message}
                      </div>
                    </div>

                    {activeBug.stack ? (
                      <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                        <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                          <span className="font-mono text-zinc-500 uppercase tracking-wider text-[11px]">
                            Stack Trace
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(activeBug.stack || '', 'stack')}
                            className="text-[11px] text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-zinc-800 cursor-pointer"
                          >
                            {copiedKey === 'stack' ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedKey === 'stack' ? 'Copied' : 'Copy Stack'}</span>
                          </button>
                        </div>
                        <pre className="text-[11px] sm:text-xs font-mono text-zinc-300 max-h-72 overflow-x-auto whitespace-pre leading-relaxed select-text p-3 bg-[#070709] rounded border border-zinc-800/80">
                          {activeBug.stack}
                        </pre>
                      </div>
                    ) : (
                      <div className="p-4 text-xs text-zinc-500 bg-[#0d0d11] rounded-lg border border-zinc-800/60">
                        No JavaScript stack trace captured for this event.
                      </div>
                    )}
                  </div>
                )}

                {/* BREADCRUMBS */}
                {activeTabSubView === 'breadcrumbs' && (
                  <div className="space-y-3">
                    <div className="text-xs text-zinc-400 flex items-center justify-between flex-wrap gap-2">
                      <span>Recent actions leading up to this event:</span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(JSON.stringify(activeBug.breadcrumbs, null, 2), 'bc-json')
                        }
                        className="text-[11px] text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-zinc-800 cursor-pointer"
                      >
                        {copiedKey === 'bc-json' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>Copy JSON</span>
                      </button>
                    </div>

                    <div className="border border-zinc-800/80 rounded-lg divide-y divide-zinc-800/60 bg-[#0d0d11] overflow-hidden">
                      {activeBug.breadcrumbs.length === 0 ? (
                        <div className="p-4 text-xs text-zinc-500">No breadcrumbs recorded.</div>
                      ) : (
                        activeBug.breadcrumbs.map((bc, idx) => (
                          <div
                            key={bc.id || idx}
                            className="p-3 text-xs flex items-start gap-3 hover:bg-[#121218] transition-colors"
                          >
                            <span className="font-mono text-zinc-600 text-[11px] w-5 shrink-0 tabular-nums pt-0.5">
                              {idx + 1}.
                            </span>
                            <div className="shrink-0 mt-0.5">
                              {bc.type === 'click' ? (
                                <MousePointer className="w-3.5 h-3.5 text-emerald-400" />
                              ) : bc.type === 'network' ? (
                                <Server className="w-3.5 h-3.5 text-sky-400" />
                              ) : bc.type === 'console' ? (
                                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                              ) : (
                                <Activity className="w-3.5 h-3.5 text-purple-400" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                                  {bc.category || bc.type}
                                </span>
                                <span className="text-zinc-600">·</span>
                                <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                                  {new Date(bc.timestamp).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    second: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-zinc-200 font-mono text-xs mt-0.5 break-words leading-relaxed">
                                {bc.message}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* NETWORK PAYLOAD */}
                {activeTabSubView === 'network' && activeBug.endpoint && (
                  <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-lg space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono">
                      <div>
                        <span className="text-zinc-500 block uppercase text-[10px]">Method</span>
                        <span className="text-zinc-200 font-semibold">
                          {activeBug.httpMethod || 'GET'}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block uppercase text-[10px]">
                          HTTP Status
                        </span>
                        <span
                          className={`font-semibold ${
                            activeBug.httpStatus && activeBug.httpStatus >= 500
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {activeBug.httpStatus || 'Failed'}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-zinc-500 block uppercase text-[10px]">Endpoint</span>
                        <span className="text-zinc-200 break-all">{activeBug.endpoint}</span>
                      </div>
                    </div>

                    {activeBug.httpResponseBody && (
                      <div className="pt-3 border-t border-zinc-800/80">
                        <span className="text-zinc-500 block uppercase text-[10px] font-mono mb-1.5">
                          Response Body Preview
                        </span>
                        <pre className="text-xs font-mono text-zinc-300 p-3 bg-[#070709] rounded border border-zinc-800/80 max-h-60 overflow-y-auto whitespace-pre-wrap select-text break-words">
                          {activeBug.httpResponseBody}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {/* ENVIRONMENT */}
                {activeTabSubView === 'environment' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                    <div className="p-3.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                      <span className="text-zinc-500 block uppercase text-[10px] mb-1">
                        Active Route / Tab
                      </span>
                      <span className="text-zinc-200">{activeBug.routeOrTab || 'Unknown'}</span>
                    </div>
                    <div className="p-3.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                      <span className="text-zinc-500 block uppercase text-[10px] mb-1">
                        Active Band
                      </span>
                      <span className="text-zinc-200">{activeBug.activeBandName || 'None'}</span>
                    </div>
                    <div className="p-3.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                      <span className="text-zinc-500 block uppercase text-[10px] mb-1">
                        Viewport &amp; Network
                      </span>
                      <span className="text-zinc-200 tabular-nums">
                        {activeBug.viewport?.width || 0}×{activeBug.viewport?.height || 0} ·{' '}
                        {activeBug.online ? 'Online' : 'Offline'}
                      </span>
                    </div>
                    <div className="p-3.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                      <span className="text-zinc-500 block uppercase text-[10px] mb-1">User</span>
                      <span className="text-zinc-200 break-all">
                        {activeBug.userEmail || 'Anonymous'}
                      </span>
                    </div>
                    <div className="sm:col-span-2 p-3.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                      <span className="text-zinc-500 block uppercase text-[10px] mb-1">
                        Page URL
                      </span>
                      <span className="text-zinc-300 break-all">{activeBug.url}</span>
                    </div>
                    <div className="sm:col-span-2 p-3.5 bg-[#0d0d11] border border-zinc-800/80 rounded-lg">
                      <span className="text-zinc-500 block uppercase text-[10px] mb-1">
                        User Agent
                      </span>
                      <span className="text-zinc-400 break-all">{activeBug.userAgent}</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-zinc-500 space-y-2">
                <ShieldAlert className="w-8 h-8 text-zinc-700" />
                <p className="text-sm font-medium text-zinc-300">Select a report to inspect</p>
                <p className="text-xs text-zinc-500 max-w-sm">
                  Stack traces, preceding breadcrumbs, and network payloads appear here when an
                  issue is selected.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
