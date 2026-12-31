import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Mail,
  RefreshCw,
  Key,
  Send,
  CheckCircle2,
  AlertCircle,
  Clock,
  HardDrive,
  Download,
  Trash2,
} from 'lucide-react';
import { authFetch, isClientAdmin } from '../../utils/apiConfig';
import {
  getSupabase,
  runBase64StorageMigration,
  Base64MigrationProgress,
} from '../../supabase';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import CommunityBandCuratorModal from '../social/modals/CommunityBandCuratorModal';

interface LiveEmailLog {
  id: string;
  timestamp: string;
  endpoint: string;
  to: string;
  from: string;
  subject: string;
  status: 'SUCCESS' | 'FAILED' | 'SIMULATED';
  details?: any;
}

interface DiagnosticKeyInfo {
  resend_enabled?: boolean;
  apiKeyPresent?: boolean;
  apiKeyMasked?: string;
  apiKeyLength?: number;
}

export interface OwnerAdminToolsPanelProps {
  userProfile?: any;
  triggerNotification?: (msg: string) => void;
  supabase?: any;
}

export const OwnerAdminToolsPanel: React.FC<OwnerAdminToolsPanelProps> = ({
  userProfile,
  triggerNotification,
  supabase: propSupabase,
}) => {
  const isAdmin = isClientAdmin(userProfile);

  // Band Ownership Claims Queue modal
  const [showClaimsCuratorModal, setShowClaimsCuratorModal] = useState(false);

  // Resend Email Gateway Diagnostics
  const [liveEmailLogs, setLiveEmailLogs] = useState<LiveEmailLog[]>([]);
  const [diagnosticRecipient, setDiagnosticRecipient] = useState<string>(
    userProfile?.email || 'admin@nexus.com'
  );
  const [diagnosticSender, setDiagnosticSender] = useState<string>('invites@thenexuscoreapp.com');
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [isRefreshingEmail, setIsRefreshingEmail] = useState(false);
  const [diagnosticStatus, setDiagnosticStatus] = useState<'idle' | 'running' | 'success' | 'failed'>('idle');
  const [diagnosticResult, setDiagnosticResult] = useState<any>(null);
  const [diagnosticKeyInfo, setDiagnosticKeyInfo] = useState<DiagnosticKeyInfo | null>(null);

  // Owner Storage & Egress Cleanup
  const [isMigratingBase64, setIsMigratingBase64] = useState(false);
  const [base64MigrationProgress, setBase64MigrationProgress] =
    useState<Base64MigrationProgress | null>(null);

  // Postgres Clean (Cold Purge)
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);
  const [isPurgingDb, setIsPurgingDb] = useState(false);

  const notify = useCallback(
    (msg: string) => {
      triggerNotification?.(msg);
    },
    [triggerNotification]
  );

  const fetchEmailLogs = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await authFetch('/api/emails/dispatch-logs');
      if (res.ok) {
        const data = await res.json();
        setLiveEmailLogs(data.logs || []);
      }
    } catch (err) {
      console.warn('[EMAIL DIAGNOSTICS] Failed to fetch live email logs:', err);
    }
  }, [isAdmin]);

  const fetchEmailDiagnostics = useCallback(async () => {
    if (!isAdmin) return;
    setIsRefreshingEmail(true);
    try {
      const res = await authFetch('/api/emails/test-connectivity');
      if (res.ok) {
        const data = await res.json();
        setDiagnosticKeyInfo(data);
      } else {
        setDiagnosticKeyInfo({
          resend_enabled: false,
          apiKeyPresent: false,
          apiKeyMasked: 'Not configured',
          apiKeyLength: 0,
        });
      }
      await fetchEmailLogs();
    } catch (err) {
      console.warn('[EMAIL DIAGNOSTICS] Diagnostic endpoint notice:', err);
      setDiagnosticKeyInfo({
        resend_enabled: false,
        apiKeyPresent: false,
        apiKeyMasked: 'Not configured',
        apiKeyLength: 0,
      });
    } finally {
      setIsRefreshingEmail(false);
    }
  }, [isAdmin, fetchEmailLogs]);

  useEffect(() => {
    if (isAdmin) {
      fetchEmailDiagnostics();
    }
  }, [isAdmin, fetchEmailDiagnostics]);

  useEffect(() => {
    if (userProfile?.email && (!diagnosticRecipient || diagnosticRecipient === 'admin@nexus.com')) {
      setDiagnosticRecipient(userProfile.email);
    }
  }, [userProfile?.email, diagnosticRecipient]);

  const handleSendDiagnosticTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diagnosticRecipient.trim()) {
      notify('Provide a test recipient email.');
      return;
    }
    setIsDiagnosing(true);
    setDiagnosticStatus('running');
    setDiagnosticResult(null);

    try {
      const response = await authFetch('/api/emails/send-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toEmail: diagnosticRecipient.trim(),
          fromEmail: diagnosticSender.trim(),
        }),
      });
      const data = await response.json();
      setDiagnosticResult(data);

      if (response.ok && data.success) {
        setDiagnosticStatus('success');
        notify('Diagnostic email sent successfully.');
      } else {
        setDiagnosticStatus('failed');
        notify('Diagnostic send failed.');
      }

      await fetchEmailDiagnostics();
    } catch (err: any) {
      setDiagnosticStatus('failed');
      setDiagnosticResult({ error: err?.message || 'Network error occurred during test' });
      notify(`Diagnostic send failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleMigrateBase64ToStorage = async () => {
    if (isMigratingBase64 || !isAdmin) return;
    setIsMigratingBase64(true);
    try {
      const result = await runBase64StorageMigration((prog) => {
        setBase64MigrationProgress(prog);
      });
      setBase64MigrationProgress(result);
      notify(result.statusMessage);
    } catch (err: any) {
      notify(err?.message || 'Base64 storage migration failed.');
    } finally {
      setIsMigratingBase64(false);
    }
  };

  const handleDownloadSchemaDump = async () => {
    if (!isAdmin) return;
    const localSnapshot: Record<string, any> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.toLowerCase().includes('nexus')) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          localSnapshot[key] = JSON.parse(raw);
        } catch {
          localSnapshot[key] = raw;
        }
      }
    } catch {
      // Ignore storage read errors
    }

    const dbSnapshot: Record<string, any> = {};
    const sb = propSupabase || getSupabase();
    if (sb) {
      for (const table of ['bands', 'shows', 'inventory', 'sales']) {
        try {
          const { data } = await sb.from(table).select('*').limit(500);
          if (data) dbSnapshot[table] = data;
        } catch {
          // Table may be inaccessible in offline mode
        }
      }
    }

    const fullDump = {
      _metadata: {
        timestamp: new Date().toISOString(),
        version: '2.0',
        format: 'Nexus_Core_Admin_Schema_Dump',
      },
      userProfile: {
        id: userProfile?.id,
        email: userProfile?.email,
        role: userProfile?.role,
        active_workspace: userProfile?.active_workspace,
      },
      dbSnapshot,
      localSnapshot,
    };

    try {
      const blob = new Blob([JSON.stringify(fullDump, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nexus_core_schema_data_dump_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      notify('JSON schema and data dump downloaded.');
    } catch {
      notify('Failed to generate data dump.');
    }
  };

  const executeLiveDatabaseReset = async () => {
    if (!isAdmin) {
      notify('Restricted: Administrator privileges are required.');
      return;
    }

    setIsPurgingDb(true);
    try {
      const sb = propSupabase || getSupabase();
      if (sb) {
        for (const table of ['sales', 'shows', 'notes', 'inventory']) {
          try {
            const { error } = await sb.from(table).delete().neq('id', 'placeholder_reset_id');
            if (error) {
              console.warn(`[Admin Purge] ${table} purge notice:`, error.message);
            }
          } catch (err) {
            console.warn(`[Admin Purge] ${table} purge exception:`, err);
          }
        }
      }

      try {
        const suffix = userProfile?.band_id || userProfile?.id || 'offline';
        const keys = [
          `nexus_core_${suffix}_sales_offline`,
          `nexus_core_${suffix}_shows_offline`,
          `nexus_core_${suffix}_notes_offline`,
          `nexus_core_${suffix}_audits_offline`,
          `nexus_core_${suffix}_inventory_offline`,
          `nexus_core_${suffix}_expenses`,
          `nexus_core_${suffix}_cash_transactions`,
          `nexus_core_${suffix}_sales_goal`,
        ];
        keys.forEach((k) => localStorage.removeItem(k));
      } catch {
        // Ignore storage errors
      }

      notify('Live & local database tables wiped clean.');
    } finally {
      setIsPurgingDb(false);
      setShowPurgeConfirm(false);
    }
  };

  if (!isAdmin) return null;

  return (
    <div className="space-y-4">
      {/* 1. Band Ownership Claims Queue */}
      <section className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Band Ownership Claims Queue</span>
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Review pending seeded band claims, verify NX-CLAIM tokens, and approve ownership handover with 14-day trial activation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowClaimsCuratorModal(true)}
          className="h-10 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs transition-colors shrink-0 cursor-pointer whitespace-nowrap"
        >
          Open Claims Queue
        </button>
      </section>

      {/* 2. Resend Email Gateway Diagnostics */}
      <section className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Mail className="w-4 h-4 text-purple-400 shrink-0" />
              <h3 className="text-sm font-semibold text-zinc-100">
                Resend Email Gateway Diagnostics
              </h3>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold uppercase tracking-wider border ${
                  diagnosticKeyInfo?.resend_enabled
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                }`}
              >
                {diagnosticKeyInfo?.resend_enabled ? 'Active API' : 'Simulated'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Verify transactional email delivery, inspect masked credentials, send a test email, and review recent dispatch logs.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchEmailDiagnostics}
            disabled={isRefreshingEmail}
            className="h-9 px-3.5 rounded-lg bg-[#121217] hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shrink-0 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-purple-400 ${isRefreshingEmail ? 'animate-spin' : ''}`} />
            <span>Refresh Status</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
          <div className="p-3 rounded-lg bg-[#070709] border border-zinc-800/80 flex items-center justify-between gap-2">
            <span className="text-zinc-500 flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-zinc-400" />
              <span>API Key</span>
            </span>
            <span className={diagnosticKeyInfo?.apiKeyPresent ? 'text-emerald-300' : 'text-amber-300'}>
              {diagnosticKeyInfo?.apiKeyMasked || 'Not checked yet'}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[#070709] border border-zinc-800/80 flex items-center justify-between gap-2">
            <span className="text-zinc-500">Dispatch Mode</span>
            <span className="text-zinc-200">
              {diagnosticKeyInfo?.resend_enabled ? 'Live Resend Relay' : 'Safe Simulation'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSendDiagnosticTest} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="email"
            value={diagnosticSender}
            onChange={(e) => setDiagnosticSender(e.target.value)}
            placeholder="From (verified domain)"
            aria-label="Diagnostic sender email"
            className="h-10 px-3 rounded-lg bg-[#070709] border border-zinc-800 focus:border-purple-500/60 focus:outline-none text-xs font-mono text-zinc-100 placeholder:text-zinc-500"
          />
          <input
            type="email"
            value={diagnosticRecipient}
            onChange={(e) => setDiagnosticRecipient(e.target.value)}
            placeholder="Recipient email"
            aria-label="Diagnostic recipient email"
            className="h-10 px-3 rounded-lg bg-[#070709] border border-zinc-800 focus:border-purple-500/60 focus:outline-none text-xs font-mono text-zinc-100 placeholder:text-zinc-500"
          />
          <button
            type="submit"
            disabled={isDiagnosing}
            className="h-10 px-4 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isDiagnosing ? 'Sending...' : 'Send Test Email'}</span>
          </button>
        </form>

        {diagnosticStatus !== 'idle' && diagnosticResult && (
          <div
            className={`p-3 rounded-lg border text-xs font-mono break-words ${
              diagnosticStatus === 'success'
                ? 'bg-emerald-950/20 border-emerald-500/30 text-emerald-200'
                : diagnosticStatus === 'failed'
                  ? 'bg-rose-950/20 border-rose-500/30 text-rose-200'
                  : 'bg-[#070709] border-zinc-800 text-zinc-300'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold mb-1">
              {diagnosticStatus === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
              )}
              <span>
                {diagnosticStatus === 'success'
                  ? 'Diagnostic Passed'
                  : diagnosticStatus === 'failed'
                    ? 'Diagnostic Failed'
                    : 'Running Diagnostic'}
              </span>
            </div>
            <div className="text-zinc-300">
              {diagnosticResult.message || diagnosticResult.error || JSON.stringify(diagnosticResult)}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-zinc-500" />
              <span>Recent Dispatch Logs ({liveEmailLogs.length})</span>
            </span>
            <button
              type="button"
              onClick={fetchEmailLogs}
              className="text-purple-400 hover:text-purple-300 transition-colors cursor-pointer"
            >
              Reload Logs
            </button>
          </div>
          {liveEmailLogs.length === 0 ? (
            <div className="p-3 rounded-lg bg-[#070709] border border-zinc-800/80 text-xs font-mono text-zinc-500">
              No dispatch logs recorded yet. Send a test email above to verify delivery.
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {liveEmailLogs.slice(0, 15).map((log) => (
                <div
                  key={log.id}
                  className="p-2.5 rounded-lg bg-[#070709] border border-zinc-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-[11px] font-mono"
                >
                  <div className="min-w-0">
                    <div className="text-zinc-200 truncate">{log.subject || log.endpoint}</div>
                    <div className="text-zinc-500 truncate">
                      To: {log.to} · {new Date(log.timestamp).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase shrink-0 border ${
                      log.status === 'SUCCESS'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : log.status === 'FAILED'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {log.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. Owner Storage & Egress Cleanup */}
      <section className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Owner Storage &amp; Egress Cleanup</span>
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Scans shows, nexus_chats, and legacy rows for inline base64 images, deduplicates shared flyers, uploads to Supabase Storage, and rewrites rows to public URLs.
            </p>
          </div>
          <button
            type="button"
            onClick={handleMigrateBase64ToStorage}
            disabled={isMigratingBase64}
            className="h-10 px-4 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-semibold text-xs transition-colors disabled:opacity-50 shrink-0 cursor-pointer whitespace-nowrap"
          >
            {isMigratingBase64 ? 'Migrating Base64...' : 'Migrate Base64 to Storage'}
          </button>
        </div>

        {base64MigrationProgress && (
          <div className="p-3 rounded-lg bg-[#070709] border border-zinc-800 text-xs font-mono text-zinc-200 space-y-1">
            <div className="text-emerald-300 font-semibold">
              {base64MigrationProgress.statusMessage}
            </div>
            <div className="text-zinc-400">
              Shows: {base64MigrationProgress.showsMigrated}/{base64MigrationProgress.showsFound} · Chats: {base64MigrationProgress.chatsMigrated}/{base64MigrationProgress.chatsFound} · Unique uploads: {base64MigrationProgress.uniqueImagesUploaded}
              {base64MigrationProgress.errors > 0 ? ` · Errors: ${base64MigrationProgress.errors}` : ''}
            </div>
          </div>
        )}
      </section>

      {/* 4. Data Backup & Database Purge */}
      <section className="rounded-xl bg-[#0e0e13] border border-zinc-800/80 p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">Database Maintenance</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Download a JSON backup snapshot or execute an administrator-only cold purge.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleDownloadSchemaDump}
            className="p-4 rounded-xl bg-[#070709] hover:bg-[#111116] border border-zinc-800/80 hover:border-purple-500/40 text-left space-y-1 transition-colors cursor-pointer"
          >
            <span className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
              <Download className="w-3.5 h-3.5 text-purple-400" />
              <span>JSON Schema Dump</span>
            </span>
            <span className="block text-[11px] text-zinc-500">
              Download structural snapshot and local data backup file.
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowPurgeConfirm(true)}
            className="p-4 rounded-xl bg-rose-950/15 hover:bg-rose-950/25 border border-rose-500/25 hover:border-rose-500/50 text-left space-y-1 transition-colors cursor-pointer"
          >
            <span className="text-xs font-semibold text-rose-300 flex items-center gap-2">
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span>Postgres Clean (Cold Purge)</span>
            </span>
            <span className="block text-[11px] text-rose-400/75">
              Hard wipe records from shows, sales, notes, and inventory tables.
            </span>
          </button>
        </div>
      </section>

      {showClaimsCuratorModal && (
        <CommunityBandCuratorModal
          isOpen={showClaimsCuratorModal}
          onClose={() => setShowClaimsCuratorModal(false)}
          initialPage="claims"
          userProfile={userProfile}
          triggerNotification={triggerNotification}
        />
      )}

      <ConfirmDialog
        isOpen={showPurgeConfirm}
        title="Active Database Cold Purge"
        description="This will permanently delete all live shows, sales, notes, and inventory records from the active Supabase Postgres tables and clear matching local offline caches. Are you sure you want to continue?"
        confirmLabel="Execute Cold Purge"
        tone="danger"
        isBusy={isPurgingDb}
        onCancel={() => setShowPurgeConfirm(false)}
        onConfirm={executeLiveDatabaseReset}
      />
    </div>
  );
};

export default OwnerAdminToolsPanel;
