import React from 'react';
import {
  Copy,
  Download,
  Flag,
  Pin,
  PinOff,
  Reply,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { HydratedThreadMessage } from '../../utils/groupMessagingUtils';
import { SettingsWorkspaceAccent } from '../settings/SettingsShell';
import { triggerSafeRemoteFileDownload } from '../../utils/financeExport';

const QUICK_REACTION_EMOJIS = ['🤘', '🔥', '💀', '⚡', '🖤', '🙌'] as const;

const REPORT_REASONS = [
  'Harassment or abusive language',
  'Spam or unsolicited promotion',
  'Scam or fraudulent booking offer',
  'Impersonation or safety concern',
] as const;

interface InboxMessageActionSheetProps {
  message: HydratedThreadMessage | null;
  isOwnMessage: boolean;
  isPinned?: boolean;
  workspaceAccent: SettingsWorkspaceAccent;
  onClose: () => void;
  onToggleReaction: (msgId: string, emoji: string) => void;
  onReply: (msg: HydratedThreadMessage) => void;
  onTogglePin?: (msg: HydratedThreadMessage) => void;
  onCopyText: (text: string) => void;
  onReport: (msg: HydratedThreadMessage) => void;
}

export const InboxMessageActionSheet: React.FC<InboxMessageActionSheetProps> = ({
  message,
  isOwnMessage,
  isPinned = false,
  workspaceAccent,
  onClose,
  onToggleReaction,
  onReply,
  onTogglePin,
  onCopyText,
  onReport,
}) => {
  if (!message) return null;

  return (
    <div
      className="fixed inset-0 z-[10075] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm bg-[#090a0f] border-t sm:border border-white/[0.12] rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="h-[2px] w-full"
          style={{
            background: `linear-gradient(90deg, transparent, ${workspaceAccent.hex}, transparent)`,
          }}
        />
        <div className="p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
              Message Actions
            </span>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              aria-label="Close message actions"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-around bg-[#12151e] border border-white/[0.08] rounded-xl p-2">
            {QUICK_REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onToggleReaction(message.id, emoji);
                  onClose();
                }}
                className="w-10 h-10 rounded-xl hover:bg-white/[0.08] text-lg flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onReply(message);
              }}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#12151e] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer"
            >
              <Reply className="w-4 h-4" style={{ color: workspaceAccent.hex }} />
              <span>Reply to message</span>
            </button>

            {onTogglePin && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onTogglePin(message);
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#12151e] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-semibold text-zinc-100 flex items-center gap-2.5 cursor-pointer"
              >
                {isPinned ? (
                  <PinOff className="w-4 h-4 text-amber-400" />
                ) : (
                  <Pin className="w-4 h-4" style={{ color: workspaceAccent.hex }} />
                )}
                <span>{isPinned ? 'Unpin message' : 'Pin message'}</span>
              </button>
            )}

            {message.textContent && (
              <button
                type="button"
                onClick={() => {
                  onCopyText(message.textContent);
                  onClose();
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#12151e] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-semibold text-zinc-200 flex items-center gap-2.5 cursor-pointer"
              >
                <Copy className="w-4 h-4 text-zinc-400" />
                <span>Copy text</span>
              </button>
            )}

            {!isOwnMessage && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReport(message);
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-xs font-semibold text-amber-300 flex items-center gap-2.5 cursor-pointer"
              >
                <Flag className="w-4 h-4" />
                <span>Report message</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface InboxReportMessageModalProps {
  message: HydratedThreadMessage | null;
  reason: string;
  setReason: (reason: string) => void;
  onClose: () => void;
  onSubmit: (msg: HydratedThreadMessage, reason: string) => void;
}

export const InboxReportMessageModal: React.FC<InboxReportMessageModalProps> = ({
  message,
  reason,
  setReason,
  onClose,
  onSubmit,
}) => {
  if (!message) return null;

  return (
    <div
      className="fixed inset-0 z-[10085] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-[#090a0f] border border-amber-500/30 rounded-2xl p-5 shadow-2xl space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-amber-300">
            <Flag className="w-4 h-4" />
            <h3 className="text-sm font-bold">Report Message</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="Close report modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-400">
          Select why you are flagging this message for moderation review:
        </p>

        <div className="space-y-1.5">
          {REPORT_REASONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setReason(option)}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs border transition-colors cursor-pointer ${
                reason === option
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 font-semibold'
                  : 'bg-[#12151e] border-white/[0.07] text-zinc-300 hover:text-white'
              }`}
            >
              {option}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[42px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSubmit(message, reason)}
            className="flex-1 min-h-[42px] rounded-xl bg-amber-500 hover:bg-amber-400 text-[#050608] text-xs font-bold cursor-pointer"
          >
            Submit Report
          </button>
        </div>
      </div>
    </div>
  );
};

export interface LightboxImagePayload {
  url: string;
  caption?: string;
  senderName?: string;
  timestamp?: string;
}

interface InboxMediaLightboxModalProps {
  image: LightboxImagePayload | null;
  workspaceAccent: SettingsWorkspaceAccent;
  zoom: {
    scale: number;
    zoomIn: () => void;
    zoomOut: () => void;
    reset: () => void;
    containerProps: Record<string, any>;
    imageStyle: React.CSSProperties;
  };
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const InboxMediaLightboxModal: React.FC<InboxMediaLightboxModalProps> = ({
  image,
  workspaceAccent,
  zoom,
  onClose,
  onNotify,
}) => {
  if (!image) return null;

  return (
    <div
      className="fixed inset-0 z-[10085] bg-black/95 backdrop-blur-2xl flex flex-col justify-between select-none animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full px-4 sm:px-6 py-3.5 bg-gradient-to-b from-black/90 via-black/60 to-transparent flex items-center justify-between gap-3 z-20"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-white truncate">
              {image.senderName || 'Shared Media'}
            </span>
            {image.timestamp && (
              <span className="text-[11px] text-zinc-400 tabular-nums">
                • {image.timestamp}
              </span>
            )}
          </div>
          <span className="text-[11px] text-zinc-400">
            Pinch or double-tap to zoom • Drag to pan
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="flex items-center bg-[#090a0f]/95 border border-white/[0.12] rounded-xl p-1">
            <button
              type="button"
              onClick={() => zoom.zoomOut()}
              disabled={zoom.scale <= 1}
              className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-40 transition-colors cursor-pointer"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span
              className="px-2 text-xs font-mono font-semibold tabular-nums min-w-[48px] text-center"
              style={{ color: workspaceAccent.hex }}
            >
              {Math.round(zoom.scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => zoom.zoomIn()}
              disabled={zoom.scale >= 5}
              className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-40 transition-colors cursor-pointer"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {zoom.scale > 1 && (
              <button
                type="button"
                onClick={() => zoom.reset()}
                className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer border-l border-white/[0.08] ml-0.5"
                title="Reset zoom"
                aria-label="Reset zoom"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void triggerSafeRemoteFileDownload({
                url: image.url,
                filename: `nexus-media-${Date.now()}.jpg`,
                mimeType: 'image/jpeg',
                triggerNotification: onNotify,
              });
            }}
            className="p-2.5 rounded-xl bg-[#090a0f]/95 hover:bg-white/[0.08] border border-white/[0.12] text-zinc-200 hover:text-white transition-colors cursor-pointer"
            title="Save full resolution"
            aria-label="Save full resolution"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-xl bg-[#090a0f]/95 hover:bg-rose-500/20 border border-white/[0.12] hover:border-rose-500/40 text-zinc-200 hover:text-rose-300 transition-colors cursor-pointer"
            title="Close lightbox"
            aria-label="Close lightbox"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        className="flex-1 w-full h-full flex items-center justify-center overflow-hidden p-2 sm:p-6 relative"
        onClick={(e) => e.stopPropagation()}
        {...zoom.containerProps}
      >
        <img
          src={image.url}
          alt={image.caption || 'Full size media'}
          style={zoom.imageStyle}
          className="max-w-full max-h-[82vh] w-auto h-auto object-contain rounded-lg shadow-2xl select-none"
          draggable={false}
        />
      </div>

      {image.caption ? (
        <div
          className="w-full px-6 py-4 bg-gradient-to-t from-black/90 via-black/70 to-transparent text-center z-20"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-sm text-zinc-100 max-w-2xl mx-auto leading-relaxed break-words">
            {image.caption}
          </p>
        </div>
      ) : (
        <div className="h-4 shrink-0" />
      )}
    </div>
  );
};
