import React, { useRef } from 'react';
import { Upload } from 'lucide-react';
import { useSettingsAccent } from '../SettingsShell';
import { PersistedWorkspaceKey } from '../../../utils/workspacePreference';

export interface SharedMediaUploaderGridProps {
  workspace?: PersistedWorkspaceKey | string;
  sectionHeading?: string;
  avatarLabel: string;
  avatarUrl?: string | null;
  avatarAlt?: string;
  avatarButtonLabel?: string;
  avatarPlaceholder?: React.ReactNode;
  avatarInputId?: string;
  onAvatarUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onAvatarRemove: () => void;
  bannerLabel: string;
  bannerUrl?: string | null;
  bannerAlt?: string;
  bannerButtonLabel?: string;
  bannerPlaceholder?: React.ReactNode;
  bannerInputId?: string;
  onBannerUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onBannerRemove: () => void;
  bannerHeightClass?: string;
  isUploading?: boolean;
}

/**
 * Shared Obsidian 2.0 Identity / Media Assets uploader grid used across
 * Promoter, Creative, and Label settings with dynamic workspace accents.
 */
export const SharedMediaUploaderGrid: React.FC<SharedMediaUploaderGridProps> = ({
  workspace,
  sectionHeading,
  avatarLabel,
  avatarUrl,
  avatarAlt = 'Logo',
  avatarButtonLabel = 'Upload Logo',
  avatarPlaceholder,
  avatarInputId,
  onAvatarUpload,
  onAvatarRemove,
  bannerLabel,
  bannerUrl,
  bannerAlt = 'Banner',
  bannerButtonLabel = 'Upload Banner',
  bannerPlaceholder,
  bannerInputId,
  onBannerUpload,
  onBannerRemove,
  bannerHeightClass = 'h-24',
  isUploading = false,
}) => {
  const accent = useSettingsAccent(workspace);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-4">
      {sectionHeading && (
        <h4
          className={`text-[10.5px] uppercase font-mono tracking-widest font-bold border-b border-white/[0.07] pb-2 flex items-center gap-2 ${accent.textClass}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${accent.dotClass}`} />
          {sectionHeading}
        </h4>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
        {/* Emblem / Avatar Uploader */}
        <div className="space-y-3 flex flex-col items-center justify-center p-4 bg-[#07080d] border border-white/[0.07] rounded-xl">
          <span className="text-[9px] font-mono text-zinc-400 uppercase tracking-wider block self-start font-bold">
            {avatarLabel}
          </span>
          <div className="relative group w-24 h-24 rounded-xl overflow-hidden border border-white/[0.1] bg-[#0e1017] flex items-center justify-center shadow-md">
            {avatarUrl ? (
              <>
                <img
                  src={avatarUrl}
                  alt={avatarAlt}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onAvatarRemove();
                  }}
                  className="absolute top-1 right-1 bg-red-600 hover:bg-red-700 text-white rounded-full w-4 h-4 flex items-center justify-center text-[9px] font-bold border border-zinc-950 z-10 cursor-pointer"
                  title="Remove logo"
                >
                  ×
                </button>
              </>
            ) : (
              avatarPlaceholder || (
                <span className="text-[9px] font-mono text-zinc-500 uppercase">[ NO LOGO ]</span>
              )
            )}
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => avatarInputRef.current?.click()}
            className={`w-full flex items-center justify-center gap-2 py-2 bg-[#11131b] hover:bg-[#171a24] border border-white/[0.1] rounded-lg text-[10px] font-mono uppercase font-bold transition-all cursor-pointer disabled:opacity-50 ${accent.textClass}`}
          >
            <Upload className="w-3 h-3" />
            {avatarButtonLabel}
          </button>
          <input
            ref={avatarInputRef}
            id={avatarInputId}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={onAvatarUpload}
          />
        </div>

        {/* Cover / Banner Uploader */}
        <div className="space-y-3 flex flex-col items-center justify-center p-4 bg-[#07080d] border border-white/[0.07] rounded-xl">
          <span className="text-[9px] font-mono text-zinc-400 uppercase tracking-wider block self-start font-bold">
            {bannerLabel}
          </span>
          <div
            className={`relative group w-full ${bannerHeightClass} rounded-xl overflow-hidden border border-white/[0.1] bg-[#0e1017] flex items-center justify-center shadow-md`}
          >
            {bannerUrl ? (
              <>
                <img
                  src={bannerUrl}
                  alt={bannerAlt}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onBannerRemove();
                  }}
                  className="absolute top-1 right-1 bg-red-600 hover:bg-red-700 text-white rounded-full w-4 h-4 flex items-center justify-center text-[9px] font-bold border border-zinc-950 z-10 cursor-pointer"
                  title="Remove banner"
                >
                  ×
                </button>
              </>
            ) : (
              bannerPlaceholder || (
                <span className="text-[9px] font-mono text-zinc-500 uppercase">[ NO BANNER ]</span>
              )
            )}
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => bannerInputRef.current?.click()}
            className={`w-full flex items-center justify-center gap-2 py-2 bg-[#11131b] hover:bg-[#171a24] border border-white/[0.1] rounded-lg text-[10px] font-mono uppercase font-bold transition-all cursor-pointer disabled:opacity-50 ${accent.textClass}`}
          >
            <Upload className="w-3 h-3" />
            {bannerButtonLabel}
          </button>
          <input
            ref={bannerInputRef}
            id={bannerInputId}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={onBannerUpload}
          />
        </div>
      </div>
    </div>
  );
};
