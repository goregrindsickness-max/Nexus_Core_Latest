import React from 'react';
import { Camera, Plus, Search, X } from 'lucide-react';

export const PHOTOPIT_WORKSPACE_ACCENT_HEX = {
  band: '#39ff14',
  promoter: '#facc15',
  label: '#f97316',
  creative: '#ec4899',
  fan_only: '#22d3ee',
  industry_pro: '#a855f7',
} as const;

export function getPhotoPitAccentClasses(workspaceRole?: string): {
  accentHex: string;
  assetCountText: string;
  chipActive: string;
  chipActiveCount: string;
  searchIcon: string;
} {
  switch (workspaceRole) {
    case 'band':
      return {
        accentHex: PHOTOPIT_WORKSPACE_ACCENT_HEX.band,
        assetCountText: 'text-[#39ff14]',
        chipActive: 'bg-[#39ff14]/15 border-[#39ff14]/60 text-[#39ff14] shadow-[0_0_14px_rgba(57,255,20,0.18)]',
        chipActiveCount: 'text-[#39ff14]',
        searchIcon: 'text-[#39ff14]/70',
      };
    case 'promoter':
      return {
        accentHex: PHOTOPIT_WORKSPACE_ACCENT_HEX.promoter,
        assetCountText: 'text-[#facc15]',
        chipActive: 'bg-[#facc15]/15 border-[#facc15]/60 text-[#facc15] shadow-[0_0_14px_rgba(250,204,21,0.18)]',
        chipActiveCount: 'text-[#facc15]',
        searchIcon: 'text-[#facc15]/70',
      };
    case 'label':
      return {
        accentHex: PHOTOPIT_WORKSPACE_ACCENT_HEX.label,
        assetCountText: 'text-[#f97316]',
        chipActive: 'bg-[#f97316]/15 border-[#f97316]/60 text-[#f97316] shadow-[0_0_14px_rgba(249,115,22,0.18)]',
        chipActiveCount: 'text-[#f97316]',
        searchIcon: 'text-[#f97316]/70',
      };
    case 'creative':
      return {
        accentHex: PHOTOPIT_WORKSPACE_ACCENT_HEX.creative,
        assetCountText: 'text-[#ec4899]',
        chipActive: 'bg-[#ec4899]/15 border-[#ec4899]/60 text-[#ec4899] shadow-[0_0_14px_rgba(236,72,153,0.18)]',
        chipActiveCount: 'text-[#ec4899]',
        searchIcon: 'text-[#ec4899]/70',
      };
    case 'fan_only':
      return {
        accentHex: PHOTOPIT_WORKSPACE_ACCENT_HEX.fan_only,
        assetCountText: 'text-[#22d3ee]',
        chipActive: 'bg-[#22d3ee]/15 border-[#22d3ee]/60 text-[#22d3ee] shadow-[0_0_14px_rgba(34,211,238,0.18)]',
        chipActiveCount: 'text-[#22d3ee]',
        searchIcon: 'text-[#22d3ee]/70',
      };
    case 'industry_pro':
      return {
        accentHex: PHOTOPIT_WORKSPACE_ACCENT_HEX.industry_pro,
        assetCountText: 'text-[#a855f7]',
        chipActive: 'bg-[#a855f7]/15 border-[#a855f7]/60 text-[#a855f7] shadow-[0_0_14px_rgba(168,85,247,0.18)]',
        chipActiveCount: 'text-[#a855f7]',
        searchIcon: 'text-[#a855f7]/70',
      };
    default:
      return {
        accentHex: '#00ffcc',
        assetCountText: 'text-[#00ffcc]',
        chipActive: 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc] shadow-[0_0_14px_rgba(0,255,204,0.18)]',
        chipActiveCount: 'text-[#00ffcc]',
        searchIcon: 'text-[#00ffcc]/70',
      };
  }
}

export interface PhotoPitFilterHeaderProps {
  heroBackdropPhotos: string[];
  totalAssetCount: number;
  gallerySearchQuery: string;
  onSearchChange: (value: string) => void;
  onUploadInit: (e: React.ChangeEvent<HTMLInputElement>) => void;
  foldersList: string[];
  folderCounts: Record<string, number>;
  selectedFolder: string;
  onSelectFolder: (folder: string) => void;
  workspaceRole?: string;
}

export const PhotoPitFilterHeader: React.FC<PhotoPitFilterHeaderProps> = ({
  heroBackdropPhotos,
  totalAssetCount,
  gallerySearchQuery,
  onSearchChange,
  onUploadInit,
  foldersList,
  folderCounts,
  selectedFolder,
  onSelectFolder,
  workspaceRole,
}) => {
  const accent = getPhotoPitAccentClasses(workspaceRole);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-[#090a0f] border border-purple-500/35 px-4 py-6 sm:px-8 sm:py-7 mb-5 text-center shadow-[0_0_40px_rgba(147,51,234,0.22),inset_0_1px_0_rgba(255,255,255,0.07)]">
      {/* Live Ambient Photo Backdrop */}
      {heroBackdropPhotos.length > 0 && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 grid ${
            heroBackdropPhotos.length === 1
              ? 'grid-cols-1'
              : heroBackdropPhotos.length === 2
                ? 'grid-cols-2'
                : 'grid-cols-3'
          } gap-0 opacity-20 blur-xl scale-105 saturate-150`}
        >
          {heroBackdropPhotos.map((src, bIdx) => (
            <img
              key={`pit_hero_bg_${bIdx}`}
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ))}
        </div>
      )}

      {/* Photo Scrim (sits beneath the cyber glow & diagonal grid so both pop vividly like the Shop header) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#090a0f]/55 via-[#090a0f]/65 to-[#090a0f]/85"
      />

      {/* Dual-Tone Cyber Prism Aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(147,51,234,0.28),transparent_60%),radial-gradient(ellipse_at_bottom_right,rgba(34,211,238,0.18),transparent_58%),radial-gradient(ellipse_at_bottom_left,rgba(217,70,239,0.15),transparent_58%)]"
      />

      {/* Crisp Diagonal Crosshatch Grid (Cyan 45deg / Purple -45deg) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(45deg,rgba(34,211,238,0.055)_0px,rgba(34,211,238,0.055)_1px,transparent_1px,transparent_22px),repeating-linear-gradient(-45deg,rgba(168,85,247,0.065)_0px,rgba(168,85,247,0.065)_1px,transparent_1px,transparent_22px)]"
      />

      {/* Top Edge Laser Highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/85 to-transparent"
      />

      {/* Camera Viewfinder Corner Reticles */}
      <span aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t-2 border-l-2 border-cyan-400/90 rounded-tl-[2px]" />
      <span aria-hidden="true" className="pointer-events-none absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t-2 border-r-2 border-fuchsia-400/90 rounded-tr-[2px]" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b-2 border-l-2 border-purple-400/90 rounded-bl-[2px]" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b-2 border-r-2 border-cyan-400/90 rounded-br-[2px]" />

      <div className="relative z-10 flex flex-col items-center">
        <div className="h-px w-24 mb-3 bg-gradient-to-r from-transparent via-cyan-400/85 to-transparent" />

        <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-[0.06em] text-white inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 drop-shadow-[0_0_16px_rgba(168,85,247,0.4)]">
          <Camera className="w-6 h-6 text-cyan-300 shrink-0 drop-shadow-[0_0_10px_rgba(34,211,238,0.65)]" />
          <span>PHOTO</span>
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-fuchsia-400 to-purple-400">
            PIT
          </span>
        </h2>

        <p className="text-xs text-zinc-300/85 mt-2 max-w-lg mx-auto leading-relaxed">
          Live media vault for press shots, flyers, and artwork ·{' '}
          <span className={`font-mono ${accent.assetCountText} font-bold tabular-nums`}>
            {totalAssetCount} Asset{totalAssetCount === 1 ? '' : 's'}
          </span>
        </p>

        <div className="h-px w-48 sm:w-64 my-4 bg-gradient-to-r from-transparent via-purple-400/35 to-transparent" />

        {/* Centered Search & Upload Bar */}
        <div className="w-full max-w-xl flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${accent.searchIcon} pointer-events-none`} />
            <input
              type="text"
              placeholder="Search vault photos..."
              value={gallerySearchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full bg-[#0d0f17]/90 backdrop-blur-sm border border-white/15 focus:border-cyan-400/60 rounded-xl pl-9 pr-8 py-2.5 text-xs text-white placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20 transition-all text-left"
            />
            {gallerySearchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <label className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-800 via-purple-700 to-fuchsia-700 hover:from-purple-700 hover:via-purple-600 hover:to-fuchsia-600 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border border-cyan-400/45 shadow-[0_0_20px_rgba(147,51,234,0.38)] transition-all cursor-pointer whitespace-nowrap shrink-0">
            <Plus className="w-3.5 h-3.5 text-cyan-300" />
            <span>Add Photos</span>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={onUploadInit}
              className="sr-only"
            />
          </label>
        </div>

        {/* Centered Quick-Filter Folder Buttons */}
        <div className="mt-4 w-full flex items-center justify-start sm:justify-center gap-2 overflow-x-auto sm:flex-wrap scrollbar-none pb-0.5">
          {foldersList.map((folder, idx) => {
            const count = folderCounts[folder] || 0;
            const isActive = selectedFolder.toLowerCase() === folder.toLowerCase();
            return (
              <button
                key={`pit_chip_${folder}_${idx}`}
                type="button"
                onClick={() => onSelectFolder(folder)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold font-mono tabular-nums transition-all cursor-pointer whitespace-nowrap backdrop-blur-sm ${
                  isActive
                    ? accent.chipActive
                    : 'bg-[#0d0f17]/85 border-white/15 text-zinc-200 hover:border-purple-400/50 hover:text-white'
                }`}
              >
                <span className="truncate max-w-[140px]">{folder}</span>
                <span
                  className={`text-[10px] ${
                    isActive ? accent.chipActiveCount : 'text-zinc-400'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
