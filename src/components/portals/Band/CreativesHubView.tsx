import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Briefcase,
  UserPlus,
  MapPin,
  Sparkles,
  Play,
  Pause,
  Layers,
  Plus,
  Send,
  Activity,
  Star,
  Mail,
  Music,
  FolderOpen,
  Map,
  Box,
  Eye,
  UserCheck,
  MessageSquare,
  X,
  Loader2,
  Trash2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  ShieldCheck,
  Lock,
  CheckCircle2,
  LayoutGrid,
  List,
  Search,
  Volume2,
  ExternalLink,
} from 'lucide-react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { isProfileFollowedGlobally, saveFollowStateGlobally, FOLLOW_EVENT_NAME } from '../../../utils/followSyncService';
import { getSupabase } from '../../../supabase';
import { authFetch } from '../../../utils/apiConfig';
import { PLATFORM_PAYOUT_FEE_RATE } from '../../../constants/fees';
import { executeWithSchemaResilience } from '../../../services/schemaResilienceService';
import CreativeWorkspaceProtocols from '../Creative/CreativeWorkspaceProtocols';
import { CreativeServicePackagesView } from '../../creatives/CreativeServicePackagesView';
import type { Band, Show } from '../../../types';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
  formatTimeWithPreference,
} from '../../../utils/localePreferences';
import {
  getCreativesContractsKey,
  getCreativesRfpsKey,
  getCreativesFavoritesKey,
  getCreativesFollowedKey,
  getCreativesChatKey,
  deduplicateCreativeTalents,
  buildBandRoutingStopsFromShows,
  toCreativeContractDbPayload,
  fromCreativeContractDbRow,
} from '../../../utils/creativesHubHelpers';

const stripePublicKey = (import.meta.env.VITE_STRIPE_PUBLIC_KEY || '').trim();
const isRealStripeKey =
  typeof stripePublicKey === 'string' &&
  stripePublicKey.startsWith('pk_') &&
  !stripePublicKey.includes('placeholder');
const stripePromise = isRealStripeKey ? loadStripe(stripePublicKey) : null;

// Fullscreen external media embed parser helper
export function getEmbedData(url: string) {
  if (!url) {
    return {
      embedUrl: null,
      thumbnailUrl: '',
      type: 'generic',
    };
  }

  const strUrl = url.trim();

  // 1. YouTube
  const ytMatch = strUrl.match(
    /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/ ]{11})/i
  );
  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    return {
      embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=0`,
      thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      type: 'youtube',
    };
  }

  // 2. Vimeo
  const vimeoMatch = strUrl.match(
    /vimeo\.com\/(?:channels\/[^\/]+\/|groups\/[^\/]+\/videos\/|album\/[0-9]+\/video\/|video\/|showcase\/[^\/]+\/video\/|)?([0-9]+)/i
  );
  if (vimeoMatch && vimeoMatch[1]) {
    const videoId = vimeoMatch[1];
    return {
      embedUrl: `https://player.vimeo.com/video/${videoId}?autoplay=1`,
      thumbnailUrl: '',
      type: 'vimeo',
    };
  }

  // 3. Spotify
  if (strUrl.includes('spotify.com')) {
    const embedUrl = strUrl.replace('spotify.com/', 'spotify.com/embed/');
    return {
      embedUrl,
      thumbnailUrl: '',
      type: 'spotify',
    };
  }

  // 4. SoundCloud
  if (strUrl.includes('soundcloud.com')) {
    const embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(strUrl)}&color=%238b5cf6&auto_play=true&hide_related=true&show_comments=true&show_user=true&show_reposts=false&show_teaser=false&visual=true`;
    return {
      embedUrl,
      thumbnailUrl: '',
      type: 'soundcloud',
    };
  }

  return {
    embedUrl: strUrl,
    thumbnailUrl: '',
    type: 'generic',
  };
}

export interface CreativesHubViewProps {
  onBack: () => void;
  triggerNotification?: (msg: string) => void;
  addLog?: (msg: string) => void;
  activeBandId?: string;
  activeBandName?: string;
  activeBand?: Band | null;
  shows?: Show[];
  userProfile?: any;
}

interface CreativeTalent {
  id: string;
  name: string;
  category: 'visual' | 'audio' | 'media';
  categoryLabel: string;
  title_block: string;
  skills: string[];
  location: string;
  rate_range: string;
  bio: string;
  avatar_url?: string;
  genre_tags?: string[];
  availability_status?: string;
  quick_broadcast?: string;
  gear?: string[];
  audio_url?: string;
  stripe_account_id?: string;
}

const DEFAULT_CREATIVE_TALENT: CreativeTalent[] = [
  {
    id: 'c-vortex',
    name: 'Vortex Graphics',
    category: 'visual',
    categoryLabel: 'Visual Arts',
    title_block: 'Vortex Graphics · Visual',
    skills: ['Logo Art', 'Vector Conversion', 'Screenprint Separations', 'Poster Layout'],
    location: 'Detroit, MI Market Hub',
    rate_range: '$250 - $600 / design',
    bio: 'Heavy vector specialist, halftone master, custom typography, and press-ready CMYK separated files.',
    genre_tags: ['brutal_death_metal', 'grindcore'],
    gear: ['Wacom Intuos Pro Setup (Mobile)', 'Adobe Creative Suite', 'Halftone Separation Rig'],
  },
  {
    id: 'c-gain',
    name: 'Crust Gain Mastering',
    category: 'audio',
    categoryLabel: 'Audio Engineering',
    title_block: 'Crust Gain Mastering · Audio',
    skills: ['Mix and Master', 'Gain Optimization', 'Analog Tape Transfers', 'EQ Balancing'],
    location: 'Portland, OR Market Hub',
    rate_range: '$80 / stem or $300 / track',
    bio: 'Analog tape saturation, dynamic high-shelf optimization, and full multitrack archival stem preparation.',
    genre_tags: ['grindcore', 'hardcore', 'slam'],
    gear: ['Otari MX-5050 Tape Deck', 'Analog Mix Console Rack (Travel)', 'UAD Precision EQ Stack'],
  },
  {
    id: 'c-drone',
    name: 'Hyper-Sect Video System',
    category: 'media',
    categoryLabel: 'Media Production',
    title_block: 'Hyper-Sect Video System · Media',
    skills: ['Video Production', 'Live Set Cutdowns', 'ProRes Color Grading', 'Multicam Capture'],
    location: 'New York, NY Market Hub',
    rate_range: '$400 - $1200 / day',
    bio: 'High-speed action camera systems, drone flyovers, and redundant multi-drive tour footage pipelines.',
    genre_tags: ['synthwave', 'underground_hip_hop'],
    gear: ['Sony A7S III Hybrid Capture Kit', 'RED Komodo 6K Cinema Kit', 'DJI Mavic 3 Cine Combo'],
  },
  {
    id: 'c-spectral',
    name: 'Spectral Seps & Indexing',
    category: 'visual',
    categoryLabel: 'Visual Arts',
    title_block: 'Spectral Seps & Indexing · Visual',
    skills: ['Merch Design', 'Simulated Process', 'CMYK Seps', 'Plastisol Ink Tuning'],
    location: 'Chicago, IL Market Hub',
    rate_range: '$150 - $400 / design',
    bio: 'Silkscreen vector separations and complex color-keyed screenprint indexing with digital garment proofs.',
    genre_tags: ['brutal_death_metal', 'slam', 'deathcore'],
    gear: ['Adobe Illustrator & Photoshop CC', 'M&R Automatic Screenpress', 'Spot Process Indexing Rack'],
  },
  {
    id: 'c-noise',
    name: 'Sub-Ohm Resonance Lab',
    category: 'audio',
    categoryLabel: 'Audio Engineering',
    title_block: 'Sub-Ohm Resonance Lab · Audio',
    skills: ['FOH Sound Engineer', 'Low-End Sculpting', 'Subharmonic Synthesis', 'Live Mix'],
    location: 'Austin, TX Market Hub',
    rate_range: '$120 / hour',
    bio: 'Specialist in heavy low-end guitar clarity, stage mix separation, and live dynamics control.',
    genre_tags: ['hardcore', 'deathcore', 'slam'],
    gear: ['Behringer X32 Sound Desk', 'Analog Mix Console Rack (Travel)', 'Sub-harmonic Room Rig'],
  },
  {
    id: 'c-anamorphic',
    name: 'Dust & Lens Film Arch',
    category: 'media',
    categoryLabel: 'Media Production',
    title_block: 'Dust & Lens Film Arch · Media',
    skills: ['Photography', 'RAW Clip Archival', 'Weather-Sealed Rigs', 'Gimbal Calibration'],
    location: 'Los Angeles, CA Market Hub',
    rate_range: '$600 - $1500 / project',
    bio: 'Documentary live framing and redundant on-tour media backup pipelines from camera to master archive.',
    genre_tags: ['trap', 'boom_bap', 'underground_hip_hop'],
    gear: ['A7S III Hybrid Capture Kit', 'RED Komodo 6K Cinema Kit', 'Anamorphic Prime Lens Set'],
  },
  {
    id: 'c-void-type',
    name: 'Voidform Typography',
    category: 'visual',
    categoryLabel: 'Visual Arts',
    title_block: 'Voidform Typography · Visual',
    skills: ['Typography / Lettering', 'Album Artwork', 'Custom Fonts', 'Inlays'],
    location: 'London, UK Market Hub',
    rate_range: '$150 - $350 / logo',
    bio: 'Custom hand-drawn lettering, calligraphic motifs, and print-ready sleeve layouts for extreme music.',
    genre_tags: ['brutal_death_metal', 'black_metal', 'slam'],
    gear: ['Wacom Intuos Pro Setup (Mobile)', 'Custom Calligraphy Tablets', 'Adobe Creative Suite'],
  },
  {
    id: 'c-strobe',
    name: 'Retina Burn LD',
    category: 'media',
    categoryLabel: 'Media Production',
    title_block: 'Retina Burn LD · Media',
    skills: ['Lighting Director / LD', 'Stage Design', 'DMX Programming', 'Strobe Arrays'],
    location: 'Berlin, DE Market Hub',
    rate_range: '$500 / show',
    bio: 'Timecoded stage lighting shows, laser synchronization, and portable DMX floor packages.',
    genre_tags: ['synthwave', 'trap', 'phonk'],
    gear: ['MA Lighting grandMA3 Console', 'A7S III Capture Kit', '10W RGB Laser Array'],
  },
];

function parseRateForSorting(rateStr: string): number {
  const matches = rateStr.match(/\d+/g);
  if (!matches || matches.length === 0) return 0;
  if (matches.length >= 2) {
    return (parseFloat(matches[0]) + parseFloat(matches[1])) / 2;
  }
  return parseFloat(matches[0]);
}

export interface PayoutMilestone {
  id: string;
  title: string;
  percent: number;
  amount: number;
  status: 'locked' | 'released';
}

export interface CreativeContract {
  id: string;
  created_at: string;
  project_title: string;
  creative_id: string;
  creative_name: string;
  creative_category: 'visual' | 'audio' | 'media';
  band_name: string;
  band_id?: string;
  client_id?: string;
  payer_id?: string;
  created_by?: string;
  payment_intent_id?: string;
  payout_funded_amount?: number;
  fee: number;
  currency?: string;
  timeline_days: number;
  enforced_protocols: Record<string, boolean>;
  verified_protocols: Record<string, boolean>;
  status: 'production' | 'verified' | 'released';
  useMilestones?: boolean;
  milestones?: PayoutMilestone[];
  service_tier?: string;
  isRental?: boolean;
  rental_details?: {
    gear_item: string;
    daily_rate: number;
    days: number;
    security_deposit: number;
    logistics_type: string;
    insurance_active: boolean;
  };
}

export interface RFPPitch {
  id: string;
  creative_id: string;
  creative_name: string;
  pitch_text: string;
  sketch_ref?: string;
  created_at: string;
}

export interface CreativeRFP {
  id: string;
  created_at: string;
  title: string;
  category: 'visual' | 'audio' | 'media';
  description: string;
  budget: number;
  currency?: string;
  delivery_by: string;
  band_name: string;
  band_id?: string;
  pitches: RFPPitch[];
}

interface StripeHireConfirmFormProps {
  fee: number;
  currency: string;
  creativeName: string;
  onBack: () => void;
  onConfirmed: (paymentIntentId: string) => Promise<void>;
}

function StripeHireConfirmForm({
  fee,
  currency,
  creativeName,
  onBack,
  onConfirmed,
}: StripeHireConfirmFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [confirming, setConfirming] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setConfirming(true);
    setCardError(null);
    try {
      const result = await stripe.confirmPayment({
        elements,
        redirect: 'if_required',
      });
      if (result.error) {
        setCardError(result.error.message || 'Payment authorization failed.');
        return;
      }
      if (result.paymentIntent) {
        await onConfirmed(result.paymentIntent.id);
      } else {
        setCardError('Payment confirmation did not return a valid PaymentIntent.');
      }
    } catch (err: any) {
      setCardError(err?.message || 'Unable to confirm Stripe payment.');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <form onSubmit={handleConfirm} className="space-y-4">
      <div className="bg-black/50 border border-zinc-800 rounded-xl p-3.5 text-xs space-y-1">
        <div className="flex items-center justify-between text-zinc-300">
          <span>Protected Payout Lock ({creativeName})</span>
          <strong className="text-emerald-400 font-mono tabular-nums">
            {formatCurrency(fee, currency)}
          </strong>
        </div>
        <p className="text-[11px] text-zinc-400">
          Authorize payment below to fund this contract before moving it into active production.
        </p>
      </div>

      <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
        <PaymentElement />
      </div>

      {cardError && (
        <div className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-3 text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{cardError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <button
          type="button"
          onClick={onBack}
          disabled={confirming}
          className="w-full py-3 px-4 text-xs font-semibold rounded-xl border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer"
        >
          Back to Contract Details
        </button>
        <button
          type="submit"
          disabled={!stripe || confirming}
          className="w-full py-3 px-4 text-xs font-bold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          {confirming ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Authorizing Payment...</span>
            </>
          ) : (
            <>
              <Lock className="w-3.5 h-3.5" />
              <span>Pay {formatCurrency(fee, currency)} & Lock Payout</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}

function getCategoryAccentClasses(category: 'visual' | 'audio' | 'media') {
  if (category === 'audio') {
    return {
      text: 'text-emerald-400',
      border: 'border-emerald-500/30',
      bgTint: 'bg-emerald-500/10',
      badge: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
    };
  }
  if (category === 'media') {
    return {
      text: 'text-cyan-400',
      border: 'border-cyan-500/30',
      bgTint: 'bg-cyan-500/10',
      badge: 'text-cyan-300 border-cyan-500/30 bg-cyan-500/10',
    };
  }
  return {
    text: 'text-violet-400',
    border: 'border-violet-500/30',
    bgTint: 'bg-violet-500/10',
    badge: 'text-violet-300 border-violet-500/30 bg-violet-500/10',
  };
}

export default function CreativesHubView({
  onBack: _onBack,
  triggerNotification,
  addLog,
  activeBandId,
  activeBandName = 'Artist',
  activeBand,
  shows = [],
  userProfile: propUserProfile,
}: CreativesHubViewProps) {
  const resolvedBandId = String(activeBandId || activeBand?.id || '').trim();
  const resolvedBandName = activeBand?.name || activeBandName || 'Artist';

  const resolvedUserProfile = useMemo(() => {
    if (propUserProfile) return propUserProfile;
    try {
      const raw = localStorage.getItem('nexus_core_user_profile');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [propUserProfile]);

  const hubUserMeta = useMemo(() => {
    return {
      id: resolvedUserProfile?.id ? String(resolvedUserProfile.id) : undefined,
      isCreative:
        String(resolvedUserProfile?.account_type || '').toLowerCase() === 'creative' ||
        Boolean(resolvedUserProfile?.creative_metadata),
    };
  }, [resolvedUserProfile]);

  const localePrefs = useLocalePreferences(activeBand || null, resolvedUserProfile);
  const hubCurrency = normalizeCurrencyCode(
    (activeBand as any)?.currency || resolvedUserProfile?.currency || localePrefs.currency
  );

  const [activeTab, setActiveTab] = useState<
    'discover' | 'packages' | 'rfp-bulletin' | 'contracts'
  >('discover');
  const [selectedFilter, setSelectedFilter] = useState<string>('all');
  const [selectedRegion, setSelectedRegion] = useState<string>('');
  const [selectedDrawerTab, setSelectedDrawerTab] = useState<'specs' | 'coordination'>('specs');
  const [viewMode, setViewMode] = useState<'lookbook' | 'roster'>('lookbook');
  const [drawerChatDraft, setDrawerChatDraft] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'default' | 'rate-low' | 'rate-high' | 'availability'>('default');
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [expandedRfpPitches, setExpandedRfpPitches] = useState<Record<string, boolean>>({});
  const [isRoutingCollapsed, setIsRoutingCollapsed] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Scoped states keyed by resolvedBandId
  const [chatMessages, setChatMessages] = useState<
    Record<string, { id: string; sender: 'me' | 'creative'; text: string; timestamp: string }[]>
  >({});
  const [favorites, setFavorites] = useState<string[]>([]);
  const [followedTalents, setFollowedTalents] = useState<string[]>([]);
  const [talents, setTalents] = useState<CreativeTalent[]>(DEFAULT_CREATIVE_TALENT);
  const [contracts, setContracts] = useState<CreativeContract[]>([]);
  const [rfps, setRfps] = useState<CreativeRFP[]>([]);
  const [supabaseLookbook, setSupabaseLookbook] = useState<any[]>([]);
  const [fullscreenLookbookItem, setFullscreenLookbookItem] = useState<{
    id: string;
    imageUrl?: string;
    talent: CreativeTalent;
    mediaType?: string;
    externalUrl?: string;
  } | null>(null);
  const [lookbookPage, setLookbookPage] = useState<number>(1);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});

  // RFP form state
  const [showRfpForm, setShowRfpForm] = useState<boolean>(false);
  const [newRfpTitle, setNewRfpTitle] = useState<string>('');
  const [newRfpCategory, setNewRfpCategory] = useState<'visual' | 'audio' | 'media'>('visual');
  const [newRfpDesc, setNewRfpDesc] = useState<string>('');
  const [newRfpBudget, setNewRfpBudget] = useState<number>(250);
  const [newRfpDeliveryBy, setNewRfpDeliveryBy] = useState<string>('2026-06-30');

  // Drawer & audio preview state
  const [selectedDrawerTalent, setSelectedDrawerTalent] = useState<CreativeTalent | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Hire Modal & Stripe state
  const [hiringCreative, setHiringCreative] = useState<CreativeTalent | null>(null);
  const [selectedTierIdInModal, setSelectedTierIdInModal] = useState<string>('premium');
  const [newProjectTitle, setNewProjectTitle] = useState<string>('');
  const [newProjectFee, setNewProjectFee] = useState<number>(350);
  const [newProjectTimeline, setNewProjectTimeline] = useState<number>(7);
  const [newProjectProtocols, setNewProjectProtocols] = useState<Record<string, boolean>>({});
  const [useMilestonePayout, setUseMilestonePayout] = useState<boolean>(false);
  const [hireErrorMsg, setHireErrorMsg] = useState<string | null>(null);
  const [pendingPaymentStep, setPendingPaymentStep] = useState<{
    clientSecret: string;
    paymentIntentId: string;
    draftContract: CreativeContract;
  } | null>(null);

  // Release payout state per contract
  const [releasingContractId, setReleasingContractId] = useState<string | null>(null);
  const [contractErrors, setContractErrors] = useState<Record<string, string>>({});

  // Rental Modal state
  const [rentingCreative, setRentingCreative] = useState<CreativeTalent | null>(null);
  const [rentingGearItem, setRentingGearItem] = useState<string>('');
  const [rentalDays, setRentalDays] = useState<number>(3);
  const [rentalDeposit, setRentalDeposit] = useState<number>(250);
  const [rentalDailyRate, setRentalDailyRate] = useState<number>(75);
  const [rentalLogistics, setRentalLogistics] = useState<'courier' | 'handover' | 'locker'>('handover');
  const [rentalInsurance, setRentalInsurance] = useState<boolean>(true);

  // Real Tour Routing Intersect stops derived strictly from activeBand's scheduled shows
  const routingStops = useMemo(
    () => buildBandRoutingStopsFromShows(shows, resolvedBandId, resolvedBandName),
    [shows, resolvedBandId, resolvedBandName]
  );

  // Hydrate band-scoped local state whenever resolvedBandId changes
  useEffect(() => {
    try {
      const savedFavs = localStorage.getItem(getCreativesFavoritesKey(resolvedBandId));
      setFavorites(savedFavs ? JSON.parse(savedFavs) : []);
    } catch {
      setFavorites([]);
    }
    try {
      const savedFollowed = localStorage.getItem(getCreativesFollowedKey(resolvedBandId));
      setFollowedTalents(savedFollowed ? JSON.parse(savedFollowed) : []);
    } catch {
      setFollowedTalents([]);
    }
    try {
      const savedChat = localStorage.getItem(getCreativesChatKey(resolvedBandId));
      setChatMessages(savedChat ? JSON.parse(savedChat) : {});
    } catch {
      setChatMessages({});
    }
    try {
      const savedRfps = localStorage.getItem(getCreativesRfpsKey(resolvedBandId));
      setRfps(savedRfps ? JSON.parse(savedRfps) : []);
    } catch {
      setRfps([]);
    }
    setContractErrors({});
  }, [resolvedBandId]);

  useEffect(() => {
    try {
      localStorage.setItem(getCreativesChatKey(resolvedBandId), JSON.stringify(chatMessages));
    } catch {
      // ignore storage quota errors
    }
  }, [chatMessages, resolvedBandId]);

  useEffect(() => {
    setLookbookPage(1);
  }, [searchQuery, selectedFilter, selectedRegion, sortBy]);

  // Global follow sync listener scoped to activeBandId
  useEffect(() => {
    const handleGlobalFollowUpdate = () => {
      try {
        const saved = localStorage.getItem(getCreativesFollowedKey(resolvedBandId));
        if (saved) setFollowedTalents(JSON.parse(saved));
      } catch {
        // ignore
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
      window.addEventListener('storage', handleGlobalFollowUpdate);
      return () => {
        window.removeEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
        window.removeEventListener('storage', handleGlobalFollowUpdate);
      };
    }
  }, [resolvedBandId]);

  const loadOfflineContracts = useCallback(() => {
    try {
      const saved = localStorage.getItem(getCreativesContractsKey(resolvedBandId));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setContracts(parsed.map((c: any) => fromCreativeContractDbRow(c) as CreativeContract));
          return;
        }
      }
      setContracts([]);
    } catch {
      setContracts([]);
    }
  }, [resolvedBandId]);

  const saveContracts = useCallback(
    async (updated: CreativeContract[]) => {
      setContracts(updated);
      try {
        localStorage.setItem(getCreativesContractsKey(resolvedBandId), JSON.stringify(updated));
      } catch {
        // ignore quota error
      }

      const supabase = getSupabase();
      if (supabase && resolvedBandId) {
        const payloads = updated.map((c) =>
          toCreativeContractDbPayload(c, {
            activeBandId: resolvedBandId,
            userId: hubUserMeta.id || null,
          })
        );
        try {
          await executeWithSchemaResilience(
            async (rows) => supabase.from('creative_contracts_v1').upsert(rows),
            payloads
          );
        } catch (err) {
          console.info('Supabase contract sync deferred to local band cache:', err);
        }
      }
    },
    [resolvedBandId, hubUserMeta.id]
  );

  const saveRFPs = useCallback(
    (updated: CreativeRFP[]) => {
      setRfps(updated);
      try {
        localStorage.setItem(getCreativesRfpsKey(resolvedBandId), JSON.stringify(updated));
      } catch {
        // ignore
      }
    },
    [resolvedBandId]
  );

  const fetchData = useCallback(async () => {
    setLoading(true);
    const supabase = getSupabase();

    // Only build self-talent profile if the signed-in account is genuinely a creative account
    let userTalentObj: CreativeTalent | null = null;
    if (hubUserMeta.isCreative && resolvedUserProfile) {
      const primal = resolvedUserProfile.creative_metadata?.primary_category || 'Artist/Designer';
      const rawCat =
        primal === 'Sound Engineer/Recording' || primal === 'Session Musician/Techs'
          ? 'audio'
          : primal === 'Media/Photography'
            ? 'media'
            : 'visual';
      const label =
        primal === 'Sound Engineer/Recording'
          ? 'Audio Engineering'
          : primal === 'Session Musician/Techs'
            ? 'Session Musician / Techs'
            : primal === 'Media/Photography'
              ? 'Media Production'
              : 'Visual Arts';
      const selfName =
        resolvedUserProfile.creative_metadata?.business_name ||
        resolvedUserProfile.name ||
        'My Creative Studio';

      userTalentObj = {
        id: hubUserMeta.id || 'my-profile-talent',
        name: selfName,
        category: rawCat,
        categoryLabel: label,
        title_block: `${selfName} · ${label} (You)`,
        skills: resolvedUserProfile.creative_metadata?.skills || ['Freelance Spec'],
        location: resolvedUserProfile.creative_metadata?.base_location || 'Global / Remote',
        rate_range:
          resolvedUserProfile.creative_metadata?.day_rate ||
          `${formatCurrency(350, hubCurrency)} / Day`,
        bio:
          resolvedUserProfile.creative_metadata?.bio ||
          'Ready for upcoming recording, design, or live production work.',
        avatar_url: resolvedUserProfile.avatar_url || '',
        genre_tags:
          resolvedUserProfile.genre_tags || resolvedUserProfile.creative_metadata?.genre_tags || [],
        availability_status:
          resolvedUserProfile.creative_metadata?.availability_status || 'Available',
        quick_broadcast: resolvedUserProfile.creative_metadata?.quick_broadcast || undefined,
        gear: Array.isArray(resolvedUserProfile.creative_metadata?.gear)
          ? resolvedUserProfile.creative_metadata.gear
          : [],
        audio_url: resolvedUserProfile.creative_metadata?.top_song_url || undefined,
        stripe_account_id: resolvedUserProfile.stripe_account_id || undefined,
      };
    }

    if (supabase) {
      // 1. Fetch creatives using exact existing schema columns with resilient fallback
      try {
        let queryRes: { data: any[] | null; error: any } = await supabase
          .from('creatives')
          .select(
            'id, creator_id, user_id, name, creative_name, business_name, category, primary_category, skills, selected_skills, location, base_location, city, state_province, rate_range, day_rate, base_rate_value, bio, biography, availability_status, quick_broadcast, broadcast_bulletin, gear, primary_gear, genres, genre_tags, avatar_url, creative_avatar, image, image_url, stripe_account_id'
          )
          .limit(50);

        if (queryRes.error) {
          queryRes = await supabase
            .from('creatives')
            .select(
              'id, creator_id, user_id, name, creative_name, business_name, category, primary_category, skills, location, rate_range, day_rate, bio, biography, avatar_url, stripe_account_id'
            )
            .limit(50);
        }

        if (!queryRes.error && Array.isArray(queryRes.data) && queryRes.data.length > 0) {
          const formatted: CreativeTalent[] = queryRes.data.map((item: any) => {
            const displayName =
              item?.business_name || item?.creative_name || item?.name || 'Creative Studio';
            const rawCat = String(item.category || item.primary_category || 'visual').toLowerCase();
            const normCat: 'visual' | 'audio' | 'media' =
              rawCat.includes('audio') || rawCat.includes('sound') || rawCat.includes('session')
                ? 'audio'
                : rawCat.includes('media') || rawCat.includes('photo') || rawCat.includes('video')
                  ? 'media'
                  : 'visual';
            const hasGear = Array.isArray(item.gear)
              ? item.gear
              : typeof item.gear === 'string' && item.gear.trim()
                ? item.gear.split(',').map((g: string) => g.trim())
                : item.primary_gear
                  ? [item.primary_gear]
                  : [];
            const rawSkills = Array.isArray(item.skills)
              ? item.skills
              : Array.isArray(item.selected_skills)
                ? item.selected_skills
                : typeof item.skills === 'string'
                  ? item.skills.split(',').map((s: string) => s.trim())
                  : [];
            const cityLabel =
              item.location ||
              item.base_location ||
              [item.city, item.state_province].filter(Boolean).join(', ') ||
              'Remote Market Hub';

            return {
              id: String(item.id || item.creator_id || item.user_id || displayName),
              name: displayName,
              category: normCat,
              categoryLabel:
                normCat === 'audio'
                  ? 'Audio Engineering'
                  : normCat === 'media'
                    ? 'Media Production'
                    : 'Visual Arts',
              title_block: `${displayName} · ${
                normCat === 'audio' ? 'Audio' : normCat === 'media' ? 'Media' : 'Visual'
              }`,
              skills: rawSkills,
              location: cityLabel,
              rate_range:
                item.rate_range ||
                item.day_rate ||
                (item.base_rate_value
                  ? `${formatCurrency(Number(item.base_rate_value), item.currency || hubCurrency)} / Day`
                  : `${formatCurrency(300, hubCurrency)} / delivery`),
              bio: item.bio || item.biography || 'Independent production & creative specialist.',
              availability_status: item.availability_status || 'Available',
              quick_broadcast: item.quick_broadcast || item.broadcast_bulletin || undefined,
              gear: hasGear,
              genre_tags: Array.isArray(item.genre_tags)
                ? item.genre_tags
                : Array.isArray(item.genres)
                  ? item.genres
                  : [],
              avatar_url:
                item.avatar_url || item.creative_avatar || item.image || item.image_url || '',
              audio_url: item.audio_url || item.top_song_url || undefined,
              stripe_account_id: item.stripe_account_id || undefined,
            };
          });

          const combined = userTalentObj
            ? [userTalentObj, ...formatted, ...DEFAULT_CREATIVE_TALENT]
            : [...formatted, ...DEFAULT_CREATIVE_TALENT];
          setTalents(deduplicateCreativeTalents(combined));
        } else {
          const fallback = userTalentObj
            ? [userTalentObj, ...DEFAULT_CREATIVE_TALENT]
            : DEFAULT_CREATIVE_TALENT;
          setTalents(deduplicateCreativeTalents(fallback));
        }
      } catch {
        const fallback = userTalentObj
          ? [userTalentObj, ...DEFAULT_CREATIVE_TALENT]
          : DEFAULT_CREATIVE_TALENT;
        setTalents(deduplicateCreativeTalents(fallback));
      }

      // 2. Fetch Active Contracts strictly scoped to resolvedBandId
      if (resolvedBandId) {
        try {
          const { data, error } = await supabase
            .from('creative_contracts_v1')
            .select(
              'id, created_at, project_title, creative_id, creative_name, creative_category, band_name, band_id, client_id, payer_id, created_by, payment_intent_id, payout_funded_amount, fee, timeline_days, enforced_protocols, verified_protocols, status, use_milestones, milestones, service_tier, is_rental, rental_details'
            )
            .eq('band_id', resolvedBandId)
            .order('created_at', { ascending: false })
            .limit(50);

          if (error) {
            loadOfflineContracts();
          } else if (Array.isArray(data)) {
            setContracts(data.map((row: any) => fromCreativeContractDbRow(row) as CreativeContract));
          } else {
            loadOfflineContracts();
          }
        } catch {
          loadOfflineContracts();
        }
      } else {
        loadOfflineContracts();
      }

      // 3. Fetch Lookbook Feed strictly using real schema columns
      try {
        const { data, error } = await supabase
          .from('creative_lookbook_feed')
          .select('id, talent_id, asset_id, image_url, media_type, external_url, is_boosted, boost_expires_at, created_at')
          .order('created_at', { ascending: false })
          .limit(40);
        if (!error && Array.isArray(data)) {
          setSupabaseLookbook(data);
        }
      } catch {
        // ignore lookbook offline fallback
      }
    } else {
      const fallback = userTalentObj
        ? [userTalentObj, ...DEFAULT_CREATIVE_TALENT]
        : DEFAULT_CREATIVE_TALENT;
      setTalents(deduplicateCreativeTalents(fallback));
      loadOfflineContracts();
    }

    setLoading(false);
  }, [resolvedBandId, hubUserMeta.id, hubUserMeta.isCreative, resolvedUserProfile, loadOfflineContracts]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const toggleCardExpanded = (id: string) => {
    setExpandedCardIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const toggleFavorite = (id: string, name: string) => {
    setFavorites((prev) => {
      const updated = prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id];
      try {
        localStorage.setItem(getCreativesFavoritesKey(resolvedBandId), JSON.stringify(updated));
      } catch {
        // ignore
      }
      if (triggerNotification) {
        triggerNotification(
          prev.includes(id)
            ? `Removed "${name}" from Favorites`
            : `Saved "${name}" to Favorites`
        );
      }
      return updated;
    });
  };

  const toggleFollowTalent = (id: string, name: string) => {
    const isFollowing =
      followedTalents.includes(id) ||
      isProfileFollowedGlobally({ id, name, creative_name: name });
    const nextState = !isFollowing;

    saveFollowStateGlobally({ id, name, creative_name: name, type: 'creative' }, nextState);

    setFollowedTalents((prev) => {
      const updated = nextState
        ? [...prev.filter((fid) => fid !== id), id]
        : prev.filter((fid) => fid !== id);
      try {
        localStorage.setItem(getCreativesFollowedKey(resolvedBandId), JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const handleMessageCreative = (talent: CreativeTalent) => {
    window.dispatchEvent(
      new CustomEvent('nexus_open_chat', {
        detail: {
          profile_id: talent.id,
          name: talent.name,
          username: talent.name,
          avatar_url: talent.avatar_url || null,
        },
      })
    );
    setSelectedDrawerTalent(talent);
    setSelectedDrawerTab('coordination');
    triggerNotification?.(`Opened direct messages with ${talent.name}`);
  };

  const handleSendDrawerMessage = () => {
    if (!selectedDrawerTalent) return;
    const msgText = drawerChatDraft.trim();
    if (!msgText) return;

    const tid = selectedDrawerTalent.id;
    const userMsg = {
      id: `me-${Date.now()}`,
      sender: 'me' as const,
      text: msgText,
      timestamp: formatTimeWithPreference(new Date(), localePrefs.timeFormat),
    };

    setChatMessages((prev) => ({
      ...prev,
      [tid]: [...(prev[tid] || []), userMsg],
    }));
    setDrawerChatDraft('');

    // Forward to global messenger bus if open
    window.dispatchEvent(
      new CustomEvent('nexus_open_chat', {
        detail: {
          profile_id: selectedDrawerTalent.id,
          name: selectedDrawerTalent.name,
          username: selectedDrawerTalent.name,
          avatar_url: selectedDrawerTalent.avatar_url || null,
          initialMessage: msgText,
        },
      })
    );
  };

  const openRentalModal = (creative: CreativeTalent, gear: string) => {
    setRentingCreative(creative);
    setRentingGearItem(gear);

    const lower = gear.toLowerCase();
    let rate = 65;
    let deposit = 200;

    if (lower.includes('komodo') || lower.includes('red') || lower.includes('6k') || lower.includes('cinema')) {
      rate = 280;
      deposit = 1200;
    } else if (lower.includes('a7s') || lower.includes('sony') || lower.includes('lens') || lower.includes('camera') || lower.includes('projector')) {
      rate = 145;
      deposit = 600;
    } else if (lower.includes('tape') || lower.includes('desk') || lower.includes('mix') || lower.includes('console') || lower.includes('grandma') || lower.includes('laser')) {
      rate = 165;
      deposit = 800;
    } else if (lower.includes('wacom') || lower.includes('stylus') || lower.includes('adobe') || lower.includes('tablet') || lower.includes('platen')) {
      rate = 45;
      deposit = 150;
    }

    setRentalDailyRate(rate);
    setRentalDeposit(deposit);
    setRentalDays(3);
    setRentalLogistics('handover');
    setRentalInsurance(true);
  };

  const handleCreateRental = async () => {
    if (!rentingCreative) return;
    setSubmitting(true);

    const logisticsDesc =
      rentalLogistics === 'courier'
        ? 'Insured Flightcase Air Express Courier'
        : rentalLogistics === 'locker'
          ? 'Studio Smart Locker Self Pick-Up & Drop'
          : 'Direct Regional Backstage Handover';

    const baseCost = rentalDailyRate * rentalDays;
    const insuranceCost = rentalInsurance ? 15 * rentalDays : 0;
    const finalAmount = baseCost + insuranceCost + rentalDeposit;

    const newContract: CreativeContract = {
      id: `rental-${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
      created_at: new Date().toISOString(),
      project_title: `Dry-Hire Rental: ${rentingGearItem}`,
      creative_id: rentingCreative.id,
      creative_name: rentingCreative.name,
      creative_category: rentingCreative.category,
      band_name: resolvedBandName,
      band_id: resolvedBandId || undefined,
      client_id: hubUserMeta.id,
      payer_id: hubUserMeta.id,
      created_by: hubUserMeta.id,
      fee: finalAmount,
      currency: hubCurrency,
      timeline_days: rentalDays,
      enforced_protocols: { 'rental-return-verification': true },
      verified_protocols: {},
      status: 'production',
      useMilestones: false,
      isRental: true,
      rental_details: {
        gear_item: rentingGearItem,
        daily_rate: rentalDailyRate,
        days: rentalDays,
        security_deposit: rentalDeposit,
        logistics_type: logisticsDesc,
        insurance_active: rentalInsurance,
      },
    };

    const updated = [newContract, ...contracts];
    await saveContracts(updated);

    triggerNotification?.(
      `Dry-Hire Rental booked — ${formatCurrency(finalAmount, hubCurrency)} protected hold active.`
    );
    addLog?.(
      `Booked dry-hire rental: "${rentingGearItem}" from ${rentingCreative.name} for ${rentalDays} days.`
    );

    setSubmitting(false);
    setRentingCreative(null);
    setActiveTab('contracts');
  };

  const getTalentServiceTiers = (talentId: string, category: 'visual' | 'audio' | 'media') => {
    try {
      const saved = localStorage.getItem(`nexus_core_creative_service_tiers_${talentId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }

    if (category === 'audio') {
      return [
        {
          id: 'standard',
          name: 'Dry-hire Desk Prep',
          price: formatCurrency(150, hubCurrency),
          desc: 'Basic stems setup and console routing template configuration. 1 review pass, 3-day turnaround.',
        },
        {
          id: 'premium',
          name: 'Tour Engineering',
          price: formatCurrency(350, hubCurrency),
          desc: 'FOH live mix engineering configuration and master output polish. 3 revisions, priority support.',
        },
        {
          id: 'pro',
          name: 'Pro Retainer',
          price: `${formatCurrency(800, hubCurrency)}/mo`,
          desc: 'Continuous master engineering & monitor setups across upcoming dates.',
        },
      ];
    }
    if (category === 'media') {
      return [
        {
          id: 'standard',
          name: 'Photo Capture',
          price: formatCurrency(150, hubCurrency),
          desc: 'Raw digital captures for promotional content with clean color pass. 3-day turn.',
        },
        {
          id: 'premium',
          name: 'Hybrid Shoot',
          price: formatCurrency(350, hubCurrency),
          desc: 'Color-graded cinematic action captures and print-ready press selects.',
        },
        {
          id: 'pro',
          name: 'Pro Retainer',
          price: `${formatCurrency(800, hubCurrency)}/mo`,
          desc: 'Multi-location tour filming, editorial coverage, and master reels.',
        },
      ];
    }
    return [
      {
        id: 'standard',
        name: 'Standard Run',
        price: formatCurrency(150, hubCurrency),
        desc: 'Core deliverables, 1 revision round, 3-day turnaround. Ideal for flyers and social graphics.',
      },
      {
        id: 'premium',
        name: 'Premium Package',
        price: formatCurrency(350, hubCurrency),
        desc: 'Full deliverables, 3 revision rounds, source files included, priority turnaround.',
      },
      {
        id: 'pro',
        name: 'Pro Retainer',
        price: `${formatCurrency(800, hubCurrency)}/mo`,
        desc: 'Ongoing artwork & merch support across an entire release or tour cycle.',
      },
    ];
  };

  // Filtered & sorted talent roster
  const processedTalents = useMemo(() => {
    const userTags = resolvedUserProfile?.genre_tags || ['brutal_death_metal', 'slam'];

    return talents
      .filter((talent) => {
        if (selectedFilter !== 'all') {
          const filterStr = selectedFilter.toLowerCase();
          let pass = false;
          if (talent.category.toLowerCase().includes(filterStr)) pass = true;
          else if (talent.categoryLabel.toLowerCase().includes(filterStr)) pass = true;
          else if ((talent.skills || []).some((s) => s.toLowerCase().includes(filterStr))) pass = true;
          else if (
            [
              'logo art',
              'album artwork',
              'layout',
              'graphic design',
              'merch design',
              'typography / lettering',
              'animation / motion graphics',
              '3d art & rendering',
            ].includes(filterStr) &&
            talent.category === 'visual'
          )
            pass = true;
          else if (
            [
              'mix and master',
              'foh sound engineer',
              'system tech / monitor engineer',
              'session musician',
            ].includes(filterStr) &&
            talent.category === 'audio'
          )
            pass = true;
          else if (
            [
              'photography',
              'video production',
              'music video director',
              'lighting director / ld',
              'tour management',
              'stage design',
              'booking agent',
            ].includes(filterStr) &&
            talent.category === 'media'
          )
            pass = true;

          if (!pass) return false;
        }

        if (selectedRegion.trim() !== '' && selectedRegion.toLowerCase() !== 'all') {
          const regStr = selectedRegion.toLowerCase().trim();
          if (!talent.location.toLowerCase().includes(regStr)) return false;
        }

        if (searchQuery.trim() !== '') {
          const query = searchQuery.toLowerCase();
          const matchesName = talent.name.toLowerCase().includes(query);
          const matchesBio = talent.bio.toLowerCase().includes(query);
          const matchesLocation = talent.location.toLowerCase().includes(query);
          const matchesTitle = talent.title_block.toLowerCase().includes(query);
          const matchesSkills = (talent.skills || []).some((s) => s.toLowerCase().includes(query));
          const matchesGenreTags =
            talent.genre_tags?.some((gt) => gt.toLowerCase().includes(query)) || false;

          if (
            !matchesName &&
            !matchesBio &&
            !matchesLocation &&
            !matchesTitle &&
            !matchesSkills &&
            !matchesGenreTags
          ) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'rate-low') {
          return parseRateForSorting(a.rate_range) - parseRateForSorting(b.rate_range);
        }
        if (sortBy === 'rate-high') {
          return parseRateForSorting(b.rate_range) - parseRateForSorting(a.rate_range);
        }
        if (sortBy === 'availability') {
          const getStatusRank = (status?: string) => {
            const s = status?.toLowerCase() || 'available';
            if (s === 'available') return 3;
            if (s === 'on tour') return 2;
            if (s === 'busy') return 1;
            return 0;
          };
          return getStatusRank(b.availability_status) - getStatusRank(a.availability_status);
        }

        const overlapA = (a.genre_tags || []).filter((t) => userTags.includes(t)).length;
        const overlapB = (b.genre_tags || []).filter((t) => userTags.includes(t)).length;
        return overlapB - overlapA;
      });
  }, [talents, selectedFilter, selectedRegion, searchQuery, sortBy, resolvedUserProfile]);

  const openHireModal = (creative: CreativeTalent, preselectedTierId?: string) => {
    setHiringCreative(creative);
    setHireErrorMsg(null);
    setPendingPaymentStep(null);

    const tiers = getTalentServiceTiers(creative.id, creative.category);
    const tierId = preselectedTierId || 'premium';
    setSelectedTierIdInModal(tierId);

    const activeTier = tiers.find((t: any) => t.id === tierId) || tiers[1] || tiers[0];
    const parsedPrice = activeTier ? parseInt(activeTier.price.replace(/[^0-9]/g, ''), 10) || 350 : 350;

    setNewProjectTitle(
      `${resolvedBandName} · ${activeTier ? activeTier.name : 'Custom Deliverables'}`
    );
    setNewProjectFee(parsedPrice);
    setNewProjectTimeline(tierId === 'pro' ? 30 : tierId === 'premium' ? 5 : 10);

    if (creative.category === 'visual') {
      setNewProjectProtocols({ 'visual-1': true, 'visual-2': true });
    } else if (creative.category === 'audio') {
      setNewProjectProtocols({ 'audio-1': true, 'audio-2': true });
    } else {
      setNewProjectProtocols({ 'media-1': true, 'media-2': true });
    }
  };

  const finalizeContractCreation = async (draftContract: CreativeContract, confirmedPaymentIntentId: string) => {
    const finalized: CreativeContract = {
      ...draftContract,
      payment_intent_id: confirmedPaymentIntentId,
      payout_funded_amount: draftContract.fee,
    };

    const updated = [finalized, ...contracts];
    await saveContracts(updated);

    const contractCurr = normalizeCurrencyCode(finalized.currency || hubCurrency);
    triggerNotification?.(
      `Protected payout of ${formatCurrency(finalized.fee, contractCurr)} confirmed for ${finalized.creative_name}.`
    );
    addLog?.(
      `Created Stripe-funded contract "${finalized.project_title}" with ${finalized.creative_name} (${formatCurrency(finalized.fee, contractCurr)}).`
    );

    setSubmitting(false);
    setPendingPaymentStep(null);
    setHiringCreative(null);
    setUseMilestonePayout(false);
    setHireErrorMsg(null);
    setActiveTab('contracts');
  };

  const handleInitiateHirePayment = async () => {
    if (!hiringCreative) return;
    setSubmitting(true);
    setHireErrorMsg(null);

    const feeVal = Number(newProjectFee) || 200;
    const tiers = getTalentServiceTiers(hiringCreative.id, hiringCreative.category);
    const activeTier = tiers.find((t: any) => t.id === selectedTierIdInModal);

    const draftContract: CreativeContract = {
      id: `contract-${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
      created_at: new Date().toISOString(),
      project_title: newProjectTitle.trim() || 'Custom Creative Deliverables',
      creative_id: hiringCreative.id,
      creative_name: hiringCreative.name,
      creative_category: hiringCreative.category,
      band_name: resolvedBandName,
      band_id: resolvedBandId || undefined,
      client_id: hubUserMeta.id,
      payer_id: hubUserMeta.id,
      created_by: hubUserMeta.id,
      fee: feeVal,
      currency: hubCurrency,
      timeline_days: Number(newProjectTimeline) || 5,
      enforced_protocols: newProjectProtocols,
      verified_protocols: {},
      status: 'production',
      useMilestones: useMilestonePayout,
      service_tier: activeTier ? activeTier.name : undefined,
      milestones: useMilestonePayout
        ? [
            {
              id: 'm1',
              title: 'Phase 1: Mockup Kickoff',
              percent: 35,
              amount: +(feeVal * 0.35).toFixed(2),
              status: 'locked',
            },
            {
              id: 'm2',
              title: 'Phase 2: Mid-Production Review',
              percent: 35,
              amount: +(feeVal * 0.35).toFixed(2),
              status: 'locked',
            },
            {
              id: 'm3',
              title: 'Phase 3: Final Master Delivery',
              percent: 30,
              amount: +(feeVal - +(feeVal * 0.35).toFixed(2) * 2).toFixed(2),
              status: 'locked',
            },
          ]
        : undefined,
    };

    try {
      const intentRes = await authFetch('/api/payments/create-payout-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: feeVal,
          currency: hubCurrency,
          contractId: draftContract.id,
          creativeId: hiringCreative.id,
          bandId: resolvedBandId || undefined,
          connectAccountId: hiringCreative.stripe_account_id || undefined,
          projectTitle: draftContract.project_title,
          sourceModule: 'creative_crew',
        }),
      });
      const intentData = await intentRes.json().catch(() => ({}));
      if (!intentRes.ok || !intentData?.clientSecret || !intentData?.paymentIntentId) {
        const msg =
          intentData?.error ||
          'Unable to initialize Stripe protected payout intent. Verify you are signed in and Stripe is configured.';
        setHireErrorMsg(msg);
        triggerNotification?.(msg);
        setSubmitting(false);
        return;
      }

      if (!stripePromise) {
        setHireErrorMsg(
          'Stripe publishable key (VITE_STRIPE_PUBLIC_KEY) is not configured on the client, so card confirmation cannot complete.'
        );
        setSubmitting(false);
        return;
      }

      setPendingPaymentStep({
        clientSecret: intentData.clientSecret,
        paymentIntentId: intentData.paymentIntentId,
        draftContract,
      });
      setSubmitting(false);
    } catch (err: any) {
      const msg = err?.message || 'Network error starting Stripe payment intent.';
      setHireErrorMsg(msg);
      triggerNotification?.(msg);
      setSubmitting(false);
    }
  };

  const handleUpdateVerifiedProtocols = (
    contractId: string,
    verifiedMap: Record<string, boolean>
  ) => {
    const updated = contracts.map((c) => {
      if (c.id === contractId) {
        const enforcedKeys = Object.keys(c.enforced_protocols || {}).filter(
          (key) => c.enforced_protocols[key] === true
        );
        const isAllDone =
          enforcedKeys.length > 0 && enforcedKeys.every((key) => verifiedMap[key] === true);

        return {
          ...c,
          verified_protocols: verifiedMap,
          status: (c.status === 'released'
            ? 'released'
            : isAllDone
              ? 'verified'
              : 'production') as 'production' | 'verified' | 'released',
        };
      }
      return c;
    });
    saveContracts(updated);
  };

  const handleAuthorizeRelease = async (contractId: string) => {
    const target = contracts.find((c) => c.id === contractId);
    if (!target) return;

    setReleasingContractId(contractId);
    setContractErrors((prev) => {
      const next = { ...prev };
      delete next[contractId];
      return next;
    });

    try {
      const targetCurrency = normalizeCurrencyCode(target.currency || hubCurrency);
      const res = await authFetch('/api/payments/release-payout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: Number(target.fee) || 250,
          currency: targetCurrency,
          contractId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          data?.error ||
          `Payout release failed (HTTP ${res.status}). Ensure this contract was funded via Stripe and the creative has a verified Stripe Connect account.`;
        setContractErrors((prev) => ({ ...prev, [contractId]: msg }));
        triggerNotification?.(msg);
        return;
      }

      const updated = contracts.map((c) => {
        if (c.id === contractId) {
          const releasedMilestones = c.milestones?.map((m) => ({
            ...m,
            status: 'released' as const,
          }));
          return {
            ...c,
            status: 'released' as const,
            milestones: releasedMilestones,
          };
        }
        return c;
      });
      await saveContracts(updated);

      triggerNotification?.(
        `Protected payout of ${formatCurrency(target.fee, targetCurrency)} released to ${target.creative_name}.`
      );
      addLog?.(
        `Released protected payout of ${formatCurrency(target.fee, targetCurrency)} via Stripe Connect to ${target.creative_name}.`
      );
    } catch (err: any) {
      const msg =
        err?.message || 'Unable to reach payment server to release payout. Please try again.';
      setContractErrors((prev) => ({ ...prev, [contractId]: msg }));
      triggerNotification?.(msg);
    } finally {
      setReleasingContractId(null);
    }
  };

  const handleReleaseMilestone = (contractId: string, milestoneId: string) => {
    const updated = contracts.map((c) => {
      if (c.id === contractId && c.milestones) {
        const updatedMilestones = c.milestones.map((m) =>
          m.id === milestoneId ? { ...m, status: 'released' as const } : m
        );
        const releasedM = c.milestones.find((m) => m.id === milestoneId);
        const contractCurr = normalizeCurrencyCode(c.currency || hubCurrency);
        if (releasedM) {
          triggerNotification?.(
            `Milestone "${releasedM.title}" (${formatCurrency(releasedM.amount, contractCurr)}) marked for disbursement.`
          );
          addLog?.(
            `Approved milestone "${releasedM.title}" (${formatCurrency(releasedM.amount, contractCurr)}) for "${c.project_title}".`
          );
        }
        return {
          ...c,
          milestones: updatedMilestones,
        };
      }
      return c;
    });
    saveContracts(updated);
  };

  const handleCreateRfp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRfpTitle.trim() || !newRfpDesc.trim()) {
      triggerNotification?.('Please fill out all required job bulletin fields.');
      return;
    }

    const newRfp: CreativeRFP = {
      id: `rfp-${Date.now()}`,
      created_at: new Date().toISOString(),
      title: newRfpTitle.trim(),
      category: newRfpCategory,
      description: newRfpDesc.trim(),
      budget: Number(newRfpBudget) || 250,
      currency: hubCurrency,
      delivery_by: newRfpDeliveryBy || '2026-06-30',
      band_name: resolvedBandName,
      band_id: resolvedBandId || undefined,
      pitches: [],
    };

    const updated = [newRfp, ...rfps];
    saveRFPs(updated);

    triggerNotification?.(`Job posted: "${newRfp.title}" is now live on your bulletin.`);
    addLog?.(`Posted creative job bulletin "${newRfp.title}" (${newRfp.category}).`);

    setNewRfpTitle('');
    setNewRfpDesc('');
    setNewRfpBudget(250);
    setNewRfpDeliveryBy('2026-06-30');
    setNewRfpCategory('visual');
    setShowRfpForm(false);
  };

  const handleDeleteRfp = (rfpId: string) => {
    const target = rfps.find((r) => r.id === rfpId);
    const updated = rfps.filter((r) => r.id !== rfpId);
    saveRFPs(updated);
    if (target) {
      triggerNotification?.(`Removed bulletin "${target.title}".`);
    }
  };

  const handleAcceptPitch = (rfpId: string, pitchId: string) => {
    const rfp = rfps.find((r) => r.id === rfpId);
    if (!rfp) return;
    const pitch = rfp.pitches?.find((p) => p.id === pitchId);
    if (!pitch) return;

    const matchingTalent = talents.find(
      (t) => t.id === pitch.creative_id || t.name.toLowerCase() === pitch.creative_name.toLowerCase()
    ) || {
      id: pitch.creative_id,
      name: pitch.creative_name,
      category: rfp.category,
      categoryLabel:
        rfp.category === 'audio'
          ? 'Audio Engineering'
          : rfp.category === 'media'
            ? 'Media Production'
            : 'Visual Arts',
      title_block: pitch.creative_name,
      skills: [],
      location: 'Remote',
      rate_range: formatCurrency(rfp.budget, rfp.currency || hubCurrency),
      bio: pitch.pitch_text,
    };

    openHireModal(matchingTalent);
    setNewProjectTitle(rfp.title);
    setNewProjectFee(rfp.budget);
    setUseMilestonePayout(true);

    const updatedRfps = rfps.filter((r) => r.id !== rfpId);
    saveRFPs(updatedRfps);
    triggerNotification?.(
      `Accepted pitch from ${pitch.creative_name}. Complete Stripe authorization to lock ${formatCurrency(rfp.budget, rfp.currency || hubCurrency)}.`
    );
  };

  // Lookbook feed combining uploaded Supabase/local lookbook works with curated talent cards
  const allLookbookItems = useMemo(() => {
    let userPushedLookbook: any[] = [];
    try {
      userPushedLookbook = JSON.parse(localStorage.getItem('nexus_core_lookbook_feed') || '[]');
    } catch {
      userPushedLookbook = [];
    }

    if (supabaseLookbook && supabaseLookbook.length > 0) {
      supabaseLookbook.forEach((sbItem: any) => {
        if (!userPushedLookbook.find((l: any) => l.id === sbItem.id)) {
          userPushedLookbook.push({
            id: sbItem.id,
            talentId: sbItem.talent_id,
            imageUrl: sbItem.image_url,
            mediaType: sbItem.media_type || 'image',
            externalUrl: sbItem.external_url || '',
            timestamp: new Date(sbItem.created_at).getTime(),
          });
        }
      });
    }

    return processedTalents.flatMap((talent) => {
      const talentPushed = userPushedLookbook.filter((l) => l.talentId === talent.id);
      if (talentPushed.length > 0) {
        return talentPushed.map((p) => ({
          id: `pushed-${p.id}`,
          talent,
          imageUrl: p.imageUrl,
          mediaType: p.mediaType || 'image',
          externalUrl: p.externalUrl || '',
          genre: p.genre,
          microGenre: p.microGenre,
        }));
      }

      return [
        {
          id: `${talent.id}-showcase`,
          talent,
          imageUrl: talent.avatar_url || '',
          mediaType: talent.category === 'audio' ? 'audio' : 'card',
          externalUrl: '',
          genre: undefined as string | undefined,
          microGenre: undefined as string | undefined,
        },
      ];
    });
  }, [processedTalents, supabaseLookbook]);

  const drawerAudioUrl = selectedDrawerTalent?.audio_url || '';

  return (
    <div className="w-full bg-[#090a0f] text-zinc-100 p-3 sm:p-5 space-y-5 rounded-xl border border-zinc-800/80 relative">
      {/* SINGLE UNIFIED FULLSCREEN LOOKBOOK MODAL */}
      {fullscreenLookbookItem && (
        <div
          className="fixed inset-0 bg-black/95 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-6"
          onClick={() => setFullscreenLookbookItem(null)}
        >
          <div
            className="bg-[#090a0f] border border-zinc-800 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 bg-black/60 border-b border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                {fullscreenLookbookItem.talent.avatar_url ? (
                  <img
                    src={fullscreenLookbookItem.talent.avatar_url}
                    alt={fullscreenLookbookItem.talent.name}
                    className="w-9 h-9 rounded-full object-cover border border-zinc-700 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-violet-950 flex items-center justify-center border border-violet-700/60 shrink-0">
                    <span className="text-xs font-bold text-violet-300">
                      {fullscreenLookbookItem.talent.name.charAt(0).toUpperCase()}
                    </span>
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white truncate">
                    {fullscreenLookbookItem.talent.name}
                  </h3>
                  <span className="text-xs text-violet-400 block truncate">
                    {fullscreenLookbookItem.talent.categoryLabel} · {fullscreenLookbookItem.talent.rate_range}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    toggleFollowTalent(fullscreenLookbookItem.talent.id, fullscreenLookbookItem.talent.name)
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                    followedTalents.includes(fullscreenLookbookItem.talent.id)
                      ? 'bg-violet-950/60 border-violet-500/40 text-violet-300'
                      : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                  }`}
                >
                  {followedTalents.includes(fullscreenLookbookItem.talent.id) ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5" /> Following
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5" /> Follow
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const t = fullscreenLookbookItem.talent;
                    setFullscreenLookbookItem(null);
                    setSelectedDrawerTab('specs');
                    setSelectedDrawerTalent(t);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white cursor-pointer"
                >
                  Specs & Gear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const t = fullscreenLookbookItem.talent;
                    setFullscreenLookbookItem(null);
                    openHireModal(t);
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white cursor-pointer flex items-center gap-1.5"
                >
                  <Briefcase className="w-3.5 h-3.5" /> Hire Artist
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenLookbookItem(null)}
                  className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-black overflow-y-auto flex items-center justify-center p-4 min-h-[280px] max-h-[62vh]">
              {(() => {
                const item = fullscreenLookbookItem;
                const url = item.externalUrl || item.imageUrl || '';
                const isExternal =
                  item.mediaType === 'external' ||
                  Boolean(item.externalUrl) ||
                  url.includes('youtube.com') ||
                  url.includes('youtu.be') ||
                  url.includes('vimeo.com') ||
                  url.includes('spotify.com') ||
                  url.includes('soundcloud.com');
                const embed = isExternal ? getEmbedData(url) : null;

                if (isExternal && embed?.embedUrl) {
                  if (embed.type === 'youtube' || embed.type === 'vimeo') {
                    return (
                      <iframe
                        src={embed.embedUrl}
                        className="w-full aspect-video max-h-[56vh] rounded-xl border border-zinc-800 bg-zinc-950"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                        title="Portfolio Video Preview"
                      />
                    );
                  }
                  if (embed.type === 'spotify' || embed.type === 'soundcloud') {
                    return (
                      <iframe
                        src={embed.embedUrl}
                        width="100%"
                        height={embed.type === 'spotify' ? '352' : '166'}
                        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                        loading="lazy"
                        title="Portfolio Audio Preview"
                        className="rounded-xl max-w-2xl"
                      />
                    );
                  }
                }

                if (item.mediaType === 'video' && url) {
                  return (
                    <video
                      src={url}
                      controls
                      autoPlay
                      className="max-h-[56vh] max-w-full rounded-xl object-contain"
                    />
                  );
                }

                if (item.mediaType === 'audio' && url) {
                  return (
                    <div className="w-full max-w-md p-8 bg-[#090a0f] border border-zinc-800 rounded-2xl flex flex-col items-center gap-4">
                      <Music className="w-12 h-12 text-emerald-400" />
                      <audio src={url} controls preload="none" className="w-full" />
                    </div>
                  );
                }

                if (url && !brokenImageIds[item.id]) {
                  return (
                    <img
                      src={url}
                      alt={item.talent.name}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImageIds((prev) => ({ ...prev, [item.id]: true }))}
                      className="max-h-[56vh] max-w-full rounded-xl object-contain"
                    />
                  );
                }

                return (
                  <div className="w-full max-w-lg p-8 rounded-2xl border border-zinc-800 bg-gradient-to-br from-[#090a0f] via-[#12131c] to-violet-950/30 text-center space-y-3">
                    <Sparkles className="w-8 h-8 text-violet-400 mx-auto" />
                    <div className="text-base font-bold text-white">{item.talent.name}</div>
                    <p className="text-xs text-zinc-400 leading-relaxed">{item.talent.bio}</p>
                    <div className="text-xs font-mono text-emerald-400">{item.talent.rate_range}</div>
                  </div>
                );
              })()}
            </div>

            <div className="p-4 bg-black/60 border-t border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-zinc-400">
              <span className="truncate">{fullscreenLookbookItem.talent.bio}</span>
              <span className="text-zinc-500 font-mono shrink-0">{fullscreenLookbookItem.talent.location}</span>
            </div>
          </div>
        </div>
      )}

      {/* SLEEK 2x2 SUB-TAB BAR (NO OVERSIZED HERO BANNER) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 bg-black/40 p-1.5 rounded-xl border border-zinc-800/80">
        <button
          type="button"
          onClick={() => setActiveTab('discover')}
          className={`px-3 py-2.5 rounded-lg text-xs font-bold tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
            activeTab === 'discover'
              ? 'bg-violet-600/20 border border-violet-500/50 text-violet-300'
              : 'border border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900/60'
          }`}
        >
          <span>DISCOVER</span>
          <span className="text-[11px] font-mono tabular-nums text-zinc-400">({processedTalents.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('packages')}
          className={`px-3 py-2.5 rounded-lg text-xs font-bold tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
            activeTab === 'packages'
              ? 'bg-cyan-500/15 border border-cyan-500/50 text-cyan-300'
              : 'border border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900/60'
          }`}
        >
          <span>PACKAGES</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('rfp-bulletin')}
          className={`px-3 py-2.5 rounded-lg text-xs font-bold tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
            activeTab === 'rfp-bulletin'
              ? 'bg-violet-600/20 border border-violet-500/50 text-violet-300'
              : 'border border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900/60'
          }`}
        >
          <span>BULLETIN</span>
          {rfps.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-zinc-300">({rfps.length})</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('contracts')}
          className={`px-3 py-2.5 rounded-lg text-xs font-bold tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
            activeTab === 'contracts'
              ? 'bg-emerald-500/15 border border-emerald-500/50 text-emerald-300'
              : 'border border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900/60'
          }`}
        >
          <span>CONTRACTS</span>
          {contracts.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-emerald-300">({contracts.length})</span>
          )}
        </button>
      </div>

      {/* LOADING STATE */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-violet-400 animate-spin" />
          <span className="text-xs text-zinc-400 font-mono">Loading creatives network...</span>
        </div>
      ) : (
        <div>
          {/* TAB 1: DISCOVER TALENT */}
          {activeTab === 'discover' && (
            <div className="space-y-4">
              {/* Compact Filter & Segmented Switch Bar */}
              <div className="bg-black/40 border border-zinc-800/80 rounded-xl p-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-center">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search name, skill, or bio..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg text-white text-xs py-2 pl-8 pr-8 focus:outline-none focus:border-violet-500"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white text-xs cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <select
                    value={selectedFilter}
                    onChange={(e) => setSelectedFilter(e.target.value)}
                    className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg text-white text-xs py-2 px-3 focus:outline-none focus:border-violet-500 cursor-pointer"
                  >
                    <option value="all">All Specialties</option>
                    <option value="logo art">Logo Art</option>
                    <option value="album artwork">Album Artwork</option>
                    <option value="layout">Layout Design</option>
                    <option value="graphic design">Graphic Design</option>
                    <option value="merch design">Merchandise Design</option>
                    <option value="typography / lettering">Typography / Lettering</option>
                    <option value="animation / motion graphics">Motion Graphics</option>
                    <option value="3d art & rendering">3D Art & Rendering</option>
                    <option value="mix and master">Mix & Master</option>
                    <option value="foh sound engineer">FOH Sound Engineer</option>
                    <option value="system tech / monitor engineer">Monitor / System Tech</option>
                    <option value="lighting director / ld">Lighting Director</option>
                    <option value="tour management">Tour Management</option>
                    <option value="session musician">Session Musician</option>
                    <option value="photography">Photography</option>
                    <option value="video production">Video Production</option>
                    <option value="music video director">Music Video Director</option>
                    <option value="stage design">Stage Design</option>
                  </select>

                  <input
                    type="text"
                    placeholder="Filter city or market..."
                    value={selectedRegion}
                    onChange={(e) => setSelectedRegion(e.target.value)}
                    className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg text-white text-xs py-2 px-3 focus:outline-none focus:border-violet-500"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as any)}
                      className="flex-1 bg-[#090a0f] border border-zinc-800 rounded-lg text-white text-xs py-2 px-2.5 focus:outline-none focus:border-violet-500 cursor-pointer"
                    >
                      <option value="default">Best Match</option>
                      <option value="availability">Availability</option>
                      <option value="rate-low">Rate: Low to High</option>
                      <option value="rate-high">Rate: High to Low</option>
                    </select>

                    {/* Compact Segmented Grid | List Switch */}
                    <div className="flex items-center bg-[#090a0f] border border-zinc-800 rounded-lg p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewMode('lookbook')}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                          viewMode === 'lookbook'
                            ? 'bg-violet-600 text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <LayoutGrid className="w-3.5 h-3.5" />
                        <span>Grid</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('roster')}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                          viewMode === 'roster'
                            ? 'bg-emerald-500 text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <List className="w-3.5 h-3.5" />
                        <span>List</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {processedTalents.length === 0 ? (
                <div className="py-16 border border-dashed border-zinc-800 rounded-xl text-center bg-black/40 space-y-2">
                  <span className="text-zinc-300 text-sm font-semibold block">
                    No matching specialists found
                  </span>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto">
                    Clear or adjust your specialty, market, or search filters to view all available creatives.
                  </p>
                </div>
              ) : viewMode === 'lookbook' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
                    {allLookbookItems
                      .slice((lookbookPage - 1) * 8, lookbookPage * 8)
                      .map((item, idx) => {
                        const accent = getCategoryAccentClasses(item.talent.category);
                        const hasRealImage =
                          Boolean(item.imageUrl) &&
                          !brokenImageIds[item.id] &&
                          item.mediaType !== 'audio' &&
                          item.mediaType !== 'video';

                        return (
                          <div
                            key={`lookbook-item-${item.id}-${idx}`}
                            onClick={() =>
                              setFullscreenLookbookItem({
                                id: item.id,
                                imageUrl: item.imageUrl,
                                talent: item.talent,
                                mediaType: (item as any).mediaType,
                                externalUrl: (item as any).externalUrl,
                              })
                            }
                            className="relative aspect-square bg-[#090a0f] border border-zinc-800 hover:border-violet-500/60 rounded-xl cursor-pointer group overflow-hidden transition-colors"
                          >
                            {item.mediaType === 'video' && item.imageUrl ? (
                              <video
                                src={item.imageUrl}
                                className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-transform duration-300 group-hover:scale-105 pointer-events-none"
                                muted
                                loop
                                playsInline
                                preload="none"
                              />
                            ) : hasRealImage ? (
                              <img
                                src={item.imageUrl}
                                alt={`${item.talent.name} showcase`}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenImageIds((prev) => ({ ...prev, [item.id]: true }))
                                }
                                className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-transform duration-300 group-hover:scale-105"
                              />
                            ) : (
                              <div className="w-full h-full bg-gradient-to-br from-[#0d0f17] via-[#121320] to-[#1a1328] flex flex-col items-center justify-center p-4 text-center">
                                <div className={`w-11 h-11 rounded-full ${accent.bgTint} border ${accent.border} flex items-center justify-center mb-2`}>
                                  {item.talent.category === 'audio' ? (
                                    <Volume2 className={`w-5 h-5 ${accent.text}`} />
                                  ) : item.talent.category === 'media' ? (
                                    <Play className={`w-5 h-5 ${accent.text}`} />
                                  ) : (
                                    <Sparkles className={`w-5 h-5 ${accent.text}`} />
                                  )}
                                </div>
                                <span className="text-[11px] font-mono text-zinc-400 line-clamp-2">
                                  {(item.talent.skills || []).slice(0, 2).join(' · ') || item.talent.categoryLabel}
                                </span>
                              </div>
                            )}

                            {/* Persistent Mobile-Friendly Bottom Overlay (Always Visible) */}
                            <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/95 via-black/75 to-transparent flex flex-col justify-end">
                              <h4 className="text-white text-xs font-bold truncate">
                                {item.talent.name}
                              </h4>
                              <div className="flex items-center justify-between gap-2 text-[11px] mt-0.5">
                                <span className="text-zinc-300 truncate">
                                  {item.talent.categoryLabel}
                                </span>
                                <span className="text-emerald-400 font-mono tabular-nums shrink-0">
                                  {item.talent.rate_range.split(' or ')[0]}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>

                  {allLookbookItems.length > 8 && (
                    <div className="flex items-center justify-between pt-3 border-t border-zinc-800/80 text-xs font-mono">
                      <button
                        type="button"
                        disabled={lookbookPage === 1}
                        onClick={() => setLookbookPage((prev) => Math.max(1, prev - 1))}
                        className="px-3.5 py-1.5 border border-zinc-800 rounded-lg text-zinc-300 hover:border-violet-500 disabled:opacity-40 cursor-pointer"
                      >
                        Prev
                      </button>
                      <span className="text-zinc-400 tabular-nums">
                        Page {lookbookPage} of {Math.max(1, Math.ceil(allLookbookItems.length / 8))}
                      </span>
                      <button
                        type="button"
                        disabled={lookbookPage * 8 >= allLookbookItems.length}
                        onClick={() => setLookbookPage((prev) => prev + 1)}
                        className="px-3.5 py-1.5 border border-zinc-800 rounded-lg text-zinc-300 hover:border-violet-500 disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {processedTalents.map((talent, idx) => {
                    const isExpanded = Boolean(expandedCardIds[talent.id]);
                    const accent = getCategoryAccentClasses(talent.category);
                    const matchingStop = routingStops.find((stop) => {
                      const targetCity = stop.target_region.split(',')[0].trim().toLowerCase();
                      return (
                        targetCity.length > 1 &&
                        (talent.location.toLowerCase().includes(targetCity) ||
                          talent.quick_broadcast?.toLowerCase().includes(targetCity))
                      );
                    });

                    return (
                      <div
                        key={`${talent.id}-${idx}`}
                        className={`bg-black/40 border rounded-xl overflow-hidden flex flex-col justify-between transition-colors ${
                          favorites.includes(talent.id)
                            ? 'border-violet-500/60'
                            : 'border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        {matchingStop && (
                          <div className="bg-emerald-500/10 border-b border-emerald-500/30 px-3.5 py-2 flex items-center justify-between text-xs text-emerald-300">
                            <span className="flex items-center gap-1.5 truncate">
                              <MapPin className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">
                                Route Match: {matchingStop.target_region} ({matchingStop.start_date})
                              </span>
                            </span>
                            <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                              On Route
                            </span>
                          </div>
                        )}

                        <div
                          onClick={() => toggleCardExpanded(talent.id)}
                          className="p-4 space-y-3 cursor-pointer hover:bg-zinc-900/30 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              {talent.avatar_url ? (
                                <img
                                  src={talent.avatar_url}
                                  alt={talent.name}
                                  referrerPolicy="no-referrer"
                                  className="w-11 h-11 rounded-full object-cover border border-zinc-800 shrink-0"
                                />
                              ) : (
                                <div className={`w-11 h-11 rounded-full shrink-0 flex items-center justify-center border text-xs font-bold ${accent.badge}`}>
                                  {talent.name.substring(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <h4 className="text-sm font-bold text-white truncate">
                                  {talent.name}
                                </h4>
                                <div className="flex items-center gap-1.5 text-xs text-zinc-400 flex-wrap">
                                  <span className={accent.text}>{talent.categoryLabel}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{talent.availability_status || 'Available'}</span>
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleFavorite(talent.id, talent.name);
                              }}
                              className={`p-2 rounded-lg border cursor-pointer shrink-0 transition-colors ${
                                favorites.includes(talent.id)
                                  ? 'border-violet-500/60 text-violet-300 bg-violet-500/10'
                                  : 'border-zinc-800 text-zinc-500 hover:text-zinc-200'
                              }`}
                              title={favorites.includes(talent.id) ? 'Remove from Favorites' : 'Save to Favorites'}
                            >
                              <Star className={`w-4 h-4 ${favorites.includes(talent.id) ? 'fill-violet-400 text-violet-400' : ''}`} />
                            </button>
                          </div>

                          <div className="flex items-center justify-between text-xs text-zinc-400 pt-1 border-t border-zinc-800/60">
                            <span className="flex items-center gap-1 truncate">
                              <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                              <span className="truncate">{talent.location.split('Market')[0].trim()}</span>
                            </span>
                            <span className="font-mono tabular-nums text-emerald-400 shrink-0">
                              {talent.rate_range}
                            </span>
                          </div>
                        </div>

                        {isExpanded ? (
                          <div className="px-4 pb-4 pt-2 space-y-3 border-t border-zinc-800/80">
                            {talent.quick_broadcast && (
                              <div className="bg-black/40 border border-zinc-800 rounded-lg p-2.5 text-xs text-zinc-300">
                                {talent.quick_broadcast}
                              </div>
                            )}
                            <p className="text-xs text-zinc-300 leading-relaxed">{talent.bio}</p>
                            {talent.skills.length > 0 && (
                              <div className="text-xs text-zinc-400">
                                {talent.skills.join(' · ')}
                              </div>
                            )}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFollowTalent(talent.id, talent.name);
                                }}
                                className="py-2 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
                              >
                                {followedTalents.includes(talent.id) ? (
                                  <>
                                    <UserCheck className="w-3.5 h-3.5 text-violet-400" /> Following
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="w-3.5 h-3.5" /> Follow
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMessageCreative(talent);
                                }}
                                className="py-2 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <MessageSquare className="w-3.5 h-3.5 text-cyan-400" /> Message
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedDrawerTab('specs');
                                  setSelectedDrawerTalent(talent);
                                  setIsPlayingAudio(false);
                                }}
                                className="py-2 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-violet-300 flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" /> Specs
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openHireModal(talent);
                                }}
                                className="py-2 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Briefcase className="w-3.5 h-3.5" /> Hire
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="px-4 py-2.5 border-t border-zinc-800/70 bg-black/30 flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDrawerTab('specs');
                                  setSelectedDrawerTalent(talent);
                                  setIsPlayingAudio(false);
                                }}
                                className="px-2.5 py-1 rounded-md border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
                              >
                                View Specs
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMessageCreative(talent)}
                                className="px-2.5 py-1 rounded-md border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-300 flex items-center gap-1 cursor-pointer"
                              >
                                <Mail className="w-3 h-3 text-violet-400" />
                                Message
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => openHireModal(talent)}
                              className="px-3 py-1 rounded-md bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
                            >
                              Hire
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* TOUR ROUTING INTERSECT (LIVE FROM ACTIVE BAND SHOWS) */}
              <div className="bg-black/40 border border-zinc-800/80 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsRoutingCollapsed(!isRoutingCollapsed)}
                  className="w-full p-4 flex items-center justify-between gap-2 hover:bg-zinc-900/40 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-xs font-bold uppercase tracking-wider text-white">
                      Tour Routing Intersect
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono">
                    <span>
                      {routingStops.length === 0
                        ? 'No scheduled show stops'
                        : `${routingStops.length} route ${routingStops.length === 1 ? 'stop' : 'stops'}`}
                    </span>
                    {isRoutingCollapsed ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronUp className="w-4 h-4" />
                    )}
                  </div>
                </button>

                {!isRoutingCollapsed && (
                  <div className="p-4 border-t border-zinc-800/80 space-y-3">
                    {routingStops.length === 0 ? (
                      <p className="text-xs text-zinc-400">
                        Add scheduled shows for {resolvedBandName} to cross-reference photographers, sound engineers, and local crew along your tour route.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {routingStops.map((stop) => {
                          const matchingCity = stop.target_region.split(',')[0].trim().toLowerCase();
                          const matchingTalents = talents.filter(
                            (t) =>
                              matchingCity.length > 1 &&
                              (t.location.toLowerCase().includes(matchingCity) ||
                                t.quick_broadcast?.toLowerCase().includes(matchingCity))
                          );

                          return (
                            <div
                              key={stop.id}
                              className="bg-[#090a0f] border border-zinc-800 rounded-xl p-3 space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-white truncate">{stop.target_region}</span>
                                <span className="text-emerald-400 font-mono tabular-nums shrink-0">{stop.start_date}</span>
                              </div>
                              {stop.venue_name && (
                                <div className="text-[11px] text-zinc-400 truncate">{stop.venue_name}</div>
                              )}
                              <div className="space-y-1.5 border-t border-zinc-800/80 pt-2">
                                {matchingTalents.length === 0 ? (
                                  <span className="text-xs text-zinc-500 block">
                                    No local creatives listed in this city yet
                                  </span>
                                ) : (
                                  matchingTalents.map((match) => (
                                    <div key={match.id} className="flex items-center justify-between gap-2 text-xs">
                                      <span className="text-emerald-300 truncate">{match.name}</span>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedDrawerTab('specs');
                                            setSelectedDrawerTalent(match);
                                          }}
                                          className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                                        >
                                          Specs
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openHireModal(match)}
                                          className="px-2 py-0.5 rounded bg-emerald-500 text-black text-[11px] font-bold cursor-pointer"
                                        >
                                          Book
                                        </button>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: SERVICE PACKAGES */}
          {activeTab === 'packages' && (
            <CreativeServicePackagesView
              mode="marketplace"
              currentUserId={hubUserMeta.id}
              isCreativeUser={hubUserMeta.isCreative}
              activeBandId={resolvedBandId}
              buyerName={resolvedBandName}
              onNotify={triggerNotification}
            />
          )}

          {/* TAB 3: GIG BULLETIN */}
          {activeTab === 'rfp-bulletin' && (
            <div className="space-y-4">
              <div className="bg-black/40 border border-zinc-800/80 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-white">Open Creative Job Postings</h3>
                  <p className="text-xs text-zinc-400">
                    Post fixed-budget briefs for {resolvedBandName} and review incoming creative pitches.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRfpForm(!showRfpForm)}
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  {showRfpForm ? 'Close Form' : 'Post a Job'}
                </button>
              </div>

              {showRfpForm && (
                <form
                  onSubmit={handleCreateRfp}
                  className="bg-black/40 border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="text-xs text-zinc-400 block">Project Title *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Tape Cover Layout for Fall Tour"
                        value={newRfpTitle}
                        onChange={(e) => setNewRfpTitle(e.target.value)}
                        className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg focus:border-violet-500 text-white text-xs p-2.5 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs text-zinc-400 block">Specialty Category *</label>
                      <select
                        value={newRfpCategory}
                        onChange={(e) => setNewRfpCategory(e.target.value as any)}
                        className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg focus:border-violet-500 text-white text-xs p-2.5 focus:outline-none"
                      >
                        <option value="visual">Visual Art & Print Design</option>
                        <option value="audio">Audio Stems / Mix & Mastering</option>
                        <option value="media">Media Filming / Multicam Recaps</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="text-xs text-zinc-400 block">
                        Flat Fee Budget ({getCurrencySymbol(hubCurrency)} {hubCurrency}) *
                      </label>
                      <input
                        type="number"
                        required
                        min={50}
                        value={newRfpBudget}
                        onChange={(e) => setNewRfpBudget(Number(e.target.value))}
                        className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg focus:border-violet-500 text-white font-mono text-xs p-2.5 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs text-zinc-400 block">Delivery Deadline *</label>
                      <input
                        type="date"
                        required
                        value={newRfpDeliveryBy}
                        onChange={(e) => setNewRfpDeliveryBy(e.target.value)}
                        className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg focus:border-violet-500 text-white font-mono text-xs p-2.5 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs text-zinc-400 block">Deliverables & Technical Specs *</label>
                    <textarea
                      required
                      rows={3}
                      placeholder="Specify formats, dimensions, stem requirements, or reference links..."
                      value={newRfpDesc}
                      onChange={(e) => setNewRfpDesc(e.target.value)}
                      className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg focus:border-violet-500 text-white text-xs p-2.5 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs py-3 rounded-lg cursor-pointer"
                  >
                    Publish Job Posting
                  </button>
                </form>
              )}

              {rfps.length === 0 ? (
                <div className="py-16 border border-dashed border-zinc-800 rounded-xl text-center bg-black/40 space-y-2">
                  <span className="text-zinc-300 text-sm font-semibold block">
                    No active job postings for {resolvedBandName}
                  </span>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto">
                    Click &ldquo;Post a Job&rdquo; above to share project specs and collect creative pitches.
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {rfps.map((rfp, idx) => {
                    const pitches = rfp.pitches || [];
                    const pitchesOpen = Boolean(expandedRfpPitches[rfp.id]);
                    const catAccent = getCategoryAccentClasses(rfp.category);

                    return (
                      <div
                        key={`${rfp.id}-${idx}`}
                        className="bg-black/40 border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 text-xs text-zinc-400 flex-wrap">
                              <span className={`font-semibold capitalize ${catAccent.text}`}>
                                {rfp.category}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Posted by {rfp.band_name}</span>
                              <span aria-hidden="true">·</span>
                              <span>Due {rfp.delivery_by}</span>
                            </div>
                            <h3 className="text-base font-bold text-white">{rfp.title}</h3>
                          </div>

                          <div className="text-left sm:text-right shrink-0">
                            <div className="text-base font-mono font-bold tabular-nums text-emerald-400">
                              {formatCurrency(rfp.budget, rfp.currency || hubCurrency)}
                            </div>
                            <div className="text-[11px] text-zinc-500">Fixed Budget</div>
                          </div>
                        </div>

                        <p className="text-xs text-zinc-300 leading-relaxed">{rfp.description}</p>

                        <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRfpPitches((prev) => ({
                                ...prev,
                                [rfp.id]: !prev[rfp.id],
                              }))
                            }
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                          >
                            <span>View Pitches ({pitches.length})</span>
                            {pitchesOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteRfp(rfp.id)}
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 text-xs font-semibold text-rose-400 flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Posting</span>
                          </button>
                        </div>

                        {pitchesOpen && (
                          <div className="pt-3 border-t border-zinc-800/80 space-y-2.5">
                            {pitches.length === 0 ? (
                              <div className="p-4 rounded-xl bg-[#090a0f] border border-zinc-800 text-xs text-zinc-400 text-center">
                                No creative pitches submitted for this posting yet.
                              </div>
                            ) : (
                              pitches.map((pitch) => (
                                <div
                                  key={pitch.id}
                                  className="p-3.5 rounded-xl bg-[#090a0f] border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                >
                                  <div className="space-y-1 min-w-0">
                                    <div className="text-xs font-bold text-white">
                                      {pitch.creative_name}
                                    </div>
                                    <p className="text-xs text-zinc-400 leading-relaxed">
                                      {pitch.pitch_text}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleAcceptPitch(rfp.id, pitch.id)}
                                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer shrink-0"
                                  >
                                    Accept Pitch
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: ACTIVE CONTRACTS */}
          {activeTab === 'contracts' && (
            <div className="space-y-4">
              {contracts.length === 0 ? (
                <div className="py-16 border border-dashed border-zinc-800 rounded-xl text-center bg-black/40 space-y-2">
                  <span className="text-zinc-300 text-sm font-semibold block">
                    No active contracts for {resolvedBandName}
                  </span>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto">
                    Hire a creative from Discover or accept a job bulletin pitch to initiate a Stripe-protected contract.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {contracts.map((contract, idx) => {
                    const enforcedKeys = Object.keys(contract.enforced_protocols || {}).filter(
                      (k) => contract.enforced_protocols[k] === true
                    );
                    const pendingCount = enforcedKeys.filter(
                      (k) => !contract.verified_protocols?.[k]
                    ).length;

                    const contractCurr = normalizeCurrencyCode(contract.currency || hubCurrency);

                    if (contract.isRental && contract.rental_details) {
                      const rd = contract.rental_details;
                      return (
                        <div
                          key={`rental-contract-${contract.id}-${idx}`}
                          className="bg-black/40 border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="space-y-1">
                              <span className="text-xs text-violet-400 font-semibold">
                                Equipment Dry-Hire · {rd.days} Days
                              </span>
                              <h3 className="text-base font-bold text-white">
                                {contract.project_title}
                              </h3>
                              <div className="text-xs text-zinc-400">
                                Provider: <strong className="text-zinc-200">{contract.creative_name}</strong>
                              </div>
                            </div>
                            <div className="text-left sm:text-right font-mono tabular-nums">
                              <div className="text-base font-bold text-emerald-400">
                                {formatCurrency(contract.fee, contractCurr)}
                              </div>
                              <div className="text-[11px] text-zinc-400">
                                Deposit: {formatCurrency(rd.security_deposit, contractCurr)} (Refundable)
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#090a0f] border border-zinc-800 rounded-xl p-3">
                            <div>
                              <span className="text-zinc-500 block">Logistics</span>
                              <span className="text-zinc-200">{rd.logistics_type}</span>
                            </div>
                            <div>
                              <span className="text-zinc-500 block">Protection</span>
                              <span className="text-zinc-200">
                                {rd.insurance_active
                                  ? `Comprehensive Equipment Insurance (${formatCurrency(15, contractCurr)}/day)`
                                  : 'Standard Liability Waiver'}
                              </span>
                            </div>
                          </div>

                          {contract.status === 'production' ? (
                            <button
                              type="button"
                              onClick={() => {
                                const updated = contracts.map((c) =>
                                  c.id === contract.id ? { ...c, status: 'released' as const } : c
                                );
                                saveContracts(updated);
                                triggerNotification?.(
                                  'Equipment return recorded and security deposit released.'
                                );
                              }}
                              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer"
                            >
                              Confirm Gear Return & Release Security Deposit ({formatCurrency(rd.security_deposit, contractCurr)})
                            </button>
                          ) : (
                            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>
                                Closed — Equipment returned and {formatCurrency(rd.security_deposit, contractCurr)} security deposit released.
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    }

                    const grossAmount = contract.fee;
                    const platformFee = +(grossAmount * PLATFORM_PAYOUT_FEE_RATE).toFixed(2);
                    const netPayout = +(grossAmount - platformFee).toFixed(2);

                    return (
                      <div
                        key={`${contract.id}-${idx}`}
                        className="bg-black/40 border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-zinc-800/80">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap text-xs text-zinc-400">
                              <span>{contract.creative_name}</span>
                              {contract.service_tier && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-violet-300">{contract.service_tier}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  contract.status === 'released'
                                    ? 'text-emerald-400 font-semibold'
                                    : contract.status === 'verified'
                                      ? 'text-cyan-400 font-semibold'
                                      : 'text-violet-300 font-semibold'
                                }
                              >
                                {contract.status === 'released'
                                  ? 'Finalized & Paid'
                                  : contract.status === 'verified'
                                    ? 'Ready for Payout Release'
                                    : 'In Production'}
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-white">
                              {contract.project_title.replace(/^RFP:\s*/i, '')}
                            </h3>
                          </div>

                          <div className="text-left sm:text-right font-mono tabular-nums shrink-0">
                            <div className="text-base font-bold text-emerald-400">
                              {formatCurrency(contract.fee, contractCurr)}
                            </div>
                            <div className="text-[11px] text-zinc-400">
                              Net to creative: {formatCurrency(netPayout, contractCurr)}
                            </div>
                          </div>
                        </div>

                        {contract.useMilestones && contract.milestones && (
                          <div className="bg-[#090a0f] border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
                            <div className="text-xs font-bold text-violet-300 flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5" />
                              <span>Progressive Payout Milestones</span>
                            </div>
                            <div className="space-y-2">
                              {contract.milestones.map((milestone, mIdx) => {
                                const isReleased = milestone.status === 'released';
                                const canRelease =
                                  !isReleased &&
                                  (mIdx === 0 || contract.milestones![mIdx - 1].status === 'released') &&
                                  contract.status !== 'released';

                                return (
                                  <div
                                    key={`${milestone.id}-${mIdx}`}
                                    className="bg-black/40 border border-zinc-800/80 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                  >
                                    <div>
                                      <div className={isReleased ? 'line-through text-zinc-500 font-semibold' : 'text-white font-semibold'}>
                                        {milestone.title} ({milestone.percent}%)
                                      </div>
                                      <div className="text-emerald-400 font-mono tabular-nums">
                                        {formatCurrency(milestone.amount, contractCurr)}
                                      </div>
                                    </div>
                                    {isReleased ? (
                                      <span className="text-xs text-emerald-400 font-semibold">
                                        Approved
                                      </span>
                                    ) : canRelease ? (
                                      <button
                                        type="button"
                                        onClick={() => handleReleaseMilestone(contract.id, milestone.id)}
                                        className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
                                      >
                                        Approve {formatCurrency(milestone.amount, contractCurr)} Phase
                                      </button>
                                    ) : (
                                      <span className="text-xs text-zinc-500">
                                        Pending prior step
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {contract.status === 'released' ? (
                          <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>
                              All deliverables verified and {formatCurrency(netPayout, contractCurr)} net payout released to {contract.creative_name}.
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between text-xs text-zinc-400">
                              <span>Quality Checklist Verification</span>
                              <span className="font-mono tabular-nums">
                                {pendingCount === 0
                                  ? 'All checks verified'
                                  : `${pendingCount} remaining`}
                              </span>
                            </div>

                            <CreativeWorkspaceProtocols
                              workerCategory={contract.creative_category}
                              activeProtocols={contract.enforced_protocols}
                              verifiedProtocols={contract.verified_protocols || {}}
                              isEditableByBand={false}
                              isReleasing={releasingContractId === contract.id}
                              releaseLabel={`Complete Work & Release Payout (${formatCurrency(netPayout, contractCurr)} Net)`}
                              onCompletedItemsChange={(nextVerified) =>
                                handleUpdateVerifiedProtocols(contract.id, nextVerified)
                              }
                              onSubmitVerification={() => handleAuthorizeRelease(contract.id)}
                            />

                            {contractErrors[contract.id] && (
                              <div className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-3 text-xs text-rose-300 flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                                <span>{contractErrors[contract.id]}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* HIRING CONTRACT CREATION MODAL WITH EMBEDDED STRIPE AUTHORIZATION */}
      {hiringCreative && (
        <div
          className="fixed inset-0 bg-black/90 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => {
            setHiringCreative(null);
            setPendingPaymentStep(null);
          }}
        >
          <div
            className="bg-[#090a0f] border border-zinc-800 rounded-2xl p-5 sm:p-6 max-w-xl w-full space-y-5 overflow-y-auto max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2 text-violet-400">
                <Briefcase className="w-4 h-4" />
                <span className="text-sm font-bold text-white">
                  {pendingPaymentStep ? 'Authorize Protected Payout' : 'Configure Hire Contract'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setHiringCreative(null);
                  setPendingPaymentStep(null);
                }}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {pendingPaymentStep && stripePromise ? (
              <Elements
                stripe={stripePromise}
                options={{
                  clientSecret: pendingPaymentStep.clientSecret,
                  appearance: { theme: 'night' },
                }}
              >
                <StripeHireConfirmForm
                  fee={pendingPaymentStep.draftContract.fee}
                  currency={normalizeCurrencyCode(pendingPaymentStep.draftContract.currency || hubCurrency)}
                  creativeName={hiringCreative.name}
                  onBack={() => setPendingPaymentStep(null)}
                  onConfirmed={(piId) =>
                    finalizeContractCreation(pendingPaymentStep.draftContract, piId)
                  }
                />
              </Elements>
            ) : (
              <>
                <div className="p-3.5 bg-black/40 border border-zinc-800 rounded-xl space-y-1">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-white font-bold">{hiringCreative.name}</span>
                    <span className="text-zinc-400">{hiringCreative.categoryLabel}</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-normal">{hiringCreative.bio}</p>
                  <div className="text-[11px] text-zinc-500">{hiringCreative.location}</div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-zinc-300 block">
                      Service Tier Presets
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {getTalentServiceTiers(hiringCreative.id, hiringCreative.category).map(
                        (tier: any, idx: number) => {
                          const isSelected = selectedTierIdInModal === tier.id;
                          return (
                            <button
                              type="button"
                              key={`${tier.id}-${idx}`}
                              onClick={() => {
                                setSelectedTierIdInModal(tier.id);
                                const parsedPrice =
                                  parseInt(tier.price.replace(/[^0-9]/g, ''), 10) || 350;
                                setNewProjectTitle(`${resolvedBandName} · ${tier.name}`);
                                setNewProjectFee(parsedPrice);
                                setNewProjectTimeline(
                                  tier.id === 'pro' ? 30 : tier.id === 'premium' ? 5 : 10
                                );
                              }}
                              className={`border p-3 rounded-xl text-left flex flex-col justify-between transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-violet-500 bg-violet-500/10'
                                  : 'border-zinc-800 bg-black/40 hover:border-zinc-700'
                              }`}
                            >
                              <div>
                                <div className="text-xs font-bold text-white truncate">
                                  {tier.name}
                                </div>
                                <div className="text-sm font-mono font-bold text-emerald-400 my-0.5 tabular-nums">
                                  {tier.price}
                                </div>
                                <p className="text-[11px] text-zinc-400 line-clamp-3">{tier.desc}</p>
                              </div>
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-zinc-300 block">
                      Project Deliverable Title *
                    </label>
                    <input
                      type="text"
                      value={newProjectTitle}
                      onChange={(e) => setNewProjectTitle(e.target.value)}
                      className="w-full bg-black/60 border border-zinc-800 rounded-xl focus:border-violet-500 p-2.5 text-xs text-white focus:outline-none"
                      placeholder="e.g. Custom Album Artwork & Tour Merch Pack"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-zinc-300 block">
                        Flat Fee ({getCurrencySymbol(hubCurrency)} {hubCurrency})
                      </label>
                      <input
                        type="number"
                        min={5}
                        value={newProjectFee}
                        onChange={(e) => setNewProjectFee(Math.max(5, Number(e.target.value)))}
                        className="w-full bg-black/60 border border-zinc-800 rounded-xl focus:border-violet-500 p-2.5 text-xs text-white font-mono focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-zinc-300 block">
                        Delivery Timeline (Days)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={newProjectTimeline}
                        onChange={(e) => setNewProjectTimeline(Math.max(1, Number(e.target.value)))}
                        className="w-full bg-black/60 border border-zinc-800 rounded-xl focus:border-violet-500 p-2.5 text-xs text-white font-mono focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="bg-black/40 p-3.5 border border-zinc-800 rounded-xl flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold text-white block">
                        Progressive Payout Milestones
                      </span>
                      <span className="text-[11px] text-zinc-400 block">
                        Split contract across 3 phases (35% / 35% / 30%) instead of a single lump release.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUseMilestonePayout(!useMilestonePayout)}
                      className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer border shrink-0 ${
                        useMilestonePayout
                          ? 'bg-violet-600 border-violet-500'
                          : 'bg-zinc-900 border-zinc-700'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all ${
                          useMilestonePayout ? 'left-6' : 'left-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  <CreativeWorkspaceProtocols
                    workerCategory={hiringCreative.category}
                    activeProtocols={newProjectProtocols}
                    isEditableByBand={true}
                    onProtocolsChange={(nextProtocols) => setNewProjectProtocols(nextProtocols)}
                  />

                  {(() => {
                    const grossAmount = newProjectFee;
                    const platformFee = +(grossAmount * PLATFORM_PAYOUT_FEE_RATE).toFixed(2);
                    const netPayout = +(grossAmount - platformFee).toFixed(2);
                    return (
                      <div className="bg-black/40 border border-zinc-800 rounded-xl p-3.5 space-y-2 text-xs font-mono">
                        <div className="flex justify-between text-zinc-300">
                          <span>Contract Total</span>
                          <span className="tabular-nums">{formatCurrency(grossAmount, hubCurrency)}</span>
                        </div>
                        <div className="flex justify-between text-zinc-400">
                          <span>Platform Fee (7.77%)</span>
                          <span className="tabular-nums">-{formatCurrency(platformFee, hubCurrency)}</span>
                        </div>
                        <div className="flex justify-between border-t border-zinc-800 pt-2 text-white font-bold">
                          <span>Creative Net Payout</span>
                          <span className="text-emerald-400 tabular-nums">{formatCurrency(netPayout, hubCurrency)}</span>
                        </div>
                      </div>
                    );
                  })()}

                  {hireErrorMsg && (
                    <div className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-3 text-xs text-rose-300 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                      <span>{hireErrorMsg}</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setHiringCreative(null)}
                    className="w-full py-3 px-4 text-xs font-semibold rounded-xl border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleInitiateHirePayment}
                    className="w-full py-3 px-4 text-xs font-bold rounded-xl bg-violet-600 hover:bg-violet-500 text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Initializing Stripe...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Cosign & Lock Payout</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* DRY-HIRE STANDALONE RENTAL MODAL */}
      {rentingCreative && (
        <div
          className="fixed inset-0 bg-black/90 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setRentingCreative(null)}
        >
          <div
            className="bg-[#090a0f] border border-zinc-800 rounded-2xl p-5 sm:p-6 max-w-xl w-full space-y-4 overflow-y-auto max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2 text-violet-400">
                <Box className="w-4 h-4" />
                <span className="text-sm font-bold text-white">Standalone Equipment Dry-Hire</span>
              </div>
              <button
                type="button"
                onClick={() => setRentingCreative(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-black/40 border border-zinc-800 p-3.5 rounded-xl space-y-1">
              <h4 className="text-sm font-bold text-white">{rentingGearItem}</h4>
              <p className="text-xs text-zinc-400">
                Supplied by <strong className="text-zinc-200">{rentingCreative.name}</strong> ({rentingCreative.location})
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400 mb-1 block">Lease Duration</label>
                <div className="flex items-center justify-between bg-black/40 border border-zinc-800 p-2 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setRentalDays((prev) => Math.max(1, prev - 1))}
                    className="px-3 py-1 bg-zinc-900 hover:bg-zinc-800 rounded text-sm font-bold text-white cursor-pointer"
                  >
                    -
                  </button>
                  <span className="text-xs font-mono font-bold text-white tabular-nums">{rentalDays} Days</span>
                  <button
                    type="button"
                    onClick={() => setRentalDays((prev) => Math.min(30, prev + 1))}
                    className="px-3 py-1 bg-zinc-900 hover:bg-zinc-800 rounded text-sm font-bold text-white cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs text-zinc-400 mb-1 block">Refundable Security Deposit</label>
                <div className="bg-black/40 border border-zinc-800 p-3 rounded-xl flex items-center justify-between text-xs font-mono">
                  <span className="text-zinc-400">Refundable Hold</span>
                  <span className="text-emerald-400 font-bold tabular-nums">{formatCurrency(rentalDeposit, hubCurrency)}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-zinc-400 block">Handover Logistics</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'handover', label: 'Direct Handoff' },
                    { id: 'courier', label: 'Flightcase Express' },
                    { id: 'locker', label: 'Studio Locker' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRentalLogistics(opt.id)}
                    className={`border p-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                      rentalLogistics === opt.id
                        ? 'bg-violet-500/15 border-violet-500 text-white'
                        : 'bg-black/40 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="bg-black/40 border border-zinc-800 p-3.5 rounded-xl flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={rentalInsurance}
                onChange={(e) => setRentalInsurance(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded bg-black border-zinc-700 text-violet-600"
              />
              <div className="text-xs">
                <span className="font-semibold text-white block">
                  Add Comprehensive Equipment Insurance (+{formatCurrency(15, hubCurrency)}/day)
                </span>
                <span className="text-zinc-400">Covers accidental damage and transit protection.</span>
              </div>
            </label>

            {(() => {
              const rentalSubtotal = rentalDailyRate * rentalDays;
              const insuranceCost = rentalInsurance ? 15 * rentalDays : 0;
              const platformFee = rentalSubtotal * PLATFORM_PAYOUT_FEE_RATE;
              const totalDueNow = rentalSubtotal + insuranceCost + rentalDeposit + platformFee;
              return (
                <div className="bg-black/40 border border-zinc-800 p-3.5 rounded-xl space-y-1.5 text-xs font-mono">
                  <div className="flex justify-between text-zinc-300">
                    <span>Dry-Hire Fee ({rentalDays}d @ {formatCurrency(rentalDailyRate, hubCurrency)}/day)</span>
                    <span className="tabular-nums">{formatCurrency(rentalSubtotal, hubCurrency)}</span>
                  </div>
                  {rentalInsurance && (
                    <div className="flex justify-between text-zinc-300">
                      <span>Equipment Insurance ({formatCurrency(15, hubCurrency)}/day)</span>
                      <span className="tabular-nums">{formatCurrency(insuranceCost, hubCurrency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-zinc-400">
                    <span>Refundable Security Deposit</span>
                    <span className="tabular-nums">{formatCurrency(rentalDeposit, hubCurrency)}</span>
                  </div>
                  <div className="flex justify-between border-t border-zinc-800 pt-2 text-white font-bold">
                    <span>Total Protected Lease</span>
                    <span className="text-emerald-400 tabular-nums">{formatCurrency(totalDueNow, hubCurrency)}</span>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setRentingCreative(null)}
                className="w-full py-3 px-4 text-xs font-semibold rounded-xl border border-zinc-800 text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreateRental}
                className="w-full py-3 px-4 text-xs font-bold rounded-xl bg-violet-600 hover:bg-violet-500 text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Booking...' : 'Confirm Lease'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DETAILED CREATIVE PROFILE DRAWER */}
      {selectedDrawerTalent && (
        <div className="fixed inset-y-0 right-0 w-full sm:max-w-xl bg-[#090a0f] border-l border-zinc-800 shadow-2xl z-50 flex flex-col justify-between overflow-hidden">
          <div className="p-4 border-b border-zinc-800 bg-black/60 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              {selectedDrawerTalent.avatar_url ? (
                <img
                  src={selectedDrawerTalent.avatar_url}
                  alt={selectedDrawerTalent.name}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-zinc-800 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-violet-950 flex items-center justify-center border border-violet-700 shrink-0">
                  <span className="text-sm font-bold text-violet-300">
                    {selectedDrawerTalent.name.charAt(0).toUpperCase()}
                  </span>
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white truncate">
                  {selectedDrawerTalent.name}
                </h2>
                <span className="text-xs text-violet-400 block truncate">
                  {selectedDrawerTalent.categoryLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  toggleFollowTalent(selectedDrawerTalent.id, selectedDrawerTalent.name)
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                  followedTalents.includes(selectedDrawerTalent.id)
                    ? 'bg-violet-950/60 border-violet-500/40 text-violet-300'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-white'
                }`}
              >
                {followedTalents.includes(selectedDrawerTalent.id) ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" /> Following
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" /> Follow
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedDrawerTalent(null);
                  setIsPlayingAudio(false);
                }}
                className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex bg-black/40 border-b border-zinc-800 text-xs">
            <button
              type="button"
              onClick={() => setSelectedDrawerTab('specs')}
              className={`flex-1 py-3 font-semibold border-b-2 cursor-pointer transition-colors ${
                selectedDrawerTab === 'specs'
                  ? 'border-violet-500 text-white bg-zinc-900/40'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Specs & Portfolio
            </button>
            <button
              type="button"
              onClick={() => setSelectedDrawerTab('coordination')}
              className={`flex-1 py-3 font-semibold border-b-2 cursor-pointer transition-colors ${
                selectedDrawerTab === 'coordination'
                  ? 'border-violet-500 text-white bg-zinc-900/40'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Messages
            </button>
          </div>

          <div className="flex-1 p-5 overflow-y-auto space-y-5">
            {selectedDrawerTab === 'specs' ? (
              <div className="space-y-5">
                <div className="flex justify-between items-start gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-white">{selectedDrawerTalent.name}</h3>
                    <div className="text-xs text-cyan-400">{selectedDrawerTalent.categoryLabel}</div>
                  </div>
                  <div className="bg-black/40 border border-zinc-800 px-3 py-2 rounded-xl text-right shrink-0">
                    <div className="text-[11px] text-zinc-500">Estimated Rate</div>
                    <div className="text-sm font-mono font-bold text-emerald-400 tabular-nums">
                      {selectedDrawerTalent.rate_range}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-zinc-300 leading-relaxed bg-black/40 border border-zinc-800 p-3.5 rounded-xl">
                  {selectedDrawerTalent.bio}
                </p>

                {selectedDrawerTalent.skills.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-zinc-400">Specialties</div>
                    <div className="text-xs text-zinc-200">
                      {selectedDrawerTalent.skills.join(' · ')}
                    </div>
                  </div>
                )}

                {/* Audio / Portfolio Section */}
                <div className="space-y-3 pt-4 border-t border-zinc-800">
                  <div className="text-xs font-semibold text-zinc-300 flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-zinc-400" />
                    <span>Portfolio & Audio Reel</span>
                  </div>

                  {selectedDrawerTalent.category === 'audio' ? (
                    drawerAudioUrl ? (
                      <div className="bg-black/40 border border-zinc-800 p-3.5 rounded-xl space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">Verified Audio Demo</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (!audioRef.current) return;
                              if (isPlayingAudio) {
                                audioRef.current.pause();
                                setIsPlayingAudio(false);
                              } else {
                                audioRef.current.play().catch(() => {});
                                setIsPlayingAudio(true);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            {isPlayingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            <span>{isPlayingAudio ? 'Pause' : 'Play'}</span>
                          </button>
                        </div>
                        <audio
                          ref={audioRef}
                          src={drawerAudioUrl}
                          controls
                          onEnded={() => setIsPlayingAudio(false)}
                          className="w-full"
                        />
                      </div>
                    ) : (
                      <div className="bg-black/40 border border-dashed border-zinc-800 p-4 rounded-xl text-xs text-zinc-400 flex items-center gap-2.5">
                        <Volume2 className="w-4 h-4 text-zinc-500 shrink-0" />
                        <span>Audio preview unavailable — request stems or demo links via Messages.</span>
                      </div>
                    )
                  ) : (
                    (() => {
                      let localGallery: any[] = [];
                      try {
                        const saved = localStorage.getItem(
                          `nexus_core_creative_gallery_${selectedDrawerTalent.id}`
                        );
                        if (saved) {
                          const parsed = JSON.parse(saved);
                          if (Array.isArray(parsed)) localGallery = parsed;
                        }
                      } catch {
                        localGallery = [];
                      }

                      if (localGallery.length === 0) {
                        return (
                          <div className="bg-black/40 border border-dashed border-zinc-800 p-4 rounded-xl text-xs text-zinc-400">
                            No portfolio samples uploaded yet. Message {selectedDrawerTalent.name} or review service tiers below.
                          </div>
                        );
                      }

                      return (
                        <div className="grid grid-cols-2 gap-3">
                          {localGallery.map((item: any, idx: number) => (
                            <div
                              key={item.id || `gal-${idx}`}
                              onClick={() =>
                                setFullscreenLookbookItem({
                                  id: item.id || `gal-${idx}`,
                                  talent: selectedDrawerTalent,
                                  imageUrl: item.imageUrl,
                                  mediaType: item.mediaType || 'image',
                                })
                              }
                              className="aspect-square bg-black border border-zinc-800 hover:border-violet-500/60 rounded-xl overflow-hidden relative cursor-pointer"
                            >
                              {item.imageUrl ? (
                                <img
                                  src={item.imageUrl}
                                  alt={item.title || 'Portfolio piece'}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : null}
                              <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/95 via-black/75 to-transparent">
                                <span className="text-[11px] font-semibold text-white truncate block">
                                  {item.title || 'Showcase Piece'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()
                  )}
                </div>

                {/* Pre-Packaged Service Tiers */}
                <div className="space-y-3 pt-4 border-t border-zinc-800">
                  <div className="text-xs font-semibold text-zinc-300">Service Tier Presets</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {getTalentServiceTiers(selectedDrawerTalent.id, selectedDrawerTalent.category).map(
                      (tier: any, idx: number) => (
                        <button
                          type="button"
                          key={`${tier.id}-${idx}`}
                          onClick={() => {
                            const target = selectedDrawerTalent;
                            setSelectedDrawerTalent(null);
                            setIsPlayingAudio(false);
                            openHireModal(target, tier.id);
                          }}
                          className="border border-zinc-800 bg-black/40 hover:border-violet-500/50 p-3 rounded-xl text-left flex flex-col justify-between cursor-pointer transition-colors"
                        >
                          <div>
                            <div className="text-xs font-bold text-white">{tier.name}</div>
                            <div className="text-xs font-mono font-bold text-emerald-400 my-1 tabular-nums">
                              {tier.price}
                            </div>
                            <p className="text-[11px] text-zinc-400 line-clamp-3">{tier.desc}</p>
                          </div>
                          <span className="text-[11px] text-violet-400 font-semibold mt-2 block">
                            Select Tier
                          </span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Gear Inventory & Dry-Hire */}
                <div className="space-y-3 pt-4 border-t border-zinc-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-300 flex items-center gap-2">
                      <Box className="w-4 h-4 text-zinc-400" />
                      <span>Gear Inventory & Dry-Hire</span>
                    </span>
                    <span className="text-zinc-500">Available for Lease</span>
                  </div>

                  {selectedDrawerTalent.gear && selectedDrawerTalent.gear.length > 0 ? (
                    <div className="space-y-2">
                      {selectedDrawerTalent.gear.map((gearItem, gIdx) => (
                        <div
                          key={`gear-${gIdx}`}
                          className="border border-zinc-800 bg-black/40 p-3 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2"
                        >
                          <span className="text-xs font-semibold text-zinc-200">{gearItem}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const target = selectedDrawerTalent;
                              setSelectedDrawerTalent(null);
                              openRentalModal(target, gearItem);
                            }}
                            className="px-3 py-1 rounded-lg bg-violet-600/20 border border-violet-500/40 text-violet-300 hover:bg-violet-600 hover:text-white text-xs font-semibold cursor-pointer shrink-0"
                          >
                            Rent Standalone
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-500">No standalone dry-hire gear listed.</div>
                  )}
                </div>
              </div>
            ) : (
              /* REAL PERSISTED BAND-SCOPED MESSENGER NOTES (NO FAKE CHATBOT) */
              <div className="flex flex-col h-full space-y-4">
                <div className="bg-black/40 border border-zinc-800 text-xs text-zinc-300 p-3 rounded-xl flex items-center justify-between gap-2">
                  <span>Direct Thread · {selectedDrawerTalent.name}</span>
                  <button
                    type="button"
                    onClick={() => handleMessageCreative(selectedDrawerTalent)}
                    className="text-violet-400 hover:text-violet-300 flex items-center gap-1 cursor-pointer"
                  >
                    <span>Open Messenger</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex-1 space-y-2.5 p-3 bg-black/40 border border-zinc-800 rounded-xl min-h-[260px] max-h-[420px] overflow-y-auto">
                  {(chatMessages[selectedDrawerTalent.id] || []).length === 0 ? (
                    <div className="text-xs text-zinc-500 text-center py-12">
                      No messages sent to {selectedDrawerTalent.name} from {resolvedBandName} yet.
                    </div>
                  ) : (
                    (chatMessages[selectedDrawerTalent.id] || []).map((msg, idx) => (
                      <div
                        key={`${msg.id}-${idx}`}
                        className={`flex flex-col max-w-[85%] ${
                          msg.sender === 'me' ? 'ml-auto items-end' : 'mr-auto items-start'
                        }`}
                      >
                        <div className="text-[11px] text-zinc-500 mb-0.5">
                          {msg.sender === 'me' ? resolvedBandName : selectedDrawerTalent.name} ·{' '}
                          {msg.timestamp}
                        </div>
                        <div
                          className={`p-3 text-xs rounded-xl ${
                            msg.sender === 'me'
                              ? 'bg-violet-950/70 text-violet-100 border border-violet-700/50'
                              : 'bg-zinc-900 text-zinc-200 border border-zinc-800'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendDrawerMessage();
                  }}
                  className="flex gap-2 pt-2 border-t border-zinc-800"
                >
                  <input
                    type="text"
                    value={drawerChatDraft}
                    onChange={(e) => setDrawerChatDraft(e.target.value)}
                    placeholder={`Message ${selectedDrawerTalent.name}...`}
                    className="flex-1 bg-black/60 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                  />
                  <button
                    type="submit"
                    disabled={!drawerChatDraft.trim()}
                    className="px-4 py-2 bg-violet-600 hover:bg-violet-500 rounded-xl text-white disabled:opacity-40 cursor-pointer flex items-center justify-center"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            )}
          </div>

          {selectedDrawerTab === 'specs' && (
            <div className="p-4 border-t border-zinc-800 bg-black/60">
              <button
                type="button"
                onClick={() => {
                  const target = selectedDrawerTalent;
                  setSelectedDrawerTalent(null);
                  setIsPlayingAudio(false);
                  openHireModal(target);
                }}
                className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <Briefcase className="w-4 h-4" />
                <span>Start Protected Contract with {selectedDrawerTalent.name}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
