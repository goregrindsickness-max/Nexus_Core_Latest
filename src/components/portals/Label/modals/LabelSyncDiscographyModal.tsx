import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, Disc, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  CommunityReleaseCandidate,
  fetchBandCommunityDiscography,
  importCommunityReleasesToLabelCatalog,
  LabelRosterBand,
} from '../../../../services/labelService';
import { UserProfile } from '../../../../types';

interface LabelSyncDiscographyModalProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile: UserProfile;
  labelId?: string;
  parentLabelName: string;
  subImprints?: string[];
  rosterBands: LabelRosterBand[];
  initialBandId?: string | null;
  catalogReleases: Record<string, any[]>;
  postOnboardContext?: {
    bandName: string;
    autoImportedCount: number;
  } | null;
  onReleasesImported: (bandId: string, importedReleases: any[]) => void;
  showLocalToast: (msg: string) => void;
}

function normalizeTitleYearKey(title?: string, yearOrDate?: string): string {
  const tNorm = String(title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const yMatch = String(yearOrDate || '').match(/\b(19\d{2}|20\d{2})\b/);
  return `${tNorm}|${yMatch ? yMatch[1] : 'unknown'}`;
}

export const LabelSyncDiscographyModal: React.FC<LabelSyncDiscographyModalProps> = ({
  isOpen,
  onClose,
  userProfile,
  labelId,
  parentLabelName,
  subImprints = [],
  rosterBands,
  initialBandId,
  catalogReleases,
  postOnboardContext = null,
  onReleasesImported,
  showLocalToast,
}) => {
  const [selectedBandId, setSelectedBandId] = useState<string>('');
  const [candidates, setCandidates] = useState<CommunityReleaseCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const defaultId =
      (initialBandId && rosterBands.some((b) => b.id === initialBandId)
        ? initialBandId
        : rosterBands[0]?.id) || '';
    setSelectedBandId(defaultId);
  }, [isOpen, initialBandId, rosterBands]);

  const activeBand = useMemo(
    () => rosterBands.find((b) => b.id === selectedBandId) || rosterBands[0] || null,
    [rosterBands, selectedBandId]
  );

  const existingForBand = useMemo(
    () => (activeBand ? catalogReleases[activeBand.id] || [] : []),
    [activeBand, catalogReleases]
  );

  const alreadyImportedKeys = useMemo(() => {
    const srcIds = new Set<string>();
    const tyKeys = new Set<string>();
    existingForBand.forEach((r: any) => {
      const sId = r?.source_release_id || r?.formats?.meta?.sourceReleaseId;
      if (sId) srcIds.add(String(sId).trim());
      tyKeys.add(normalizeTitleYearKey(r?.title, r?.releaseDate || r?.release_date || r?.year));
    });
    return { srcIds, tyKeys };
  }, [existingForBand]);

  const isAlreadyImported = (cand: CommunityReleaseCandidate) =>
    alreadyImportedKeys.srcIds.has(cand.source_release_id) ||
    alreadyImportedKeys.tyKeys.has(normalizeTitleYearKey(cand.title, cand.year));

  useEffect(() => {
    if (!isOpen || !activeBand) {
      setCandidates([]);
      setSelectedIds(new Set());
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    fetchBandCommunityDiscography({
      bandId: activeBand.band_id || activeBand.id,
      bandName: activeBand.name,
      parentLabelName,
      subImprints: Array.from(
        new Set([...(subImprints || []), activeBand.imprint || ''].filter(Boolean))
      ),
    })
      .then((found) => {
        if (cancelled) return;
        setCandidates(found);
        const preChecked = new Set<string>();
        found.forEach((cand) => {
          const imported =
            alreadyImportedKeys.srcIds.has(cand.source_release_id) ||
            alreadyImportedKeys.tyKeys.has(normalizeTitleYearKey(cand.title, cand.year));
          if (!imported && cand.isImprintMatch) {
            preChecked.add(cand.source_release_id);
          }
        });
        setSelectedIds(preChecked);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeBand?.id, parentLabelName]);

  const selectableCandidates = candidates.filter((c) => !isAlreadyImported(c));

  const toggleCandidate = (sourceId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sourceId)) next.delete(sourceId);
      else next.add(sourceId);
      return next;
    });
  };

  const handleImportSelected = async () => {
    if (!activeBand || isImporting) return;
    const toImport = selectableCandidates.filter((c) => selectedIds.has(c.source_release_id));
    if (toImport.length === 0) {
      onClose();
      return;
    }
    setIsImporting(true);
    try {
      const { importedReleases, skippedCount } = await importCommunityReleasesToLabelCatalog({
        userProfile,
        labelId,
        parentLabelName,
        bandId: activeBand.id,
        bandName: activeBand.name,
        bandImprint: activeBand.imprint,
        existingReleases: existingForBand,
        candidates: toImport,
      });
      if (importedReleases.length > 0) {
        onReleasesImported(activeBand.id, importedReleases);
        showLocalToast(
          `Imported ${importedReleases.length} release${importedReleases.length === 1 ? '' : 's'} for ${activeBand.name}${
            skippedCount > 0 ? ` (${skippedCount} already synced)` : ''
          }`
        );
      } else {
        showLocalToast(`All selected releases for ${activeBand.name} are already in catalog.`);
      }
      onClose();
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 10 }}
            className="bg-[#050506] border border-[#FF9900]/40 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden text-white max-h-[90vh] flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-900 bg-black flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black tracking-wider text-[#FF9900] uppercase font-mono truncate">
                  Sync Band Discography
                </h3>
                <p className="text-[10.5px] font-mono text-zinc-400 mt-0.5 truncate">
                  Import imprint-matched or legacy community releases into your label catalog
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer shrink-0"
                aria-label="Close discography sync"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 font-mono">
              {postOnboardContext && (
                <div className="bg-emerald-950/30 border border-emerald-500/35 rounded-xl p-3 text-[11px] text-emerald-200 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold uppercase">
                      {postOnboardContext.bandName} added to roster
                      {postOnboardContext.autoImportedCount > 0
                        ? ` · ${postOnboardContext.autoImportedCount} imprint match${
                            postOnboardContext.autoImportedCount === 1 ? '' : 'es'
                          } auto-imported`
                        : ''}
                    </div>
                    <div className="text-[10px] text-emerald-300/80 mt-0.5">
                      Optional: tick any additional legacy reissues or unlabeled releases below to include in your label catalog.
                    </div>
                  </div>
                </div>
              )}

              {/* Band selector */}
              {rosterBands.length > 0 ? (
                <div className="space-y-1.5">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Roster Band
                  </label>
                  <select
                    value={activeBand?.id || ''}
                    onChange={(e) => setSelectedBandId(e.target.value)}
                    className="w-full min-w-0 truncate bg-black border border-zinc-800 text-[#FF9900] text-xs font-bold uppercase rounded-lg px-3 py-2.5 focus:outline-none focus:border-[#FF9900]"
                  >
                    {rosterBands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} {b.imprint ? `(${b.imprint})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="p-6 text-center bg-black border border-zinc-800 rounded-xl text-xs text-zinc-400">
                  Onboard a band onto your roster first to sync their community discography.
                </div>
              )}

              {/* Quick selection controls */}
              {!isLoading && candidates.length > 0 && (
                <div className="flex items-center justify-between gap-2 flex-wrap border-b border-zinc-900 pb-2.5">
                  <span className="text-[10px] text-zinc-400 tabular-nums">
                    {candidates.length} community {candidates.length === 1 ? 'release' : 'releases'} found ·{' '}
                    <span className="text-[#FF9900] font-bold">{selectedIds.size} selected</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          new Set(selectableCandidates.map((c) => c.source_release_id))
                        )
                      }
                      className="px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-bold text-zinc-300 uppercase cursor-pointer whitespace-nowrap"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          new Set(
                            selectableCandidates
                              .filter((c) => c.isImprintMatch)
                              .map((c) => c.source_release_id)
                          )
                        )
                      }
                      className="px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-bold text-[#FF9900] uppercase cursor-pointer whitespace-nowrap"
                    >
                      Imprint Matches
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-bold text-zinc-400 uppercase cursor-pointer whitespace-nowrap"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {/* Candidates List */}
              {isLoading ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
                  <Loader2 className="w-5 h-5 text-[#FF9900] animate-spin" />
                  <span>Scanning community discography &amp; imprint tags...</span>
                </div>
              ) : activeBand && candidates.length === 0 ? (
                <div className="py-8 px-4 text-center bg-black border border-zinc-800 rounded-xl space-y-1.5">
                  <Disc className="w-6 h-6 text-zinc-600 mx-auto" />
                  <div className="text-xs font-bold text-zinc-300">
                    No seeded community discography entries found for {activeBand.name}.
                  </div>
                  <div className="text-[10.5px] text-zinc-500">
                    Use &quot;+ Add Release&quot; in Catalog to register new masters or pressings directly.
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {candidates.map((cand) => {
                    const alreadyInCatalog = isAlreadyImported(cand);
                    const isChecked = alreadyInCatalog || selectedIds.has(cand.source_release_id);
                    return (
                      <button
                        key={cand.source_release_id}
                        type="button"
                        disabled={alreadyInCatalog}
                        onClick={() => toggleCandidate(cand.source_release_id)}
                        className={`w-full p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                          alreadyInCatalog
                            ? 'bg-zinc-950/50 border-zinc-800/70 opacity-75 cursor-default'
                            : isChecked
                            ? 'bg-[#FF9900]/10 border-[#FF9900] cursor-pointer'
                            : 'bg-black border-zinc-800 hover:border-zinc-700 cursor-pointer'
                        }`}
                      >
                        {/* Checkbox */}
                        <div
                          className={`w-5 h-5 rounded flex items-center justify-center border shrink-0 ${
                            alreadyInCatalog
                              ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-400'
                              : isChecked
                              ? 'bg-[#FF9900] border-[#FF9900] text-black'
                              : 'bg-zinc-950 border-zinc-700 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>

                        {/* Cover Art */}
                        <div className="w-12 h-12 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {cand.cover_url ? (
                            <img
                              src={cand.cover_url}
                              alt={cand.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Disc className="w-5 h-5 text-[#FF9900]/70" />
                          )}
                        </div>

                        {/* Release Info */}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-white uppercase truncate">
                              {cand.title}
                            </span>
                            {cand.year && (
                              <span className="text-[10px] font-bold text-[#FF9900] tabular-nums shrink-0">
                                {cand.year}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-zinc-400 flex items-center gap-2 flex-wrap">
                            <span>{cand.type}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{cand.tracks.length} tracks</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-zinc-300 truncate max-w-[200px]">
                              {cand.label_tag || 'Unlabeled / Independent'}
                            </span>
                          </div>
                        </div>

                        {/* Status Badge */}
                        <div className="shrink-0">
                          {alreadyInCatalog ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/40 text-[9px] font-bold text-emerald-300 uppercase inline-flex items-center gap-1 whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3" /> In Catalog
                            </span>
                          ) : cand.isImprintMatch ? (
                            <span className="px-2 py-0.5 rounded bg-amber-950/50 border border-[#FF9900]/40 text-[9px] font-bold text-[#FF9900] uppercase whitespace-nowrap">
                              Imprint Match
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[9px] font-bold text-zinc-400 uppercase whitespace-nowrap">
                              Optional Reissue
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-zinc-900 bg-black flex items-center justify-between gap-3 shrink-0 font-mono">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10.5px] font-bold text-zinc-300 uppercase cursor-pointer whitespace-nowrap"
              >
                {postOnboardContext ? 'Done / Skip' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isImporting || selectedIds.size === 0 || !activeBand}
                onClick={handleImportSelected}
                className="px-4 py-2 rounded-lg bg-[#FF9900] hover:bg-orange-400 text-black font-black text-[10.5px] uppercase inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Importing...
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" /> Import Selected ({selectedIds.size})
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
