import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardPaste,
  Copy,
  FileJson,
  Layers,
  MapPin,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CANONICAL_SHOW_JSON_TEMPLATE,
  deriveTourBatchFromImportedShows,
  parseShowImportJson,
  type NormalizedShowImport,
} from './showJsonImportUtils';
import {
  buildShowImportPreview,
  type ShowImportDiffEntry,
} from './showJsonImportDiff';
import type { VenueLocationLike } from '../../../utils/venueAddressUtils';

export interface ShowJsonImportPanelTheme {
  accentText: string;
  accentSoftText: string;
  focusBorder: string;
  pillActive: string;
  primaryBtn: string;
}

export interface ShowJsonImportPanelProps {
  activeTab: 'single' | 'tour';
  canSwitchToTour: boolean;
  existingTourStopsCount: number;
  existingShows?: Array<Record<string, any>>;
  existingVenues?: VenueLocationLike[];
  theme: ShowJsonImportPanelTheme;
  onApplySingle: (show: NormalizedShowImport, diffEntry?: ShowImportDiffEntry) => void;
  onApplyTourBatch: (
    shows: NormalizedShowImport[],
    mode: 'append' | 'replace',
    diffEntries?: ShowImportDiffEntry[]
  ) => void;
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
}

function renderStatusBadge(entry: ShowImportDiffEntry) {
  if (entry.status === 'new') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-[9px] font-mono font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
        New
      </span>
    );
  }
  if (entry.status === 'update') {
    const count = entry.changedFields.length;
    const label =
      count > 0
        ? `Update (${count} ${count === 1 ? 'field' : 'fields'})`
        : 'Update (venue)';
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-300 text-[9px] font-mono font-bold uppercase tracking-wider whitespace-nowrap shrink-0 tabular-nums">
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-white/[0.08] bg-white/[0.04] text-zinc-400 text-[9px] font-mono font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
      Unchanged
    </span>
  );
}

export const ShowJsonImportPanel: React.FC<ShowJsonImportPanelProps> = ({
  activeTab,
  canSwitchToTour,
  existingTourStopsCount,
  existingShows = [],
  existingVenues = [],
  theme,
  onApplySingle,
  onApplyTourBatch,
  onClose,
  triggerNotification,
}) => {
  const [rawJson, setRawJson] = useState('');
  const [selectedSingleIdx, setSelectedSingleIdx] = useState(0);
  const [batchMergeMode, setBatchMergeMode] = useState<'append' | 'replace'>('append');
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [clipboardNotice, setClipboardNotice] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<'single' | 'tour' | null>(null);

  const parsedResult = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseShowImportJson(rawJson);
  }, [rawJson]);

  const diffPreview = useMemo(() => {
    if (!parsedResult?.ok || parsedResult.shows.length === 0) return null;
    return buildShowImportPreview(parsedResult.shows, existingShows, existingVenues);
  }, [parsedResult, existingShows, existingVenues]);

  const mergedShows = useMemo(() => {
    if (diffPreview) {
      return diffPreview.items.map((item) => item.mergedImport);
    }
    return parsedResult?.shows || [];
  }, [diffPreview, parsedResult]);

  const batchPreview = useMemo(() => {
    if (!parsedResult?.ok || mergedShows.length === 0) return null;
    return deriveTourBatchFromImportedShows(mergedShows);
  }, [parsedResult, mergedShows]);

  const safeSingleIndex =
    parsedResult?.ok && parsedResult.shows.length > 0
      ? Math.min(selectedSingleIdx, parsedResult.shows.length - 1)
      : 0;

  const activeSingleDiff =
    diffPreview && diffPreview.items.length > 0 ? diffPreview.items[safeSingleIndex] : null;

  const activeSingleShow =
    activeSingleDiff?.mergedImport ??
    (parsedResult?.ok && parsedResult.shows.length > 0
      ? parsedResult.shows[safeSingleIndex]
      : null);

  const resetPendingConfirm = () => {
    if (pendingConfirm !== null) setPendingConfirm(null);
  };

  const handlePasteFromClipboard = async () => {
    setClipboardNotice('');
    resetPendingConfirm();
    try {
      if (!navigator?.clipboard?.readText) {
        setClipboardNotice('Clipboard read unavailable here — press Ctrl/Cmd+V inside the box.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardNotice('Clipboard is empty.');
        return;
      }
      setRawJson(text);
      setSelectedSingleIdx(0);
    } catch {
      setClipboardNotice('Browser blocked clipboard access — press Ctrl/Cmd+V inside the box.');
    }
  };

  const handleCopyTemplate = async () => {
    const formatted = JSON.stringify(CANONICAL_SHOW_JSON_TEMPLATE, null, 2);
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(formatted);
        setCopiedTemplate(true);
        setTimeout(() => setCopiedTemplate(false), 1800);
        triggerNotification?.('Copied canonical show JSON template to clipboard.');
        return;
      }
    } catch {
      // Fallback: insert template directly into textarea if clipboard write is blocked
    }
    setRawJson(formatted);
    setSelectedSingleIdx(0);
    resetPendingConfirm();
    triggerNotification?.('Loaded canonical show JSON template into the editor.');
  };

  const isMultipleShows = Boolean(parsedResult?.ok && parsedResult.shows.length > 1);
  const allWarnings = useMemo(() => {
    const merged: string[] = [];
    if (parsedResult?.warnings) merged.push(...parsedResult.warnings);
    if (activeTab === 'tour' && batchPreview?.warnings) {
      merged.push(...batchPreview.warnings);
    }
    return merged;
  }, [parsedResult, activeTab, batchPreview]);

  const executeApplySingle = () => {
    if (!activeSingleShow) return;
    setPendingConfirm(null);
    onApplySingle(activeSingleShow, activeSingleDiff ?? undefined);
  };

  const executeApplyTour = () => {
    if (!parsedResult?.ok || mergedShows.length === 0) return;
    setPendingConfirm(null);
    onApplyTourBatch(mergedShows, batchMergeMode, diffPreview?.items);
  };

  const requestApplySingle = () => {
    if (!activeSingleShow) return;
    if (activeSingleDiff && (activeSingleDiff.status === 'update' || activeSingleDiff.willUpdateVenueAddress)) {
      setPendingConfirm('single');
      return;
    }
    executeApplySingle();
  };

  const requestApplyTour = () => {
    if (!parsedResult?.ok || mergedShows.length === 0) return;
    if (
      diffPreview &&
      (diffPreview.updateCount > 0 ||
        diffPreview.venueStubUpdateCount > 0 ||
        diffPreview.unchangedCount > 0)
    ) {
      setPendingConfirm('tour');
      return;
    }
    executeApplyTour();
  };

  return (
    <div
      data-testid="show-json-import-panel"
      className="border-b border-white/[0.08] bg-[#0a0a0d] shrink-0 flex flex-col max-h-[65vh] min-h-0 overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-3 overflow-y-auto min-h-0 flex-1 space-y-2.5">
        {/* Header Row */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileJson className={`w-4 h-4 shrink-0 ${theme.accentText}`} />
              <h4 className="text-xs font-mono font-bold text-white tracking-wide">
                Paste JSON / Auto-Fill
              </h4>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Smart upsert by id or title + date + city/state. Null fields never erase values. Works completely offline.
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handlePasteFromClipboard}
              className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.09] text-zinc-200 font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <ClipboardPaste className={`w-3.5 h-3.5 ${theme.accentText}`} />
              <span>Paste</span>
            </button>
            <button
              type="button"
              onClick={handleCopyTemplate}
              className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.09] text-zinc-300 hover:text-white font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedTemplate ? (
                <>
                  <Check className={`w-3.5 h-3.5 ${theme.accentText}`} />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Copy Template</span>
                </>
              )}
            </button>
            {rawJson.trim().length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setRawJson('');
                  setSelectedSingleIdx(0);
                  setClipboardNotice('');
                  setPendingConfirm(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.09] text-zinc-400 hover:text-zinc-200 font-mono text-[11px] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close JSON importer"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {clipboardNotice && (
          <div className="text-[11px] font-mono text-zinc-400">
            {clipboardNotice}
          </div>
        )}

        {/* JSON Input Area */}
        <textarea
          rows={4}
          value={rawJson}
          onChange={(e) => {
            setRawJson(e.target.value);
            setSelectedSingleIdx(0);
            resetPendingConfirm();
            if (clipboardNotice) setClipboardNotice('');
          }}
          spellCheck={false}
          aria-label="Show JSON payload"
          placeholder={`{\n  "title": "Headliner / Event Title",\n  "date": "2027-01-09",\n  "venue_name": "The Albatross",\n  "city": "Jacksonville",\n  "state": "FL",\n  "support_lineup": ["Band 1", "Band 2"]\n}`}
          className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg p-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none ${theme.focusBorder} resize-y`}
        />

        {/* Live Parse Status & Diff-Merge Preview */}
        {parsedResult && !parsedResult.ok && (
          <div
            role="alert"
            className="px-3 py-2 rounded-lg bg-rose-950/35 border border-rose-500/35 text-rose-200 font-mono text-[11px] flex items-start gap-2"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
            <span className="break-words">{parsedResult.error}</span>
          </div>
        )}

        {parsedResult?.ok && activeSingleShow && diffPreview && (
          <div className="space-y-2">
            <div className="px-3 py-2.5 rounded-lg bg-[#070709] border border-white/[0.08] space-y-2">
              {/* Summary Header + Diff Tally */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-200 flex-wrap tabular-nums">
                  <span className={`font-bold ${theme.accentSoftText}`}>
                    {parsedResult.shows.length}{' '}
                    {parsedResult.shows.length === 1 ? 'entry' : 'entries'}
                  </span>
                  <span className="text-zinc-700" aria-hidden="true">·</span>
                  {diffPreview.newCount > 0 && (
                    <span className="text-emerald-300 font-semibold">
                      {diffPreview.newCount} New
                    </span>
                  )}
                  {diffPreview.updateCount > 0 && (
                    <span className="text-amber-300 font-semibold">
                      {diffPreview.updateCount} Update
                    </span>
                  )}
                  {diffPreview.unchangedCount > 0 && (
                    <span className="text-zinc-400">
                      {diffPreview.unchangedCount} Unchanged
                    </span>
                  )}
                  {(diffPreview.venueFillCount > 0 || diffPreview.venueStubUpdateCount > 0) && (
                    <>
                      <span className="text-zinc-700" aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-zinc-300 text-[10px]">
                        <MapPin className="w-3 h-3 text-zinc-400" />
                        {diffPreview.venueFillCount > 0 &&
                          `${diffPreview.venueFillCount} addr filled`}
                        {diffPreview.venueFillCount > 0 && diffPreview.venueStubUpdateCount > 0 && ', '}
                        {diffPreview.venueStubUpdateCount > 0 &&
                          `${diffPreview.venueStubUpdateCount} venue stub${diffPreview.venueStubUpdateCount === 1 ? '' : 's'} to update`}
                      </span>
                    </>
                  )}
                </div>

                {/* Append vs Replace toggle when adding into an already-populated Tour Batch */}
                {(activeTab === 'tour' || isMultipleShows) &&
                  canSwitchToTour &&
                  existingTourStopsCount > 0 && (
                    <div className="inline-flex items-center rounded-md bg-[#111116] border border-white/[0.09] p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setBatchMergeMode('append');
                          resetPendingConfirm();
                        }}
                        className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold transition cursor-pointer whitespace-nowrap ${
                          batchMergeMode === 'append'
                            ? theme.pillActive
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Append ({existingTourStopsCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBatchMergeMode('replace');
                          resetPendingConfirm();
                        }}
                        className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold transition cursor-pointer whitespace-nowrap ${
                          batchMergeMode === 'replace'
                            ? theme.pillActive
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Replace
                      </button>
                    </div>
                  )}
              </div>

              {/* Single Entry Diff Row */}
              {!isMultipleShows && activeSingleDiff && (
                <div className="pt-1.5 border-t border-white/[0.06] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0 text-[11px] font-mono tabular-nums">
                      {renderStatusBadge(activeSingleDiff)}
                      <span className="text-white font-semibold truncate max-w-[240px]">
                        {activeSingleShow.isMultiDayFest && activeSingleShow.packageName
                          ? activeSingleShow.packageName
                          : activeSingleShow.title || 'Untitled Show'}
                      </span>
                      {activeSingleShow.date && (
                        <>
                          <span className="text-zinc-700" aria-hidden="true">·</span>
                          <span className="text-zinc-300">
                            {activeSingleShow.date}
                            {activeSingleShow.endDate ? ` to ${activeSingleShow.endDate}` : ''}
                          </span>
                        </>
                      )}
                    </div>
                    {(activeSingleShow.venueName || activeSingleShow.city) && (
                      <span className="text-[10px] font-mono text-zinc-400 truncate max-w-[260px]">
                        {[
                          activeSingleShow.venueName,
                          [activeSingleShow.city, activeSingleShow.state].filter(Boolean).join(', '),
                        ]
                          .filter(Boolean)
                          .join(' — ')}
                      </span>
                    )}
                  </div>

                  {/* Changing fields list */}
                  {activeSingleDiff.changedFields.length > 0 && (
                    <div className="text-[10px] font-mono text-amber-200/90 flex items-center gap-1.5 flex-wrap">
                      <span className="text-zinc-500">Will update:</span>
                      <span>{activeSingleDiff.changedFields.join(', ')}</span>
                    </div>
                  )}

                  {/* Bidirectional address notice */}
                  {(activeSingleDiff.filledAddressFromVenue || activeSingleDiff.willUpdateVenueAddress) && (
                    <div className="text-[10px] font-mono text-zinc-300 flex items-center gap-1.5 flex-wrap">
                      <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                      {activeSingleDiff.filledAddressFromVenue && (
                        <span>
                          Filled street_address from venue stub: {activeSingleDiff.effectiveStreetAddress}
                        </span>
                      )}
                      {activeSingleDiff.willUpdateVenueAddress && (
                        <span>
                          Will backfill venue stub address: {activeSingleDiff.effectiveStreetAddress}
                        </span>
                      )}
                    </div>
                  )}

                  {activeSingleDiff.status === 'unchanged' && (
                    <div className="text-[10px] font-mono text-zinc-500">
                      Matches existing record ({activeSingleDiff.matchedBy}) — no populated fields will change.
                    </div>
                  )}
                </div>
              )}

              {/* Multi-entry Diff Preview List */}
              {isMultipleShows && (
                <div className="pt-1.5 border-t border-white/[0.06] space-y-1 max-h-40 overflow-y-auto pr-1">
                  {diffPreview.items.map((entry) => {
                    const item = entry.mergedImport;
                    const isPicked = activeTab === 'single' && entry.index === safeSingleIndex;
                    return (
                      <button
                        key={`json-preview-${entry.index}`}
                        type="button"
                        onClick={() => {
                          setSelectedSingleIdx(entry.index);
                          resetPendingConfirm();
                        }}
                        className={`w-full text-left px-2 py-1.5 rounded-md text-[10px] font-mono transition cursor-pointer tabular-nums border ${
                          isPicked
                            ? 'bg-white/[0.07] border-white/[0.12] text-white'
                            : 'bg-[#0d0d11] border-transparent text-zinc-300 hover:bg-white/[0.04] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {renderStatusBadge(entry)}
                            <span className="text-zinc-500 shrink-0">#{entry.index + 1}</span>
                            <span className={`${theme.accentSoftText} shrink-0`}>
                              {item.date || 'No date'}
                            </span>
                            <span className="text-zinc-700 shrink-0">·</span>
                            <span className="truncate font-semibold">
                              {item.title || 'Untitled'}
                            </span>
                          </div>
                          <span className="text-zinc-400 truncate shrink-0 max-w-[38%]">
                            {[item.venueName, [item.city, item.state].filter(Boolean).join(', ')]
                              .filter(Boolean)
                              .join(' — ') || 'Location TBD'}
                          </span>
                        </div>
                        {(entry.changedFields.length > 0 ||
                          entry.filledAddressFromVenue ||
                          entry.willUpdateVenueAddress) && (
                          <div className="mt-1 pl-0.5 text-[9px] text-zinc-400 flex items-center gap-1.5 flex-wrap">
                            {entry.changedFields.length > 0 && (
                              <span className="text-amber-200/85">
                                Changes: {entry.changedFields.join(', ')}
                              </span>
                            )}
                            {entry.filledAddressFromVenue && (
                              <span className="text-zinc-300">· addr from venue</span>
                            )}
                            {entry.willUpdateVenueAddress && (
                              <span className="text-zinc-300">· updates venue stub</span>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Non-fatal warnings */}
            {allWarnings.length > 0 && (
              <div className="px-3 py-2 rounded-lg bg-amber-950/35 border border-amber-500/35 text-amber-200 font-mono text-[10px] space-y-0.5">
                {allWarnings.slice(0, 3).map((warn, i) => (
                  <div key={`json-warn-${i}`} className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                    <span>{warn}</span>
                  </div>
                ))}
                {allWarnings.length > 3 && (
                  <div className="text-amber-300/80 pl-4.5">
                    + {allWarnings.length - 3} additional notice{allWarnings.length - 3 === 1 ? '' : 's'}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pinned Apply Action / Confirm Footer */}
      {parsedResult?.ok && activeSingleShow && diffPreview && (
        <div className="px-4 sm:px-5 py-2.5 border-t border-white/[0.08] bg-[#0d0d11] shrink-0 flex items-center justify-between gap-2 flex-wrap">
          {pendingConfirm ? (
            <>
              <div className="text-[11px] font-mono text-zinc-200 flex items-center gap-1.5 flex-wrap tabular-nums">
                <span className="text-amber-300 font-bold">Confirm merge:</span>
                {pendingConfirm === 'single' && activeSingleDiff ? (
                  <span>
                    {activeSingleDiff.changedFields.length > 0
                      ? `Update ${activeSingleDiff.changedFields.length} ${
                          activeSingleDiff.changedFields.length === 1 ? 'field' : 'fields'
                        } (${activeSingleDiff.changedFields.join(', ')})`
                      : 'Keep existing fields'}
                    {activeSingleDiff.willUpdateVenueAddress ? ' & backfill venue stub address' : ''}
                  </span>
                ) : (
                  <span>
                    {diffPreview.newCount} new, {diffPreview.updateCount} update,{' '}
                    {diffPreview.unchangedCount} unchanged
                    {diffPreview.venueStubUpdateCount > 0
                      ? `, ${diffPreview.venueStubUpdateCount} venue stub${
                          diffPreview.venueStubUpdateCount === 1 ? '' : 's'
                        }`
                      : ''}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.10] text-zinc-300 font-mono text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={pendingConfirm === 'single' ? executeApplySingle : executeApplyTour}
                  className={`px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${theme.primaryBtn}`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirm & Apply</span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-end gap-2 flex-wrap w-full">
              {activeTab === 'single' ? (
                <>
                  {isMultipleShows && canSwitchToTour ? (
                    <>
                      <button
                        type="button"
                        onClick={requestApplySingle}
                        className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.10] text-zinc-200 font-mono text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Fill Single Show (#{safeSingleIndex + 1})
                      </button>
                      <button
                        type="button"
                        onClick={requestApplyTour}
                        className={`px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${theme.primaryBtn}`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>
                          {existingTourStopsCount > 0 && batchMergeMode === 'append'
                            ? `Merge ${parsedResult.shows.length} into Tour Batch`
                            : `Import ${parsedResult.shows.length} to Tour Batch`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={requestApplySingle}
                      className={`px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${theme.primaryBtn}`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {activeSingleDiff?.status === 'update'
                          ? `Review & Merge (${activeSingleDiff.changedFields.length || 1})`
                          : isMultipleShows
                          ? `Auto-Fill Single Show (#${safeSingleIndex + 1})`
                          : 'Auto-Fill Single Show'}
                      </span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  {!isMultipleShows && (
                    <button
                      type="button"
                      onClick={requestApplySingle}
                      className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.10] text-zinc-200 font-mono text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Switch & Fill Single Show
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={requestApplyTour}
                    className={`px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${theme.primaryBtn}`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {parsedResult.shows.length === 1
                        ? 'Add / Merge Stop'
                        : existingTourStopsCount > 0 && batchMergeMode === 'append'
                        ? `Merge ${parsedResult.shows.length} into Tour Batch`
                        : `Review & Import (${parsedResult.shows.length})`}
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
