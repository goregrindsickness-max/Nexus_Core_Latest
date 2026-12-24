import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  Guitar,
  Lock,
  Palette,
  Ticket,
  User,
} from 'lucide-react';
import { SingleCropAdjuster } from './ImageCropAdjuster';
import { resolveSettingsAccent, SettingsWorkspaceAccent } from '../settings/SettingsShell';

export interface CropFieldState {
  imageUrl: string;
  scale: number;
  setScale: React.Dispatch<React.SetStateAction<number>>;
  posX: number;
  setPosX: React.Dispatch<React.SetStateAction<number>>;
  posY: number;
  setPosY: React.Dispatch<React.SetStateAction<number>>;
  isDragging: boolean;
  setIsDragging: (dragging: boolean) => void;
  setNaturalSize: (size: { width: number; height: number }) => void;
}

interface VisualIdentityStepProps {
  activeUserRoles: string[];
  isWorkspaceRegistration: boolean;
  isPersonalProfileAccordionOpen: boolean;
  setIsPersonalProfileAccordionOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isLoading: boolean;
  activeAccent: SettingsWorkspaceAccent;
  onFileChange: (file: File, target: string) => void;
  onSubmit: () => void;
  personalAvatar: CropFieldState;
  personalBanner: CropFieldState;
  bandName: string;
  bandLogo: CropFieldState;
  bandBanner: CropFieldState;
  creativeDisplayName: string;
  creativeAvatar: CropFieldState;
  creativeBanner: CropFieldState;
  labelDisplayName: string;
  labelAvatar: CropFieldState;
  labelBanner: CropFieldState;
  promoterDisplayName: string;
  promoterLogo: CropFieldState;
  promoterCover: CropFieldState;
}

export const VisualIdentityStep: React.FC<VisualIdentityStepProps> = ({
  activeUserRoles,
  isWorkspaceRegistration,
  isPersonalProfileAccordionOpen,
  setIsPersonalProfileAccordionOpen,
  isLoading,
  activeAccent,
  onFileChange,
  onSubmit,
  personalAvatar,
  personalBanner,
  bandName,
  bandLogo,
  bandBanner,
  creativeDisplayName,
  creativeAvatar,
  creativeBanner,
  labelDisplayName,
  labelAvatar,
  labelBanner,
  promoterDisplayName,
  promoterLogo,
  promoterCover,
}) => {
  const personalAccent = resolveSettingsAccent(isWorkspaceRegistration ? 'industry_pro' : 'fan_only');
  const bandAccent = resolveSettingsAccent('band');
  const creativeAccent = resolveSettingsAccent('creative');
  const labelAccent = resolveSettingsAccent('label');
  const promoterAccent = resolveSettingsAccent('promoter');

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div className="text-center mb-4">
        <h2 className="text-lg font-black text-white tracking-tight uppercase">
          Visual Identity Setup
        </h2>
        <p className="text-[11px] text-zinc-400 mt-1">
          Configure separate artwork for your personal profile and registered workspaces.
        </p>
      </div>

      {/* 1. PERSONAL / OPERATOR ACCOUNT IDENTITY */}
      <section
        className="p-4 bg-[#0d1017] rounded-2xl border border-white/[0.08] space-y-4 overflow-hidden relative"
        style={{ borderColor: `${personalAccent.hex}33` }}
      >
        <div
          className="absolute top-0 left-0 right-0 h-[2px]"
          style={{
            background: `linear-gradient(90deg, transparent, ${personalAccent.hex}, transparent)`,
          }}
        />
        <button
          type="button"
          onClick={() => setIsPersonalProfileAccordionOpen((prev) => !prev)}
          className="w-full flex items-center justify-between text-left focus:outline-none group pb-2 border-b border-white/[0.06] cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: `${personalAccent.hex}18`,
                borderColor: `${personalAccent.hex}44`,
              }}
            >
              <User className="w-3.5 h-3.5" style={{ color: personalAccent.hex }} />
            </div>
            <h3
              className="text-xs font-mono font-bold uppercase tracking-wider truncate"
              style={{ color: personalAccent.hex }}
            >
              1. Personal Account Profile
            </h3>
            {isWorkspaceRegistration && (
              <span className="px-2 py-0.5 text-[9px] font-mono bg-amber-500/10 border border-amber-500/35 text-amber-300 rounded-md flex items-center gap-1 shrink-0">
                <Lock className="w-2.5 h-2.5" /> Read-Only
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-zinc-400 group-hover:text-white text-xs shrink-0">
            <span className="text-[10px] font-mono text-zinc-500 hidden sm:inline">
              {isPersonalProfileAccordionOpen ? 'Collapse' : 'Expand'}
            </span>
            {isPersonalProfileAccordionOpen ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </div>
        </button>

        {!isPersonalProfileAccordionOpen && (
          <div className="p-3 bg-[#090a0f] border border-white/[0.07] rounded-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {personalAvatar.imageUrl ? (
                <img
                  src={personalAvatar.imageUrl}
                  alt="Personal Avatar"
                  className="w-9 h-9 rounded-full object-cover border border-white/[0.12] shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[#141720] border border-white/[0.08] flex items-center justify-center shrink-0">
                  <User className="w-4 h-4 text-zinc-400" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-200 truncate">
                  Personal Identity Attached
                </div>
                <div className="text-[10px] font-mono text-zinc-500 truncate">
                  {isWorkspaceRegistration
                    ? 'Locked during workspace setup · Editable in Settings'
                    : 'Personal avatar and cover banner'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsPersonalProfileAccordionOpen(true)}
              className="text-[10px] font-mono font-semibold hover:underline shrink-0 cursor-pointer"
              style={{ color: personalAccent.hex }}
            >
              Inspect
            </button>
          </div>
        )}

        {isPersonalProfileAccordionOpen && (
          <div className="space-y-4 pt-1">
            {isWorkspaceRegistration && (
              <div className="p-2.5 bg-amber-500/10 border border-amber-500/25 rounded-xl text-[10.5px] font-mono text-amber-300 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span>
                  Personal account visuals are read-only while registering a workspace. Upload workspace visuals below.
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-6">
              <SingleCropAdjuster
                label="PERSONAL PROFILE AVATAR (1:1 ASPECT)"
                type="avatar"
                imageUrl={personalAvatar.imageUrl}
                scale={personalAvatar.scale}
                setScale={personalAvatar.setScale}
                posX={personalAvatar.posX}
                setPosX={personalAvatar.setPosX}
                posY={personalAvatar.posY}
                setPosY={personalAvatar.setPosY}
                baseWidth={220}
                baseHeight={220}
                isDragging={personalAvatar.isDragging}
                setIsDragging={personalAvatar.setIsDragging}
                setNaturalSize={personalAvatar.setNaturalSize}
                onFileSelect={(file) => onFileChange(file, 'avatar')}
                accentColor="emerald"
                disabled={isWorkspaceRegistration}
              />

              <SingleCropAdjuster
                label="PERSONAL PROFILE BANNER"
                type="banner"
                imageUrl={personalBanner.imageUrl}
                scale={personalBanner.scale}
                setScale={personalBanner.setScale}
                posX={personalBanner.posX}
                setPosX={personalBanner.setPosX}
                posY={personalBanner.posY}
                setPosY={personalBanner.setPosY}
                baseWidth={400}
                baseHeight={180}
                isDragging={personalBanner.isDragging}
                setIsDragging={personalBanner.setIsDragging}
                setNaturalSize={personalBanner.setNaturalSize}
                onFileSelect={(file) => onFileChange(file, 'banner')}
                accentColor="purple"
                disabled={isWorkspaceRegistration}
              />
            </div>
          </div>
        )}
      </section>

      {/* 2. BAND WORKSPACE VISUAL IDENTITY */}
      {activeUserRoles.includes('BAND') && (
        <section
          className="p-4 bg-[#0d1017] rounded-2xl border space-y-4 overflow-hidden relative"
          style={{ borderColor: `${bandAccent.hex}44` }}
        >
          <div
            className="absolute top-0 left-0 right-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, transparent, ${bandAccent.hex}, transparent)`,
            }}
          />
          <div className="flex items-center gap-2.5 border-b border-white/[0.06] pb-2">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: `${bandAccent.hex}18`,
                borderColor: `${bandAccent.hex}44`,
              }}
            >
              <Guitar className="w-3.5 h-3.5" style={{ color: bandAccent.hex }} />
            </div>
            <h3
              className="text-xs font-mono font-bold uppercase tracking-wider truncate"
              style={{ color: bandAccent.hex }}
            >
              Band Workspace: {bandName || 'Band Profile'}
            </h3>
          </div>
          <p className="text-[11px] text-zinc-400">
            Upload a dedicated logo and cover banner for your band, kept separate from your personal profile.
          </p>
          <div className="grid grid-cols-1 gap-6">
            <SingleCropAdjuster
              label="BAND LOGO / AVATAR (1:1 ASPECT)"
              type="avatar"
              imageUrl={bandLogo.imageUrl}
              scale={bandLogo.scale}
              setScale={bandLogo.setScale}
              posX={bandLogo.posX}
              setPosX={bandLogo.setPosX}
              posY={bandLogo.posY}
              setPosY={bandLogo.setPosY}
              baseWidth={220}
              baseHeight={220}
              isDragging={bandLogo.isDragging}
              setIsDragging={bandLogo.setIsDragging}
              setNaturalSize={bandLogo.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'band_logo')}
              accentColor="emerald"
            />
            <SingleCropAdjuster
              label="BAND COVER BANNER"
              type="banner"
              imageUrl={bandBanner.imageUrl}
              scale={bandBanner.scale}
              setScale={bandBanner.setScale}
              posX={bandBanner.posX}
              setPosX={bandBanner.setPosX}
              posY={bandBanner.posY}
              setPosY={bandBanner.setPosY}
              baseWidth={400}
              baseHeight={180}
              isDragging={bandBanner.isDragging}
              setIsDragging={bandBanner.setIsDragging}
              setNaturalSize={bandBanner.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'band_banner')}
              accentColor="emerald"
            />
          </div>
        </section>
      )}

      {/* 3. CREATIVE WORKSPACE VISUAL IDENTITY */}
      {activeUserRoles.includes('CREATIVE') && (
        <section
          className="p-4 bg-[#0d1017] rounded-2xl border space-y-4 overflow-hidden relative"
          style={{ borderColor: `${creativeAccent.hex}44` }}
        >
          <div
            className="absolute top-0 left-0 right-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, transparent, ${creativeAccent.hex}, transparent)`,
            }}
          />
          <div className="flex items-center gap-2.5 border-b border-white/[0.06] pb-2">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: `${creativeAccent.hex}18`,
                borderColor: `${creativeAccent.hex}44`,
              }}
            >
              <Palette className="w-3.5 h-3.5" style={{ color: creativeAccent.hex }} />
            </div>
            <h3
              className="text-xs font-mono font-bold uppercase tracking-wider truncate"
              style={{ color: creativeAccent.hex }}
            >
              Creative Workspace: {creativeDisplayName || 'Creative Studio'}
            </h3>
          </div>
          <p className="text-[11px] text-zinc-400">
            Dedicated avatar and cover banner for your creative producer or designer portfolio.
          </p>
          <div className="grid grid-cols-1 gap-6">
            <SingleCropAdjuster
              label="CREATIVE PORTFOLIO AVATAR (1:1 ASPECT)"
              type="avatar"
              imageUrl={creativeAvatar.imageUrl}
              scale={creativeAvatar.scale}
              setScale={creativeAvatar.setScale}
              posX={creativeAvatar.posX}
              setPosX={creativeAvatar.setPosX}
              posY={creativeAvatar.posY}
              setPosY={creativeAvatar.setPosY}
              baseWidth={220}
              baseHeight={220}
              isDragging={creativeAvatar.isDragging}
              setIsDragging={creativeAvatar.setIsDragging}
              setNaturalSize={creativeAvatar.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'creative_avatar')}
              accentColor="purple"
            />
            <SingleCropAdjuster
              label="CREATIVE PORTFOLIO BANNER"
              type="banner"
              imageUrl={creativeBanner.imageUrl}
              scale={creativeBanner.scale}
              setScale={creativeBanner.setScale}
              posX={creativeBanner.posX}
              setPosX={creativeBanner.setPosX}
              posY={creativeBanner.posY}
              setPosY={creativeBanner.setPosY}
              baseWidth={400}
              baseHeight={180}
              isDragging={creativeBanner.isDragging}
              setIsDragging={creativeBanner.setIsDragging}
              setNaturalSize={creativeBanner.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'creative_banner')}
              accentColor="purple"
            />
          </div>
        </section>
      )}

      {/* 4. LABEL WORKSPACE VISUAL IDENTITY */}
      {activeUserRoles.includes('LABEL') && (
        <section
          className="p-4 bg-[#0d1017] rounded-2xl border space-y-4 overflow-hidden relative"
          style={{ borderColor: `${labelAccent.hex}44` }}
        >
          <div
            className="absolute top-0 left-0 right-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, transparent, ${labelAccent.hex}, transparent)`,
            }}
          />
          <div className="flex items-center gap-2.5 border-b border-white/[0.06] pb-2">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: `${labelAccent.hex}18`,
                borderColor: `${labelAccent.hex}44`,
              }}
            >
              <Disc3 className="w-3.5 h-3.5" style={{ color: labelAccent.hex }} />
            </div>
            <h3
              className="text-xs font-mono font-bold uppercase tracking-wider truncate"
              style={{ color: labelAccent.hex }}
            >
              Record Label Workspace: {labelDisplayName || 'Record Label'}
            </h3>
          </div>
          <p className="text-[11px] text-zinc-400">
            Logo and cover banner for your record label imprint.
          </p>
          <div className="grid grid-cols-1 gap-6">
            <SingleCropAdjuster
              label="LABEL LOGO / AVATAR (1:1 ASPECT)"
              type="avatar"
              imageUrl={labelAvatar.imageUrl}
              scale={labelAvatar.scale}
              setScale={labelAvatar.setScale}
              posX={labelAvatar.posX}
              setPosX={labelAvatar.setPosX}
              posY={labelAvatar.posY}
              setPosY={labelAvatar.setPosY}
              baseWidth={220}
              baseHeight={220}
              isDragging={labelAvatar.isDragging}
              setIsDragging={labelAvatar.setIsDragging}
              setNaturalSize={labelAvatar.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'label_avatar')}
              accentColor="emerald"
            />
            <SingleCropAdjuster
              label="LABEL COVER BANNER"
              type="banner"
              imageUrl={labelBanner.imageUrl}
              scale={labelBanner.scale}
              setScale={labelBanner.setScale}
              posX={labelBanner.posX}
              setPosX={labelBanner.setPosX}
              posY={labelBanner.posY}
              setPosY={labelBanner.setPosY}
              baseWidth={400}
              baseHeight={180}
              isDragging={labelBanner.isDragging}
              setIsDragging={labelBanner.setIsDragging}
              setNaturalSize={labelBanner.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'label_banner')}
              accentColor="purple"
            />
          </div>
        </section>
      )}

      {/* 5. PROMOTER WORKSPACE VISUAL IDENTITY */}
      {activeUserRoles.includes('PROMOTER') && (
        <section
          className="p-4 bg-[#0d1017] rounded-2xl border space-y-4 overflow-hidden relative"
          style={{ borderColor: `${promoterAccent.hex}44` }}
        >
          <div
            className="absolute top-0 left-0 right-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, transparent, ${promoterAccent.hex}, transparent)`,
            }}
          />
          <div className="flex items-center gap-2.5 border-b border-white/[0.06] pb-2">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: `${promoterAccent.hex}18`,
                borderColor: `${promoterAccent.hex}44`,
              }}
            >
              <Ticket className="w-3.5 h-3.5" style={{ color: promoterAccent.hex }} />
            </div>
            <h3
              className="text-xs font-mono font-bold uppercase tracking-wider truncate"
              style={{ color: promoterAccent.hex }}
            >
              Promoter &amp; Venue Workspace: {promoterDisplayName || 'Promoter Agency'}
            </h3>
          </div>
          <p className="text-[11px] text-zinc-400">
            Logo and cover banner for your venue or promoter agency profile.
          </p>
          <div className="grid grid-cols-1 gap-6">
            <SingleCropAdjuster
              label="PROMOTER / VENUE LOGO (1:1 ASPECT)"
              type="avatar"
              imageUrl={promoterLogo.imageUrl}
              scale={promoterLogo.scale}
              setScale={promoterLogo.setScale}
              posX={promoterLogo.posX}
              setPosX={promoterLogo.setPosX}
              posY={promoterLogo.posY}
              setPosY={promoterLogo.setPosY}
              baseWidth={220}
              baseHeight={220}
              isDragging={promoterLogo.isDragging}
              setIsDragging={promoterLogo.setIsDragging}
              setNaturalSize={promoterLogo.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'promoter_logo')}
              accentColor="emerald"
            />
            <SingleCropAdjuster
              label="PROMOTER / VENUE COVER BANNER"
              type="banner"
              imageUrl={promoterCover.imageUrl}
              scale={promoterCover.scale}
              setScale={promoterCover.setScale}
              posX={promoterCover.posX}
              setPosX={promoterCover.setPosX}
              posY={promoterCover.posY}
              setPosY={promoterCover.setPosY}
              baseWidth={400}
              baseHeight={180}
              isDragging={promoterCover.isDragging}
              setIsDragging={promoterCover.setIsDragging}
              setNaturalSize={promoterCover.setNaturalSize}
              onFileSelect={(file) => onFileChange(file, 'promoter_cover')}
              accentColor="purple"
            />
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={onSubmit}
        disabled={isLoading}
        className={`w-full mt-4 font-black py-3.5 rounded-xl text-xs tracking-[0.18em] uppercase transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 ${activeAccent.buttonClass}`}
      >
        {isLoading ? 'Syncing Visuals...' : 'Complete & Enter Workspace'}
      </button>
    </div>
  );
};
