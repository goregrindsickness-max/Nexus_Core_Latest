import React, { Suspense } from 'react';
import { CheckCircle, MapPin } from 'lucide-react';
import { lazyWithRetry } from '../../../utils/lazyWithRetry';

const BandProfileCard = lazyWithRetry(() =>
  import('../../portals/Band/ProfileCard').then((m) => ({ default: m.ProfileCard }))
);
const CreativeProfileCard = lazyWithRetry(() =>
  import('../../portals/Creative/ProfileCard').then((m) => ({ default: m.ProfileCard }))
);
const LabelProfileCard = lazyWithRetry(() =>
  import('../../portals/Label/ProfileCard').then((m) => ({ default: m.ProfileCard }))
);
const PromoterProfileCard = lazyWithRetry(() =>
  import('../../portals/Promoter/ProfileCard').then((m) => ({ default: m.ProfileCard }))
);
import { SonicFootprint } from '../../profile/SonicFootprint';
import { formatLocationDisplay } from '../../../constants/location';
import { useUserPresence } from '../../../lib/presence';
import { isPromoterAvatarUrl } from '../../../utils/bandProfileUtils';
import { resolveProfileCardTheme } from '../../../utils/profileCardTheme';

// Keep ListenerMetric exports
export type { ListenerMetric } from '../../profile/SonicFootprint';
export { calculateListenerMetrics } from '../../profile/SonicFootprint';

export interface ProfileCardProps {
  profile?: any;
  onActionClick?: (actionLabel: string, metricId: string) => void;
  className?: string;
}

export const ProfileCard: React.FC<ProfileCardProps> = ({ profile, onActionClick, className = '' }) => {
  const name = profile?.name || profile?.full_name || 'Underground Listener';
  const role = profile?.role || profile?.account_type || 'Fan Listener';
  const location = formatLocationDisplay(profile) || profile?.location || profile?.homebase || 'Global Scene';
  const avatar = profile?.avatar_url || profile?.avatar || name.slice(0, 2).toUpperCase();

  const userPresence = useUserPresence(profile?.id || profile?.email || profile?.handle || profile?.name);
  const isOnline = profile?.isYou || userPresence?.isOnline || userPresence?.formatted?.statusType === 'online';
  const isRecentlyActive = userPresence?.formatted?.isRecentlyActive || userPresence?.formatted?.statusType === 'recent';

  const cardTheme = resolveProfileCardTheme(profile);
  const roleColorHex = cardTheme.hex;
  const isWorkspace = ['band', 'label', 'creative', 'promoter'].includes(cardTheme.roleKey);

  return (
    <div
      className={`bg-[#090a0f] border rounded-2xl p-4 sm:p-5 space-y-5 relative overflow-hidden ${className}`}
      style={cardTheme.cardStyle}
    >
      <div
        className="pointer-events-none absolute -top-12 inset-x-0 h-32 opacity-75"
        style={cardTheme.ambientGlowStyle}
      />

      {/* Profile Header */}
      <div className="flex items-center gap-4 relative z-10">
        <div className="relative shrink-0 group/avatar">
          <div
            className="relative p-[2.5px] rounded-full transition-transform duration-200 group-hover/avatar:scale-[1.03]"
            style={cardTheme.avatarOuterRingStyle}
          >
            <div className="w-20 h-20 rounded-full bg-[#090a0f] overflow-hidden flex items-center justify-center border-2 border-[#090a0f]">
              {typeof avatar === 'string' && (avatar.startsWith('http') || avatar.startsWith('data:') || avatar.startsWith('/')) ? (
                <img
                  src={avatar}
                  alt={name}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : (
                <div className="w-full h-full bg-[#0e1017] flex items-center justify-center font-mono font-black text-xl" style={{ color: roleColorHex }}>
                  {avatar || (name ? name.slice(0, 2).toUpperCase() : 'U')}
                </div>
              )}
            </div>

            {/* Live Online Status Indicator */}
            <div
              className="absolute bottom-0 right-0 z-30 flex items-center justify-center pointer-events-none"
              title={profile?.isYou ? "Online (You)" : isOnline ? "Online Now" : isRecentlyActive ? "Recently Active" : "Offline"}
            >
              <span className="relative flex h-3.5 w-3.5">
                {isOnline && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                )}
                <span className={`relative inline-flex rounded-full h-3.5 w-3.5 border-2 border-[#090a0f] ${
                  isOnline
                    ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.95)] ring-1 ring-emerald-400/60'
                    : isRecentlyActive
                    ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)] ring-1 ring-amber-400/50'
                    : 'bg-zinc-600 shadow-[0_0_6px_rgba(0,0,0,0.6)]'
                }`} />
              </span>
            </div>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h2 className="text-lg font-black text-white tracking-tight font-display truncate">{name}</h2>
            <CheckCircle className="w-4 h-4 shrink-0" style={{ color: roleColorHex }} />
          </div>
          <div className="flex items-center gap-1.5 mt-1 text-xs font-mono text-zinc-400 flex-wrap">
            <span className={`font-semibold uppercase tracking-wide text-[11px] ${cardTheme.accentTextClass}`}>
              {cardTheme.roleLabel || role}
            </span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span className="inline-flex items-center gap-1 text-zinc-400 text-[11px] truncate">
              <MapPin className={`w-3 h-3 shrink-0 ${cardTheme.accentIconClass}`} />
              {location}
            </span>
          </div>
        </div>
      </div>

      {/* Sonic Footprint & Listener Metrics - ONLY on user accounts, not on any workspace profiles */}
      {!isWorkspace && (
        <SonicFootprint profile={profile} onActionClick={onActionClick} />
      )}
    </div>
  );
};



export interface PublicProfileModalProps {
  selectedUserProfile: any;
  setSelectedUserProfile: React.Dispatch<React.SetStateAction<any>>;
  onBackProfile?: () => void;
  profileHistory?: any[];
  targetProfile: any;
  userProfile: any;
  setUserProfile?: React.Dispatch<React.SetStateAction<any>>;
  portalRole?: string;
  profileActiveTab: string;
  setProfileActiveTab: (tab: string) => void;
  triggerPictureViewer?: (data: any) => void;
  triggerNotification?: (msg: string) => void;
  allProfiles?: any[];
  handleFollowProfile?: (name: any, forceAction?: 'follow' | 'unfollow') => void;
  setViewingFollowersOrFollowing?: (val: 'followers' | 'following' | null) => void;
  openFloatingChat?: (id: string, obj: any) => void;
  bandJoinRequests?: any[];
  setBandJoinRequests?: React.Dispatch<React.SetStateAction<any[]>>;
  setLeftDrawerOpen?: (val: boolean) => void;
  setDrawerCurrentView?: (view: string) => void;
  openCheckout?: (type: string, item: any) => void;
  setShowReportModal?: (val: boolean) => void;
  setShowSubmitEpkModal?: (val: boolean) => void;
  setShowAddItemModal?: (val: boolean) => void;
  setShopBrandFilter?: (brand: string) => void;
  setSecondaryUserProfile?: (user: any) => void;
  setActiveTab?: (tab: any) => void;
  profileBlurb: string;
  setProfileBlurb: (val: string) => void;
  saveProfileData: (notify?: boolean) => void;
  labelRosterTicker?: string;
  profilePrimaryGenres?: string[];
  profileMicroGenres?: string[];
  profileGenres?: string[];
  profileTopSongArtist: string;
  setProfileTopSongArtist: (val: string) => void;
  profileTopSongTitle: string;
  setProfileTopSongTitle: (val: string) => void;
  setProfileFavoriteSong: (val: string) => void;
  setProfileTopSongUrl: (val: string) => void;
  rosterExpanded: boolean;
  setRosterExpanded: (val: boolean) => void;
  collectionTab: string;
  setCollectionTab: (tab: any) => void;
  myCollections: any[];
  collPlayerActiveId: string;
  setCollPlayerActiveId: (id: string) => void;
  collPlayerActiveTrackId: string;
  setCollPlayerActiveTrackId: (id: string) => void;
  collPlayerIsPlaying: boolean;
  setCollPlayerIsPlaying: (val: boolean) => void;
  setSelectedGalleryItem?: (item: any) => void;
  selectedLabelBand: string;
  setSelectedLabelBand: (band: string) => void;
  profileActivePlaybackTrackId: string | null;
  setProfileActivePlaybackTrackId: (id: string | null) => void;
  profileIsPlaying: boolean;
  setProfileIsPlaying: (val: boolean) => void;
  profilePlaybackProgress: number;
  setProfilePlaybackProgress: (val: number) => void;
  getProfileForUser: (userParam: any) => any;
  supabase?: any;
  shows?: any[];
  liveProfileStats?: any;
  setLiveProfileStats?: React.Dispatch<React.SetStateAction<any>>;
  feed?: any[];
}



export type PublicProfileCardKind = 'promoter' | 'creative' | 'label' | 'band';

/**
 * Determines which public profile card to render based on explicit target type/role signals,
 * without hardcoded brand name substring matching or multi-role creative_metadata hijacking.
 */
export function resolvePublicProfileCardKind(baseTarget: any): PublicProfileCardKind {
  if (!baseTarget || typeof baseTarget !== 'object') return 'band';

  const targetRole = String(
    baseTarget?.role || baseTarget?.portalRole || baseTarget?.account_type || baseTarget?.type || ''
  )
    .trim()
    .toLowerCase();

  const isExplicitPersonalTarget = Boolean(
    baseTarget?.isPersonal === true ||
    baseTarget?.type === 'user' ||
    baseTarget?.type === 'personal' ||
    baseTarget?.workspace_type === 'personal' ||
    baseTarget?.workspace_type === 'industry_pro' ||
    baseTarget?.workspace_type === 'fan_only' ||
    baseTarget?.account_type === 'fan' ||
    baseTarget?.account_type === 'fan_only' ||
    baseTarget?.account_type === 'industry_pro' ||
    targetRole === 'fan' ||
    targetRole === 'fan_only' ||
    targetRole === 'fan listener' ||
    targetRole === 'industry_pro' ||
    targetRole === 'industry pro'
  );

  if (isExplicitPersonalTarget) {
    return 'band';
  }

  // Explicit Band / Artist check evaluated before metadata fallbacks so band cards are never hijacked
  const isExplicitBandTarget = Boolean(
    baseTarget?.isBandProfile === true ||
    baseTarget?.isBand === true ||
    baseTarget?.type === 'band' ||
    baseTarget?.account_type === 'band' ||
    baseTarget?.workspace_type === 'band' ||
    baseTarget?.portalRole === 'band' ||
    targetRole === 'band' ||
    targetRole === 'artist' ||
    (targetRole.includes('band') && !targetRole.includes('fan') && !targetRole.includes('user')) ||
    (targetRole.includes('artist') && !targetRole.includes('fan') && !targetRole.includes('user'))
  );

  if (isExplicitBandTarget) {
    return 'band';
  }

  // Explicit Record Label check
  const isExplicitLabelTarget = Boolean(
    baseTarget?.type === 'label' ||
    baseTarget?.account_type === 'label' ||
    baseTarget?.isLabelProfile === true ||
    baseTarget?.workspace_type === 'label' ||
    baseTarget?.portalRole === 'label' ||
    targetRole === 'label' ||
    targetRole.includes('record label')
  );

  if (isExplicitLabelTarget) {
    return 'label';
  }

  // Explicit Promoter check (no hardcoded brand substring routing)
  const isExplicitPromoterTarget = Boolean(
    baseTarget?.type === 'promoter' ||
    baseTarget?.account_type === 'promoter' ||
    baseTarget?.isPromoterProfile === true ||
    baseTarget?.is_promoter === true ||
    baseTarget?.workspace_type === 'promoter' ||
    baseTarget?.portalRole === 'promoter' ||
    targetRole === 'promoter' ||
    targetRole === 'event promoter' ||
    targetRole === 'venue promoter' ||
    targetRole.includes('promoter')
  );

  if (isExplicitPromoterTarget) {
    return 'promoter';
  }

  // Explicit Creative check (no hardcoded brand substring routing)
  const isExplicitCreativeTarget = Boolean(
    baseTarget?.type === 'creative' ||
    baseTarget?.account_type === 'creative' ||
    baseTarget?.isCreativeProfile === true ||
    baseTarget?.workspace_type === 'creative' ||
    baseTarget?.portalRole === 'creative' ||
    targetRole === 'creative' ||
    targetRole === 'creative pro' ||
    targetRole.includes('designer') ||
    targetRole.includes('photographer') ||
    targetRole.includes('videographer')
  );

  if (isExplicitCreativeTarget) {
    return 'creative';
  }

  // Conservative metadata fallback: only route by metadata when target is an un-typed workspace
  // payload without conflicting primary personal/band/promoter/label identity fields.
  const hasPersonalIdentityFields = Boolean(
    baseTarget?.full_name ||
    baseTarget?.username ||
    baseTarget?.band_id ||
    baseTarget?.label_id ||
    targetRole
  );

  const activeWs = String(baseTarget?.active_workspace || '').trim().toLowerCase();

  if (
    activeWs === 'creative' ||
    (!hasPersonalIdentityFields &&
      !baseTarget?.promoter_metadata &&
      !baseTarget?.label_metadata &&
      (Boolean(baseTarget?.creative_metadata) ||
        Boolean(baseTarget?.creative_avatar && !isPromoterAvatarUrl(baseTarget.creative_avatar))))
  ) {
    return 'creative';
  }

  if (
    activeWs === 'promoter' ||
    targetRole.includes('venue') ||
    targetRole.includes('booking') ||
    (!hasPersonalIdentityFields &&
      (Boolean(baseTarget?.promoter_metadata) ||
        Boolean(baseTarget?.promoter_agency) ||
        Boolean(baseTarget?.promoter_logo)))
  ) {
    return 'promoter';
  }

  return 'band';
}

export const PublicProfileModal: React.FC<PublicProfileModalProps> = (props) => {
  const baseTarget = props.selectedUserProfile || props.targetProfile;
  if (!baseTarget) return null;

  const cardKind = resolvePublicProfileCardKind(baseTarget);

  if (cardKind === 'promoter') {
    return (
      <Suspense fallback={null}>
        <PromoterProfileCard {...props} />
      </Suspense>
    );
  }

  if (cardKind === 'creative') {
    return (
      <Suspense fallback={null}>
        <CreativeProfileCard {...props} />
      </Suspense>
    );
  }

  if (cardKind === 'label') {
    return (
      <Suspense fallback={null}>
        <LabelProfileCard {...props} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={null}>
      <BandProfileCard {...props} />
    </Suspense>
  );
};

export default PublicProfileModal;
