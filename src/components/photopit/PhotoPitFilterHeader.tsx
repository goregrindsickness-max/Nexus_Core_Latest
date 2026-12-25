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
    <div className="relative overflow-hidden rounded-2xl bg-[#09090b] border border-zinc-800/90 px-4 py-6 sm:px-8 sm:py-7 mb-5 text-center shadow-[0_0_32px_rgba(168,85,247,0.12)]">
      {/* Subtle Vault Aura + Cyberpunk Grid & Dual-Neon Wash */}
      {heroBackdropPhotos.length > 0 && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 grid ${
            heroBackdropPhotos.length === 1
              ? 'grid-cols-1'
              : heroBackdropPhotos.length === 2
                ? 'grid-cols-2'
                : 'grid-cols-3'
          } gap-0 opacity-15 blur-2xl scale-110 saturate-125`}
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
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.16),transparent_62%),radial-gradient(ellipse_at_bottom,rgba(0,255,204,0.09),transparent_65%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(0,255,204,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(168,85,247,0.035)_1px,transparent_1px)] bg-[size:24px_24px]"
      />

      {/* HUD Corner Reticle Brackets */}
      <span aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t-2 border-l-2 border-[#00ffcc]/75" />
      <span aria-hidden="true" className="pointer-events-none absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t-2 border-r-2 border-[#A855F7]/75" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b-2 border-l-2 border-[#A855F7]/75" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b-2 border-r-2 border-[#00ffcc]/75" />

      <div className="relative z-10 flex flex-col items-center">
        <div className="h-px w-24 mb-3 bg-gradient-to-r from-transparent via-[#00ffcc]/80 to-transparent" />

        <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-[0.06em] text-white inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 drop-shadow-[0_0_14px_rgba(168,85,247,0.35)]">
          <Camera className="w-6 h-6 text-[#00ffcc] shrink-0 drop-shadow-[0_0_8px_rgba(0,255,204,0.55)]" />
          <span>PHOTO</span>
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#00ffcc] via-purple-400 to-[#A855F7]">
            PIT
          </span>
        </h2>

        <p className="text-xs text-zinc-400 mt-2 max-w-lg mx-auto leading-relaxed">
          Live media vault for press shots, flyers, and artwork ·{' '}
          <span className={`font-mono ${accent.assetCountText} font-bold tabular-nums`}>
            {totalAssetCount} Asset{totalAssetCount === 1 ? '' : 's'}
          </span>
        </p>

        <div className="h-px w-48 sm:w-64 my-4 bg-gradient-to-r from-transparent via-zinc-700/80 to-transparent" />

        {/* Centered Search & Upload Bar */}
        <div className="w-full max-w-xl flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${accent.searchIcon} pointer-events-none`} />
            <input
              type="text"
              placeholder="Search vault photos..."
              value={gallerySearchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full bg-[#121216]/90 border border-zinc-800 focus:border-[#00ffcc]/60 rounded-xl pl-9 pr-8 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#00ffcc]/20 transition-all text-left"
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

          <label className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border border-[#00ffcc]/40 shadow-[0_0_18px_rgba(168,85,247,0.35)] transition-all cursor-pointer whitespace-nowrap shrink-0">
            <Plus className="w-3.5 h-3.5 text-[#00ffcc]" />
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
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold font-mono tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? accent.chipActive
                    : 'bg-[#121216]/90 border-zinc-800 text-zinc-300 hover:border-[#00ffcc]/50 hover:text-white'
                }`}
              >
                <span className="truncate max-w-[140px]">{folder}</span>
                <span
                  className={`text-[10px] ${
                    isActive ? accent.chipActiveCount : 'text-zinc-500'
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
