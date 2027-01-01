import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Heart,
  User,
  Disc3,
  Search,
  X,
  Volume2,
  VolumeX,
  Radio,
  BadgeCheck,
  Music2,
  ShoppingBag,
  ExternalLink,
  AlertTriangle,
  RefreshCw,
  Share2,
  ChevronDown,
  Check,
} from 'lucide-react';
import { formatRadioTime, type RoleAccentTheme } from './useSceneRadioPlayer';
import {
  formatCurrencyPrice,
  getTrackFormatOptions,
  isFormatInStock,
  resolveNexusPurchaseAction,
  stripLeadingArtistPrefix,
  type NexusRadioPurchasableFormat,
  type NexusRadioTrack,
} from './nexusRadioTypes';
import {
  NEXUS_RADIO_SCENE_GENRE_ALL,
  buildNexusRadioSceneGenreOptions,
  filterNexusRadioTracksBySceneOrGenre,
} from '../../../utils/sceneCategories';

export interface NexusRadioBandOption {
  bandName: string;
  bandId: string;
  count: number;
}

export interface NexusRadioPanelProps {
  theme: RoleAccentTheme;
  tracks: NexusRadioTrack[];
  isLoadingCatalog?: boolean;
  currentIndex: number;
  currentTrack: NexusRadioTrack | null;
  isPlaying: boolean;
  isShuffle: boolean;
  searchQuery: string;
  availableBands?: NexusRadioBandOption[];
  selectedBandFilter?: string;
  selectedSceneGenreFilter?: string;
  currentTime: number;
  duration: number;
  radioVolume: number;
  isLiked: boolean;
  likeCount: number;
  playCount: number;
  playbackError?: string | null;
  usingOfflineFallback?: boolean;
  onSearchChange: (val: string) => void;
  onSelectBandFilter?: (bandName: string) => void;
  onSelectSceneGenreFilter?: (sceneOrGenre: string) => void;
  onPlayBand?: (bandName: string) => void;
  onSelectTrack: (track: NexusRadioTrack) => void;
  onTogglePlayPause: () => void;
  onRetryPlayback?: () => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onToggleShuffle: () => void;
  onSeekStart: () => void;
  onSeekEnd: () => void;
  onSeek: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onViewBand: (track?: NexusRadioTrack | null) => void;
  onGoToRelease: (track?: NexusRadioTrack | null) => void;
  onBuyTrack?: (
    track?: NexusRadioTrack | null,
    selectedFormat?: NexusRadioPurchasableFormat | null
  ) => void;
  onShareTrack?: (track?: NexusRadioTrack | null) => void;
}

const VinylArtworkFallback: React.FC<{ size?: 'lg' | 'sm'; isSpinning?: boolean }> = ({
  size = 'lg',
  isSpinning = false,
}) => {
  const isLarge = size === 'lg';
  return (
    <div
      className="w-full h-full relative flex items-center justify-center bg-[#0d0d11]"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 80 80"
        className={`${isLarge ? 'w-14 h-14' : 'w-5 h-5'} text-purple-400/80 ${
          isSpinning ? 'animate-[spin_9s_linear_infinite]' : ''
        }`}
        fill="none"
      >
        <circle cx="40" cy="40" r="35" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.5" />
        <circle cx="40" cy="40" r="27" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
        <circle cx="40" cy="40" r="19" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
        <circle cx="40" cy="40" r="11" fill="#a855f7" fillOpacity="0.22" stroke="#c084fc" strokeWidth="1.5" />
        <circle cx="40" cy="40" r="3" fill="#090a0f" />
      </svg>
    </div>
  );
};

interface QueueTrackArtworkProps {
  artworkUrl: string;
  alt: string;
  isActive: boolean;
  isPlaying: boolean;
}

const QueueTrackArtwork: React.FC<QueueTrackArtworkProps> = ({
  artworkUrl,
  alt,
  isActive,
  isPlaying,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [artworkUrl]);

  if (!artworkUrl || failed) {
    return <VinylArtworkFallback size="sm" isSpinning={isActive && isPlaying} />;
  }

  return (
    <img
      src={artworkUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
};

export const NexusRadioPanel: React.FC<NexusRadioPanelProps> = ({
  theme,
  tracks,
  isLoadingCatalog = false,
  currentIndex,
  currentTrack,
  isPlaying,
  isShuffle,
  searchQuery,
  availableBands,
  selectedBandFilter,
  selectedSceneGenreFilter,
  currentTime,
  duration,
  radioVolume,
  isLiked,
  likeCount,
  playCount,
  playbackError = null,
  onSearchChange,
  onSelectBandFilter,
  onSelectSceneGenreFilter,
  onPlayBand,
  onSelectTrack,
  onTogglePlayPause,
  onRetryPlayback,
  onNextTrack,
  onPrevTrack,
  onToggleShuffle,
  onSeekStart,
  onSeekEnd,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleLike,
  onViewBand,
  onGoToRelease,
  onBuyTrack,
  onShareTrack,
}) => {
  const [heroArtFailed, setHeroArtFailed] = useState(false);
  const [localBandFilter, setLocalBandFilter] = useState<string>('all');
  const [localSceneGenreFilter, setLocalSceneGenreFilter] = useState<string>(
    NEXUS_RADIO_SCENE_GENRE_ALL
  );
  const [isFormatPickerOpen, setIsFormatPickerOpen] = useState<boolean>(false);
  const [selectedFormatKey, setSelectedFormatKey] = useState<string>('');

  const effectiveBandFilter =
    selectedBandFilter !== undefined ? selectedBandFilter : localBandFilter;
  const effectiveSceneGenreFilter =
    selectedSceneGenreFilter !== undefined
      ? selectedSceneGenreFilter
      : localSceneGenreFilter;

  const handleBandFilterChange = (nextBand: string) => {
    if (onSelectBandFilter) {
      onSelectBandFilter(nextBand);
    } else {
      setLocalBandFilter(nextBand);
    }
  };

  const handleSceneGenreFilterChange = (nextFilter: string) => {
    if (onSelectSceneGenreFilter) {
      onSelectSceneGenreFilter(nextFilter);
    } else {
      setLocalSceneGenreFilter(nextFilter);
    }
  };

  useEffect(() => {
    setHeroArtFailed(false);
    setIsFormatPickerOpen(false);
    setSelectedFormatKey('');
  }, [currentTrack?.id, currentTrack?.artworkUrl]);

  const effectiveAvailableBands = useMemo<NexusRadioBandOption[]>(() => {
    if (Array.isArray(availableBands) && availableBands.length > 0) {
      return availableBands;
    }
    const map = new Map<string, NexusRadioBandOption>();
    for (const track of tracks) {
      const names = new Set<string>();
      const primaryName = String(track.bandName || '').trim();
      if (primaryName) names.add(primaryName);
      if (Array.isArray(track.splitShares)) {
        for (const s of track.splitShares) {
          const shareName = String(s?.band_name || '').trim();
          if (shareName) names.add(shareName);
        }
      }
      names.forEach((name) => {
        const key = name.toLowerCase();
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(key, {
            bandName: name,
            bandId: (name === primaryName ? track.bandId : undefined) || key,
            count: 1,
          });
        }
      });
    }
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.bandName.localeCompare(b.bandName)
    );
  }, [availableBands, tracks]);

  const sceneGenreOptions = useMemo(
    () => buildNexusRadioSceneGenreOptions(tracks),
    [tracks]
  );

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const bandTarget =
      effectiveBandFilter && effectiveBandFilter !== 'all'
        ? effectiveBandFilter.trim().toLowerCase()
        : '';
    const allowedBySceneGenre =
      effectiveSceneGenreFilter && effectiveSceneGenreFilter !== NEXUS_RADIO_SCENE_GENRE_ALL
        ? new Set(
            filterNexusRadioTracksBySceneOrGenre(tracks, effectiveSceneGenreFilter).map(
              (t) => t.id
            )
          )
        : null;

    return tracks
      .map((track, idx) => ({ track, originalIndex: idx }))
      .filter(({ track }) => {
        if (allowedBySceneGenre && !allowedBySceneGenre.has(track.id)) {
          return false;
        }
        if (bandTarget) {
          const matchesPrimary = String(track.bandName || '').trim().toLowerCase() === bandTarget;
          const matchesSplit = Array.isArray(track.splitShares)
            ? track.splitShares.some((s) => String(s?.band_name || '').trim().toLowerCase() === bandTarget)
            : false;
          if (!matchesPrimary && !matchesSplit) return false;
        }
        if (!q) return true;
        return (
          track.title.toLowerCase().includes(q) ||
          track.bandName.toLowerCase().includes(q) ||
          (track.displayArtist || '').toLowerCase().includes(q) ||
          track.releaseTitle.toLowerCase().includes(q) ||
          (track.genreKey || '').toLowerCase().includes(q)
        );
      });
  }, [tracks, searchQuery, effectiveBandFilter, effectiveSceneGenreFilter]);

  const effectiveDuration = duration > 0 ? duration : currentTrack?.durationSec || 0;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;

  const displayTitle = currentTrack
    ? stripLeadingArtistPrefix(currentTrack.title, currentTrack.bandName) || currentTrack.title
    : isLoadingCatalog
      ? 'Loading Band Masters...'
      : 'No band masters uploaded yet';

  const purchaseAction = useMemo(
    () => resolveNexusPurchaseAction(currentTrack),
    [currentTrack]
  );

  const formatOptions = useMemo(
    () => getTrackFormatOptions(currentTrack),
    [currentTrack]
  );

  const getOptionKey = (fmt: NexusRadioPurchasableFormat, idx: number) =>
    fmt.id || `${fmt.scope || 'release'}_${fmt.format}_${fmt.label || ''}_${idx}`;

  const defaultSelectedFormat = useMemo(() => {
    const firstInStock = formatOptions.find(isFormatInStock);
    return firstInStock || formatOptions[0] || null;
  }, [formatOptions]);

  const activeSelectedFormat = useMemo(() => {
    if (!formatOptions.length) return null;
    if (selectedFormatKey) {
      const matched = formatOptions.find(
        (fmt, idx) => getOptionKey(fmt, idx) === selectedFormatKey
      );
      if (matched) return matched;
    }
    return defaultSelectedFormat;
  }, [formatOptions, selectedFormatKey, defaultSelectedFormat]);

  const handleBuyCtaClick = () => {
    if (!currentTrack || purchaseAction.kind !== 'in_app_buy') return;
    if (
      formatOptions.length === 1 &&
      formatOptions[0].scope === 'track' &&
      isFormatInStock(formatOptions[0])
    ) {
      onBuyTrack?.(currentTrack, formatOptions[0]);
      return;
    }
    if (!isFormatPickerOpen && defaultSelectedFormat) {
      const defaultIdx = formatOptions.indexOf(defaultSelectedFormat);
      setSelectedFormatKey(getOptionKey(defaultSelectedFormat, defaultIdx >= 0 ? defaultIdx : 0));
    }
    setIsFormatPickerOpen((prev) => !prev);
  };

  const handleConfirmFormatAdd = () => {
    if (!currentTrack || !activeSelectedFormat || !isFormatInStock(activeSelectedFormat)) return;
    onBuyTrack?.(currentTrack, activeSelectedFormat);
    setIsFormatPickerOpen(false);
  };

  const handlePlayFilteredBand = () => {
    if (!effectiveBandFilter || effectiveBandFilter === 'all') return;
    if (onPlayBand) {
      onPlayBand(effectiveBandFilter);
    } else if (filteredTracks.length > 0) {
      onSelectTrack(filteredTracks[0].track);
    }
  };

  return (
    <div
      data-nexus-radio-panel="true"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#090a0f]"
    >
      {/* Square Artwork Stage + Track / Release Info + Actions + Native Transport */}
      <div className="px-3.5 py-3 space-y-2.5 shrink-0 border-b border-white/[0.08] bg-[#0d0d11]">
        <div className="flex items-start gap-3">
          {/* Square Album / Release Artwork Frame */}
          <div className="relative shrink-0">
            <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-[#090a0f] border border-purple-500/30 overflow-hidden shadow-lg">
              {currentTrack?.artworkUrl && !heroArtFailed ? (
                <img
                  key={currentTrack.id}
                  src={currentTrack.artworkUrl}
                  alt={`${currentTrack.releaseTitle} cover artwork`}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroArtFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <VinylArtworkFallback size="lg" isSpinning={isPlaying} />
              )}
            </div>
          </div>

          {/* Track, Band, Release Metadata & Actions */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-purple-300/90 leading-tight min-w-0">
              <Radio className="w-3 h-3 text-purple-400 shrink-0" />
              <span className="font-medium truncate">
                {currentTrack?.genreKey || 'Full Band Masters'}
              </span>
              {currentTrack?.verified && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-purple-300 shrink-0">
                    <BadgeCheck className="w-3 h-3 text-purple-400" />
                    <span>Verified</span>
                  </span>
                </>
              )}
            </div>

            <h3 className="text-sm sm:text-base font-semibold text-white truncate leading-snug mt-0.5">
              {displayTitle}
            </h3>

            <div className="flex items-center gap-1.5 text-xs text-zinc-300 mt-0.5 min-w-0">
              <span className="font-medium text-zinc-200 truncate">
                {currentTrack?.displayArtist || currentTrack?.bandName || 'Nexus Artist'}
              </span>
              {String(currentTrack?.releaseType || '').toLowerCase() === 'split' && (
                <span className="px-1.5 py-0.5 rounded bg-purple-950/70 text-purple-200 border border-purple-500/40 text-[9px] font-mono font-bold uppercase shrink-0">
                  Split
                </span>
              )}
              {currentTrack?.releaseTitle && (
                <>
                  <span aria-hidden="true" className="text-zinc-600 shrink-0">
                    ·
                  </span>
                  <span className="text-zinc-400 truncate">
                    {currentTrack.releaseTitle}
                  </span>
                </>
              )}
            </div>

            {playCount > 0 && (
              <p className="text-[10px] font-mono tabular-nums text-zinc-500 mt-0.5">
                {playCount} {playCount === 1 ? 'play' : 'plays'}
              </p>
            )}

            {/* Action Row: Band, Release, Like, Share, and contextual Buy CTA */}
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              <button
                type="button"
                disabled={!currentTrack}
                onClick={() => onViewBand(currentTrack)}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#111116] hover:bg-zinc-800 border border-white/[0.1] text-[11px] font-medium text-zinc-100 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3 h-3 text-purple-400 shrink-0" />
                <span>View Band</span>
              </button>

              <button
                type="button"
                disabled={!currentTrack}
                onClick={() => onGoToRelease(currentTrack)}
                className="min-h-[32px] px-2.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/35 text-[11px] font-medium text-purple-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Disc3 className="w-3 h-3 text-purple-400 shrink-0" />
                <span>Go to Release</span>
              </button>

              {purchaseAction.kind === 'in_app_buy' && (
                <button
                  type="button"
                  disabled={!currentTrack}
                  onClick={handleBuyCtaClick}
                  aria-expanded={formatOptions.length > 0 ? isFormatPickerOpen : undefined}
                  data-nexus-buy-cta="in_app"
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    isFormatPickerOpen
                      ? 'bg-purple-500 border-purple-300 text-white'
                      : 'bg-purple-600 hover:bg-purple-500 border-purple-400/60 text-white'
                  }`}
                >
                  <ShoppingBag className="w-3 h-3 shrink-0" />
                  <span>{purchaseAction.label}</span>
                  {purchaseAction.hasMultipleFormats && (
                    <ChevronDown
                      className={`w-3 h-3 shrink-0 transition-transform ${
                        isFormatPickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  )}
                </button>
              )}

              {purchaseAction.kind === 'bandcamp' && (
                <a
                  href={purchaseAction.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-nexus-buy-cta="bandcamp"
                  className="min-h-[32px] px-2.5 rounded-lg bg-purple-600/90 hover:bg-purple-500 border border-purple-400/50 text-[11px] font-semibold text-white flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <ShoppingBag className="w-3 h-3 shrink-0" />
                  <span>{purchaseAction.label}</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-80" />
                </a>
              )}

              <button
                type="button"
                disabled={!currentTrack}
                onClick={onToggleLike}
                aria-label={isLiked ? 'Unlike track' : 'Like track'}
                aria-pressed={isLiked}
                className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  isLiked
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    : 'bg-[#111116] border-white/[0.08] text-zinc-300 hover:text-rose-200 hover:border-rose-500/40'
                }`}
              >
                <Heart
                  className={`w-3 h-3 shrink-0 ${isLiked ? 'fill-rose-400 text-rose-400' : ''}`}
                />
                <span className="tabular-nums">{likeCount > 0 ? likeCount : 'Like'}</span>
              </button>

              {onShareTrack && (
                <button
                  type="button"
                  disabled={!currentTrack}
                  onClick={() => onShareTrack(currentTrack)}
                  aria-label="Share Nexus Radio track"
                  className="min-h-[32px] px-2.5 rounded-lg bg-[#111116] hover:bg-zinc-800 border border-white/[0.08] text-[11px] font-medium text-zinc-300 hover:text-white disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  <Share2 className="w-3 h-3 text-purple-400 shrink-0" />
                  <span>Share</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Inline Format Selector (Obsidian 2.0) */}
        {isFormatPickerOpen && currentTrack && formatOptions.length > 0 && (
          <div
            data-nexus-format-picker="true"
            className="p-2.5 rounded-xl bg-[#0a0a0d] border border-purple-500/35 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-zinc-100 truncate">
                  Select Format · {currentTrack.releaseTitle || currentTrack.title}
                </p>
                <p className="text-[10px] text-zinc-400 truncate">
                  Choose digital or physical edition before adding to cart
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormatPickerOpen(false)}
                aria-label="Close format selector"
                className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              {formatOptions.map((fmt, idx) => {
                const key = getOptionKey(fmt, idx);
                const inStock = isFormatInStock(fmt);
                const isSelected = activeSelectedFormat
                  ? formatOptions.indexOf(activeSelectedFormat) === idx
                  : false;
                const isDigital =
                  fmt.format.toLowerCase().includes('digital') ||
                  fmt.shipping_class === 'digital';
                const stockLabel = isDigital
                  ? 'Instant DL'
                  : fmt.stock === null || fmt.stock === undefined
                    ? 'Available'
                    : fmt.stock > 0
                      ? `${fmt.stock} in stock`
                      : 'Sold Out';

                return (
                  <button
                    key={key}
                    type="button"
                    disabled={!inStock}
                    onClick={() => setSelectedFormatKey(key)}
                    data-format-option={fmt.format.toLowerCase()}
                    className={`w-full px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 text-left transition-colors ${
                      !inStock
                        ? 'bg-[#111116]/60 border-white/[0.05] text-zinc-500 opacity-60 cursor-not-allowed'
                        : isSelected
                          ? 'bg-purple-500/15 border-purple-400/60 text-white cursor-pointer'
                          : 'bg-[#111116] border-white/[0.08] text-zinc-200 hover:border-purple-400/35 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected && inStock
                            ? 'border-purple-400 bg-purple-500/30 text-purple-200'
                            : 'border-zinc-600'
                        }`}
                      >
                        {isSelected && inStock && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">
                          {fmt.format}
                          {fmt.label && fmt.scope !== 'track' ? ` — ${fmt.label}` : ''}
                        </p>
                        <p
                          className={`text-[10px] leading-tight ${
                            !inStock
                              ? 'text-zinc-500'
                              : isDigital
                                ? 'text-purple-300/80'
                                : 'text-zinc-400'
                          }`}
                        >
                          {stockLabel}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                        !inStock ? 'text-zinc-500 line-through' : 'text-purple-300'
                      }`}
                    >
                      {formatCurrencyPrice(fmt.price)}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={!activeSelectedFormat || !isFormatInStock(activeSelectedFormat)}
              onClick={handleConfirmFormatAdd}
              data-nexus-confirm-add-cart="true"
              className="w-full h-9 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:bg-zinc-800 disabled:text-zinc-500 border border-purple-400/50 disabled:border-white/[0.06] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
              <span>
                {activeSelectedFormat && isFormatInStock(activeSelectedFormat)
                  ? `Add to Cart · ${formatCurrencyPrice(activeSelectedFormat.price)}`
                  : 'Sold Out'}
              </span>
            </button>
          </div>
        )}

        {/* Real Playback Error Banner (replaces silent fake timer) */}
        {playbackError && (
          <div
            role="alert"
            data-nexus-playback-error="true"
            className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="truncate font-medium">{playbackError}</span>
            </div>
            {onRetryPlayback && (
              <button
                type="button"
                onClick={onRetryPlayback}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-[11px] font-semibold text-rose-100 flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Native Audio Scrub Bar & Elapsed / Duration Timers */}
        <div>
          <div className="relative w-full h-6 flex items-center">
            <input
              type="range"
              min={0}
              max={effectiveDuration > 0 ? effectiveDuration : 100}
              step={0.5}
              value={Math.min(currentTime, effectiveDuration || 100)}
              aria-label="Seek Nexus Radio track position"
              onMouseDown={onSeekStart}
              onMouseUp={onSeekEnd}
              onTouchStart={onSeekStart}
              onTouchEnd={onSeekEnd}
              onChange={onSeek}
              className="w-full h-1.5 bg-zinc-800 rounded-full appearance-none cursor-pointer focus:outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-purple-400 [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:active:scale-110 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-purple-400 [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
              style={{
                accentColor: '#a855f7',
                background: `linear-gradient(to right, #7e22ce 0%, #a855f7 ${progressPct}%, #27272a ${progressPct}%, #27272a 100%)`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400 leading-none">
            <span className="text-purple-300">{formatRadioTime(currentTime)}</span>
            <span>{formatRadioTime(effectiveDuration)}</span>
          </div>
        </div>

        {/* Native Audio Transport Row */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 flex-1 justify-center sm:justify-start">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={isShuffle ? 'Disable shuffle' : 'Enable shuffle'}
              aria-pressed={isShuffle}
              className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                isShuffle
                  ? 'bg-purple-500/20 text-purple-200 border border-purple-400/45'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900 border border-transparent'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onPrevTrack}
              disabled={tracks.length === 0}
              aria-label="Previous track"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            {/* Clear Play vs active Pause visual shift */}
            <button
              type="button"
              onClick={onTogglePlayPause}
              disabled={tracks.length === 0}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              aria-pressed={isPlaying}
              data-playback-state={isPlaying ? 'playing' : 'paused'}
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 disabled:opacity-40 cursor-pointer mx-1 ${
                isPlaying
                  ? 'bg-[#171226] text-purple-200 border-2 border-purple-400 ring-2 ring-purple-500/30 shadow-md shadow-purple-950/70'
                  : 'bg-purple-600 hover:bg-purple-500 text-white border border-purple-400/40 shadow-lg shadow-purple-950/60'
              }`}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 ml-0.5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={onNextTrack}
              disabled={tracks.length === 0}
              aria-label="Next track"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          {/* Desktop Volume Slider */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={radioVolume > 0 ? 'Mute' : 'Unmute'}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            >
              {radioVolume > 0 ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4 text-purple-400" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="100"
              value={radioVolume}
              onChange={onVolumeChange}
              aria-label="Volume"
              className="w-24 h-1.5 bg-zinc-800 rounded-full appearance-none cursor-pointer focus:outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-purple-400 [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-purple-400 [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
              style={{
                accentColor: '#a855f7',
                background: `linear-gradient(to right, #7e22ce 0%, #a855f7 ${radioVolume}%, #27272a ${radioVolume}%, #27272a 100%)`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Verified Queue Header + Search & Band Filter */}
      <div className="px-3.5 pt-2.5 pb-2 space-y-2 shrink-0 border-b border-white/[0.06] bg-[#0a0a0d]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-semibold text-zinc-300 tracking-wide uppercase shrink-0">
              Verified Queue
            </span>
            {effectiveBandFilter !== 'all' && filteredTracks.length > 0 && (
              <button
                type="button"
                onClick={handlePlayFilteredBand}
                data-nexus-play-band="true"
                className="h-6 px-2 rounded-md bg-purple-600/25 hover:bg-purple-600/40 border border-purple-400/45 text-[10px] font-semibold text-purple-200 flex items-center gap-1 cursor-pointer transition-colors truncate"
              >
                <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                <span className="truncate">Play {effectiveBandFilter}</span>
              </button>
            )}
          </div>
          <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
            {effectiveBandFilter !== 'all' ||
            effectiveSceneGenreFilter !== NEXUS_RADIO_SCENE_GENRE_ALL ||
            searchQuery.trim()
              ? `${filteredTracks.length} / ${tracks.length}`
              : tracks.length > 0
                ? `${Math.min(currentIndex + 1, tracks.length)} / ${tracks.length}`
                : '0 / 0'}
          </span>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
          <div className="relative flex-1 min-w-[140px] flex items-center">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter tracks, releases..."
              aria-label="Filter Nexus Radio queue"
              className="w-full h-9 bg-[#111116] border border-white/[0.08] focus:border-purple-400/50 rounded-lg pl-8 pr-8 text-xs text-white placeholder-zinc-500 outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear Nexus Radio queue search"
                className="absolute right-1.5 w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none sm:w-[138px]">
              <select
                value={effectiveBandFilter}
                onChange={(e) => handleBandFilterChange(e.target.value)}
                aria-label="Filter by band"
                data-nexus-band-filter="true"
                className="w-full h-9 bg-[#111116] border border-white/[0.08] focus:border-purple-400/50 rounded-lg pl-2.5 pr-7 text-xs text-zinc-100 outline-none transition-colors appearance-none cursor-pointer truncate"
              >
                <option value="all" className="bg-[#111116] text-zinc-100">
                  All Bands ({tracks.length})
                </option>
                {effectiveAvailableBands.map((band) => (
                  <option
                    key={band.bandName}
                    value={band.bandName}
                    className="bg-[#111116] text-zinc-100"
                  >
                    {band.bandName} ({band.count})
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
            </div>

            <div className="relative flex-1 sm:flex-none sm:w-[138px]">
              <select
                value={effectiveSceneGenreFilter}
                onChange={(e) => handleSceneGenreFilterChange(e.target.value)}
                aria-label="Filter by scene or genre"
                data-nexus-scene-genre-filter="true"
                className={`w-full h-9 bg-[#111116] border rounded-lg pl-2.5 pr-7 text-xs outline-none transition-colors appearance-none cursor-pointer truncate ${
                  effectiveSceneGenreFilter !== NEXUS_RADIO_SCENE_GENRE_ALL
                    ? `${theme.border} text-white`
                    : 'border-white/[0.08] focus:border-purple-400/50 text-zinc-100'
                }`}
              >
                <option value={NEXUS_RADIO_SCENE_GENRE_ALL} className="bg-[#111116] text-zinc-100">
                  Scene / Genre
                </option>
                {sceneGenreOptions.scenes.length > 0 && (
                  <optgroup label="Scenes" className="bg-[#111116] text-zinc-300">
                    {sceneGenreOptions.scenes.map((opt) => (
                      <option
                        key={opt.value}
                        value={opt.value}
                        className="bg-[#111116] text-zinc-100"
                      >
                        {opt.label} ({opt.count})
                      </option>
                    ))}
                  </optgroup>
                )}
                {sceneGenreOptions.genres.length > 0 && (
                  <optgroup label="Genres" className="bg-[#111116] text-zinc-300">
                    {sceneGenreOptions.genres.map((opt) => (
                      <option
                        key={opt.value}
                        value={opt.value}
                        className="bg-[#111116] text-zinc-100"
                      >
                        {opt.label} ({opt.count})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
            </div>
          </div>
        </div>
      </div>

      {/* Compact Verified Queue Rows */}
      <div className="flex-1 overflow-y-auto px-2 py-1.5 space-y-0.5 custom-scrollbar bg-[#090a0f]">
        {isLoadingCatalog ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-zinc-400">
            <RefreshCw className={`w-4 h-4 animate-spin ${theme.text}`} />
            <span className="text-xs">Loading full band masters...</span>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-zinc-500">
            <Music2 className="w-5 h-5" />
            <span className="text-xs">
              {searchQuery ||
              effectiveBandFilter !== 'all' ||
              effectiveSceneGenreFilter !== NEXUS_RADIO_SCENE_GENRE_ALL
                ? 'No matching verified tracks'
                : 'No full band-uploaded masters available yet'}
            </span>
          </div>
        ) : (
          filteredTracks.map(({ track, originalIndex }) => {
            const isActive = originalIndex === currentIndex;
            const cleanTrackTitle =
              stripLeadingArtistPrefix(track.title, track.bandName) || track.title;
            const hasExplicitTrackPrice =
              Number.isFinite(Number(track.trackPrice)) && Number(track.trackPrice) > 0;
            const hasReleaseForSale = Boolean(
              !hasExplicitTrackPrice &&
                ((Number.isFinite(Number(track.releasePrice)) && Number(track.releasePrice) > 0) ||
                  (Array.isArray(track.purchasableFormats) && track.purchasableFormats.length > 0))
            );

            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onSelectTrack(track)}
                className={`w-full min-h-[48px] px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-purple-500/15 border border-purple-400/40'
                    : 'border border-transparent hover:bg-[#111116]'
                }`}
              >
                <div className="w-9 h-9 rounded-md bg-[#111116] border border-white/[0.08] overflow-hidden shrink-0">
                  <QueueTrackArtwork
                    artworkUrl={track.artworkUrl}
                    alt={`${track.releaseTitle} cover`}
                    isActive={isActive}
                    isPlaying={isPlaying}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className={`text-xs font-semibold truncate leading-tight ${
                      isActive ? 'text-purple-200' : 'text-zinc-100'
                    }`}
                  >
                    {cleanTrackTitle}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate leading-tight mt-0.5">
                    {track.displayArtist || track.bandName}
                    {String(track.releaseType || '').toLowerCase() === 'split' ? ' [Split]' : ''} · {track.releaseTitle}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 pl-1">
                  {hasExplicitTrackPrice ? (
                    <span
                      data-queue-track-price="true"
                      className="text-[10px] font-mono font-semibold text-purple-300"
                    >
                      {formatCurrencyPrice(Number(track.trackPrice))}
                    </span>
                  ) : hasReleaseForSale ? (
                    <span
                      data-queue-release-available="true"
                      title="Available on release"
                      aria-label="Available on release"
                      className="inline-flex items-center text-zinc-500"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                    </span>
                  ) : null}
                  <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                    {formatRadioTime(track.durationSec)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
