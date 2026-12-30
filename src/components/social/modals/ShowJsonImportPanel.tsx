import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  FileJson,
  Layers,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CANONICAL_SHOW_JSON_TEMPLATE,
  deriveTourBatchFromImportedShows,
  parseShowImportJson,
  type NormalizedShowImport,
} from './showJsonImportUtils';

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
  theme: ShowJsonImportPanelTheme;
  onApplySingle: (show: NormalizedShowImport) => void;
  onApplyTourBatch: (shows: NormalizedShowImport[], mode: 'append' | 'replace') => void;
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
}

export const ShowJsonImportPanel: React.FC<ShowJsonImportPanelProps> = ({
  activeTab,
  canSwitchToTour,
  existingTourStopsCount,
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

  const parsedResult = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseShowImportJson(rawJson);
  }, [rawJson]);

  const batchPreview = useMemo(() => {
    if (!parsedResult?.ok || parsedResult.shows.length === 0) return null;
    return deriveTourBatchFromImportedShows(parsedResult.shows);
  }, [parsedResult]);

  const safeSingleIndex =
    parsedResult?.ok && parsedResult.shows.length > 0
      ? Math.min(selectedSingleIdx, parsedResult.shows.length - 1)
      : 0;

  const activeSingleShow =
    parsedResult?.ok && parsedResult.shows.length > 0
      ? parsedResult.shows[safeSingleIndex]
      : null;

  const handlePasteFromClipboard = async () => {
    setClipboardNotice('');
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
              Paste a single show object or an array of tour dates. Works completely offline.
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
            if (clipboardNotice) setClipboardNotice('');
          }}
          spellCheck={false}
          aria-label="Show JSON payload"
          placeholder={`{\n  "title": "Headliner / Event Title",\n  "date": "2027-01-09",\n  "venue_name": "The Albatross",\n  "city": "Jacksonville",\n  "state": "FL",\n  "support_lineup": ["Band 1", "Band 2"]\n}`}
          className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg p-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none ${theme.focusBorder} resize-y`}
        />

        {/* Live Parse Status & Preview */}
        {parsedResult && !parsedResult.ok && (
          <div
            role="alert"
            className="px-3 py-2 rounded-lg bg-rose-950/35 border border-rose-500/35 text-rose-200 font-mono text-[11px] flex items-start gap-2"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
            <span className="break-words">{parsedResult.error}</span>
          </div>
        )}

        {parsedResult?.ok && activeSingleShow && (
          <div className="space-y-2">
            {/* Unboxed Metadata Summary Line */}
            <div className="px-3 py-2 rounded-lg bg-[#070709] border border-white/[0.08] space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-200 flex-wrap tabular-nums">
                  <span className={`font-bold ${theme.accentSoftText}`}>
                    {parsedResult.shows.length}{' '}
                    {parsedResult.shows.length === 1 ? 'show ready' : 'shows ready'}
                  </span>
                  <span className="text-zinc-600" aria-hidden="true">·</span>
                  <span className="text-white font-semibold truncate max-w-[220px]">
                    {isMultipleShows
                      ? batchPreview?.headliner || activeSingleShow.title || 'Untitled Tour'
                      : activeSingleShow.isMultiDayFest && activeSingleShow.packageName
                      ? activeSingleShow.packageName
                      : activeSingleShow.title || 'Untitled Show'}
                  </span>
                  {!isMultipleShows && activeSingleShow.date && (
                    <>
                      <span className="text-zinc-600" aria-hidden="true">·</span>
                      <span>
                        {activeSingleShow.date}
                        {activeSingleShow.endDate ? ` to ${activeSingleShow.endDate}` : ''}
                      </span>
                    </>
                  )}
                  {!isMultipleShows && (activeSingleShow.venueName || activeSingleShow.city) && (
                    <>
                      <span className="text-zinc-600" aria-hidden="true">·</span>
                      <span className="text-zinc-400 truncate max-w-[240px]">
                        {[
                          activeSingleShow.venueName,
                          [activeSingleShow.city, activeSingleShow.state].filter(Boolean).join(', '),
                        ]
                          .filter(Boolean)
                          .join(' — ')}
                      </span>
                    </>
                  )}
                  {isMultipleShows && batchPreview && batchPreview.stops.length > 0 && (
                    <>
                      <span className="text-zinc-600" aria-hidden="true">·</span>
                      <span className="text-zinc-400">
                        {batchPreview.stops[0]?.show_date || 'Date TBD'}
                        {batchPreview.stops.length > 1 &&
                        batchPreview.stops[batchPreview.stops.length - 1]?.show_date
                          ? ` to ${batchPreview.stops[batchPreview.stops.length - 1].show_date}`
                          : ''}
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
                        onClick={() => setBatchMergeMode('append')}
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
                        onClick={() => setBatchMergeMode('replace')}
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

              {/* Extra detected fields summary (unboxed text with · separators) */}
              {!isMultipleShows && (
                <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1.5 flex-wrap">
                  {activeSingleShow.subgenres.length > 0 && (
                    <span>{activeSingleShow.subgenres.join(', ')}</span>
                  )}
                  {activeSingleShow.supportLineup.length > 0 && (
                    <>
                      {activeSingleShow.subgenres.length > 0 && (
                        <span className="text-zinc-700" aria-hidden="true">·</span>
                      )}
                      <span>
                        {activeSingleShow.supportLineup.length} support{' '}
                        {activeSingleShow.supportLineup.length === 1 ? 'act' : 'acts'}
                      </span>
                    </>
                  )}
                  {activeSingleShow.customTicketTiers.length > 0 && (
                    <>
                      <span className="text-zinc-700" aria-hidden="true">·</span>
                      <span>
                        {activeSingleShow.customTicketTiers.length} ticket{' '}
                        {activeSingleShow.customTicketTiers.length === 1 ? 'tier' : 'tiers'}
                      </span>
                    </>
                  )}
                  {activeSingleShow.sourceUrl && (
                    <>
                      <span className="text-zinc-700" aria-hidden="true">·</span>
                      <span>Source URL linked</span>
                    </>
                  )}
                  {activeSingleShow.notes && (
                    <>
                      <span className="text-zinc-700" aria-hidden="true">·</span>
                      <span>Notes included</span>
                    </>
                  )}
                </div>
              )}

              {/* Compact picker / preview list when multiple shows are detected */}
              {isMultipleShows && (
                <div className="pt-1 border-t border-white/[0.06] space-y-1 max-h-24 overflow-y-auto pr-1">
                  {parsedResult.shows.slice(0, 6).map((item, idx) => {
                    const isPicked = activeTab === 'single' && idx === safeSingleIndex;
                    return (
                      <button
                        key={`json-preview-${idx}`}
                        type="button"
                        onClick={() => setSelectedSingleIdx(idx)}
                        className={`w-full text-left px-2 py-1 rounded text-[10px] font-mono flex items-center justify-between gap-2 transition cursor-pointer tabular-nums ${
                          isPicked
                            ? 'bg-white/[0.08] text-white'
                            : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                        }`}
                      >
                        <span className="truncate">
                          <span className="text-zinc-500 mr-1.5">#{idx + 1}</span>
                          <span className={theme.accentSoftText}>{item.date || 'No date'}</span>
                          <span className="text-zinc-600 mx-1.5">·</span>
                          <span>{item.title || 'Untitled'}</span>
                        </span>
                        <span className="text-zinc-400 truncate shrink-0 max-w-[45%]">
                          {[item.venueName, [item.city, item.state].filter(Boolean).join(', ')]
                            .filter(Boolean)
                            .join(' — ') || 'Location TBD'}
                        </span>
                      </button>
                    );
                  })}
                  {parsedResult.shows.length > 6 && (
                    <div className="px-2 text-[10px] font-mono text-zinc-500 tabular-nums">
                      + {parsedResult.shows.length - 6} more stops in batch
                    </div>
                  )}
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

      {/* Pinned Apply Action Footer — always visible regardless of payload size or viewport height */}
      {parsedResult?.ok && activeSingleShow && (
        <div className="px-4 sm:px-5 py-2.5 border-t border-white/[0.08] bg-[#0d0d11] shrink-0 flex items-center justify-end gap-2 flex-wrap">
          {activeTab === 'single' ? (
            <>
              {isMultipleShows && canSwitchToTour ? (
                <>
                  <button
                    type="button"
                    onClick={() => onApplySingle(activeSingleShow)}
                    className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.10] text-zinc-200 font-mono text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Fill Single Show (#{safeSingleIndex + 1})
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyTourBatch(parsedResult.shows, batchMergeMode)}
                    className={`px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${theme.primaryBtn}`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {existingTourStopsCount > 0 && batchMergeMode === 'append'
                        ? `Append ${parsedResult.shows.length} to Tour Batch`
                        : `Import ${parsedResult.shows.length} to Tour Batch`}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onApplySingle(activeSingleShow)}
                  className={`px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${theme.primaryBtn}`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isMultipleShows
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
                  onClick={() => onApplySingle(activeSingleShow)}
                  className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.10] text-zinc-200 font-mono text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  Switch & Fill Single Show
                </button>
              )}
              <button
                type="button"
                onClick={() => onApplyTourBatch(parsedResult.shows, batchMergeMode)}
                className={`px-3.5 py-1.5 rounded-lg font-mono text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${theme.primaryBtn}`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {parsedResult.shows.length === 1
                    ? 'Add Stop to Tour Batch'
                    : existingTourStopsCount > 0 && batchMergeMode === 'append'
                    ? `Append ${parsedResult.shows.length} to Tour Batch`
                    : `Auto-Fill Tour Batch (${parsedResult.shows.length})`}
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
