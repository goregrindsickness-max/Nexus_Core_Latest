import React from 'react';
import { HeaderMarqueeText } from '../social/timeline/utils';
import {
  resolveBandLogo,
  resolveBandCover,
  resolveBandHandle,
  resolveBandName,
  resolveBandBio,
  resolveBandLocation,
  resolveCreativeName,
  resolveCreativeHandle,
  resolveCreativeLogo,
  resolveCreativeCover,
  resolveCreativeBio,
  resolveCreativeLocation,
  resolvePromoterName,
  resolvePromoterHandle,
  resolvePromoterLogo,
  resolvePromoterLocation,
  resolveEffectiveAvatar,
  resolveEffectiveCover,
  resolveLabelLogo,
  resolveLabelCover,
  isFallbackPersonalCover,
  isPromoterCoverUrl,
  isCreativeCoverUrl,
  isLabelCoverUrl,
} from '../../utils/bandProfileUtils';
import { formatLocationDisplay } from '../../constants/location';
import { isMiguelNameOrProfile } from '../social/utils/profileUtils';
import {
  hasScenePioneerBadge,
  SCENE_PIONEER_BADGE_LABEL,
  ONBOARDING_STATE_CHANGED_EVENT,
} from '../OnboardingChecklist';
import { BirthdayShoutoutBadge } from '../social/BirthdayShoutoutBadge';

export interface ProfileCommandBarProps {
  activeTab: string;
  setLeftDrawerOpen: (open: boolean) => void;
  setDrawerCurrentView: (view: string) => void;
  triggerNotification?: (msg: string) => void;
  currentTheme: any;
  profileCoverUrl?: string;
  isEmbedded?: boolean;
  profileAvatarUrl?: string;
  profileHandle?: string;
  profileFullLegalName?: string;
  portalRole?: string;
  profileBlurb?: string;
  profileSceneRoles?: string[];
  profileLocation?: string;
  getRoleBorderAndGlowClass: (role?: string, profile?: any) => string;
  activeBand?: any;
  userProfile?: any;
}

export const ProfileCommandBar: React.FC<ProfileCommandBarProps> = ({
  activeTab,
  currentTheme,
  profileCoverUrl,
  isEmbedded = false,
  profileAvatarUrl,
  profileHandle,
  profileFullLegalName,
  portalRole = '',
  profileBlurb,
  profileLocation,
  getRoleBorderAndGlowClass,
  activeBand,
  userProfile,
}) => {
  const [liveAvatar, setLiveAvatar] = React.useState<string | null>(null);
  const [liveCover, setLiveCover] = React.useState<string | null>(null);
  const [avatarError, setAvatarError] = React.useState(false);

  const [pioneerUnlocked, setPioneerUnlocked] = React.useState<boolean>(() =>
    hasScenePioneerBadge(userProfile)
  );

  React.useEffect(() => {
    setLiveAvatar(null);
    setLiveCover(null);
    setAvatarError(false);
  }, [portalRole, activeBand?.id]);

  React.useEffect(() => {
    const cardRole = (
      portalRole && !['industry_pro', ''].includes(portalRole.toLowerCase())
        ? portalRole
        : userProfile?.active_workspace || portalRole || ''
    ).toLowerCase();
    const isCardBand = cardRole === 'band';
    const isCardLabel = cardRole === 'label';
    const isCardPromoter = cardRole === 'promoter';
    const isCardCreative = cardRole === 'creative';
    const isCardPersonal = !isCardBand && !isCardLabel && !isCardPromoter && !isCardCreative;

    const matchesWorkspaceEvent = (detail: any, url: string): boolean => {
      const eventRole = String(
        detail?.role || detail?.authorRole || detail?.workspaceType || detail?.workspace_type || ''
      ).toLowerCase().trim();
      const urlLower = url.toLowerCase();
      const isEventBand = Boolean(
        detail?.isBand ||
        detail?.bandId ||
        detail?.band_id ||
        eventRole === 'band' ||
        eventRole.includes('band') ||
        eventRole.includes('artist') ||
        urlLower.includes('band-logo') ||
        urlLower.includes('band_logo') ||
        urlLower.includes('band-cover')
      );
      const isEventLabel = !isEventBand && Boolean(
        detail?.isLabel || eventRole === 'label' || eventRole.includes('label') || urlLower.includes('label-avatar') || urlLower.includes('label-logo') || urlLower.includes('label-banner')
      );
      const isEventPromoter = !isEventBand && !isEventLabel && Boolean(
        detail?.isPromoter || eventRole === 'promoter' || eventRole.includes('promoter') || eventRole.includes('venue') || urlLower.includes('promoter-avatar') || urlLower.includes('promoter-logo') || urlLower.includes('promoter-banner')
      );
      const isEventCreative = !isEventBand && !isEventLabel && !isEventPromoter && Boolean(
        detail?.isCreative || eventRole === 'creative' || eventRole.includes('creative') || urlLower.includes('creative-avatar') || urlLower.includes('creative-logo') || urlLower.includes('creative-banner')
      );
      const isEventPersonal = !isEventBand && !isEventLabel && !isEventPromoter && !isEventCreative;

      if (isCardBand) {
        if (!isEventBand) return false;
        const eventBandId = String(detail?.bandId || detail?.band_id || '').trim();
        if (eventBandId && activeBand?.id && eventBandId !== String(activeBand.id)) return false;
        return true;
      }
      if (isCardLabel) return isEventLabel;
      if (isCardPromoter) return isEventPromoter;
      if (isCardCreative) return isEventCreative;
      if (isCardPersonal) {
        if (!isEventPersonal) return false;
        if (detail?.id && userProfile?.id && String(detail.id) !== String(userProfile.id)) return false;
        return true;
      }
      return false;
    };

    const handleAvatarUpdated = (e: any) => {
      const detail = e?.detail || {};
      const newUrl = detail.avatarUrl || detail.avatar_url || detail.logo_url || detail.avatar;
      if (newUrl && typeof newUrl === 'string' && matchesWorkspaceEvent(detail, newUrl)) {
        setLiveAvatar(newUrl);
        setAvatarError(false);
      }
    };
    const handleCoverUpdated = (e: any) => {
      const detail = e?.detail || {};
      const newUrl = detail.coverUrl || detail.cover_url || detail.banner_url || detail.bannerUrl;
      if (newUrl && typeof newUrl === 'string' && matchesWorkspaceEvent(detail, newUrl)) {
        setLiveCover(newUrl);
      }
    };
    const handleChecklistUpdated = () => {
      setPioneerUnlocked(hasScenePioneerBadge(userProfile));
    };

    handleChecklistUpdated();
    window.addEventListener('nexus_avatar_updated', handleAvatarUpdated);
    window.addEventListener('nexus_cover_updated', handleCoverUpdated);
    window.addEventListener(ONBOARDING_STATE_CHANGED_EVENT, handleChecklistUpdated);

    return () => {
      window.removeEventListener('nexus_avatar_updated', handleAvatarUpdated);
      window.removeEventListener('nexus_cover_updated', handleCoverUpdated);
      window.removeEventListener(ONBOARDING_STATE_CHANGED_EVENT, handleChecklistUpdated);
    };
  }, [userProfile, portalRole, activeBand?.id]);

  const baseAvatar = resolveEffectiveAvatar(portalRole, activeBand, userProfile, profileAvatarUrl);
  const baseCover = resolveEffectiveCover(portalRole, activeBand, userProfile, profileCoverUrl);

  const effectiveAvatar = liveAvatar || baseAvatar;
  const effectiveCover = liveCover || baseCover;
  const effectiveRole = (
    portalRole && !['industry_pro', ''].includes(portalRole.toLowerCase())
      ? portalRole
      : userProfile?.active_workspace || portalRole || ''
  ).toLowerCase();
  const isLabel = effectiveRole === 'label';
  const isBand = effectiveRole === 'band';
  const isPromoter = effectiveRole === 'promoter';
  const isCreative = effectiveRole === 'creative';

  const effectiveName = portalRole === 'band'
    ? resolveBandName(activeBand, userProfile)
    : portalRole === 'creative'
    ? resolveCreativeName(userProfile)
    : portalRole === 'promoter'
    ? resolvePromoterName(userProfile)
    : isLabel
    ? (userProfile?.label_company_name || (userProfile as any)?.label_name || profileFullLegalName || userProfile?.full_name || userProfile?.name || 'Record Label')
    : (profileFullLegalName || userProfile?.full_name || userProfile?.name || 'User');

  const resolvedPersonalHandle =
    profileHandle ||
    userProfile?.console_handle ||
    userProfile?.handle ||
    userProfile?.username ||
    'user';

  const effectiveHandle = portalRole === 'band'
    ? resolveBandHandle(activeBand, userProfile)
    : portalRole === 'creative'
    ? resolveCreativeHandle(userProfile)
    : portalRole === 'promoter'
    ? resolvePromoterHandle(userProfile)
    : isLabel
    ? (userProfile?.label_url_slug || (userProfile as any)?.label_handle || resolvedPersonalHandle)
    : resolvedPersonalHandle;

  React.useEffect(() => {
    setAvatarError(false);
  }, [effectiveAvatar]);

  const handleOpenPublicProfile = () => {
    if (typeof window === 'undefined') return;

    if (portalRole === 'band') {
      const bandObj = activeBand as any;
      const resolvedBandId = bandObj?.id || (!bandObj?.name ? userProfile?.band_id : null) || null;
      const bandName = resolveBandName(activeBand, userProfile);
      const bandHandle = resolveBandHandle(activeBand, userProfile);
      const normalizedHandle = bandHandle.startsWith('@') ? bandHandle : `@${bandHandle}`;
      const rawSlug = bandObj?.custom_slug || bandObj?.slug || normalizedHandle.replace(/^@/, '');
      const bandLogo = resolveBandLogo(activeBand, userProfile);
      const bandCover = resolveBandCover(activeBand, userProfile);
      const bandBio = resolveBandBio(activeBand, userProfile);
      const bandLocation = resolveBandLocation(activeBand, userProfile);

      window.dispatchEvent(
        new CustomEvent('openPublicProfile', {
          detail: {
            id: resolvedBandId || 'band:active',
            band_id: resolvedBandId || undefined,
            raw_id: resolvedBandId || undefined,
            name: bandName,
            band_name: bandName,
            bandName: bandName,
            legalName: bandName,
            custom_slug: rawSlug || undefined,
            slug: rawSlug || undefined,
            handle: normalizedHandle,
            console_handle: normalizedHandle,
            username: normalizedHandle,
            avatar: bandLogo,
            avatar_url: bandLogo,
            logo: bandLogo,
            logo_url: bandLogo,
            banner: bandCover,
            banner_url: bandCover,
            cover: bandCover,
            cover_url: bandCover,
            location: bandLocation,
            homebase: bandObj?.homebase || bandLocation,
            city: bandObj?.city,
            state_province: bandObj?.state_province,
            country: bandObj?.country,
            genre: bandObj?.genre,
            genres: bandObj?.genres,
            micro_genres: bandObj?.micro_genres,
            genre_tags: bandObj?.genre_tags,
            founded_year: bandObj?.founded_year,
            record_label: bandObj?.record_label,
            lineup: bandObj?.lineup || bandObj?.members || [],
            verification_status: bandObj?.verification_status,
            is_verified: bandObj?.is_verified,
            role: 'Band / Artist',
            account_type: 'band',
            type: 'band',
            portalRole: 'band',
            isPersonal: false,
            isBandProfile: true,
            isYou: true,
            badges: ['⚡ Band Core', '🎵 Metal'],
            customBadges: ['⚡ Band Core', '🎵 Metal'],
            bio: bandBio,
            band_bio: bandBio,
          },
        })
      );
      return;
    }

    if (portalRole === 'promoter') {
      const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
      const pm = (userProfile as any)?.promoter_metadata || {};
      const promoterAgencyName =
        pm.brand_name ||
        pm.agency_name ||
        (userProfile as any)?.promoter_agency ||
        (isOwnerMiguel
          ? 'Nexus Live Productions'
          : userProfile?.name
          ? `${userProfile.name} Productions`
          : 'Promoter Operations');
      const promoterLogo = resolvePromoterLogo(userProfile);
      const promoterCover =
        (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_cover') : null) ||
        pm.banner_url ||
        pm.cover_url ||
        (userProfile as any)?.promoter_cover_image ||
        (isOwnerMiguel
          ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635'
          : userProfile?.promoter_cover_image || '');
      const promoterBio =
        pm.bio ||
        (userProfile as any)?.promoter_bio ||
        (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_bio') : null) ||
        (isOwnerMiguel
          ? 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.'
          : 'Independent live event promoter.');
      const rawHandle =
        (userProfile as any)?.promoter_handle ||
        (promoterAgencyName
          ? `@${promoterAgencyName.replace(/\s+/g, '')}`
          : isOwnerMiguel
          ? '@NexusLive'
          : '@promoter');
      const promoterEntityId =
        (userProfile as any)?.promoter_id ||
        (userProfile as any)?.registered_promoter_id ||
        pm?.promoter_id ||
        pm?.id ||
        undefined;
      const resolvedHandle = rawHandle.startsWith('@')
        ? rawHandle
        : `@${resolvePromoterHandle(userProfile) || rawHandle}`;

      window.dispatchEvent(
        new CustomEvent('openPublicProfile', {
          detail: {
            id:
              promoterEntityId ||
              userProfile?.id ||
              (isOwnerMiguel ? '5403162d-1947-43aa-b5f6-38a1bd2a1b80' : 'promoter_profile'),
            promoter_id: promoterEntityId,
            user_id: userProfile?.id || (isOwnerMiguel ? '5403162d-1947-43aa-b5f6-38a1bd2a1b80' : 'promoter_profile'),
            email: userProfile?.email || '',
            name: promoterAgencyName,
            agency_name: promoterAgencyName,
            brand_name: promoterAgencyName,
            legalName: promoterAgencyName,
            handle: resolvedHandle,
            console_handle: resolvedHandle,
            username: resolvedHandle,
            avatar: promoterLogo,
            avatar_url: promoterLogo,
            logo: promoterLogo,
            logo_url: promoterLogo,
            promoter_logo: promoterLogo,
            banner: promoterCover,
            banner_url: promoterCover,
            cover: promoterCover,
            cover_url: promoterCover,
            promoter_cover_image: promoterCover,
            location: resolvePromoterLocation(userProfile),
            role: 'Promoter',
            account_type: 'promoter',
            type: 'promoter',
            portalRole: 'promoter',
            workspace_type: 'promoter',
            isPersonal: false,
            isPromoterProfile: true,
            is_promoter: true,
            isBandProfile: false,
            isYou: true,
            bio: promoterBio,
            promoter_metadata: pm,
          },
        })
      );
      return;
    }

    if (portalRole === 'creative') {
      const cMeta = (userProfile as any)?.creative_metadata || {};
      const resolvedCreativeId =
        (userProfile as any)?.creative_id ||
        (userProfile as any)?.registered_creative_id ||
        cMeta?.id ||
        cMeta?.creative_id ||
        null;
      const creativeName = resolveCreativeName(userProfile);
      const creativeAvatar = resolveCreativeLogo(userProfile);
      const creativeBanner = resolveCreativeCover(userProfile);
      const explicitCreativeBio =
        (typeof cMeta?.bio === 'string' && cMeta.bio.trim()) ||
        (typeof (userProfile as any)?.creative_bio === 'string' && (userProfile as any).creative_bio.trim()) ||
        '';
      const creativeHandle = resolveCreativeHandle(userProfile);
      const normalizedHandle = creativeHandle.startsWith('@') ? creativeHandle : `@${creativeHandle}`;
      const creativeLoc = resolveCreativeLocation(userProfile);

      window.dispatchEvent(
        new CustomEvent('openPublicProfile', {
          detail: {
            id: resolvedCreativeId || userProfile?.id || 'creative:profile',
            creative_id: resolvedCreativeId,
            user_id: userProfile?.id || null,
            name: creativeName,
            legalName: userProfile?.full_name || userProfile?.name,
            business_name: creativeName,
            handle: normalizedHandle,
            console_handle: normalizedHandle,
            username: normalizedHandle,
            avatar: creativeAvatar,
            avatar_url: creativeAvatar,
            banner: creativeBanner,
            banner_url: creativeBanner,
            cover_url: creativeBanner,
            location: creativeLoc || userProfile?.location || '',
            role: 'Creative',
            account_type: 'creative',
            type: 'creative',
            isPersonal: false,
            isCreativeProfile: true,
            isBandProfile: false,
            isYou: true,
            badges: ['🛠️ Creative Pro', '🎨 Designer'],
            customBadges: ['🛠️ Creative Pro', '🎨 Designer'],
            bio: explicitCreativeBio,
            creative_bio: explicitCreativeBio,
            followersCount: 0,
            followingCount: 0,
            creative_metadata: cMeta,
          },
        })
      );
      return;
    }

    if (portalRole === 'label') {
      const lm = (userProfile as any)?.label_metadata || {};
      const labelName =
        (userProfile as any)?.label_company_name ||
        (userProfile as any)?.label_name ||
        lm?.label_company_name ||
        lm?.label_name ||
        'Record Label';
      const labelAvatar = resolveLabelLogo(userProfile) || '';
      const labelBanner = resolveLabelCover(userProfile) || null;
      const labelBio =
        (userProfile as any)?.label_bio ||
        lm?.bio ||
        `Official record label headquarters for ${labelName}.`;
      const rawSlug =
        (userProfile as any)?.label_url_slug ||
        (userProfile as any)?.label_handle ||
        lm?.label_url_slug ||
        lm?.handle ||
        labelName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
        'record-label';
      const labelSlug = String(rawSlug).replace(/^@+/, '').trim();
      const labelHandle = `@${labelSlug}`;
      const labelHq = (userProfile as any)?.label_headquarters || lm?.headquarters || 'USA / Global';
      const labelId = (userProfile as any)?.label_id || lm?.label_id || lm?.id || undefined;

      window.dispatchEvent(
        new CustomEvent('openPublicProfile', {
          detail: {
            id: labelId || userProfile?.id || `label:${labelSlug}`,
            label_id: labelId,
            owner_user_id: userProfile?.id,
            name: labelName,
            label_company_name: labelName,
            label_name: labelName,
            slug: labelSlug,
            label_url_slug: labelSlug,
            handle: labelHandle,
            console_handle: labelHandle,
            username: labelHandle,
            avatar: labelAvatar,
            avatar_url: labelAvatar,
            logo_url: labelAvatar,
            label_avatar: labelAvatar,
            banner: labelBanner,
            banner_url: labelBanner,
            cover_url: labelBanner,
            label_banner: labelBanner,
            location: labelHq,
            headquarters: labelHq,
            founded_year: (userProfile as any)?.label_founded_year || lm?.founded_year,
            genres: (userProfile as any)?.label_genres || lm?.genres || [],
            role: 'Record Label',
            account_type: 'label',
            type: 'label',
            portalRole: 'label',
            workspace_type: 'label',
            isPersonal: false,
            isLabelProfile: true,
            isBandProfile: false,
            isYou: true,
            badges: ['💿 Record Label'],
            customBadges: ['💿 Record Label'],
            bio: labelBio,
            label_metadata: lm,
          },
        })
      );
      return;
    }

    const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
    const rawPersonalHandle =
      userProfile?.console_handle ||
      userProfile?.handle ||
      userProfile?.username ||
      userProfile?.screen_name ||
      profileHandle ||
      (userProfile?.name && !userProfile.name.toLowerCase().includes('miguel')
        ? userProfile.name.replace(/\s+/g, '_').toLowerCase()
        : userProfile?.email
        ? userProfile.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '')
        : isOwnerMiguel
        ? 'bdmCEO'
        : 'member');
    const personalHandle =
      rawPersonalHandle &&
      (!rawPersonalHandle.toLowerCase().includes('virulent') || isOwnerMiguel) &&
      (!rawPersonalHandle.toLowerCase().includes('bdmceo') || isOwnerMiguel) &&
      rawPersonalHandle !== '@user' &&
      rawPersonalHandle !== 'user'
        ? rawPersonalHandle.startsWith('@')
          ? rawPersonalHandle
          : `@${rawPersonalHandle}`
        : isOwnerMiguel
        ? '@bdmCEO'
        : userProfile?.name
        ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}`
        : userProfile?.email
        ? `@${userProfile.email.split('@')[0]}`
        : '@member';

    const rawPersonalBannerCandidates = [
      userProfile?.profile_cover,
      userProfile?.user_banner,
      userProfile?.banner_url,
      userProfile?.banner,
      userProfile?.cover_url,
      profileCoverUrl,
      typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_banner') || localStorage.getItem('nexus_banner')) : null,
    ];
    const cleanPersonalBanner =
      rawPersonalBannerCandidates.find(
        (cand) =>
          typeof cand === 'string' &&
          cand.trim() &&
          !isFallbackPersonalCover(cand) &&
          !isPromoterCoverUrl(cand, userProfile) &&
          !isCreativeCoverUrl(cand, userProfile) &&
          !isLabelCoverUrl(cand, userProfile)
      ) || null;

    const computedPersonalLoc = formatLocationDisplay(userProfile);
    const resolvedPersonalLocation =
      computedPersonalLoc && computedPersonalLoc !== 'Global'
        ? computedPersonalLoc
        : (profileLocation && profileLocation !== 'USA / Global' && profileLocation !== 'Global'
            ? profileLocation
            : (userProfile?.location || 'USA / Global'));

    const authenticName =
      profileFullLegalName ||
      userProfile?.full_name ||
      userProfile?.name ||
      (isOwnerMiguel ? 'Miguel Goregrinder Medina' : userProfile?.email ? userProfile.email.split('@')[0] : 'Member');

    window.dispatchEvent(
      new CustomEvent('openPublicProfile', {
        detail: {
          id: userProfile?.id || null,
          email: userProfile?.email,
          created_at: userProfile?.created_at,
          name: authenticName,
          full_name: authenticName,
          legalName: authenticName,
          handle: personalHandle,
          console_handle: personalHandle,
          username: personalHandle,
          avatar: effectiveAvatar || userProfile?.avatar_url || null,
          avatar_url: effectiveAvatar || userProfile?.avatar_url || null,
          banner: cleanPersonalBanner,
          banner_url: cleanPersonalBanner,
          cover_url: cleanPersonalBanner,
          city: userProfile?.city,
          state_province: userProfile?.state_province,
          country: userProfile?.country,
          homebase: userProfile?.homebase,
          location: resolvedPersonalLocation,
          genres: userProfile?.genres || userProfile?.genre_tags,
          genre_tags: userProfile?.genre_tags || userProfile?.genres,
          fan_genres: userProfile?.fan_genres,
          top_song_title: userProfile?.top_song_title || userProfile?.favoriteSong,
          top_song_artist: userProfile?.top_song_artist,
          top_song_url: userProfile?.top_song_url,
          favoriteSong: userProfile?.favoriteSong || userProfile?.top_song_title,
          featured_youtube_url: userProfile?.featured_youtube_url,
          birthday_month: userProfile?.birthday_month ?? null,
          birthday_day: userProfile?.birthday_day ?? null,
          show_birthday_shoutout: userProfile?.show_birthday_shoutout,
          update_ticker: userProfile?.update_ticker || userProfile?.rosterTicker,
          registered_workspaces: userProfile?.registered_workspaces,
          allowed_workspaces: userProfile?.allowed_workspaces,
          band_id: userProfile?.band_id,
          band_name: userProfile?.band_name,
          promoter_id: userProfile?.promoter_id,
          creative_id: userProfile?.creative_id,
          label_id: userProfile?.label_id,
          is_pro: userProfile?.is_pro,
          role: userProfile?.account_type === 'fan_only' ? 'Fan Listener' : 'Industry Pro',
          account_type: userProfile?.account_type || 'industry_pro',
          type: 'user',
          isPersonal: true,
          isBandProfile: false,
          isYou: true,
          badges: (() => {
            const base = userProfile?.badges || (userProfile?.account_type === 'fan_only' ? ['🤘 Fan'] : ['💼 Industry Pro']);
            if (pioneerUnlocked && !base.some((b: string) => String(b).toLowerCase().includes('scene pioneer'))) {
              return [...base, `🏆 ${SCENE_PIONEER_BADGE_LABEL}`];
            }
            return base;
          })(),
          customBadges: (() => {
            const base = userProfile?.customBadges || userProfile?.badges || [];
            if (pioneerUnlocked && !base.some((b: string) => String(b).toLowerCase().includes('scene pioneer'))) {
              return [...base, `🏆 ${SCENE_PIONEER_BADGE_LABEL}`];
            }
            return base;
          })(),
          bio: profileBlurb || userProfile?.bio || userProfile?.blurb || 'User profile on the Nexus network.',
        },
      })
    );
  };

  if (activeTab !== 'feed') return null;

  const cleanHandle = (effectiveHandle || 'user').replace(/^@+/, '');
  const isProRole = ['band', 'creative', 'promoter', 'label'].includes(portalRole) || isEmbedded;
  const isFanRole = portalRole === 'fan_only' || portalRole === 'fan';
  const primaryName = isProRole ? (effectiveName || cleanHandle) : (effectiveName || `@${cleanHandle}`);
  const secondaryText = isProRole
    ? `@${cleanHandle} • ${portalRole.toUpperCase()} PRO`
    : isFanRole
    ? `@${cleanHandle} • FAN LISTENER`
    : `@${cleanHandle} • INDUSTRY PRO`;

  return (
    <div className="px-4 sm:px-0 pb-3 pt-1 flex justify-center shrink-0">
      <div
        role="button"
        tabIndex={0}
        onClick={handleOpenPublicProfile}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpenPublicProfile();
          }
        }}
        className={`w-full max-w-[344px] sm:max-w-2xl h-[80px] sm:h-[84px] bg-[#090a0f] border ${
          isLabel
            ? 'border-orange-500/50 hover:border-amber-400/80 shadow-[0_0_24px_rgba(249,115,22,0.28),0_0_16px_rgba(245,158,11,0.16)]'
            : isPromoter
            ? 'border-amber-500/55 hover:border-yellow-400/85 shadow-[0_0_22px_rgba(245,158,11,0.26),0_0_14px_rgba(234,179,8,0.16)]'
            : isBand
            ? 'border-[#39ff14]/70 hover:border-[#39ff14] shadow-[0_0_24px_rgba(57,255,20,0.3),0_0_14px_rgba(16,185,129,0.2)]'
            : isCreative
            ? 'border-pink-500/60 hover:border-fuchsia-400/85 shadow-[0_0_24px_rgba(236,72,153,0.3),0_0_16px_rgba(217,70,239,0.2)]'
            : 'border-violet-500/45 hover:border-teal-400/75 shadow-[0_0_24px_rgba(109,40,217,0.32),0_0_16px_rgba(20,184,166,0.18)]'
        } rounded-2xl overflow-hidden ${isBand || isPromoter || isCreative ? '' : currentTheme?.hoverBorderClass || ''} relative group cursor-pointer transition-all duration-300`}
      >
        {/* Subtle darkened banner background texture */}
        <div className="absolute inset-0 w-full h-full z-0 overflow-hidden pointer-events-none">
          {effectiveCover ? (
            <img
              src={effectiveCover}
              className="w-full h-full object-cover opacity-35 group-hover:opacity-45 group-hover:scale-105 transition-all duration-500"
              alt=""
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className={`w-full h-full bg-gradient-to-r ${
              isLabel
                ? 'from-orange-950/50 via-[#0c0805] to-amber-950/40'
                : isPromoter
                ? 'from-amber-950/45 via-[#090a0f] to-yellow-950/35'
                : isBand
                ? 'from-[#39ff14]/15 via-[#060b07] to-emerald-950/45'
                : isCreative
                ? 'from-pink-950/55 via-[#090a0f] to-fuchsia-950/45'
                : 'from-violet-950/55 via-[#090812] to-teal-950/45'
            }`} />
          )}
          <div className={`absolute inset-0 bg-gradient-to-r ${
            isLabel
              ? 'from-[#080604]/92 via-[#090705]/75 to-[#0b0804]/92'
              : isPromoter
              ? 'from-[#090a0f]/92 via-[#0b0a08]/76 to-[#090a0f]/92'
              : isBand
              ? 'from-[#040905]/92 via-[#060c07]/75 to-[#040b06]/92'
              : isCreative
              ? 'from-[#090a0f]/92 via-[#120810]/76 to-[#090a0f]/92'
              : 'from-[#05050a]/92 via-[#070710]/75 to-[#050b10]/92'
          }`} />
          <div className={`absolute inset-0 ${
            isLabel
              ? 'bg-[radial-gradient(ellipse_at_left,rgba(249,115,22,0.18),transparent_55%),radial-gradient(ellipse_at_right,rgba(245,158,11,0.14),transparent_55%)]'
              : isPromoter
              ? 'bg-[radial-gradient(ellipse_at_left,rgba(245,158,11,0.18),transparent_55%),radial-gradient(ellipse_at_right,rgba(234,179,8,0.14),transparent_55%)]'
              : isBand
              ? 'bg-[radial-gradient(ellipse_at_left,rgba(57,255,20,0.18),transparent_55%),radial-gradient(ellipse_at_right,rgba(16,185,129,0.14),transparent_55%)]'
              : isCreative
              ? 'bg-[radial-gradient(ellipse_at_left,rgba(236,72,153,0.22),transparent_55%),radial-gradient(ellipse_at_right,rgba(217,70,239,0.16),transparent_55%)]'
              : 'bg-[radial-gradient(ellipse_at_left,rgba(139,92,246,0.18),transparent_55%),radial-gradient(ellipse_at_right,rgba(20,184,166,0.16),transparent_55%)]'
          }`} />
        </div>

        {/* Compact Horizontal Command Bar Contents */}
        <div className="relative z-10 h-full px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Glowing Avatar + Display Name + @handle • Role */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 text-left">
            <div
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-zinc-950 overflow-hidden flex items-center justify-center font-black ${currentTheme?.textClass || 'text-violet-400'} text-sm sm:text-base shrink-0 transition-transform duration-300 group-hover:scale-105 ${getRoleBorderAndGlowClass(
                userProfile?.active_workspace === 'band' ? 'band' : portalRole || userProfile?.active_workspace,
                userProfile
              )}`}
            >
              {effectiveAvatar && !avatarError ? (
                <img
                  src={effectiveAvatar}
                  className="w-full h-full object-cover"
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                />
              ) : (
                (() => {
                  const cleanName = (
                    effectiveName && effectiveName !== 'User'
                      ? effectiveName
                      : userProfile?.full_name || userProfile?.name || 'User'
                  )
                    .replace(/^@+/, '')
                    .trim();
                  const parts = cleanName.split(/\s+/).filter(Boolean);
                  if (parts.length >= 2) {
                    return (parts[0][0] + parts[1][0]).toUpperCase();
                  }
                  return cleanName.slice(0, 2).toUpperCase() || 'U';
                })()
              )}
            </div>

            <div className="min-w-0 flex-1">
              <HeaderMarqueeText className="min-w-0">
                <h3 className="text-sm sm:text-[15px] font-black text-white font-display tracking-tight leading-tight flex items-center gap-1.5 flex-wrap">
                  <span>{primaryName}</span>
                  <BirthdayShoutoutBadge
                    profile={userProfile}
                    currentUserProfile={userProfile}
                    isOwnProfile={true}
                    compact={true}
                  />
                </h3>
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isPromoter
                      ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.75)]'
                      : isCreative
                      ? 'bg-pink-400 shadow-[0_0_6px_rgba(236,72,153,0.85)]'
                      : isProRole && currentTheme?.textClass
                      ? currentTheme.textClass.replace('text-', 'bg-')
                      : 'bg-teal-400'
                  } animate-pulse`}
                />
              </HeaderMarqueeText>
              <p className="text-[9.5px] sm:text-[10.5px] text-zinc-300/90 font-mono tracking-normal sm:tracking-wide uppercase truncate leading-tight mt-0.5 flex items-center gap-1">
                <span className="truncate">{secondaryText}</span>
                {pioneerUnlocked && (
                  <span
                    data-testid="scene-pioneer-badge"
                    className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/40 shrink-0"
                  >
                    🏆 {SCENE_PIONEER_BADGE_LABEL}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Right: Direct Public Profile CTA Pill */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenPublicProfile();
            }}
            className={`shrink-0 inline-flex items-center justify-center rounded-full px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[10.5px] sm:text-xs font-bold tracking-wide text-white bg-zinc-950/90 ${
              isLabel
                ? 'hover:bg-orange-950/85 border border-orange-500/60 hover:border-amber-400 shadow-[0_0_14px_rgba(249,115,22,0.28),0_0_12px_rgba(245,158,11,0.18)]'
                : isPromoter
                ? 'hover:bg-amber-950/85 border border-amber-500/60 hover:border-yellow-400 text-amber-100 shadow-[0_0_14px_rgba(245,158,11,0.28),0_0_10px_rgba(234,179,8,0.18)]'
                : isBand
                ? 'hover:bg-emerald-950/85 border border-[#39ff14]/70 hover:border-[#39ff14] shadow-[0_0_14px_rgba(57,255,20,0.28),0_0_10px_rgba(16,185,129,0.18)]'
                : isCreative
                ? 'hover:bg-pink-950/85 border border-pink-500/65 hover:border-fuchsia-400 text-pink-50 shadow-[0_0_14px_rgba(236,72,153,0.3),0_0_12px_rgba(217,70,239,0.22)]'
                : 'hover:bg-violet-950/90 border border-teal-400/55 hover:border-teal-300 shadow-[0_0_14px_rgba(20,184,166,0.22),0_0_14px_rgba(139,92,246,0.25)]'
            } transition-all duration-200 active:scale-95 cursor-pointer whitespace-nowrap`}
          >
            <span>View Profile</span>
          </button>
        </div>

        {/* Bottom Role Accent Hairline */}
        <div
          className={`absolute bottom-0 left-0 w-full h-[2px] bg-gradient-to-r ${
            isBand
              ? 'from-[#39ff14]/90 via-emerald-400/85 to-[#39ff14]/90'
              : isPromoter
              ? 'from-amber-500/90 via-yellow-400/90 to-amber-500/90'
              : isCreative
              ? 'from-pink-500/95 via-fuchsia-500/90 to-pink-500/95'
              : currentTheme?.stripClass && portalRole && !['industry_pro', ''].includes(portalRole)
              ? currentTheme.stripClass
              : 'from-violet-600/85 via-teal-400/80 to-purple-600/85'
          } pointer-events-none`}
        />
      </div>
    </div>
  );
};

export default ProfileCommandBar;
