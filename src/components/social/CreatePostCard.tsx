import React, { useState, useEffect, useRef, useMemo } from 'react';
import { getSupabase } from '../../supabase';
import { getCurrentCoordinates } from '../../services/locationService';
import { getAvailablePersonas, resolveActivePersona } from './utils/personaResolution';
import {
  NetworkEntity,
  FestivalEdition,
  getEntityByIdOrSlug,
  getEditionsForEntity,
  getLineupForEdition,
} from '../../services/networkEntitiesService';
import { CreateEntityModal } from './modals/CreateEntityModal';
import { FestivalLineupEditorModal } from './modals/FestivalLineupEditorModal';
import { FestivalLineupCard } from './cards/FestivalLineupCard';
import {
  Send,
  Pin,
  Image as ImageIcon,
  Video,
  MapPin,
  Music,
  Users,
  BarChart2,
  ShoppingBag,
  Radio,
  Sparkles,
  X,
  AlertTriangle,
  Upload,
  Clock,
  SlidersHorizontal,
  Disc,
  CheckCircle2,
  ListPlus,
  Globe,
  Lock,
  Shirt,
  PlayCircle,
  Youtube,
  Folder,
  Plus,
  RefreshCw,
  Calendar,
  Ticket,
  ExternalLink,
  Loader2,
  Search,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  FileAudio
} from 'lucide-react';
import { authFetch } from '../../utils/apiConfig';
import {
  extractYouTubeVideoId,
  fetchYouTubeOEmbedClient,
  searchYouTubeVideosMultiTier,
  YouTubeSearchResultItem,
} from '../../utils/youtubeUtils';
import { checkDuplicateCommunityEvent, EVENT_CATEGORIES } from '../../utils/communityEventUtils';
import { getExistingPhotoPitAlbums, persistPhotoPitFolders } from './utils/photoPitAlbums';
import { resolveBandcampMetadata, isBandcampUrl, normalizeBandcampUrl, BandcampResolvedData } from '../../utils/socialFeedUtils';
import { BandcampEmbedCard } from './embeds/BandcampEmbedCard';
import { BandcampSearchHelper } from './embeds/BandcampSearchHelper';
import { VenueAutocompleteInput } from './VenueAutocompleteInput';
import { BandTagAutocomplete } from './BandTagAutocomplete';
import { BUILT_IN_BLACK_BOOK_VENUES } from '../../services/venueSearchService';
import { handleImageErrorWithCache } from '../../services/profileImageCacheService';
import { getAllRealBandProfiles } from '../../services/bandProfileSearchService';
import { 
  DEFAULT_PERSONAL_AVATAR, 
  resolveBandLogo, 
  resolvePromoterLogo, 
  resolveCreativeLogo 
} from '../../utils/bandProfileUtils';
import { 
  VIRULENT_EXCISION_SVG_LOGO,
  PROMOTER_SVG_AVATAR,
  VORTEX_GRAPHICS_SVG_AVATAR
} from '../../utils/imageFallbacks';


export type ComposerRoleTheme = 'band' | 'creative' | 'promoter' | 'label' | 'industry_pro' | 'fan_only';

export interface ComposerThemeConfig {
  key: ComposerRoleTheme;
  roleTitle: string;
  cardBg: string;
  panelBg: string;
  innerPanelBg: string;
  attachedTagBg: string;
  attachedTagIcon: string;
  gradientBtn: string;
  cardBorderGlow: string;
  badgeBg: string;
  badgeText: string;
  accentText: string;
  accentBg: string;
  accentHoverBg: string;
  accentBorder: string;
  inputBorder: string;
  inputFocus: string;
  buttonBg: string;
  panelBorder: string;
  panelHeaderBg: string;
  activeBtnStyle: string;
  inactiveBtnStyle: string;
  glowHex: string;
}

export function getComposerRoleTheme(roleOrTheme?: string): ComposerThemeConfig {
  const r = (roleOrTheme || '').toLowerCase();

  if (r === 'band' || r.includes('band') || r.includes('artist')) {
    return {
      key: 'band',
      roleTitle: 'BAND / ARTIST COMPOSER',
      cardBg: 'bg-[#040e0a]',
      panelBg: 'bg-[#020805]',
      innerPanelBg: 'bg-[#031209]',
      attachedTagBg: 'bg-emerald-950 border-emerald-800 text-emerald-200',
      attachedTagIcon: 'text-emerald-400',
      gradientBtn: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500',
      cardBorderGlow: 'border-emerald-500/60 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_30px_rgba(16,185,129,0.35),0_0_60px_rgba(16,185,129,0.2)] hover:border-emerald-400 hover:shadow-[0_0_40px_rgba(16,185,129,0.5)]',
      badgeBg: 'bg-emerald-950/80',
      badgeText: 'text-emerald-300',
      accentText: 'text-emerald-400',
      accentBg: 'bg-emerald-900/50',
      accentHoverBg: 'hover:bg-emerald-900/80',
      accentBorder: 'border-emerald-500/50',
      inputBorder: 'border-emerald-900/40',
      inputFocus: 'focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/30',
      buttonBg: 'bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white shadow-[0_0_20px_rgba(16,185,129,0.4)] border border-emerald-400/30',
      panelBorder: 'border-emerald-900/60',
      panelHeaderBg: 'bg-emerald-950/60',
      activeBtnStyle: 'bg-emerald-950/70 border-emerald-500 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.35)]',
      inactiveBtnStyle: 'bg-[#0a120e] border-emerald-900/40 text-zinc-400 hover:border-emerald-500/60 hover:text-white',
      glowHex: '#10b981'
    };
  }

  if (r === 'creative' || r.includes('creative')) {
    return {
      key: 'creative',
      roleTitle: 'CREATIVE COMPOSER',
      cardBg: 'bg-[#0e040c]',
      panelBg: 'bg-[#080206]',
      innerPanelBg: 'bg-[#12030d]',
      attachedTagBg: 'bg-pink-950 border-pink-800 text-pink-200',
      attachedTagIcon: 'text-pink-400',
      gradientBtn: 'bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500',
      cardBorderGlow: 'border-pink-500/60 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_30px_rgba(236,72,153,0.35),0_0_60px_rgba(236,72,153,0.2)] hover:border-pink-400 hover:shadow-[0_0_40px_rgba(236,72,153,0.5)]',
      badgeBg: 'bg-pink-950/80',
      badgeText: 'text-pink-300',
      accentText: 'text-pink-400',
      accentBg: 'bg-pink-900/50',
      accentHoverBg: 'hover:bg-pink-900/80',
      accentBorder: 'border-pink-500/50',
      inputBorder: 'border-pink-900/40',
      inputFocus: 'focus:border-pink-400 focus:ring-1 focus:ring-pink-400/30',
      buttonBg: 'bg-pink-600 hover:bg-pink-500 active:bg-pink-700 text-white shadow-[0_0_20px_rgba(236,72,153,0.4)] border border-pink-400/30',
      panelBorder: 'border-pink-900/60',
      panelHeaderBg: 'bg-pink-950/60',
      activeBtnStyle: 'bg-pink-950/70 border-pink-500 text-pink-300 shadow-[0_0_12px_rgba(236,72,153,0.35)]',
      inactiveBtnStyle: 'bg-[#120a10] border-pink-900/40 text-zinc-400 hover:border-pink-500/60 hover:text-white',
      glowHex: '#ec4899'
    };
  }

  if (r === 'promoter' || r.includes('promoter') || r.includes('venue')) {
    return {
      key: 'promoter',
      roleTitle: 'PROMOTER COMPOSER',
      cardBg: 'bg-[#0e0e04]',
      panelBg: 'bg-[#080802]',
      innerPanelBg: 'bg-[#121103]',
      attachedTagBg: 'bg-yellow-950 border-yellow-800 text-yellow-200',
      attachedTagIcon: 'text-yellow-400',
      gradientBtn: 'bg-gradient-to-r from-yellow-500 to-amber-600 hover:from-yellow-400 hover:to-amber-500',
      cardBorderGlow: 'border-yellow-400/60 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_30px_rgba(250,204,21,0.35),0_0_60px_rgba(250,204,21,0.2)] hover:border-yellow-300 hover:shadow-[0_0_40px_rgba(250,204,21,0.5)]',
      badgeBg: 'bg-yellow-950/80',
      badgeText: 'text-yellow-300',
      accentText: 'text-yellow-300',
      accentBg: 'bg-yellow-900/50',
      accentHoverBg: 'hover:bg-yellow-900/80',
      accentBorder: 'border-yellow-400/50',
      inputBorder: 'border-yellow-900/40',
      inputFocus: 'focus:border-yellow-300 focus:ring-1 focus:ring-yellow-300/30',
      buttonBg: 'bg-yellow-500 hover:bg-yellow-400 active:bg-yellow-600 text-black font-bold shadow-[0_0_20px_rgba(250,204,21,0.4)] border border-yellow-300/40',
      panelBorder: 'border-yellow-900/60',
      panelHeaderBg: 'bg-yellow-950/60',
      activeBtnStyle: 'bg-yellow-950/70 border-yellow-400 text-yellow-300 shadow-[0_0_12px_rgba(250,204,21,0.35)]',
      inactiveBtnStyle: 'bg-[#12110a] border-yellow-900/40 text-zinc-400 hover:border-yellow-400/60 hover:text-white',
      glowHex: '#facc15'
    };
  }

  if (r === 'label' || r.includes('label')) {
    return {
      key: 'label',
      roleTitle: 'RECORD LABEL COMPOSER',
      cardBg: 'bg-[#0e0a04]',
      panelBg: 'bg-[#080502]',
      innerPanelBg: 'bg-[#120903]',
      attachedTagBg: 'bg-orange-950 border-orange-800 text-orange-200',
      attachedTagIcon: 'text-orange-400',
      gradientBtn: 'bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500',
      cardBorderGlow: 'border-orange-500/60 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_30px_rgba(249,115,22,0.35),0_0_60px_rgba(249,115,22,0.2)] hover:border-orange-400 hover:shadow-[0_0_40px_rgba(249,115,22,0.5)]',
      badgeBg: 'bg-orange-950/80',
      badgeText: 'text-orange-300',
      accentText: 'text-orange-400',
      accentBg: 'bg-orange-900/50',
      accentHoverBg: 'hover:bg-orange-900/80',
      accentBorder: 'border-orange-500/50',
      inputBorder: 'border-orange-900/40',
      inputFocus: 'focus:border-orange-400 focus:ring-1 focus:ring-orange-400/30',
      buttonBg: 'bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white shadow-[0_0_20px_rgba(249,115,22,0.4)] border border-orange-400/30',
      panelBorder: 'border-orange-900/60',
      panelHeaderBg: 'bg-orange-950/60',
      activeBtnStyle: 'bg-orange-950/70 border-orange-500 text-orange-300 shadow-[0_0_12px_rgba(249,115,22,0.35)]',
      inactiveBtnStyle: 'bg-[#120e0a] border-orange-900/40 text-zinc-400 hover:border-orange-500/60 hover:text-white',
      glowHex: '#f97316'
    };
  }

  if (r === 'fan_only' || r.includes('fan')) {
    return {
      key: 'fan_only',
      roleTitle: 'FAN COMPOSER',
      cardBg: 'bg-[#00133b]',
      panelBg: 'bg-[#00133b]',
      innerPanelBg: 'bg-[#001a4d]',
      attachedTagBg: 'bg-cyan-950 border-cyan-800 text-cyan-200',
      attachedTagIcon: 'text-cyan-400',
      gradientBtn: 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500',
      cardBorderGlow: 'border-cyan-500/60 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_30px_rgba(6,182,212,0.35),0_0_60px_rgba(6,182,212,0.2)] hover:border-cyan-400 hover:shadow-[0_0_40px_rgba(6,182,212,0.5)]',
      badgeBg: 'bg-cyan-950/80',
      badgeText: 'text-cyan-300',
      accentText: 'text-cyan-400',
      accentBg: 'bg-cyan-900/50',
      accentHoverBg: 'hover:bg-cyan-900/80',
      accentBorder: 'border-cyan-500/50',
      inputBorder: 'border-cyan-900/40',
      inputFocus: 'focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30',
      buttonBg: 'bg-cyan-600 hover:bg-cyan-500 active:bg-cyan-700 text-white shadow-[0_0_20px_rgba(6,182,212,0.4)] border border-cyan-400/30',
      panelBorder: 'border-cyan-900/60',
      panelHeaderBg: 'bg-cyan-950/60',
      activeBtnStyle: 'bg-cyan-950/70 border-cyan-500 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.35)]',
      inactiveBtnStyle: 'bg-[#001a4d] border-cyan-900/40 text-zinc-400 hover:border-cyan-500/60 hover:text-white',
      glowHex: '#06b6d4'
    };
  }

  // Default: Industry Pro (Purple / Violet)
  return {
    key: 'industry_pro',
    roleTitle: 'INDUSTRY PRO COMPOSER',
    cardBg: 'bg-[#0c0a14]',
    panelBg: 'bg-[#050308]',
    innerPanelBg: 'bg-[#090612]',
    attachedTagBg: 'bg-purple-950 border-purple-800 text-purple-200',
    attachedTagIcon: 'text-purple-400',
    gradientBtn: 'bg-gradient-to-r from-purple-700 to-indigo-600 hover:from-purple-600 hover:to-indigo-500',
    cardBorderGlow: 'border-purple-600/50 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_30px_rgba(168,85,247,0.35),0_0_60px_rgba(147,51,234,0.2)] hover:border-purple-500/80 hover:shadow-[0_0_40px_rgba(168,85,247,0.5)]',
    badgeBg: 'bg-purple-950/80',
    badgeText: 'text-purple-300',
    accentText: 'text-purple-400',
    accentBg: 'bg-purple-900/50',
    accentHoverBg: 'hover:bg-purple-900/80',
    accentBorder: 'border-purple-500/50',
    inputBorder: 'border-purple-900/40',
    inputFocus: 'focus:border-purple-400 focus:ring-1 focus:ring-purple-400/30',
    buttonBg: 'bg-purple-600 hover:bg-purple-500 active:bg-purple-700 text-white shadow-[0_0_20px_rgba(168,85,247,0.4)] border border-purple-400/30',
    panelBorder: 'border-purple-900/60',
    panelHeaderBg: 'bg-purple-950/60',
    activeBtnStyle: 'bg-purple-950/70 border-purple-500 text-purple-300 shadow-[0_0_12px_rgba(168,85,247,0.35)]',
    inactiveBtnStyle: 'bg-[#0d0914] border-purple-900/40 text-zinc-400 hover:border-purple-500/60 hover:text-white',
    glowHex: '#a855f7'
  };
}

export interface CreatePostCardProps {
  isFullScreenModal?: boolean;
  onCloseModal?: () => void;
  roleTheme?: ComposerRoleTheme | ComposerThemeConfig | string;
  portalRole?: string;
  activeBand?: any;
  profileFullLegalName?: string;
  profileHandle?: string;
  profileAvatarUrl?: string;
  userProfile: any;
  postIdentity: string;
  setPostIdentity: (identity: string) => void;
  newPostText: string;
  setNewPostText: (text: string) => void;
  newPostImageUrl: string;
  setNewPostImageUrl: (url: string) => void;
  selectedMediaFiles?: {url: string, type: 'image'|'video', file?: File}[];
  setSelectedMediaFiles?: (files: {url: string, type: 'image'|'video', file?: File}[]) => void;
  handleMediaUpload?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  newPostCategory: string;
  setNewPostCategory: (cat: string) => void;
  handleCreatePost: (e: React.FormEvent) => void;
  availableIdentities?: Array<{ id: string; name: string }>;
  bands?: any[];
  allProfiles?: any[];
  discoverProfiles?: any[];

  // Video & Venue
  youtubeUrl?: string;
  setYoutubeUrl?: (url: string) => void;
  taggedVenue?: string;
  setTaggedVenue?: (venue: string) => void;

  // Poll
  setShowPollModal?: (show: boolean) => void;
  pollQuestion?: string;
  setPollQuestion?: (q: string) => void;
  pollVariant?: 'standard' | 'encore_setlist' | 'promoter_lineup';
  setPollVariant?: (v: 'standard' | 'encore_setlist' | 'promoter_lineup') => void;
  pollOptions?: string[];
  setPollOptions?: (opts: string[]) => void;
  pollIsTimed?: boolean;
  setPollIsTimed?: (isTimed: boolean) => void;
  pollTimerDays?: string;
  setPollTimerDays?: (days: string) => void;
  pollTimerHours?: string;
  setPollTimerHours?: (hours: string) => void;

  // Merch Drop
  setShowMerchDropModal?: (show: boolean) => void;
  merchDropName?: string;
  setMerchDropName?: (name: string) => void;
  merchDropPrice?: string;
  setMerchDropPrice?: (price: string) => void;

  // Songs/Album
  setShowSongModal?: (show: boolean) => void;
  attachedSong?: any;
  setAttachedSong?: (song: any) => void;

  // Tag Band
  taggedBands?: string[];
  setTaggedBands?: (bands: string[]) => void;

  // Tape / Reel
  tapeTitle?: string;
  setTapeTitle?: (title: string) => void;
  tapeBand?: string;
  setTapeBand?: (band: string) => void;
  tapeDate?: string;
  setTapeDate?: (date: string) => void;
  tapeDuration?: string;
  setTapeDuration?: (dur: string) => void;
  tapeAudioUrl?: string;
  setTapeAudioUrl?: (url: string) => void;
  tapeAudioFileName?: string;
  isUploadingTapeAudio?: boolean;
  handleTapeAudioUpload?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  tapeFileInputRef?: React.RefObject<HTMLInputElement>;

  // Scheduler Props
  scheduledTime?: string;
  setScheduledTime?: (val: string) => void;
  handleSchedulePost?: (e: React.FormEvent, scheduledAt: string) => void;
  triggerNotification?: (msg: string) => void;

  // DIY Event & Ticket Props (Optional)
  setShowEventModal?: (show: boolean) => void;
  eventTitle?: string;
  setEventTitle?: (val: string) => void;
  eventType?: string;
  setEventType?: (val: string) => void;
  eventDate?: string;
  setEventDate?: (val: string) => void;
  eventTime?: string;
  setEventTime?: (val: string) => void;
  eventLocationName?: string;
  setEventLocationName?: (val: string) => void;
  eventAddress?: string;
  setEventAddress?: (val: string) => void;
  eventIsSecret?: boolean;
  setEventIsSecret?: (val: boolean) => void;
  eventLineup?: string;
  setEventLineup?: (val: string) => void;
  eventFlyerUrl?: string;
  setEventFlyerUrl?: (val: string) => void;
  eventDescription?: string;
  setEventDescription?: (val: string) => void;
  eventCost?: string;
  setEventCost?: (val: string) => void;
  eventTicketUrl?: string;
  setEventTicketUrl?: (val: string) => void;
  eventData?: any;
  setEventData?: (data: any) => void;
  setUserProfile?: (profile: any) => void;

  // Classifieds & Gear Swap
  classifiedType?: 'gear' | 'classifieds';
  setClassifiedType?: (val: 'gear' | 'classifieds') => void;
  classifiedTitle?: string;
  setClassifiedTitle?: (val: string) => void;
  classifiedPrice?: string;
  setClassifiedPrice?: (val: string) => void;
  classifiedCondition?: string;
  setClassifiedCondition?: (val: string) => void;
  classifiedBrand?: string;
  setClassifiedBrand?: (val: string) => void;
  classifiedYear?: string;
  setClassifiedYear?: (val: string) => void;
  classifiedLocation?: string;
  setClassifiedLocation?: (val: string) => void;
  classifiedDescription?: string;
  setClassifiedDescription?: (val: string) => void;
}

export const CreatePostCard: React.FC<CreatePostCardProps> = ({
  isFullScreenModal = false,
  onCloseModal,
  roleTheme,
  portalRole,
  activeBand,
  profileFullLegalName,
  profileHandle,
  profileAvatarUrl,
  userProfile,
  setUserProfile,
  postIdentity,
  setPostIdentity,
  newPostText,
  setNewPostText,
  newPostImageUrl,
  setNewPostImageUrl,
  selectedMediaFiles = [],
  setSelectedMediaFiles,
  handleMediaUpload,
  newPostCategory,
  setNewPostCategory,
  handleCreatePost,
  availableIdentities = [],
  bands = [],
  allProfiles = [],
  discoverProfiles = [],
  youtubeUrl = '',
  setYoutubeUrl,
  taggedVenue = '',
  setTaggedVenue,
  setShowPollModal,
  pollQuestion = '',
  setPollQuestion,
  pollVariant = 'standard',
  setPollVariant,
  pollOptions = ['', ''],
  setPollOptions,
  pollIsTimed = false,
  setPollIsTimed,
  pollTimerDays = '1',
  setPollTimerDays,
  pollTimerHours = '0',
  setPollTimerHours,
  setShowMerchDropModal,
  merchDropName = '',
  setMerchDropName,
  merchDropPrice = '25',
  setMerchDropPrice,
  setShowSongModal,
  attachedSong,
  setAttachedSong,
  taggedBands = [],
  setTaggedBands,
  tapeTitle = '',
  setTapeTitle,
  tapeBand = '',
  setTapeBand,
  tapeDate = '',
  setTapeDate,
  tapeDuration = '',
  setTapeDuration,
  tapeAudioUrl = '',
  setTapeAudioUrl,
  tapeAudioFileName = '',
  isUploadingTapeAudio = false,
  handleTapeAudioUpload,
  tapeFileInputRef,
  scheduledTime: externalScheduledTime = '',
  setScheduledTime: externalSetScheduledTime,
  handleSchedulePost,
  triggerNotification,

  // DIY Event Props
  setShowEventModal,
  eventTitle = '',
  setEventTitle,
  eventType = 'DIY Show',
  setEventType,
  eventDate = '',
  setEventDate,
  eventTime = '',
  setEventTime,
  eventLocationName = '',
  setEventLocationName,
  eventAddress = '',
  setEventAddress,
  eventIsSecret = false,
  setEventIsSecret,
  eventLineup = '',
  setEventLineup,
  eventFlyerUrl = '',
  setEventFlyerUrl,
  eventDescription = '',
  setEventDescription,
  eventCost = '',
  setEventCost,
  eventTicketUrl = '',
  setEventTicketUrl,
  eventData,
  setEventData,

  // Classifieds & Gear Swap
  classifiedType,
  setClassifiedType,
  classifiedTitle,
  setClassifiedTitle,
  classifiedPrice,
  setClassifiedPrice,
  classifiedCondition,
  setClassifiedCondition,
  classifiedBrand,
  setClassifiedBrand,
  classifiedYear,
  setClassifiedYear,
  classifiedLocation,
  setClassifiedLocation,
  classifiedDescription,
  setClassifiedDescription,
}) => {
  const [entitiesRefreshTick, setEntitiesRefreshTick] = useState(0);
  const [showCreateEntityModal, setShowCreateEntityModal] = useState(false);
  const [lineupModalEntity, setLineupModalEntity] = useState<NetworkEntity | null>(null);
  const [attachedFestivalEditionId, setAttachedFestivalEditionId] = useState<string>('');

  useEffect(() => {
    const handleEntitiesUpdated = () => setEntitiesRefreshTick((t) => t + 1);
    window.addEventListener('nexus_entities_updated', handleEntitiesUpdated);
    return () => window.removeEventListener('nexus_entities_updated', handleEntitiesUpdated);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (attachedFestivalEditionId) {
        localStorage.setItem('nexus_pending_festival_edition_id', attachedFestivalEditionId);
      } else {
        localStorage.removeItem('nexus_pending_festival_edition_id');
      }
    }
  }, [attachedFestivalEditionId]);

  const availablePersonas = useMemo(() => {
    const effectiveBands = (bands && bands.length > 0) ? bands : (availableIdentities && availableIdentities.length > 0 ? availableIdentities : []);
    return getAvailablePersonas({
      portalRole,
      userProfile,
      activeBand,
      bands: effectiveBands,
      profileFullLegalName,
      profileHandle,
      profileAvatarUrl,
    });
  }, [portalRole, userProfile, activeBand, bands, availableIdentities, profileFullLegalName, profileHandle, profileAvatarUrl, entitiesRefreshTick]);

  const activePersona = useMemo(() => {
    const effectiveBands = (bands && bands.length > 0) ? bands : (availableIdentities && availableIdentities.length > 0 ? availableIdentities : []);
    return resolveActivePersona({
      postIdentity,
      portalRole,
      userProfile,
      activeBand,
      bands: effectiveBands,
      profileFullLegalName,
      profileHandle,
      profileAvatarUrl,
    });
  }, [postIdentity, portalRole, userProfile, activeBand, bands, availableIdentities, profileFullLegalName, profileHandle, profileAvatarUrl, entitiesRefreshTick]);

  const effectiveRole = activePersona.type;
  const theme: ComposerThemeConfig = (roleTheme && typeof roleTheme === 'object' && 'roleTitle' in roleTheme) ? (roleTheme as ComposerThemeConfig) : getComposerRoleTheme(effectiveRole);

  const isBandRole = activePersona.type === 'band';
  const isCreativeRole = activePersona.type === 'creative';
  const isLabelRole = activePersona.type === 'label';
  const isPromoterRole = activePersona.type === 'promoter';
  const isFanRole = activePersona.type === 'fan';

  const displayName = activePersona.name;
  const avatarUrl = activePersona.avatarUrl;
  const roleBadgeTitle = activePersona.roleBadge;

  const [activePanel, setActivePanel] = useState<string | null>(null);
  const [isMoreAttachmentsOpen, setIsMoreAttachmentsOpen] = useState(false);
  const [isPhotoPitExpanded, setIsPhotoPitExpanded] = useState(false);
  const [isPhotoDragOver, setIsPhotoDragOver] = useState(false);
  const [tagBandInput, setTagBandInput] = useState('');
  const [showScheduler, setShowScheduler] = useState(false);
  const [localScheduledTime, setLocalScheduledTime] = useState('');
  const [postScope, setPostScope] = useState<'public' | 'followers' | 'private'>('public');
  const [showAdvancedEventDetails, setShowAdvancedEventDetails] = useState(false);
  const panelsAnchorRef = useRef<HTMLDivElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement>(null);

  // Classifieds & Gear Swap Notice internal states & fallback
  const [internalClassifiedType, setInternalClassifiedType] = useState<'gear' | 'classifieds'>('gear');
  const [internalClassifiedTitle, setInternalClassifiedTitle] = useState('');
  const [internalClassifiedPrice, setInternalClassifiedPrice] = useState('150');
  const [internalClassifiedCondition, setInternalClassifiedCondition] = useState('Good');
  const [internalClassifiedBrand, setInternalClassifiedBrand] = useState('');
  const [internalClassifiedYear, setInternalClassifiedYear] = useState('');
  const [internalClassifiedLocation, setInternalClassifiedLocation] = useState('');
  const [internalClassifiedDescription, setInternalClassifiedDescription] = useState('');

  const localClassifiedType = classifiedType !== undefined ? classifiedType : internalClassifiedType;
  const setLocalClassifiedType = setClassifiedType || setInternalClassifiedType;
  const localClassifiedTitle = classifiedTitle !== undefined ? classifiedTitle : internalClassifiedTitle;
  const setLocalClassifiedTitle = setClassifiedTitle || setInternalClassifiedTitle;
  const localClassifiedPrice = classifiedPrice !== undefined ? classifiedPrice : internalClassifiedPrice;
  const setLocalClassifiedPrice = setClassifiedPrice || setInternalClassifiedPrice;
  const localClassifiedCondition = classifiedCondition !== undefined ? classifiedCondition : internalClassifiedCondition;
  const setLocalClassifiedCondition = setClassifiedCondition || setInternalClassifiedCondition;
  const localClassifiedBrand = classifiedBrand !== undefined ? classifiedBrand : internalClassifiedBrand;
  const setLocalClassifiedBrand = setClassifiedBrand || setInternalClassifiedBrand;
  const localClassifiedYear = classifiedYear !== undefined ? classifiedYear : internalClassifiedYear;
  const setLocalClassifiedYear = setClassifiedYear || setInternalClassifiedYear;
  const localClassifiedLocation = classifiedLocation !== undefined ? classifiedLocation : internalClassifiedLocation;
  const setLocalClassifiedLocation = setClassifiedLocation || setInternalClassifiedLocation;
  const localClassifiedDescription = classifiedDescription !== undefined ? classifiedDescription : internalClassifiedDescription;
  const setLocalClassifiedDescription = setClassifiedDescription || setInternalClassifiedDescription;
  const existingPhotoPitAlbums = useMemo(() => {
    const list = getExistingPhotoPitAlbums(userProfile, portalRole);
    return list.length > 0 ? list : ['Profile Pics', 'Cover Images'];
  }, [userProfile, portalRole]);

  const [availableAlbums, setAvailableAlbums] = useState<string[]>(existingPhotoPitAlbums);
  const [selectedAlbum, setSelectedAlbum] = useState<string>('');
  const [isCreatingNewAlbum, setIsCreatingNewAlbum] = useState<boolean>(false);
  const [newAlbumInput, setNewAlbumInput] = useState<string>('');

  useEffect(() => {
    const list = getExistingPhotoPitAlbums(userProfile, portalRole);
    if (list.length > 0) {
      setAvailableAlbums(list);
      setSelectedAlbum((prev) => (!prev ? '' : list.includes(prev) ? prev : ''));
    }
  }, [userProfile, portalRole]);

  // Bandcamp resolution state
  const [bandcampResolved, setBandcampResolved] = useState<BandcampResolvedData | null>(null);
  const [isResolvingBandcamp, setIsResolvingBandcamp] = useState<boolean>(false);

  const handleSelectBandcampTrack = (track: { url: string; title: string; artist: string; artworkUrl?: string }) => {
    setNewPostImageUrl(track.url);
    setIsResolvingBandcamp(true);
    setBandcampResolved({
      success: true,
      embedUrl: null,
      title: track.title,
      artist: track.artist,
      artwork: track.artworkUrl,
      pageUrl: track.url,
      itemType: 'track'
    });
    resolveBandcampMetadata(track.url).then((res) => {
      if (res && res.success && res.embedUrl) {
        setBandcampResolved(res);
      }
      setIsResolvingBandcamp(false);
    }).catch(() => {
      setIsResolvingBandcamp(false);
    });
  };

  useEffect(() => {
    if (!newPostImageUrl || !newPostImageUrl.toLowerCase().includes('bandcamp.com')) {
      setBandcampResolved(null);
      setIsResolvingBandcamp(false);
      return;
    }

    let isMounted = true;
    setIsResolvingBandcamp(true);

    const timer = setTimeout(async () => {
      try {
        const result = await resolveBandcampMetadata(newPostImageUrl);
        if (isMounted) {
          setBandcampResolved((prev) => {
            if (result && result.embedUrl) {
              return {
                ...result,
                title: result.title || prev?.title,
                artist: result.artist || prev?.artist,
                artwork: result.artwork || prev?.artwork,
              };
            }
            return prev || result;
          });
          setIsResolvingBandcamp(false);
        }
      } catch (err) {
        if (isMounted) {
          setIsResolvingBandcamp(false);
        }
      }
    }, 250);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [newPostImageUrl]);

  // Active YouTube video search & preview state
  const [videoSearchInput, setVideoSearchInput] = useState<string>('');
  const [videoSearchResults, setVideoSearchResults] = useState<YouTubeSearchResultItem[]>([]);
  const [isSearchingVideos, setIsSearchingVideos] = useState<boolean>(false);
  const [videoSearchError, setVideoSearchError] = useState<string | null>(null);
  const [hasSearchedVideos, setHasSearchedVideos] = useState<boolean>(false);
  const [showVideoResults, setShowVideoResults] = useState<boolean>(false);
  const [selectedYoutubeMeta, setSelectedYoutubeMeta] = useState<YouTubeSearchResultItem | null>(null);
  const [previewAttachedVideo, setPreviewAttachedVideo] = useState<boolean>(false);
  const videoSearchCacheRef = useRef<Map<string, YouTubeSearchResultItem[]>>(new Map());
  const videoSearchAbortRef = useRef<AbortController | null>(null);
  const videoSearchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!youtubeUrl) {
      setSelectedYoutubeMeta(null);
      setPreviewAttachedVideo(false);
    }
  }, [youtubeUrl]);

  useEffect(() => {
    return () => {
      if (videoSearchDebounceRef.current) clearTimeout(videoSearchDebounceRef.current);
      if (videoSearchAbortRef.current) videoSearchAbortRef.current.abort();
    };
  }, []);

  const enrichYouTubeMetaById = async (videoId: string) => {
    try {
      const clientMeta = await fetchYouTubeOEmbedClient(videoId);
      if (clientMeta?.title) {
        setSelectedYoutubeMeta((prev) => {
          if (prev && prev.videoId === videoId) {
            return {
              ...prev,
              title: clientMeta.title || prev.title,
              channelName: clientMeta.channelName || prev.channelName,
              thumbnailUrl: clientMeta.thumbnailUrl || prev.thumbnailUrl,
            };
          }
          return {
            videoId,
            title: clientMeta.title,
            channelName: clientMeta.channelName || 'YouTube Channel',
            thumbnailUrl: clientMeta.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            url: `https://www.youtube.com/watch?v=${videoId}`,
          };
        });
        return;
      }

      const res = await authFetch(`/api/oembed?videoId=${encodeURIComponent(videoId)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.title) {
        setSelectedYoutubeMeta((prev) => {
          if (prev && prev.videoId === videoId) {
            return {
              ...prev,
              title: data.title || prev.title,
              channelName: data.author || prev.channelName,
              thumbnailUrl: data.thumbnailUrl || prev.thumbnailUrl,
            };
          }
          return {
            videoId,
            title: data.title,
            channelName: data.author || 'YouTube Channel',
            thumbnailUrl: data.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            url: `https://www.youtube.com/watch?v=${videoId}`,
          };
        });
      }
    } catch {
      // Optional oEmbed enrichment failure should not block link attachment
    }
  };

  const runYouTubeSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setVideoSearchResults([]);
      setHasSearchedVideos(false);
      setShowVideoResults(false);
      setVideoSearchError(null);
      return;
    }

    const directId = getYouTubeVideoId(trimmed);
    if (directId) {
      const canonicalUrl = `https://www.youtube.com/watch?v=${directId}`;
      if (setYoutubeUrl) setYoutubeUrl(canonicalUrl);
      setVideoSearchError(null);
      setShowVideoResults(false);
      setPreviewAttachedVideo(false);
      enrichYouTubeMetaById(directId);
      return;
    }

    if (trimmed.length < 2) {
      setVideoSearchError('Enter at least 2 characters to search YouTube.');
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = videoSearchCacheRef.current.get(cacheKey);
    if (cached) {
      setVideoSearchResults(cached);
      setHasSearchedVideos(true);
      setShowVideoResults(true);
      setVideoSearchError(null);
      return;
    }

    if (videoSearchAbortRef.current) {
      videoSearchAbortRef.current.abort();
    }
    const controller = new AbortController();
    videoSearchAbortRef.current = controller;

    setIsSearchingVideos(true);
    setVideoSearchError(null);
    setHasSearchedVideos(true);
    setShowVideoResults(true);

    try {
      const items = await searchYouTubeVideosMultiTier(trimmed, 12, controller.signal);
      videoSearchCacheRef.current.set(cacheKey, items);
      setVideoSearchResults(items);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setVideoSearchError(
        err?.message || 'Unable to search YouTube right now. Try again or paste a direct link.'
      );
      setVideoSearchResults([]);
    } finally {
      if (videoSearchAbortRef.current === controller) {
        setIsSearchingVideos(false);
      }
    }
  };

  const handleVideoSearchInputChange = (val: string) => {
    setVideoSearchInput(val);
    setVideoSearchError(null);

    if (videoSearchDebounceRef.current) {
      clearTimeout(videoSearchDebounceRef.current);
    }

    const trimmed = val.trim();
    if (!trimmed) {
      setVideoSearchResults([]);
      setHasSearchedVideos(false);
      setShowVideoResults(false);
      return;
    }

    const directId = getYouTubeVideoId(trimmed);
    if (directId) {
      const canonicalUrl = `https://www.youtube.com/watch?v=${directId}`;
      if (setYoutubeUrl) setYoutubeUrl(canonicalUrl);
      setShowVideoResults(false);
      setPreviewAttachedVideo(false);
      enrichYouTubeMetaById(directId);
      return;
    }

    if (trimmed.length >= 3) {
      videoSearchDebounceRef.current = setTimeout(() => {
        runYouTubeSearch(trimmed);
      }, 500);
    }
  };

  const handleSelectYouTubeVideo = (video: YouTubeSearchResultItem) => {
    if (setYoutubeUrl) {
      setYoutubeUrl(video.url || `https://www.youtube.com/watch?v=${video.videoId}`);
    }
    setSelectedYoutubeMeta(video);
    setPreviewAttachedVideo(false);
    setShowVideoResults(false);
    setVideoSearchError(null);
  };

  const [scrapedLocation, setScrapedLocation] = useState<string | null>(null);
  const [isScrapingLocation, setIsScrapingLocation] = useState<boolean>(false);
  const [includeAutoLocation, setIncludeAutoLocation] = useState<boolean>(true);

  // Real-time duplicate check for Show / Fest / Tour event details
  const dupCheck = useMemo(() => {
    return checkDuplicateCommunityEvent({
      title: eventTitle || '',
      date: eventDate || '',
      venue: eventLocationName || taggedVenue || '',
      ticketUrl: eventTicketUrl || '',
    });
  }, [eventTitle, eventDate, eventLocationName, taggedVenue, eventTicketUrl]);

  const handleClearEventDetails = () => {
    setEventTitle?.('');
    setEventDate?.('');
    setEventTime?.('');
    setEventLocationName?.('');
    setEventAddress?.('');
    setEventLineup?.('');
    setEventCost?.('');
    setEventTicketUrl?.('');
    setEventDescription?.('');
    setEventFlyerUrl?.('');
    setEventIsSecret?.(false);
    setEventData?.(null);
  };

  // Expanded Mention / Tag State (@ query for Profiles, Bands, and Venues)
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionSuggestions, setMentionSuggestions] = useState<any[]>([]);
  const [mentionIndex, setMentionIndex] = useState<number>(-1);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mentionCursorPos, setMentionCursorPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (mentionQuery === null) {
      setMentionSuggestions([]);
      return;
    }
    
    let isMounted = true;

    const searchAll = async () => {
      const results: any[] = [];
      const q = (mentionQuery || '').toLowerCase().trim();
      const seenBandNames = new Set<string>();
      const seenUserKeys = new Set<string>();
      const seenUserNames = new Set<string>();

      // 1. Search Real Band Profiles App-Wide (Supabase 'bands' table, Community Seeds, Context Bands)
      try {
        const realBands = await getAllRealBandProfiles(bands || []);
        const matchedBands = realBands.filter((b) => {
          const bName = (b.name || '').toLowerCase();
          const bGenre = (b.genre || '').toLowerCase();
          const bLoc = (b.location || '').toLowerCase();
          const bSlug = (b.slug || '').toLowerCase();
          return !q || bName.includes(q) || bGenre.includes(q) || bLoc.includes(q) || bSlug.includes(q);
        }).slice(0, 10);

        matchedBands.forEach((b) => {
          const bandNameLower = (b.name || '').toLowerCase().trim();
          if (!bandNameLower || seenBandNames.has(bandNameLower)) return;
          seenBandNames.add(bandNameLower);

          const key = `band_${b.id || b.name}`;
          
          // Guarantee authentic band logos for specific core bands if missing
          let bandAvatar = b.avatar || (b as any).logo_url || (b as any).avatar_url;
          if (bandNameLower.includes('virulent excision') && (!bandAvatar || bandAvatar.includes('default') || bandAvatar.includes('profile-avatar'))) {
            bandAvatar = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1786739491396.jpg?t=1786739491396';
          } else if (bandNameLower.includes('cranial impalement') && (!bandAvatar || bandAvatar.includes('default') || bandAvatar.includes('profile-avatar'))) {
            bandAvatar = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/community-avatar_1790608983047_1790608983069.jpg?t=1790608983069';
          }
          if (!bandAvatar || bandAvatar.includes('profile-avatar') || bandAvatar.includes('photo-1534528741775')) {
            bandAvatar = resolveBandLogo({ name: b.name, id: b.id }, null) || (bandNameLower.includes('virulent excision') ? VIRULENT_EXCISION_SVG_LOGO : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=400');
          }

          results.push({
            id: key,
            tagType: 'band',
            name: b.name,
            handle: b.slug || b.name,
            avatar: bandAvatar,
            subtitle: `🎵 Band ${b.genre ? `• ${b.genre}` : ''}${b.location ? ` • ${b.location}` : ''}`
          });
        });
      } catch (e) {
        console.warn("[CreatePostCard] Band search notice:", e);
      }

      // Helper to process and register personal/scene profiles and their associated entities
      const processProfile = (p: any, source: string) => {
        if (!p) return;
        const fullName = (p.full_name || p.name || p.display_name || '').trim();
        const handle = (p.console_handle || p.handle || p.username || '').trim().replace(/^@+/, '');
        const email = (p.email || '').trim().toLowerCase();
        const accType = (p.account_type || p.active_workspace || p.role || p.portalRole || '').toLowerCase();

        const isFan = accType === 'fan' || accType === 'fan_only' || accType.includes('fan');
        const isIndustryPro = accType === 'industry pro' || accType === 'industry_pro' || accType.includes('industry');
        const affiliatedBand = (p.band_name || p.bandName || '').trim();
        const affiliatedBandLower = affiliatedBand.toLowerCase();

        // 1. Check & Register Promoter Entity if present on this profile
        const promoterBrand = (
          p.promoter_name || 
          p.promoter_agency || 
          p.promoter_brand || 
          p.brand_name ||
          p.agency_name ||
          p.promoter_metadata?.brand_name || 
          p.promoter_metadata?.agency_name || 
          (accType === 'promoter' ? (fullName || p.name) : '') || 
          ''
        ).trim();

        if (promoterBrand && promoterBrand.toLowerCase() !== fullName.toLowerCase()) {
          const promNameLower = promoterBrand.toLowerCase();
          const promMatches = !q ||
            promNameLower.includes(q) ||
            'promoter'.includes(q) ||
            (p.promoter_region || p.promoter_metadata?.region || p.city || '').toLowerCase().includes(q);

          const promKey = `promoter_${(p.promoter_id || p.id || promoterBrand).toString().toLowerCase()}`;
          const promDedupKey = `promoter_${promNameLower}`;

          if (promMatches && !seenUserKeys.has(promKey) && !seenUserNames.has(promDedupKey)) {
            seenUserKeys.add(promKey);
            seenUserNames.add(promDedupKey);

            let promoterAvatar = p.promoter_logo || p.promoter_metadata?.promoter_logo || p.promoter_metadata?.logo_url;
            if (!promoterAvatar || promoterAvatar.includes('default') || promoterAvatar.includes('profile-avatar')) {
              promoterAvatar = resolvePromoterLogo(p);
            }
            if (!promoterAvatar || promoterAvatar.includes('photo-1534528741775') || promoterAvatar.includes('profile-avatar')) {
              if (promNameLower.includes('nexus live')) {
                promoterAvatar = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-avatar_1790307456601.webp?t=1790307456601';
              } else {
                promoterAvatar = PROMOTER_SVG_AVATAR;
              }
            }

            const region = p.promoter_region || p.promoter_metadata?.region || p.promoter_metadata?.city || p.city || 'North Texas';

            results.push({
              id: promKey,
              tagType: 'promoter',
              name: promoterBrand,
              fullName: promoterBrand,
              handle: promoterBrand,
              avatar: promoterAvatar,
              subtitle: `🎪 Promoter • ${region}`
            });
          }
        }

        // 2. Check & Register Creative Entity if present on this profile
        const creativeBrand = (
          p.creative_name || 
          p.creative_business_name || 
          p.business_name ||
          p.creative_metadata?.business_name || 
          (accType === 'creative' ? (fullName || p.name) : '') || 
          ''
        ).trim();

        if (creativeBrand) {
          const crNameLower = creativeBrand.toLowerCase();
          const crMatches = !q ||
            crNameLower.includes(q) ||
            'creative'.includes(q) ||
            (p.creative_metadata?.specialty || '').toLowerCase().includes(q);

          const crKey = `creative_${(p.creative_id || p.id || creativeBrand).toString().toLowerCase()}`;
          const crDedupKey = `creative_${crNameLower}`;

          if (crMatches && !seenUserKeys.has(crKey) && !seenUserNames.has(crDedupKey)) {
            seenUserKeys.add(crKey);
            seenUserNames.add(crDedupKey);

            const creativeAvatar = p.creative_avatar || p.creative_metadata?.avatar_url || resolveCreativeLogo(p) || VORTEX_GRAPHICS_SVG_AVATAR;

            results.push({
              id: crKey,
              tagType: 'creative',
              name: creativeBrand,
              fullName: creativeBrand,
              handle: creativeBrand,
              avatar: creativeAvatar,
              subtitle: `🎨 Creative • Media & Design`
            });
          }
        }

        // 3. Check & Register Personal/Scene Profile (People)
        const isDedicatedBandAccount = !isFan && !isIndustryPro && !fullName && (accType === 'band' || p.isBandProfile);
        if (isDedicatedBandAccount) {
          return;
        }

        if ((accType === 'promoter' || promoterBrand) && (!fullName || promoterBrand.toLowerCase() === (fullName || p.name || '').toLowerCase())) {
          return;
        }

        if ((accType === 'creative' || creativeBrand) && (!fullName || creativeBrand.toLowerCase() === (fullName || p.name || '').toLowerCase())) {
          return;
        }

        const displayName = fullName || (handle ? `@${handle}` : '') || p.name || 'Scene Member';
        const nameLower = displayName.toLowerCase().trim();
        const handleLower = handle.toLowerCase();
        const fullLower = fullName.toLowerCase();

        if (seenUserNames.has(`creative_${nameLower}`) || seenUserNames.has(`promoter_${nameLower}`) || seenUserNames.has(`band_${nameLower}`)) {
          return;
        }

        const matches = !q ||
          nameLower.includes(q) ||
          handleLower.includes(q) ||
          fullLower.includes(q) ||
          email.includes(q) ||
          affiliatedBandLower.includes(q) ||
          (isFan && ('fan'.includes(q) || 'fan only'.includes(q))) ||
          (isIndustryPro && ('industry'.includes(q) || 'pro'.includes(q)));

        if (!matches) return;

        const tagType = isFan ? 'fan' : isIndustryPro ? 'industry_pro' : 'user';
        const key = `user_${source}_${p.id || handle || displayName}`;
        const dedupNameKey = `${tagType}_${(handle || displayName).toLowerCase()}`;

        if (!seenUserKeys.has(key) && !seenUserNames.has(dedupNameKey)) {
          seenUserKeys.add(key);
          seenUserNames.add(dedupNameKey);

          const avatar = p.avatar_url || p.avatar || p.image || p.profile_avatar || p.user_avatar || DEFAULT_PERSONAL_AVATAR;

          let subtitle = '';
          if (isFan) {
            subtitle = handle ? `@${handle} • Fan Profile` : 'Fan Community Profile';
          } else if (isIndustryPro) {
            subtitle = handle 
              ? `@${handle} • Industry Pro${affiliatedBand ? ` (${affiliatedBand})` : ''}` 
              : `Industry Pro${affiliatedBand ? ` (${affiliatedBand})` : ''}`;
          } else {
            subtitle = handle ? `@${handle} • Scene Member` : 'Scene Member';
          }

          results.push({
            id: key,
            tagType,
            name: displayName,
            fullName,
            handle: handle || displayName,
            avatar,
            subtitle
          });
        }
      };

      // 2. Search In-Memory Profiles Pool (allProfiles, discoverProfiles, userProfile)
      const inMemoryPool = [
        ...(allProfiles || []),
        ...(discoverProfiles || []),
        ...(userProfile ? [userProfile] : [])
      ];
      inMemoryPool.forEach((p) => processProfile(p, 'mem'));

      // 3. Query Live Supabase Profiles Table to ensure every single registered user is reachable
      const supabase = getSupabase();
      if (supabase) {
        try {
          let profQuery = supabase
            .from('profiles')
            .select('id, full_name, console_handle, avatar_url, account_type, active_workspace, bio, email')
            .limit(20);
          if (q) {
            profQuery = profQuery.or(`console_handle.ilike.%${q}%,full_name.ilike.%${q}%,email.ilike.%${q}%`);
          }
          const { data, error } = await profQuery;
          if (!error && data) {
            data.forEach((p) => processProfile(p, 'db'));
          }
        } catch (e) {
          console.warn("[CreatePostCard] Profile query notice:", e);
        }
      }

      // 4. Search Venues (Curated Black Book Directory)
      const matchedVenues = BUILT_IN_BLACK_BOOK_VENUES.filter((v) => {
        const vName = (v.name || '').toLowerCase();
        const vCity = (v.city || '').toLowerCase();
        const vState = (v.state || '').toLowerCase();
        return !q || vName.includes(q) || vCity.includes(q) || vState.includes(q);
      }).slice(0, 4);

      matchedVenues.forEach((v) => {
        const key = `venue_${v.id}`;
        if (!seenUserKeys.has(key)) {
          seenUserKeys.add(key);
          results.push({
            id: key,
            tagType: 'venue',
            name: v.name,
            handle: v.name,
            fullAddress: v.fullAddress,
            city: v.city,
            state: v.state,
            subtitle: `📍 ${v.city ? `${v.city}, ${v.state}` : 'Venue'}${v.capacity ? ` • Cap: ${v.capacity}` : ''}`
          });
        }
      });

      if (isMounted) {
        setMentionSuggestions(results);
      }
    };
    
    const timeout = setTimeout(searchAll, 120);
    return () => {
      isMounted = false;
      clearTimeout(timeout);
    };
  }, [mentionQuery, bands, availableIdentities, allProfiles, discoverProfiles, userProfile]);

  const fetchAutoLocation = async () => {
    setIsScrapingLocation(true);
    const coords = await getCurrentCoordinates({ enableHighAccuracy: true, timeout: 10000 });
    if (!coords) {
      setIsScrapingLocation(false);
      if (triggerNotification) {
        triggerNotification(`📍 Location permission unavailable or not granted.`);
      }
      return;
    }

    const { latitude, longitude } = coords;
    let locName = '';
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json`);
      if (res.ok) {
        const data = await res.json();
        const address = data.address || {};
        const city = address.city || address.town || address.village || address.suburb || address.county || '';
        const state = address.state || address.state_code || address.country || '';

        if (city && state) {
          locName = `${city}, ${state}`;
        } else if (city) {
          locName = city;
        } else if (state) {
          locName = state;
        }
      }
    } catch (err) {
      // Fallback
    }
    
    const fullLoc = locName || 'Local Scene';
    setScrapedLocation(fullLoc);
    setIsScrapingLocation(false);
    setIncludeAutoLocation(true);
  };

  const getYouTubeVideoId = (url: string) => extractYouTubeVideoId(url);

  const isBandcampUrl = (url: string) => {
    if (!url) return false;
    return url.toLowerCase().includes('bandcamp.com');
  };

  const activeScheduledTime = externalScheduledTime || localScheduledTime;
  const updateScheduledTime = (val: string) => {
    setLocalScheduledTime(val);
    if (externalSetScheduledTime) externalSetScheduledTime(val);
  };



  const togglePanel = (panelName: string) => {
    setActivePanel(activePanel === panelName ? null : panelName);
  };

  const triggerQuickPanel = (panelName: string) => {
    const isOpening = activePanel !== panelName;
    togglePanel(panelName);
    if (isOpening && isFullScreenModal) {
      setTimeout(() => {
        panelsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeScheduledTime) {
      if (handleSchedulePost) {
        handleSchedulePost(e, activeScheduledTime);
      } else {
        handleCreatePost(e);
      }
      const formatted = new Date(activeScheduledTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      if (triggerNotification) {
        triggerNotification(`⏰ Transmission scheduled for dispatch on ${formatted}!`);
      }
      setShowScheduler(false);
      updateScheduledTime('');
    } else {
      handleCreatePost(e);
    }
  };

  const applyPresetHours = (hours: number) => {
    const d = new Date();
    d.setHours(d.getHours() + hours);
    const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    updateScheduledTime(localIso);
  };

  const applyPresetTomorrowMorning = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    updateScheduledTime(localIso);
  };

  const applyPresetFridayEvening = () => {
    const d = new Date();
    const day = d.getDay();
    const diff = (5 - day + 7) % 7 || 7;
    d.setDate(d.getDate() + diff);
    d.setHours(18, 0, 0, 0);
    const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    updateScheduledTime(localIso);
  };

  const addTaggedBand = () => {
    if (tagBandInput.trim() && setTaggedBands) {
      if (!taggedBands.includes(tagBandInput.trim().toUpperCase())) {
        setTaggedBands([...taggedBands, tagBandInput.trim().toUpperCase()]);
      }
      setTagBandInput('');
    }
  };

  const removeTaggedBand = (bandToRemove: string) => {
    if (setTaggedBands) {
      setTaggedBands(taggedBands.filter((b) => b !== bandToRemove));
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setNewPostText(val);

    const cursorPosition = e.target.selectionStart;
    const textBeforeCursor = val.slice(0, cursorPosition);
    
    // Check if the user is typing an @tag
    const match = textBeforeCursor.match(/@([a-zA-Z0-9_\-\s]{0,25})$/);
    if (match) {
      setMentionQuery(match[1]);
      setMentionIndex(0);
      setMentionCursorPos({ top: 30, left: 10 }); 
    } else {
      setMentionQuery(null);
      setMentionCursorPos(null);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((prev) => (prev + 1) % mentionSuggestions.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((prev) => (prev - 1 + mentionSuggestions.length) % mentionSuggestions.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        selectMention(mentionSuggestions[mentionIndex]);
      } else if (e.key === 'Escape') {
        setMentionQuery(null);
        setMentionCursorPos(null);
      }
    }
  };

  const selectMention = (item: any) => {
    if (!item) return;
    const cursorPosition = textareaRef.current?.selectionStart || newPostText.length;
    const textBeforeCursor = newPostText.slice(0, cursorPosition);
    const textAfterCursor = newPostText.slice(cursorPosition);
    
    const textBeforeMatch = textBeforeCursor.replace(/@([a-zA-Z0-9_\-\s]{0,25})$/, '');
    
    let mentionTagText = '';
    if (item.tagType === 'band') {
      mentionTagText = `@${item.name} `;
      if (setTaggedBands && !taggedBands.includes(item.name)) {
        setTaggedBands([...taggedBands, item.name]);
      }
    } else if (item.tagType === 'venue') {
      mentionTagText = `@${item.name} `;
      if (setTaggedVenue) {
        setTaggedVenue(item.name);
      }
      if (setEventLocationName && !eventLocationName) {
        setEventLocationName(item.name);
      }
      if (item.fullAddress && setEventAddress && !eventAddress) {
        setEventAddress(item.fullAddress);
      }
    } else if (item.tagType === 'promoter') {
      mentionTagText = `@${item.name} `;
    } else if (item.tagType === 'creative') {
      mentionTagText = `@${item.name} `;
    } else if (item.tagType === 'label') {
      mentionTagText = `@${item.name} `;
    } else {
      mentionTagText = `@${item.handle || item.name} `;
    }
    
    const finalVal = textBeforeMatch + mentionTagText + textAfterCursor;
    setNewPostText(finalVal);
    
    setMentionQuery(null);
    setMentionCursorPos(null);
    
    // Refocus and set cursor
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const newPos = textBeforeMatch.length + mentionTagText.length;
        textareaRef.current.setSelectionRange(newPos, newPos);
      }
    }, 10);
  };

  const isAudioMediaEntry = (entry: { url: string; type: 'image' | 'video'; file?: File }) => {
    const mime = (entry.file?.type || '').toLowerCase();
    const target = `${entry.file?.name || ''} ${entry.url || ''}`.toLowerCase();
    return mime.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac)(\?|$)/i.test(target);
  };

  const attachedImageFiles = selectedMediaFiles
    .map((entry, originalIndex) => ({ entry, originalIndex }))
    .filter(({ entry }) => entry.type === 'image' && !isAudioMediaEntry(entry));

  const attachedAudioFiles = selectedMediaFiles
    .map((entry, originalIndex) => ({ entry, originalIndex }))
    .filter(({ entry }) => isAudioMediaEntry(entry));

  const hasBandcampLink = isBandcampUrl(newPostImageUrl);
  const hasDirectPhotoUrl = Boolean(newPostImageUrl && !hasBandcampLink);
  const hasAttachedPhoto = attachedImageFiles.length > 0 || hasDirectPhotoUrl;
  const hasMusicAttachment = Boolean(attachedSong || hasBandcampLink || tapeAudioUrl || attachedAudioFiles.length > 0);
  const moreActiveCount =
    (pollQuestion ? 1 : 0) +
    (merchDropName ? 1 : 0) +
    (tapeTitle ? 1 : 0) +
    (localClassifiedTitle ? 1 : 0) +
    (activeScheduledTime ? 1 : 0);

  const handleDroppedPhotoFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const nonImages = files.filter((f) => !f.type.startsWith('image/'));
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      if (triggerNotification) triggerNotification('⚠️ Please drop PNG, JPG, or WEBP image files here.');
      return;
    }
    if (nonImages.length > 0 && triggerNotification) {
      triggerNotification('ℹ️ Ignored non-image files. Use the Music tab for audio.');
    }
    const oversized = imageFiles.find((f) => f.size > 10 * 1024 * 1024);
    if (oversized) {
      if (triggerNotification) triggerNotification('⚠️ Image exceeds 10MB payload limit.');
      return;
    }
    if (setSelectedMediaFiles) {
      const nextEntries = imageFiles.map((file) => ({
        url: URL.createObjectURL(file),
        type: 'image' as const,
        file,
      }));
      setSelectedMediaFiles([...selectedMediaFiles, ...nextEntries]);
    }
  };

  const hasAttachments =
    Boolean(newPostImageUrl) ||
    selectedMediaFiles.length > 0 ||
    Boolean(youtubeUrl) ||
    Boolean(taggedVenue) ||
    Boolean(attachedSong) ||
    taggedBands.length > 0 ||
    Boolean(pollQuestion) ||
    Boolean(merchDropName) ||
    Boolean(tapeTitle || tapeAudioUrl) ||
    Boolean(eventTitle) ||
    Boolean(eventData) ||
    Boolean(localClassifiedTitle) ||
    postScope !== 'public';

  const isSubmitDisabled =
    !newPostText.trim() &&
    !newPostImageUrl &&
    selectedMediaFiles.length === 0 &&
    !youtubeUrl &&
    !attachedSong &&
    !tapeAudioUrl &&
    !pollQuestion &&
    !merchDropName &&
    !eventTitle &&
    !eventData &&
    !localClassifiedTitle &&
    !attachedFestivalEditionId;

  const schedulerDrawerContent = (showScheduler || activeScheduledTime) && (
    <div className={`${isFullScreenModal ? '' : 'mt-2.5'} p-3 rounded-xl ${theme.innerPanelBg} border ${theme.panelBorder} space-y-3 text-left`}>
      <div className={`flex items-center justify-between pb-2 border-b ${theme.inputBorder}`}>
        <div className={`flex items-center gap-2 ${theme.badgeText} font-mono text-[11px] font-bold uppercase tracking-wider`}>
          <Clock className={`w-3.5 h-3.5 ${theme.accentText}`} />
          <span>TRANSMISSION SCHEDULER</span>
        </div>
        <button
          type="button"
          onClick={() => setShowScheduler(false)}
          className="text-zinc-500 hover:text-zinc-300 transition-colors p-1 cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      {/* Quick Preset Buttons */}
      <div className="space-y-1.5">
        <label className="text-[10px] font-mono uppercase text-zinc-400 font-semibold block">
          QUICK PRESETS:
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => applyPresetHours(1)}
            className={`px-2 py-1.5 rounded-lg ${theme.badgeBg} ${theme.accentHoverBg} border ${theme.accentBorder} text-[10px] font-mono ${theme.badgeText} transition-colors text-center font-bold cursor-pointer`}
          >
            +1 HOUR
          </button>
          <button
            type="button"
            onClick={() => applyPresetHours(3)}
            className={`px-2 py-1.5 rounded-lg ${theme.badgeBg} ${theme.accentHoverBg} border ${theme.accentBorder} text-[10px] font-mono ${theme.badgeText} transition-colors text-center font-bold cursor-pointer`}
          >
            +3 HOURS
          </button>
          <button
            type="button"
            onClick={() => applyPresetTomorrowMorning()}
            className={`px-2 py-1.5 rounded-lg ${theme.badgeBg} ${theme.accentHoverBg} border ${theme.accentBorder} text-[10px] font-mono ${theme.badgeText} transition-colors text-center font-bold cursor-pointer`}
          >
            TOMORROW 9AM
          </button>
          <button
            type="button"
            onClick={() => applyPresetFridayEvening()}
            className={`px-2 py-1.5 rounded-lg ${theme.badgeBg} ${theme.accentHoverBg} border ${theme.accentBorder} text-[10px] font-mono ${theme.badgeText} transition-colors text-center font-bold cursor-pointer`}
          >
            FRIDAY 6PM
          </button>
        </div>
      </div>

      {/* Custom Datetime Input */}
      <div className="space-y-1.5">
        <label className="text-[10px] font-mono uppercase text-zinc-400 font-semibold block">
          TARGET DISPATCH DATE & TIME:
        </label>
        <input
          type="datetime-local"
          value={activeScheduledTime}
          onChange={(e) => updateScheduledTime(e.target.value)}
          className={`w-full ${theme.panelBg} border ${theme.inputBorder} rounded-lg px-3 py-2 text-xs ${theme.badgeText} font-mono ${theme.inputFocus} transition-colors cursor-pointer`}
        />
      </div>

      {/* Active Scheduled Confirmation Badge */}
      {activeScheduledTime && (
        <div className={`p-2 rounded-lg ${theme.badgeBg} border ${theme.accentBorder} text-[10px] font-mono ${theme.badgeText} flex items-center justify-between gap-2`}>
          <div className="flex items-center gap-1.5 truncate">
            <CheckCircle2 className={`w-3.5 h-3.5 ${theme.accentText} shrink-0`} />
            <span className="truncate">
              Queued for {new Date(activeScheduledTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => updateScheduledTime('')}
            className="text-rose-400 hover:text-rose-300 font-bold uppercase underline shrink-0 cursor-pointer"
          >
            CLEAR
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          disabled={!activeScheduledTime || (!newPostText.trim() && !newPostImageUrl && !tapeAudioUrl && !pollQuestion && !merchDropName && !eventTitle && !eventData)}
          onClick={(e) => handleFormSubmit(e)}
          className={`w-full py-2.5 px-3 rounded-lg ${theme.gradientBtn} disabled:from-zinc-900 disabled:to-zinc-900 disabled:border disabled:border-zinc-800 disabled:text-zinc-600 text-white font-mono font-bold text-[10px] sm:text-[11px] uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>CONFIRM & QUEUE TRANSMISSION</span>
        </button>
      </div>
    </div>
  );

  return (
    <div 
      className={
        isFullScreenModal
          ? 'w-full flex-1 min-h-0 flex flex-col bg-[#090a0f] text-left relative'
          : `w-full ${theme.cardBg} border rounded-2xl p-3.5 sm:p-5 transition-all mb-2 text-left relative overflow-hidden group ${theme.cardBorderGlow}`
      }
      style={!isFullScreenModal && theme.key === 'fan_only' ? { backgroundColor: '#00133b' } : undefined}
    >
      {/* Hidden file input for Tape / Music Audio */}
      {handleTapeAudioUpload && (
        <input
          type="file"
          ref={tapeFileInputRef}
          onChange={handleTapeAudioUpload}
          accept="audio/*,.mp3,.wav,.flac,.m4a"
          className="sr-only"
        />
      )}

      {/* Fallback hidden audio input when handleTapeAudioUpload is not provided */}
      {!handleTapeAudioUpload && handleMediaUpload && (
        <input
          type="file"
          ref={audioFileInputRef}
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            const oversized = files.find((f) => f.size > 10 * 1024 * 1024);
            if (oversized) {
              if (triggerNotification) triggerNotification('⚠️ Audio file exceeds 10MB payload limit.');
              return;
            }
            handleMediaUpload(e);
            if (e.target) e.target.value = '';
          }}
          accept="audio/*,.mp3,.wav,.flac,.m4a"
          className="sr-only"
        />
      )}

      {/* Subtle Studio Ambient Atmosphere (adapts subtly to active persona) */}
      {isFullScreenModal ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <div
            className="absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[220px] rounded-full blur-[90px] opacity-20 transition-colors duration-500"
            style={{ backgroundColor: theme.glowHex }}
          />
          <div className="absolute top-32 -right-24 w-72 h-72 rounded-full bg-violet-600/10 blur-[90px]" />
          <div className="absolute top-48 -left-24 w-72 h-72 rounded-full bg-emerald-500/10 blur-[90px]" />
        </div>
      ) : (
        <div
          className="absolute top-0 right-0 w-64 h-64 rounded-full blur-3xl pointer-events-none transition-all duration-500 opacity-25"
          style={{ backgroundColor: theme.glowHex }}
        />
      )}

      <form
        onSubmit={handleFormSubmit}
        className={isFullScreenModal ? 'flex-1 min-h-0 flex flex-col relative z-10' : 'space-y-3 relative z-10'}
      >
        {isFullScreenModal && (
          <div
            className="shrink-0 w-full bg-[#090a0f]/90 backdrop-blur-xl px-4 pb-3 relative"
            style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
          >
            <div className="max-w-2xl mx-auto grid grid-cols-3 items-center gap-2">
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  onClick={() => onCloseModal && onCloseModal()}
                  aria-label="Cancel and close post composer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 -ml-2 min-h-[40px] rounded-xl text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-400 hover:text-white hover:bg-white/5 transition-all cursor-pointer active:scale-95"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>CANCEL</span>
                </button>
              </div>

              <div className="flex flex-col items-center justify-center min-w-0">
                <span className="text-xs font-mono font-black uppercase tracking-[0.2em] text-white text-center truncate">
                  CREATE POST
                </span>
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="submit"
                  disabled={isSubmitDisabled}
                  className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] rounded-xl font-mono font-black text-[11px] uppercase tracking-wider transition-all duration-200 ${
                    isSubmitDisabled
                      ? 'bg-[#12141e] border border-white/10 text-zinc-500 cursor-not-allowed opacity-70 shadow-none'
                      : 'bg-gradient-to-r from-emerald-500 via-teal-500 to-violet-600 hover:from-emerald-400 hover:via-teal-400 hover:to-violet-500 text-white border border-emerald-300/50 shadow-[0_0_22px_rgba(16,185,129,0.38),0_0_16px_rgba(139,92,246,0.35),inset_0_1px_0_rgba(255,255,255,0.25)] cursor-pointer active:scale-95'
                  }`}
                >
                  <Send className="w-3 h-3 shrink-0" />
                  <span>{activeScheduledTime ? 'QUEUE' : 'POST'}</span>
                </button>
              </div>
            </div>
            {/* Subtle neon-obsidian hairline divider */}
            <div className="absolute bottom-0 inset-x-0 h-px bg-gradient-to-r from-white/5 via-emerald-400/35 to-violet-500/35" />
          </div>
        )}

        <div className={isFullScreenModal ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain' : ''}>
          <div className={isFullScreenModal ? 'max-w-2xl mx-auto w-full px-4 pt-4 pb-8 space-y-3.5' : 'space-y-3'}>
            {/* Header & Identity Stage Card */}
            <div className={`flex flex-col gap-3 p-3 sm:p-3.5 rounded-2xl bg-gradient-to-b from-[#121520]/95 to-[#0b0d15]/95 border border-white/10 shadow-[0_8px_24px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.06)] ${isFullScreenModal ? '' : 'mb-1'} relative z-10`}>
              {/* Top Section: Glowing Avatar + POSTING AS Label & Full Width Dropdown */}
              <div className="flex items-center gap-3">
                <div
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border-2 p-0.5 bg-[#090a0f] shrink-0 overflow-hidden transition-all relative flex items-center justify-center"
                  style={{ borderColor: `${theme.glowHex}95`, boxShadow: `0 0 18px ${theme.glowHex}45` }}
                >
                  {avatarUrl && (
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      className="w-full h-full object-cover rounded-full"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        handleImageErrorWithCache(e, avatarUrl, undefined).catch(() => {});
                        e.currentTarget.onerror = null;
                        e.currentTarget.style.display = 'none';
                        if (e.currentTarget.nextElementSibling) {
                          (e.currentTarget.nextElementSibling as HTMLElement).style.display = 'flex';
                        }
                      }}
                    />
                  )}
                  <div className={`w-full h-full rounded-full bg-zinc-900 flex items-center justify-center font-black text-sm ${avatarUrl ? 'hidden' : ''}`} style={{ color: theme.glowHex }}>
                    {(displayName || 'U').charAt(0).toUpperCase()}
                  </div>
                </div>

                <div className="flex flex-col gap-1 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-widest">
                      Posting as
                    </span>
                    <span className="text-[9.5px] font-mono text-zinc-500 truncate">
                      {roleBadgeTitle}
                    </span>
                  </div>
                  <select
                    value={activePersona.id}
                    onChange={(e) => {
                      if (e.target.value === '__create_new_entity__') {
                        setShowCreateEntityModal(true);
                        return;
                      }
                      setPostIdentity(e.target.value);
                    }}
                    className={`w-full bg-[#090a0f] text-xs sm:text-sm font-mono font-bold border rounded-xl px-3 py-2 focus:outline-none transition-all cursor-pointer truncate ${theme.badgeText} ${theme.accentBorder} hover:border-white/30`}
                    title="Select which workspace, band, or public brand entity you are publishing as"
                  >
                    {availablePersonas.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#0b0d14] text-white">
                        {p.name} ({p.roleBadge})
                      </option>
                    ))}
                    <option value="__create_new_entity__" className="bg-[#181206] text-amber-300 font-bold">
                      + Register New Organization / Festival Page
                    </option>
                  </select>

                  {activePersona.entityId && activePersona.entityCategory === 'festival' && (() => {
                    const entObj = getEntityByIdOrSlug(activePersona.entityId);
                    const entEditions = entObj ? getEditionsForEntity(entObj.id) : [];
                    const primaryEd = entEditions[0];
                    return (
                      <div className="flex items-center gap-1.5 flex-wrap pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (entObj) setLineupModalEntity(entObj);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-[10px] font-mono font-bold uppercase flex items-center gap-1 cursor-pointer"
                          title="Open Festival Edition & Lineup Roster Editor"
                        >
                          <Sparkles className="w-3 h-3 text-amber-400" />
                          <span>Manage Lineup</span>
                        </button>
                        {primaryEd && (
                          <button
                            type="button"
                            onClick={() =>
                              setAttachedFestivalEditionId(
                                attachedFestivalEditionId === primaryEd.id ? '' : primaryEd.id
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold uppercase flex items-center gap-1 cursor-pointer transition-all ${
                              attachedFestivalEditionId === primaryEd.id
                                ? 'bg-emerald-950/90 border-emerald-500 text-emerald-300'
                                : 'bg-zinc-900/90 border-zinc-700 text-zinc-300 hover:text-white'
                            }`}
                            title="Attach interactive Festival Lineup Billing Card to this post"
                          >
                            <Ticket className="w-3 h-3 text-amber-400" />
                            <span>
                              {attachedFestivalEditionId === primaryEd.id
                                ? '✓ Lineup Card Attached'
                                : '+ Attach Lineup Card'}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Balanced Full-Width Location & Scope Controls */}
              <div className="grid grid-cols-2 gap-2 w-full">
                {/* Automatic Location Display */}
                {isScrapingLocation ? (
                  <span className="w-full min-h-[38px] text-[10px] font-mono text-zinc-300 animate-pulse flex items-center justify-center gap-1.5 bg-[#090a0f] px-3 py-1.5 rounded-xl border border-white/10">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-rose-400 shrink-0" />
                    <span className="truncate">Detecting...</span>
                  </span>
                ) : scrapedLocation ? (
                  <div className="w-full min-h-[38px] inline-flex items-center justify-between gap-1.5 text-[11px] font-mono text-emerald-300 bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/35">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate font-bold">{scrapedLocation}</span>
                    </span>
                    <button
                      type="button"
                      title="Clear location"
                      onClick={() => {
                        setScrapedLocation(null);
                        setIncludeAutoLocation(false);
                        if (setTaggedVenue && taggedVenue === scrapedLocation) {
                          setTaggedVenue('');
                        }
                      }}
                      className="text-zinc-400 hover:text-rose-400 cursor-pointer p-0.5 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={fetchAutoLocation}
                    className="w-full min-h-[38px] text-[11px] font-mono font-bold text-zinc-300 hover:text-white flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#090a0f] hover:bg-white/[0.04] border border-white/10 hover:border-emerald-500/40 transition-all cursor-pointer active:scale-[0.98]"
                  >
                    <MapPin className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span className="truncate">Detect Location</span>
                  </button>
                )}

                {/* Scope Selector Button */}
                <button
                  type="button"
                  onClick={() => togglePanel('scope')}
                  className={`w-full min-h-[38px] text-[11px] font-mono font-bold flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border transition-all cursor-pointer active:scale-[0.98] ${
                    postScope !== 'public' || activePanel === 'scope'
                      ? 'bg-violet-500/15 text-violet-200 border-violet-400/60 shadow-[0_0_14px_rgba(139,92,246,0.22)]'
                      : 'bg-[#090a0f] hover:bg-white/[0.04] text-zinc-300 hover:text-white border-white/10 hover:border-violet-500/40'
                  }`}
                  title="Select transmission privacy scope"
                >
                  <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">Scope: {postScope.toUpperCase()}</span>
                </button>
              </div>
            </div>

        {/* Main Studio Writing Stage */}
        <div className="relative w-full rounded-2xl bg-[#0d1018] border border-white/10 focus-within:border-emerald-400/55 focus-within:shadow-[0_0_0_1px_rgba(16,185,129,0.18),0_12px_32px_rgba(0,0,0,0.45)] transition-all shadow-[inset_0_2px_10px_rgba(0,0,0,0.45)]">
          <textarea
            ref={textareaRef}
            value={newPostText}
            onChange={handleTextareaChange}
            onKeyDown={handleTextareaKeyDown}
            placeholder="Share an update, setlist, riff, or show flyer... Type @ to tag bands, profiles, or venues."
            maxLength={1500}
            className="w-full bg-transparent px-4 pt-3.5 pb-2 text-[13px] leading-relaxed text-white placeholder:text-zinc-500 focus:outline-none font-mono resize-none min-h-[126px]"
            rows={5}
          />
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-t border-white/[0.06] bg-black/20 rounded-b-2xl">
            <span className="text-[10px] font-mono text-zinc-500 truncate">
              Scene &amp; music updates welcome • Off-topic or abusive posts are moderated
            </span>
            <span className="text-[10px] font-mono tabular-nums text-zinc-500 shrink-0 select-none">
              {newPostText.length} / 1500
            </span>
          </div>

          {/* Mention & Tag Popover */}
          {mentionQuery !== null && mentionCursorPos && (
            <div 
              className="absolute z-50 bg-[#111319] border border-zinc-700 rounded-xl shadow-2xl overflow-hidden w-72 max-h-56 overflow-y-auto font-mono"
              style={{ top: mentionCursorPos.top + 20, left: mentionCursorPos.left }}
            >
              <div className="px-2.5 py-1.5 bg-black/80 border-b border-zinc-800 text-[9px] font-mono font-bold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                <span>TAG PROFILE, BAND, OR VENUE</span>
                <span className="text-[8px] text-zinc-500">↑↓ + ENTER</span>
              </div>
              {mentionSuggestions.length > 0 ? (
                <div className="flex flex-col divide-y divide-zinc-800/60">
                  {mentionSuggestions.map((item, i) => (
                    <button
                      type="button"
                      key={item.id ? `tag-${item.id}-${i}` : `tag-${i}`}
                      className={`flex items-center justify-between gap-2 p-2 w-full text-left transition-colors cursor-pointer ${
                        i === mentionIndex ? 'bg-purple-900/40 text-white' : 'hover:bg-zinc-800/80 text-zinc-300'
                      }`}
                      onClick={() => selectMention(item)}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className="w-7 h-7 rounded-full bg-zinc-900 border border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center relative">
                          {item.tagType === 'venue' ? (
                            <MapPin className="w-3.5 h-3.5 text-rose-400" />
                          ) : (
                            <>
                              <span className="text-[10px] text-zinc-400 font-bold uppercase select-none">
                                {(item.name || item.handle || 'U').charAt(0)}
                              </span>
                              {item.avatar && (
                                <img 
                                  src={item.avatar} 
                                  alt={item.name}
                                  className="absolute inset-0 w-full h-full object-cover rounded-full" 
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    const target = e.currentTarget as HTMLImageElement;
                                    let fallback = DEFAULT_PERSONAL_AVATAR;
                                    if (item.tagType === 'band') {
                                      if (item.name?.toLowerCase().includes('virulent excision')) {
                                        fallback = VIRULENT_EXCISION_SVG_LOGO;
                                      } else if (item.name?.toLowerCase().includes('cranial impalement')) {
                                        fallback = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/community-avatar_1790608983047_1790608983069.jpg?t=1790608983069';
                                      } else {
                                        fallback = resolveBandLogo({ name: item.name }, null) || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=400';
                                      }
                                    } else if (item.tagType === 'promoter') {
                                      fallback = item.name?.toLowerCase().includes('nexus live')
                                        ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-avatar_1790307456601.webp?t=1790307456601'
                                        : PROMOTER_SVG_AVATAR;
                                    } else if (item.tagType === 'creative') {
                                      fallback = VORTEX_GRAPHICS_SVG_AVATAR;
                                    }
                                    if (target.src !== fallback) {
                                      target.src = fallback;
                                    } else {
                                      target.style.display = 'none';
                                    }
                                  }}
                                />
                              )}
                            </>
                          )}
                        </div>
                        <div className="flex flex-col overflow-hidden min-w-0">
                          <span className="text-xs font-bold text-white truncate">
                            {item.name}
                          </span>
                          {item.subtitle && (
                            <span className="text-[9px] text-zinc-400 truncate">
                              {item.subtitle}
                            </span>
                          )}
                        </div>
                      </div>

                      <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded border uppercase shrink-0 ${
                        item.tagType === 'band'
                          ? 'bg-pink-950 text-pink-300 border-pink-500/40'
                          : item.tagType === 'venue'
                          ? 'bg-yellow-950 text-yellow-300 border-yellow-500/40'
                          : item.tagType === 'fan'
                          ? 'bg-blue-950 text-blue-300 border-blue-500/40'
                          : item.tagType === 'industry_pro'
                          ? 'bg-rose-950 text-rose-300 border-rose-500/40'
                          : item.tagType === 'promoter'
                          ? 'bg-amber-950 text-amber-300 border-amber-500/40'
                          : item.tagType === 'creative'
                          ? 'bg-fuchsia-950 text-fuchsia-300 border-fuchsia-500/40'
                          : item.tagType === 'label'
                          ? 'bg-orange-950 text-orange-300 border-orange-500/40'
                          : 'bg-cyan-950 text-cyan-300 border-cyan-500/40'
                      }`}>
                        {item.tagType === 'band'
                          ? '🎵 BAND'
                          : item.tagType === 'venue'
                          ? '📍 VENUE'
                          : item.tagType === 'fan'
                          ? '💙 FAN'
                          : item.tagType === 'industry_pro'
                          ? '🎟️ PRO'
                          : item.tagType === 'promoter'
                          ? '🎪 PROMOTER'
                          : item.tagType === 'creative'
                          ? '🎨 CREATIVE'
                          : item.tagType === 'label'
                          ? '🏷️ LABEL'
                          : '👤 USER'}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="p-3 text-xs text-zinc-500 text-center">
                  {mentionQuery ? 'No matching profile, band, or venue found.' : 'Type to search...'}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Full-Width 5-Pad Tactile Studio Attachment Dock */}
        <div className="space-y-2">
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2 w-full">
            {/* Pad 1: Photo */}
            <button
              type="button"
              onClick={() => triggerQuickPanel('media')}
              className={`relative w-full min-h-[58px] sm:min-h-[62px] px-1 py-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer active:scale-[0.96] group ${
                activePanel === 'media' || hasAttachedPhoto
                  ? 'bg-gradient-to-b from-emerald-500/20 to-emerald-950/35 border-emerald-400/75 text-emerald-200 shadow-[0_0_18px_rgba(16,185,129,0.25),inset_0_1px_0_rgba(16,185,129,0.35)]'
                  : 'bg-gradient-to-b from-[#141724] to-[#0c0e16] border-white/10 text-zinc-300 hover:border-emerald-400/50 hover:from-[#161c28] hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              }`}
            >
              {attachedImageFiles.length > 0 && (
                <span className="absolute top-1 right-1.5 text-[9px] font-mono font-black tabular-nums text-emerald-300">
                  {attachedImageFiles.length}
                </span>
              )}
              <span className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                activePanel === 'media' || hasAttachedPhoto
                  ? 'bg-emerald-500/25 text-emerald-300'
                  : 'bg-emerald-500/10 text-emerald-400 group-hover:bg-emerald-500/20'
              }`}>
                <ImageIcon className="w-4 h-4 shrink-0" />
              </span>
              <span className="text-[10px] sm:text-[10.5px] font-mono font-bold tracking-tight whitespace-nowrap truncate max-w-full">
                Photo
              </span>
            </button>

            {/* Pad 2: Video */}
            <button
              type="button"
              onClick={() => triggerQuickPanel('video')}
              className={`relative w-full min-h-[58px] sm:min-h-[62px] px-1 py-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer active:scale-[0.96] group ${
                activePanel === 'video' || youtubeUrl
                  ? 'bg-gradient-to-b from-rose-500/20 to-rose-950/35 border-rose-400/75 text-rose-200 shadow-[0_0_18px_rgba(244,63,94,0.25),inset_0_1px_0_rgba(244,63,94,0.35)]'
                  : 'bg-gradient-to-b from-[#141724] to-[#0c0e16] border-white/10 text-zinc-300 hover:border-rose-400/50 hover:from-[#1a1624] hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              }`}
            >
              <span className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                activePanel === 'video' || youtubeUrl
                  ? 'bg-rose-500/25 text-rose-300'
                  : 'bg-rose-500/10 text-rose-400 group-hover:bg-rose-500/20'
              }`}>
                <Video className="w-4 h-4 shrink-0" />
              </span>
              <span className="text-[10px] sm:text-[10.5px] font-mono font-bold tracking-tight whitespace-nowrap truncate max-w-full">
                Video
              </span>
            </button>

            {/* Pad 3: Music */}
            <button
              type="button"
              onClick={() => triggerQuickPanel('song')}
              className={`relative w-full min-h-[58px] sm:min-h-[62px] px-1 py-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer active:scale-[0.96] group ${
                activePanel === 'song' || hasMusicAttachment
                  ? 'bg-gradient-to-b from-violet-500/25 to-violet-950/40 border-violet-400/80 text-violet-200 shadow-[0_0_18px_rgba(139,92,246,0.28),inset_0_1px_0_rgba(139,92,246,0.35)]'
                  : 'bg-gradient-to-b from-[#141724] to-[#0c0e16] border-white/10 text-zinc-300 hover:border-violet-400/50 hover:from-[#181628] hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              }`}
            >
              <span className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                activePanel === 'song' || hasMusicAttachment
                  ? 'bg-violet-500/25 text-violet-300'
                  : 'bg-violet-500/10 text-violet-400 group-hover:bg-violet-500/20'
              }`}>
                <Music className="w-4 h-4 shrink-0" />
              </span>
              <span className="text-[10px] sm:text-[10.5px] font-mono font-bold tracking-tight whitespace-nowrap truncate max-w-full">
                Music
              </span>
            </button>

            {/* Pad 4: Event / Tickets */}
            <button
              type="button"
              onClick={() => triggerQuickPanel('event')}
              className={`relative w-full min-h-[58px] sm:min-h-[62px] px-1 py-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer active:scale-[0.96] group ${
                eventTitle || eventData || activePanel === 'event'
                  ? 'bg-gradient-to-b from-amber-500/20 to-amber-950/35 border-amber-400/75 text-amber-200 shadow-[0_0_18px_rgba(245,158,11,0.25),inset_0_1px_0_rgba(245,158,11,0.35)]'
                  : 'bg-gradient-to-b from-[#141724] to-[#0c0e16] border-white/10 text-zinc-300 hover:border-amber-400/50 hover:from-[#1b1922] hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              }`}
            >
              <span className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                eventTitle || eventData || activePanel === 'event'
                  ? 'bg-amber-500/25 text-amber-300'
                  : 'bg-amber-500/10 text-amber-400 group-hover:bg-amber-500/20'
              }`}>
                <Ticket className="w-4 h-4 shrink-0" />
              </span>
              <span className="text-[10px] sm:text-[10.5px] font-mono font-bold tracking-tight whitespace-nowrap truncate max-w-full">
                {eventTitle ? 'Linked' : 'Events'}
              </span>
            </button>

            {/* Pad 5: + More */}
            <button
              type="button"
              onClick={() => setIsMoreAttachmentsOpen((prev) => !prev)}
              aria-expanded={isMoreAttachmentsOpen}
              className={`relative w-full min-h-[58px] sm:min-h-[62px] px-1 py-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer active:scale-[0.96] group ${
                isMoreAttachmentsOpen ||
                moreActiveCount > 0 ||
                activePanel === 'poll' ||
                activePanel === 'merch' ||
                activePanel === 'tape' ||
                activePanel === 'classified' ||
                showScheduler
                  ? 'bg-gradient-to-b from-white/15 to-violet-950/30 border-violet-400/60 text-white shadow-[0_0_16px_rgba(139,92,246,0.2),inset_0_1px_0_rgba(255,255,255,0.18)]'
                  : 'bg-gradient-to-b from-[#141724] to-[#0c0e16] border-white/10 text-zinc-400 hover:border-white/25 hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              }`}
            >
              {moreActiveCount > 0 && (
                <span className="absolute top-1 right-1.5 text-[9px] font-mono font-black tabular-nums text-violet-300">
                  {moreActiveCount}
                </span>
              )}
              <span className={`w-7 h-7 rounded-lg flex items-center justify-center transition-transform duration-200 ${
                isMoreAttachmentsOpen
                  ? 'bg-white/15 text-white rotate-45'
                  : 'bg-white/[0.06] text-zinc-300 group-hover:bg-white/10 group-hover:text-white'
              }`}>
                <Plus className="w-4 h-4 shrink-0" />
              </span>
              <span className="text-[10px] sm:text-[10.5px] font-mono font-bold tracking-tight whitespace-nowrap truncate max-w-full">
                {isMoreAttachmentsOpen ? 'Less' : 'More'}
              </span>
            </button>
          </div>

          {/* Full-Width Overflow Studio Grid (+ More) */}
          {isMoreAttachmentsOpen && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-2.5 rounded-2xl bg-gradient-to-b from-[#10131e] to-[#0b0d14] border border-white/10 shadow-[0_10px_28px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.05)] animate-in fade-in duration-150">
              <button
                type="button"
                onClick={() => triggerQuickPanel('poll')}
                className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-[11px] font-mono font-bold tracking-wide transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] ${
                  activePanel === 'poll' || pollQuestion
                    ? 'bg-cyan-500/15 border-cyan-400/70 text-cyan-200 shadow-[0_0_14px_rgba(6,182,212,0.2)]'
                    : 'bg-[#090a0f] border-white/10 text-zinc-300 hover:border-cyan-400/50 hover:text-white'
                }`}
              >
                <BarChart2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="truncate">Poll</span>
              </button>

              {!isFanRole && (
                <button
                  type="button"
                  onClick={() => {
                    if (setShowMerchDropModal) setShowMerchDropModal(true);
                    else triggerQuickPanel('merch');
                  }}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-[11px] font-mono font-bold tracking-wide transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] ${
                    merchDropName || activePanel === 'merch'
                      ? 'bg-fuchsia-500/15 border-fuchsia-400/70 text-fuchsia-200 shadow-[0_0_14px_rgba(217,70,239,0.2)]'
                      : 'bg-[#090a0f] border-white/10 text-zinc-300 hover:border-fuchsia-400/50 hover:text-white'
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                  <span className="truncate">Merch Drop</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => triggerQuickPanel('tape')}
                className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-[11px] font-mono font-bold tracking-wide transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] ${
                  activePanel === 'tape' || tapeTitle || tapeAudioUrl
                    ? 'bg-violet-500/15 border-violet-400/70 text-violet-200 shadow-[0_0_14px_rgba(139,92,246,0.2)]'
                    : 'bg-[#090a0f] border-white/10 text-zinc-300 hover:border-violet-400/50 hover:text-white'
                }`}
              >
                <Radio className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span className="truncate">Tape / Demo</span>
              </button>

              <button
                type="button"
                onClick={() => triggerQuickPanel('classified')}
                className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-[11px] font-mono font-bold tracking-wide transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] ${
                  activePanel === 'classified' || localClassifiedTitle
                    ? 'bg-amber-500/15 border-amber-400/70 text-amber-200 shadow-[0_0_14px_rgba(245,158,11,0.2)]'
                    : 'bg-[#090a0f] border-white/10 text-zinc-300 hover:border-amber-400/50 hover:text-white'
                }`}
              >
                <Pin className="w-3.5 h-3.5 text-amber-400 rotate-45 shrink-0" />
                <span className="truncate">Classified / Gear</span>
              </button>

              {isFullScreenModal && (
                <button
                  type="button"
                  onClick={() => setShowScheduler((prev) => !prev)}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-[11px] font-mono font-bold tracking-wide transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] ${
                    !isFanRole ? 'col-span-2 sm:col-span-2' : 'col-span-1'
                  } ${
                    showScheduler || activeScheduledTime
                      ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.2)]'
                      : 'bg-[#090a0f] border-white/10 text-zinc-300 hover:border-emerald-400/50 hover:text-white'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{activeScheduledTime ? 'Scheduled Dispatch' : 'Schedule Post'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Dynamic Panels */}
        <div ref={panelsAnchorRef} className="h-0 w-full" aria-hidden="true" />

        {/* Dedicated Photo Upload Drawer (Image-Only Controls) */}
        {activePanel === 'media' && (
          <div className="bg-gradient-to-b from-[#111521] to-[#0b0d14] p-4 rounded-2xl border border-emerald-500/30 shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(16,185,129,0.2)] space-y-3 animate-in fade-in duration-150">
            <div className="flex items-center justify-between text-[10.5px] font-mono text-emerald-300 font-bold uppercase tracking-wider">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                </span>
                <span>ADD PHOTOS &amp; FLYERS</span>
              </div>
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="text-zinc-500 hover:text-zinc-200 p-1 rounded-lg hover:bg-white/5 cursor-pointer transition-colors"
                aria-label="Close photo uploader"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 1. Tactile Image-Only Dropzone (Click or Drag-and-Drop) */}
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!isPhotoDragOver) setIsPhotoDragOver(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsPhotoDragOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsPhotoDragOver(false);
                handleDroppedPhotoFiles(e.dataTransfer?.files || null);
              }}
              className={`flex flex-col items-center justify-center text-center w-full min-h-[96px] border-2 border-dashed rounded-xl cursor-pointer transition-all duration-200 p-4 group ${
                isPhotoDragOver
                  ? 'border-emerald-400 bg-emerald-500/15 shadow-[0_0_24px_rgba(16,185,129,0.2)]'
                  : 'border-white/15 bg-[#090a0f]/90 hover:border-emerald-400/60 hover:bg-emerald-950/20'
              }`}
            >
              <span className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-2 group-hover:scale-105 transition-transform">
                <Upload className="w-4 h-4 text-emerald-400" />
              </span>
              <p className="text-xs font-mono text-zinc-100 font-bold">
                Click or drag photos here
              </p>
              <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                PNG, JPG, WEBP up to 10MB
              </p>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept="image/*"
                multiple
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  const oversized = files.find((f) => f.size > 10 * 1024 * 1024);
                  if (oversized) {
                    if (triggerNotification) triggerNotification('⚠️ Image exceeds 10MB payload limit.');
                    return;
                  }
                  if (handleMediaUpload) handleMediaUpload(e);
                  if (e.target) e.target.value = '';
                }}
              />
            </div>

            {/* 2. Immediate Large Horizontal Preview Strip */}
            {hasAttachedPhoto && (
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                {attachedImageFiles.map(({ entry, originalIndex }) => (
                  <div
                    key={`photo-preview-${entry.file?.name || entry.url}-${originalIndex}`}
                    className="relative w-32 h-32 sm:w-36 sm:h-36 shrink-0 rounded-xl overflow-hidden border border-emerald-500/40 bg-[#090a0f] shadow-[0_8px_20px_rgba(0,0,0,0.45)]"
                  >
                    <img
                      src={entry.url}
                      alt={entry.file?.name || 'Uploaded photo preview'}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (setSelectedMediaFiles) {
                          setSelectedMediaFiles(selectedMediaFiles.filter((_, i) => i !== originalIndex));
                        }
                      }}
                      aria-label="Remove photo"
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#090a0f]/85 hover:bg-rose-600 text-white border border-white/25 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                {hasDirectPhotoUrl && (
                  <div className="relative w-32 h-32 sm:w-36 sm:h-36 shrink-0 rounded-xl overflow-hidden border border-emerald-500/40 bg-[#090a0f] shadow-[0_8px_20px_rgba(0,0,0,0.45)]">
                    <img
                      src={newPostImageUrl}
                      alt="Attached image URL preview"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setNewPostImageUrl('')}
                      aria-label="Remove linked photo"
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#090a0f]/85 hover:bg-rose-600 text-white border border-white/25 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 3. Smart One-Line Flyer Prompt (Only When a Photo Is Attached) */}
            {hasAttachedPhoto && (
              <button
                type="button"
                onClick={() => setActivePanel('event')}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500/10 via-violet-500/10 to-emerald-500/10 hover:from-amber-500/15 hover:to-emerald-500/15 border border-amber-400/35 text-left transition-all cursor-pointer group"
              >
                <span className="flex items-center gap-2 text-[11px] font-mono text-amber-200 min-w-0 truncate">
                  <Ticket className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">
                    {eventTitle
                      ? `Linked Event: ${eventTitle} • Edit`
                      : 'Posting a show flyer? Link Event / Tickets'}
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-emerald-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>
            )}

            {/* 4. Collapsed Optional Photo Pit Album Row (Defaults to None / Feed Only) */}
            <div className="rounded-xl bg-[#090a0f] border border-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsPhotoPitExpanded((prev) => !prev)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-[11px] font-mono text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  <Folder className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
                  <span className="truncate">
                    Save to Photo Pit:{' '}
                    <span className={selectedAlbum ? 'text-emerald-300 font-bold' : 'text-zinc-300'}>
                      {selectedAlbum || 'None (Feed Only)'}
                    </span>
                  </span>
                </span>
                {isPhotoPitExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                )}
              </button>

              {isPhotoPitExpanded && (
                <div className="px-3 pb-3 pt-2 border-t border-white/5 space-y-2 animate-in fade-in duration-150">
                  {isCreatingNewAlbum ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="New Photo Pit album name..."
                        value={newAlbumInput}
                        onChange={(e) => setNewAlbumInput(e.target.value)}
                        className="flex-1 bg-[#10121b] text-xs text-white placeholder:text-zinc-600 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono focus:outline-none focus:border-emerald-400"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (newAlbumInput.trim()) {
                            const name = newAlbumInput.trim();
                            let nextList = availableAlbums;
                            if (!availableAlbums.some((a) => a.toLowerCase() === name.toLowerCase())) {
                              nextList = [...availableAlbums, name];
                              setAvailableAlbums(nextList);
                              await persistPhotoPitFolders(nextList, userProfile, portalRole, setUserProfile);
                            }
                            setSelectedAlbum(name);
                            setNewAlbumInput('');
                            setIsCreatingNewAlbum(false);
                          }
                        }}
                        className="bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold px-3 py-1.5 rounded-lg border border-emerald-500/40 cursor-pointer"
                      >
                        SAVE
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCreatingNewAlbum(false)}
                        className="text-zinc-500 hover:text-zinc-300 p-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedAlbum}
                        onChange={(e) => setSelectedAlbum(e.target.value)}
                        className="flex-1 bg-[#10121b] text-xs text-zinc-200 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono focus:outline-none focus:border-emerald-400 cursor-pointer"
                      >
                        <option value="" className="bg-[#090a0f] text-zinc-300">
                          None (Feed Only)
                        </option>
                        {availableAlbums.map((album, idx) => (
                          <option key={`album-${album}-${idx}`} value={album} className="bg-[#090a0f] text-white">
                            {album}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setIsCreatingNewAlbum(true)}
                        className="px-2.5 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-300 text-[10px] font-mono font-bold whitespace-nowrap flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>New Album</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Video Panel - Active YouTube Search & Link Resolver */}
        {activePanel === 'video' && (
          <div className={`${theme.panelBg} p-3.5 rounded-xl border ${theme.panelBorder} space-y-3 animate-in fade-in duration-150`}>
            <div className={`flex items-center justify-between text-[10px] font-mono ${theme.badgeText} font-bold uppercase`}>
              <div className="flex items-center gap-1.5">
                <Youtube className={`w-3.5 h-3.5 ${theme.accentText}`} />
                <span>SEARCH YOUTUBE OR PASTE VIDEO LINK</span>
              </div>
              <button type="button" onClick={() => setActivePanel(null)} className="text-zinc-500 hover:text-zinc-300 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>

            {/* Active Search & URL Input */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search bands, live sets, music videos, or paste YouTube URL..."
                  value={videoSearchInput}
                  onChange={(e) => handleVideoSearchInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (videoSearchDebounceRef.current) clearTimeout(videoSearchDebounceRef.current);
                      runYouTubeSearch(videoSearchInput);
                    }
                  }}
                  className={`w-full ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg pl-8 pr-8 py-2.5 font-mono ${theme.inputFocus}`}
                />
                {videoSearchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      if (videoSearchDebounceRef.current) clearTimeout(videoSearchDebounceRef.current);
                      if (videoSearchAbortRef.current) videoSearchAbortRef.current.abort();
                      setVideoSearchInput('');
                      setVideoSearchResults([]);
                      setHasSearchedVideos(false);
                      setShowVideoResults(false);
                      setVideoSearchError(null);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (videoSearchDebounceRef.current) clearTimeout(videoSearchDebounceRef.current);
                  runYouTubeSearch(videoSearchInput);
                }}
                disabled={isSearchingVideos || !videoSearchInput.trim()}
                className="px-3 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-[10px] font-mono font-bold uppercase tracking-wider transition-all shrink-0 cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {isSearchingVideos ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>{isSearchingVideos ? 'SEARCHING' : 'SEARCH'}</span>
              </button>
            </div>

            {!youtubeUrl && !hasSearchedVideos && !isSearchingVideos && (
              <p className="text-[10px] font-mono text-zinc-500">
                Type 3+ characters to search YouTube directly inside the app, or paste any youtube.com / youtu.be / shorts link.
              </p>
            )}

            {/* Attached YouTube Video Preview Card */}
            {youtubeUrl && (
              <div>
                {getYouTubeVideoId(youtubeUrl) ? (() => {
                  const attachedId = getYouTubeVideoId(youtubeUrl)!;
                  const metaMatches = selectedYoutubeMeta?.videoId === attachedId ? selectedYoutubeMeta : null;
                  return (
                    <div className={`p-3 rounded-xl bg-zinc-950 border ${theme.inputBorder} space-y-2.5`}>
                      <div className="flex flex-col sm:flex-row items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setPreviewAttachedVideo((prev) => !prev)}
                          className="relative w-full sm:w-36 h-20 rounded-lg overflow-hidden shrink-0 border border-zinc-800 bg-black group cursor-pointer"
                          title={previewAttachedVideo ? 'Hide playable preview' : 'Play video preview'}
                        >
                          <img
                            src={metaMatches?.thumbnailUrl || `https://img.youtube.com/vi/${attachedId}/hqdefault.jpg`}
                            alt={metaMatches?.title || 'YouTube Preview'}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                          <div className="absolute inset-0 bg-black/40 group-hover:bg-black/25 flex items-center justify-center transition-colors">
                            <PlayCircle className="w-8 h-8 text-rose-500 drop-shadow-md" />
                          </div>
                          {metaMatches?.duration && (
                            <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/85 text-[9px] font-mono font-bold text-white border border-white/10">
                              {metaMatches.duration}
                            </span>
                          )}
                        </button>
                        <div className="flex-1 min-w-0 w-full space-y-1 text-left">
                          <div className="flex items-center gap-1.5 text-emerald-400 text-[10px] font-mono font-bold uppercase">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>YOUTUBE VIDEO ATTACHED</span>
                          </div>
                          <p className="text-xs font-bold text-white line-clamp-2 font-mono">
                            {metaMatches?.title || `YouTube Video (${attachedId})`}
                          </p>
                          <p className="text-[10px] text-zinc-400 font-mono truncate">
                            {metaMatches?.channelName
                              ? `${metaMatches.channelName}${metaMatches.duration ? ` • ${metaMatches.duration}` : ''}`
                              : `Video ID: ${attachedId} • Ready for inline feed playback`}
                          </p>
                        </div>
                        <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0 w-full sm:w-auto justify-end">
                          <button
                            type="button"
                            onClick={() => setPreviewAttachedVideo((prev) => !prev)}
                            className="text-[10px] font-mono font-bold text-zinc-200 hover:text-white bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1 rounded-lg border border-zinc-700 cursor-pointer"
                          >
                            {previewAttachedVideo ? 'HIDE PLAYER' : 'PREVIEW'}
                          </button>
                          {videoSearchResults.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowVideoResults((prev) => !prev)}
                              className="text-[10px] font-mono font-bold text-amber-300 hover:text-amber-200 bg-amber-950/50 px-2.5 py-1 rounded-lg border border-amber-800/70 cursor-pointer"
                            >
                              {showVideoResults ? 'HIDE RESULTS' : `RESULTS (${videoSearchResults.length})`}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (setYoutubeUrl) setYoutubeUrl('');
                              setSelectedYoutubeMeta(null);
                              setPreviewAttachedVideo(false);
                            }}
                            className="text-[10px] font-mono font-bold text-rose-400 hover:text-rose-300 bg-rose-950/60 px-2.5 py-1 rounded-lg border border-rose-900 cursor-pointer"
                          >
                            REMOVE
                          </button>
                        </div>
                      </div>

                      {previewAttachedVideo && (
                        <div className="relative aspect-video w-full rounded-lg overflow-hidden border border-zinc-800 bg-black">
                          <iframe
                            src={`https://www.youtube.com/embed/${attachedId}?rel=0&modestbranding=1`}
                            title={metaMatches?.title || 'YouTube Video Preview'}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                            className="w-full h-full border-0"
                          />
                        </div>
                      )}
                    </div>
                  );
                })() : (
                  <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-900/60 text-[10px] font-mono text-amber-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Enter a valid YouTube URL (e.g. youtube.com/watch?v=..., youtu.be/..., or /shorts/...) or search by keyword above.</span>
                  </div>
                )}
              </div>
            )}

            {/* Search Error Banner */}
            {videoSearchError && (
              <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-900/60 text-[10px] font-mono text-rose-300 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span className="truncate">{videoSearchError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => runYouTubeSearch(videoSearchInput)}
                  className="px-2 py-1 rounded bg-rose-900/60 hover:bg-rose-800 text-white font-bold uppercase shrink-0 cursor-pointer"
                >
                  RETRY
                </button>
              </div>
            )}

            {/* Live YouTube Search Results List */}
            {isSearchingVideos && (
              <div className="space-y-2 py-1">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={`yt-skel-${idx}`}
                    className="p-2 rounded-xl bg-zinc-950/80 border border-zinc-800/80 flex items-center gap-3 animate-pulse"
                  >
                    <div className="w-28 sm:w-32 aspect-video rounded-lg bg-zinc-800 shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-3/4 rounded bg-zinc-800" />
                      <div className="h-2.5 w-1/2 rounded bg-zinc-800/70" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!isSearchingVideos && showVideoResults && videoSearchResults.length > 0 && (
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400 uppercase tracking-wider px-1">
                  <span>Tap a video to attach to your post ({videoSearchResults.length} results)</span>
                </div>
                {videoSearchResults.map((video) => {
                  const isAttached = getYouTubeVideoId(youtubeUrl) === video.videoId;
                  return (
                    <button
                      key={`yt-res-${video.videoId}`}
                      type="button"
                      onClick={() => handleSelectYouTubeVideo(video)}
                      className={`w-full text-left p-2 rounded-xl border transition-all flex items-center gap-3 cursor-pointer group ${
                        isAttached
                          ? 'bg-rose-950/50 border-rose-500/80 shadow-[0_0_12px_rgba(244,63,94,0.2)]'
                          : 'bg-zinc-950/90 hover:bg-zinc-900 border-zinc-800/90 hover:border-rose-500/40'
                      }`}
                    >
                      <div className="relative w-28 sm:w-32 aspect-video rounded-lg overflow-hidden bg-black border border-zinc-800 shrink-0">
                        <img
                          src={video.thumbnailUrl || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`}
                          alt={video.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 bg-black/25 group-hover:bg-black/10 flex items-center justify-center transition-colors">
                          <PlayCircle className="w-6 h-6 text-white/85 drop-shadow" />
                        </div>
                        {video.duration && (
                          <span
                            className={`absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border border-white/10 ${
                              video.duration === 'LIVE'
                                ? 'bg-rose-600 text-white'
                                : 'bg-black/85 text-white'
                            }`}
                          >
                            {video.duration}
                          </span>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <p className="text-xs font-bold text-white line-clamp-2 font-mono leading-snug">
                          {video.title}
                        </p>
                        <p className="text-[10px] text-rose-300/90 font-mono truncate">
                          {video.channelName}
                        </p>
                        {(video.viewCountText || video.publishedTime) && (
                          <p className="text-[9px] text-zinc-500 font-mono truncate">
                            {[video.viewCountText, video.publishedTime].filter(Boolean).join(' • ')}
                          </p>
                        )}
                      </div>

                      <span
                        className={`px-2.5 py-1.5 rounded-lg text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 border transition-all ${
                          isAttached
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                            : 'bg-rose-500/15 group-hover:bg-rose-500/30 text-rose-300 border-rose-500/40'
                        }`}
                      >
                        {isAttached ? 'ATTACHED' : 'ATTACH'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {!isSearchingVideos && hasSearchedVideos && showVideoResults && videoSearchResults.length === 0 && !videoSearchError && (
              <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 text-center space-y-1">
                <p className="text-[10px] font-mono text-zinc-400">
                  No YouTube videos found for "{videoSearchInput.trim()}".
                </p>
                <p className="text-[9px] font-mono text-zinc-500">
                  Try broader keywords (band name, song title) or paste a direct YouTube share link above.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Transmission Scope / Audience Privacy Panel */}
        {activePanel === 'scope' && (
          <div className={`${theme.panelBg} p-3.5 rounded-xl border ${theme.panelBorder} space-y-3 animate-in fade-in duration-150`}>
            <div className={`flex items-center justify-between text-[10px] font-mono ${theme.badgeText} font-bold uppercase`}>
              <div className="flex items-center gap-1.5">
                <Globe className={`w-3.5 h-3.5 ${theme.accentText}`} />
                <span>SELECT TRANSMISSION SCOPE / AUDIENCE PRIVACY</span>
              </div>
              <button type="button" onClick={() => setActivePanel(null)} className="text-zinc-500 hover:text-zinc-300">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPostScope('public')}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  postScope === 'public'
                    ? `${theme.panelHeaderBg} ${theme.accentBorder} text-white`
                    : `${theme.innerPanelBg} border-zinc-800/80 text-zinc-400 hover:text-zinc-200`
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-[10px] font-mono font-bold uppercase ${theme.accentText} flex items-center gap-1`}>
                    <Globe className={`w-3 h-3 ${theme.accentText}`} /> PUBLIC
                  </span>
                  {postScope === 'public' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <p className="text-[9px] text-zinc-500 font-mono leading-tight">All pit members & global scene feed</p>
              </button>

              <button
                type="button"
                onClick={() => setPostScope('followers')}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  postScope === 'followers'
                    ? `${theme.panelHeaderBg} ${theme.accentBorder} text-white`
                    : `${theme.innerPanelBg} border-zinc-800/80 text-zinc-400 hover:text-zinc-200`
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-[10px] font-mono font-bold uppercase ${theme.accentText} flex items-center gap-1`}>
                    <Users className={`w-3 h-3 ${theme.accentText}`} /> FOLLOWERS ONLY
                  </span>
                  {postScope === 'followers' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <p className="text-[9px] text-zinc-500 font-mono leading-tight">Restricted to your scene crew & followers</p>
              </button>

              <button
                type="button"
                onClick={() => setPostScope('private')}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  postScope === 'private'
                    ? `${theme.panelHeaderBg} ${theme.accentBorder} text-white`
                    : `${theme.innerPanelBg} border-zinc-800/80 text-zinc-400 hover:text-zinc-200`
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-[10px] font-mono font-bold uppercase ${theme.accentText} flex items-center gap-1`}>
                    <Lock className={`w-3 h-3 ${theme.accentText}`} /> SELECT MEMBERS
                  </span>
                  {postScope === 'private' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <p className="text-[9px] text-zinc-500 font-mono leading-tight">Private transmission to tagged band or direct crew</p>
              </button>
            </div>
          </div>
        )}



        {/* Dedicated Music, Bandcamp & Audio Drawer */}
        {activePanel === 'song' && (
          <div className="bg-gradient-to-b from-[#131424] to-[#0b0d14] p-4 rounded-2xl border border-violet-500/35 shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(139,92,246,0.22)] space-y-3 animate-in fade-in duration-150">
            <div className="flex items-center justify-between text-[10.5px] font-mono text-violet-300 font-bold uppercase tracking-wider">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-violet-500/15 border border-violet-500/35 flex items-center justify-center">
                  <Music className="w-3.5 h-3.5 text-violet-400" />
                </span>
                <span>MUSIC, BANDCAMP &amp; AUDIO</span>
              </div>
              <div className="flex items-center gap-2">
                {setShowSongModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSongModal(true);
                      setActivePanel(null);
                    }}
                    className="text-[9.5px] font-mono font-bold text-emerald-300 hover:text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1 rounded-lg border border-emerald-500/40 transition-colors cursor-pointer"
                  >
                    SCENE CATALOG
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActivePanel(null)}
                  className="text-zinc-500 hover:text-zinc-200 p-0.5 cursor-pointer"
                  aria-label="Close music drawer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Attached Scene Catalog Track */}
            {attachedSong && (
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-200 truncate">{attachedSong.title}</p>
                  <p className="text-[10px] text-emerald-400/90 font-mono truncate">
                    {attachedSong.band || 'Scene Track'} • {attachedSong.album || 'Single'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedSong && setAttachedSong(null)}
                  className="text-[10px] font-mono font-bold text-rose-300 hover:text-rose-200 px-2.5 py-1 rounded-lg bg-rose-950/60 border border-rose-500/40 ml-2 cursor-pointer"
                >
                  REMOVE
                </button>
              </div>
            )}

            {/* 1. Search Songs on Bandcamp Helper */}
            <BandcampSearchHelper
              onSelectTrack={handleSelectBandcampTrack}
              theme={theme}
            />

            {/* 2. Direct Bandcamp Track URL Paste */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[9.5px] font-mono text-zinc-400 uppercase font-bold block">
                  Paste Bandcamp Track or Album Link
                </label>
                {hasBandcampLink && (
                  <span className="text-[8.5px] font-mono font-bold text-emerald-300 bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/35">
                    Bandcamp Embed Ready
                  </span>
                )}
              </div>
              <input
                type="text"
                placeholder="https://artistname.bandcamp.com/track/..."
                value={hasBandcampLink ? newPostImageUrl : ''}
                onChange={(e) => setNewPostImageUrl(normalizeBandcampUrl(e.target.value))}
                className="w-full bg-[#090a0f] text-xs text-white placeholder:text-zinc-600 border border-white/15 rounded-lg p-2 font-mono focus:outline-none focus:border-violet-400"
              />
            </div>

            {/* Live Bandcamp Embed Preview */}
            {hasBandcampLink && (
              <div className="space-y-2 animate-in fade-in">
                {isResolvingBandcamp && !bandcampResolved ? (
                  <div className="p-3 rounded-xl bg-violet-950/35 border border-violet-500/40 flex items-center justify-between animate-pulse">
                    <div className="flex items-center gap-2.5">
                      <Loader2 className="w-4 h-4 text-violet-400 animate-spin" />
                      <span className="text-[10px] font-mono font-bold text-violet-300 uppercase tracking-wide">
                        RESOLVING BANDCAMP EMBED STREAM...
                      </span>
                    </div>
                    <span className="text-[9px] font-mono text-zinc-500">Connecting</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono font-bold px-1">
                      <span className="text-emerald-300 flex items-center gap-1.5">
                        <Disc className="w-3.5 h-3.5 text-emerald-400 animate-spin" style={{ animationDuration: '4s' }} />
                        BANDCAMP EMBED PREVIEW
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNewPostImageUrl('');
                          setBandcampResolved(null);
                        }}
                        className="text-zinc-500 hover:text-rose-400 text-[9px] font-mono font-bold uppercase transition-colors cursor-pointer"
                      >
                        CLEAR LINK
                      </button>
                    </div>

                    <BandcampEmbedCard
                      embedUrl={bandcampResolved?.embedUrl || (newPostImageUrl.includes('EmbeddedPlayer') ? newPostImageUrl : null)}
                      title={bandcampResolved?.title}
                      artist={bandcampResolved?.artist}
                      artworkUrl={bandcampResolved?.artwork}
                      pageUrl={bandcampResolved?.pageUrl || newPostImageUrl}
                      itemType={bandcampResolved?.itemType}
                      variant="feed"
                      compact={false}
                    />
                  </div>
                )}
              </div>
            )}

            {/* 3. Upload Audio File (.MP3 / .WAV) */}
            {(handleTapeAudioUpload || handleMediaUpload) && (
              <div className="p-3 rounded-xl bg-[#090a0f] border border-white/10 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileAudio className="w-4 h-4 text-violet-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-mono font-bold text-zinc-200 uppercase">
                        Upload Audio (.MP3 / .WAV)
                      </p>
                      <p className="text-[9.5px] font-mono text-zinc-500 truncate">
                        Attach a demo, riff clip, or master track up to 10MB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isUploadingTapeAudio}
                    onClick={() => {
                      if (handleTapeAudioUpload && tapeFileInputRef?.current) {
                        tapeFileInputRef.current.click();
                      } else {
                        audioFileInputRef.current?.click();
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/45 text-violet-200 text-[10px] font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5 text-violet-300" />
                    <span>{isUploadingTapeAudio ? 'UPLOADING...' : 'CHOOSE AUDIO'}</span>
                  </button>
                </div>

                {/* Uploaded Tape Audio Preview Row */}
                {(tapeAudioFileName || tapeAudioUrl) && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35">
                    <span className="text-[10px] font-mono text-emerald-300 font-bold flex items-center gap-1.5 truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">{tapeAudioFileName || 'Attached Audio Track'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setTapeAudioUrl && setTapeAudioUrl('')}
                      className="text-zinc-400 hover:text-rose-400 p-0.5 cursor-pointer"
                      aria-label="Remove audio file"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Fallback Attached Audio Files from selectedMediaFiles */}
                {attachedAudioFiles.length > 0 && (
                  <div className="space-y-1.5">
                    {attachedAudioFiles.map(({ entry, originalIndex }) => (
                      <div
                        key={`audio-file-${entry.file?.name || entry.url}-${originalIndex}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-violet-500/10 border border-violet-500/35"
                      >
                        <span className="text-[10px] font-mono text-violet-200 font-bold flex items-center gap-1.5 truncate">
                          <Music className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                          <span className="truncate">{entry.file?.name || 'Uploaded Audio'}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (setSelectedMediaFiles) {
                              setSelectedMediaFiles(selectedMediaFiles.filter((_, i) => i !== originalIndex));
                            }
                          }}
                          className="text-zinc-400 hover:text-rose-400 p-0.5 cursor-pointer"
                          aria-label="Remove uploaded audio"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Setlist Poll Panel */}
        {activePanel === 'poll' && (
          <div className={`${theme.panelBg} p-3.5 rounded-xl border ${theme.panelBorder} space-y-3 animate-in fade-in duration-150`}>
            <div className={`flex items-center justify-between text-[10px] font-mono ${theme.badgeText} font-bold uppercase`}>
              <div className="flex items-center gap-1.5">
                <BarChart2 className={`w-3.5 h-3.5 ${theme.accentText}`} />
                <span>CREATE COMMUNITY / SETLIST POLL</span>
              </div>
              <div className="flex items-center gap-2">
                {setShowPollModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowPollModal(true);
                      setActivePanel(null);
                    }}
                    className={`text-[9px] font-mono font-bold ${theme.accentText} hover:opacity-80 ${theme.badgeBg} px-2 py-0.5 rounded border ${theme.accentBorder}`}
                  >
                    EXPAND FULL POPUP
                  </button>
                )}
                <button type="button" onClick={() => setActivePanel(null)} className="text-zinc-500 hover:text-zinc-300"><X className="w-3.5 h-3.5" /></button>
              </div>
            </div>

            {/* Poll Type Selector */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setPollVariant && setPollVariant('standard')}
                className={`py-1.5 px-2 rounded text-[9px] font-mono font-bold uppercase border transition-colors ${
                  pollVariant === 'standard'
                    ? `${theme.badgeBg} ${theme.accentBorder} ${theme.badgeText}`
                    : `${theme.innerPanelBg} border-zinc-800 text-zinc-500 hover:text-zinc-300`
                }`}
              >
                STANDARD POLL
              </button>
              <button
                type="button"
                onClick={() => setPollVariant && setPollVariant('encore_setlist')}
                className={`py-1.5 px-2 rounded text-[9px] font-mono font-bold uppercase border transition-colors ${
                  pollVariant === 'encore_setlist'
                    ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                    : `${theme.innerPanelBg} border-zinc-800 text-zinc-500 hover:text-zinc-300`
                }`}
              >
                ENCORE SETLIST
              </button>
              <button
                type="button"
                onClick={() => setPollVariant && setPollVariant('promoter_lineup')}
                className={`py-1.5 px-2 rounded text-[9px] font-mono font-bold uppercase border transition-colors ${
                  pollVariant === 'promoter_lineup'
                    ? 'bg-amber-950/80 border-amber-500 text-amber-300'
                    : `${theme.innerPanelBg} border-zinc-800 text-zinc-500 hover:text-zinc-300`
                }`}
              >
                PROMOTER LINEUP
              </button>
            </div>

            <input
              type="text"
              placeholder={
                pollVariant === 'encore_setlist'
                  ? "e.g. Which song should the headliner play for the finale?"
                  : pollVariant === 'promoter_lineup'
                  ? "e.g. Which support act should open the Minneapolis gig?"
                  : "Poll Question (e.g. WHAT IS YOUR CURRENT TOP BDM BAND?)"
              }
              value={pollQuestion}
              onChange={(e) => setPollQuestion && setPollQuestion(e.target.value)}
              className={`w-full ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
            />

            <div className="space-y-1.5">
              {pollOptions.map((opt, idx) => (
                <div key={`poll-option-${idx}`} className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder={`Option ${idx + 1}...`}
                    value={opt}
                    onChange={(e) => {
                      if (setPollOptions) {
                        const updated = [...pollOptions];
                        updated[idx] = e.target.value;
                        setPollOptions(updated);
                      }
                    }}
                    className={`flex-1 ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-1.5 font-mono ${theme.inputFocus}`}
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (setPollOptions) {
                          setPollOptions(pollOptions.filter((_, i) => i !== idx));
                        }
                      }}
                      className="text-zinc-500 hover:text-rose-400 px-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {pollOptions.length < 6 && setPollOptions && (
              <button
                type="button"
                onClick={() => setPollOptions([...pollOptions, ''])}
                className={`text-[10px] font-mono ${theme.accentText} font-bold uppercase flex items-center gap-1`}
              >
                <ListPlus className="w-3 h-3" />
                <span>+ ADD OPTION</span>
              </button>
            )}

            {/* Timed Poll / Deadline Option */}
            <div className={`pt-2.5 border-t ${theme.inputBorder} space-y-2`}>
              <div className="flex items-center justify-between">
                <label className="text-xs font-mono font-bold text-zinc-300 flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pollIsTimed}
                    onChange={(e) => setPollIsTimed && setPollIsTimed(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-amber-500/20 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span className="flex items-center gap-1.5 text-amber-400 font-extrabold uppercase text-[10px] tracking-wide">
                    <Clock className="w-3.5 h-3.5 text-amber-400" /> TIMED POLL / DEADLINE
                  </span>
                </label>
                {pollIsTimed && (
                  <span className="text-[9px] font-mono text-amber-400/80 uppercase font-bold">
                    {parseInt(pollTimerDays || '0') > 0 ? `${pollTimerDays}d ` : ''}{pollTimerHours}h limit
                  </span>
                )}
              </div>

              {pollIsTimed && (
                <div className={`p-2.5 ${theme.innerPanelBg} rounded-xl border border-amber-500/30 space-y-2 animate-in fade-in duration-200`}>
                  <div className="text-[10px] font-mono text-zinc-400 uppercase font-bold">Voting Closes In:</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: '1 HOUR', days: '0', hours: '1' },
                      { label: '24 HOURS', days: '1', hours: '0' },
                      { label: '3 DAYS', days: '3', hours: '0' },
                      { label: '7 DAYS', days: '7', hours: '0' },
                    ].map((preset, pIdx) => (
                      <button
                        key={`poll-preset-${preset.label}-${pIdx}`}
                        type="button"
                        onClick={() => {
                          setPollTimerDays && setPollTimerDays(preset.days);
                          setPollTimerHours && setPollTimerHours(preset.hours);
                        }}
                        className={`py-1 px-1 rounded text-[8px] font-mono font-bold uppercase border transition-all cursor-pointer ${
                          pollTimerDays === preset.days && pollTimerHours === preset.hours
                            ? 'bg-amber-950/80 border-amber-500 text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.3)]'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[9px] font-mono text-zinc-400 font-bold shrink-0">Days:</span>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={pollTimerDays}
                      onChange={(e) => setPollTimerDays && setPollTimerDays(e.target.value)}
                      className="w-14 bg-zinc-900 border border-zinc-800 rounded px-2 py-0.5 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                    />
                    <span className="text-[9px] font-mono text-zinc-400 font-bold shrink-0">Hours:</span>
                    <input
                      type="number"
                      min="0"
                      max="23"
                      value={pollTimerHours}
                      onChange={(e) => setPollTimerHours && setPollTimerHours(e.target.value)}
                      className="w-14 bg-zinc-900 border border-zinc-800 rounded px-2 py-0.5 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Merch Drop Panel */}
        {activePanel === 'merch' && (
          <div className={`${theme.panelBg} p-3.5 rounded-xl border ${theme.panelBorder} space-y-2 animate-in fade-in duration-150`}>
            <div className={`flex items-center justify-between text-[10px] font-mono ${theme.badgeText} font-bold uppercase`}>
              <div className="flex items-center gap-1.5">
                <ShoppingBag className={`w-3.5 h-3.5 ${theme.accentText}`} />
                <span>MERCH DROP / EXCLUSIVE ITEM</span>
              </div>
              <div className="flex items-center gap-2">
                {setShowMerchDropModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMerchDropModal(true);
                      setActivePanel(null);
                    }}
                    className={`text-[9px] font-mono font-bold ${theme.accentText} hover:opacity-80 ${theme.badgeBg} px-2 py-0.5 rounded border ${theme.accentBorder}`}
                  >
                    EXPAND FULL POPUP
                  </button>
                )}
                <button type="button" onClick={() => setActivePanel(null)} className="text-zinc-500 hover:text-zinc-300"><X className="w-3.5 h-3.5" /></button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="Item Name (e.g. Hail Space 2.0 T-Shirt)..."
                value={merchDropName}
                onChange={(e) => setMerchDropName && setMerchDropName(e.target.value)}
                className={`col-span-2 ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
              />
              <input
                type="text"
                placeholder="Price ($)..."
                value={merchDropPrice}
                onChange={(e) => setMerchDropPrice && setMerchDropPrice(e.target.value)}
                className={`${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
              />
            </div>
          </div>
        )}

        {/* Tape / Reel Panel (Complete Retro Cassette Creator) */}
        {activePanel === 'tape' && (
          <div className={`${theme.panelBg} p-4 rounded-xl border ${theme.panelBorder} space-y-3 animate-in fade-in duration-150`}>
            <div className={`flex items-center justify-between text-[10px] font-mono ${theme.badgeText} font-bold uppercase border-b ${theme.inputBorder} pb-2`}>
              <div className="flex items-center gap-2">
                <Radio className={`w-4 h-4 ${theme.accentText} animate-pulse`} />
                <span className={`font-black tracking-wider ${theme.badgeText}`}>🎵 CASSETTE TAPE / LIVE BOOTLEG REEL CREATOR</span>
              </div>
              <button type="button" onClick={() => setActivePanel(null)} className="text-zinc-500 hover:text-zinc-300"><X className="w-3.5 h-3.5" /></button>
            </div>

            {/* Audio Upload Button */}
            <div className={`flex flex-col sm:flex-row items-center gap-3 ${theme.innerPanelBg} p-3 rounded-lg border ${theme.inputBorder}`}>
              <button
                type="button"
                disabled={isUploadingTapeAudio}
                onClick={() => tapeFileInputRef?.current?.click()}
                className={`w-full sm:w-auto px-4 py-2 ${theme.badgeBg} hover:${theme.accentBg} border ${theme.accentBorder} rounded-lg ${theme.badgeText} text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-all`}
              >
                <Upload className={`w-3.5 h-3.5 ${theme.accentText}`} />
                <span>{isUploadingTapeAudio ? 'UPLOADING AUDIO...' : 'UPLOAD AUDIO FILE (.MP3/.WAV)'}</span>
              </button>
              <div className="text-[10px] font-mono text-zinc-400 truncate max-w-xs">
                {tapeAudioFileName ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> {tapeAudioFileName}
                  </span>
                ) : (
                  <span>Attach live bootleg audio, soundboard rip, or reel</span>
                )}
              </div>
            </div>

            {/* Tape Fields Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className={`text-[9px] font-mono ${theme.accentText} uppercase font-bold block mb-1`}>Tape Title</label>
                <input
                  type="text"
                  placeholder="e.g. Detroit '89 Basement Soundboard Rip"
                  value={tapeTitle}
                  onChange={(e) => setTapeTitle && setTapeTitle(e.target.value)}
                  className={`w-full ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
                />
              </div>

              <div>
                <label className={`text-[9px] font-mono ${theme.accentText} uppercase font-bold block mb-1`}>Band / Artist Name</label>
                <input
                  type="text"
                  placeholder="e.g. IMMOLATION"
                  value={tapeBand}
                  onChange={(e) => setTapeBand && setTapeBand(e.target.value)}
                  className={`w-full ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
                />
              </div>

              <div>
                <label className={`text-[9px] font-mono ${theme.accentText} uppercase font-bold block mb-1`}>Recording Date</label>
                <input
                  type="text"
                  placeholder="e.g. OCT 14, 1989"
                  value={tapeDate}
                  onChange={(e) => setTapeDate && setTapeDate(e.target.value)}
                  className={`w-full ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
                />
              </div>

              <div>
                <label className={`text-[9px] font-mono ${theme.accentText} uppercase font-bold block mb-1`}>Tape Duration</label>
                <input
                  type="text"
                  placeholder="e.g. 42:15"
                  value={tapeDuration}
                  onChange={(e) => setTapeDuration && setTapeDuration(e.target.value)}
                  className={`w-full ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
                />
              </div>
            </div>

            <div>
              <label className={`text-[9px] font-mono ${theme.accentText} uppercase font-bold block mb-1`}>Direct Audio Stream / MP3 URL (Optional)</label>
              <input
                type="text"
                placeholder="https://... (or use file uploader above)"
                value={tapeAudioUrl}
                onChange={(e) => setTapeAudioUrl && setTapeAudioUrl(e.target.value)}
                className={`w-full ${theme.innerPanelBg} text-xs text-white placeholder:text-zinc-600 border ${theme.inputBorder} rounded-lg p-2 font-mono ${theme.inputFocus}`}
              />
            </div>
          </div>
        )}

        {/* Event, Fest, Tour & Ticket Details Panel (Completely Optional) */}
        {activePanel === 'event' && (
          <div className="p-3.5 sm:p-4 rounded-xl bg-[#0e0a05] border border-amber-500/40 space-y-3.5 animate-in fade-in duration-150 text-left shadow-[0_0_20px_rgba(0,0,0,0.5)]">
            {/* Header */}
            <div className="flex items-center justify-between text-[10px] font-mono text-amber-300 font-bold uppercase pb-2 border-b border-amber-500/20">
              <div className="flex items-center gap-2">
                <Ticket className="w-4 h-4 text-amber-400" />
                <span className="tracking-wider">SHOW, FEST & TOUR DETAILS (OPTIONAL)</span>
                <span className="px-1.5 py-0.5 rounded text-[8px] bg-amber-950/80 text-amber-400 border border-amber-500/30 font-normal">
                  CREATES EVENT PAGE
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="text-zinc-500 hover:text-zinc-300 p-0.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Smart Deduplication Banner */}
            {dupCheck.isDuplicate && dupCheck.matchedEvent ? (
              <div className="p-3 bg-amber-950/70 border-2 border-amber-500/70 rounded-xl text-amber-200 text-xs space-y-1.5 shadow-[0_0_15px_rgba(245,158,11,0.25)]">
                <div className="flex items-center gap-1.5 font-bold font-mono text-[11px] text-amber-400 uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                  <span>Existing Event Page Detected ({dupCheck.matchReason})</span>
                </div>
                <p className="text-[11px] text-zinc-200 font-mono">
                  Matches <strong className="text-amber-300 font-bold">"{dupCheck.matchedEvent.name}"</strong> on {dupCheck.matchedEvent.date} @ {dupCheck.matchedEvent.venue_name}.
                </p>
                <div className="p-2 rounded-lg bg-black/40 border border-amber-500/30 flex items-center gap-2 text-[10px] text-emerald-400 font-mono">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    ✓ Deduplication Active: Posting will link to this existing event page to avoid duplicates and consolidate RSVP attendance & tickets!
                  </span>
                </div>
              </div>
            ) : (
              eventTitle && (
                <div className="p-2 rounded-lg bg-emerald-950/30 border border-emerald-500/30 flex items-center gap-2 text-[10px] text-emerald-400 font-mono">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    ✨ New Event Page: A fresh scene event page will be generated upon posting for "{eventTitle}".
                  </span>
                </div>
              )
            )}

            {/* Event Category Dropdown */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono uppercase text-amber-400 font-bold block">
                EVENT TYPE / CATEGORY
              </label>
              <select
                value={eventType}
                onChange={(e) => setEventType?.(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-amber-500 rounded-lg p-2 text-xs text-amber-300 font-mono font-bold focus:outline-none cursor-pointer"
              >
                <option value="DIY Show">🎸 DIY Show</option>
                <option value="Fest / Festival">🎪 Festival</option>
                <option value="Tour Date">🚐 Tour Date</option>
                <option value="Club Gig">⚡ Club Gig</option>
                <option value="Warehouse Rave">🔊 Warehouse Rave</option>
                <option value="House Party">🎉 House Party</option>
                <option value="Pop-Up / Jam">🔥 Pop-Up / Jam</option>
                <option value="Other Gathering">✨ Other Gathering</option>
              </select>
            </div>

            {/* Event Title / Fest Name */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-amber-400 uppercase font-bold block">
                Event / Tour / Fest Name
              </label>
              <input
                type="text"
                placeholder="e.g. Sanguisugabogg + Kruelty US Tour, Mass Destruction Fest"
                value={eventTitle}
                onChange={(e) => setEventTitle?.(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-amber-500 rounded-lg p-2 text-xs text-white font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
              />
            </div>

            {/* Date & Time Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[9px] font-mono text-amber-400 uppercase font-bold block">
                  Date
                </label>
                <input
                  type="text"
                  placeholder="e.g. Oct 24, 2026 or 2026-10-24"
                  value={eventDate}
                  onChange={(e) => setEventDate?.(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-amber-500 rounded-lg p-2 text-xs text-white font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-mono text-amber-400 uppercase font-bold block">
                  Doors / Start Time
                </label>
                <input
                  type="text"
                  placeholder="e.g. 7:00 PM / Doors 6:30"
                  value={eventTime}
                  onChange={(e) => setEventTime?.(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-amber-500 rounded-lg p-2 text-xs text-white font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>
            </div>

            {/* Venue & Location Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[9px] font-mono text-amber-400 uppercase font-bold block">
                  Venue / Location Name (Black Book & Places)
                </label>
                <VenueAutocompleteInput
                  value={eventLocationName}
                  onChange={(venue, venueData) => {
                    setEventLocationName?.(venueData ? venueData.name : venue);
                    if (venueData?.fullAddress && setEventAddress) {
                      setEventAddress(venueData.fullAddress);
                    }
                  }}
                  placeholder="e.g. Chain Reaction, The Echo, Saint Vitus..."
                  theme={{
                    innerPanelBg: 'bg-zinc-950',
                    inputBorder: 'border-zinc-800',
                    inputFocus: 'focus:border-amber-500'
                  }}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-mono text-amber-400 uppercase font-bold block">
                  Entry / Cover / Door Price
                </label>
                <input
                  type="text"
                  placeholder="e.g. $15 ADV / $20 DOS or FREE / $5 DONATION"
                  value={eventCost}
                  onChange={(e) => setEventCost?.(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-amber-500 rounded-lg p-2 text-xs text-white font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-amber-500/20">
              <button
                type="button"
                onClick={handleClearEventDetails}
                className="px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-rose-900/60 text-zinc-400 hover:text-rose-400 text-[10px] font-mono uppercase tracking-wider transition-colors cursor-pointer"
              >
                CLEAR EVENT
              </button>

              <div className="flex items-center gap-2">
                {setShowEventModal && (
                  <button
                    type="button"
                    onClick={() => setShowEventModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 border border-amber-500/40 text-[10px] font-mono font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 shadow-md"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                    <span>Edit in Full Studio</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setActivePanel(null);
                  }}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_12px_rgba(245,158,11,0.3)] flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>SAVE & ATTACH TO POST</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Classified & Gear Swap Bulletin Panel */}
        {activePanel === 'classified' && (
          <div className="bg-[#18110b] p-4 rounded-xl border-2 border-[#4a2e1d] space-y-3 animate-in fade-in duration-150 shadow-xl">
            <div className="flex items-center justify-between text-[10px] font-mono text-amber-300 font-bold uppercase border-b border-[#3d2516] pb-2">
              <div className="flex items-center gap-2">
                <Pin className="w-4 h-4 text-amber-400 rotate-45" />
                <span className="font-black tracking-wider text-amber-200">📌 COMMUNITY BULLETIN & GEAR SWAP LISTING</span>
              </div>
              <button type="button" onClick={() => setActivePanel(null)} className="text-zinc-500 hover:text-zinc-300 p-1">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Listing Type Switcher: Gear vs Classifieds */}
            <div>
              <label className="block text-[9px] font-mono font-black uppercase text-amber-400/80 tracking-wider mb-1.5">
                Notice Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLocalClassifiedType('gear')}
                  className={`py-2 px-3 rounded-lg border text-xs font-mono font-bold uppercase transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    localClassifiedType === 'gear'
                      ? 'bg-red-950/60 border-red-500 text-red-300 shadow-[0_0_10px_rgba(239,68,68,0.25)]'
                      : 'bg-black/60 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>🎸</span> GEAR SWAP
                </button>
                <button
                  type="button"
                  onClick={() => setLocalClassifiedType('classifieds')}
                  className={`py-2 px-3 rounded-lg border text-xs font-mono font-bold uppercase transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    localClassifiedType === 'classifieds'
                      ? 'bg-amber-950/60 border-amber-500 text-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.25)]'
                      : 'bg-black/60 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>📋</span> CLASSIFIED NOTICE
                </button>
              </div>
            </div>

            {/* Title */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-amber-400/80 uppercase font-bold block">
                {localClassifiedType === 'gear' ? 'Gear / Equipment Title' : 'Notice Headline'}
              </label>
              <input
                type="text"
                placeholder={localClassifiedType === 'gear' ? 'e.g. 1984 Marshall JCM800 2203 Head' : 'e.g. Drummer Wanted for Texas Slam Project'}
                value={localClassifiedTitle}
                onChange={(e) => setLocalClassifiedTitle(e.target.value)}
                className="w-full bg-[#100b07] border border-[#3d2516] focus:border-amber-500 rounded-lg p-2.5 text-xs text-amber-100 font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
              />
            </div>

            {/* Price & Condition Row (for Gear) */}
            {localClassifiedType === 'gear' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[9px] font-mono text-amber-400/80 uppercase font-bold block">
                    Asking Price ($ USD) • 0 for Trade/OBO
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 1200 (or 0)"
                    value={localClassifiedPrice}
                    onChange={(e) => setLocalClassifiedPrice(e.target.value)}
                    className="w-full bg-[#100b07] border border-[#3d2516] focus:border-amber-500 rounded-lg p-2 text-xs text-amber-100 font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[9px] font-mono text-amber-400/80 uppercase font-bold block">
                    Condition
                  </label>
                  <select
                    value={localClassifiedCondition}
                    onChange={(e) => setLocalClassifiedCondition(e.target.value)}
                    className="w-full bg-[#100b07] border border-[#3d2516] focus:border-amber-500 rounded-lg p-2 text-xs text-amber-100 font-mono focus:outline-none transition-colors"
                  >
                    <option value="New">Mint / New</option>
                    <option value="Like New">Like New</option>
                    <option value="Good">Good (Stage-Ready)</option>
                    <option value="Fair">Fair / Relic</option>
                    <option value="Poor">As-Is / Project</option>
                  </select>
                </div>
              </div>
            )}

            {/* Brand, Year & Location Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {localClassifiedType === 'gear' && (
                <>
                  <div className="space-y-1">
                    <label className="text-[9px] font-mono text-amber-400/80 uppercase font-bold block">
                      Brand / Builder
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Peavey, Gibson, Mesa"
                      value={localClassifiedBrand}
                      onChange={(e) => setLocalClassifiedBrand(e.target.value)}
                      className="w-full bg-[#100b07] border border-[#3d2516] focus:border-amber-500 rounded-lg p-2 text-xs text-amber-100 font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[9px] font-mono text-amber-400/80 uppercase font-bold block">
                      Year / Era
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 1992"
                      value={localClassifiedYear}
                      onChange={(e) => setLocalClassifiedYear(e.target.value)}
                      className="w-full bg-[#100b07] border border-[#3d2516] focus:border-amber-500 rounded-lg p-2 text-xs text-amber-100 font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>
                </>
              )}

              <div className={`space-y-1 ${localClassifiedType !== 'gear' ? 'sm:col-span-3' : ''}`}>
                <label className="text-[9px] font-mono text-amber-400/80 uppercase font-bold block">
                  Location / City
                </label>
                <input
                  type="text"
                  placeholder="e.g. Los Angeles, CA / Local Pickup"
                  value={localClassifiedLocation}
                  onChange={(e) => setLocalClassifiedLocation(e.target.value)}
                  className="w-full bg-[#100b07] border border-[#3d2516] focus:border-amber-500 rounded-lg p-2 text-xs text-amber-100 font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>
            </div>

            {/* Note details */}
            <div className="space-y-1">
              <label className="text-[9px] font-mono text-amber-400/80 uppercase font-bold block">
                Notice Details / Specs / Contact Note
              </label>
              <textarea
                placeholder={localClassifiedType === 'gear' ? 'Mention tubes, mods, shipping preference, or trade interests...' : 'Describe what you are looking for, genre influences, rehearsal location...'}
                value={localClassifiedDescription}
                onChange={(e) => setLocalClassifiedDescription(e.target.value)}
                rows={2}
                className="w-full bg-[#100b07] border border-[#3d2516] focus:border-amber-500 rounded-lg p-2 text-xs text-amber-100 font-mono placeholder:text-zinc-600 focus:outline-none resize-none transition-colors"
              />
            </div>

            {/* Panel Action footer */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#3d2516]">
              <button
                type="button"
                onClick={() => {
                  setLocalClassifiedTitle('');
                  setLocalClassifiedPrice('150');
                  setLocalClassifiedBrand('');
                  setLocalClassifiedYear('');
                  setLocalClassifiedLocation('');
                  setLocalClassifiedDescription('');
                  setActivePanel(null);
                }}
                className="px-3 py-1.5 rounded-lg border border-zinc-800 text-zinc-400 hover:text-rose-400 text-[10px] font-mono uppercase tracking-wider transition-colors cursor-pointer"
              >
                Clear Notice
              </button>

              <button
                type="button"
                onClick={() => {
                  setActivePanel(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-zinc-950 text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer shadow-md flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>ATTACH TO BULLETIN POST</span>
              </button>
            </div>
          </div>
        )}

        {/* Active Attachments Bar */}
        {hasAttachments && (
          <div className={`flex flex-wrap items-center gap-1.5 pt-2 border-t ${theme.inputBorder}`}>
            <span className={`text-[9px] font-mono uppercase ${theme.accentText} font-bold mr-1`}>Attached:</span>

            {attachedImageFiles.length > 0 && activePanel !== 'media' && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono text-emerald-200">
                <ImageIcon className="w-3 h-3 text-emerald-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => setActivePanel('media')}
                  className="hover:underline cursor-pointer"
                >
                  {attachedImageFiles.length === 1 ? '1 Photo' : `${attachedImageFiles.length} Photos`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (setSelectedMediaFiles) {
                      setSelectedMediaFiles(selectedMediaFiles.filter((entry) => !(entry.type === 'image' && !isAudioMediaEntry(entry))));
                    }
                  }}
                  className="hover:text-rose-400 ml-0.5 cursor-pointer"
                  aria-label="Remove attached photos"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {attachedAudioFiles.length > 0 && activePanel !== 'song' && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-violet-500/15 border border-violet-500/40 text-[10px] font-mono text-violet-200">
                <FileAudio className="w-3 h-3 text-violet-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => setActivePanel('song')}
                  className="hover:underline cursor-pointer"
                >
                  {attachedAudioFiles.length === 1
                    ? attachedAudioFiles[0].entry.file?.name || '1 Audio File'
                    : `${attachedAudioFiles.length} Audio Files`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (setSelectedMediaFiles) {
                      setSelectedMediaFiles(selectedMediaFiles.filter((entry) => !isAudioMediaEntry(entry)));
                    }
                  }}
                  className="hover:text-rose-400 ml-0.5 cursor-pointer"
                  aria-label="Remove attached audio files"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {newPostImageUrl && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                {hasBandcampLink ? (
                  <>
                    <Disc className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                    <span>{bandcampResolved?.title ? `Bandcamp: ${bandcampResolved.title}` : 'Bandcamp Track'}</span>
                  </>
                ) : (
                  <>
                    <ImageIcon className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                    <span>Photo Link</span>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setNewPostImageUrl('');
                    setBandcampResolved(null);
                  }}
                  className="hover:text-rose-400 ml-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {youtubeUrl && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText} max-w-[240px]`}>
                <Video className={`w-3 h-3 shrink-0 ${theme.attachedTagIcon}`} />
                <span className="truncate">
                  {selectedYoutubeMeta?.videoId && selectedYoutubeMeta.videoId === getYouTubeVideoId(youtubeUrl)
                    ? `Video: ${selectedYoutubeMeta.title}`
                    : 'Video Embed'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (setYoutubeUrl) setYoutubeUrl('');
                    setSelectedYoutubeMeta(null);
                    setPreviewAttachedVideo(false);
                  }}
                  className="hover:text-rose-400 ml-0.5 shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}


            {attachedSong && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                <Music className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                <span>Song: {attachedSong.title || attachedSong.name}</span>
                <button type="button" onClick={() => setAttachedSong && setAttachedSong(null)} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
              </span>
            )}

            {taggedBands.map((band, bIdx) => (
              <span key={`tagged-band-${band}-${bIdx}`} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                <Users className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                <span>@{band}</span>
                <button type="button" onClick={() => removeTaggedBand(band)} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
              </span>
            ))}

            {pollQuestion && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                <BarChart2 className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                <span>Poll: {pollQuestion.substring(0, 18)}...</span>
                <button type="button" onClick={() => setPollQuestion && setPollQuestion('')} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
              </span>
            )}

            {merchDropName && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                <ShoppingBag className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                <span>Merch: {merchDropName} (${merchDropPrice})</span>
                <button type="button" onClick={() => setMerchDropName && setMerchDropName('')} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
              </span>
            )}

            {(tapeTitle || tapeAudioUrl) && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                <Radio className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                <span>Tape: {tapeTitle || 'Live Tape'}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (setTapeTitle) setTapeTitle('');
                    if (setTapeAudioUrl) setTapeAudioUrl('');
                  }}
                  className="hover:text-rose-400 ml-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {(eventTitle || eventData?.title) && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-950/80 border border-amber-500/50 text-[10px] font-mono text-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.25)]">
                <Ticket className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="font-bold">
                  Event: {eventTitle || eventData?.title}
                  {eventDate ? ` (${eventDate})` : ''}
                  {eventTicketUrl ? ' 🎟️ Presale' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => togglePanel('event')}
                  className="text-amber-400 hover:text-amber-200 underline text-[9px] ml-1 cursor-pointer font-bold uppercase"
                >
                  EDIT
                </button>
                <button
                  type="button"
                  onClick={handleClearEventDetails}
                  className="hover:text-rose-400 ml-1 cursor-pointer p-0.5"
                  title="Remove event details"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {localClassifiedTitle && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-950/80 border border-amber-500/60 text-[10px] font-mono text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.25)]">
                <Pin className="w-3.5 h-3.5 text-amber-400 rotate-45 shrink-0" />
                <span className="font-bold">
                  {localClassifiedType === 'gear' ? '🎸 Gear:' : '📋 Notice:'} {localClassifiedTitle}
                  {localClassifiedType === 'gear' && Number(localClassifiedPrice) > 0 ? ` ($${localClassifiedPrice})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => togglePanel('classified')}
                  className="text-amber-400 hover:text-amber-200 underline text-[9px] ml-1 cursor-pointer font-bold uppercase"
                >
                  EDIT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLocalClassifiedTitle('');
                    setLocalClassifiedPrice('150');
                    setLocalClassifiedBrand('');
                    setLocalClassifiedYear('');
                    setLocalClassifiedLocation('');
                    setLocalClassifiedDescription('');
                  }}
                  className="hover:text-rose-400 ml-1 cursor-pointer p-0.5"
                  title="Remove bulletin notice"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {postScope !== 'public' && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                <Globe className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                <span>Scope: {postScope.toUpperCase()}</span>
                <button type="button" onClick={() => setPostScope('public')} className="hover:text-rose-400 ml-0.5">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {hasAttachedPhoto && selectedAlbum && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
                <Folder className={`w-3 h-3 ${theme.attachedTagIcon}`} />
                <span>Photo Pit: {selectedAlbum}</span>
                <button type="button" onClick={() => setSelectedAlbum('')} className="hover:text-rose-400 ml-0.5 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
        )}

        {/* Integrated Post & Schedule Button Container (inline mode only; full-screen uses sticky footer below) */}
        {!isFullScreenModal && (
          <div className="pt-2">
            <div className="flex items-center gap-2 w-full">
              <button
                type="submit"
                disabled={isSubmitDisabled}
                className={`flex-1 py-3 sm:py-3.5 px-4 rounded-xl disabled:bg-zinc-800/80 disabled:border-zinc-800 disabled:text-zinc-500 disabled:shadow-none font-mono font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed active:scale-[0.99] ${theme.buttonBg}`}
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {activeScheduledTime
                    ? `QUEUE FOR ${new Date(activeScheduledTime).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                    : 'POST TO GLOBAL NETWORK'}
                </span>
              </button>

              {/* Integrated Clock Schedule Trigger Button on Far Right */}
              <button
                type="button"
                onClick={() => setShowScheduler(!showScheduler)}
                className={`py-3 sm:py-3.5 px-3.5 rounded-xl border font-mono font-bold text-xs transition-all flex items-center justify-center cursor-pointer shrink-0 ${
                  showScheduler || activeScheduledTime
                    ? 'bg-amber-950/80 border-amber-500 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
                    : `${theme.inactiveBtnStyle} hover:text-amber-400 hover:border-amber-500/50`
                }`}
                title={activeScheduledTime ? `Scheduled for ${new Date(activeScheduledTime).toLocaleString()}` : "Schedule post dispatch time"}
              >
                <Clock className={`w-4 h-4 ${activeScheduledTime ? 'text-amber-400 animate-pulse' : ''}`} />
              </button>
            </div>

            {schedulerDrawerContent}
          </div>
        )}

        {/* Live Preview of Attached Festival Billing Card in Composer */}
        {attachedFestivalEditionId && (
          <div className="pt-2">
            <div className="flex items-center justify-between text-[10px] font-mono text-amber-300 mb-1">
              <span>🎪 ATTACHED INTERACTIVE FESTIVAL BILLING CARD PREVIEW</span>
              <button
                type="button"
                onClick={() => setAttachedFestivalEditionId('')}
                className="text-rose-400 hover:text-rose-300 font-bold uppercase cursor-pointer"
              >
                Remove Card
              </button>
            </div>
            <FestivalLineupCard
              editionId={attachedFestivalEditionId}
              entityId={activePersona.entityId}
              triggerNotification={triggerNotification}
            />
          </div>
        )}

        {/* Inline Scheduler Drawer in Full-Screen Modal Mode (triggered from + More -> Schedule) */}
        {isFullScreenModal && (showScheduler || activeScheduledTime) && (
          <div className="pt-1">
            {schedulerDrawerContent}
          </div>
        )}

          </div>
        </div>
      </form>

      <CreateEntityModal
        isOpen={showCreateEntityModal}
        onClose={() => setShowCreateEntityModal(false)}
        userProfile={userProfile}
        onEntityCreated={(created, createdEditionId) => {
          setEntitiesRefreshTick((t) => t + 1);
          setPostIdentity(`entity:${created.id}`);
          if (created.category === 'festival' && createdEditionId) {
            setAttachedFestivalEditionId(createdEditionId);
            setLineupModalEntity(created);
          }
        }}
        triggerNotification={triggerNotification}
      />

      <FestivalLineupEditorModal
        isOpen={Boolean(lineupModalEntity)}
        onClose={() => setLineupModalEntity(null)}
        entity={lineupModalEntity}
        onSaved={(savedEdition) => {
          setEntitiesRefreshTick((t) => t + 1);
          setAttachedFestivalEditionId(savedEdition.id);
        }}
        onShareEditionToFeed={(ent, savedEdition, savedLineup) => {
          setPostIdentity(`entity:${ent.id}`);
          setAttachedFestivalEditionId(savedEdition.id);
          if (!newPostText.trim()) {
            const headliners = savedLineup
              .filter((i) => i.billing_tier === 'headliner' || i.billing_tier === 'co_headliner')
              .map((i) => i.resolved_band_name || i.custom_band_name)
              .filter(Boolean)
              .slice(0, 4);
            setNewPostText(
              `🎪 OFFICIAL LINEUP ANNOUNCEMENT: ${savedEdition.edition_name} (${savedEdition.city}${
                savedEdition.state ? `, ${savedEdition.state}` : ''
              })! Featuring ${
                headliners.length > 0 ? headliners.join(', ') : 'our full underground roster'
              } and more. Tap any band on the interactive billing card below to explore their profile!`
            );
          }
        }}
        triggerNotification={triggerNotification}
      />
    </div>
  );
};

export default CreatePostCard;
