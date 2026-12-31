import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Shield,
  X,
  Plus,
  RefreshCw,
  Trash2,
  Search,
  Copy,
  Check,
  AlertTriangle,
  RotateCcw,
  Ban,
  Clock,
  CheckCircle2,
  Wrench,
} from 'lucide-react';
import { OwnerAdminToolsPanel } from '../../admin/OwnerAdminToolsPanel';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';
import {
  AdminBlacklistRecord,
  AdminModerationReport,
  BAN_DURATION_OPTIONS,
  BLACKLIST_TYPE_OPTIONS,
  BanDurationKey,
  BlacklistEntityType,
  ModerationActionKey,
  ModerationSyncSource,
  createAdminBlacklistEntry,
  fetchAdminModerationState,
  isRecordExpired,
  removeAdminBlacklistEntry,
  resolveAdminModerationReport,
  saveLocalModerationSnapshot,
} from '../../../services/adminModerationService';

export interface AdminConsoleModalProps {
  isOpen: boolean;
  onClose: () => void;
  blacklistRecords: any[];
  setBlacklistRecords: React.Dispatch<React.SetStateAction<any[]>>;
  newBlacklistType: string;
  setNewBlacklistType: (val: string) => void;
  newBlacklistValue: string;
  setNewBlacklistValue: (val: string) => void;
  isBlacklistLoading: boolean;
  setIsBlacklistLoading: (val: boolean) => void;
  reports: any[];
  setReports: React.Dispatch<React.SetStateAction<any[]>>;
  triggerNotification?: (msg: string) => void;
  supabase?: any;
  userProfile?: any;
  portalRole?: string;
}

type ConsoleTab = 'blacklist' | 'reports' | 'tools';
type ReportFilter = 'pending' | 'resolved' | 'all';

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDurationMeta(record: AdminBlacklistRecord): string {
  if (record.expires_at) {
    if (isRecordExpired(record)) return 'Expired';
    return `Expires ${formatShortDate(record.expires_at)}`;
  }
  if (record.duration === '14d') return '14-day ban';
  if (record.duration === '30d') return '30-day ban';
  return 'Permanent';
}

function syncSourceLabel(source: ModerationSyncSource): string {
  if (source === 'server-supabase') return 'Synced with database';
  if (source === 'server-local') return 'Saved to server';
  return 'Offline local mode';
}

export const AdminConsoleModal: React.FC<AdminConsoleModalProps> = ({
  isOpen,
  onClose,
  blacklistRecords,
  setBlacklistRecords,
  newBlacklistType,
  setNewBlacklistType,
  newBlacklistValue,
  setNewBlacklistValue,
  isBlacklistLoading,
  setIsBlacklistLoading,
  reports,
  setReports,
  triggerNotification,
  supabase,
  userProfile,
  portalRole,
}) => {
  const theme = useMemo(
    () => resolveObsidianWorkspaceTheme(portalRole, userProfile?.active_workspace),
    [portalRole, userProfile?.active_workspace]
  );

  const isOfflineDevMode = Boolean(userProfile?.offline_dev_mode || userProfile?.offline_read_only);
  const adminEmail = String(userProfile?.email || 'Verified Admin');

  const [activeTab, setActiveTab] = useState<ConsoleTab>('blacklist');
  const [syncSource, setSyncSource] = useState<ModerationSyncSource>(
    isOfflineDevMode ? 'offline-local' : 'server-local'
  );
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [newBlacklistDuration, setNewBlacklistDuration] = useState<BanDurationKey>('permanent');
  const [newBlacklistReason, setNewBlacklistReason] = useState('');

  const [blacklistSearch, setBlacklistSearch] = useState('');
  const [blacklistTypeFilter, setBlacklistTypeFilter] = useState<string>('all');
  const [confirmUnbanId, setConfirmUnbanId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [reportFilter, setReportFilter] = useState<ReportFilter>('pending');
  const [reportSearch, setReportSearch] = useState('');
  const [reportNotesById, setReportNotesById] = useState<Record<string, string>>({});
  const [blacklistOnBanById, setBlacklistOnBanById] = useState<Record<string, boolean>>({});
  const [busyReportId, setBusyReportId] = useState<string | null>(null);

  const [showManualReportForm, setShowManualReportForm] = useState(false);
  const [manualReportTarget, setManualReportTarget] = useState('');
  const [manualReportReason, setManualReportReason] = useState('');

  const typedBlacklist = blacklistRecords as AdminBlacklistRecord[];
  const typedReports = reports as AdminModerationReport[];

  const activeTypeOption = useMemo(
    () =>
      BLACKLIST_TYPE_OPTIONS.find((opt) => opt.value === newBlacklistType) ||
      BLACKLIST_TYPE_OPTIONS[0],
    [newBlacklistType]
  );

  const refreshModerationData = useCallback(async () => {
    setIsBlacklistLoading(true);
    setFormError(null);
    try {
      const result = await fetchAdminModerationState({
        offlineReadOnly: isOfflineDevMode,
        existingBlacklist: typedBlacklist,
        existingReports: typedReports,
      });
      setBlacklistRecords(result.blacklist);
      setReports(result.reports);
      setSyncSource(result.source);
      setSyncNotice(result.notice || null);
    } catch {
      setSyncNotice('Unable to reach server — showing local moderation registry.');
    } finally {
      setIsBlacklistLoading(false);
    }
  }, [
    isOfflineDevMode,
    setBlacklistRecords,
    setIsBlacklistLoading,
    setReports,
    typedBlacklist,
    typedReports,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      setIsBlacklistLoading(true);
      try {
        const result = await fetchAdminModerationState({
          offlineReadOnly: isOfflineDevMode,
          existingBlacklist: typedBlacklist,
          existingReports: typedReports,
        });
        if (cancelled) return;
        setBlacklistRecords(result.blacklist);
        setReports(result.reports);
        setSyncSource(result.source);
        setSyncNotice(result.notice || null);
      } finally {
        if (!cancelled) setIsBlacklistLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isOfflineDevMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleAddRestriction = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!newBlacklistValue.trim()) {
      setFormError('Enter an email, handle, or entity name to restrict.');
      return;
    }

    setIsBlacklistLoading(true);
    try {
      const result = await createAdminBlacklistEntry({
        type: (newBlacklistType as BlacklistEntityType) || 'email',
        value: newBlacklistValue,
        reason: newBlacklistReason,
        duration: newBlacklistDuration,
        actorEmail: adminEmail,
        offlineReadOnly: isOfflineDevMode,
        currentRecords: typedBlacklist,
      });

      if (result.error) {
        setFormError(result.error);
        return;
      }

      setBlacklistRecords(result.records);
      setSyncSource(result.source);
      setNewBlacklistValue('');
      setNewBlacklistReason('');
      setNewBlacklistDuration('permanent');
      triggerNotification?.(
        result.source === 'offline-local'
          ? `Restricted ${result.record?.value} (saved locally in offline mode).`
          : `Restriction enforced for ${result.record?.value}.`
      );
    } finally {
      setIsBlacklistLoading(false);
    }
  };

  const handleConfirmUnban = async (record: AdminBlacklistRecord) => {
    setIsBlacklistLoading(true);
    setConfirmUnbanId(null);
    try {
      const result = await removeAdminBlacklistEntry({
        id: record.id,
        offlineReadOnly: isOfflineDevMode,
        currentRecords: typedBlacklist,
      });
      setBlacklistRecords(result.records);
      setSyncSource(result.source);
      triggerNotification?.(`Restriction revoked for ${record.value}.`);
    } finally {
      setIsBlacklistLoading(false);
    }
  };

  const handleCopyIdentifier = async (record: AdminBlacklistRecord) => {
    try {
      await navigator.clipboard.writeText(record.value);
      setCopiedId(record.id);
      setTimeout(() => setCopiedId((prev) => (prev === record.id ? null : prev)), 1500);
    } catch {
      triggerNotification?.('Could not copy to clipboard.');
    }
  };

  const handleReportDecision = async (
    report: AdminModerationReport,
    action: ModerationActionKey
  ) => {
    setBusyReportId(report.id);
    try {
      const notes = reportNotesById[report.id] || '';
      const alsoBlacklist =
        blacklistOnBanById[report.id] !== undefined ? blacklistOnBanById[report.id] : true;

      const result = await resolveAdminModerationReport({
        report,
        action,
        notes,
        alsoBlacklist,
        targetType: (report.targetType as BlacklistEntityType) || 'handle',
        targetValue: report.targetValue || report.reportedProfileName,
        actorEmail: adminEmail,
        offlineReadOnly: isOfflineDevMode,
        currentReports: typedReports,
        currentBlacklist: typedBlacklist,
      });

      setReports(result.reports);
      setBlacklistRecords(result.blacklist);
      setSyncSource(result.source);

      if (action === 'reopen') {
        triggerNotification?.(`Reopened case for ${report.reportedProfileName}.`);
      } else {
        const suffix = result.blacklistAdded ? ' and added to blacklist.' : '.';
        triggerNotification?.(`Updated ${report.reportedProfileName}${suffix}`);
      }
    } finally {
      setBusyReportId(null);
    }
  };

  const handleLogManualReport = (e: React.FormEvent) => {
    e.preventDefault();
    const target = manualReportTarget.trim();
    const reason = manualReportReason.trim();
    if (!target || !reason) return;

    const newCase: AdminModerationReport = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `rep_${Date.now()}`,
      reporterId: userProfile?.id || 'admin',
      reportedProfileName: target,
      targetType: target.includes('@') && target.includes('.') ? 'email' : 'handle',
      targetValue: target,
      reason,
      status: 'pending',
      timestamp: new Date().toISOString(),
    };

    const nextReports = [newCase, ...typedReports];
    setReports(nextReports);
    saveLocalModerationSnapshot({ reports: nextReports });
    setManualReportTarget('');
    setManualReportReason('');
    setShowManualReportForm(false);
    triggerNotification?.(`Logged moderation case for ${target}.`);
  };

  const activeRestrictionsCount = useMemo(
    () => typedBlacklist.filter((r) => !isRecordExpired(r)).length,
    [typedBlacklist]
  );
  const pendingReportsCount = useMemo(
    () => typedReports.filter((r) => r.status !== 'resolved').length,
    [typedReports]
  );
  const resolvedReportsCount = useMemo(
    () => typedReports.filter((r) => r.status === 'resolved').length,
    [typedReports]
  );

  const filteredBlacklist = useMemo(() => {
    const q = blacklistSearch.trim().toLowerCase();
    return typedBlacklist.filter((record) => {
      if (blacklistTypeFilter !== 'all' && record.type !== blacklistTypeFilter) return false;
      if (!q) return true;
      return (
        String(record.value || '').toLowerCase().includes(q) ||
        String(record.type || '').toLowerCase().includes(q) ||
        String(record.reason || '').toLowerCase().includes(q)
      );
    });
  }, [typedBlacklist, blacklistSearch, blacklistTypeFilter]);

  const filteredReports = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return typedReports.filter((rep) => {
      if (reportFilter === 'pending' && rep.status === 'resolved') return false;
      if (reportFilter === 'resolved' && rep.status !== 'resolved') return false;
      if (!q) return true;
      return (
        String(rep.reportedProfileName || '').toLowerCase().includes(q) ||
        String(rep.reason || '').toLowerCase().includes(q) ||
        String(rep.details || '').toLowerCase().includes(q) ||
        String(rep.resolution || '').toLowerCase().includes(q)
      );
    });
  }, [typedReports, reportFilter, reportSearch]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ban Control and Moderation Console"
          className="fixed inset-0 z-[180] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full sm:max-w-4xl h-[94dvh] sm:h-auto sm:max-h-[88vh] bg-[#0a0a0d] border-t sm:border border-zinc-800/90 sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <header className="px-4 sm:px-6 py-4 bg-[#0d0d11] border-b border-zinc-800/80 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${theme.bgSoft} ${theme.border} ${theme.text}`}
                >
                  <Shield className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-semibold text-zinc-100 tracking-tight truncate">
                    Ban Control & Moderation
                  </h2>
                  <p className="text-xs text-zinc-400 truncate">
                    <span>{adminEmail}</span>
                    <span aria-hidden="true" className="mx-1.5 text-zinc-600">
                      ·
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {syncSourceLabel(syncSource)}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={refreshModerationData}
                  disabled={isBlacklistLoading}
                  className="h-10 px-3 rounded-lg bg-[#121217] hover:bg-zinc-800/80 border border-zinc-800 text-xs font-medium text-zinc-200 flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isBlacklistLoading ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close moderation console"
                  className="w-10 h-10 rounded-lg bg-[#121217] hover:bg-zinc-800/80 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Summary KPI Bar */}
            <div className="grid grid-cols-3 divide-x divide-zinc-800/80 border-b border-zinc-800/80 bg-[#0b0b0f] shrink-0">
              <div className="px-4 sm:px-6 py-3">
                <div className="text-[11px] text-zinc-400">Active Restrictions</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-zinc-100 font-mono tabular-nums">
                  {activeRestrictionsCount}
                </div>
              </div>
              <div className="px-4 sm:px-6 py-3">
                <div className="text-[11px] text-zinc-400">Pending Reports</div>
                <div
                  className={`mt-0.5 text-lg sm:text-xl font-semibold font-mono tabular-nums ${
                    pendingReportsCount > 0 ? 'text-amber-400' : 'text-zinc-100'
                  }`}
                >
                  {pendingReportsCount}
                </div>
              </div>
              <div className="px-4 sm:px-6 py-3">
                <div className="text-[11px] text-zinc-400">Resolved Cases</div>
                <div className="mt-0.5 text-lg sm:text-xl font-semibold text-emerald-400 font-mono tabular-nums">
                  {resolvedReportsCount}
                </div>
              </div>
            </div>

            {/* Segmented Tab Bar */}
            <div className="px-4 sm:px-6 py-3 border-b border-zinc-800/80 bg-[#0a0a0d] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="inline-flex items-center p-1 rounded-xl bg-[#121217] border border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => setActiveTab('blacklist')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                    activeTab === 'blacklist'
                      ? `${theme.bgTint} ${theme.text} border ${theme.border}`
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Blacklist Registry</span>
                  <span className="font-mono tabular-nums opacity-80">
                    {typedBlacklist.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('reports')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                    activeTab === 'reports'
                      ? `${theme.bgTint} ${theme.text} border ${theme.border}`
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Moderation Queue</span>
                  <span className="font-mono tabular-nums opacity-80">
                    {pendingReportsCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('tools')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                    activeTab === 'tools'
                      ? `${theme.bgTint} ${theme.text} border ${theme.border}`
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Platform Tools</span>
                </button>
              </div>

              {syncNotice && (
                <p className="text-xs text-zinc-400 truncate max-w-full sm:max-w-xs">
                  {syncNotice}
                </p>
              )}
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6 bg-[#070709]">
              {activeTab === 'tools' ? (
                <OwnerAdminToolsPanel
                  userProfile={userProfile}
                  triggerNotification={triggerNotification}
                  supabase={supabase}
                />
              ) : activeTab === 'blacklist' ? (
                <>
                  {/* Add Restriction Form */}
                  <section className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2 mb-3.5">
                      <div>
                        <h3 className="text-sm font-semibold text-zinc-100">
                          Enforce New Restriction
                        </h3>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          Block an email, handle, band, venue, or label across Nexus Core.
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleAddRestriction} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-4">
                          <label
                            htmlFor="ban-entity-type"
                            className="block text-xs text-zinc-400 mb-1"
                          >
                            Entity Type
                          </label>
                          <select
                            id="ban-entity-type"
                            value={newBlacklistType}
                            onChange={(e) => setNewBlacklistType(e.target.value)}
                            className={`w-full h-10 bg-[#070709] border border-zinc-800 text-zinc-100 text-sm rounded-lg px-3 focus:outline-none ${theme.focusBorder}`}
                          >
                            {BLACKLIST_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-5">
                          <label
                            htmlFor="ban-target-identifier"
                            className="block text-xs text-zinc-400 mb-1"
                          >
                            Target Identifier
                          </label>
                          <input
                            id="ban-target-identifier"
                            type="text"
                            value={newBlacklistValue}
                            onChange={(e) => {
                              setNewBlacklistValue(e.target.value);
                              if (formError) setFormError(null);
                            }}
                            placeholder={activeTypeOption.placeholder}
                            className={`w-full h-10 bg-[#070709] border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 text-sm rounded-lg px-3.5 focus:outline-none ${theme.focusBorder}`}
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label
                            htmlFor="ban-duration"
                            className="block text-xs text-zinc-400 mb-1"
                          >
                            Duration
                          </label>
                          <select
                            id="ban-duration"
                            value={newBlacklistDuration}
                            onChange={(e) =>
                              setNewBlacklistDuration(e.target.value as BanDurationKey)
                            }
                            className={`w-full h-10 bg-[#070709] border border-zinc-800 text-zinc-100 text-sm rounded-lg px-3 focus:outline-none ${theme.focusBorder}`}
                          >
                            {BAN_DURATION_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-3">
                        <input
                          type="text"
                          value={newBlacklistReason}
                          onChange={(e) => setNewBlacklistReason(e.target.value)}
                          placeholder="Reason or internal moderation note (optional)"
                          aria-label="Restriction reason"
                          className={`flex-1 h-10 bg-[#070709] border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 text-sm rounded-lg px-3.5 focus:outline-none ${theme.focusBorder}`}
                        />
                        <button
                          type="submit"
                          disabled={isBlacklistLoading || !newBlacklistValue.trim()}
                          className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Enforce Ban</span>
                        </button>
                      </div>

                      {formError && (
                        <p role="alert" className="text-xs text-rose-400">
                          {formError}
                        </p>
                      )}
                    </form>
                  </section>

                  {/* Registry Search & List */}
                  <section className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 overflow-hidden">
                    <div className="p-4 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={blacklistSearch}
                          onChange={(e) => setBlacklistSearch(e.target.value)}
                          placeholder="Filter restrictions by email, handle, or reason..."
                          aria-label="Filter blacklist restrictions"
                          className={`w-full h-10 pl-9 pr-3 bg-[#070709] border border-zinc-800 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none ${theme.focusBorder}`}
                        />
                      </div>

                      <select
                        value={blacklistTypeFilter}
                        onChange={(e) => setBlacklistTypeFilter(e.target.value)}
                        aria-label="Filter by entity type"
                        className={`h-10 bg-[#070709] border border-zinc-800 text-zinc-200 text-xs font-medium rounded-lg px-3 focus:outline-none ${theme.focusBorder}`}
                      >
                        <option value="all">All Types</option>
                        {BLACKLIST_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {isBlacklistLoading && typedBlacklist.length === 0 ? (
                      <div className="divide-y divide-zinc-800/60">
                        {[0, 1, 2].map((i) => (
                          <div key={i} className="p-4 flex items-center justify-between gap-4">
                            <div className="space-y-2 flex-1">
                              <div className="h-4 w-48 bg-zinc-800/70 rounded" />
                              <div className="h-3 w-64 bg-zinc-900 rounded" />
                            </div>
                            <div className="h-8 w-20 bg-zinc-800/60 rounded-lg" />
                          </div>
                        ))}
                      </div>
                    ) : filteredBlacklist.length === 0 ? (
                      <div className="p-10 text-center">
                        <p className="text-sm font-medium text-zinc-300">
                          {typedBlacklist.length === 0
                            ? 'No active restrictions'
                            : 'No restrictions match your filter'}
                        </p>
                        <p className="text-xs text-zinc-500 mt-1">
                          {typedBlacklist.length === 0
                            ? 'Use the form above to restrict an email, handle, band, venue, or label.'
                            : 'Try clearing the search query or switching entity type.'}
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-zinc-800/60">
                        {filteredBlacklist.map((record, rIdx) => {
                          const expired = isRecordExpired(record);
                          const isConfirming = confirmUnbanId === record.id;
                          return (
                            <div
                              key={record.id ? `bl-${record.id}` : `bl-${rIdx}`}
                              className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-900/40 transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`text-sm font-medium truncate ${
                                      expired ? 'text-zinc-500 line-through' : 'text-zinc-100'
                                    }`}
                                  >
                                    {record.value}
                                  </span>
                                </div>
                                <div className="mt-1 text-xs text-zinc-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  <span className="capitalize text-zinc-300">{record.type}</span>
                                  <span aria-hidden="true" className="text-zinc-600">
                                    ·
                                  </span>
                                  <span
                                    className={
                                      expired
                                        ? 'text-zinc-500'
                                        : record.expires_at
                                          ? 'text-amber-400'
                                          : 'text-rose-400'
                                    }
                                  >
                                    {formatDurationMeta(record)}
                                  </span>
                                  <span aria-hidden="true" className="text-zinc-600">
                                    ·
                                  </span>
                                  <span className="font-mono tabular-nums text-zinc-500">
                                    Added {formatShortDate(record.created_at)}
                                  </span>
                                </div>
                                {record.reason && (
                                  <p className="mt-1 text-xs text-zinc-400 break-words">
                                    {record.reason}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleCopyIdentifier(record)}
                                  aria-label={`Copy ${record.value}`}
                                  className="h-9 px-2.5 rounded-lg bg-[#121217] hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {copiedId === record.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-emerald-400">Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span className="hidden sm:inline">Copy</span>
                                    </>
                                  )}
                                </button>

                                {isConfirming ? (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleConfirmUnban(record)}
                                      className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      Confirm Unban
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmUnbanId(null)}
                                      className="h-9 px-2.5 rounded-lg bg-[#121217] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmUnbanId(record.id)}
                                    aria-label={`Revoke restriction for ${record.value}`}
                                    className="h-9 px-3 rounded-lg bg-[#121217] hover:bg-rose-950/60 border border-zinc-800 hover:border-rose-500/40 text-zinc-300 hover:text-rose-300 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Revoke</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              ) : (
                /* Tab 2: Moderation Queue */
                <section className="space-y-4">
                  {/* Filter Bar + Log Case CTA */}
                  <div className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="inline-flex items-center p-1 rounded-lg bg-[#070709] border border-zinc-800/80 self-start">
                        {(
                          [
                            { id: 'pending', label: `Pending (${pendingReportsCount})` },
                            { id: 'resolved', label: `Resolved (${resolvedReportsCount})` },
                            { id: 'all', label: `All (${typedReports.length})` },
                          ] as { id: ReportFilter; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setReportFilter(opt.id)}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              reportFilter === opt.id
                                ? `${theme.bgTint} ${theme.text}`
                                : 'text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowManualReportForm((prev) => !prev)}
                        className="h-9 px-3.5 rounded-lg bg-[#121217] hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showManualReportForm ? 'Cancel' : 'Log Moderation Case'}</span>
                      </button>
                    </div>

                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={reportSearch}
                        onChange={(e) => setReportSearch(e.target.value)}
                        placeholder="Search reported account, reason, or resolution..."
                        aria-label="Search moderation reports"
                        className={`w-full h-10 pl-9 pr-3 bg-[#070709] border border-zinc-800 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none ${theme.focusBorder}`}
                      />
                    </div>

                    {showManualReportForm && (
                      <form
                        onSubmit={handleLogManualReport}
                        className="pt-3 border-t border-zinc-800/80 grid grid-cols-1 sm:grid-cols-12 gap-3"
                      >
                        <input
                          type="text"
                          value={manualReportTarget}
                          onChange={(e) => setManualReportTarget(e.target.value)}
                          placeholder="Target handle, band, or email"
                          aria-label="Manual case target"
                          className={`sm:col-span-4 h-10 bg-[#070709] border border-zinc-800 rounded-lg px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none ${theme.focusBorder}`}
                        />
                        <input
                          type="text"
                          value={manualReportReason}
                          onChange={(e) => setManualReportReason(e.target.value)}
                          placeholder="Incident reason or summary"
                          aria-label="Manual case reason"
                          className={`sm:col-span-6 h-10 bg-[#070709] border border-zinc-800 rounded-lg px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none ${theme.focusBorder}`}
                        />
                        <button
                          type="submit"
                          disabled={!manualReportTarget.trim() || !manualReportReason.trim()}
                          className={`sm:col-span-2 h-10 rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 cursor-pointer whitespace-nowrap ${theme.ctaSolid}`}
                        >
                          Add Case
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Queue List */}
                  <div className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 overflow-hidden">
                    {filteredReports.length === 0 ? (
                      <div className="p-10 text-center">
                        <p className="text-sm font-medium text-zinc-300">
                          {reportFilter === 'pending'
                            ? 'Moderation queue is clear'
                            : 'No matching reports'}
                        </p>
                        <p className="text-xs text-zinc-500 mt-1">
                          {reportFilter === 'pending'
                            ? 'Incoming profile and content reports will appear here for review.'
                            : 'Adjust your status filter or search query to view other cases.'}
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-zinc-800/60">
                        {filteredReports.map((report, repIdx) => {
                          const isResolved = report.status === 'resolved';
                          const isBusy = busyReportId === report.id;
                          const alsoBlacklist =
                            blacklistOnBanById[report.id] !== undefined
                              ? blacklistOnBanById[report.id]
                              : true;

                          return (
                            <div
                              key={report.id ? `rep-${report.id}` : `rep-${repIdx}`}
                              className="p-4 sm:p-5 space-y-3"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-zinc-100">
                                    {report.reportedProfileName}
                                  </div>
                                  <div className="mt-0.5 text-xs text-zinc-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                    <span className="font-mono tabular-nums">
                                      {formatShortDate(report.timestamp)}
                                    </span>
                                    <span aria-hidden="true" className="text-zinc-600">
                                      ·
                                    </span>
                                    {isResolved ? (
                                      <span className="text-emerald-400 inline-flex items-center gap-1">
                                        <CheckCircle2 className="w-3 h-3" />
                                        Resolved
                                      </span>
                                    ) : (
                                      <span className="text-amber-400 inline-flex items-center gap-1">
                                        <Clock className="w-3 h-3" />
                                        Pending Review
                                      </span>
                                    )}
                                    {report.resolution && (
                                      <>
                                        <span aria-hidden="true" className="text-zinc-600">
                                          ·
                                        </span>
                                        <span className="text-zinc-200 font-medium">
                                          {report.resolution}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>

                                {isResolved && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleReportDecision(report, 'reopen')}
                                    className="h-8 px-3 rounded-lg bg-[#121217] hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer self-start whitespace-nowrap shrink-0"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Reopen</span>
                                  </button>
                                )}
                              </div>

                              <p className="text-sm text-zinc-300 leading-relaxed">
                                {report.reason}
                              </p>
                              {report.details && (
                                <p className="text-xs text-zinc-400 leading-relaxed">
                                  {report.details}
                                </p>
                              )}
                              {report.resolutionNotes && (
                                <p className="text-xs text-zinc-400">
                                  Admin note: <span className="text-zinc-200">{report.resolutionNotes}</span>
                                </p>
                              )}

                              {!isResolved && (
                                <div className="pt-3 border-t border-zinc-800/70 space-y-3">
                                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                                    <input
                                      type="text"
                                      value={reportNotesById[report.id] || ''}
                                      onChange={(e) =>
                                        setReportNotesById((prev) => ({
                                          ...prev,
                                          [report.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Optional moderation note..."
                                      aria-label={`Moderation note for ${report.reportedProfileName}`}
                                      className={`flex-1 h-9 bg-[#070709] border border-zinc-800 rounded-lg px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none ${theme.focusBorder}`}
                                    />
                                    <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                                      <input
                                        type="checkbox"
                                        checked={alsoBlacklist}
                                        onChange={(e) =>
                                          setBlacklistOnBanById((prev) => ({
                                            ...prev,
                                            [report.id]: e.target.checked,
                                          }))
                                        }
                                        className="rounded border-zinc-700 bg-[#070709] accent-rose-500"
                                      />
                                      <span>Also add to blacklist on ban</span>
                                    </label>
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleReportDecision(report, 'warning')}
                                      className="h-9 px-3 rounded-lg bg-[#14141a] hover:bg-amber-950/50 border border-zinc-800 hover:border-amber-500/40 text-amber-400 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                    >
                                      Warning
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleReportDecision(report, 'ban_14d')}
                                      className="h-9 px-3 rounded-lg bg-[#14141a] hover:bg-orange-950/50 border border-zinc-800 hover:border-orange-500/40 text-orange-400 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                    >
                                      14-Day Ban
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleReportDecision(report, 'ban_30d')}
                                      className="h-9 px-3 rounded-lg bg-[#14141a] hover:bg-rose-950/50 border border-zinc-800 hover:border-rose-500/40 text-rose-400 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                    >
                                      30-Day Ban
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleReportDecision(report, 'permaban')}
                                      className="h-9 px-3 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                    >
                                      Permaban
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleReportDecision(report, 'dismiss')}
                                      className="col-span-2 sm:col-span-1 h-9 px-3 rounded-lg bg-[#14141a] hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                    >
                                      Dismiss
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
