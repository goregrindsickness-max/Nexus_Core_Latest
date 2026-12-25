import React from 'react';
import {
  BarChart2,
  Disc,
  FileAudio,
  Folder,
  Globe,
  Image as ImageIcon,
  Music,
  Pin,
  Radio,
  ShoppingBag,
  Ticket,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { ComposerThemeConfig } from './composerThemes';

export interface ComposerAttachmentsBarProps {
  hasAttachments: boolean;
  theme: ComposerThemeConfig;
  activePanel: string | null;

  attachedImageCount: number;
  onOpenMediaPanel: () => void;
  onRemovePhotos: () => void;

  attachedAudioCount: number;
  firstAudioFileName?: string | null;
  onOpenSongPanel: () => void;
  onRemoveAudioFiles: () => void;

  newPostImageUrl: string;
  hasBandcampLink: boolean;
  bandcampTitle?: string | null;
  onRemoveImageUrl: () => void;

  youtubeUrl: string;
  youtubeVideoTitle?: string | null;
  onRemoveYoutube: () => void;

  attachedSongLabel?: string | null;
  onRemoveSong: () => void;

  taggedBands: string[];
  onRemoveTaggedBand: (band: string) => void;

  pollQuestion: string;
  onRemovePoll: () => void;

  merchDropName: string;
  merchDropPrice: string | number;
  onRemoveMerch: () => void;

  tapeTitle: string;
  tapeAudioUrl: string;
  onRemoveTape: () => void;

  eventLabel?: string | null;
  eventDate?: string;
  eventTicketUrl?: string;
  onEditEvent: () => void;
  onClearEvent: () => void;

  localClassifiedTitle: string;
  localClassifiedType: string;
  localClassifiedPrice: string;
  onEditClassified: () => void;
  onClearClassified: () => void;

  postScope: string;
  onResetScope: () => void;

  hasAttachedPhoto: boolean;
  selectedAlbum: string;
  onClearAlbum: () => void;
}

export const ComposerAttachmentsBar: React.FC<ComposerAttachmentsBarProps> = ({
  hasAttachments,
  theme,
  activePanel,
  attachedImageCount,
  onOpenMediaPanel,
  onRemovePhotos,
  attachedAudioCount,
  firstAudioFileName,
  onOpenSongPanel,
  onRemoveAudioFiles,
  newPostImageUrl,
  hasBandcampLink,
  bandcampTitle,
  onRemoveImageUrl,
  youtubeUrl,
  youtubeVideoTitle,
  onRemoveYoutube,
  attachedSongLabel,
  onRemoveSong,
  taggedBands,
  onRemoveTaggedBand,
  pollQuestion,
  onRemovePoll,
  merchDropName,
  merchDropPrice,
  onRemoveMerch,
  tapeTitle,
  tapeAudioUrl,
  onRemoveTape,
  eventLabel,
  eventDate,
  eventTicketUrl,
  onEditEvent,
  onClearEvent,
  localClassifiedTitle,
  localClassifiedType,
  localClassifiedPrice,
  onEditClassified,
  onClearClassified,
  postScope,
  onResetScope,
  hasAttachedPhoto,
  selectedAlbum,
  onClearAlbum,
}) => {
  if (!hasAttachments) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 pt-2 border-t ${theme.inputBorder}`}>
      <span className={`text-[9px] font-mono uppercase ${theme.accentText} font-bold mr-1`}>Attached:</span>

      {attachedImageCount > 0 && activePanel !== 'media' && (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono text-emerald-200">
          <ImageIcon className="w-3 h-3 text-emerald-400 shrink-0" />
          <button
            type="button"
            onClick={onOpenMediaPanel}
            className="hover:underline cursor-pointer"
          >
            {attachedImageCount === 1 ? '1 Photo' : `${attachedImageCount} Photos`}
          </button>
          <button
            type="button"
            onClick={onRemovePhotos}
            className="hover:text-rose-400 ml-0.5 cursor-pointer"
            aria-label="Remove attached photos"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      )}

      {attachedAudioCount > 0 && activePanel !== 'song' && (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-violet-500/15 border border-violet-500/40 text-[10px] font-mono text-violet-200">
          <FileAudio className="w-3 h-3 text-violet-400 shrink-0" />
          <button
            type="button"
            onClick={onOpenSongPanel}
            className="hover:underline cursor-pointer"
          >
            {attachedAudioCount === 1
              ? firstAudioFileName || '1 Audio File'
              : `${attachedAudioCount} Audio Files`}
          </button>
          <button
            type="button"
            onClick={onRemoveAudioFiles}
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
              <span>{bandcampTitle ? `Bandcamp: ${bandcampTitle}` : 'Bandcamp Track'}</span>
            </>
          ) : (
            <>
              <ImageIcon className={`w-3 h-3 ${theme.attachedTagIcon}`} />
              <span>Photo Link</span>
            </>
          )}
          <button
            type="button"
            onClick={onRemoveImageUrl}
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
            {youtubeVideoTitle ? `Video: ${youtubeVideoTitle}` : 'Video Embed'}
          </span>
          <button
            type="button"
            onClick={onRemoveYoutube}
            className="hover:text-rose-400 ml-0.5 shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      )}

      {attachedSongLabel && (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
          <Music className={`w-3 h-3 ${theme.attachedTagIcon}`} />
          <span>Song: {attachedSongLabel}</span>
          <button type="button" onClick={onRemoveSong} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
        </span>
      )}

      {taggedBands.map((band, bIdx) => (
        <span key={`tagged-band-${band}-${bIdx}`} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
          <Users className={`w-3 h-3 ${theme.attachedTagIcon}`} />
          <span>@{band}</span>
          <button type="button" onClick={() => onRemoveTaggedBand(band)} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
        </span>
      ))}

      {pollQuestion && (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
          <BarChart2 className={`w-3 h-3 ${theme.attachedTagIcon}`} />
          <span>Poll: {pollQuestion.substring(0, 18)}...</span>
          <button type="button" onClick={onRemovePoll} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
        </span>
      )}

      {merchDropName && (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
          <ShoppingBag className={`w-3 h-3 ${theme.attachedTagIcon}`} />
          <span>Merch: {merchDropName} (${merchDropPrice})</span>
          <button type="button" onClick={onRemoveMerch} className="hover:text-rose-400 ml-0.5"><X className="w-3 h-3" /></button>
        </span>
      )}

      {(tapeTitle || tapeAudioUrl) && (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
          <Radio className={`w-3 h-3 ${theme.attachedTagIcon}`} />
          <span>Tape: {tapeTitle || 'Live Tape'}</span>
          <button
            type="button"
            onClick={onRemoveTape}
            className="hover:text-rose-400 ml-0.5"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      )}

      {eventLabel && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-950/80 border border-amber-500/50 text-[10px] font-mono text-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.25)]">
          <Ticket className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-bold">
            Event: {eventLabel}
            {eventDate ? ` (${eventDate})` : ''}
            {eventTicketUrl ? ' 🎟️ Presale' : ''}
          </span>
          <button
            type="button"
            onClick={onEditEvent}
            className="text-amber-400 hover:text-amber-200 underline text-[9px] ml-1 cursor-pointer font-bold uppercase"
          >
            EDIT
          </button>
          <button
            type="button"
            onClick={onClearEvent}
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
            onClick={onEditClassified}
            className="text-amber-400 hover:text-amber-200 underline text-[9px] ml-1 cursor-pointer font-bold uppercase"
          >
            EDIT
          </button>
          <button
            type="button"
            onClick={onClearClassified}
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
          <button type="button" onClick={onResetScope} className="hover:text-rose-400 ml-0.5">
            <X className="w-3 h-3" />
          </button>
        </span>
      )}

      {hasAttachedPhoto && selectedAlbum && (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${theme.attachedTagBg} text-[10px] font-mono ${theme.badgeText}`}>
          <Folder className={`w-3 h-3 ${theme.attachedTagIcon}`} />
          <span>Photo Pit: {selectedAlbum}</span>
          <button type="button" onClick={onClearAlbum} className="hover:text-rose-400 ml-0.5 cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </span>
      )}
    </div>
  );
};
