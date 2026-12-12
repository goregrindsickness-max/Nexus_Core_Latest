import React, { useEffect, useState, useCallback } from 'react';
import { Share2, Copy, Check, DollarSign, MousePointerClick, Ticket, RefreshCw } from 'lucide-react';
import { authFetch } from '../../utils/apiConfig';
import { formatMinorCurrency, useLocalePreferences } from '../../utils/localePreferences';

interface ShareEarnProgram {
  showId: string;
  headliner: string;
  venueName: string;
  date?: string | null;
  city?: string | null;
  stateProvince?: string | null;
  genre?: string;
  price?: string;
  commissionPct: number;
  clicksCount: number;
  ticketsSoldCount: number;
  totalEarnedCents: number;
  currency?: string | null;
  referralPath: string;
}

interface ShareEarnDashboardProps {
  onNotify?: (msg: string) => void;
  onOpenPayoutHub?: () => void;
}

export const ShareEarnDashboard: React.FC<ShareEarnDashboardProps> = ({
  onNotify,
  onOpenPayoutHub,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const [loading, setLoading] = useState(true);
  const [handle, setHandle] = useState('');
  const [programs, setPrograms] = useState<ShareEarnProgram[]>([]);
  const [totals, setTotals] = useState({ clicks: 0, ticketsSold: 0, totalEarnedCents: 0 });
  const [copiedShowId, setCopiedShowId] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/affiliates/dashboard');
      if (res.ok) {
        const data = await res.json();
        setHandle(data.handle || '');
        setPrograms(Array.isArray(data.programs) ? data.programs : []);
        if (data.totals) setTotals(data.totals);
      }
    } catch (err) {
      console.warn('[SHARE EARN LOAD WARN]:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleCopyLink = async (program: ShareEarnProgram) => {
    const fullUrl = `${window.location.origin}${program.referralPath}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedShowId(program.showId);
      onNotify?.(`Copied Share & Earn link for ${program.headliner} (${program.commissionPct}% payout).`);
      window.setTimeout(() => setCopiedShowId((prev) => (prev === program.showId ? null : prev)), 2500);
    } catch {
      onNotify?.(`Share link ready: ${fullUrl}`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Totals */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#00ffcc] flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5" /> Street Team Share & Earn
            </div>
            <h3 className="text-sm font-black text-white mt-0.5">
              Promote Underground Shows & Earn Payouts
            </h3>
            {handle && (
              <p className="text-[11px] font-mono text-zinc-400">
                Active Referral Handle: <span className="text-[#A855F7]">@{handle}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={loadDashboard}
            className="p-2 rounded-lg bg-[#18181b] border border-zinc-800 text-zinc-400 hover:text-[#00ffcc] cursor-pointer"
            title="Refresh Stats"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="bg-[#18181b] border border-zinc-800 rounded-lg p-2.5">
            <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
              <MousePointerClick className="w-3 h-3" /> Clicks
            </div>
            <div className="text-lg font-black font-mono tabular-nums text-white mt-0.5">
              {totals.clicks}
            </div>
          </div>
          <div className="bg-[#18181b] border border-zinc-800 rounded-lg p-2.5">
            <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
              <Ticket className="w-3 h-3" /> Sold
            </div>
            <div className="text-lg font-black font-mono tabular-nums text-[#A855F7] mt-0.5">
              {totals.ticketsSold}
            </div>
          </div>
          <div className="bg-[#18181b] border border-zinc-800 rounded-lg p-2.5">
            <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
              <DollarSign className="w-3 h-3" /> Earned
            </div>
            <div className="text-lg font-black font-mono tabular-nums text-[#00ffcc] mt-0.5">
              {formatMinorCurrency(totals.totalEarnedCents, localePrefs.currency)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-zinc-400">
          <span>Commissions enter Clearing and unlock 7 days after show date into your unified Payouts hub.</span>
          {onOpenPayoutHub && (
            <button
              type="button"
              onClick={onOpenPayoutHub}
              className="shrink-0 text-[10px] font-mono font-bold uppercase text-[#00ffcc] hover:underline cursor-pointer"
            >
              View Payouts
            </button>
          )}
        </div>
      </div>

      {/* Active Share & Earn Shows */}
      {loading ? (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 text-center text-xs font-mono uppercase text-zinc-500">
          Loading Active Promoter Programs...
        </div>
      ) : programs.length === 0 ? (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 text-center space-y-2">
          <Share2 className="w-7 h-7 text-zinc-600 mx-auto" />
          <div className="text-xs font-mono uppercase text-zinc-400">
            No Share & Earn shows currently open.
          </div>
          <p className="text-[11px] text-zinc-500">
            Promoters and bands can opt any show into Fan Share & Earn inside the Show Creator.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {programs.map((program) => {
            const isCopied = copiedShowId === program.showId;
            return (
              <div
                key={program.showId}
                className="bg-[#18181b] border border-zinc-800 rounded-xl p-3.5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-black text-white truncate">{program.headliner}</div>
                    <div className="text-[11px] font-mono text-zinc-400 truncate">
                      {program.venueName}
                      {program.city ? ` • ${program.city}${program.stateProvince ? `, ${program.stateProvince}` : ''}` : ''}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                      {program.date || 'TBA'} • {program.genre} • {program.price}
                    </div>
                  </div>
                  <span className="shrink-0 px-2 py-1 rounded bg-[#00ffcc]/10 border border-[#00ffcc]/40 text-[#00ffcc] text-[11px] font-mono font-black tabular-nums">
                    {program.commissionPct}% CUT
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums bg-[#121216] border border-zinc-800/80 rounded-lg px-3 py-2">
                  <div>
                    <span className="text-zinc-500">Clicks: </span>
                    <span className="text-white font-bold">{program.clicksCount}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500">Sold: </span>
                    <span className="text-purple-300 font-bold">{program.ticketsSoldCount}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-zinc-500">Earned: </span>
                    <span className="text-[#00ffcc] font-bold">
                      {formatMinorCurrency(program.totalEarnedCents, program.currency || localePrefs.currency)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopyLink(program)}
                  className={`w-full py-2.5 rounded-lg text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    isCopied
                      ? 'bg-[#00ffcc] text-black'
                      : 'bg-[#121216] hover:bg-zinc-900 border border-[#A855F7]/50 text-purple-200'
                  }`}
                >
                  {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {isCopied ? 'Referral Link Copied' : 'Copy My Referral Link'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ShareEarnDashboard;
