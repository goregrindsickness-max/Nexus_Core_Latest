import React, { useEffect, useMemo, useState } from 'react';
import { GitFork, Plus, Search, Trash2, Scale, X } from 'lucide-react';
import { supabase } from '../../../lib/supabaseClient';
import { communityBandManager } from '../../../lib/communityBands';
import {
  ReleaseSplitShare,
  computeEqualSplitShares,
  getSplitSharesTotal,
  isValidUuid,
} from '../../../utils/splitReleaseUtils';

interface BandSearchOption {
  id: string;
  band_name: string;
  logo_url?: string | null;
  city?: string | null;
  country?: string | null;
}

interface SplitParticipantsSelectorProps {
  primaryBandId?: string | null;
  primaryBandName?: string | null;
  splitShares: ReleaseSplitShare[];
  onChange: (nextShares: ReleaseSplitShare[]) => void;
}

export const SplitParticipantsSelector: React.FC<SplitParticipantsSelectorProps> = ({
  primaryBandId,
  primaryBandName,
  splitShares,
  onChange,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<BandSearchOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [customBandName, setCustomBandName] = useState('');

  // Ensure primary band is always seeded as the host participant when Split mode opens
  useEffect(() => {
    const cleanPrimaryName = String(primaryBandName || '').trim() || 'Primary Band';
    const cleanPrimaryId = isValidUuid(primaryBandId) ? primaryBandId!.trim() : null;
    if (splitShares.length === 0 && (cleanPrimaryId || cleanPrimaryName)) {
      onChange([
        {
          band_id: cleanPrimaryId,
          band_name: cleanPrimaryName,
          share_percent: 100,
          is_primary: true,
          is_external: !cleanPrimaryId,
        },
      ]);
    }
  }, [primaryBandId, primaryBandName, splitShares.length, onChange]);

  // Debounced search against public.bands when typing
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setRemoteResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        if (supabase) {
          const { data, error } = await supabase
            .from('bands')
            .select('id, band_name, logo_url, city, country')
            .ilike('band_name', `%${q}%`)
            .limit(12);
          if (!cancelled && !error && Array.isArray(data)) {
            setRemoteResults(
              data
                .filter((row: any) => row && row.id && row.band_name)
                .map((row: any) => ({
                  id: String(row.id),
                  band_name: String(row.band_name),
                  logo_url: row.logo_url || null,
                  city: row.city || null,
                  country: row.country || null,
                }))
            );
          }
        }
      } catch {
        // Fallback to local community cache seamlessly
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const localResults = useMemo<BandSearchOption[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 1) return [];
    return communityBandManager
      .getAll()
      .filter((b) => b && b.name && b.name.toLowerCase().includes(q))
      .slice(0, 10)
      .map((b) => ({
        id: String(b.id),
        band_name: b.name,
        logo_url: b.logo_url || b.avatar_url || null,
        city: b.city || null,
        country: b.country || null,
      }));
  }, [searchQuery]);

  const mergedOptions = useMemo(() => {
    const selectedIds = new Set(
      splitShares.map((s) => (s.band_id || '').toLowerCase()).filter(Boolean)
    );
    const selectedNames = new Set(
      splitShares.map((s) => s.band_name.toLowerCase().trim()).filter(Boolean)
    );
    const seen = new Set<string>();
    const out: BandSearchOption[] = [];

    for (const opt of [...remoteResults, ...localResults]) {
      const idKey = opt.id.toLowerCase();
      const nameKey = opt.band_name.toLowerCase().trim();
      if (selectedIds.has(idKey) || selectedNames.has(nameKey)) continue;
      if (seen.has(idKey) || seen.has(nameKey)) continue;
      seen.add(idKey);
      seen.add(nameKey);
      out.push(opt);
    }
    return out.slice(0, 8);
  }, [remoteResults, localResults, splitShares]);

  const handleAddPlatformBand = (band: BandSearchOption) => {
    const next = computeEqualSplitShares([
      ...splitShares,
      {
        band_id: isValidUuid(band.id) ? band.id : null,
        band_name: band.band_name,
        is_primary: false,
        is_external: !isValidUuid(band.id),
      },
    ]);
    onChange(next);
    setSearchQuery('');
    setRemoteResults([]);
  };

  const handleAddExternalBand = () => {
    const trimmed = customBandName.trim();
    if (!trimmed) return;
    const exists = splitShares.some(
      (s) => s.band_name.toLowerCase().trim() === trimmed.toLowerCase()
    );
    if (exists) {
      setCustomBandName('');
      return;
    }
    const next = computeEqualSplitShares([
      ...splitShares,
      {
        band_id: null,
        band_name: trimmed,
        is_primary: false,
        is_external: true,
      },
    ]);
    onChange(next);
    setCustomBandName('');
  };

  const handleRemoveParticipant = (idx: number) => {
    const target = splitShares[idx];
    if (!target || target.is_primary) return;
    const remaining = splitShares.filter((_, i) => i !== idx);
    onChange(computeEqualSplitShares(remaining));
  };

  const handleShareChange = (idx: number, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const clamped = Number.isFinite(parsed)
      ? Math.max(0, Math.min(100, Math.round(parsed * 100) / 100))
      : 0;
    onChange(
      splitShares.map((s, i) => (i === idx ? { ...s, share_percent: clamped } : s))
    );
  };

  const handleEqualize = () => {
    onChange(computeEqualSplitShares(splitShares));
  };

  const totalPercent = getSplitSharesTotal(splitShares);
  const isBalanced = Math.abs(totalPercent - 100) < 0.02;

  return (
    <div className="border border-purple-500/35 bg-[#0c0e12] rounded-xl p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-1.5 rounded-lg bg-purple-950/60 border border-purple-500/30 text-purple-300 shrink-0">
            <GitFork className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <h4 className="text-[10px] font-mono font-black text-purple-200 uppercase tracking-widest">
              Split Participating Bands & Payout Shares
            </h4>
            <p className="text-[9.5px] text-zinc-400">
              Links this release across all participating band discographies & routes payouts proportionally.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono font-bold tabular-nums border ${
              isBalanced
                ? 'bg-emerald-950/50 text-emerald-300 border-emerald-500/35'
                : 'bg-amber-950/50 text-amber-300 border-amber-500/40'
            }`}
          >
            Total: {totalPercent.toFixed(2)}%
          </span>
          <button
            type="button"
            onClick={handleEqualize}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-purple-950/60 hover:bg-purple-900/70 border border-purple-500/40 text-purple-200 text-[9.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
            title="Distribute shares equally across all participating bands"
          >
            <Scale className="w-3 h-3" />
            Equal Split
          </button>
        </div>
      </div>

      {/* Participating Bands & Editable Shares */}
      <div className="space-y-1.5">
        {splitShares.map((participant, idx) => (
          <div
            key={`${participant.band_id || 'ext'}-${participant.band_name}-${idx}`}
            className="flex items-center justify-between gap-2 bg-[#111116] border border-zinc-800/90 rounded-lg px-2.5 py-2"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="text-xs font-mono font-bold text-zinc-100 truncate">
                {participant.band_name}
              </span>
              {participant.is_primary ? (
                <span className="px-1.5 py-0.5 rounded bg-purple-950/70 text-purple-300 border border-purple-500/35 text-[8px] font-mono font-bold uppercase shrink-0">
                  Host
                </span>
              ) : participant.is_external || !participant.band_id ? (
                <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-400 border border-zinc-700 text-[8px] font-mono font-bold uppercase shrink-0">
                  Off-Platform
                </span>
              ) : (
                <span className="px-1.5 py-0.5 rounded bg-purple-950/40 text-purple-200 border border-purple-500/25 text-[8px] font-mono font-bold uppercase shrink-0">
                  Linked
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center bg-black border border-zinc-700/80 focus-within:border-purple-400 rounded-md px-2 py-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  aria-label={`${participant.band_name} payout share percent`}
                  value={participant.share_percent}
                  onChange={(e) => handleShareChange(idx, e.target.value)}
                  className="w-16 bg-transparent text-right text-[11px] font-mono font-bold text-white tabular-nums focus:outline-none"
                />
                <span className="text-[10px] font-mono text-zinc-400 ml-1">%</span>
              </div>
              {!participant.is_primary && (
                <button
                  type="button"
                  onClick={() => handleRemoveParticipant(idx)}
                  className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 transition-colors cursor-pointer"
                  aria-label={`Remove ${participant.band_name}`}
                  title={`Remove ${participant.band_name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {!isBalanced && (
        <p className="text-[10px] font-mono text-amber-300/90">
          Shares total {totalPercent.toFixed(2)}%. Adjust percentages or click Equal Split so payouts sum to 100.00%.
        </p>
      )}

      {/* Search Platform Bands */}
      <div className="space-y-1.5 pt-1 border-t border-zinc-900">
        <label className="text-[9px] font-mono text-zinc-400 uppercase font-bold block">
          Add Participating Band (Search Platform)
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search bands on Nexus (e.g. Mortician, Nile)..."
            className="w-full bg-black border border-zinc-800 focus:border-purple-400 rounded-lg pl-8 pr-8 py-2 text-[11px] font-mono text-white placeholder:text-zinc-600 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
              aria-label="Clear band search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {(mergedOptions.length > 0 || (searchQuery.trim().length >= 2 && isSearching)) && (
          <div className="bg-[#111116] border border-purple-500/25 rounded-lg overflow-hidden max-h-48 overflow-y-auto divide-y divide-zinc-800/70">
            {isSearching && mergedOptions.length === 0 && (
              <div className="px-3 py-2 text-[10px] font-mono text-zinc-400">
                Searching public.bands...
              </div>
            )}
            {mergedOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleAddPlatformBand(opt)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-purple-950/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {opt.logo_url ? (
                    <img
                      src={opt.logo_url}
                      alt={opt.band_name}
                      className="w-6 h-6 rounded object-cover bg-zinc-900 shrink-0"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded bg-zinc-900 border border-zinc-800 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono font-bold text-zinc-100 truncate">
                      {opt.band_name}
                    </div>
                    {(opt.city || opt.country) && (
                      <div className="text-[9px] text-zinc-500 truncate">
                        {[opt.city, opt.country].filter(Boolean).join(', ')}
                      </div>
                    )}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-950/60 text-purple-200 border border-purple-500/30 text-[9px] font-mono font-bold uppercase shrink-0">
                  <Plus className="w-2.5 h-2.5" />
                  Add
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Optional Plain-Text Off-Platform Band */}
      <div className="space-y-1">
        <label className="text-[9px] font-mono text-zinc-400 uppercase font-bold block">
          Or Add Band Not on Nexus Yet (Plain Text)
        </label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={customBandName}
            onChange={(e) => setCustomBandName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddExternalBand();
              }
            }}
            placeholder="Co-artist name..."
            className="flex-1 bg-black border border-zinc-800 focus:border-purple-400 rounded-lg px-3 py-2 text-[11px] font-mono text-white placeholder:text-zinc-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleAddExternalBand}
            disabled={!customBandName.trim()}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-purple-950/60 disabled:opacity-40 border border-zinc-700 hover:border-purple-500/40 text-zinc-200 hover:text-purple-200 text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors shrink-0"
          >
            <Plus className="w-3 h-3" />
            Add Band
          </button>
        </div>
      </div>
    </div>
  );
};
