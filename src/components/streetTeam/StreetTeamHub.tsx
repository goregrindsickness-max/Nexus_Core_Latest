import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  MapPin,
  Camera,
  CheckCircle2,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Plus,
  Search,
  Globe,
  RefreshCw,
  DollarSign,
  Flag,
  Send,
  Navigation,
  FileText,
  Sparkles,
  X,
  ExternalLink,
} from 'lucide-react';
import { authFetch, getApiEndpoint } from '../../utils/apiConfig';
import { compressImageViaCanvas, MAX_UPLOAD_SIZE_BYTES } from '../../lib/uploadGuard';
import { getSupabase } from '../../supabase';
import {
  SUPPORTED_CURRENCIES,
  formatMinorCurrency,
  formatTimeWithPreference,
  isZeroDecimalCurrency,
  normalizeCurrencyCode,
  toStripeMinorUnits,
  useLocalePreferences,
} from '../../utils/localePreferences';
import { COUNTRIES, normalizeCountryCode } from '../../constants/location';

export type StreetTeamCheckpointKey = 'pickup' | 'hourly_progress' | 'completion';

export interface StreetTeamCheckpointProof {
  photo_url: string;
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  captured_at: string;
  notes?: string | null;
}

export interface StreetTeamGig {
  id: string;
  poster_user_id: string;
  poster_entity_type: string;
  poster_entity_id?: string | null;
  poster_name: string;
  show_id?: string | null;
  title: string;
  city: string;
  state_province?: string | null;
  country?: string | null;
  target_zone: string;
  pickup_address: string;
  flyer_count: number;
  payout_amount_cents: number;
  currency?: string | null;
  perks_description?: string | null;
  status: 'awaiting_funding' | 'open' | 'claimed' | 'submitted' | 'approved' | 'disputed' | 'cancelled';
  runner_user_id?: string | null;
  runner_name?: string | null;
  claimed_at?: string | null;
  submitted_at?: string | null;
  auto_approve_at?: string | null;
  approved_at?: string | null;
  disputed_at?: string | null;
  dispute_reason?: string | null;
  order_id?: string | null;
  checkpoints?: Partial<Record<StreetTeamCheckpointKey, StreetTeamCheckpointProof>>;
  created_at?: string;
}

export interface StreetTeamGigPrefill {
  showId?: string;
  title?: string;
  city?: string;
  stateProvince?: string;
  country?: string;
  currency?: string;
  pickupAddress?: string;
  targetZone?: string;
}

export interface StreetTeamHubProps {
  mode?: 'promoter' | 'fan' | 'all';
  shows?: any[];
  currentUserId?: string;
  entityName?: string;
  posterEntityType?: 'promoter' | 'band' | 'profile';
  posterEntityId?: string;
  defaultCity?: string;
  defaultShowPostForm?: boolean;
  prefillGig?: StreetTeamGigPrefill | null;
  onClearPrefill?: () => void;
  onNotify?: (msg: string) => void;
}

const CHECKPOINT_META: Array<{
  key: StreetTeamCheckpointKey;
  step: string;
  label: string;
  helper: string;
}> = [
  {
    key: 'pickup',
    step: '01',
    label: 'Pickup Proof',
    helper: 'Photo of flyer stack at pickup location before starting the run.',
  },
  {
    key: 'hourly_progress',
    step: '02',
    label: 'Hourly Progress',
    helper: 'Mid-run photo showing posted flyers in the target zone.',
  },
  {
    key: 'completion',
    step: '03',
    label: 'Completion Proof',
    helper: 'Final spot photo. Starts the 48-hour promoter review & auto-release window.',
  },
];

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  awaiting_funding: {
    label: 'Awaiting Funding',
    className: 'bg-zinc-900 text-zinc-400 border-zinc-700',
  },
  open: {
    label: 'Open Run',
    className: 'bg-[#00ffcc]/10 text-[#00ffcc] border-[#00ffcc]/35',
  },
  claimed: {
    label: 'In Progress',
    className: 'bg-[#A855F7]/15 text-purple-300 border-[#A855F7]/40',
  },
  submitted: {
    label: 'Pending Review (48h)',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  approved: {
    label: 'Payout Released',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  disputed: {
    label: 'Disputed',
    className: 'bg-[#E11D48]/15 text-rose-300 border-[#E11D48]/40',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-zinc-900 text-zinc-500 border-zinc-800',
  },
};

function formatGigMoney(minorUnits: number, currency?: string | null): string {
  return formatMinorCurrency(Number(minorUnits || 0), normalizeCurrencyCode(currency, 'USD'));
}

function computeRunnerNetCents(grossCents: number): number {
  const fee = Math.round(grossCents * 0.0777);
  return Math.max(0, grossCents - fee);
}

function formatAutoReleaseCountdown(autoApproveAt?: string | null): string {
  if (!autoApproveAt) return '';
  const diffMs = Date.parse(autoApproveAt) - Date.now();
  if (!Number.isFinite(diffMs)) return '';
  if (diffMs <= 0) return '48h window elapsed — eligible for immediate payout release';
  const totalMins = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `Auto-releases payout in ${hours}h ${mins}m if undisputed`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode compressed image.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(blob);
  });
}

function captureSingleShotCoords(): Promise<{ lat: number; lng: number; accuracyM: number | null }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is unavailable on this browser. Enable location permission to verify proof photos.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          accuracyM: Number.isFinite(position.coords.accuracy) ? Math.round(position.coords.accuracy) : null,
        });
      },
      (err) => {
        reject(
          new Error(
            err?.message
              ? `Location capture denied: ${err.message}. Allow one-time location access to verify your photo.`
              : 'Allow one-time location access to stamp coordinates onto your proof photo.'
          )
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  });
}

export const StreetTeamHub: React.FC<StreetTeamHubProps> = ({
  mode = 'all',
  shows = [],
  currentUserId,
  entityName,
  posterEntityType = 'promoter',
  posterEntityId,
  defaultCity = '',
  defaultShowPostForm,
  prefillGig,
  onClearPrefill,
  onNotify,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const [activeTab, setActiveTab] = useState<'open' | 'my_runs' | 'post_review'>(() =>
    mode === 'promoter' ? 'post_review' : 'open'
  );
  const [cityFilter, setCityFilter] = useState<string>(defaultCity);
  const [showAllCities, setShowAllCities] = useState<boolean>(!defaultCity);
  const [gigs, setGigs] = useState<StreetTeamGig[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyGigId, setBusyGigId] = useState<string | null>(null);
  const [busyCheckpointKey, setBusyCheckpointKey] = useState<string | null>(null);
  const [checkpointNotes, setCheckpointNotes] = useState<Record<string, string>>({});
  const [disputeOpenGigId, setDisputeOpenGigId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState<string>('');
  const [lightboxProof, setLightboxProof] = useState<{
    label: string;
    proof: StreetTeamCheckpointProof;
  } | null>(null);

  // Post Gig Form state
  const [showPostForm, setShowPostForm] = useState<boolean>(
    typeof defaultShowPostForm === 'boolean' ? defaultShowPostForm : mode === 'promoter'
  );
  const [selectedShowId, setSelectedShowId] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [city, setCity] = useState<string>(defaultCity || '');
  const [stateProvince, setStateProvince] = useState<string>('');
  const [country, setCountry] = useState<string>(() => normalizeCountryCode(localePrefs.country, ''));
  const [gigCurrency, setGigCurrency] = useState<string>(() => normalizeCurrencyCode(localePrefs.currency, 'USD'));
  const [targetZone, setTargetZone] = useState<string>('');
  const [pickupAddress, setPickupAddress] = useState<string>('');
  const [flyerCount, setFlyerCount] = useState<string>('');
  const [payoutAmount, setPayoutAmount] = useState<string>('');
  const [perksDescription, setPerksDescription] = useState<string>('');
  const [postingGig, setPostingGig] = useState<boolean>(false);

  const formatCapturedTimestamp = useCallback(
    (iso?: string | null) => {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      const datePart = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      const timePart = formatTimeWithPreference(d, localePrefs.timeFormat, localePrefs.timezone);
      return `${datePart} ${timePart}`;
    },
    [localePrefs.timeFormat, localePrefs.timezone]
  );

  useEffect(() => {
    if (prefillGig) {
      setActiveTab('post_review');
      setShowPostForm(true);
      if (prefillGig.showId) setSelectedShowId(prefillGig.showId);
      if (prefillGig.title) setTitle(prefillGig.title);
      if (prefillGig.city) setCity(prefillGig.city);
      if (prefillGig.stateProvince) setStateProvince(prefillGig.stateProvince);
      if (prefillGig.country) setCountry(normalizeCountryCode(prefillGig.country, ''));
      if (prefillGig.currency) setGigCurrency(normalizeCurrencyCode(prefillGig.currency, localePrefs.currency));
      if (prefillGig.pickupAddress) setPickupAddress(prefillGig.pickupAddress);
      if (prefillGig.targetZone) setTargetZone(prefillGig.targetZone);
      onClearPrefill?.();
    }
  }, [prefillGig, onClearPrefill, localePrefs.currency]);

  useEffect(() => {
    if (typeof defaultShowPostForm === 'boolean') {
      setShowPostForm(defaultShowPostForm);
    }
  }, [defaultShowPostForm]);

  const notify = useCallback(
    (msg: string) => {
      onNotify?.(msg);
    },
    [onNotify]
  );

  const fetchGigs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const scope =
        activeTab === 'open' ? 'open' : activeTab === 'my_runs' ? 'my_runs' : 'posted';
      const params = new URLSearchParams({ scope });
      if (scope === 'open') {
        if (showAllCities || !cityFilter.trim()) {
          params.set('showAllCities', 'true');
        } else {
          params.set('city', cityFilter.trim());
          params.set('showAllCities', 'false');
        }
      }
      const res = await authFetch(getApiEndpoint(`/api/street-team/gigs?${params.toString()}`));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load Street Team gigs.');
      }
      setGigs(Array.isArray(data.gigs) ? data.gigs : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load Street Team flyer runs.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, cityFilter, showAllCities]);

  useEffect(() => {
    fetchGigs();
  }, [fetchGigs]);

  const handleSelectShow = (showId: string) => {
    setSelectedShowId(showId);
    const matched = shows.find((s) => String(s?.id) === showId);
    if (!matched) return;
    if (!title.trim()) {
      const label = matched.venue || matched.title || matched.band_name || 'Upcoming Show';
      setTitle(`Flyer Run — ${label}`);
    }
    if (!city.trim() && matched.city) {
      setCity(String(matched.city));
    }
    if (!stateProvince.trim() && (matched.state_province || matched.state)) {
      setStateProvince(String(matched.state_province || matched.state));
    }
    if (!country.trim() && matched.country) {
      setCountry(normalizeCountryCode(matched.country, ''));
    }
    if (matched.settlement_currency || matched.currency) {
      setGigCurrency(normalizeCurrencyCode(matched.settlement_currency || matched.currency, localePrefs.currency));
    }
    if (!pickupAddress.trim() && matched.venue) {
      setPickupAddress(`${matched.venue} Box Office`);
    }
  };

  const zeroDecimalGig = isZeroDecimalCurrency(gigCurrency);
  const grossPreviewCents = useMemo(() => {
    const val = Number(payoutAmount);
    if (!Number.isFinite(val) || val <= 0) return 0;
    return toStripeMinorUnits(val, gigCurrency);
  }, [payoutAmount, gigCurrency]);

  const feePreviewCents = Math.round(grossPreviewCents * 0.0777);
  const netPreviewCents = Math.max(0, grossPreviewCents - feePreviewCents);

  const handleCreateGig = async (e: React.FormEvent) => {
    e.preventDefault();
    setPostingGig(true);
    setErrorMsg(null);
    try {
      const res = await authFetch(getApiEndpoint('/api/street-team/gigs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          showId: selectedShowId || null,
          title: title.trim(),
          city: city.trim(),
          stateProvince: stateProvince.trim(),
          country: country ? normalizeCountryCode(country, '') : '',
          currency: normalizeCurrencyCode(gigCurrency, 'USD'),
          targetZone: targetZone.trim(),
          pickupAddress: pickupAddress.trim(),
          flyerCount: Number(flyerCount),
          payoutAmount: Number(payoutAmount),
          perksDescription: perksDescription.trim(),
          posterEntityType,
          posterEntityId,
          posterName: entityName || 'Promoter / Band',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not initialize Stripe Checkout for flyer gig.');
      }
      notify('Redirecting to Stripe Checkout to lock Street Team payout funds...');
      if (data?.url && typeof window !== 'undefined') {
        window.location.assign(data.url);
      } else {
        setShowPostForm(false);
        await fetchGigs();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to post flyer gig.');
      notify(err?.message || 'Failed to post flyer gig.');
    } finally {
      setPostingGig(false);
    }
  };

  const handleClaimGig = async (gig: StreetTeamGig) => {
    setBusyGigId(gig.id);
    setErrorMsg(null);
    try {
      const res = await authFetch(getApiEndpoint(`/api/street-team/gigs/${gig.id}/claim`), {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to claim flyer run.');
      }
      notify(`Claimed "${gig.title}"! Switch to My Gigs to upload your 3 verification photos.`);
      setActiveTab('my_runs');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to claim flyer run.');
      notify(err?.message || 'Failed to claim flyer run.');
    } finally {
      setBusyGigId(null);
    }
  };

  const uploadCompressedProofPhoto = async (
    gigId: string,
    checkpoint: StreetTeamCheckpointKey,
    file: File
  ): Promise<string> => {
    const compressed = await compressImageViaCanvas(file, {
      maxDimension: 1600,
      quality: 0.82,
    });
    if (compressed.size > MAX_UPLOAD_SIZE_BYTES) {
      throw new Error('Compressed photo still exceeds the 5 MB upload limit.');
    }

    const supabase = getSupabase();
    if (!supabase) {
      throw new Error('Cloud storage is unavailable. Proof photo could not be uploaded.');
    }

    const ext = compressed.type === 'image/webp' ? 'webp' : 'jpg';
    const storagePath = `street-team/${gigId}/${checkpoint}-${Date.now()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from('flyers')
      .upload(storagePath, compressed, {
        contentType: compressed.type,
        cacheControl: '31536000',
        upsert: true,
      });
    if (uploadErr) {
      throw new Error(uploadErr.message || 'Proof photo upload failed.');
    }
    const { data: pubData } = supabase.storage.from('flyers').getPublicUrl(storagePath);
    if (!pubData?.publicUrl || pubData.publicUrl.startsWith('data:')) {
      throw new Error('Proof photo upload failed to return a remote URL.');
    }
    return pubData.publicUrl;
  };

  const handleCheckpointPhotoSelected = async (
    gig: StreetTeamGig,
    checkpoint: StreetTeamCheckpointKey,
    file?: File | null
  ) => {
    if (!file) return;
    const busyKey = `${gig.id}:${checkpoint}`;
    setBusyCheckpointKey(busyKey);
    setErrorMsg(null);
    try {
      // Single-shot location capture at the exact moment of proof upload (never continuous background tracking)
      const coords = await captureSingleShotCoords();
      const capturedAt = new Date().toISOString();
      const photoUrl = await uploadCompressedProofPhoto(gig.id, checkpoint, file);
      const noteText = (checkpointNotes[busyKey] || '').trim();

      const res = await authFetch(getApiEndpoint(`/api/street-team/gigs/${gig.id}/checkpoints`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkpoint,
          photoUrl,
          lat: coords.lat,
          lng: coords.lng,
          accuracyM: coords.accuracyM,
          capturedAt,
          notes: noteText || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to upload checkpoint proof.');
      }

      if (data.submitted) {
        notify('Completion proof submitted! 48-hour promoter review & auto-release window started.');
      } else {
        notify(`Saved ${checkpoint.replace('_', ' ')} proof with GPS stamp (${coords.lat}, ${coords.lng}).`);
      }
      await fetchGigs();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Checkpoint upload failed.');
      notify(err?.message || 'Checkpoint upload failed.');
    } finally {
      setBusyCheckpointKey(null);
    }
  };

  const handleApprovePayout = async (gig: StreetTeamGig) => {
    setBusyGigId(gig.id);
    setErrorMsg(null);
    try {
      const res = await authFetch(getApiEndpoint(`/api/street-team/gigs/${gig.id}/approve`), {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to release payout.');
      }
      notify(`Payout released (${formatGigMoney(computeRunnerNetCents(gig.payout_amount_cents), gig.currency)} net) to runner.`);
      await fetchGigs();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to approve gig.');
      notify(err?.message || 'Failed to approve gig.');
    } finally {
      setBusyGigId(null);
    }
  };

  const handleDisputeGig = async (gig: StreetTeamGig) => {
    if (!disputeReason.trim()) {
      setErrorMsg('Enter a clear dispute reason to pause the 48-hour auto-release.');
      return;
    }
    setBusyGigId(gig.id);
    setErrorMsg(null);
    try {
      const res = await authFetch(getApiEndpoint(`/api/street-team/gigs/${gig.id}/dispute`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: disputeReason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to dispute gig.');
      }
      notify('Dispute logged. Automatic 48-hour payout release has been paused.');
      setDisputeOpenGigId(null);
      setDisputeReason('');
      await fetchGigs();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to file dispute.');
    } finally {
      setBusyGigId(null);
    }
  };

  const renderCheckpointGallery = (gig: StreetTeamGig) => {
    const cps = gig.checkpoints || {};
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
        {CHECKPOINT_META.map((cp) => {
          const proof = cps[cp.key];
          return (
            <div
              key={cp.key}
              className="bg-[#09090b] border border-zinc-800 rounded-xl p-3 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono font-black uppercase tracking-wider text-zinc-300">
                  {cp.step} • {cp.label}
                </span>
                {proof ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                )}
              </div>

              {proof ? (
                <>
                  <button
                    type="button"
                    onClick={() => setLightboxProof({ label: `${gig.title} — ${cp.label}`, proof })}
                    className="relative group block w-full h-28 rounded-lg overflow-hidden border border-zinc-800 bg-black cursor-pointer"
                  >
                    <img
                      src={proof.photo_url}
                      alt={cp.label}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <span className="absolute bottom-1.5 right-1.5 bg-black/80 text-[9px] font-mono text-[#00ffcc] px-1.5 py-0.5 rounded border border-[#00ffcc]/30">
                      INSPECT
                    </span>
                  </button>
                  <div className="space-y-0.5 text-[10px] font-mono text-zinc-400">
                    <div className="flex items-center gap-1 text-[#00ffcc]">
                      <Navigation className="w-3 h-3 shrink-0" />
                      <span>
                        {proof.lat.toFixed(5)}, {proof.lng.toFixed(5)}
                        {proof.accuracy_m ? ` (±${proof.accuracy_m}m)` : ''}
                      </span>
                    </div>
                    <div className="text-zinc-500">
                      {formatCapturedTimestamp(proof.captured_at)}
                    </div>
                    {proof.notes && (
                      <div className="text-zinc-300 italic truncate" title={proof.notes}>
                        "{proof.notes}"
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="h-28 rounded-lg border border-dashed border-zinc-800 bg-[#121216] flex items-center justify-center text-[10px] font-mono text-zinc-600 uppercase">
                  Awaiting Photo
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="w-full space-y-5 text-zinc-100">
      {/* Header Bar */}
      <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#A855F7]/15 border border-[#A855F7]/40 text-[#A855F7]">
              <MapPin className="w-4 h-4" />
            </span>
            <h3 className="text-base sm:text-lg font-mono font-black uppercase tracking-wider text-white">
              Street Team Flyer Runs
            </h3>
          </div>
          <p className="text-xs text-zinc-400 max-w-2xl">
            Post funded physical flyer runs or claim local street team gigs. Protected payouts lock at checkout and release 92.23% net to the runner upon verification or after 48 hours undisputed.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode !== 'fan' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('post_review');
                setShowPostForm(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-[#A855F7] hover:bg-purple-500 text-white text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Post Flyer Gig
            </button>
          )}
          <button
            type="button"
            onClick={fetchGigs}
            disabled={loading}
            className="p-2 rounded-xl bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer transition-colors"
            title="Refresh Street Team runs"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#00ffcc]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Sub-Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('open')}
          className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'open'
              ? 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/40'
              : 'bg-[#18181b] text-zinc-400 border border-zinc-800 hover:text-white'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          Open Runs
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('my_runs')}
          className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'my_runs'
              ? 'bg-[#A855F7]/20 text-purple-300 border border-[#A855F7]/50'
              : 'bg-[#18181b] text-zinc-400 border border-zinc-800 hover:text-white'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          My Gigs
        </button>

        {mode !== 'fan' && (
          <button
            type="button"
            onClick={() => setActiveTab('post_review')}
            className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'post_review'
                ? 'bg-[#E11D48]/15 text-rose-300 border border-[#E11D48]/40'
                : 'bg-[#18181b] text-zinc-400 border border-zinc-800 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Post & Review Gigs
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="bg-[#E11D48]/10 border border-[#E11D48]/40 rounded-xl px-4 py-3 text-xs font-mono text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#E11D48]" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: OPEN RUNS (CITY FILTER + SHOW ALL CITIES TOGGLE) */}
      {activeTab === 'open' && (
        <div className="space-y-4">
          <div className="bg-[#18181b] border border-zinc-800 rounded-2xl p-3.5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={cityFilter}
                onChange={(e) => {
                  setCityFilter(e.target.value);
                  if (e.target.value.trim()) setShowAllCities(false);
                }}
                placeholder="Filter by city (e.g. Berlin, Tokyo, Austin, London)..."
                className="w-full pl-9 pr-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-[#00ffcc]/60"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAllCities((prev) => !prev)}
              className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold uppercase tracking-wider border transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                showAllCities
                  ? 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/40'
                  : 'bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              Show All Cities: {showAllCities ? 'ON' : 'OFF'}
            </button>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs font-mono text-zinc-500">
              Loading open flyer runs...
            </div>
          ) : gigs.length === 0 ? (
            <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-8 text-center space-y-2">
              <MapPin className="w-7 h-7 text-zinc-600 mx-auto" />
              <div className="text-sm font-mono font-bold text-zinc-300 uppercase">
                No Open Flyer Runs Found
              </div>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                {showAllCities
                  ? 'No funded street team gigs are currently open across all regions.'
                  : `No open runs in "${cityFilter || 'this city'}". Toggle "Show All Cities" to browse all regions.`}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {gigs.map((gig) => {
                const netCents = computeRunnerNetCents(gig.payout_amount_cents);
                const isOwnGig = currentUserId && String(gig.poster_user_id) === String(currentUserId);
                return (
                  <div
                    key={gig.id}
                    className="bg-[#18181b] border border-zinc-800 hover:border-[#00ffcc]/40 rounded-2xl p-4 flex flex-col justify-between gap-4 transition-colors"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                            {gig.poster_name} • {gig.city}
                            {gig.state_province ? `, ${gig.state_province}` : ''}
                            {gig.country ? ` (${normalizeCountryCode(gig.country, gig.country)})` : ''}
                          </div>
                          <h4 className="text-sm font-mono font-black text-white mt-0.5">
                            {gig.title}
                          </h4>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-base font-mono font-black text-[#00ffcc]">
                            {formatGigMoney(netCents, gig.currency)}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-500">
                            Net Payout (92.23%)
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-[#09090b] border border-zinc-800/80 rounded-xl p-2.5">
                        <div>
                          <div className="text-zinc-500 uppercase text-[9px]">Flyer Count</div>
                          <div className="text-zinc-200 font-bold">{gig.flyer_count.toLocaleString()} flyers</div>
                        </div>
                        <div>
                          <div className="text-zinc-500 uppercase text-[9px]">Target Zone</div>
                          <div className="text-zinc-200 font-bold truncate" title={gig.target_zone}>
                            {gig.target_zone}
                          </div>
                        </div>
                        <div className="col-span-2 pt-1 border-t border-zinc-800/80">
                          <div className="text-zinc-500 uppercase text-[9px]">Pickup Location</div>
                          <div className="text-zinc-300">{gig.pickup_address}</div>
                        </div>
                      </div>

                      {gig.perks_description && (
                        <div className="flex items-center gap-2 text-xs text-purple-300 bg-[#A855F7]/10 border border-[#A855F7]/30 rounded-xl px-3 py-2">
                          <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#A855F7]" />
                          <span>Perks: {gig.perks_description}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                      <span className="text-[10px] font-mono text-zinc-500">
                        Gross {formatGigMoney(gig.payout_amount_cents, gig.currency)} • 3 Photo Checkpoints
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(isOwnGig) || busyGigId === gig.id}
                        onClick={() => handleClaimGig(gig)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-mono font-black uppercase tracking-wider transition-colors cursor-pointer ${
                          isOwnGig
                            ? 'bg-zinc-900 text-zinc-500 border border-zinc-800 cursor-not-allowed'
                            : 'bg-[#00ffcc] hover:bg-teal-300 text-black'
                        }`}
                      >
                        {busyGigId === gig.id
                          ? 'Claiming...'
                          : isOwnGig
                          ? 'Your Gig'
                          : 'Claim Flyer Run'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MY GIGS (3-CHECKPOINT TIMESTAMPED PHOTO VERIFICATION) */}
      {activeTab === 'my_runs' && (
        <div className="space-y-4">
          {/* Explicit Privacy Notice Banner */}
          <div className="bg-[#121216] border border-[#00ffcc]/30 rounded-2xl p-3.5 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#00ffcc] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="text-xs font-mono font-black uppercase tracking-wider text-[#00ffcc]">
                Zero Continuous GPS Tracking
              </div>
              <p className="text-xs text-zinc-300">
                Location is only recorded at the moment you capture a proof photo—never continuous background tracking.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs font-mono text-zinc-500">
              Loading your claimed flyer runs...
            </div>
          ) : gigs.length === 0 ? (
            <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-8 text-center space-y-3">
              <Camera className="w-7 h-7 text-zinc-600 mx-auto" />
              <div className="text-sm font-mono font-bold text-zinc-300 uppercase">
                No Active Street Team Gigs
              </div>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Claim an open flyer run to unlock the 3-checkpoint proof photo tracker and earn 92.23% direct Stripe Connect payouts.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('open')}
                className="px-4 py-2 rounded-xl bg-[#00ffcc] text-black text-xs font-mono font-black uppercase tracking-wider cursor-pointer"
              >
                Browse Open Runs
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {gigs.map((gig) => {
                const badge = STATUS_BADGE[gig.status] || STATUS_BADGE.open;
                const cps = gig.checkpoints || {};
                const canUploadCompletion = Boolean(cps.pickup && cps.hourly_progress);
                const autoApproveElapsed =
                  gig.status === 'submitted' &&
                  Boolean(gig.auto_approve_at) &&
                  !gig.disputed_at &&
                  Date.parse(String(gig.auto_approve_at)) <= Date.now();

                return (
                  <div
                    key={gig.id}
                    className="bg-[#18181b] border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="text-[11px] font-mono text-zinc-400">
                            {gig.city}
                            {gig.state_province ? `, ${gig.state_province}` : ''}
                            {gig.country ? ` (${normalizeCountryCode(gig.country, gig.country)})` : ''} • {gig.flyer_count} flyers
                          </span>
                        </div>
                        <h4 className="text-base font-mono font-black text-white mt-1">
                          {gig.title}
                        </h4>
                        <div className="text-xs text-zinc-400 mt-0.5">
                          Zone: <span className="text-zinc-200">{gig.target_zone}</span> • Pickup:{' '}
                          <span className="text-zinc-200">{gig.pickup_address}</span>
                        </div>
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <div className="text-lg font-mono font-black text-[#00ffcc]">
                          {formatGigMoney(computeRunnerNetCents(gig.payout_amount_cents), gig.currency)}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 uppercase">
                          Net Runner Payout
                        </div>
                      </div>
                    </div>

                    {gig.status === 'claimed' ? (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {CHECKPOINT_META.map((cp) => {
                          const existing = cps[cp.key];
                          const busyKey = `${gig.id}:${cp.key}`;
                          const isBusy = busyCheckpointKey === busyKey;
                          const isLocked = cp.key === 'completion' && !canUploadCompletion;

                          return (
                            <div
                              key={cp.key}
                              className="bg-[#09090b] border border-zinc-800 rounded-xl p-3.5 flex flex-col justify-between gap-3"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-mono font-black uppercase text-white">
                                    {cp.step} • {cp.label}
                                  </span>
                                  {existing ? (
                                    <CheckCircle2 className="w-4 h-4 text-[#00ffcc]" />
                                  ) : (
                                    <Clock className="w-4 h-4 text-zinc-600" />
                                  )}
                                </div>
                                <p className="text-[11px] text-zinc-400">{cp.helper}</p>
                              </div>

                              {existing && (
                                <div className="space-y-1.5">
                                  <img
                                    src={existing.photo_url}
                                    alt={cp.label}
                                    className="w-full h-28 object-cover rounded-lg border border-zinc-800"
                                  />
                                  <div className="text-[10px] font-mono text-[#00ffcc]">
                                    GPS: {existing.lat.toFixed(5)}, {existing.lng.toFixed(5)}
                                  </div>
                                  <div className="text-[10px] font-mono text-zinc-500">
                                    {formatCapturedTimestamp(existing.captured_at)}
                                  </div>
                                </div>
                              )}

                              <div className="space-y-2">
                                <input
                                  type="text"
                                  value={checkpointNotes[busyKey] || ''}
                                  onChange={(e) =>
                                    setCheckpointNotes((prev) => ({
                                      ...prev,
                                      [busyKey]: e.target.value,
                                    }))
                                  }
                                  placeholder="Optional spot note (e.g. Record shop window)"
                                  disabled={isLocked || isBusy}
                                  className="w-full px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-lg text-[11px] font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-[#A855F7]"
                                />
                                <label
                                  className={`w-full py-2 px-3 rounded-xl text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                                    isLocked
                                      ? 'bg-zinc-900 text-zinc-600 border border-zinc-800 cursor-not-allowed'
                                      : isBusy
                                      ? 'bg-[#A855F7]/20 text-purple-300 border border-[#A855F7]/40 cursor-wait'
                                      : 'bg-[#A855F7] hover:bg-purple-500 text-white cursor-pointer'
                                  }`}
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  {isBusy
                                    ? 'Stamping GPS & Uploading...'
                                    : isLocked
                                    ? 'Complete Steps 01 & 02 First'
                                    : existing
                                    ? 'Retake Proof Photo'
                                    : `Capture ${cp.label}`}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    disabled={isLocked || isBusy}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      handleCheckpointPhotoSelected(gig, cp.key, f);
                                    }}
                                    className="hidden"
                                  />
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <>
                        {renderCheckpointGallery(gig)}
                        {gig.status === 'submitted' && (
                          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="text-xs font-mono text-amber-300">
                              <Clock className="w-3.5 h-3.5 inline mr-1.5" />
                              {formatAutoReleaseCountdown(gig.auto_approve_at)}
                            </div>
                            {autoApproveElapsed && (
                              <button
                                type="button"
                                disabled={busyGigId === gig.id}
                                onClick={() => handleApprovePayout(gig)}
                                className="px-3.5 py-2 rounded-xl bg-[#00ffcc] text-black text-xs font-mono font-black uppercase cursor-pointer"
                              >
                                {busyGigId === gig.id ? 'Releasing...' : 'Release Auto-Approved Payout'}
                              </button>
                            )}
                          </div>
                        )}
                        {gig.status === 'disputed' && gig.dispute_reason && (
                          <div className="bg-[#E11D48]/10 border border-[#E11D48]/40 rounded-xl p-3 text-xs font-mono text-rose-300">
                            Dispute Reason: {gig.dispute_reason}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: POST & REVIEW GIGS (PROMOTER / BAND) */}
      {activeTab === 'post_review' && (
        <div className="space-y-5">
          {/* Create & Fund Flyer Gig Form */}
          <div className="bg-[#18181b] border border-zinc-800 rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPostForm((prev) => !prev)}
              className="w-full px-5 py-3.5 flex items-center justify-between bg-[#121216] border-b border-zinc-800 cursor-pointer"
            >
              <span className="text-xs font-mono font-black uppercase tracking-wider text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#A855F7]" />
                Post & Fund a Street Team Flyer Gig
              </span>
              <span className="text-[10px] font-mono text-zinc-400 uppercase">
                {showPostForm ? 'Hide Form' : 'Expand Form'}
              </span>
            </button>

            {showPostForm && (
              <form onSubmit={handleCreateGig} className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                      Link to Upcoming Show (Optional)
                    </label>
                    <select
                      value={selectedShowId}
                      onChange={(e) => handleSelectShow(e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-zinc-100 focus:outline-none focus:border-[#A855F7]"
                    >
                      <option value="">Standalone Flyer Run (No Linked Show)</option>
                      {shows.map((s) => (
                        <option key={String(s.id)} value={String(s.id)}>
                          {s.date ? `${s.date} — ` : ''}
                          {s.venue || s.title || 'Show'} ({s.city || 'TBD'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                      Gig Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. East Side Record Stores & Dive Bars Flyer Run"
                      className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                        City *
                      </label>
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="e.g. Berlin, Tokyo, Austin"
                        className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                        State / Region (Optional)
                      </label>
                      <input
                        type="text"
                        value={stateProvince}
                        onChange={(e) => setStateProvince(e.target.value)}
                        placeholder="Region / Province"
                        className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                        Country (Optional)
                      </label>
                      <select
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                      >
                        <option value="">Any / Global</option>
                        {COUNTRIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                      Target Zone *
                    </label>
                    <input
                      type="text"
                      required
                      value={targetZone}
                      onChange={(e) => setTargetZone(e.target.value)}
                      placeholder="Record shops, rehearsal spaces & live music venues"
                      className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                      Flyer Pickup Address *
                    </label>
                    <input
                      type="text"
                      required
                      value={pickupAddress}
                      onChange={(e) => setPickupAddress(e.target.value)}
                      placeholder="Venue Box Office / Print Shop Desk"
                      className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                      Flyer Count *
                    </label>
                    <input
                      type="number"
                      required
                      min={10}
                      max={50000}
                      value={flyerCount}
                      onChange={(e) => setFlyerCount(e.target.value)}
                      placeholder="250"
                      className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#A855F7]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                        Payout Currency *
                      </label>
                      <select
                        value={gigCurrency}
                        onChange={(e) => setGigCurrency(normalizeCurrencyCode(e.target.value, 'USD'))}
                        className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#00ffcc]"
                      >
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                        Payout Budget ({gigCurrency}) *
                      </label>
                      <input
                        type="number"
                        required
                        min={zeroDecimalGig ? 500 : 5}
                        max={zeroDecimalGig ? 1500000 : 10000}
                        step={zeroDecimalGig ? '100' : '1'}
                        value={payoutAmount}
                        onChange={(e) => setPayoutAmount(e.target.value)}
                        placeholder={zeroDecimalGig ? '8000' : '60'}
                        className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#00ffcc]"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                      Bonus Perks (Guest List, Merch, Drink Tickets)
                    </label>
                    <input
                      type="text"
                      value={perksDescription}
                      onChange={(e) => setPerksDescription(e.target.value)}
                      placeholder="2x guest list spots + free merch tee"
                      className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#A855F7]"
                    />
                  </div>
                </div>

                {/* Protected Payout Fee Breakdown */}
                <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
                  <div className="space-y-0.5">
                    <div className="text-zinc-400">
                      Protected Payout Lock: <strong className="text-white">{formatGigMoney(grossPreviewCents, gigCurrency)}</strong>
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Platform Fee (7.77%): {formatGigMoney(feePreviewCents, gigCurrency)} • Runner Net Payout (92.23%):{' '}
                      <span className="text-[#00ffcc] font-bold">{formatGigMoney(netPreviewCents, gigCurrency)}</span>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={postingGig}
                    className="px-4 py-2.5 rounded-xl bg-[#A855F7] hover:bg-purple-500 text-white text-xs font-mono font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <DollarSign className="w-4 h-4" />
                    {postingGig ? 'Opening Stripe Checkout...' : 'Fund & Publish Flyer Gig'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Posted Gigs & Proof Review Queue */}
          <div className="space-y-3">
            <h4 className="text-xs font-mono font-black uppercase tracking-wider text-zinc-400 flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#00ffcc]" />
              Posted Flyer Gigs & Verification Queue ({gigs.length})
            </h4>

            {loading ? (
              <div className="py-10 text-center text-xs font-mono text-zinc-500">
                Loading posted gigs...
              </div>
            ) : gigs.length === 0 ? (
              <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-8 text-center text-xs font-mono text-zinc-500">
                You have not posted any Street Team flyer gigs yet.
              </div>
            ) : (
              gigs.map((gig) => {
                const badge = STATUS_BADGE[gig.status] || STATUS_BADGE.open;
                const netCents = computeRunnerNetCents(gig.payout_amount_cents);
                return (
                  <div
                    key={gig.id}
                    className="bg-[#18181b] border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="text-[11px] font-mono text-zinc-400">
                            {gig.city}
                            {gig.state_province ? `, ${gig.state_province}` : ''}
                            {gig.country ? ` (${normalizeCountryCode(gig.country, gig.country)})` : ''} • {gig.flyer_count} flyers
                          </span>
                        </div>
                        <h5 className="text-sm font-mono font-black text-white">{gig.title}</h5>
                        <div className="text-xs text-zinc-400">
                          Zone: {gig.target_zone} • Runner:{' '}
                          <span className="text-zinc-200 font-semibold">
                            {gig.runner_name || 'Unclaimed'}
                          </span>
                        </div>
                      </div>

                      <div className="text-left sm:text-right shrink-0">
                        <div className="text-base font-mono font-black text-white">
                          {formatGigMoney(gig.payout_amount_cents, gig.currency)}
                        </div>
                        <div className="text-[10px] font-mono text-[#00ffcc]">
                          Runner Net: {formatGigMoney(netCents, gig.currency)}
                        </div>
                      </div>
                    </div>

                    {(gig.status === 'claimed' ||
                      gig.status === 'submitted' ||
                      gig.status === 'approved' ||
                      gig.status === 'disputed') &&
                      renderCheckpointGallery(gig)}

                    {gig.status === 'submitted' && (
                      <div className="pt-3 border-t border-zinc-800 flex flex-col gap-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-xs font-mono text-amber-300">
                            <Clock className="w-3.5 h-3.5 inline mr-1.5" />
                            {formatAutoReleaseCountdown(gig.auto_approve_at)}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              disabled={busyGigId === gig.id}
                              onClick={() => handleApprovePayout(gig)}
                              className="px-4 py-2 rounded-xl bg-[#00ffcc] hover:bg-teal-300 text-black text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              {busyGigId === gig.id ? 'Releasing...' : 'Approve & Release Payout'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDisputeOpenGigId((prev) => (prev === gig.id ? null : gig.id))
                              }
                              className="px-3 py-2 rounded-xl bg-[#E11D48]/15 hover:bg-[#E11D48]/25 border border-[#E11D48]/40 text-rose-300 text-xs font-mono font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                            >
                              <Flag className="w-3.5 h-3.5" />
                              Dispute
                            </button>
                          </div>
                        </div>

                        {disputeOpenGigId === gig.id && (
                          <div className="bg-[#09090b] border border-[#E11D48]/40 rounded-xl p-3 flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={disputeReason}
                              onChange={(e) => setDisputeReason(e.target.value)}
                              placeholder="Explain why proof photos are incomplete or outside target zone..."
                              className="flex-1 px-3 py-2 bg-[#121216] border border-zinc-800 rounded-lg text-xs font-mono text-white focus:outline-none focus:border-[#E11D48]"
                            />
                            <button
                              type="button"
                              disabled={busyGigId === gig.id}
                              onClick={() => handleDisputeGig(gig)}
                              className="px-3.5 py-2 rounded-lg bg-[#E11D48] hover:bg-rose-600 text-white text-xs font-mono font-bold uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Submit Dispute
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Photo Proof Lightbox */}
      {lightboxProof && (
        <div
          className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxProof(null)}
        >
          <div
            className="bg-[#121216] border border-zinc-800 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-mono font-bold uppercase text-white truncate">
                {lightboxProof.label}
              </span>
              <button
                type="button"
                onClick={() => setLightboxProof(null)}
                className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[65vh] overflow-hidden">
              <img
                src={lightboxProof.proof.photo_url}
                alt={lightboxProof.label}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
            <div className="px-4 py-3 bg-[#09090b] flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-zinc-300">
              <div className="flex items-center gap-2 text-[#00ffcc]">
                <Navigation className="w-3.5 h-3.5" />
                <span>
                  {lightboxProof.proof.lat.toFixed(6)}, {lightboxProof.proof.lng.toFixed(6)}
                </span>
              </div>
              <div className="text-zinc-400">
                Captured {formatCapturedTimestamp(lightboxProof.proof.captured_at)}
              </div>
              <a
                href={`https://www.openstreetmap.org/?mlat=${lightboxProof.proof.lat}&mlon=${lightboxProof.proof.lng}#map=16/${lightboxProof.proof.lat}/${lightboxProof.proof.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#A855F7] hover:underline flex items-center gap-1"
              >
                Verify Coordinates <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StreetTeamHub;
