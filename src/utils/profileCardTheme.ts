import type React from 'react';
import { getProfileGlowInfo } from './profileGlow';

export type ProfileCardRoleKey = 'fan' | 'industry_pro' | 'band' | 'promoter' | 'label' | 'creative';

export interface ProfileCardTheme {
  roleKey: ProfileCardRoleKey;
  roleLabel: string;
  hex: string;
  rgb: string;
  cardStyle: React.CSSProperties;
  bannerFallbackClass: string;
  ambientGlowStyle: React.CSSProperties;
  avatarOuterRingStyle: React.CSSProperties;
  handleTextClass: string;
  accentTextClass: string;
  accentSoftTextClass: string;
  accentIconClass: string;
  roleTagClass: string;
  primaryCtaClass: string;
  followedCtaClass: string;
  utilityBtnClass: string;
  statHoverClass: string;
  statValueHoverClass: string;
  tabActiveTextClass: string;
  tabIndicatorClass: string;
  anthemBorderClass: string;
  anthemBadgeClass: string;
  eqBarClass: string;
  selfChipClass: string;
}

const THEMES: Record<ProfileCardRoleKey, Omit<ProfileCardTheme, 'cardStyle' | 'ambientGlowStyle' | 'avatarOuterRingStyle'>> = {
  fan: {
    roleKey: 'fan',
    roleLabel: 'Fan',
    hex: '#06b6d4',
    rgb: '6, 182, 212',
    bannerFallbackClass: 'from-cyan-950/50 via-[#0d1117] to-[#090a0f]',
    handleTextClass: 'text-cyan-400',
    accentTextClass: 'text-cyan-400',
    accentSoftTextClass: 'text-cyan-300',
    accentIconClass: 'text-cyan-400',
    roleTagClass: 'text-cyan-300 border-cyan-500/30 bg-cyan-950/40',
    primaryCtaClass: 'bg-cyan-400 hover:bg-cyan-300 text-zinc-950 shadow-[0_8px_24px_-6px_rgba(6,182,212,0.45)]',
    followedCtaClass: 'bg-cyan-950/35 hover:bg-cyan-950/60 border border-cyan-500/40 text-cyan-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-cyan-950/35 border border-white/[0.08] hover:border-cyan-500/35 text-zinc-200 hover:text-cyan-200',
    statHoverClass: 'hover:bg-cyan-950/25',
    statValueHoverClass: 'group-hover/stat:text-cyan-300',
    tabActiveTextClass: 'text-cyan-300',
    tabIndicatorClass: 'bg-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.75)]',
    anthemBorderClass: 'border-cyan-500/25 hover:border-cyan-400/45',
    anthemBadgeClass: 'text-cyan-300',
    eqBarClass: 'bg-cyan-400',
    selfChipClass: 'text-cyan-300 bg-cyan-950/40 border-cyan-500/30',
  },
  industry_pro: {
    roleKey: 'industry_pro',
    roleLabel: 'Industry Pro',
    hex: '#8b5cf6',
    rgb: '139, 92, 246',
    bannerFallbackClass: 'from-violet-950/55 via-[#0e0c18] to-[#090a0f]',
    handleTextClass: 'text-violet-400',
    accentTextClass: 'text-violet-400',
    accentSoftTextClass: 'text-violet-300',
    accentIconClass: 'text-violet-400',
    roleTagClass: 'text-violet-300 border-violet-500/30 bg-violet-950/40',
    primaryCtaClass: 'bg-violet-500 hover:bg-violet-400 text-white shadow-[0_8px_24px_-6px_rgba(139,92,246,0.5)]',
    followedCtaClass: 'bg-violet-950/40 hover:bg-violet-950/65 border border-violet-500/40 text-violet-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-violet-950/35 border border-white/[0.08] hover:border-violet-500/35 text-zinc-200 hover:text-violet-200',
    statHoverClass: 'hover:bg-violet-950/25',
    statValueHoverClass: 'group-hover/stat:text-violet-300',
    tabActiveTextClass: 'text-violet-300',
    tabIndicatorClass: 'bg-violet-400 shadow-[0_0_12px_rgba(139,92,246,0.75)]',
    anthemBorderClass: 'border-violet-500/25 hover:border-violet-400/45',
    anthemBadgeClass: 'text-violet-300',
    eqBarClass: 'bg-violet-400',
    selfChipClass: 'text-violet-300 bg-violet-950/40 border-violet-500/30',
  },
  band: {
    roleKey: 'band',
    roleLabel: 'Band',
    hex: '#10b981',
    rgb: '16, 185, 129',
    bannerFallbackClass: 'from-emerald-950/55 via-[#0b1311] to-[#090a0f]',
    handleTextClass: 'text-emerald-400',
    accentTextClass: 'text-emerald-400',
    accentSoftTextClass: 'text-emerald-300',
    accentIconClass: 'text-emerald-400',
    roleTagClass: 'text-emerald-300 border-emerald-500/30 bg-emerald-950/40',
    primaryCtaClass: 'bg-emerald-400 hover:bg-emerald-300 text-zinc-950 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.45)]',
    followedCtaClass: 'bg-emerald-950/35 hover:bg-emerald-950/60 border border-emerald-500/40 text-emerald-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-emerald-950/35 border border-white/[0.08] hover:border-emerald-500/35 text-zinc-200 hover:text-emerald-200',
    statHoverClass: 'hover:bg-emerald-950/25',
    statValueHoverClass: 'group-hover/stat:text-emerald-300',
    tabActiveTextClass: 'text-emerald-300',
    tabIndicatorClass: 'bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.75)]',
    anthemBorderClass: 'border-emerald-500/25 hover:border-emerald-400/45',
    anthemBadgeClass: 'text-emerald-300',
    eqBarClass: 'bg-emerald-400',
    selfChipClass: 'text-emerald-300 bg-emerald-950/40 border-emerald-500/30',
  },
  promoter: {
    roleKey: 'promoter',
    roleLabel: 'Promoter',
    hex: '#eab308',
    rgb: '234, 179, 8',
    bannerFallbackClass: 'from-yellow-950/50 via-[#14120a] to-[#090a0f]',
    handleTextClass: 'text-yellow-400',
    accentTextClass: 'text-yellow-400',
    accentSoftTextClass: 'text-yellow-300',
    accentIconClass: 'text-yellow-400',
    roleTagClass: 'text-yellow-300 border-yellow-500/30 bg-yellow-950/40',
    primaryCtaClass: 'bg-yellow-400 hover:bg-yellow-300 text-zinc-950 shadow-[0_8px_24px_-6px_rgba(234,179,8,0.45)]',
    followedCtaClass: 'bg-yellow-950/35 hover:bg-yellow-950/60 border border-yellow-500/40 text-yellow-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-yellow-950/35 border border-white/[0.08] hover:border-yellow-500/35 text-zinc-200 hover:text-yellow-200',
    statHoverClass: 'hover:bg-yellow-950/25',
    statValueHoverClass: 'group-hover/stat:text-yellow-300',
    tabActiveTextClass: 'text-yellow-300',
    tabIndicatorClass: 'bg-yellow-400 shadow-[0_0_12px_rgba(234,179,8,0.75)]',
    anthemBorderClass: 'border-yellow-500/25 hover:border-yellow-400/45',
    anthemBadgeClass: 'text-yellow-300',
    eqBarClass: 'bg-yellow-400',
    selfChipClass: 'text-yellow-300 bg-yellow-950/40 border-yellow-500/30',
  },
  label: {
    roleKey: 'label',
    roleLabel: 'Record Label',
    hex: '#f59e0b',
    rgb: '245, 158, 11',
    bannerFallbackClass: 'from-amber-950/55 via-[#15100a] to-[#090a0f]',
    handleTextClass: 'text-amber-400',
    accentTextClass: 'text-amber-400',
    accentSoftTextClass: 'text-amber-300',
    accentIconClass: 'text-amber-400',
    roleTagClass: 'text-amber-300 border-amber-500/30 bg-amber-950/40',
    primaryCtaClass: 'bg-amber-400 hover:bg-amber-300 text-zinc-950 shadow-[0_8px_24px_-6px_rgba(245,158,11,0.45)]',
    followedCtaClass: 'bg-amber-950/35 hover:bg-amber-950/60 border border-amber-500/40 text-amber-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-amber-950/35 border border-white/[0.08] hover:border-amber-500/35 text-zinc-200 hover:text-amber-200',
    statHoverClass: 'hover:bg-amber-950/25',
    statValueHoverClass: 'group-hover/stat:text-amber-300',
    tabActiveTextClass: 'text-amber-300',
    tabIndicatorClass: 'bg-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.75)]',
    anthemBorderClass: 'border-amber-500/25 hover:border-amber-400/45',
    anthemBadgeClass: 'text-amber-300',
    eqBarClass: 'bg-amber-400',
    selfChipClass: 'text-amber-300 bg-amber-950/40 border-amber-500/30',
  },
  creative: {
    roleKey: 'creative',
    roleLabel: 'Creative',
    hex: '#ec4899',
    rgb: '236, 72, 153',
    bannerFallbackClass: 'from-pink-950/55 via-[#160a14] to-[#090a0f]',
    handleTextClass: 'text-pink-400',
    accentTextClass: 'text-pink-400',
    accentSoftTextClass: 'text-pink-300',
    accentIconClass: 'text-pink-400',
    roleTagClass: 'text-pink-300 border-pink-500/35 bg-pink-950/45',
    primaryCtaClass: 'bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white shadow-[0_8px_24px_-6px_rgba(236,72,153,0.5)]',
    followedCtaClass: 'bg-pink-950/40 hover:bg-pink-950/65 border border-pink-500/40 text-pink-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-pink-950/35 border border-white/[0.08] hover:border-pink-500/40 text-zinc-200 hover:text-pink-200',
    statHoverClass: 'hover:bg-pink-950/25',
    statValueHoverClass: 'group-hover/stat:text-pink-300',
    tabActiveTextClass: 'text-pink-300',
    tabIndicatorClass: 'bg-gradient-to-r from-pink-500 to-fuchsia-400 shadow-[0_0_12px_rgba(236,72,153,0.75)]',
    anthemBorderClass: 'border-pink-500/25 hover:border-pink-400/45',
    anthemBadgeClass: 'text-pink-300',
    eqBarClass: 'bg-pink-400',
    selfChipClass: 'text-pink-300 bg-pink-950/45 border-pink-500/35',
  },
};

export function resolveProfileCardTheme(
  profile: any,
  forcedRole?: ProfileCardRoleKey
): ProfileCardTheme {
  const roleKey: ProfileCardRoleKey = forcedRole || getProfileGlowInfo(profile).type;
  const base = THEMES[roleKey] || THEMES.fan;

  return {
    ...base,
    cardStyle: {
      borderColor: `rgba(${base.rgb}, 0.34)`,
      boxShadow: `0 28px 70px -18px rgba(0, 0, 0, 0.92), 0 0 0 1px rgba(255, 255, 255, 0.05), 0 0 40px rgba(${base.rgb}, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.08)`,
    },
    ambientGlowStyle: {
      background: `radial-gradient(ellipse 65% 52% at 22% 50%, rgba(${base.rgb}, 0.22) 0%, rgba(${base.rgb}, 0.06) 44%, transparent 74%)`,
    },
    avatarOuterRingStyle: {
      background: `linear-gradient(135deg, ${base.hex} 0%, rgba(${base.rgb}, 0.45) 55%, rgba(255,255,255,0.22) 100%)`,
      boxShadow: `0 0 24px rgba(${base.rgb}, 0.38), 0 10px 24px -8px rgba(0, 0, 0, 0.85)`,
    },
  };
}
