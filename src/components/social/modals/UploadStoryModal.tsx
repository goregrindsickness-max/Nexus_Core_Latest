import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { getSupabase as getGlobalSupabase } from '../../../supabase';
import { base64ToBlob, uploadStoryMediaToStorage } from '../../../services/storageService';
import { publishStoryAuthoritative, StoryItem } from '../utils/storiesPersistenceService';
import { StickerPlayer } from '../../stories/StickerPlayer';
import { resolveBandcampMetadata } from '../../../utils/socialFeedUtils';
import { BandcampSearchHelper } from '../embeds/BandcampSearchHelper';
import ObsidianToggleSwitch from '../../ui/ObsidianToggleSwitch';
import {
  computeStoryDragPosition,
  DEFAULT_STORY_PRESET_BG,
  DEFAULT_STORY_TEXT_EFFECTS,
  getStoryEmojiStickerFontSizeCss,
  getStoryFilterClass,
  getStoryPresetColorSwatches,
  getStoryProportionalFontSizeCss,
  getStoryTextEffectStyles,
  getStoryTextInlineColor,
  getStoryTextStyleClasses,
  normalizeStoryHexColor,
  normalizeStoryTextStyle,
  resolveStickerPlacement,
  serializeStoryStickers,
  STORY_BG_PRESETS,
  STORY_CREATOR_TEXT_STYLES,
  STORY_FILTER_OPTIONS,
  STORY_SAFE_ZONE,
  StoryFilterId,
  StoryTextBackingMode,
  StoryTextEffects,
  validateStoryHttpUrl,
} from '../utils/storyStyleUtils';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';
import {
  Sparkles,
  X,
  Type,
  Music,
  Sticker,
  Palette,
  Upload,
  Film,
  Music2,
  Trash2,
  Play,
  Pause,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Move,
  Image as ImageIcon,
  Check,
  Tag,
  Smile,
  HelpCircle,
  Clock,
  Link,
  Sliders,
  Maximize2,
  Disc,
  Radio,
  ExternalLink,
  Loader2,
  ChevronDown,
  WifiOff
} from 'lucide-react';

const RECENT_STORY_TRACKS_KEY = 'nexus_story_recent_tracks_v1';

interface SavedStoryTrack {
  title: string;
  artist: string;
  cover: string;
  audio: string;
  link: string;
}

const DEFAULT_OFFLINE_SCENE_TRACKS: SavedStoryTrack[] = [
  {
    title: 'Babykiller',
    artist: 'DEVOURMENT',
    cover: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&auto=format&fit=crop&q=80',
    audio: '',
    link: 'https://devourment.bandcamp.com',
  },
  {
    title: 'Uncontrollable Demise',
    artist: 'INTERNAL BLEEDING',
    cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=300&auto=format&fit=crop&q=80',
    audio: '',
    link: 'https://internalbleeding.bandcamp.com',
  },
  {
    title: 'Chainsaw Dismemberment',
    artist: 'MORTICIAN',
    cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300&auto=format&fit=crop&q=80',
    audio: '',
    link: 'https://mortician.bandcamp.com',
  },
  {
    title: 'In A Gadda Da Vida',
    artist: 'GOREPOT',
    cover: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=300&auto=format&fit=crop&q=80',
    audio: '',
    link: 'https://gorepot.bandcamp.com',
  },
];

type StoryDragTarget =
  | { kind: 'text' }
  | { kind: 'sticker'; index: number };

interface ActiveCanvasDragState {
  target: StoryDragTarget;
  pointerId: number;
  snappedCenterX: boolean;
  snappedCenterY: boolean;
  inTopUnsafeZone: boolean;
  inBottomUnsafeZone: boolean;
}

interface UploadStoryModalProps {
  showUploadStoryModal: boolean;
  setShowUploadStoryModal: (val: boolean) => void;
  newStoryImage: string;
  setNewStoryImage: (val: string) => void;
  newStoryVideo: string;
  setNewStoryVideo: (val: string) => void;
  newStoryMusic: string;
  setNewStoryMusic: (val: string) => void;
  newStoryCaption: string;
  setNewStoryCaption: (val: string) => void;
  newStoryTextOverlay: string;
  setNewStoryTextOverlay: (val: string) => void;
  newStoryTextStyle: string;
  setNewStoryTextStyle: (val: string) => void;
  newStoryTextColorHex: string;
  setNewStoryTextColorHex: (val: string) => void;
  newStoryTextSize: number;
  setNewStoryTextSize: (val: number) => void;
  newStoryTextX: number;
  setNewStoryTextX: (val: number) => void;
  newStoryTextY: number;
  setNewStoryTextY: (val: number) => void;
  newStoryBorder: string;
  setNewStoryBorder: (val: string) => void;
  newStoryStickers: any[];
  setNewStoryStickers: React.Dispatch<React.SetStateAction<any[]>>;
  selectedStorySticker: string;
  setSelectedStorySticker: (val: string) => void;
  newStoryStickerScale: number;
  setNewStoryStickerScale: (val: number) => void;
  newStoryStickerX: number;
  setNewStoryStickerX: (val: number) => void;
  newStoryStickerY: number;
  setNewStoryStickerY: (val: number) => void;
  setStories: React.Dispatch<React.SetStateAction<any[]>>;
  userProfile?: any;
  portalRole?: string;
  activeWorkspace?: string;
  triggerNotification?: (msg: string) => void;
  getSupabase?: () => any;
}

export const UploadStoryModal: React.FC<UploadStoryModalProps> = ({
  showUploadStoryModal,
  setShowUploadStoryModal,
  newStoryImage,
  setNewStoryImage,
  newStoryVideo,
  setNewStoryVideo,
  newStoryMusic,
  setNewStoryMusic,
  newStoryCaption,
  setNewStoryCaption,
  newStoryTextOverlay,
  setNewStoryTextOverlay,
  newStoryTextStyle,
  setNewStoryTextStyle,
  newStoryTextColorHex,
  setNewStoryTextColorHex,
  newStoryTextSize,
  setNewStoryTextSize,
  newStoryTextX,
  setNewStoryTextX,
  newStoryTextY,
  setNewStoryTextY,
  newStoryBorder,
  setNewStoryBorder,
  newStoryStickers,
  setNewStoryStickers,
  selectedStorySticker,
  setSelectedStorySticker,
  newStoryStickerScale,
  setNewStoryStickerScale,
  newStoryStickerX,
  setNewStoryStickerX,
  newStoryStickerY,
  setNewStoryStickerY,
  setStories,
  userProfile,
  portalRole,
  activeWorkspace,
  triggerNotification,
  getSupabase
}) => {
  const wsTheme = resolveObsidianWorkspaceTheme(
    portalRole || userProfile?.portalRole || userProfile?.role,
    activeWorkspace || userProfile?.active_workspace
  );
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState('');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [selectedMediaFile, setSelectedMediaFile] = useState<File | null>(null);
  const [mediaSourceTab, setMediaSourceTab] = useState<'upload' | 'image_url' | 'video_url'>('upload');
  const [mediaUrlError, setMediaUrlError] = useState<string | null>(null);
  const [previewMediaError, setPreviewMediaError] = useState<string | null>(null);
  const [bandcampUrlError, setBandcampUrlError] = useState<string | null>(null);
  const [storySubTab, setStorySubTab] = useState<'text' | 'music' | 'stickers' | 'interactive' | 'effects' | 'border' | 'preset'>('text');
  const [presetBg, setPresetBg] = useState<string>(DEFAULT_STORY_PRESET_BG);
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('center');
  const [textEffects, setTextEffects] = useState<StoryTextEffects>({ ...DEFAULT_STORY_TEXT_EFFECTS });

  // Interactive features & effects
  const [storyFilter, setStoryFilter] = useState<StoryFilterId>('normal');
  const [tagBandPerson, setTagBandPerson] = useState<string>('');
  const [feelingMood, setFeelingMood] = useState<string>('');
  const [pollQuestion, setPollQuestion] = useState<string>('');
  const [pollOption1, setPollOption1] = useState<string>('🔥 Hell Yeah');
  const [pollOption2, setPollOption2] = useState<string>('💀 Hard Pass');
  const [externalLink, setExternalLink] = useState<string>('');
  const [showTimestampBadge, setShowTimestampBadge] = useState<boolean>(true);

  // Merged Sound / Bandcamp Embed state
  const [bandcampLinkInput, setBandcampLinkInput] = useState<string>('');
  const [isFetchingBandcamp, setIsFetchingBandcamp] = useState<boolean>(false);
  const [bcTrackTitle, setBcTrackTitle] = useState<string>('Babykiller');
  const [bcArtistName, setBcArtistName] = useState<string>('DEVOURMENT');
  const [bcCoverArtUrl, setBcCoverArtUrl] = useState<string>('https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&auto=format&fit=crop&q=80');
  const [bcAudioUrl, setBcAudioUrl] = useState<string>('');
  const [bcBandcampUrl, setBcBandcampUrl] = useState<string>('https://devourment.bandcamp.com');
  const [bcVariant, setBcVariant] = useState<'merch_badge' | 'vinyl_sleeve' | 'cassette_jcard'>('merch_badge');
  const [recentTracks, setRecentTracks] = useState<SavedStoryTrack[]>(() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_STORY_TRACKS_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.slice(0, 6);
      }
    } catch {}
    return DEFAULT_OFFLINE_SCENE_TRACKS;
  });

  // Canvas pointer drag + snap guide state
  const stageRef = useRef<HTMLDivElement>(null);
  const suppressNextCanvasClickRef = useRef(false);
  const [selectedLayer, setSelectedLayer] = useState<StoryDragTarget>({ kind: 'text' });
  const [dragState, setDragState] = useState<ActiveCanvasDragState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const presetColorSwatches = getStoryPresetColorSwatches(wsTheme.hex);
  const textEffectSpec = getStoryTextEffectStyles(newStoryTextStyle, newStoryTextColorHex, textEffects);
  const hasPlayableBandcampStream = Boolean(bcAudioUrl.trim() && validateStoryHttpUrl(bcAudioUrl, 'Audio preview URL').valid);
  const attachedBandcampStickers = newStoryStickers
    .map((stk, idx) => ({ stk, idx }))
    .filter(({ stk }) => typeof stk === 'object' && (stk?.type === 'bandcamp' || stk?.trackTitle));

  const clearSelectedFile = () => {
    setSelectedMediaFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetStoryDraftState = () => {
    clearSelectedFile();
    setMediaUrlError(null);
    setPreviewMediaError(null);
    setBandcampUrlError(null);
    setPublishError(null);
    setDragState(null);
    setSelectedLayer({ kind: 'text' });
    setNewStoryImage('');
    setNewStoryVideo('');
    setNewStoryCaption('');
    setNewStoryMusic('');
    setNewStoryTextOverlay('');
    setNewStoryStickers([]);
    setNewStoryTextSize(16);
    setNewStoryTextX(50);
    setNewStoryTextY(50);
    setNewStoryStickerScale(1.0);
    setNewStoryStickerX(50);
    setNewStoryStickerY(30);
    setTagBandPerson('');
    setFeelingMood('');
    setPollQuestion('');
    setPollOption1('🔥 Hell Yeah');
    setPollOption2('💀 Hard Pass');
    setExternalLink('');
    setStoryFilter('normal');
    setPresetBg(DEFAULT_STORY_PRESET_BG);
    setTextAlign('center');
    setTextEffects({ ...DEFAULT_STORY_TEXT_EFFECTS });
    setShowTimestampBadge(true);
  };

  const handleCloseModal = () => {
    resetStoryDraftState();
    setShowUploadStoryModal(false);
  };

  const handleImageUrlChange = (value: string) => {
    clearSelectedFile();
    setPreviewMediaError(null);
    setNewStoryImage(value);
    if (value) setNewStoryVideo('');
    const validation = validateStoryHttpUrl(value, 'Image URL');
    setMediaUrlError(validation.error);
  };

  const handleVideoUrlChange = (value: string) => {
    clearSelectedFile();
    setPreviewMediaError(null);
    setNewStoryVideo(value);
    if (value) setNewStoryImage('');
    const validation = validateStoryHttpUrl(value, 'Video URL');
    setMediaUrlError(validation.error);
  };

  const handleSelectPresetBg = (nextPresetId: string) => {
    clearSelectedFile();
    setPreviewMediaError(null);
    setMediaUrlError(null);
    setPresetBg(nextPresetId);
    setNewStoryImage('');
    setNewStoryVideo('');
  };

  const handleAutoFetchBandcamp = async () => {
    const raw = bandcampLinkInput.trim();
    if (!raw) return;
    const validation = validateStoryHttpUrl(raw, 'Bandcamp URL');
    if (!validation.valid) {
      setBandcampUrlError(validation.error);
      return;
    }
    setBandcampUrlError(null);
    setIsFetchingBandcamp(true);
    try {
      const meta = await resolveBandcampMetadata(validation.normalized);
      if (meta) {
        if (meta.title) setBcTrackTitle(meta.title);
        if (meta.artist) setBcArtistName(meta.artist);
        if (meta.artwork) setBcCoverArtUrl(meta.artwork);
        if (meta.streamUrl) setBcAudioUrl(meta.streamUrl);
        setBcBandcampUrl(meta.pageUrl || validation.normalized);
      }
    } catch (err) {
      console.warn('[UploadStoryModal] Bandcamp auto-fetch error:', err);
      setBcBandcampUrl(validation.normalized);
    } finally {
      setIsFetchingBandcamp(false);
    }
  };

  const handleSelectStoryBandcampTrack = (track: { url: string; title: string; artist: string; artworkUrl?: string; previewUrl?: string }) => {
    setBandcampLinkInput(track.url);
    if (track.title) setBcTrackTitle(track.title);
    if (track.artist) setBcArtistName(track.artist);
    if (track.artworkUrl) setBcCoverArtUrl(track.artworkUrl);
    if (track.previewUrl) setBcAudioUrl(track.previewUrl);
    setBcBandcampUrl(track.url);
  };

  const persistRecentTrack = (track: SavedStoryTrack) => {
    setRecentTracks((prev) => {
      const deduped = [
        track,
        ...prev.filter(
          (item) =>
            !(
              item.title.toLowerCase() === track.title.toLowerCase() &&
              item.artist.toLowerCase() === track.artist.toLowerCase()
            )
        ),
      ].slice(0, 6);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(RECENT_STORY_TRACKS_KEY, JSON.stringify(deduped));
        }
      } catch {}
      return deduped;
    });
  };

  const handleAddBandcampSticker = () => {
    const linkCheck = validateStoryHttpUrl(bcBandcampUrl, 'Bandcamp URL');
    if (!linkCheck.valid) {
      setBandcampUrlError(linkCheck.error);
      return;
    }
    const audioCheck = validateStoryHttpUrl(bcAudioUrl, 'Audio preview URL');
    if (!audioCheck.valid) {
      setBandcampUrlError(audioCheck.error);
      return;
    }
    setBandcampUrlError(null);
    const normalizedLink = linkCheck.normalized || 'https://bandcamp.com';
    const trackRecord: SavedStoryTrack = {
      title: bcTrackTitle.trim() || 'Bandcamp Track',
      artist: bcArtistName.trim() || 'Bandcamp Artist',
      cover: bcCoverArtUrl.trim(),
      audio: audioCheck.normalized || '',
      link: normalizedLink,
    };
    persistRecentTrack(trackRecord);

    const newSticker = {
      id: `bc_sticker_${Date.now()}`,
      type: 'bandcamp',
      trackTitle: trackRecord.title,
      artistName: trackRecord.artist,
      coverArtUrl: trackRecord.cover,
      audioUrl: trackRecord.audio || undefined,
      bandcampUrl: trackRecord.link,
      variant: bcVariant,
      scale: newStoryStickerScale || 1.0,
      x: newStoryStickerX || 50,
      y: newStoryStickerY || 62,
    };
    setNewStoryStickers((prev) => {
      const next = [...prev, newSticker];
      setSelectedLayer({ kind: 'sticker', index: next.length - 1 });
      return next;
    });
  };

  const applyLayerPosition = (target: StoryDragTarget, x: number, y: number) => {
    if (target.kind === 'text') {
      setNewStoryTextX(x);
      setNewStoryTextY(y);
      return;
    }
    setNewStoryStickerX(x);
    setNewStoryStickerY(y);
    setNewStoryStickers((prev) =>
      prev.map((stk, idx) => {
        if (idx !== target.index) return stk;
        if (stk && typeof stk === 'object') {
          return { ...stk, x, y };
        }
        return {
          id: `emoji_sticker_${idx}`,
          type: 'emoji',
          emoji: String(stk ?? '🔥'),
          x,
          y,
          scale: newStoryStickerScale || 1.0,
        };
      })
    );
  };

  const handleLayerPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    target: StoryDragTarget
  ) => {
    const htmlTarget = e.target as HTMLElement | null;
    if (htmlTarget?.closest('a, button, input, select, textarea')) {
      return;
    }
    e.stopPropagation();
    setSelectedLayer(target);
    suppressNextCanvasClickRef.current = true;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      setDragState({
        target,
        pointerId: e.pointerId,
        snappedCenterX: false,
        snappedCenterY: false,
        inTopUnsafeZone: false,
        inBottomUnsafeZone: false,
      });
      return;
    }
    const pos = computeStoryDragPosition(e.clientX, e.clientY, rect);
    setDragState({
      target,
      pointerId: e.pointerId,
      snappedCenterX: pos.snappedCenterX,
      snappedCenterY: pos.snappedCenterY,
      inTopUnsafeZone: pos.inTopUnsafeZone,
      inBottomUnsafeZone: pos.inBottomUnsafeZone,
    });
  };

  const handleLayerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || dragState.pointerId !== e.pointerId) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    e.stopPropagation();
    const pos = computeStoryDragPosition(e.clientX, e.clientY, rect);
    applyLayerPosition(dragState.target, pos.x, pos.y);
    setDragState((prev) =>
      prev
        ? {
            ...prev,
            snappedCenterX: pos.snappedCenterX,
            snappedCenterY: pos.snappedCenterY,
            inTopUnsafeZone: pos.inTopUnsafeZone,
            inBottomUnsafeZone: pos.inBottomUnsafeZone,
          }
        : null
    );
  };

  const handleLayerPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || dragState.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {}
    setDragState(null);
    setTimeout(() => {
      suppressNextCanvasClickRef.current = false;
    }, 0);
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextCanvasClickRef.current) {
      suppressNextCanvasClickRef.current = false;
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = computeStoryDragPosition(e.clientX, e.clientY, rect);

    if (selectedLayer.kind === 'sticker' && newStoryStickers[selectedLayer.index]) {
      applyLayerPosition(selectedLayer, pos.x, pos.y);
    } else if (storySubTab === 'stickers' || storySubTab === 'music') {
      setNewStoryStickerX(pos.x);
      setNewStoryStickerY(pos.y);
    } else {
      setNewStoryTextX(pos.x);
      setNewStoryTextY(pos.y);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedMediaFile(file);
    setMediaUrlError(null);
    setPreviewMediaError(null);
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (file.type.startsWith('video/')) {
        setNewStoryVideo(result);
        setNewStoryImage('');
      } else {
        setNewStoryImage(result);
        setNewStoryVideo('');
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePostStory = async () => {
    if (!selectedMediaFile && mediaSourceTab === 'image_url' && newStoryImage) {
      const imgCheck = validateStoryHttpUrl(newStoryImage, 'Image URL');
      if (!imgCheck.valid) {
        setMediaUrlError(imgCheck.error);
        triggerNotification?.(imgCheck.error || 'Enter a valid Image URL.');
        return;
      }
    }
    if (!selectedMediaFile && mediaSourceTab === 'video_url' && newStoryVideo) {
      const vidCheck = validateStoryHttpUrl(newStoryVideo, 'Video URL');
      if (!vidCheck.valid) {
        setMediaUrlError(vidCheck.error);
        triggerNotification?.(vidCheck.error || 'Enter a valid Video URL.');
        return;
      }
    }

    if (!newStoryImage && !newStoryVideo && !newStoryTextOverlay && !pollQuestion && !feelingMood) {
      triggerNotification?.("Please add media, text overlay, mood, or interactive poll to post your story.");
      return;
    }

    setIsUploading(true);
    setPublishError(null);
    setUploadStatusMsg('Publishing story app-wide...');
    try {
      const authorDisplayName = userProfile?.username || userProfile?.name || userProfile?.full_name || 'Anonymous';
      const initialMediaUrl = newStoryVideo || newStoryImage || '';
      const isVideo = !!newStoryVideo || (selectedMediaFile && selectedMediaFile.type.startsWith('video/'));
      const normalizedStyle = normalizeStoryTextStyle(newStoryTextStyle);
      const serializedStickers = serializeStoryStickers(newStoryStickers, {
        x: newStoryStickerX,
        y: newStoryStickerY,
        scale: newStoryStickerScale,
      });

      const rawStoryItem: StoryItem = {
        id: `story_${Date.now()}`,
        name: authorDisplayName,
        user: authorDisplayName,
        username: authorDisplayName,
        avatar: userProfile?.avatar_url || userProfile?.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100',
        media_url: initialMediaUrl,
        mediaUrl: initialMediaUrl,
        image: isVideo ? null : initialMediaUrl || null,
        video: isVideo ? initialMediaUrl || null : null,
        caption: newStoryCaption || null,
        music: newStoryMusic || null,
        textOverlay: newStoryTextOverlay || null,
        textoverlay: newStoryTextOverlay || null,
        textStyle: normalizedStyle,
        textstyle: normalizedStyle,
        textAlign,
        textEffects,
        presetBg: !initialMediaUrl ? presetBg : undefined,
        textColorHex: normalizeStoryHexColor(newStoryTextColorHex),
        textcolorhex: normalizeStoryHexColor(newStoryTextColorHex),
        textSize: newStoryTextSize,
        textsize: newStoryTextSize,
        textX: newStoryTextX,
        textx: newStoryTextX,
        textY: newStoryTextY,
        texty: newStoryTextY,
        border: newStoryBorder,
        stickers: serializedStickers,
        stickerScale: newStoryStickerScale,
        stickerscale: newStoryStickerScale,
        stickerX: newStoryStickerX,
        stickerx: newStoryStickerX,
        stickerY: newStoryStickerY,
        stickery: newStoryStickerY,
        timestamp: new Date().toISOString(),
        created_at: new Date().toISOString(),
        profile_id: userProfile?.id || undefined,
        // Enhanced interactive & style metadata
        interactiveData: {
          tag: tagBandPerson || undefined,
          feeling: feelingMood || undefined,
          filter: storyFilter !== 'normal' ? storyFilter : undefined,
          link: externalLink || undefined,
          showTimestamp: showTimestampBadge,
          textAlign,
          textEffects,
          presetBg: !initialMediaUrl ? presetBg : undefined,
          poll: pollQuestion ? {
            question: pollQuestion,
            option1: pollOption1 || 'Yes',
            option2: pollOption2 || 'No'
          } : undefined
        } as any
      };

      // Publish to cloud storage, backend API, Supabase table, and local store
      const publishedStory = await publishStoryAuthoritative(rawStoryItem, selectedMediaFile, userProfile);

      setStories((prev) => [publishedStory, ...prev.filter((s) => s.id !== publishedStory.id)]);

      // Broadcast to any other components/hooks listening in this session
      window.dispatchEvent(new CustomEvent('nexus_story_published', { detail: publishedStory }));

      resetStoryDraftState();
      setShowUploadStoryModal(false);
    } catch (err: any) {
      console.error("Failed to post story:", err);
      const errMessage = err?.message || "Failed to post story. Please try again.";
      setPublishError(errMessage);
      triggerNotification?.(errMessage);
    } finally {
      setIsUploading(false);
      setUploadStatusMsg('');
    }
  };

  return (
    <AnimatePresence>
      {showUploadStoryModal && (
        <motion.div
          key="modal-backdrop-uploadstorymodal-1"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/95 backdrop-blur-md z-[100005] flex items-center justify-center p-2 sm:p-4 pb-16 sm:pb-6 overflow-y-auto custom-scrollbar"
        >
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 15 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 15 }}
          className="bg-[#090a0f] border border-white/10 rounded-2xl w-full max-w-4xl max-h-[88vh] sm:max-h-[90vh] shadow-2xl flex flex-col overflow-hidden my-auto"
        >
          {/* Top Title Bar (Fixed header, never scrolls away) */}
          <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-white/10 bg-[#0d0f17] flex-shrink-0 z-20">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`w-8 h-8 rounded-full ${wsTheme.bgSoft} flex items-center justify-center border ${wsTheme.border} flex-shrink-0`}>
                <Sparkles className={`w-4 h-4 ${wsTheme.text}`} />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-black uppercase text-white tracking-wider font-display truncate">
                  POST STORY
                </h3>
                <p className="text-[10px] text-zinc-400 font-mono truncate">
                  Overlays, audio, stickers & filters
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close story studio"
              onClick={handleCloseModal}
              className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-colors cursor-pointer flex-shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Canvas & Studio Options Split (Scrollable Content Area) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-0 flex-1 min-h-0 overflow-y-auto custom-scrollbar">
            {/* Visual Canvas Preview (5 cols) */}
            <div className="md:col-span-5 bg-black/90 p-4 sm:p-5 border-b md:border-b-0 md:border-r border-zinc-900 flex flex-col items-center justify-center relative flex-shrink-0 md:sticky md:top-0">
              <p className="text-[9px] font-mono text-zinc-400 uppercase mb-2 flex items-center gap-1">
                <Move className={`w-3 h-3 ${wsTheme.text}`} /> Drag text, stickers or track card directly on canvas
              </p>
              <div
                ref={stageRef}
                data-story-canvas-stage="true"
                onClick={handleCanvasClick}
                className={`relative w-full max-w-[210px] sm:max-w-[240px] aspect-[9/16] rounded-2xl overflow-hidden border-2 shadow-2xl flex flex-col justify-between p-3 sm:p-4 cursor-crosshair transition-all select-none [container-type:inline-size] ${newStoryBorder}`}
              >
                {/* Visual Camera / Aesthetic FX Filter Container */}
                <div className={`absolute inset-0 z-0 pointer-events-none ${getStoryFilterClass(storyFilter)}`}>
                  {/* Background Image / Video / Gradient Preset */}
                  {newStoryImage && !previewMediaError ? (
                    <img
                      src={newStoryImage}
                      alt=""
                      onError={() => setPreviewMediaError('Image failed to load. Check the URL or upload a file.')}
                      className="w-full h-full object-cover"
                    />
                  ) : newStoryVideo && !previewMediaError ? (
                    <video
                      src={newStoryVideo}
                      autoPlay
                      loop
                      muted
                      playsInline
                      onError={() => setPreviewMediaError('Video failed to load. Check the URL or upload an MP4/WEBM file.')}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className={`w-full h-full bg-gradient-to-b ${presetBg} flex items-center justify-center p-4 text-center`}>
                      <p className="text-[9px] text-zinc-400 font-mono uppercase tracking-widest pointer-events-none">
                        {previewMediaError ? 'MEDIA UNAVAILABLE' : 'CANVAS PREVIEW'}
                      </p>
                    </div>
                  )}
                </div>
                {previewMediaError && (
                  <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 z-30 bg-black/85 border border-rose-500/40 rounded-xl px-2.5 py-2 text-[9px] font-mono text-rose-200 text-center pointer-events-none">
                    {previewMediaError}
                  </div>
                )}

                {/* Dark Vignette Overlay */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 z-1 pointer-events-none" />

                {/* Active Drag Snap Guides & Safe-Zone Chrome Lines */}
                {dragState && (
                  <div
                    data-story-snap-guides="active"
                    aria-hidden="true"
                    className="absolute inset-0 z-30 pointer-events-none"
                  >
                    {/* Top Safe-Zone Line */}
                    <div
                      style={{ top: `${STORY_SAFE_ZONE.topPct}%` }}
                      className={`absolute inset-x-0 border-t border-dashed transition-colors ${
                        dragState.inTopUnsafeZone ? 'border-amber-400/90' : 'border-white/25'
                      }`}
                    >
                      <span
                        className={`absolute right-1.5 -top-3.5 text-[7px] font-mono uppercase tracking-wider px-1 rounded bg-black/75 ${
                          dragState.inTopUnsafeZone ? 'text-amber-300' : 'text-zinc-400'
                        }`}
                      >
                        SAFE TOP
                      </span>
                    </div>

                    {/* Bottom Safe-Zone Line */}
                    <div
                      style={{ top: `${STORY_SAFE_ZONE.bottomPct}%` }}
                      className={`absolute inset-x-0 border-t border-dashed transition-colors ${
                        dragState.inBottomUnsafeZone ? 'border-amber-400/90' : 'border-white/25'
                      }`}
                    >
                      <span
                        className={`absolute right-1.5 top-0.5 text-[7px] font-mono uppercase tracking-wider px-1 rounded bg-black/75 ${
                          dragState.inBottomUnsafeZone ? 'text-amber-300' : 'text-zinc-400'
                        }`}
                      >
                        SAFE BOTTOM
                      </span>
                    </div>

                    {/* Vertical Center Snap Guide */}
                    <div
                      data-snap-x={dragState.snappedCenterX ? 'true' : 'false'}
                      className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px transition-opacity"
                      style={{
                        backgroundColor: dragState.snappedCenterX ? wsTheme.hex : 'rgba(255,255,255,0.22)',
                        opacity: dragState.snappedCenterX ? 0.95 : 0.45,
                      }}
                    />

                    {/* Horizontal Center Snap Guide */}
                    <div
                      data-snap-y={dragState.snappedCenterY ? 'true' : 'false'}
                      className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px transition-opacity"
                      style={{
                        backgroundColor: dragState.snappedCenterY ? wsTheme.hex : 'rgba(255,255,255,0.22)',
                        opacity: dragState.snappedCenterY ? 0.95 : 0.45,
                      }}
                    />
                  </div>
                )}

                {/* Top Interactive Badges (Tag, Mood, Timestamp) */}
                <div className="relative z-10 flex flex-col gap-1.5 w-full pointer-events-none">
                  <div className="flex items-center justify-between gap-1">
                    {showTimestampBadge && (
                      <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur border border-white/10 text-[8px] font-mono text-zinc-300 font-bold">
                        <Clock className={`w-2.5 h-2.5 ${wsTheme.text}`} />
                        <span>NOW</span>
                      </div>
                    )}
                    {feelingMood && (
                      <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur border ${wsTheme.border} text-[8px] font-mono ${wsTheme.text} font-bold ml-auto`}>
                        <Smile className={`w-2.5 h-2.5 ${wsTheme.text}`} />
                        <span className="truncate max-w-[100px]">{feelingMood}</span>
                      </div>
                    )}
                  </div>
                  {tagBandPerson && (
                    <div className={`self-start flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur border ${wsTheme.border} text-[8px] font-mono text-zinc-100 font-bold`}>
                      <Tag className={`w-2.5 h-2.5 ${wsTheme.text}`} />
                      <span>{tagBandPerson.startsWith('@') ? tagBandPerson : `@${tagBandPerson}`}</span>
                    </div>
                  )}
                </div>

                {/* Pointer-Draggable Text Overlay */}
                {newStoryTextOverlay && (
                  <div
                    data-story-draggable="text"
                    onPointerDown={(e) => handleLayerPointerDown(e, { kind: 'text' })}
                    onPointerMove={handleLayerPointerMove}
                    onPointerUp={handleLayerPointerEnd}
                    onPointerCancel={handleLayerPointerEnd}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      top: `${newStoryTextY}%`,
                      left: `${newStoryTextX}%`,
                      transform: 'translate(-50%, -50%)',
                      fontSize: getStoryProportionalFontSizeCss(newStoryTextSize),
                      textAlign,
                      touchAction: 'none',
                    }}
                    className={`absolute z-20 max-w-[85%] whitespace-pre-wrap break-words cursor-grab active:cursor-grabbing select-none ${
                      dragState?.target.kind === 'text' ? `ring-1 ${wsTheme.ring} rounded-lg` : ''
                    }`}
                  >
                    <span
                      style={textEffectSpec.style}
                      className={`inline-block px-3 py-1.5 leading-tight ${textEffectSpec.className || getStoryTextStyleClasses(newStoryTextStyle)}`}
                    >
                      {newStoryTextOverlay}
                    </span>
                  </div>
                )}

                {/* Interactive Poll Card */}
                {pollQuestion && (
                  <div className={`relative z-10 my-auto p-2.5 rounded-xl bg-black/85 backdrop-blur-md border ${wsTheme.border} shadow-xl pointer-events-none`}>
                    <div className={`flex items-center gap-1.5 mb-1.5 ${wsTheme.text} text-[9px] font-mono font-bold uppercase tracking-wider`}>
                      <HelpCircle className="w-3 h-3" /> PIT POLL
                    </div>
                    <p className="text-[11px] font-bold text-white mb-2 leading-tight">{pollQuestion}</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="py-1 px-2 rounded-lg bg-zinc-900/90 border border-zinc-700 text-[9px] font-mono font-bold text-center text-zinc-200">
                        {pollOption1 || 'Yes'}
                      </div>
                      <div className="py-1 px-2 rounded-lg bg-zinc-900/90 border border-zinc-700 text-[9px] font-mono font-bold text-center text-zinc-200">
                        {pollOption2 || 'No'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Pointer-Draggable Stickers & Bandcamp Audio Embeds */}
                {newStoryStickers.map((stk, idx) => {
                  const placement = resolveStickerPlacement(stk, {
                    x: newStoryStickerX,
                    y: newStoryStickerY,
                    scale: newStoryStickerScale,
                  });
                  const isBandcampStk = typeof stk === 'object' && (stk?.type === 'bandcamp' || stk?.trackTitle);
                  const isDraggingThis =
                    dragState?.target.kind === 'sticker' && dragState.target.index === idx;
                  if (isBandcampStk) {
                    return (
                      <div
                        key={`story-bc-stk-${stk.id || idx}`}
                        data-story-draggable="bandcamp"
                        onPointerDown={(e) => handleLayerPointerDown(e, { kind: 'sticker', index: idx })}
                        onPointerMove={handleLayerPointerMove}
                        onPointerUp={handleLayerPointerEnd}
                        onPointerCancel={handleLayerPointerEnd}
                        style={{
                          top: `${placement.y}%`,
                          left: `${placement.x}%`,
                          transform: 'translate(-50%, -50%)',
                          touchAction: 'none',
                        }}
                        className={`absolute z-20 cursor-grab active:cursor-grabbing ${
                          isDraggingThis ? `ring-1 ${wsTheme.ring} rounded-2xl` : ''
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <StickerPlayer
                          trackTitle={stk.trackTitle}
                          artistName={stk.artistName}
                          coverArtUrl={stk.coverArtUrl}
                          audioUrl={stk.audioUrl}
                          bandcampUrl={stk.bandcampUrl}
                          variant={stk.variant || 'merch_badge'}
                          scale={placement.scale}
                          interactive={true}
                          onRemove={() => {
                            setNewStoryStickers((prev) => prev.filter((_, i) => i !== idx));
                          }}
                        />
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`story-sticker-${typeof stk === 'string' ? stk : stk?.id || idx}-${idx}`}
                      data-story-draggable="sticker"
                      onPointerDown={(e) => handleLayerPointerDown(e, { kind: 'sticker', index: idx })}
                      onPointerMove={handleLayerPointerMove}
                      onPointerUp={handleLayerPointerEnd}
                      onPointerCancel={handleLayerPointerEnd}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        top: `${placement.y}%`,
                        left: `${placement.x}%`,
                        transform: `translate(-50%, -50%) scale(${placement.scale})`,
                        fontSize: getStoryEmojiStickerFontSizeCss(),
                        touchAction: 'none',
                      }}
                      className={`absolute z-20 drop-shadow-[0_0_10px_rgba(0,0,0,0.8)] font-bold whitespace-nowrap cursor-grab active:cursor-grabbing select-none ${
                        isDraggingThis ? `ring-1 ${wsTheme.ring} rounded-lg px-1` : ''
                      }`}
                    >
                      {typeof stk === 'string' ? stk : stk?.emoji || '🔥'}
                    </div>
                  );
                })}

                {/* Bottom Badges: Music & External Link */}
                <div className="relative z-10 flex flex-col gap-1 w-full pointer-events-none">
                  {externalLink && (
                    <div className="self-center flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/95 text-black text-[9px] font-mono font-black uppercase tracking-wider shadow-lg">
                      <Link className="w-3 h-3" style={{ color: wsTheme.hex }} />
                      <span className="truncate max-w-[150px]">{externalLink.replace(/^https?:\/\//, '')}</span>
                    </div>
                  )}

                  {/* Sound Track Tag Badge */}
                  {newStoryMusic && (
                    <div className={`self-start flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/80 backdrop-blur border ${wsTheme.border} text-[9px] font-mono ${wsTheme.text} font-bold tracking-wider uppercase shadow`}>
                      <Music2 className={`w-3 h-3 ${wsTheme.text}`} />
                      <span className="truncate max-w-[130px]">{newStoryMusic}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Studio Controls (7 cols) */}
            <div className="md:col-span-7 p-4 sm:p-6 flex flex-col justify-between bg-[#0b0c0f]">
              <div className="space-y-4">
                {/* Media Source 3-Tab Switcher (Upload File | Image URL | Video URL) */}
                <div className="space-y-2.5 bg-zinc-950/60 p-3 rounded-xl border border-zinc-900">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 tracking-wider flex items-center gap-1.5">
                      <Upload className={`w-3 h-3 ${wsTheme.text}`} /> Story Media Source
                    </label>
                    {(selectedMediaFile || newStoryImage || newStoryVideo) && (
                      <button
                        type="button"
                        onClick={() => {
                          clearSelectedFile();
                          setNewStoryImage('');
                          setNewStoryVideo('');
                          setMediaUrlError(null);
                          setPreviewMediaError(null);
                        }}
                        className={`text-[9px] font-mono uppercase text-zinc-500 ${wsTheme.hoverText} cursor-pointer`}
                      >
                        Clear Media
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-900/90 border border-zinc-800/80">
                    {[
                      { id: 'upload', label: 'Upload File', icon: ImageIcon },
                      { id: 'image_url', label: 'Image URL', icon: Link },
                      { id: 'video_url', label: 'Video URL', icon: Film },
                    ].map((srcTab) => {
                      const SrcIcon = srcTab.icon;
                      const isActive = mediaSourceTab === srcTab.id;
                      return (
                        <button
                          key={srcTab.id}
                          type="button"
                          onClick={() => {
                            setMediaSourceTab(srcTab.id as 'upload' | 'image_url' | 'video_url');
                            setMediaUrlError(null);
                          }}
                          className={`py-1.5 px-1.5 sm:px-2 rounded-lg text-[10px] font-mono font-bold flex items-center justify-center gap-1 whitespace-nowrap transition-all cursor-pointer ${
                            isActive
                              ? `${wsTheme.ctaSolid} shadow`
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          <SrcIcon className="w-3 h-3 shrink-0" />
                          <span>{srcTab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {mediaSourceTab === 'upload' && (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className={`flex-1 px-3 py-2 ${wsTheme.bgSoft} hover:bg-white/[0.08] ${wsTheme.text} border border-dashed ${wsTheme.borderStrong} rounded-xl text-[10px] font-mono font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all`}
                      >
                        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {selectedMediaFile ? selectedMediaFile.name : 'Choose Photo or Video (MP4, WEBM, JPG, PNG)'}
                        </span>
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,video/*"
                        onChange={handleFileUpload}
                        className="sr-only"
                      />
                    </div>
                  )}

                  {mediaSourceTab === 'image_url' && (
                    <div className="space-y-1">
                      <input
                        type="url"
                        placeholder="https://example.com/photo.jpg"
                        value={newStoryImage.startsWith('data:') ? '' : newStoryImage}
                        onChange={(e) => handleImageUrlChange(e.target.value)}
                        className={`w-full bg-zinc-900/80 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none ${wsTheme.focusBorder} transition-colors`}
                      />
                      {mediaUrlError && (
                        <p className="text-[10px] font-mono text-rose-400">{mediaUrlError}</p>
                      )}
                    </div>
                  )}

                  {mediaSourceTab === 'video_url' && (
                    <div className="space-y-1">
                      <input
                        type="url"
                        placeholder="https://example.com/clip.mp4"
                        value={newStoryVideo.startsWith('data:') ? '' : newStoryVideo}
                        onChange={(e) => handleVideoUrlChange(e.target.value)}
                        className={`w-full bg-zinc-900/80 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none ${wsTheme.focusBorder} transition-colors`}
                      />
                      {mediaUrlError && (
                        <p className="text-[10px] font-mono text-rose-400">{mediaUrlError}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Compact Studio Control Sub-Tabs with scroll fade cues for 360px-390px */}
                <div className="relative">
                  <div className="flex border-b border-zinc-900 gap-1 pb-1.5 pr-7 overflow-x-auto no-scrollbar">
                    {[
                      { id: 'text', label: 'TEXT', icon: Type },
                      { id: 'interactive', label: 'POLL/TAG', icon: HelpCircle },
                      { id: 'effects', label: 'FX', icon: Sliders },
                      { id: 'music', label: 'AUDIO', icon: Music },
                      { id: 'stickers', label: 'STICKERS', icon: Sticker },
                      { id: 'border', label: 'AURA', icon: Palette },
                      { id: 'preset', label: 'BG', icon: Sparkles }
                    ].map((tab, tabIdx) => {
                      const Icon = tab.icon;
                      return (
                        <button
                          key={`story-tab-${tab.id}-${tabIdx}`}
                          type="button"
                          onClick={() => setStorySubTab(tab.id as any)}
                          className={`py-1.5 px-2 text-[9px] font-mono font-bold uppercase tracking-wider rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                            storySubTab === tab.id
                              ? `${wsTheme.ctaSolid} shadow`
                              : 'bg-zinc-900/60 text-zinc-400 hover:text-white border border-zinc-800/60'
                          }`}
                        >
                          <Icon className="w-3 h-3 shrink-0" /> {tab.label}
                        </button>
                      );
                    })}
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute right-0 top-0 bottom-1.5 w-8 bg-gradient-to-l from-[#0b0c0f] via-[#0b0c0f]/80 to-transparent"
                  />
                </div>

                {/* Sub Tab Panel: TEXT OVERLAY */}
                {storySubTab === 'text' && (
                  <div className="space-y-3 animate-in fade-in duration-200">
                    <textarea
                      placeholder="Type text overlay..."
                      value={newStoryTextOverlay}
                      onChange={(e) => setNewStoryTextOverlay(e.target.value)}
                      className={`w-full bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 text-xs text-white focus:outline-none ${wsTheme.focusBorder} transition-colors h-16 resize-none`}
                    />

                    {/* Row 1: Font Style (wider) + Alignment */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-7">
                        <label className="text-[9px] font-mono text-zinc-500 uppercase font-bold block mb-1">
                          FONT STYLE
                        </label>
                        <select
                          aria-label="Font style"
                          value={normalizeStoryTextStyle(newStoryTextStyle)}
                          onChange={(e) => setNewStoryTextStyle(e.target.value)}
                          className={`w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none ${wsTheme.focusBorder}`}
                        >
                          {STORY_CREATOR_TEXT_STYLES.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-5">
                        <label className="text-[9px] font-mono text-zinc-500 uppercase font-bold block mb-1">
                          ALIGNMENT
                        </label>
                        <div className="flex border border-zinc-800 rounded-xl p-0.5 bg-zinc-900 h-[34px]">
                          <button
                            type="button"
                            aria-label="Align text left"
                            onClick={() => setTextAlign('left')}
                            className={`flex-1 flex items-center justify-center rounded-lg text-xs cursor-pointer ${textAlign === 'left' ? `bg-zinc-800 ${wsTheme.text}` : 'text-zinc-500 hover:text-zinc-300'}`}
                          >
                            <AlignLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Align text center"
                            onClick={() => setTextAlign('center')}
                            className={`flex-1 flex items-center justify-center rounded-lg text-xs cursor-pointer ${textAlign === 'center' ? `bg-zinc-800 ${wsTheme.text}` : 'text-zinc-500 hover:text-zinc-300'}`}
                          >
                            <AlignCenter className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Align text right"
                            onClick={() => setTextAlign('right')}
                            className={`flex-1 flex items-center justify-center rounded-lg text-xs cursor-pointer ${textAlign === 'right' ? `bg-zinc-800 ${wsTheme.text}` : 'text-zinc-500 hover:text-zinc-300'}`}
                          >
                            <AlignRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Live Font Style Mini-Previews */}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {STORY_CREATOR_TEXT_STYLES.map((opt) => {
                        const isSelected = normalizeStoryTextStyle(newStoryTextStyle) === opt.id;
                        return (
                          <button
                            key={`font-preview-${opt.id}`}
                            type="button"
                            onClick={() => setNewStoryTextStyle(opt.id)}
                            title={opt.label}
                            className={`px-2.5 py-1 rounded-lg border text-[10px] whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                              isSelected
                                ? `${wsTheme.bgTint} ${wsTheme.borderStrong} ${wsTheme.text}`
                                : 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                            }`}
                          >
                            <span style={opt.fontFamily ? { fontFamily: opt.fontFamily } : undefined}>
                              {opt.sample}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Row 2: Full-width Color Swatches + Custom Color Picker */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[9px] font-mono text-zinc-500 uppercase font-bold">
                          TEXT COLOR
                        </label>
                        <span className="text-[9px] font-mono text-zinc-500 uppercase">
                          {normalizeStoryHexColor(newStoryTextColorHex)}
                        </span>
                      </div>
                      <div className="flex items-center flex-wrap gap-2">
                        {presetColorSwatches.map((clr, cIdx) => (
                          <button
                            key={`clr-${clr}-${cIdx}`}
                            type="button"
                            aria-label={`Select color ${clr}`}
                            onClick={() => setNewStoryTextColorHex(clr)}
                            style={{ backgroundColor: clr }}
                            className={`w-7 h-7 rounded-full shrink-0 border-2 transition-transform cursor-pointer ${
                              normalizeStoryHexColor(newStoryTextColorHex) === clr
                                ? 'border-white scale-110 ring-2 ring-white/30'
                                : 'border-white/15 hover:scale-105'
                            }`}
                          />
                        ))}
                        <label
                          className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-zinc-900 border ${wsTheme.border} text-[9px] font-mono font-bold text-zinc-200 cursor-pointer hover:bg-zinc-800 transition-colors`}
                          title="Pick custom hex color"
                        >
                          <input
                            type="color"
                            aria-label="Custom text color"
                            value={normalizeStoryHexColor(newStoryTextColorHex)}
                            onChange={(e) => setNewStoryTextColorHex(normalizeStoryHexColor(e.target.value))}
                            className="w-3.5 h-3.5 rounded-full bg-transparent border-0 p-0 cursor-pointer"
                          />
                          <span>CUSTOM</span>
                        </label>
                      </div>
                    </div>

                    {/* Row 3: Text Size + Stackable Text Effects (Backing, Outline, Shadow) */}
                    <div className="space-y-2.5 pt-1">
                      <div>
                        <span className="text-[9px] font-mono text-zinc-500 uppercase block mb-1">
                          TEXT SIZE ({newStoryTextSize}px)
                        </span>
                        <input
                          type="range"
                          aria-label="Text size"
                          min="12"
                          max="32"
                          value={newStoryTextSize}
                          onChange={(e) => setNewStoryTextSize(Number(e.target.value))}
                          style={{ accentColor: wsTheme.hex }}
                          className="w-full"
                        />
                      </div>

                      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[9px] font-mono text-zinc-400 uppercase font-bold">
                            TEXT EFFECTS & BACKING
                          </span>
                          <div className="flex items-center gap-1">
                            {(
                              [
                                { id: 'none', label: 'None' },
                                { id: 'pill', label: 'Pill' },
                                { id: 'box', label: 'Box' },
                                { id: 'frosted', label: 'Frosted' },
                              ] as Array<{ id: StoryTextBackingMode; label: string }>
                            ).map((mode) => (
                              <button
                                key={`backing-${mode.id}`}
                                type="button"
                                onClick={() => setTextEffects((prev) => ({ ...prev, backing: mode.id }))}
                                className={`px-2 py-0.5 rounded-md text-[9px] font-mono font-bold transition-colors cursor-pointer ${
                                  textEffects.backing === mode.id
                                    ? `${wsTheme.ctaSolid}`
                                    : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                                }`}
                              >
                                {mode.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {textEffects.backing !== 'none' && (
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <span className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">
                                BACKING OPACITY ({textEffects.backingOpacity}%)
                              </span>
                              <input
                                type="range"
                                aria-label="Text backing opacity"
                                min="15"
                                max="100"
                                value={textEffects.backingOpacity}
                                onChange={(e) =>
                                  setTextEffects((prev) => ({
                                    ...prev,
                                    backingOpacity: Number(e.target.value),
                                  }))
                                }
                                style={{ accentColor: wsTheme.hex }}
                                className="w-full"
                              />
                            </div>
                            <div>
                              <span className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">
                                BACKING BLUR ({textEffects.backingBlur}px)
                              </span>
                              <input
                                type="range"
                                aria-label="Text backing blur"
                                min="0"
                                max="16"
                                value={textEffects.backingBlur}
                                onChange={(e) =>
                                  setTextEffects((prev) => ({
                                    ...prev,
                                    backingBlur: Number(e.target.value),
                                  }))
                                }
                                style={{ accentColor: wsTheme.hex }}
                                className="w-full"
                              />
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <span className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">
                              OUTLINE STROKE ({textEffects.strokeWidth}px)
                            </span>
                            <input
                              type="range"
                              aria-label="Text outline width"
                              min="0"
                              max="3"
                              step="0.5"
                              value={textEffects.strokeWidth}
                              onChange={(e) =>
                                setTextEffects((prev) => ({
                                  ...prev,
                                  strokeWidth: Number(e.target.value),
                                }))
                              }
                              style={{ accentColor: wsTheme.hex }}
                              className="w-full"
                            />
                          </div>
                          <div>
                            <span className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">
                              DROP SHADOW ({textEffects.shadowOffset}px)
                            </span>
                            <input
                              type="range"
                              aria-label="Text shadow offset"
                              min="0"
                              max="8"
                              value={textEffects.shadowOffset}
                              onChange={(e) =>
                                setTextEffects((prev) => ({
                                  ...prev,
                                  shadowOffset: Number(e.target.value),
                                }))
                              }
                              style={{ accentColor: wsTheme.hex }}
                              className="w-full"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Collapsible Fine Tune Disclosure (POS X / POS Y preserved for keyboard & precision) */}
                      <details className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-3 py-2 group">
                        <summary className="flex items-center justify-between text-[9px] font-mono uppercase font-bold text-zinc-400 hover:text-zinc-200 cursor-pointer list-none select-none">
                          <span>Fine tune (X {newStoryTextX}% · Y {newStoryTextY}%)</span>
                          <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="grid grid-cols-2 gap-3 pt-2.5">
                          <div>
                            <span className="text-[9px] font-mono text-zinc-500 uppercase block mb-1">
                              POS X ({newStoryTextX}%)
                            </span>
                            <input
                              type="range"
                              aria-label="Text horizontal position"
                              min="10"
                              max="90"
                              value={newStoryTextX}
                              onChange={(e) => setNewStoryTextX(Number(e.target.value))}
                              style={{ accentColor: wsTheme.hex }}
                              className="w-full"
                            />
                          </div>
                          <div>
                            <span className="text-[9px] font-mono text-zinc-500 uppercase block mb-1">
                              POS Y ({newStoryTextY}%)
                            </span>
                            <input
                              type="range"
                              aria-label="Text vertical position"
                              min="10"
                              max="90"
                              value={newStoryTextY}
                              onChange={(e) => setNewStoryTextY(Number(e.target.value))}
                              style={{ accentColor: wsTheme.hex }}
                              className="w-full"
                            />
                          </div>
                        </div>
                      </details>
                    </div>
                  </div>
                )}

                {/* Sub Tab Panel: INTERACTIVE (Facebook Story Creator Style) */}
                {storySubTab === 'interactive' && (
                  <div className="space-y-3.5 animate-in fade-in duration-200">
                    {/* Tag Band or Person */}
                    <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-mono uppercase font-bold text-zinc-300 flex items-center gap-1.5">
                          <Tag className={`w-3.5 h-3.5 ${wsTheme.text}`} /> Tag Band / Person
                        </label>
                        {tagBandPerson && (
                          <button
                            type="button"
                            onClick={() => setTagBandPerson('')}
                            className={`text-[9px] font-mono text-zinc-500 ${wsTheme.hoverText}`}
                          >
                            CLEAR
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="e.g. @devourment or band username..."
                        value={tagBandPerson}
                        onChange={(e) => setTagBandPerson(e.target.value)}
                        className={`w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder-zinc-600 focus:outline-none ${wsTheme.focusBorder} transition-colors`}
                      />
                    </div>

                    {/* Feeling / Activity Mood */}
                    <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-mono uppercase font-bold text-zinc-300 flex items-center gap-1.5">
                          <Smile className={`w-3.5 h-3.5 ${wsTheme.text}`} /> Feeling / Activity
                        </label>
                        {feelingMood && (
                          <button
                            type="button"
                            onClick={() => setFeelingMood('')}
                            className={`text-[9px] font-mono text-zinc-500 ${wsTheme.hoverText}`}
                          >
                            CLEAR
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          '🤘 Headbanging',
                          '🔥 In the Pit',
                          '🍻 Backstage',
                          '💀 Hyped',
                          '⚡ Live Onstage',
                          '🎧 Soundcheck',
                          '🩸 Brutalizing'
                        ].map((mood, mIdx) => (
                          <button
                            key={`mood-${mIdx}`}
                            type="button"
                            onClick={() => setFeelingMood(feelingMood === mood ? '' : mood)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer ${
                              feelingMood === mood
                                ? `${wsTheme.ctaSolid} shadow`
                                : 'bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {mood}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Interactive Poll */}
                    <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-mono uppercase font-bold text-zinc-300 flex items-center gap-1.5">
                          <HelpCircle className={`w-3.5 h-3.5 ${wsTheme.text}`} /> Interactive Pit Poll
                        </label>
                        {pollQuestion && (
                          <button
                            type="button"
                            onClick={() => {
                              setPollQuestion('');
                              setPollOption1('🔥 Hell Yeah');
                              setPollOption2('💀 Hard Pass');
                            }}
                            className={`text-[9px] font-mono text-zinc-500 ${wsTheme.hoverText}`}
                          >
                            CLEAR
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="Ask a question (e.g. Which riff goes harder?)..."
                        value={pollQuestion}
                        onChange={(e) => setPollQuestion(e.target.value)}
                        className={`w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder-zinc-600 focus:outline-none ${wsTheme.focusBorder} transition-colors`}
                      />
                      {pollQuestion && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="Option 1"
                            value={pollOption1}
                            onChange={(e) => setPollOption1(e.target.value)}
                            className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                          />
                          <input
                            type="text"
                            placeholder="Option 2"
                            value={pollOption2}
                            onChange={(e) => setPollOption2(e.target.value)}
                            className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                          />
                        </div>
                      )}
                    </div>

                    {/* Link Sticker & Timestamp Toggle */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-2.5 space-y-1">
                        <label className="text-[9px] font-mono uppercase font-bold text-zinc-400 flex items-center gap-1">
                          <Link className={`w-3 h-3 ${wsTheme.text}`} /> Web / Bandcamp Link
                        </label>
                        <input
                          type="text"
                          placeholder="https://..."
                          value={externalLink}
                          onChange={(e) => setExternalLink(e.target.value)}
                          className={`w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-white placeholder-zinc-700 focus:outline-none ${wsTheme.focusBorder}`}
                        />
                      </div>
                      <ObsidianToggleSwitch
                        checked={showTimestampBadge}
                        onChange={setShowTimestampBadge}
                        label="Timestamp Badge"
                        badge={showTimestampBadge ? 'Visible' : 'Hidden'}
                        trackOnClassName={wsTheme.toggleTrackOn}
                        className="py-2.5 px-3"
                      />
                    </div>
                  </div>
                )}

                {/* Sub Tab Panel: CAMERA / AESTHETIC FILTERS */}
                {storySubTab === 'effects' && (
                  <div className="space-y-3 animate-in fade-in duration-200">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">
                      CAMERA & MEDIA FILTER OVERLAYS
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {STORY_FILTER_OPTIONS.map((f) => (
                        <button
                          key={`filter-${f.id}`}
                          type="button"
                          onClick={() => setStoryFilter(f.id)}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            storyFilter === f.id
                              ? `${wsTheme.bgSoft} ${wsTheme.borderStrong} ${wsTheme.text} shadow`
                              : 'bg-zinc-900/60 border-zinc-800/80 text-zinc-400 hover:text-white'
                          }`}
                        >
                          <div className="text-[10px] font-mono font-bold uppercase">{f.label}</div>
                          <div className="text-[9px] text-zinc-500">{f.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sub Tab Panel: UNIFIED SOUND & BANDCAMP AUDIO FLOW */}
                {storySubTab === 'music' && (
                  <div className="space-y-3.5 animate-in fade-in duration-200">
                    {/* Track / Bandcamp Embed Section */}
                    <div className={`space-y-3 bg-zinc-950/70 p-3 rounded-xl border ${wsTheme.border}`}>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className={`text-[10px] font-mono ${wsTheme.text} uppercase font-bold flex items-center gap-1.5`}>
                          <Disc className="w-3.5 h-3.5" /> Track / Bandcamp Embed
                        </label>
                        {hasPlayableBandcampStream ? (
                          <span className={`text-[9px] font-mono px-2 py-0.5 rounded-full ${wsTheme.badge}`}>
                            Audio preview ready
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[9px] font-mono px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-400">
                            <WifiOff className="w-2.5 h-2.5 shrink-0" />
                            <span>Preview unavailable offline</span>
                          </span>
                        )}
                      </div>

                      {/* Paste Bandcamp Track / Album URL */}
                      <div>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            aria-label="Bandcamp track or album URL"
                            placeholder="Paste https://artist.bandcamp.com/track/..."
                            value={bandcampLinkInput}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBandcampLinkInput(val);
                              setBandcampUrlError(validateStoryHttpUrl(val, 'Bandcamp URL').error);
                            }}
                            className={`flex-1 bg-zinc-900/90 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 font-mono focus:outline-none ${wsTheme.focusBorder}`}
                          />
                          <button
                            type="button"
                            onClick={handleAutoFetchBandcamp}
                            disabled={isFetchingBandcamp || !bandcampLinkInput.trim()}
                            className={`px-3 py-1.5 rounded-lg ${wsTheme.ctaSolid} disabled:opacity-50 font-mono font-black text-xs flex items-center gap-1 shrink-0 cursor-pointer transition-all`}
                          >
                            {isFetchingBandcamp ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> FETCHING...
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" /> FETCH
                              </>
                            )}
                          </button>
                        </div>
                        {bandcampUrlError && (
                          <p className="text-[10px] font-mono text-rose-400 mt-1">{bandcampUrlError}</p>
                        )}
                      </div>

                      {/* Saved / Recent Tracks Quick Picker */}
                      <div>
                        <label className="text-[9px] font-mono text-zinc-500 uppercase block mb-1">
                          SAVED / RECENT TRACKS
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {recentTracks.map((preset, pIdx) => (
                            <button
                              key={`bc-recent-${preset.title}-${pIdx}`}
                              type="button"
                              onClick={() => {
                                setBcTrackTitle(preset.title);
                                setBcArtistName(preset.artist);
                                setBcCoverArtUrl(preset.cover);
                                setBcAudioUrl(preset.audio);
                                setBcBandcampUrl(preset.link);
                                setBandcampLinkInput(preset.link);
                                setBandcampUrlError(null);
                              }}
                              className={`p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-left ${wsTheme.hoverBorder} hover:bg-zinc-800/80 transition-all cursor-pointer`}
                            >
                              <p className="text-[10px] font-bold text-white truncate">{preset.title}</p>
                              <p className={`text-[8px] font-mono ${wsTheme.text} truncate`}>{preset.artist}</p>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Bandcamp Catalog Search Helper */}
                      <BandcampSearchHelper onSelectTrack={handleSelectStoryBandcampTrack} />

                      {/* Badge Physical Style */}
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: 'merch_badge', label: 'MERCH BADGE', desc: 'Enamel Pin' },
                          { id: 'vinyl_sleeve', label: 'VINYL SLEEVE', desc: 'Spinning 7"' },
                          { id: 'cassette_jcard', label: 'CASSETTE', desc: 'Side A Tape' },
                        ].map((v) => (
                          <button
                            key={`var-${v.id}`}
                            type="button"
                            onClick={() => setBcVariant(v.id as any)}
                            className={`p-2 rounded-lg border text-center transition-all cursor-pointer ${
                              bcVariant === v.id
                                ? `${wsTheme.bgTint} ${wsTheme.borderStrong} ${wsTheme.text}`
                                : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-white'
                            }`}
                          >
                            <div className="text-[9px] font-mono font-black">{v.label}</div>
                            <div className="text-[8px] text-zinc-500 font-sans">{v.desc}</div>
                          </button>
                        ))}
                      </div>

                      {/* Track Metadata Fields */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">TRACK TITLE</label>
                          <input
                            type="text"
                            value={bcTrackTitle}
                            onChange={(e) => setBcTrackTitle(e.target.value)}
                            placeholder="Track title"
                            className={`w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-white font-mono focus:outline-none ${wsTheme.focusBorder}`}
                          />
                        </div>
                        <div>
                          <label className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">ARTIST NAME</label>
                          <input
                            type="text"
                            value={bcArtistName}
                            onChange={(e) => setBcArtistName(e.target.value)}
                            placeholder="Artist name"
                            className={`w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-white font-mono focus:outline-none ${wsTheme.focusBorder}`}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">BANDCAMP LINK</label>
                          <input
                            type="text"
                            value={bcBandcampUrl}
                            onChange={(e) => setBcBandcampUrl(e.target.value)}
                            placeholder="https://artist.bandcamp.com"
                            className={`w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-white font-mono focus:outline-none ${wsTheme.focusBorder}`}
                          />
                        </div>
                        <div>
                          <label className="text-[8px] font-mono text-zinc-500 uppercase block mb-0.5">AUDIO STREAM URL (OPT)</label>
                          <input
                            type="text"
                            value={bcAudioUrl}
                            onChange={(e) => setBcAudioUrl(e.target.value)}
                            placeholder="https://...mp3"
                            className={`w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-white font-mono focus:outline-none ${wsTheme.focusBorder}`}
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddBandcampSticker}
                        className={`w-full py-2 px-3 rounded-xl ${wsTheme.bgTint} hover:bg-white/[0.1] border ${wsTheme.borderStrong} ${wsTheme.text} font-black font-mono text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors`}
                      >
                        <Disc className={`w-4 h-4 ${wsTheme.text}`} />
                        <span>ATTACH TRACK CARD TO CANVAS</span>
                      </button>

                      {attachedBandcampStickers.length > 0 && (
                        <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
                          <span className="text-[8px] font-mono text-zinc-500 uppercase block">
                            ATTACHED ON CANVAS ({attachedBandcampStickers.length})
                          </span>
                          {attachedBandcampStickers.map(({ stk, idx }) => (
                            <div
                              key={`attached-bc-${stk.id || idx}`}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900/90 border border-zinc-800 text-[10px] font-mono"
                            >
                              <span className="text-zinc-200 truncate">
                                {stk.artistName} — {stk.trackTitle}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setNewStoryStickers((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-red-400 hover:text-red-300 shrink-0 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Optional Lightweight Note / Vibe Tag */}
                    <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[10px] font-mono uppercase font-bold text-zinc-300 flex items-center gap-1.5">
                          <Music2 className={`w-3.5 h-3.5 ${wsTheme.text}`} /> Note / Vibe Tag (Optional)
                        </label>
                        {newStoryMusic && (
                          <button
                            type="button"
                            onClick={() => setNewStoryMusic('')}
                            className={`text-[9px] font-mono text-zinc-500 ${wsTheme.hoverText} cursor-pointer`}
                          >
                            CLEAR
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        aria-label="Audio note or vibe tag"
                        placeholder="e.g. Soundcheck, Rough mix, Live from pit..."
                        value={newStoryMusic}
                        onChange={(e) => setNewStoryMusic(e.target.value)}
                        className={`w-full bg-zinc-900/80 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder-zinc-600 focus:outline-none ${wsTheme.focusBorder} transition-colors`}
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {['Soundcheck', 'Rough mix', 'Live from pit', 'Demo snippet', 'Rehearsal tape', 'Full set tonight'].map((vibe) => (
                          <button
                            key={`vibe-${vibe}`}
                            type="button"
                            onClick={() => setNewStoryMusic(newStoryMusic === vibe ? '' : vibe)}
                            className={`px-2 py-1 rounded-lg text-[9px] font-mono font-bold transition-colors cursor-pointer ${
                              newStoryMusic === vibe
                                ? `${wsTheme.ctaSolid}`
                                : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {vibe}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Sub Tab Panel: SCENE STICKERS */}
                {storySubTab === 'stickers' && (
                  <div className="space-y-3.5 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold">
                        ATTACH SCENE STICKERS
                      </label>
                      <button
                        type="button"
                        onClick={() => setStorySubTab('music')}
                        className={`text-[9px] font-mono font-bold px-2 py-1 rounded-lg border ${wsTheme.border} ${wsTheme.bgSoft} ${wsTheme.text} cursor-pointer hover:bg-white/[0.08] transition-colors`}
                      >
                        Bandcamp track card → Audio tab
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {['🔥 PIT LORD', '⚡ LIVE AT THE PIT', '🤘 SLAM SQUAD', '💀 GORE GRIND', '🎸 HEAVY RIFFS', '🎧 100% LOUD', '🏆 SCENE APPROVED', '🎟️ FRONT ROW', '📹 VHS BOOTLEG'].map((stk, stkIdx) => {
                        const isAttached = newStoryStickers.some(
                          (item) => item === stk || (typeof item === 'object' && item?.emoji === stk)
                        );
                        return (
                          <button
                            key={`story-stk-${stk}-${stkIdx}`}
                            type="button"
                            onClick={() => {
                              if (!isAttached) {
                                setNewStoryStickers((prev) => {
                                  const next = [
                                    ...prev,
                                    {
                                      id: `emoji_${Date.now()}_${stkIdx}`,
                                      type: 'emoji',
                                      emoji: stk,
                                      x: newStoryStickerX || 50,
                                      y: newStoryStickerY || 30,
                                      scale: newStoryStickerScale || 1.0,
                                    },
                                  ];
                                  setSelectedLayer({ kind: 'sticker', index: next.length - 1 });
                                  return next;
                                });
                              } else {
                                setNewStoryStickers((prev) =>
                                  prev.filter((s) => !(s === stk || (typeof s === 'object' && s?.emoji === stk)))
                                );
                              }
                            }}
                            className={`px-3 py-1.5 rounded-xl border text-xs font-bold font-mono transition-all cursor-pointer ${
                              isAttached
                                ? `${wsTheme.ctaSolid} border-white/20 shadow`
                                : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                            }`}
                          >
                            {stk} {isAttached && '✓'}
                          </button>
                        );
                      })}
                    </div>

                    {/* Scaling & Clear Controls */}
                    {newStoryStickers.length > 0 && (
                      <div className="grid grid-cols-2 gap-3 pt-2 border-t border-zinc-900">
                        <div>
                          <span className="text-[9px] font-mono text-zinc-400 uppercase block mb-1">
                            STICKER SCALE ({newStoryStickerScale}x)
                          </span>
                          <input
                            type="range"
                            min="0.5"
                            max="2.5"
                            step="0.1"
                            value={newStoryStickerScale}
                            onChange={(e) => {
                              const nextScale = Number(e.target.value);
                              setNewStoryStickerScale(nextScale);
                              if (selectedLayer.kind === 'sticker') {
                                setNewStoryStickers((prev) =>
                                  prev.map((item, i) =>
                                    i === selectedLayer.index && item && typeof item === 'object'
                                      ? { ...item, scale: nextScale }
                                      : item
                                  )
                                );
                              }
                            }}
                            style={{ accentColor: wsTheme.hex }}
                            className="w-full"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setNewStoryStickers([])}
                          className="self-end py-1.5 px-3 bg-red-950/40 border border-red-800 text-red-400 rounded-lg text-xs font-mono font-bold flex items-center justify-center gap-1 cursor-pointer hover:bg-red-900/60"
                        >
                          <Trash2 className="w-3 h-3" /> Clear Stickers ({newStoryStickers.length})
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Sub Tab Panel: AURA BORDER */}
                {storySubTab === 'border' && (
                  <div className="space-y-3 animate-in fade-in duration-200">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">CANVAS BORDER AURA</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'border-rose-500/80 shadow-[0_0_20px_rgba(244,63,94,0.4)]', label: 'ROSE FLAME' },
                        { id: 'border-purple-500/80 shadow-[0_0_20px_rgba(168,85,247,0.4)]', label: 'PURPLE VOID' },
                        { id: 'border-cyan-400/80 shadow-[0_0_20px_rgba(56,189,248,0.4)]', label: 'CYAN NEON' },
                        { id: 'border-emerald-500/80 shadow-[0_0_20px_rgba(16,185,129,0.4)]', label: 'TOXIC SLIME' }
                      ].map((b, bIdx) => (
                        <button
                          key={`story-border-${bIdx}`}
                          type="button"
                          onClick={() => setNewStoryBorder(b.id)}
                          className={`p-2.5 rounded-xl border text-xs font-mono font-bold transition-all cursor-pointer ${
                            newStoryBorder === b.id
                              ? `${wsTheme.bgSoft} ${wsTheme.borderStrong} ${wsTheme.text} shadow`
                              : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sub Tab Panel: BG PRESETS */}
                {storySubTab === 'preset' && (
                  <div className="space-y-3 animate-in fade-in duration-200">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">CANVAS ATMOSPHERE PRESET</label>
                    <div className="grid grid-cols-2 gap-2">
                      {STORY_BG_PRESETS.map((p, pIdx) => (
                        <button
                          key={`story-preset-${pIdx}`}
                          type="button"
                          onClick={() => handleSelectPresetBg(p.id)}
                          className={`p-2.5 rounded-xl border text-xs font-mono font-bold transition-all cursor-pointer ${
                            presetBg === p.id && !newStoryImage && !newStoryVideo
                              ? `${wsTheme.bgSoft} ${wsTheme.borderStrong} ${wsTheme.text} shadow`
                              : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Publish Error Banner */}
              {publishError && (
                <div
                  role="alert"
                  className="mt-3 px-3 py-2 rounded-xl bg-red-950/60 border border-red-500/40 text-[11px] font-mono text-red-200"
                >
                  {publishError}
                </div>
              )}

              {/* Action Buttons (Sticky at bottom of controls panel) */}
              <div className="sticky bottom-0 bg-[#0b0c0f]/95 backdrop-blur-md flex items-center justify-between pt-4 pb-2 border-t border-zinc-900 mt-4 z-20">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={handlePostStory}
                  disabled={isUploading}
                  className={`${wsTheme.ctaSolid} disabled:opacity-50 font-black uppercase text-xs tracking-wider px-6 py-2.5 rounded-xl transition-all shadow cursor-pointer flex items-center gap-2`}
                >
                  {isUploading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>{uploadStatusMsg || "Uploading to Stories Bucket..."}</span>
                    </>
                  ) : (
                    "Post Story"
                  )}
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
};

