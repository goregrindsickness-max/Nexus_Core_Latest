import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { useModalStore } from '../../../store/useModalStore';
import {
  isProfileFollowedGlobally,
  saveFollowStateGlobally,
  FOLLOW_EVENT_NAME,
} from '../../../utils/followSyncService';
import { getSupabase } from '../../../supabase';
import { batchResolveBandsAndProfilesByName } from '../../../lib/supabaseQueryCache';
import { RADIO_PLAYLISTS, FRONTEND_FALLBACK_PLAYLISTS } from '../../../data/socialFeedMockData';
import { authFetch, getSupabaseAccessToken } from '../../../utils/apiConfig';
import {
  getCachedPlaylistTracksSync,
  getPlaylistTracksResilient,
  enrichTrackBatchDirect,
  fetchDirectVideoOEmbed,
  persistSingleTrackMeta,
  resolveNativeAudioStreamUrl,
  getCanonicalYoutubeThumb,
  isMatchingYoutubeThumb,
} from '../../../services/sceneRadioMetadataService';
import {
  initGlobalMediaInterceptors,
  SCENE_RADIO_PAUSE_EVENT,
  LEGACY_RADIO_PAUSE_EVENT,
  markSceneRadioUserActive,
  isSceneRadioImmune,
} from '../utils/mediaPlaybackCoordinator';
import {
  persistentAudioService,
  getSilentAudioCarrier,
} from '../../../services/persistentAudioService';
import { useSessionStore } from '../../../store/useSessionStore';
import { communityBandManager, isDeletedOrZombieBand } from '../../../lib/communityBands';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';
import { SCENE_RADIO_KNOWN_BANDS } from '../../../data/sceneRadioKnownBands';
import {
  ALL_MIX_GENRE_KEY,
  AUTO_SKIP_COUNTDOWN_SECONDS,
  CLIPS_VIEW_VISIBILITY_EVENT,
  SCENE_RADIO_RESTORE_EVENT,
  SCENE_RADIO_VISIBILITY_EVENT,
  buildSceneRadioQueue,
  drawNextDeckIndex,
  findLocalBandMatch,
  fisherYatesShuffle,
  formatYoutubeEmbedError,
  getTrackMetrics,
  pickNextRotatedTrackIndex,
  readLastPlayedTrackId,
  readRecentPlayedTrackIds,
  readTrackLikesMap,
  readTrackMetricsMap,
  recordTrackPlay,
  shouldHideSceneRadioForClips,
  toggleTrackLike,
  writeLastPlayedTrackId,
  writeRecentPlayedTrackId,
  type TrackLikesMap,
  type TrackMetricsMap,
} from './sceneRadioHelpers';

export type RadioGenreKey = keyof typeof RADIO_PLAYLISTS;
export type RadioGenreSelection = RadioGenreKey | typeof ALL_MIX_GENRE_KEY;

export interface RadioTrack {
  videoId: string;
  title: string;
  author?: string;
  thumbnailUrl?: string;
  audioUrl?: string;
  genreKey?: RadioGenreKey;
  playlistId?: string;
}

export interface MatchedBandProfile {
  id: string;
  raw_id: string;
  band_id?: string;
  user_id?: string;
  name: string;
  role: string;
  category: string;
  genre?: string;
  location?: string;
  desc?: string;
  avatar?: string;
  image?: string;
  banner?: string;
  isBandProfile?: boolean;
  isRealBand?: boolean;
  isSynthetic?: boolean;
}

export interface SceneRadioPlayerProps {
  showSceneRadio?: boolean;
  setShowSceneRadio?: (val: boolean) => void;
  activeTab?: string;
  socialSubTab?: string | null;
  selectedChatId?: string | null;
  traysHiddenOnMobile?: boolean;
  triggerNotification?: (msg: string) => void;
  portalRole?: string;
  userProfile?: any;
}

export interface RoleAccentTheme {
  name: string;
  primaryBg: string;
  activeBadge: string;
  subtleBg: string;
  text: string;
  textBright: string;
  border: string;
  ring: string;
  glow: string;
  progressFromTo: string;
  playButton: string;
  playIcon: string;
  dotBg: string;
  accentHex: string;
  accentSecondaryHex: string;
  scrubberStartHex?: string;
  dotGlowHex: string;
  softBg: string;
  softBorder: string;
  hoverBorder: string;
  hoverText: string;
  focusBorder: string;
  solidButton: string;
  sliderThumb: string;
}

export const SCENE_RADIO_TRAYS_EVENT = 'nexus_trays_hidden_changed';

const KNOWN_LABEL_CHANNELS = [
  'nuclear blast',
  'metal blade',
  'unique leader',
  'century media',
  'napalm records',
  'relapse records',
  'season of mist',
  'profound lore',
  'dark descent',
  'debemur morti',
  'indie recordings',
  'goregrind',
  'slam worldwide',
  'death metal promotion',
  'hardcore worldwide',
  'brutal death metal',
  'chugcore',
  'beheadingthetraitor',
  'the artisan era',
  'willowtip',
  'new standard elite',
  'comatose music',
  'prosthetic records',
  'earache',
  'roadrunner',
  'rise records',
  'sharptone',
  'sumerian',
  'fearless records',
  'solid state',
  '20 buck spin',
  'maggot stomp',
  'closed casket',
  'vevo',
  'official',
  'records',
  'recordings',
  'entertainment',
  'music',
  'promotion',
  'worldwide',
  'channel',
];

const decodeHtmlEntities = (input: string): string =>
  input
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');

const isKnownLabelOrAggregator = (channelName: string): boolean => {
  const lower = String(channelName || '').trim().toLowerCase();
  if (!lower) return true;
  if (
    lower === 'unknown artist' ||
    lower === 'scene artist' ||
    lower === 'scene radio' ||
    lower === 'various artists'
  ) {
    return true;
  }
  return KNOWN_LABEL_CHANNELS.some((lbl) => lower.includes(lbl));
};

const isPlaceholderTrackTitle = (title: string): boolean => {
  const t = String(title || '').trim();
  if (!t) return true;
  return (
    /^track\s+\d+$/i.test(t) ||
    /^loading\s+track/i.test(t) ||
    /^unknown\s+track$/i.test(t) ||
    /^scene\s+(radio\s+stream|track)$/i.test(t)
  );
};

const stripYouTubeTitleNoise = (rawTitle: string): string =>
  decodeHtmlEntities(rawTitle)
    .replace(
      /\[(OFFICIAL|AUDIO|MUSIC VIDEO|LYRIC VIDEO|LYRICS|HD|4K|VISUALIZER|FULL ALBUM|TOP TRACKS|REMASTERED|PLAYTHROUGH|GUITAR|DRUM|VOCAL|LIVE|HQ|STREAM).*?\]/gi,
      ''
    )
    .replace(
      /\((OFFICIAL|AUDIO|MUSIC VIDEO|LYRIC VIDEO|LYRICS|HD|4K|VISUALIZER|FULL ALBUM|TOP TRACKS|REMASTERED|PLAYTHROUGH|GUITAR|DRUM|VOCAL|LIVE|HQ|STREAM).*?\)/gi,
      ''
    )
    .trim();

const normalizeArtistExact = (value: string): string =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9]/g, '');

const isExactArtistMatch = (
  candidate: string | null | undefined,
  target: string
): boolean => {
  const a = String(candidate || '').trim().toLowerCase();
  const b = String(target || '').trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const normA = normalizeArtistExact(a);
  const normB = normalizeArtistExact(b);
  return normA.length >= 2 && normA === normB;
};

/**
 * Parses the real artist segment from track.title before the first - / – / — delimiter,
 * falling back to track.author only if it is not a known label or aggregator channel.
 */
export const extractBandNameFromTrack = (track: any): string => {
  if (!track) return '';
  const rawTitle = String(track.title || '').trim();
  const rawAuthor = decodeHtmlEntities(String(track.author || '').trim());

  if (!isPlaceholderTrackTitle(rawTitle)) {
    const cleanedTitle = stripYouTubeTitleNoise(rawTitle);

    // 1. Prefer spaced delimiters so hyphenated band names stay intact (e.g. "Aeon - Aeons Black")
    const spacedMatch = cleanedTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (spacedMatch && spacedMatch[1]) {
      const artistCandidate = spacedMatch[1]
        .replace(/^\d{1,2}\.\s*/, '')
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .trim();
      if (artistCandidate.length >= 2 && !isKnownLabelOrAggregator(artistCandidate)) {
        return artistCandidate;
      }
    }

    // 2. Fallback to tight dash delimiters (e.g. "Aeon-Aeons Black" or "Aeon–Aeons Black")
    const tightMatch = cleanedTitle.match(/^([^-–—]+?)\s*[-–—]\s*(.+)$/);
    if (tightMatch && tightMatch[1] && tightMatch[2]) {
      const artistCandidate = tightMatch[1]
        .replace(/^\d{1,2}\.\s*/, '')
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .trim();
      const songCandidate = tightMatch[2].trim();
      if (
        artistCandidate.length >= 2 &&
        songCandidate.length >= 2 &&
        !isKnownLabelOrAggregator(artistCandidate)
      ) {
        return artistCandidate;
      }
    }
  }

  // 3. Fallback to track.author only when it's not a known label/aggregator channel
  if (rawAuthor) {
    const cleanedAuthor = rawAuthor
      .replace(/\s*[-–—]\s*Topic$/i, '')
      .replace(/VEVO$/i, '')
      .trim();
    if (cleanedAuthor.length >= 2 && !isKnownLabelOrAggregator(cleanedAuthor)) {
      return cleanedAuthor;
    }
  }

  return '';
};

export const extractTrackSongTitle = (track: any): string => {
  if (!track) return '';
  const rawTitle = String(track.title || '').trim();
  if (!rawTitle || isPlaceholderTrackTitle(rawTitle)) return rawTitle;
  const cleanedTitle = stripYouTubeTitleNoise(rawTitle);
  const spacedMatch = cleanedTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (spacedMatch && spacedMatch[2]?.trim()) {
    return spacedMatch[2].trim();
  }
  const tightMatch = cleanedTitle.match(/^([^-–—]+?)\s*[-–—]\s*(.+)$/);
  if (tightMatch && tightMatch[1]?.trim().length >= 2 && tightMatch[2]?.trim().length >= 2) {
    return tightMatch[2].trim();
  }
  return cleanedTitle;
};

const WORKSPACE_RADIO_THEMES: Record<string, RoleAccentTheme> = {
  band: {
    name: 'band-neon',
    primaryBg:
      'bg-gradient-to-r from-[#39ff14] to-emerald-400 hover:from-[#5cff3d] hover:to-emerald-300 text-black font-semibold shadow-md shadow-emerald-950/50',
    activeBadge: 'bg-[#39ff14]/15 text-[#7aff61] border-[#39ff14]/45',
    subtleBg: 'bg-[#39ff14]/12 border-[#39ff14]/35 text-[#7aff61]',
    text: 'text-[#39ff14]',
    textBright: 'text-emerald-300',
    border: 'border-[#39ff14]/30',
    ring: 'ring-[#39ff14]/50',
    glow: 'shadow-[0_8px_32px_rgba(57,255,20,0.2)]',
    progressFromTo: 'from-[#39ff14] via-emerald-400 to-teal-300',
    playButton:
      'bg-gradient-to-r from-[#39ff14] to-emerald-400 hover:from-[#5cff3d] hover:to-emerald-300 text-black shadow-lg shadow-emerald-950/60',
    playIcon: 'fill-black text-black',
    dotBg: 'bg-[#39ff14]',
    accentHex: '#39ff14',
    accentSecondaryHex: '#10b981',
    dotGlowHex: 'rgba(57,255,20,0.75)',
    softBg: 'bg-[#39ff14]/12 hover:bg-[#39ff14]/22 text-[#7aff61]',
    softBorder: 'border-[#39ff14]/40',
    hoverBorder: 'group-hover:border-[#39ff14]/45 hover:border-[#39ff14]/45',
    hoverText: 'group-hover:text-[#7aff61]',
    focusBorder: 'focus:border-[#39ff14]/60',
    solidButton: 'bg-[#39ff14] hover:bg-[#5cff3d] text-black',
    sliderThumb:
      'accent-[#39ff14] [&::-webkit-slider-thumb]:bg-[#39ff14] [&::-webkit-slider-thumb]:shadow-[0_0_10px_rgba(57,255,20,0.75)] [&::-moz-range-thumb]:bg-[#39ff14] [&::-moz-range-thumb]:shadow-[0_0_10px_rgba(57,255,20,0.75)]',
  },
  promoter: {
    name: 'promoter-gold',
    primaryBg:
      'bg-gradient-to-r from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 text-black font-semibold shadow-md shadow-amber-950/50',
    activeBadge: 'bg-yellow-400/15 text-yellow-200 border-yellow-400/45',
    subtleBg: 'bg-yellow-400/12 border-yellow-400/35 text-yellow-200',
    text: 'text-yellow-400',
    textBright: 'text-amber-200',
    border: 'border-yellow-400/30',
    ring: 'ring-yellow-400/50',
    glow: 'shadow-[0_8px_32px_rgba(250,204,21,0.2)]',
    progressFromTo: 'from-yellow-400 via-amber-400 to-yellow-300',
    playButton:
      'bg-gradient-to-r from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 text-black shadow-lg shadow-amber-950/60',
    playIcon: 'fill-black text-black',
    dotBg: 'bg-yellow-400',
    accentHex: '#facc15',
    accentSecondaryHex: '#f59e0b',
    dotGlowHex: 'rgba(250,204,21,0.75)',
    softBg: 'bg-yellow-400/12 hover:bg-yellow-400/22 text-yellow-200',
    softBorder: 'border-yellow-400/40',
    hoverBorder: 'group-hover:border-yellow-400/45 hover:border-yellow-400/45',
    hoverText: 'group-hover:text-yellow-300',
    focusBorder: 'focus:border-yellow-400/60',
    solidButton: 'bg-yellow-400 hover:bg-yellow-300 text-black',
    sliderThumb:
      'accent-yellow-400 [&::-webkit-slider-thumb]:bg-yellow-400 [&::-webkit-slider-thumb]:shadow-[0_0_10px_rgba(250,204,21,0.75)] [&::-moz-range-thumb]:bg-yellow-400 [&::-moz-range-thumb]:shadow-[0_0_10px_rgba(250,204,21,0.75)]',
  },
  label: {
    name: 'label-orange',
    primaryBg:
      'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-black font-semibold shadow-md shadow-orange-950/50',
    activeBadge: 'bg-orange-500/15 text-orange-200 border-orange-500/45',
    subtleBg: 'bg-orange-500/12 border-orange-500/35 text-orange-200',
    text: 'text-orange-400',
    textBright: 'text-amber-300',
    border: 'border-orange-500/30',
    ring: 'ring-orange-500/50',
    glow: 'shadow-[0_8px_32px_rgba(249,115,22,0.2)]',
    progressFromTo: 'from-orange-500 via-amber-500 to-orange-400',
    playButton:
      'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-black shadow-lg shadow-orange-950/60',
    playIcon: 'fill-black text-black',
    dotBg: 'bg-orange-500',
    accentHex: '#f97316',
    accentSecondaryHex: '#f59e0b',
    dotGlowHex: 'rgba(249,115,22,0.75)',
    softBg: 'bg-orange-500/12 hover:bg-orange-500/22 text-orange-200',
    softBorder: 'border-orange-500/40',
    hoverBorder: 'group-hover:border-orange-500/45 hover:border-orange-500/45',
    hoverText: 'group-hover:text-orange-300',
    focusBorder: 'focus:border-orange-500/60',
    solidButton: 'bg-orange-500 hover:bg-orange-400 text-black',
    sliderThumb:
      'accent-orange-500 [&::-webkit-slider-thumb]:bg-orange-500 [&::-webkit-slider-thumb]:shadow-[0_0_10px_rgba(249,115,22,0.75)] [&::-moz-range-thumb]:bg-orange-500 [&::-moz-range-thumb]:shadow-[0_0_10px_rgba(249,115,22,0.75)]',
  },
  creative: {
    name: 'creative-pink',
    primaryBg:
      'bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white font-semibold shadow-md shadow-pink-950/50',
    activeBadge: 'bg-pink-500/15 text-pink-200 border-pink-500/45',
    subtleBg: 'bg-pink-500/12 border-pink-500/35 text-pink-200',
    text: 'text-pink-400',
    textBright: 'text-fuchsia-300',
    border: 'border-pink-500/30',
    ring: 'ring-pink-500/50',
    glow: 'shadow-[0_8px_32px_rgba(236,72,153,0.2)]',
    progressFromTo: 'from-pink-500 via-fuchsia-500 to-pink-400',
    playButton:
      'bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white shadow-lg shadow-pink-950/60',
    playIcon: 'fill-white text-white',
    dotBg: 'bg-pink-500',
    accentHex: '#ec4899',
    accentSecondaryHex: '#d946ef',
    dotGlowHex: 'rgba(236,72,153,0.75)',
    softBg: 'bg-pink-500/15 hover:bg-pink-500/25 text-pink-200',
    softBorder: 'border-pink-500/40',
    hoverBorder: 'group-hover:border-pink-500/45 hover:border-pink-500/45',
    hoverText: 'group-hover:text-pink-300',
    focusBorder: 'focus:border-pink-500/60',
    solidButton: 'bg-pink-500 hover:bg-pink-400 text-white',
    sliderThumb:
      'accent-pink-500 [&::-webkit-slider-thumb]:bg-pink-500 [&::-webkit-slider-thumb]:shadow-[0_0_10px_rgba(236,72,153,0.75)] [&::-moz-range-thumb]:bg-pink-500 [&::-moz-range-thumb]:shadow-[0_0_10px_rgba(236,72,153,0.75)]',
  },
  fan: {
    name: 'fan-cyan',
    primaryBg:
      'bg-gradient-to-r from-cyan-400 to-sky-500 hover:from-cyan-300 hover:to-sky-400 text-black font-semibold shadow-md shadow-cyan-950/50',
    activeBadge: 'bg-cyan-400/15 text-cyan-200 border-cyan-400/45',
    subtleBg: 'bg-cyan-400/12 border-cyan-400/35 text-cyan-200',
    text: 'text-cyan-400',
    textBright: 'text-cyan-300',
    border: 'border-cyan-400/30',
    ring: 'ring-cyan-400/50',
    glow: 'shadow-[0_8px_32px_rgba(34,211,238,0.2)]',
    progressFromTo: 'from-cyan-400 via-sky-400 to-cyan-300',
    playButton:
      'bg-gradient-to-r from-cyan-400 to-sky-500 hover:from-cyan-300 hover:to-sky-400 text-black shadow-lg shadow-cyan-950/60',
    playIcon: 'fill-black text-black',
    dotBg: 'bg-cyan-400',
    accentHex: '#22d3ee',
    accentSecondaryHex: '#06b6d4',
    dotGlowHex: 'rgba(34,211,238,0.75)',
    softBg: 'bg-cyan-400/12 hover:bg-cyan-400/22 text-cyan-200',
    softBorder: 'border-cyan-400/40',
    hoverBorder: 'group-hover:border-cyan-400/45 hover:border-cyan-400/45',
    hoverText: 'group-hover:text-cyan-300',
    focusBorder: 'focus:border-cyan-400/60',
    solidButton: 'bg-cyan-400 hover:bg-cyan-300 text-black',
    sliderThumb:
      'accent-cyan-400 [&::-webkit-slider-thumb]:bg-cyan-400 [&::-webkit-slider-thumb]:shadow-[0_0_10px_rgba(34,211,238,0.75)] [&::-moz-range-thumb]:bg-cyan-400 [&::-moz-range-thumb]:shadow-[0_0_10px_rgba(34,211,238,0.75)]',
  },
  industry_pro: {
    name: 'industry-purple',
    primaryBg:
      'bg-gradient-to-r from-purple-800 to-violet-800 hover:from-purple-700 hover:to-violet-700 text-white font-semibold shadow-md shadow-purple-950/70',
    activeBadge: 'bg-purple-900/45 text-purple-200 border-purple-600/50',
    subtleBg: 'bg-purple-900/35 border-purple-700/45 text-purple-200',
    text: 'text-purple-400',
    textBright: 'text-purple-300',
    border: 'border-purple-700/40',
    ring: 'ring-purple-700/60',
    glow: 'shadow-[0_8px_32px_rgba(88,28,135,0.3)]',
    progressFromTo: 'from-purple-800 via-violet-700 to-purple-600',
    playButton:
      'bg-gradient-to-r from-purple-800 to-violet-800 hover:from-purple-700 hover:to-violet-700 text-white shadow-lg shadow-purple-950/80 border border-purple-500/30',
    playIcon: 'fill-white text-white',
    dotBg: 'bg-purple-600',
    accentHex: '#a855f7',
    scrubberStartHex: '#6b21a8',
    accentSecondaryHex: '#4c1d95',
    dotGlowHex: 'rgba(107,33,168,0.8)',
    softBg: 'bg-purple-900/40 hover:bg-purple-800/50 text-purple-200',
    softBorder: 'border-purple-700/50',
    hoverBorder: 'group-hover:border-purple-600/55 hover:border-purple-600/55',
    hoverText: 'group-hover:text-purple-300',
    focusBorder: 'focus:border-purple-600/70',
    solidButton: 'bg-purple-800 hover:bg-purple-700 text-white',
    sliderThumb:
      'accent-purple-700 [&::-webkit-slider-thumb]:bg-purple-700 [&::-webkit-slider-thumb]:shadow-[0_0_10px_rgba(107,33,168,0.8)] [&::-moz-range-thumb]:bg-purple-700 [&::-moz-range-thumb]:shadow-[0_0_10px_rgba(107,33,168,0.8)]',
  },
};

function resolveRadioWorkspaceKey(
  portalRole?: string,
  activeWorkspace?: string,
  accountType?: string
): keyof typeof WORKSPACE_RADIO_THEMES {
  const candidates = [activeWorkspace, portalRole, accountType];
  for (const raw of candidates) {
    const val = String(raw || '').trim().toLowerCase();
    if (!val) continue;
    if (val === 'band' || val === 'artist' || val === 'tour_manager') return 'band';
    if (val === 'promoter' || val === 'venue' || val === 'talent_buyer') return 'promoter';
    if (val === 'label' || val === 'record_label') return 'label';
    if (val === 'creative' || val === 'creatives') return 'creative';
    if (val === 'fan' || val === 'fan_only') return 'fan';
    if (
      val === 'industry_pro' ||
      val === 'industry pro' ||
      val === 'industry' ||
      val === 'pro'
    ) {
      return 'industry_pro';
    }
  }
  return 'industry_pro';
}

/**
 * Dynamic obsidian (#090a0f) + workspace-accent palette for Scene Radio.
 * Matches each portal's accent color (band neon green, promoter yellow, label orange,
 * creative pink, fan cyan, industry pro purple).
 */
export const getRoleAccentTheme = (
  portalRole?: string,
  activeWorkspace?: string,
  accountType?: string
): RoleAccentTheme => {
  const key = resolveRadioWorkspaceKey(portalRole, activeWorkspace, accountType);
  return WORKSPACE_RADIO_THEMES[key] || WORKSPACE_RADIO_THEMES.industry_pro;
};

export const formatRadioTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

export const filterQueueTracks = (
  tracks: RadioTrack[],
  query: string
): Array<RadioTrack & { originalIndex: number }> => {
  const normalized = String(query || '').trim().toLowerCase();
  return tracks
    .map((video, idx) => ({ ...video, originalIndex: idx }))
    .filter((v) => {
      if (!normalized) return true;
      const title = String(v?.title || '').toLowerCase();
      const author = String(v?.author || '').toLowerCase();
      return title.includes(normalized) || author.includes(normalized);
    });
};

export const isNativeAndroidRuntime = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return true;
    }
  } catch {
    // ignore Capacitor detection errors in web/test environments
  }
  return Boolean((window as any).NexusNativeAudio?.requestBatteryExemption);
};

const getRandomTrackIndex = (max: number, excludeIndex?: number): number => {
  if (max <= 1) return 0;
  let randIdx = Math.floor(Math.random() * max);
  if (excludeIndex !== undefined && randIdx === excludeIndex && max > 1) {
    randIdx = (randIdx + 1) % max;
  }
  return randIdx;
};

const resolveTrackArtworkUrl = (track?: RadioTrack | null): string => {
  if (
    track?.thumbnailUrl &&
    typeof track.thumbnailUrl === 'string' &&
    track.thumbnailUrl.trim().length > 5
  ) {
    return track.thumbnailUrl.trim();
  }
  if (track?.videoId) {
    return `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`;
  }
  return '/icon-512.png';
};

const getStationDescriptor = (
  selection: RadioGenreSelection,
  track?: RadioTrack | null
) => {
  if (selection === ALL_MIX_GENRE_KEY) {
    const trackGenre = track?.genreKey && RADIO_PLAYLISTS[track.genreKey];
    return {
      name: trackGenre ? `All Mix · ${trackGenre.name}` : 'All Subgenres Mix',
      playlistId: track?.playlistId || trackGenre?.playlistId || RADIO_PLAYLISTS.brutal.playlistId,
      tagline: 'Shuffled across all Scene Radio subgenres',
    };
  }
  return RADIO_PLAYLISTS[selection];
};

export function useSceneRadioPlayer({
  showSceneRadio: externalShowSceneRadio,
  setShowSceneRadio: externalSetShowSceneRadio,
  activeTab = 'social',
  socialSubTab = null,
  selectedChatId = null,
  traysHiddenOnMobile: externalTraysHidden = false,
  triggerNotification,
  portalRole = 'band',
  userProfile,
}: SceneRadioPlayerProps) {
  const storeProfile = useSessionStore((s) => s.userProfile);
  const storeActiveWorkspace = useSessionStore((s) => s.activeWorkspace);
  const effectiveUserId: string | null = storeProfile?.id || userProfile?.id || null;
  const effectiveUserHandle: string | null =
    (storeProfile as any)?.console_handle ||
    (storeProfile as any)?.handle ||
    (storeProfile as any)?.username ||
    userProfile?.console_handle ||
    userProfile?.handle ||
    userProfile?.username ||
    null;
  const effectivePortalRole = storeProfile ? storeActiveWorkspace : portalRole;
  const effectiveActiveWorkspace = storeProfile
    ? storeActiveWorkspace
    : userProfile?.active_workspace;
  const effectiveAccountType = storeProfile
    ? storeProfile.account_type
    : userProfile?.account_type;

  const theme = useMemo(
    () =>
      getRoleAccentTheme(
        effectivePortalRole,
        effectiveActiveWorkspace,
        effectiveAccountType
      ),
    [effectivePortalRole, effectiveActiveWorkspace, effectiveAccountType]
  );

  const [internalShowSceneRadio, setInternalShowSceneRadio] = useState(true);
  const showSceneRadio =
    externalShowSceneRadio !== undefined ? externalShowSceneRadio : internalShowSceneRadio;
  const setShowSceneRadio = externalSetShowSceneRadio || setInternalShowSceneRadio;

  const [syncedSubTab, setSyncedSubTab] = useState<string | null>(socialSubTab);
  const [syncedChatId, setSyncedChatId] = useState<string | null>(selectedChatId);
  const [syncedTraysHidden, setSyncedTraysHidden] = useState<boolean>(externalTraysHidden);
  const [isClipsViewMounted, setIsClipsViewMounted] = useState<boolean>(false);
  const [userForceUntucked, setUserForceUntucked] = useState(false);

  const [sceneRadioPlaying, setSceneRadioPlaying] = useState(false);
  const [pauseToastMessage, setPauseToastMessage] = useState<string | null>(null);
  const [selectedRadioGenre, setSelectedRadioGenre] =
    useState<RadioGenreSelection>(ALL_MIX_GENRE_KEY);
  const [isRadioExpanded, setIsRadioExpanded] = useState(false);

  const [userSelectedTrack, setUserSelectedTrack] = useState<boolean>(false);
  const userSelectedTrackRef = useRef<boolean>(false);
  const currentVideoIndexRef = useRef<number>(0);
  const trackHistoryRef = useRef<number[]>([]);
  const singleGenreShuffleDeckRef = useRef<number[]>([]);
  const extraTracksByPlaylistIdRef = useRef<Record<string, RadioTrack[]>>({});
  const isShuffleRef = useRef<boolean>(true);
  const [isShuffle, setIsShuffle] = useState<boolean>(true);
  const wasPlayingWhenHiddenRef = useRef<boolean>(false);

  const [playlistVideos, setPlaylistVideos] = useState<RadioTrack[]>([]);
  const playlistVideosRef = useRef<RadioTrack[]>([]);
  const [currentVideoIndex, setCurrentVideoIndex] = useState<number>(0);
  const [isLoadingPlaylist, setIsLoadingPlaylist] = useState(false);
  const [radioPlayerError, setRadioPlayerError] = useState<string | null>(null);
  const [autoSkipCountdown, setAutoSkipCountdown] = useState<number | null>(null);
  const autoSkipIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [showVideo, setShowVideo] = useState(false);
  const [searchPlaylistQuery, setSearchPlaylistQuery] = useState('');

  const [matchedBandProfile, setMatchedBandProfile] = useState<MatchedBandProfile | null>(null);
  const [isFollowingMatched, setIsFollowingMatched] = useState<boolean>(false);
  const lastQueriedArtistRef = useRef<string>('');

  const [likedTracks, setLikedTracks] = useState<TrackLikesMap>(() =>
    readTrackLikesMap(effectiveUserId)
  );
  const [trackMetrics, setTrackMetrics] = useState<TrackMetricsMap>(() => readTrackMetricsMap());
  const lastCountedPlayVideoIdRef = useRef<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const isScrubbingRef = useRef<boolean>(false);
  const [radioVolume, setRadioVolume] = useState<number>(100);
  const radioVolumeRef = useRef<number>(100);
  const [isTucked, setIsTucked] = useState<boolean>(false);

  const ytPlayerRef = useRef<any>(null);
  const isYtPlayerReadyRef = useRef<boolean>(false);
  const ytInitRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showVideoRef = useRef<boolean>(showVideo);
  const selectedRadioGenreRef = useRef<RadioGenreSelection>(selectedRadioGenre);
  const effectiveUserIdRef = useRef<string | null>(effectiveUserId);
  const hasUserInteractedWithRadio = useRef(false);
  const userInitiatedPauseRef = useRef<boolean>(false);
  const currentNativeStreamUrlRef = useRef<string | null>(null);
  const sceneRadioPlayingRef = useRef(sceneRadioPlaying);
  const triggerNotificationRef = useRef(triggerNotification);
  const lastPauseToastTimeRef = useRef<number>(0);
  const prevPlayingRef = useRef<boolean>(false);
  const prevGenreRef = useRef<string>(selectedRadioGenre);

  const isNativeAndroid = useMemo(() => isNativeAndroidRuntime(), []);

  useEffect(() => {
    setSyncedSubTab(socialSubTab);
    setUserForceUntucked(false);
  }, [socialSubTab]);

  useEffect(() => {
    setSyncedChatId(selectedChatId);
    if (selectedChatId) setUserForceUntucked(false);
  }, [selectedChatId]);

  useEffect(() => {
    setSyncedTraysHidden(externalTraysHidden);
  }, [externalTraysHidden]);

  useEffect(() => {
    // Reset force-untuck when switching portals/tabs so non-Social portals cleanly auto-tuck
    setUserForceUntucked(false);
  }, [activeTab]);

  useEffect(() => {
    const handleSubTabChange = (e: any) => {
      const detail = e?.detail || {};
      if (typeof detail.subTab === 'string') {
        setSyncedSubTab(detail.subTab);
        setUserForceUntucked(false);
        if (detail.subTab !== 'messages') {
          setSyncedChatId(null);
        }
      }
      if ('activeThreadId' in detail) {
        setSyncedChatId(detail.activeThreadId || null);
        if (detail.activeThreadId) setUserForceUntucked(false);
      }
    };
    const handleTraysToggle = (e: any) => {
      if (typeof e?.detail?.hidden === 'boolean') {
        setSyncedTraysHidden(e.detail.hidden);
      }
    };
    const handleClipsVisibility = (e: any) => {
      if (typeof e?.detail?.active === 'boolean') {
        setIsClipsViewMounted(e.detail.active);
      }
    };
    const handleRestoreRadioEvent = (e: any) => {
      setShowSceneRadio(true);
      if (e?.detail?.expand === true) {
        setIsTucked(false);
        setUserForceUntucked(true);
        setIsRadioExpanded(true);
      }
    };
    window.addEventListener('nexus_social_subtab_changed', handleSubTabChange);
    window.addEventListener(SCENE_RADIO_TRAYS_EVENT, handleTraysToggle);
    window.addEventListener(CLIPS_VIEW_VISIBILITY_EVENT, handleClipsVisibility);
    window.addEventListener(SCENE_RADIO_RESTORE_EVENT, handleRestoreRadioEvent);
    return () => {
      window.removeEventListener('nexus_social_subtab_changed', handleSubTabChange);
      window.removeEventListener(SCENE_RADIO_TRAYS_EVENT, handleTraysToggle);
      window.removeEventListener(CLIPS_VIEW_VISIBILITY_EVENT, handleClipsVisibility);
      window.removeEventListener(SCENE_RADIO_RESTORE_EVENT, handleRestoreRadioEvent);
    };
  }, [setShowSceneRadio]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent(SCENE_RADIO_VISIBILITY_EVENT, {
        detail: { visible: Boolean(showSceneRadio) },
      })
    );
  }, [showSceneRadio]);

  useEffect(() => {
    userSelectedTrackRef.current = userSelectedTrack;
  }, [userSelectedTrack]);

  useEffect(() => {
    isShuffleRef.current = isShuffle;
  }, [isShuffle]);

  useEffect(() => {
    currentVideoIndexRef.current = currentVideoIndex;
  }, [currentVideoIndex]);

  useEffect(() => {
    playlistVideosRef.current = playlistVideos;
  }, [playlistVideos]);

  useEffect(() => {
    sceneRadioPlayingRef.current = sceneRadioPlaying;
  }, [sceneRadioPlaying]);

  useEffect(() => {
    triggerNotificationRef.current = triggerNotification;
  }, [triggerNotification]);

  useEffect(() => {
    radioVolumeRef.current = radioVolume;
  }, [radioVolume]);

  useEffect(() => {
    isScrubbingRef.current = isScrubbing;
  }, [isScrubbing]);

  useEffect(() => {
    showVideoRef.current = showVideo;
  }, [showVideo]);

  useEffect(() => {
    selectedRadioGenreRef.current = selectedRadioGenre;
  }, [selectedRadioGenre]);

  useEffect(() => {
    effectiveUserIdRef.current = effectiveUserId;
  }, [effectiveUserId]);

  const showToast = useCallback((message: string) => {
    if (triggerNotificationRef.current) {
      triggerNotificationRef.current(message);
    } else {
      setPauseToastMessage(message);
      setTimeout(() => setPauseToastMessage(null), 2800);
    }
  }, []);

  const currentTrack = playlistVideos[currentVideoIndex] || null;
  useEffect(() => {
    setLikedTracks(readTrackLikesMap(effectiveUserId));
  }, [effectiveUserId]);

  useEffect(() => {
    if (currentTrack?.videoId) {
      writeLastPlayedTrackId(currentTrack.videoId, effectiveUserId);
    }
  }, [currentTrack?.videoId, effectiveUserId]);

  // Record a single play per active playback session (covers direct, random, shuffle, and All Mix plays)
  useEffect(() => {
    if (!sceneRadioPlaying || !currentTrack?.videoId) return;
    if (lastCountedPlayVideoIdRef.current === currentTrack.videoId) return;
    lastCountedPlayVideoIdRef.current = currentTrack.videoId;
    writeRecentPlayedTrackId(currentTrack.videoId, effectiveUserIdRef.current);
    const updated = recordTrackPlay(currentTrack);
    setTrackMetrics(updated);
  }, [sceneRadioPlaying, currentTrack?.videoId, currentTrack?.title, currentTrack?.author, currentTrack?.genreKey]);

  const currentTrackStats = useMemo(
    () => getTrackMetrics(currentTrack?.videoId, trackMetrics),
    [currentTrack?.videoId, trackMetrics]
  );
  const isCurrentTrackLiked = Boolean(currentTrack?.videoId && likedTracks[currentTrack.videoId]);

  const handleToggleLikeTrack = useCallback(() => {
    const track = playlistVideosRef.current[currentVideoIndexRef.current];
    if (!track?.videoId) return;
    const res = toggleTrackLike(track, effectiveUserIdRef.current);
    setLikedTracks({ ...res.likes });
    setTrackMetrics({ ...res.metrics });
  }, []);

  const parsedArtistName = useMemo(() => {
    const parsed = extractBandNameFromTrack(currentTrack);
    return parsed || null;
  }, [currentTrack?.videoId, currentTrack?.title, currentTrack?.author]);

  // Resolve strictly matched Nexus band/profile from Supabase when the track changes
  useEffect(() => {
    let active = true;
    const trackKey = `${currentTrack?.videoId || ''}::${(parsedArtistName || '').toLowerCase()}`;

    // Immediately clear any previous track's matched profile so a prior band never lingers
    setMatchedBandProfile(null);
    setIsFollowingMatched(false);

    if (!currentTrack || !parsedArtistName || parsedArtistName.trim().length < 2) {
      lastQueriedArtistRef.current = '';
      return;
    }

    const searchArtistName = parsedArtistName.trim();
    const cleanQuery = searchArtistName.toLowerCase();
    lastQueriedArtistRef.current = trackKey;

    const resolveMatchedProfile = async () => {
      const toMatchedProfile = (lm: any): MatchedBandProfile => {
        const displayName = lm.name || lm.band_name || searchArtistName;
        const genreText =
          Array.isArray(lm.micro_genres) && lm.micro_genres.length > 0
            ? lm.micro_genres.join(' / ')
            : Array.isArray(lm.subgenres) && lm.subgenres.length > 0
            ? lm.subgenres.join(' / ')
            : lm.genre || 'Death Metal';
        const avatarUrl =
          lm.logo_url ||
          lm.avatar_url ||
          lm.logo ||
          lm.avatar ||
          lm.profile?.avatar_url ||
          lm.image_url ||
          lm.image ||
          '';
        const bannerUrl =
          lm.cover_url ||
          lm.banner_url ||
          lm.profile?.banner_url ||
          lm.profile?.cover_url ||
          '';
        return {
          id: `db-band-${lm.id}`,
          raw_id: lm.provisional ? undefined : lm.id,
          band_id: lm.provisional ? undefined : lm.id,
          user_id: lm.creator_id || lm.owner_id || undefined,
          name: displayName,
          role: 'Band',
          category: 'bands',
          genre: genreText,
          location: [lm.city, lm.state_province || lm.state, lm.country]
            .filter(Boolean)
            .join(', '),
          desc: lm.bio || lm.description || `${displayName} on Nexus Network`,
          avatar: avatarUrl,
          image: avatarUrl,
          banner: bannerUrl,
          isBandProfile: true,
          isRealBand: true,
        };
      };

      let provisionalFallback: MatchedBandProfile | null = null;

      // 1. Check local/cached Nexus bands first (communityBandManager + slim known-band index)
      try {
        const localBands = communityBandManager
          .getAll()
          .filter((b) => !isDeletedOrZombieBand(b.id) && !isDeletedOrZombieBand(b.name || b.band_name));
        const localMatch =
          findLocalBandMatch(searchArtistName, localBands) ||
          findLocalBandMatch(searchArtistName, SCENE_RADIO_KNOWN_BANDS);
        if (active && localMatch) {
          const prof = toMatchedProfile(localMatch);
          if ((localMatch as any).provisional) {
            provisionalFallback = prof;
          } else {
            setMatchedBandProfile(prof);
            setIsFollowingMatched(isProfileFollowedGlobally(prof));
            return;
          }
        }
      } catch {
        // Non-fatal: fall through to Supabase lookup if available
      }

      const applyFallbackOrClear = () => {
        if (!active) return;
        if (provisionalFallback) {
          setMatchedBandProfile(provisionalFallback);
          setIsFollowingMatched(isProfileFollowedGlobally(provisionalFallback));
        } else {
          setMatchedBandProfile(null);
          setIsFollowingMatched(false);
        }
      };

      // 2. Skip live Supabase lookup when egress circuit breaker is active
      if (isEgressCircuitBreakerActive()) {
        applyFallbackOrClear();
        return;
      }

      const client = getSupabase();
      if (!client) {
        applyFallbackOrClear();
        return;
      }

      try {
        const lookupVariants = new Set<string>([searchArtistName]);
        if (/^the\s+/i.test(searchArtistName)) {
          const stripped = searchArtistName.replace(/^the\s+/i, '').trim();
          if (stripped.length >= 2) lookupVariants.add(stripped);
        } else {
          lookupVariants.add(`The ${searchArtistName}`);
        }

        const { bandsByName, profilesByName } = await batchResolveBandsAndProfilesByName(
          client,
          Array.from(lookupVariants)
        );
        if (!active) return;

        // Strictly verify exact case-insensitive or normalized alphanumeric equality (never loose substring hits)
        let matchedBand = bandsByName.get(cleanQuery);
        if (matchedBand && !isExactArtistMatch(matchedBand.band_name, searchArtistName)) {
          matchedBand = undefined;
        }
        if (!matchedBand) {
          for (const candidate of bandsByName.values()) {
            if (isExactArtistMatch(candidate?.band_name, searchArtistName)) {
              matchedBand = candidate;
              break;
            }
          }
        }

        if (active && matchedBand) {
          const b = matchedBand;
          const prof: MatchedBandProfile = {
            id: `db-band-${b.id}`,
            raw_id: b.id,
            band_id: b.id,
            user_id: b.creator_id,
            name: b.band_name,
            role: 'Band',
            category: 'bands',
            genre: Array.isArray(b.micro_genres)
              ? b.micro_genres.join(' / ')
              : b.micro_genres || 'Death Metal',
            location: [b.city, b.state_province, b.country].filter(Boolean).join(', '),
            desc: b.bio || `${b.band_name} on Nexus Network`,
            avatar: b.logo_url || b.cover_url || b.avatar_url || '',
            image: b.logo_url || b.cover_url || b.avatar_url || '',
            banner: b.cover_url || '',
            isBandProfile: true,
            isRealBand: true,
          };
          setMatchedBandProfile(prof);
          setIsFollowingMatched(isProfileFollowedGlobally(prof));
          return;
        }

        let matchedProfile = profilesByName.get(cleanQuery);
        const isValidProfileMatch = (p: any): boolean =>
          Boolean(
            p &&
              (isExactArtistMatch(p.band_name, searchArtistName) ||
                isExactArtistMatch(p.full_name, searchArtistName) ||
                isExactArtistMatch(String(p.console_handle || '').replace(/^@+/, ''), searchArtistName))
          );

        if (matchedProfile && !isValidProfileMatch(matchedProfile)) {
          matchedProfile = undefined;
        }
        if (!matchedProfile) {
          for (const candidate of profilesByName.values()) {
            if (isValidProfileMatch(candidate)) {
              matchedProfile = candidate;
              break;
            }
          }
        }

        if (active && matchedProfile) {
          const p = matchedProfile;
          const profName = p.band_name || p.full_name || p.console_handle || searchArtistName;
          const prof: MatchedBandProfile = {
            id: `db-p-${p.id}`,
            raw_id: p.id,
            user_id: p.id,
            name: profName,
            role: p.role || 'Band',
            category: 'bands',
            desc: p.bio || 'Artist Profile on Nexus',
            avatar: p.avatar_url || p.band_metadata?.logo_url || '',
            image: p.avatar_url || p.band_metadata?.logo_url || '',
            banner: p.banner_url || '',
          };
          setMatchedBandProfile(prof);
          setIsFollowingMatched(isProfileFollowedGlobally(prof));
          return;
        }

        // Fall back to provisional entry if known to exist, else clear so we never attach a wrong band
        applyFallbackOrClear();
      } catch {
        applyFallbackOrClear();
      }
    };

    resolveMatchedProfile();
    return () => {
      active = false;
    };
  }, [
    currentTrack?.videoId,
    currentTrack?.title,
    currentTrack?.author,
    parsedArtistName,
    currentVideoIndex,
    playlistVideos,
    selectedRadioGenre,
  ]);

  const handleToggleFollowMatched = useCallback(() => {
    if (!matchedBandProfile) return;
    const nextState = !isFollowingMatched;
    setIsFollowingMatched(nextState);
    saveFollowStateGlobally(matchedBandProfile, nextState);
  }, [matchedBandProfile, isFollowingMatched]);

  const handleOpenMatchedProfile = useCallback(() => {
    if (!matchedBandProfile) return;
    setIsRadioExpanded(false);
    window.dispatchEvent(
      new CustomEvent('nexus_open_public_profile', {
        detail: { profile: matchedBandProfile },
      })
    );
    useModalStore.getState().openPublicProfile({ profile: matchedBandProfile });
  }, [matchedBandProfile]);

  useEffect(() => {
    const syncFollow = () => {
      if (matchedBandProfile) {
        setIsFollowingMatched(isProfileFollowedGlobally(matchedBandProfile));
      }
    };
    syncFollow();
    if (typeof window !== 'undefined') {
      window.addEventListener(FOLLOW_EVENT_NAME, syncFollow);
      window.addEventListener('storage', syncFollow);
      return () => {
        window.removeEventListener(FOLLOW_EVENT_NAME, syncFollow);
        window.removeEventListener('storage', syncFollow);
      };
    }
  }, [matchedBandProfile]);

  const applyVolume = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(100, val));
    setRadioVolume(clamped);
    radioVolumeRef.current = clamped;
    persistentAudioService.setVolume(clamped / 100);
    if (ytPlayerRef.current) {
      try {
        if (clamped === 0) {
          ytPlayerRef.current.mute?.();
        } else {
          ytPlayerRef.current.unMute?.();
        }
        if (typeof ytPlayerRef.current.setVolume === 'function') {
          ytPlayerRef.current.setVolume(clamped);
        }
      } catch {
        // ignore YT API errors
      }
    }
  }, []);

  const handleRadioVolumeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      applyVolume(parseInt(e.target.value, 10));
    },
    [applyVolume]
  );

  const handleToggleMute = useCallback(() => {
    applyVolume(radioVolumeRef.current > 0 ? 0 : 100);
  }, [applyVolume]);

  const handleShareTrackPost = useCallback(
    (track?: RadioTrack | null) => {
      if (!track || !track.videoId) return;
      const station = getStationDescriptor(selectedRadioGenre, track);
      const genreName = station?.name || 'Scene Radio';
      const parsedArtist = extractBandNameFromTrack(track);
      const parsedSongTitle = extractTrackSongTitle(track) || track.title;
      const shareAuthor = parsedArtist || track.author || 'Scene Artist';
      const thumbnailUrl = resolveTrackArtworkUrl(track);
      const playlistId = track.playlistId || station?.playlistId;
      const ytUrl = playlistId
        ? `https://www.youtube.com/watch?v=${track.videoId}&list=${playlistId}`
        : `https://www.youtube.com/watch?v=${track.videoId}`;

      window.dispatchEvent(
        new CustomEvent('nexus_share_radio_track', {
          detail: {
            videoId: track.videoId,
            title: parsedSongTitle,
            artist: shareAuthor,
            author: shareAuthor,
            youtubeUrl: ytUrl,
            thumbnailUrl,
            genreName,
          },
        })
      );

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(ytUrl).catch(() => {});
      }

      setShowVideo(false);
      setIsRadioExpanded(false);
      showToast('Ready to post to your feed');
    },
    [selectedRadioGenre, showToast]
  );

  // Poll current playback position & duration
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (sceneRadioPlaying) {
      const pollProgress = () => {
        if (persistentAudioService.isPlayingNativeFallback()) {
          const cur = persistentAudioService.getCurrentTime() || 0;
          const dur = persistentAudioService.getDuration() || 0;
          if (!isScrubbingRef.current) setCurrentTime(cur);
          if (dur > 0) setDuration(dur);
          return;
        }
        if (ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === 'function') {
          try {
            const cur = ytPlayerRef.current.getCurrentTime() || 0;
            const dur = ytPlayerRef.current.getDuration() || 0;
            if (!isScrubbingRef.current) setCurrentTime(cur);
            if (dur > 0) {
              setDuration(dur);
              persistentAudioService.updateMediaSessionPosition(cur, dur);
            }
          } catch {
            // ignore API timing glitches
          }
        }
      };
      pollProgress();
      interval = setInterval(pollProgress, 400);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [sceneRadioPlaying]);

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const seekTime = parseFloat(e.target.value);
    setCurrentTime(seekTime);
    if (persistentAudioService.isPlayingNativeFallback()) {
      persistentAudioService.seek(seekTime);
    } else if (ytPlayerRef.current && typeof ytPlayerRef.current.seekTo === 'function') {
      ytPlayerRef.current.seekTo(seekTime, true);
    }
  }, []);

  // Load YouTube Iframe API once
  useEffect(() => {
    const win = window as any;
    if (!win.YT) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      const firstScriptTag = document.getElementsByTagName('script')[0];
      if (firstScriptTag && firstScriptTag.parentNode) {
        firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
      } else {
        document.head.appendChild(tag);
      }
    }
  }, []);

  // Global media listener & interceptor to auto-pause Scene Radio when other audible media plays
  useEffect(() => {
    const cleanupInterceptors = initGlobalMediaInterceptors();

    const pauseSceneRadio = () => {
      if (isSceneRadioImmune()) return;

      let isPlaying = sceneRadioPlayingRef.current;
      if (
        !isPlaying &&
        ytPlayerRef.current &&
        typeof ytPlayerRef.current.getPlayerState === 'function'
      ) {
        try {
          const state = ytPlayerRef.current.getPlayerState();
          if (state === 1 || state === 3) isPlaying = true;
        } catch {
          // ignore
        }
      }

      if (isPlaying) {
        userInitiatedPauseRef.current = true;
        sceneRadioPlayingRef.current = false;
        if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
          try {
            ytPlayerRef.current.pauseVideo();
          } catch {
            // ignore
          }
        }
        persistentAudioService.pause();
        try {
          (window as any).NexusNativeAudio?.pauseForegroundAudio?.();
        } catch {
          // ignore
        }
        setSceneRadioPlaying(false);

        const now = Date.now();
        if (now - lastPauseToastTimeRef.current > 1200) {
          lastPauseToastTimeRef.current = now;
          setPauseToastMessage('Scene Radio paused');
          setTimeout(() => setPauseToastMessage(null), 2600);
        }
      }
    };

    window.addEventListener(SCENE_RADIO_PAUSE_EVENT, pauseSceneRadio);
    window.addEventListener(LEGACY_RADIO_PAUSE_EVENT, pauseSceneRadio);
    document.addEventListener(SCENE_RADIO_PAUSE_EVENT, pauseSceneRadio);

    return () => {
      cleanupInterceptors();
      window.removeEventListener(SCENE_RADIO_PAUSE_EVENT, pauseSceneRadio);
      window.removeEventListener(LEGACY_RADIO_PAUSE_EVENT, pauseSceneRadio);
      document.removeEventListener(SCENE_RADIO_PAUSE_EVENT, pauseSceneRadio);
    };
  }, []);

  const enrichPlaylistBatch = async (playlistId: string, nativeIds: string[], priorityVideoId?: string) => {
    if (!playlistId || nativeIds.length === 0) return;
    if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY) return;

    const isStillActivePlaylist = () =>
      selectedRadioGenreRef.current !== ALL_MIX_GENRE_KEY &&
      RADIO_PLAYLISTS[selectedRadioGenreRef.current]?.playlistId === playlistId;

    const activeId =
      priorityVideoId ||
      nativeIds[currentVideoIndexRef.current] ||
      playlistVideosRef.current[currentVideoIndexRef.current]?.videoId;

    try {
      await enrichTrackBatchDirect(
        playlistId,
        nativeIds,
        playlistVideosRef.current.map((t) => ({
          videoId: t.videoId,
          title: t.title,
          author: t.author || 'Unknown Artist',
          thumbnailUrl: isMatchingYoutubeThumb(t.thumbnailUrl, t.videoId)
            ? (t.thumbnailUrl as string)
            : getCanonicalYoutubeThumb(t.videoId),
          audioUrl: t.audioUrl,
        })),
        (updatedList) => {
          if (!isStillActivePlaylist()) return;
          setPlaylistVideos(updatedList);
        },
        {
          priorityVideoId: activeId,
          shouldAbort: () => !isStillActivePlaylist(),
        }
      );
    } catch (e) {
      console.warn('[RADIO PLAYER] Direct batch enrichment note:', e);
    }

    if (!isStillActivePlaylist()) return;

    try {
      const token = await getSupabaseAccessToken();
      if (!token || !isStillActivePlaylist()) return;
      const resp = await authFetch(`/api/playlist/${playlistId}/enrich`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoIds: nativeIds }),
      });
      if (resp.ok && isStillActivePlaylist()) {
        const data = await resp.json();
        const serverTracks: RadioTrack[] = Array.isArray(data?.tracks)
          ? data.tracks
          : Array.isArray(data?.videos)
          ? data.videos
          : [];
        if (serverTracks.length > 0) {
          const serverById = new Map<string, RadioTrack>();
          for (const st of serverTracks) {
            if (st?.videoId) serverById.set(st.videoId, st);
          }
          setPlaylistVideos((prev) => {
            if (!isStillActivePlaylist()) return prev;
            const prevById = new Map<string, RadioTrack>();
            for (const pt of prev) {
              if (pt?.videoId) prevById.set(pt.videoId, pt);
            }
            // Keep exact nativeIds ordering so currentVideoIndex never points to the wrong track/artwork
            const orderedIds = nativeIds.length > 0 ? nativeIds : prev.map((t) => t.videoId);
            return orderedIds.map((id, idx) => {
              const prevT = prevById.get(id);
              const srvT = serverById.get(id);
              const srvHasTitle = srvT?.title && !isPlaceholderTrackTitle(srvT.title);
              const prevHasTitle = prevT?.title && !isPlaceholderTrackTitle(prevT.title);
              const title = srvHasTitle
                ? srvT!.title
                : prevHasTitle
                ? prevT!.title
                : srvT?.title || prevT?.title || `Track ${idx + 1}`;
              const author =
                srvHasTitle && srvT?.author && srvT.author !== 'Unknown Artist'
                  ? srvT.author
                  : prevT?.author || srvT?.author || 'Unknown Artist';
              const rawThumb = (srvHasTitle ? srvT?.thumbnailUrl : prevT?.thumbnailUrl) || srvT?.thumbnailUrl || prevT?.thumbnailUrl;
              return {
                ...(prevT || {}),
                ...(srvT || {}),
                videoId: id,
                title,
                author,
                thumbnailUrl: isMatchingYoutubeThumb(rawThumb, id)
                  ? (rawThumb as string)
                  : getCanonicalYoutubeThumb(id),
              };
            });
          });
        }
      }
    } catch {
      // Expected in standalone APK where backend is unreachable
    }
  };

  const syncPlaylistData = (nativeIds: string[], currentIndex: number) => {
    if (nativeIds.length === 0) return;
    if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY) return;
    const currentPlaylistId = RADIO_PLAYLISTS[selectedRadioGenreRef.current].playlistId;

    let videoData: any = null;
    try {
      if (ytPlayerRef.current && ytPlayerRef.current.getVideoData) {
        videoData = ytPlayerRef.current.getVideoData();
      }
    } catch {
      // ignore
    }

    // Resolve authoritative index inside nativeIds (prefer video_id match over stale index)
    let resolvedIndex = currentIndex >= 0 && currentIndex < nativeIds.length ? currentIndex : -1;
    if (videoData?.video_id) {
      const idxById = nativeIds.indexOf(videoData.video_id);
      if (idxById !== -1) {
        resolvedIndex = idxById;
      }
    }
    if (resolvedIndex < 0 && nativeIds.length > 0) {
      resolvedIndex = Math.min(Math.max(0, currentVideoIndexRef.current), nativeIds.length - 1);
    }

    let missingActiveVideoId: string | null = null;

    setPlaylistVideos((prev) => {
      const prevById = new Map<string, RadioTrack>();
      for (const item of prev) {
        if (item?.videoId) prevById.set(item.videoId, item);
      }

      // Always align merged list directly to nativeIds order even if lengths match
      const merged: RadioTrack[] = nativeIds.map((id: string, i: number) => {
        const existing = prevById.get(id);
        if (existing) {
          return {
            ...existing,
            videoId: id,
            thumbnailUrl: isMatchingYoutubeThumb(existing.thumbnailUrl, id)
              ? existing.thumbnailUrl
              : getCanonicalYoutubeThumb(id),
          };
        }
        return {
          videoId: id,
          title: `Track ${i + 1}`,
          author: 'Unknown Artist',
          thumbnailUrl: getCanonicalYoutubeThumb(id),
        };
      });

      if (resolvedIndex >= 0 && merged[resolvedIndex]) {
        const target = merged[resolvedIndex];
        const videoIdForSlot =
          videoData?.video_id && nativeIds[resolvedIndex] === videoData.video_id
            ? videoData.video_id
            : target.videoId;
        const safeThumb = isMatchingYoutubeThumb(target.thumbnailUrl, videoIdForSlot)
          ? (target.thumbnailUrl as string)
          : getCanonicalYoutubeThumb(videoIdForSlot);

        if (videoData && videoData.title && !isPlaceholderTrackTitle(videoData.title) && (!videoData.video_id || videoData.video_id === videoIdForSlot)) {
          const updatedTrack: RadioTrack = {
            ...target,
            title: videoData.title,
            author: videoData.author || target.author || 'Scene Artist',
            videoId: videoIdForSlot,
            thumbnailUrl: safeThumb,
          };
          merged[resolvedIndex] = updatedTrack;

          persistSingleTrackMeta(currentPlaylistId, {
            videoId: updatedTrack.videoId,
            title: updatedTrack.title,
            author: updatedTrack.author || 'Scene Artist',
            thumbnailUrl: safeThumb,
          });
          getSupabaseAccessToken()
            .then((token) => {
              if (!token) return;
              authFetch(`/api/playlist/${currentPlaylistId}/tracks`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  videoId: updatedTrack.videoId,
                  title: updatedTrack.title,
                  author: updatedTrack.author || 'Scene Artist',
                  thumbnailUrl: safeThumb,
                }),
              }).catch(() => {});
            })
            .catch(() => {});
        } else if (isPlaceholderTrackTitle(merged[resolvedIndex].title)) {
          missingActiveVideoId = videoIdForSlot;
        }
      }
      return merged;
    });

    if (resolvedIndex >= 0) {
      setCurrentVideoIndex(resolvedIndex);
      currentVideoIndexRef.current = resolvedIndex;
    }

    // Immediately resolve metadata if the currently playing track is still a placeholder (e.g. Track 57)
    if (missingActiveVideoId) {
      const targetId = missingActiveVideoId;
      fetchDirectVideoOEmbed(targetId)
        .then((resolved) => {
          if (!resolved || isPlaceholderTrackTitle(resolved.title)) return;
          if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY) return;
          if (RADIO_PLAYLISTS[selectedRadioGenreRef.current]?.playlistId !== currentPlaylistId) return;
          persistSingleTrackMeta(currentPlaylistId, resolved);
          setPlaylistVideos((prev) =>
            prev.map((item) =>
              item.videoId === targetId
                ? {
                    ...item,
                    title: resolved.title,
                    author: resolved.author || item.author || 'Scene Artist',
                    thumbnailUrl: isMatchingYoutubeThumb(resolved.thumbnailUrl, targetId)
                      ? resolved.thumbnailUrl
                      : getCanonicalYoutubeThumb(targetId),
                  }
                : item
            )
          );
        })
        .catch(() => {});
    }
  };

  const initYoutubePlayer = (playlistId: string, startIndex?: number, startVideoId?: string) => {
    if (ytInitRetryTimerRef.current) {
      clearTimeout(ytInitRetryTimerRef.current);
      ytInitRetryTimerRef.current = null;
    }

    const win = window as any;
    const hostEl = typeof document !== 'undefined' ? document.getElementById('youtube-radio-player') : null;
    if (!win.YT || !win.YT.Player || !hostEl) {
      ytInitRetryTimerRef.current = setTimeout(() => {
        ytInitRetryTimerRef.current = null;
        initYoutubePlayer(playlistId, startIndex, startVideoId);
      }, 450);
      return;
    }

    isYtPlayerReadyRef.current = false;

    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      } catch (err) {
        console.warn('[RADIO PLAYER] Reusing player failed, destroying...', err);
      }
    }

    try {
      ytPlayerRef.current = new win.YT.Player('youtube-radio-player', {
        height: '100%',
        width: '100%',
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          enablejsapi: 1,
          playsinline: 1,
          origin: typeof window !== 'undefined' ? window.location.origin : undefined,
          listType: 'playlist',
          list: playlistId,
        },
        events: {
          onReady: () => {
            isYtPlayerReadyRef.current = true;
            if (ytPlayerRef.current) {
              try {
                if (radioVolumeRef.current === 0) {
                  ytPlayerRef.current.mute?.();
                } else {
                  ytPlayerRef.current.unMute?.();
                }
                ytPlayerRef.current.setVolume?.(radioVolumeRef.current);
              } catch {
                // ignore
              }
            }
            if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY) {
              const curTrack =
                playlistVideosRef.current[currentVideoIndexRef.current] || null;
              const targetVideoId = startVideoId || curTrack?.videoId;
              if (targetVideoId && ytPlayerRef.current) {
                try {
                  if (sceneRadioPlayingRef.current && typeof ytPlayerRef.current.loadVideoById === 'function') {
                    ytPlayerRef.current.loadVideoById(targetVideoId);
                  } else if (typeof ytPlayerRef.current.cueVideoById === 'function') {
                    ytPlayerRef.current.cueVideoById(targetVideoId);
                  }
                } catch (err) {
                  console.error('[RADIO PLAYER] Error loading mix opening track:', err);
                }
              }
              return;
            }
            if (ytPlayerRef.current && typeof ytPlayerRef.current.getPlaylist === 'function') {
              if (typeof ytPlayerRef.current.setShuffle === 'function') {
                ytPlayerRef.current.setShuffle(isShuffleRef.current);
              }
              const ids = ytPlayerRef.current.getPlaylist() || [];
              if (ids.length > 0) {
                let targetIndex = 0;
                if (!userSelectedTrackRef.current) {
                  targetIndex =
                    startIndex !== undefined && startIndex < ids.length
                      ? startIndex
                      : getRandomTrackIndex(ids.length);
                } else {
                  targetIndex = Math.min(currentVideoIndexRef.current, ids.length - 1);
                }
                syncPlaylistData(ids, targetIndex);
                enrichPlaylistBatch(playlistId, ids, ids[targetIndex]);

                if (sceneRadioPlayingRef.current) {
                  setTimeout(() => {
                    if (!sceneRadioPlayingRef.current || !ytPlayerRef.current) return;
                    try {
                      if (typeof ytPlayerRef.current.playVideoAt === 'function') {
                        ytPlayerRef.current.playVideoAt(targetIndex);
                      } else if (typeof ytPlayerRef.current.playVideo === 'function') {
                        ytPlayerRef.current.playVideo();
                      }
                    } catch (err) {
                      console.error('[RADIO PLAYER] Error auto-starting after onReady:', err);
                    }
                  }, 250);
                }
              } else if (sceneRadioPlayingRef.current) {
                const curTrack = playlistVideosRef.current[currentVideoIndexRef.current];
                try {
                  if (curTrack?.videoId && typeof ytPlayerRef.current.loadVideoById === 'function') {
                    ytPlayerRef.current.loadVideoById(curTrack.videoId);
                  } else if (typeof ytPlayerRef.current.playVideo === 'function') {
                    ytPlayerRef.current.playVideo();
                  }
                } catch (err) {
                  console.error('[RADIO PLAYER] Fallback onReady play failed:', err);
                }
              }
            } else if (sceneRadioPlayingRef.current && ytPlayerRef.current?.playVideo) {
              try {
                ytPlayerRef.current.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onStateChange: (event: any) => {
            if (event.data === 1) {
              userInitiatedPauseRef.current = false;
              sceneRadioPlayingRef.current = true;
              setSceneRadioPlaying(true);
              setRadioPlayerError(null);
              wasPlayingWhenHiddenRef.current = false;
              persistentAudioService.restoreCarrierMode();
              const activeTrack = playlistVideosRef.current[currentVideoIndexRef.current];
              if (activeTrack?.videoId && lastCountedPlayVideoIdRef.current !== activeTrack.videoId) {
                lastCountedPlayVideoIdRef.current = activeTrack.videoId;
                setTrackMetrics(recordTrackPlay(activeTrack));
              }
            } else if (event.data === 2) {
              if (!userInitiatedPauseRef.current && sceneRadioPlayingRef.current && !showVideoRef.current) {
                wasPlayingWhenHiddenRef.current = true;
                try {
                  ytPlayerRef.current?.playVideo?.();
                } catch {
                  // ignore
                }

                setTimeout(() => {
                  if (!userInitiatedPauseRef.current && sceneRadioPlayingRef.current) {
                    let ytState = -1;
                    try {
                      ytState = ytPlayerRef.current?.getPlayerState?.() ?? -1;
                    } catch {
                      // ignore
                    }
                    if (ytState !== 1) {
                      const curTrack = playlistVideosRef.current[currentVideoIndexRef.current];
                      const fallbackUrl = currentNativeStreamUrlRef.current || curTrack?.audioUrl;
                      if (fallbackUrl) {
                        persistentAudioService.activateNativeStreamFallback(
                          fallbackUrl,
                          radioVolumeRef.current / 100
                        );
                      } else if (curTrack) {
                        resolveNativeAudioStreamUrl(curTrack)
                          .then((url) => {
                            if (url && sceneRadioPlayingRef.current && !userInitiatedPauseRef.current) {
                              currentNativeStreamUrlRef.current = url;
                              persistentAudioService.activateNativeStreamFallback(
                                url,
                                radioVolumeRef.current / 100
                              );
                            }
                          })
                          .catch(() => {});
                      }
                    }
                  }
                }, 350);
                return;
              }
              wasPlayingWhenHiddenRef.current = false;
              sceneRadioPlayingRef.current = false;
              setSceneRadioPlaying(false);
            } else if (event.data === 0) {
              lastCountedPlayVideoIdRef.current = null;
              if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY) {
                const list = playlistVideosRef.current;
                if (list.length > 1) {
                  const curIdx = currentVideoIndexRef.current;
                  trackHistoryRef.current.push(curIdx);
                  if (trackHistoryRef.current.length > 25) trackHistoryRef.current.shift();
                  let nextIdx = (curIdx + 1) % list.length;
                  if (isShuffleRef.current && nextIdx === 0) {
                    const lastVideoId = list[curIdx]?.videoId;
                    const recentPlayedVideoIds = readRecentPlayedTrackIds(effectiveUserIdRef.current);
                    const reshuffled = buildSceneRadioQueue<RadioTrack>(
                      ALL_MIX_GENRE_KEY,
                      RADIO_PLAYLISTS,
                      FRONTEND_FALLBACK_PLAYLISTS as Record<string, RadioTrack[]>,
                      {
                        lastPlayedVideoId: lastVideoId,
                        recentPlayedVideoIds,
                        extraTracksByPlaylistId: extraTracksByPlaylistIdRef.current,
                      }
                    );
                    if (reshuffled.length > 0) {
                      setPlaylistVideos(reshuffled);
                      playlistVideosRef.current = reshuffled;
                      nextIdx = 0;
                    }
                  }
                  const nextTrack = playlistVideosRef.current[nextIdx];
                  setCurrentVideoIndex(nextIdx);
                  currentVideoIndexRef.current = nextIdx;
                  if (nextTrack?.videoId) {
                    setTimeout(() => {
                      ytPlayerRef.current?.loadVideoById?.(nextTrack.videoId);
                    }, 200);
                  }
                }
                return;
              }
              if (!userSelectedTrackRef.current) {
                if (ytPlayerRef.current && typeof ytPlayerRef.current.getPlaylist === 'function') {
                  const ids = ytPlayerRef.current.getPlaylist() || [];
                  if (ids.length > 1) {
                    const currentIdx =
                      ytPlayerRef.current.getPlaylistIndex() ?? currentVideoIndexRef.current;
                    trackHistoryRef.current.push(currentIdx);
                    if (trackHistoryRef.current.length > 25) trackHistoryRef.current.shift();
                    const nextRandIdx = drawNextDeckIndex(
                      ids.length,
                      currentIdx,
                      singleGenreShuffleDeckRef.current
                    );
                    setTimeout(() => {
                      ytPlayerRef.current?.playVideoAt?.(nextRandIdx);
                    }, 300);
                  } else if (typeof ytPlayerRef.current.nextVideo === 'function') {
                    ytPlayerRef.current.nextVideo();
                  }
                }
              }
            }

            if (
              selectedRadioGenreRef.current !== ALL_MIX_GENRE_KEY &&
              ytPlayerRef.current &&
              typeof ytPlayerRef.current.getPlaylist === 'function'
            ) {
              const nativeIds = ytPlayerRef.current.getPlaylist() || [];
              const nativeIndex = ytPlayerRef.current.getPlaylistIndex();
              if (nativeIds.length > 0) {
                syncPlaylistData(nativeIds, nativeIndex);
              }
            }
          },
          onError: (event: any) => {
            const errorMsg = formatYoutubeEmbedError(event?.data);
            setRadioPlayerError(errorMsg);
            clearAutoSkipTimer();
            let remaining = AUTO_SKIP_COUNTDOWN_SECONDS;
            setAutoSkipCountdown(remaining);

            autoSkipIntervalRef.current = setInterval(() => {
              remaining -= 1;
              if (remaining > 0) {
                setAutoSkipCountdown(remaining);
                return;
              }
              clearAutoSkipTimer();
              if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY) {
                const list = playlistVideosRef.current;
                if (list.length > 1) {
                  const nextIdx = pickNextRotatedTrackIndex(list, currentVideoIndexRef.current);
                  const nextTrack = list[nextIdx];
                  setCurrentVideoIndex(nextIdx);
                  currentVideoIndexRef.current = nextIdx;
                  if (nextTrack?.videoId) {
                    ytPlayerRef.current?.loadVideoById?.(nextTrack.videoId);
                  }
                }
                setTimeout(() => setRadioPlayerError(null), 600);
                return;
              }
              if (
                !userSelectedTrackRef.current &&
                ytPlayerRef.current &&
                typeof ytPlayerRef.current.getPlaylist === 'function'
              ) {
                const ids = ytPlayerRef.current.getPlaylist() || [];
                if (ids.length > 1 && typeof ytPlayerRef.current.playVideoAt === 'function') {
                  const curIdx =
                    ytPlayerRef.current.getPlaylistIndex() ?? currentVideoIndexRef.current;
                  const nextRandIdx = drawNextDeckIndex(
                    ids.length,
                    curIdx,
                    singleGenreShuffleDeckRef.current
                  );
                  ytPlayerRef.current.playVideoAt(nextRandIdx);
                } else if (typeof ytPlayerRef.current.nextVideo === 'function') {
                  ytPlayerRef.current.nextVideo();
                }
              } else if (ytPlayerRef.current && typeof ytPlayerRef.current.nextVideo === 'function') {
                ytPlayerRef.current.nextVideo();
              }
              setTimeout(() => setRadioPlayerError(null), 600);
            }, 1000);
          },
        },
      });
    } catch (e) {
      console.error('[RADIO PLAYER] Error initializing YT Player:', e);
    }
  };

  const clearAutoSkipTimer = useCallback(() => {
    if (autoSkipIntervalRef.current) {
      clearInterval(autoSkipIntervalRef.current);
      autoSkipIntervalRef.current = null;
    }
    setAutoSkipCountdown(null);
  }, []);

  useEffect(() => {
    return () => {
      if (autoSkipIntervalRef.current) {
        clearInterval(autoSkipIntervalRef.current);
        autoSkipIntervalRef.current = null;
      }
    };
  }, []);

  const handleOpenRestrictedOnYoutube = useCallback(() => {
    clearAutoSkipTimer();
    userInitiatedPauseRef.current = true;
    sceneRadioPlayingRef.current = false;
    setSceneRadioPlaying(false);
    try {
      ytPlayerRef.current?.pauseVideo?.();
    } catch {
      // ignore
    }
    persistentAudioService.pause();
  }, [clearAutoSkipTimer]);

  const pauseVideoVault = useCallback(() => {
    clearAutoSkipTimer();
    if (!sceneRadioPlayingRef.current) return;
    userInitiatedPauseRef.current = true;
    sceneRadioPlayingRef.current = false;
    setSceneRadioPlaying(false);
    try {
      ytPlayerRef.current?.pauseVideo?.();
    } catch (err) {
      console.error('[RADIO PLAYER] Error pausing YT player:', err);
    }
    persistentAudioService.pause();
    try {
      (window as any).NexusNativeAudio?.pauseForegroundAudio?.();
    } catch {
      // ignore
    }
  }, [clearAutoSkipTimer]);

  const togglePlayPause = useCallback(() => {
    clearAutoSkipTimer();
    hasUserInteractedWithRadio.current = true;
    const wasPlaying = sceneRadioPlayingRef.current;

    if (wasPlaying) {
      pauseVideoVault();
      return;
    }

    // Starting playback
    userInitiatedPauseRef.current = false;
    markSceneRadioUserActive(3000);
    sceneRadioPlayingRef.current = true;
    setSceneRadioPlaying(true);

    if (!ytPlayerRef.current || typeof ytPlayerRef.current.playVideo !== 'function') {
      const curTrack = playlistVideosRef.current[currentVideoIndexRef.current];
      const playlistId = getStationDescriptor(selectedRadioGenreRef.current, curTrack).playlistId;
      showToast('Connecting Scene Radio stream...');
      initYoutubePlayer(playlistId, currentVideoIndexRef.current, curTrack?.videoId);
      return;
    }

    if (!isYtPlayerReadyRef.current) {
      showToast('Player warming up — starting stream...');
      return;
    }

    try {
      if (radioVolumeRef.current === 0) {
        ytPlayerRef.current.mute?.();
      } else {
        ytPlayerRef.current.unMute?.();
      }
      ytPlayerRef.current.setVolume?.(radioVolumeRef.current);
      ytPlayerRef.current.playVideo();

      if (persistentAudioService.isPlayingNativeFallback()) {
        persistentAudioService.resume();
      }
    } catch (err) {
      console.error('[RADIO PLAYER] Error calling play on YT player:', err);
      const curTrack = playlistVideosRef.current[currentVideoIndexRef.current];
      const fallbackUrl = currentNativeStreamUrlRef.current || curTrack?.audioUrl;
      if (fallbackUrl) {
        persistentAudioService.activateNativeStreamFallback(
          fallbackUrl,
          radioVolumeRef.current / 100
        );
        showToast('Switched to backup audio stream');
      } else {
        showToast('Player not ready — reconnecting Scene Radio...');
        const playlistId = getStationDescriptor(selectedRadioGenreRef.current, curTrack).playlistId;
        initYoutubePlayer(playlistId, currentVideoIndexRef.current, curTrack?.videoId);
      }
    }
  }, [showToast]);

  const handleNextSong = useCallback(() => {
    clearAutoSkipTimer();
    setRadioPlayerError(null);
    hasUserInteractedWithRadio.current = true;
    userInitiatedPauseRef.current = false;
    sceneRadioPlayingRef.current = true;
    setSceneRadioPlaying(true);
    markSceneRadioUserActive(3000);
    const list = playlistVideosRef.current;

    if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY && list.length > 0) {
      const curIdx = currentVideoIndexRef.current;
      trackHistoryRef.current.push(curIdx);
      if (trackHistoryRef.current.length > 25) trackHistoryRef.current.shift();

      let nextIdx = (curIdx + 1) % list.length;
      if (isShuffleRef.current && nextIdx === 0 && list.length > 1) {
        const lastVideoId = list[curIdx]?.videoId;
        const recentPlayedVideoIds = readRecentPlayedTrackIds(effectiveUserIdRef.current);
        const reshuffled = buildSceneRadioQueue<RadioTrack>(
          ALL_MIX_GENRE_KEY,
          RADIO_PLAYLISTS,
          FRONTEND_FALLBACK_PLAYLISTS as Record<string, RadioTrack[]>,
          {
            lastPlayedVideoId: lastVideoId,
            recentPlayedVideoIds,
            extraTracksByPlaylistId: extraTracksByPlaylistIdRef.current,
          }
        );
        if (reshuffled.length > 0) {
          setPlaylistVideos(reshuffled);
          playlistVideosRef.current = reshuffled;
          nextIdx = 0;
        }
      }

      const nextTrack = playlistVideosRef.current[nextIdx];
      setCurrentVideoIndex(nextIdx);
      currentVideoIndexRef.current = nextIdx;
      if (nextTrack?.videoId && typeof ytPlayerRef.current?.loadVideoById === 'function') {
        ytPlayerRef.current.loadVideoById(nextTrack.videoId);
      }
      return;
    }

    if (!userSelectedTrackRef.current && list.length > 1) {
      trackHistoryRef.current.push(currentVideoIndexRef.current);
      if (trackHistoryRef.current.length > 25) trackHistoryRef.current.shift();

      const nextIdx = drawNextDeckIndex(
        list.length,
        currentVideoIndexRef.current,
        singleGenreShuffleDeckRef.current
      );
      setCurrentVideoIndex(nextIdx);
      currentVideoIndexRef.current = nextIdx;
      if (ytPlayerRef.current) {
        if (typeof ytPlayerRef.current.getPlaylist === 'function') {
          const ids = ytPlayerRef.current.getPlaylist() || [];
          const targetId = list[nextIdx]?.videoId;
          const idxInYt = ids.indexOf(targetId);
          if (idxInYt !== -1 && typeof ytPlayerRef.current.playVideoAt === 'function') {
            ytPlayerRef.current.playVideoAt(idxInYt);
            return;
          }
        }
        if (typeof ytPlayerRef.current.playVideoAt === 'function') {
          ytPlayerRef.current.playVideoAt(nextIdx);
          return;
        }
      }
    } else {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.nextVideo === 'function') {
        ytPlayerRef.current.nextVideo();
      } else {
        setCurrentVideoIndex((prevIndex) => (prevIndex + 1) % Math.max(list.length, 1));
      }
    }
  }, []);

  const handlePrevSong = useCallback(() => {
    clearAutoSkipTimer();
    setRadioPlayerError(null);
    hasUserInteractedWithRadio.current = true;
    userInitiatedPauseRef.current = false;
    sceneRadioPlayingRef.current = true;
    setSceneRadioPlaying(true);
    markSceneRadioUserActive(3000);
    const list = playlistVideosRef.current;

    if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY && list.length > 0) {
      const prevIdx =
        trackHistoryRef.current.length > 0
          ? Math.min(trackHistoryRef.current.pop()!, list.length - 1)
          : (currentVideoIndexRef.current - 1 + list.length) % list.length;
      const prevTrack = list[prevIdx];
      setCurrentVideoIndex(prevIdx);
      currentVideoIndexRef.current = prevIdx;
      if (prevTrack?.videoId && typeof ytPlayerRef.current?.loadVideoById === 'function') {
        ytPlayerRef.current.loadVideoById(prevTrack.videoId);
      }
      return;
    }

    if (!userSelectedTrackRef.current && list.length > 1) {
      const prevIdx =
        trackHistoryRef.current.length > 0
          ? trackHistoryRef.current.pop()!
          : getRandomTrackIndex(list.length, currentVideoIndexRef.current);
      setCurrentVideoIndex(prevIdx);
      currentVideoIndexRef.current = prevIdx;
      if (ytPlayerRef.current) {
        if (typeof ytPlayerRef.current.getPlaylist === 'function') {
          const ids = ytPlayerRef.current.getPlaylist() || [];
          const targetId = list[prevIdx]?.videoId;
          const idxInYt = ids.indexOf(targetId);
          if (idxInYt !== -1 && typeof ytPlayerRef.current.playVideoAt === 'function') {
            ytPlayerRef.current.playVideoAt(idxInYt);
            return;
          }
        }
        if (typeof ytPlayerRef.current.playVideoAt === 'function') {
          ytPlayerRef.current.playVideoAt(prevIdx);
          return;
        }
      }
    } else {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.previousVideo === 'function') {
        ytPlayerRef.current.previousVideo();
      } else {
        setCurrentVideoIndex(
          (prevIndex) => (prevIndex - 1 + Math.max(list.length, 1)) % Math.max(list.length, 1)
        );
      }
    }
  }, []);

  // Pre-resolve native audio stream URL for current track (does NOT depend on radioVolume)
  useEffect(() => {
    let active = true;
    const curTrack = playlistVideos[currentVideoIndex];
    if (!curTrack) {
      currentNativeStreamUrlRef.current = null;
      return;
    }
    currentNativeStreamUrlRef.current = curTrack.audioUrl || null;
    resolveNativeAudioStreamUrl(curTrack)
      .then((url) => {
        if (active && url) {
          currentNativeStreamUrlRef.current = url;
          if (
            sceneRadioPlayingRef.current &&
            (persistentAudioService.isPlayingNativeFallback() ||
              (typeof document !== 'undefined' && document.hidden))
          ) {
            let ytState = -1;
            try {
              ytState = ytPlayerRef.current?.getPlayerState?.() ?? -1;
            } catch {
              // ignore
            }
            if (ytState !== 1) {
              persistentAudioService.activateNativeStreamFallback(
                url,
                radioVolumeRef.current / 100
              );
            }
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentVideoIndex, playlistVideos, selectedRadioGenre]);

  // Synchronize playback state with persistentAudioService & window.NexusNativeAudio
  useEffect(() => {
    const curTrack = playlistVideos[currentVideoIndex];
    const genreName = getStationDescriptor(selectedRadioGenre, curTrack)?.name || 'Scene Radio';
    const title = curTrack?.title || `${genreName} Radio Track`;
    const artist = curTrack?.author || `Nexus Radio (${genreName})`;
    const artwork = resolveTrackArtworkUrl(curTrack);
    const nativeBridge = typeof window !== 'undefined' ? (window as any).NexusNativeAudio : null;

    if (sceneRadioPlaying) {
      const isStartingOrStationChange =
        !prevPlayingRef.current || prevGenreRef.current !== selectedRadioGenre;
      try {
        if (nativeBridge) {
          nativeBridge.setAudioActive?.(true);
          if (isStartingOrStationChange) {
            if (typeof nativeBridge.startForegroundAudioWithArtwork === 'function') {
              nativeBridge.startForegroundAudioWithArtwork(title, artist, genreName, artwork);
            } else if (typeof nativeBridge.startForegroundAudio === 'function') {
              nativeBridge.startForegroundAudio(title, artist, genreName);
            }
          } else if (typeof nativeBridge.updateMetadataWithArtwork === 'function') {
            nativeBridge.updateMetadataWithArtwork(title, artist, genreName, artwork);
          } else if (typeof nativeBridge.updateMetadata === 'function') {
            nativeBridge.updateMetadata(title, artist);
          } else if (typeof nativeBridge.startForegroundAudio === 'function') {
            nativeBridge.startForegroundAudio(title, artist, genreName);
          }
        }
      } catch {
        // ignore native bridge errors on web
      }

      persistentAudioService.play(
        {
          id: curTrack?.videoId || `radio_${selectedRadioGenre}_${currentVideoIndex}`,
          title,
          artist,
          album: 'Scene Radio',
          genre: genreName,
          artworkUrl: artwork,
          audioUrl: curTrack?.audioUrl || getSilentAudioCarrier(),
          fallbackStreamUrl: currentNativeStreamUrlRef.current || undefined,
          isLiveStream: true,
        },
        {
          onNext: () => handleNextSong(),
          onPrevious: () => handlePrevSong(),
          onPlay: () => {
            if (!sceneRadioPlayingRef.current) togglePlayPause();
          },
          onPause: () => {
            if (sceneRadioPlayingRef.current) togglePlayPause();
          },
        }
      );
    } else if (prevPlayingRef.current) {
      persistentAudioService.pause();
      try {
        nativeBridge?.pauseForegroundAudio?.();
      } catch {
        // ignore
      }
    }

    prevPlayingRef.current = sceneRadioPlaying;
    prevGenreRef.current = selectedRadioGenre;
  }, [
    sceneRadioPlaying,
    currentVideoIndex,
    playlistVideos,
    selectedRadioGenre,
    handleNextSong,
    handlePrevSong,
    togglePlayPause,
  ]);

  // Stop foreground audio and clear pending init retries on component unmount
  useEffect(() => {
    return () => {
      if (ytInitRetryTimerRef.current) {
        clearTimeout(ytInitRetryTimerRef.current);
        ytInitRetryTimerRef.current = null;
      }
      try {
        (window as any).NexusNativeAudio?.stopForegroundAudio?.();
      } catch {
        // ignore
      }
    };
  }, []);

  // Native audio interruption & transport listener (no radioVolume dep!)
  useEffect(() => {
    const handleNativeInterruption = (e: any) => {
      const action = e.detail?.action;

      if (action === 'pause' && sceneRadioPlayingRef.current) {
        if (isSceneRadioImmune()) return;
        userInitiatedPauseRef.current = true;
        sceneRadioPlayingRef.current = false;
        try {
          ytPlayerRef.current?.pauseVideo?.();
        } catch {
          // ignore
        }
        persistentAudioService.pause();
        try {
          (window as any).NexusNativeAudio?.pauseForegroundAudio?.();
        } catch {
          // ignore
        }
        setSceneRadioPlaying(false);
      } else if ((action === 'resume' || action === 'play') && !sceneRadioPlayingRef.current) {
        userInitiatedPauseRef.current = false;
        sceneRadioPlayingRef.current = true;
        markSceneRadioUserActive(3000);
        setSceneRadioPlaying(true);
        try {
          ytPlayerRef.current?.playVideo?.();
        } catch {
          // ignore
        }
        if (typeof document !== 'undefined' && document.hidden && currentNativeStreamUrlRef.current) {
          persistentAudioService.activateNativeStreamFallback(
            currentNativeStreamUrlRef.current,
            radioVolumeRef.current / 100
          );
        } else {
          persistentAudioService.resume();
        }
      } else if (action === 'next') {
        handleNextSong();
      } else if (action === 'previous') {
        handlePrevSong();
      } else if (action === 'seek') {
        const seekSec = Math.max(0, (Number(e.detail?.positionMs) || 0) / 1000);
        setCurrentTime(seekSec);
        if (persistentAudioService.isPlayingNativeFallback()) {
          persistentAudioService.seek(seekSec);
        } else {
          try {
            ytPlayerRef.current?.seekTo?.(seekSec, true);
          } catch {
            // ignore
          }
        }
      } else if (action === 'stop') {
        userInitiatedPauseRef.current = true;
        sceneRadioPlayingRef.current = false;
        try {
          ytPlayerRef.current?.pauseVideo?.();
        } catch {
          // ignore
        }
        persistentAudioService.stop();
        try {
          (window as any).NexusNativeAudio?.stopForegroundAudio?.();
        } catch {
          // ignore
        }
        setSceneRadioPlaying(false);
      }
    };

    window.addEventListener('nexus_native_audio_interruption', handleNativeInterruption);
    return () => {
      window.removeEventListener('nexus_native_audio_interruption', handleNativeInterruption);
    };
  }, [handleNextSong, handlePrevSong]);

  // Keep audio playback seamless across visibility / background transitions
  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden && sceneRadioPlayingRef.current && !userInitiatedPauseRef.current) {
        try {
          (window as any).NexusNativeAudio?.setAudioActive?.(true);
          ytPlayerRef.current?.playVideo?.();
        } catch {
          // ignore
        }

        setTimeout(() => {
          if (
            typeof document !== 'undefined' &&
            document.hidden &&
            sceneRadioPlayingRef.current &&
            !userInitiatedPauseRef.current
          ) {
            let ytState = -1;
            try {
              ytState = ytPlayerRef.current?.getPlayerState?.() ?? -1;
            } catch {
              // ignore
            }
            if (ytState !== 1) {
              const curTrack = playlistVideosRef.current[currentVideoIndexRef.current];
              const fallbackUrl = currentNativeStreamUrlRef.current || curTrack?.audioUrl;
              if (fallbackUrl) {
                persistentAudioService.activateNativeStreamFallback(
                  fallbackUrl,
                  radioVolumeRef.current / 100
                );
              } else if (curTrack) {
                resolveNativeAudioStreamUrl(curTrack)
                  .then((url) => {
                    if (url && sceneRadioPlayingRef.current && !userInitiatedPauseRef.current) {
                      currentNativeStreamUrlRef.current = url;
                      persistentAudioService.activateNativeStreamFallback(
                        url,
                        radioVolumeRef.current / 100
                      );
                    }
                  })
                  .catch(() => {});
              }
            }
          }
        }, 400);
      } else if (
        !document.hidden &&
        (wasPlayingWhenHiddenRef.current || sceneRadioPlayingRef.current) &&
        !userInitiatedPauseRef.current
      ) {
        if (ytPlayerRef.current && typeof ytPlayerRef.current.getPlayerState === 'function') {
          const state = ytPlayerRef.current.getPlayerState();
          if (state !== 1 && typeof ytPlayerRef.current.playVideo === 'function') {
            try {
              ytPlayerRef.current.playVideo();
            } catch {
              // ignore
            }
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('blur', handleVisibilityOrFocus);
    window.addEventListener('pagehide', handleVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('blur', handleVisibilityOrFocus);
      window.removeEventListener('pagehide', handleVisibilityOrFocus);
    };
  }, []);

  // Select a specific track from queue
  const handleSelectSpecificTrack = useCallback((video: RadioTrack & { originalIndex: number }) => {
    clearAutoSkipTimer();
    setRadioPlayerError(null);
    hasUserInteractedWithRadio.current = true;
    userInitiatedPauseRef.current = false;
    sceneRadioPlayingRef.current = true;
    markSceneRadioUserActive(3000);
    setUserSelectedTrack(true);
    userSelectedTrackRef.current = true;
    setIsShuffle(false);
    isShuffleRef.current = false;
    setSceneRadioPlaying(true);
    setCurrentVideoIndex(video.originalIndex);
    currentVideoIndexRef.current = video.originalIndex;

    if (ytPlayerRef.current) {
      if (selectedRadioGenreRef.current === ALL_MIX_GENRE_KEY) {
        if (video.videoId && typeof ytPlayerRef.current.loadVideoById === 'function') {
          ytPlayerRef.current.loadVideoById(video.videoId);
        }
        return;
      }
      if (typeof ytPlayerRef.current.getPlaylist === 'function') {
        const playlistIds = ytPlayerRef.current.getPlaylist() || [];
        const targetIndex = playlistIds.indexOf(video.videoId);
        if (targetIndex !== -1 && typeof ytPlayerRef.current.playVideoAt === 'function') {
          ytPlayerRef.current.playVideoAt(targetIndex);
          return;
        }
      }
      ytPlayerRef.current.playVideoAt?.(video.originalIndex);
    }
  }, []);

  const toggleShuffleMode = useCallback(() => {
    setIsShuffle((prev) => {
      const nextShuffle = !prev;
      isShuffleRef.current = nextShuffle;
      setUserSelectedTrack(!nextShuffle);
      userSelectedTrackRef.current = !nextShuffle;
      if (ytPlayerRef.current && typeof ytPlayerRef.current.setShuffle === 'function') {
        try {
          ytPlayerRef.current.setShuffle(nextShuffle);
        } catch {
          // ignore
        }
      }
      return nextShuffle;
    });
  }, []);

  const handleSelectGenre = useCallback(
    (genreKey: RadioGenreSelection) => {
      if (selectedRadioGenre !== genreKey) {
        clearAutoSkipTimer();
        setRadioPlayerError(null);
        hasUserInteractedWithRadio.current = true;
        markSceneRadioUserActive(3000);
        trackHistoryRef.current = [];
        singleGenreShuffleDeckRef.current = [];
        setUserSelectedTrack(false);
        userSelectedTrackRef.current = false;
        setIsShuffle(true);
        isShuffleRef.current = true;
        setSelectedRadioGenre(genreKey);
      }
    },
    [selectedRadioGenre, clearAutoSkipTimer]
  );

  const handleTuckToMiniPill = useCallback(() => {
    setIsRadioExpanded(false);
    setShowVideo(false);
    setIsTucked(true);
    setUserForceUntucked(false);
  }, []);

  const handleHideRadio = useCallback(() => {
    setIsRadioExpanded(false);
    setShowVideo(false);
    if (sceneRadioPlayingRef.current) {
      userInitiatedPauseRef.current = true;
      sceneRadioPlayingRef.current = false;
      try {
        ytPlayerRef.current?.pauseVideo?.();
      } catch {
        // ignore
      }
      persistentAudioService.pause();
      try {
        (window as any).NexusNativeAudio?.pauseForegroundAudio?.();
      } catch {
        // ignore
      }
      setSceneRadioPlaying(false);
    }
    setShowSceneRadio(false);
    showToast('Scene Radio hidden');
  }, [setShowSceneRadio, showToast]);

  const handleRestoreFromPill = useCallback(() => {
    setIsTucked(false);
    setUserForceUntucked(true);
    // On non-Social portals, tapping the mini-pill opens the sheet directly so it never blocks the bottom nav dock
    if (activeTab !== 'social' && activeTab !== 'feed') {
      setIsRadioExpanded(true);
    }
  }, [activeTab]);

  // Load Fisher-Yates shuffled seed (cross-playlist mix when 'all', locked when single subgenre)
  useEffect(() => {
    let active = true;
    const lastPlayedVideoId = readLastPlayedTrackId(effectiveUserIdRef.current);
    const recentPlayedVideoIds = readRecentPlayedTrackIds(effectiveUserIdRef.current);
    singleGenreShuffleDeckRef.current = [];

    // Seed extraTracksByPlaylistIdRef synchronously from any locally cached full playlists
    const syncExtra: Record<string, RadioTrack[]> = { ...extraTracksByPlaylistIdRef.current };
    for (const [genreKey, station] of Object.entries(RADIO_PLAYLISTS)) {
      const cached = getCachedPlaylistTracksSync(station.playlistId);
      if (cached.length > (syncExtra[station.playlistId]?.length || 0)) {
        syncExtra[station.playlistId] = cached.map((t) => ({
          ...t,
          genreKey: genreKey as RadioGenreKey,
          playlistId: station.playlistId,
        }));
      }
    }
    extraTracksByPlaylistIdRef.current = syncExtra;

    setPlaylistVideos([]);

    const seedVideos = buildSceneRadioQueue<RadioTrack>(
      selectedRadioGenre,
      RADIO_PLAYLISTS,
      FRONTEND_FALLBACK_PLAYLISTS as Record<string, RadioTrack[]>,
      {
        lastPlayedVideoId,
        recentPlayedVideoIds,
        extraTracksByPlaylistId: extraTracksByPlaylistIdRef.current,
      }
    );
    const safeSeed: RadioTrack[] =
      seedVideos.length > 0
        ? seedVideos
        : [
            {
              videoId: 'JCN8qkWVu1w',
              title: 'Scene Radio Stream',
              author: 'Scene Artist',
              thumbnailUrl: 'https://img.youtube.com/vi/JCN8qkWVu1w/hqdefault.jpg',
              playlistId: RADIO_PLAYLISTS.brutal.playlistId,
            },
          ];

    const openingTrack = safeSeed[0];
    const playlistId =
      selectedRadioGenre === ALL_MIX_GENRE_KEY
        ? openingTrack.playlistId || RADIO_PLAYLISTS.brutal.playlistId
        : RADIO_PLAYLISTS[selectedRadioGenre].playlistId;

    setCurrentVideoIndex(0);
    currentVideoIndexRef.current = 0;
    setPlaylistVideos(safeSeed);
    playlistVideosRef.current = safeSeed;

    initYoutubePlayer(playlistId, 0, openingTrack?.videoId);

    if (selectedRadioGenre === ALL_MIX_GENRE_KEY) {
      // Cross-playlist Mix starts immediately from cached/fallback pool,
      // then hydrates all 9 full playlists (700+ songs) without interrupting playback.
      setIsLoadingPlaylist(false);
      setRadioPlayerError(null);

      const hydrateAllPlaylists = async () => {
        const entries = Object.entries(RADIO_PLAYLISTS) as Array<
          [RadioGenreKey, (typeof RADIO_PLAYLISTS)[RadioGenreKey]]
        >;
        const results = await Promise.allSettled(
          entries.map(async ([genreKey, station]) => {
            const tracks = await getPlaylistTracksResilient(station.playlistId);
            return { genreKey, playlistId: station.playlistId, tracks };
          })
        );
        if (!active) return;

        let grewPool = false;
        const nextExtra: Record<string, RadioTrack[]> = { ...extraTracksByPlaylistIdRef.current };
        for (const result of results) {
          if (result.status !== 'fulfilled') continue;
          const { genreKey, playlistId: pid, tracks } = result.value;
          if (!Array.isArray(tracks) || tracks.length === 0) continue;
          const prevLen = nextExtra[pid]?.length || 0;
          if (tracks.length > prevLen) {
            nextExtra[pid] = tracks.map((t) => ({
              ...t,
              genreKey,
              playlistId: pid,
            }));
            grewPool = true;
          }
        }
        extraTracksByPlaylistIdRef.current = nextExtra;

        const currentQueue = playlistVideosRef.current;
        const rebuilt = buildSceneRadioQueue<RadioTrack>(
          ALL_MIX_GENRE_KEY,
          RADIO_PLAYLISTS,
          FRONTEND_FALLBACK_PLAYLISTS as Record<string, RadioTrack[]>,
          {
            lastPlayedVideoId: readLastPlayedTrackId(effectiveUserIdRef.current),
            recentPlayedVideoIds: readRecentPlayedTrackIds(effectiveUserIdRef.current),
            extraTracksByPlaylistId: nextExtra,
          }
        );

        if (!grewPool && rebuilt.length <= currentQueue.length) return;
        if (rebuilt.length === 0) return;

        const isActiveSession =
          sceneRadioPlayingRef.current ||
          hasUserInteractedWithRadio.current ||
          userSelectedTrackRef.current;
        const activeTrack = currentQueue[currentVideoIndexRef.current];

        if (isActiveSession && activeTrack?.videoId) {
          // Keep the currently playing track locked at index 0 so audio never skips
          const withoutActive = rebuilt.filter((t) => t.videoId !== activeTrack.videoId);
          const mergedQueue = [activeTrack, ...withoutActive];
          setPlaylistVideos(mergedQueue);
          playlistVideosRef.current = mergedQueue;
          setCurrentVideoIndex(0);
          currentVideoIndexRef.current = 0;
        } else {
          setPlaylistVideos(rebuilt);
          playlistVideosRef.current = rebuilt;
          setCurrentVideoIndex(0);
          currentVideoIndexRef.current = 0;
        }
      };

      void hydrateAllPlaylists();

      return () => {
        active = false;
        if (ytInitRetryTimerRef.current) {
          clearTimeout(ytInitRetryTimerRef.current);
          ytInitRetryTimerRef.current = null;
        }
      };
    }

    const fetchPlaylist = async () => {
      setIsLoadingPlaylist(true);
      setRadioPlayerError(null);
      try {
        const tracks = await getPlaylistTracksResilient(playlistId);
        if (active && tracks && tracks.length > 0) {
          let ytNativeIds: string[] = [];
          try {
            if (ytPlayerRef.current && typeof ytPlayerRef.current.getPlaylist === 'function') {
              ytNativeIds = ytPlayerRef.current.getPlaylist() || [];
            }
          } catch {
            ytNativeIds = [];
          }

          if (ytNativeIds.length > 0) {
            // Player already synced native playlist order — merge metadata by videoId instead of clobbering order/index
            const fetchedById = new Map<string, RadioTrack>();
            for (const ft of tracks) {
              if (ft?.videoId) fetchedById.set(ft.videoId, ft);
            }
            setPlaylistVideos((prev) => {
              const prevById = new Map<string, RadioTrack>();
              for (const pt of prev) {
                if (pt?.videoId) prevById.set(pt.videoId, pt);
              }
              return ytNativeIds.map((id, idx) => {
                const prevT = prevById.get(id);
                const fetchedT = fetchedById.get(id);
                const fetchedHasTitle = fetchedT?.title && !isPlaceholderTrackTitle(fetchedT.title);
                const prevHasTitle = prevT?.title && !isPlaceholderTrackTitle(prevT.title);
                const title = prevHasTitle
                  ? prevT!.title
                  : fetchedHasTitle
                  ? fetchedT!.title
                  : prevT?.title || fetchedT?.title || `Track ${idx + 1}`;
                const author =
                  prevHasTitle && prevT?.author && prevT.author !== 'Unknown Artist'
                    ? prevT.author
                    : fetchedT?.author || prevT?.author || 'Unknown Artist';
                const rawThumb = (prevHasTitle ? prevT?.thumbnailUrl : fetchedT?.thumbnailUrl) || fetchedT?.thumbnailUrl || prevT?.thumbnailUrl;
                return {
                  ...(fetchedT || {}),
                  ...(prevT || {}),
                  videoId: id,
                  genreKey: selectedRadioGenre,
                  playlistId,
                  title,
                  author,
                  thumbnailUrl: isMatchingYoutubeThumb(rawThumb, id)
                    ? (rawThumb as string)
                    : getCanonicalYoutubeThumb(id),
                };
              });
            });
          } else {
            const shuffledTracks = fisherYatesShuffle(
              tracks.map((t) => ({ ...t, genreKey: selectedRadioGenre, playlistId }))
            );
            setPlaylistVideos(shuffledTracks);
            playlistVideosRef.current = shuffledTracks;
            if (!userSelectedTrackRef.current) {
              setCurrentVideoIndex(0);
              currentVideoIndexRef.current = 0;
            }
          }
        }
      } catch (err: any) {
        console.info('[RADIO PLAYER] Using cached fallback radio playlist:', err?.message || err);
      } finally {
        if (active) setIsLoadingPlaylist(false);
      }
    };

    fetchPlaylist();
    return () => {
      active = false;
      if (ytInitRetryTimerRef.current) {
        clearTimeout(ytInitRetryTimerRef.current);
        ytInitRetryTimerRef.current = null;
      }
    };
  }, [selectedRadioGenre]);

  const isSocialPortal = activeTab === 'social' || activeTab === 'feed';
  const effectiveSubTab = syncedSubTab || socialSubTab;
  const effectiveSelectedChatId = syncedChatId || selectedChatId;

  const isHiddenForClips = shouldHideSceneRadioForClips({
    activeTab,
    socialSubTab: effectiveSubTab,
    isClipsActive: isClipsViewMounted,
  });

  useEffect(() => {
    if (isHiddenForClips) {
      setShowVideo(false);
      setIsRadioExpanded(false);
    }
  }, [isHiddenForClips]);

  // Auto-tuck on non-Social portals (so playback persists across portals without colliding with AppNavigationBar)
  // as well as Reels/Clips and Messages inside Social.
  const isContextAutoTucked =
    !isSocialPortal ||
    effectiveSubTab === 'reels' ||
    effectiveSubTab === 'clips' ||
    effectiveSubTab === 'messages' ||
    Boolean(effectiveSelectedChatId);

  const isAutoTucked = isTucked || (isContextAutoTucked && !userForceUntucked);
  const activeStation = getStationDescriptor(selectedRadioGenre, currentTrack);
  const youtubeWatchUrl = currentTrack?.videoId
    ? `https://www.youtube.com/watch?v=${currentTrack.videoId}&list=${activeStation?.playlistId || ''}`
    : null;

  return {
    theme,
    effectiveUserId,
    effectiveUserHandle,
    showSceneRadio,
    setShowSceneRadio,
    isSocialPortal,
    isAutoTucked,
    isHiddenForClips,
    isRadioExpanded,
    setIsRadioExpanded,
    traysHiddenOnMobile: syncedTraysHidden && isSocialPortal,
    sceneRadioPlaying,
    pauseToastMessage,
    selectedRadioGenre,
    activeStation,
    playlistVideos,
    currentVideoIndex,
    currentTrack,
    parsedArtistName,
    youtubeWatchUrl,
    isLoadingPlaylist,
    radioPlayerError,
    autoSkipCountdown,
    showVideo,
    setShowVideo,
    searchPlaylistQuery,
    setSearchPlaylistQuery,
    matchedBandProfile,
    isFollowingMatched,
    isCurrentTrackLiked,
    currentTrackLikeCount: currentTrackStats.likes,
    currentTrackPlayCount: currentTrackStats.plays,
    trackMetrics,
    currentTime,
    duration,
    isScrubbing,
    setIsScrubbing,
    radioVolume,
    isShuffle: !userSelectedTrack && isShuffle,
    isNativeAndroid,
    togglePlayPause,
    pauseVideoVault,
    handleNextSong,
    handlePrevSong,
    handleSeek,
    handleRadioVolumeChange,
    handleToggleMute,
    handleSelectSpecificTrack,
    toggleShuffleMode,
    handleSelectGenre,
    handleShareTrackPost,
    handleToggleLikeTrack,
    handleToggleFollowMatched,
    handleOpenMatchedProfile,
    handleOpenRestrictedOnYoutube,
    handleTuckToMiniPill,
    handleHideRadio,
    handleRestoreFromPill,
    requestBatteryExemption: () => persistentAudioService.requestBatteryExemption(),
  };
}
