import React, { useState } from 'react';
import { X, Upload, Sparkles, Check, Plus, Trash2, MapPin, Calendar, Building2, FileText } from 'lucide-react';
import { getSupabase } from '../../../supabase';
import { authFetch } from '../../../utils/apiConfig';
import {
  ItineraryDateOrder,
  ParsedItineraryStopDraft,
  matchDraftStopsWithVenues,
  parseItineraryText,
} from '../../../lib/itineraryImporter';
import { useLocalePreferences } from '../../../utils/localePreferences';
import { normalizeCountryCode } from '../../../constants/location';

export type DraftImportedStop = ParsedItineraryStopDraft;

interface ItineraryImporterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onCommitStops: (drafts: ParsedItineraryStopDraft[]) => Promise<void> | void;
  title?: string;
  triggerNotification?: (msg: string) => void;
}

export const ItineraryImporterDrawer: React.FC<ItineraryImporterDrawerProps> = ({
  isOpen,
  onClose,
  onCommitStops,
  title = 'Import Dates from Text or Flyer',
  triggerNotification = () => {},
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const [dateOrder, setDateOrder] = useState<ItineraryDateOrder>(() =>
    normalizeCountryCode(localePrefs.country) === 'US' ? 'MDY' : 'DMY'
  );
  const [rawText, setRawText] = useState('');
  const [drafts, setDrafts] = useState<ParsedItineraryStopDraft[]>([]);
  const [isParsingFlyer, setIsParsingFlyer] = useState(false);
  const [isMatchingVenues, setIsMatchingVenues] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [flyerStatusMsg, setFlyerStatusMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleParseText = async () => {
    const parsed = parseItineraryText(rawText, new Date().getFullYear(), dateOrder);
    if (parsed.length === 0) {
      triggerNotification('No valid dates/cities recognized. Check line format (e.g. "14 Jun - Berlin, DE - SO36" or "03/12 - Denver, CO - The Roxy").');
      return;
    }

    setIsMatchingVenues(true);
    try {
      const supabase = getSupabase();
      const matched = await matchDraftStopsWithVenues(supabase, parsed);
      setDrafts(matched);
      const matchedCount = matched.filter((d) => Boolean(d.matchedVenue)).length;
      triggerNotification(`Parsed ${matched.length} stop${matched.length === 1 ? '' : 's'} (${matchedCount} matched to venues DB).`);
    } finally {
      setIsMatchingVenues(false);
    }
  };

  const handleFlyerUpload = async (file: File) => {
    if (!file) return;
    setIsParsingFlyer(true);
    setFlyerStatusMsg(null);
    try {
      const base64DataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      const res = await authFetch('/api/routing/parse-flyer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: base64DataUrl,
          mimeType: file.type || 'image/jpeg',
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `Flyer parse failed (${res.status})`);
      }

      const extracted: ParsedItineraryStopDraft[] = (json.stops || []).map((s: any, idx: number) => ({
        id: `flyer-stop-${idx + 1}-${Date.now()}`,
        selected: true,
        date: s.date || new Date().toISOString().split('T')[0],
        city: s.city || 'TBD',
        state_province: s.state_province || s.stateOrCountry || '',
        country: s.country ? normalizeCountryCode(s.country) : undefined,
        venue_name: s.venue_name || s.venueName || 'Venue TBD',
        rawLine: `${s.date || ''} - ${s.city || ''} - ${s.venue_name || s.venueName || ''}`,
        matchedVenue: null,
      }));

      if (extracted.length === 0) {
        setFlyerStatusMsg('No routing rows extracted from flyer. Paste tour dates directly on the left.');
        return;
      }

      const supabase = getSupabase();
      const matched = await matchDraftStopsWithVenues(supabase, extracted);
      setDrafts(matched);
      setFlyerStatusMsg(`Extracted ${matched.length} dates from "${file.name}". Review and confirm below.`);
    } catch (err: any) {
      setFlyerStatusMsg(err?.message || 'Unable to scan flyer automatically. Paste dates directly below.');
      triggerNotification('Flyer extraction unavailable — paste date lines manually to continue.');
    } finally {
      setIsParsingFlyer(false);
    }
  };

  const handleUpdateDraft = (id: string, field: keyof ParsedItineraryStopDraft, val: any) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, [field]: val } : d)));
  };

  const handleCommitSelected = async () => {
    const selected = drafts.filter((d) => d.selected && (d.city || d.venue_name));
    if (selected.length === 0) {
      triggerNotification('Select at least one parsed stop before committing.');
      return;
    }
    setIsCommitting(true);
    try {
      await onCommitStops(selected);
      setDrafts([]);
      setRawText('');
      onClose();
    } finally {
      setIsCommitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm">
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#09090b] border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#121216] border-b border-zinc-800 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-mono font-black uppercase tracking-widest text-[#00ffcc]">
              No-Friction Route Seeding
            </span>
            <h2 className="text-base font-black text-white uppercase tracking-wide">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-[#18181b] border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Raw Text Importer */}
            <div className="bg-[#18181b] border border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-mono font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#00ffcc]" /> Paste Routing Text
                </label>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-md border border-zinc-800 bg-[#09090b] p-0.5 text-[10px] font-mono">
                    <button
                      type="button"
                      onClick={() => setDateOrder('MDY')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        dateOrder === 'MDY' ? 'bg-[#00ffcc] text-black font-black' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      MM/DD
                    </button>
                    <button
                      type="button"
                      onClick={() => setDateOrder('DMY')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        dateOrder === 'DMY' ? 'bg-[#00ffcc] text-black font-black' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      DD/MM
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setRawText(
                        dateOrder === 'DMY'
                          ? '12.03.2026 - Berlin, DE - SO36\n14 Jun 2026 - London, UK - The Underworld\n2026-06-18 | Paris, FR | Glazart'
                          : '03/12 - Denver, CO - The Roxy\n14 Jun 2026 - Berlin, DE - SO36\nJun 18 Fort Wayne IN · Century Music Hall'
                      )
                    }
                    className="text-[10px] font-mono text-[#A855F7] hover:underline cursor-pointer"
                  >
                    Insert Example
                  </button>
                </div>
              </div>
              <textarea
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'12.03.2026 - Berlin, DE - SO36\n14 Jun 2026 - London, UK - The Underworld\n03/12 - Denver, CO - The Roxy'}
                className="w-full bg-[#09090b] border border-zinc-800 rounded-lg p-3 text-xs font-mono text-white focus:outline-none focus:border-[#00ffcc]"
              />
              <button
                type="button"
                disabled={isMatchingVenues || !rawText.trim()}
                onClick={handleParseText}
                className="w-full py-2.5 rounded-lg bg-[#00ffcc] hover:brightness-110 text-black font-mono font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {isMatchingVenues ? 'Matching Venues...' : 'Parse Routing Text & Match Venues'}
              </button>
            </div>

            {/* Flyer Image / PDF Uploader */}
            <div className="bg-[#18181b] border border-zinc-800 rounded-xl p-4 space-y-3 flex flex-col justify-between">
              <div className="space-y-1.5">
                <span className="text-xs font-mono font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-[#A855F7]" /> Upload Tour Flyer (Image or PDF)
                </span>
                <p className="text-xs text-zinc-400">
                  Extract multi-date routing directly from a poster image or PDF routing sheet and match venues automatically.
                </p>
              </div>

              <label className="flex-1 min-h-[120px] border-2 border-dashed border-zinc-700 hover:border-[#A855F7] bg-[#09090b] rounded-xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
                <Upload className="w-6 h-6 text-[#A855F7] mb-2" />
                <span className="text-xs font-mono font-bold text-white uppercase">
                  {isParsingFlyer ? 'Extracting Tour Dates...' : 'Select Flyer Image or PDF'}
                </span>
                <span className="text-[11px] text-zinc-500 mt-1">PNG, JPG, WEBP, or PDF</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  disabled={isParsingFlyer}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFlyerUpload(f);
                  }}
                  className="hidden"
                />
              </label>

              {flyerStatusMsg && (
                <p className="text-[11px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                  {flyerStatusMsg}
                </p>
              )}
            </div>
          </div>

          {/* Editable Preview Table */}
          {drafts.length > 0 && (
            <div className="bg-[#121216] border border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-mono font-black uppercase tracking-widest text-white">
                  Editable Draft Stops ({drafts.filter((d) => d.selected).length}/{drafts.length} selected)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setDrafts((prev) => [
                      ...prev,
                      {
                        id: `manual-${Date.now()}`,
                        selected: true,
                        date: new Date().toISOString().split('T')[0],
                        city: '',
                        state_province: '',
                        venue_name: '',
                        rawLine: '',
                        matchedVenue: null,
                      },
                    ])
                  }
                  className="px-2.5 py-1 rounded bg-[#18181b] border border-zinc-700 text-[#00ffcc] text-[10px] font-mono font-bold uppercase flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Row
                </button>
              </div>

              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                {drafts.map((row) => (
                  <div
                    key={row.id}
                    className={`p-2.5 rounded-lg border grid grid-cols-12 gap-2 items-center ${
                      row.selected ? 'bg-[#18181b] border-zinc-700' : 'bg-[#09090b] border-zinc-900 opacity-50'
                    }`}
                  >
                    <div className="col-span-1 flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => handleUpdateDraft(row.id, 'selected', !row.selected)}
                        className={`w-5 h-5 rounded border flex items-center justify-center cursor-pointer ${
                          row.selected ? 'bg-[#00ffcc] border-[#00ffcc] text-black' : 'bg-black border-zinc-700'
                        }`}
                      >
                        {row.selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </button>
                    </div>

                    <div className="col-span-11 sm:col-span-3 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <input
                        type="date"
                        value={row.date}
                        onChange={(e) => handleUpdateDraft(row.id, 'date', e.target.value)}
                        className="w-full bg-[#09090b] border border-zinc-800 rounded px-2 py-1.5 text-xs font-mono text-white"
                      />
                    </div>

                    <div className="col-span-7 sm:col-span-3 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <input
                        type="text"
                        value={row.city}
                        onChange={(e) => handleUpdateDraft(row.id, 'city', e.target.value)}
                        placeholder="City"
                        className="w-full bg-[#09090b] border border-zinc-800 rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>

                    <div className="col-span-5 sm:col-span-1">
                      <input
                        type="text"
                        value={row.state_province || row.country || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!row.state_province && row.country) {
                            handleUpdateDraft(row.id, 'country', val.toUpperCase());
                          } else {
                            handleUpdateDraft(row.id, 'state_province', val);
                          }
                        }}
                        placeholder="ST / CC"
                        title={row.country ? `Country: ${row.country}` : 'State / Region or Country Code'}
                        className="w-full bg-[#09090b] border border-zinc-800 rounded px-2 py-1.5 text-xs font-mono uppercase text-white"
                      />
                    </div>

                    <div className="col-span-10 sm:col-span-3 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <div className="w-full">
                        <input
                          type="text"
                          value={row.venue_name}
                          onChange={(e) => handleUpdateDraft(row.id, 'venue_name', e.target.value)}
                          placeholder="Venue Name"
                          className="w-full bg-[#09090b] border border-zinc-800 rounded px-2 py-1.5 text-xs text-white"
                        />
                        {row.matchedVenue && (
                          <span className="text-[9px] font-mono text-emerald-400 block mt-0.5">
                            Matched DB: {row.matchedVenue.name}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setDrafts((prev) => prev.filter((d) => d.id !== row.id))}
                        className="p-1.5 text-zinc-500 hover:text-[#E11D48] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#121216] border-t border-zinc-800 flex items-center justify-between gap-3">
          <span className="text-[11px] font-mono text-zinc-400">
            Commits selected dates directly to active routing &amp; live shows.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#18181b] border border-zinc-800 text-zinc-300 text-xs font-mono font-bold uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isCommitting || drafts.filter((d) => d.selected).length === 0}
              onClick={handleCommitSelected}
              className="px-5 py-2 rounded-lg bg-[#00ffcc] hover:brightness-110 text-black text-xs font-mono font-black uppercase cursor-pointer disabled:opacity-40"
            >
              {isCommitting ? 'Importing...' : `Commit ${drafts.filter((d) => d.selected).length} Stops`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ItineraryImporterDrawer;
