import React, { useMemo, useState, useEffect } from 'react';
import { ExternalLink, Copy, Calendar } from 'lucide-react';
import { UserProfile } from '../../../types';
import { openSafeExternalUrl } from '../../../utils/financeExport';
import { useLocalePreferences } from '../../../utils/localePreferences';

interface PromoterSettingsProps {
  shows?: any[];
  ticketingEventId?: string;
  triggerNotification?: (msg: string) => void;
  playLocalBeep?: (freq?: number, type?: OscillatorType, duration?: number) => void;
  userProfile?: UserProfile | null;
  setUserProfile?: React.Dispatch<React.SetStateAction<UserProfile | null>>;
}

export default function PromoterSettings({
  shows = [],
  ticketingEventId,
  triggerNotification = (msg) => console.log(msg),
  playLocalBeep = () => {},
  userProfile = null,
}: PromoterSettingsProps) {
  const { formatDate } = useLocalePreferences(null, userProfile);
  const selectableShows = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return (Array.isArray(shows) ? shows : [])
      .filter((s) => s && s.id && !s.is_community_show && !s.isCommunityShow && String(s.status || '').toLowerCase() !== 'canceled' && String(s.status || '').toLowerCase() !== 'cancelled')
      .sort((a, b) => {
        const da = String(a.date || a.show_date || '');
        const db = String(b.date || b.show_date || '');
        const aUpcoming = da >= todayIso ? 0 : 1;
        const bUpcoming = db >= todayIso ? 0 : 1;
        if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming;
        return da.localeCompare(db);
      });
  }, [shows]);

  const [selectedShowId, setSelectedShowId] = useState<string>(() => {
    if (ticketingEventId && ticketingEventId !== 'demo-sandbox') return ticketingEventId;
    return selectableShows[0]?.id ? String(selectableShows[0].id) : '';
  });

  useEffect(() => {
    if (ticketingEventId && ticketingEventId !== 'demo-sandbox') {
      setSelectedShowId(ticketingEventId);
      return;
    }
    if (selectableShows.length > 0 && !selectableShows.some((s) => String(s.id) === selectedShowId)) {
      setSelectedShowId(String(selectableShows[0].id));
    } else if (selectableShows.length === 0 && selectedShowId) {
      setSelectedShowId('');
    }
  }, [selectableShows, ticketingEventId, selectedShowId]);

  const shopLink = selectedShowId
    ? `${window.location.origin}/pay?show_id=${encodeURIComponent(selectedShowId)}`
    : '';

  const handleCopyLink = async () => {
    if (!shopLink) return;
    try {
      await navigator.clipboard.writeText(shopLink);
      triggerNotification('✓ POS storefront link copied to clipboard.');
    } catch {
      triggerNotification('Select and copy the storefront link above.');
    }
    if (playLocalBeep) playLocalBeep(880, 'sine', 0.05);
  };

  return (
    <div className="space-y-4 p-4 bg-zinc-950/40 border border-zinc-900/60 rounded-xl font-mono text-zinc-300">
      <div className="space-y-3">
        <div className="space-y-1">
          <span className="text-[10px] text-amber-400 font-bold uppercase tracking-wider block">
            Public Venue Storefront Gateway URI
          </span>
          <p className="text-[11px] text-zinc-400 font-sans leading-normal">
            Select an active show to generate its direct self-checkout link for flyers, tickets, and QR displays. Configure payout channels under Payout Accounts above.
          </p>
        </div>

        {selectableShows.length > 0 ? (
          <>
            <div className="space-y-1 text-left">
              <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold block">
                Active Show / Event
              </label>
              <select
                value={selectedShowId}
                onChange={(e) => setSelectedShowId(e.target.value)}
                className="w-full bg-[#090b0e] border border-zinc-800 focus:border-amber-400 text-zinc-200 px-3 py-2 rounded-lg text-xs font-mono outline-none cursor-pointer"
              >
                {selectableShows.map((s) => {
                  const title = s.title || s.name || s.headliner || s.venue || 'Untitled Show';
                  const rawDate = s.date || s.show_date || '';
                  const dateLabel = rawDate ? formatDate(rawDate) : 'TBD';
                  const venueLabel = s.venue || s.venue_name || '';
                  return (
                    <option key={String(s.id)} value={String(s.id)}>
                      {title}{venueLabel ? ` — ${venueLabel}` : ''} ({dateLabel})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="w-full bg-black/80 border border-zinc-900 p-3 rounded-xl overflow-x-auto">
              <span className="text-xs text-amber-400/90 font-mono block whitespace-nowrap leading-none select-all">
                {shopLink}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex-1 py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-[10px] font-mono uppercase font-black rounded-lg tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>COPY POS STOREFRONT LINK</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void openSafeExternalUrl(shopLink, {
                    triggerNotification,
                    label: 'storefront gateway URL',
                  });
                  if (playLocalBeep) playLocalBeep(980, 'sine', 0.05);
                }}
                className="flex-1 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white text-[10px] font-mono uppercase font-black rounded-lg tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>VISIT PUBLIC GATEWAY</span>
              </button>
            </div>
          </>
        ) : (
          <div className="p-4 rounded-xl bg-black/50 border border-zinc-900 text-center space-y-1.5">
            <Calendar className="w-5 h-5 text-amber-400/70 mx-auto" />
            <p className="text-xs font-bold text-zinc-200">No Active Show Selected Yet</p>
            <p className="text-[11px] font-sans text-zinc-500">
              Create or publish a show in your Promoter Workspace to generate a live public POS checkout URL.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
