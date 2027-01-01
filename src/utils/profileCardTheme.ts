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
    primaryCtaClass: 'bg-cyan-400 hover:bg-cyan-300 text-zinc-950',
    followedCtaClass: 'bg-cyan-950/35 hover:bg-cyan-950/55 border border-cyan-500/35 text-cyan-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-cyan-950/30 border border-white/[0.08] hover:border-cyan-500/35 text-zinc-200 hover:text-cyan-200',
    statHoverClass: 'hover:bg-cyan-950/20',
    statValueHoverClass: 'group-hover/stat:text-cyan-300',
    tabActiveTextClass: 'text-cyan-300',
    tabIndicatorClass: 'bg-cyan-400',
    anthemBorderClass: 'border-cyan-500/25 hover:border-cyan-400/45',
    anthemBadgeClass: 'text-cyan-300',
    eqBarClass: 'bg-cyan-400',
    selfChipClass: 'text-cyan-300 bg-cyan-950/40 border-cyan-500/30',
  },
  industry_pro: {
    roleKey: 'industry_pro',
    roleLabel: 'Industry Pro',
    hex: '#a855f7',
    rgb: '168, 85, 247',
    bannerFallbackClass: 'from-[#170f24] via-[#0d0d11] to-[#070709]',
    handleTextClass: 'text-purple-400',
    accentTextClass: 'text-purple-400',
    accentSoftTextClass: 'text-purple-300',
    accentIconClass: 'text-purple-400',
    roleTagClass: 'text-purple-300 border-purple-500/30 bg-purple-950/40',
    primaryCtaClass: 'bg-purple-500 hover:bg-purple-400 text-white',
    followedCtaClass: 'bg-purple-950/40 hover:bg-purple-950/60 border border-purple-500/35 text-purple-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-purple-950/30 border border-white/[0.08] hover:border-purple-500/35 text-zinc-200 hover:text-purple-200',
    statHoverClass: 'hover:bg-purple-950/20',
    statValueHoverClass: 'group-hover/stat:text-purple-300',
    tabActiveTextClass: 'text-purple-300',
    tabIndicatorClass: 'bg-purple-400',
    anthemBorderClass: 'border-purple-500/25 hover:border-purple-400/45',
    anthemBadgeClass: 'text-purple-300',
    eqBarClass: 'bg-purple-400',
    selfChipClass: 'text-purple-300 bg-purple-950/40 border-purple-500/30',
  },
  band: {
    roleKey: 'band',
    roleLabel: 'Band',
    hex: '#39ff14',
    rgb: '57, 255, 20',
    bannerFallbackClass: 'from-[#0d190b] via-[#0d0d11] to-[#070709]',
    handleTextClass: 'text-[#39ff14]',
    accentTextClass: 'text-[#39ff14]',
    accentSoftTextClass: 'text-[#86ff6d]',
    accentIconClass: 'text-[#39ff14]',
    roleTagClass: 'text-[#39ff14] border-[#39ff14]/30 bg-[#39ff14]/10',
    primaryCtaClass: 'bg-[#39ff14] hover:bg-[#52ff30] text-zinc-950',
    followedCtaClass: 'bg-[#39ff14]/10 hover:bg-[#39ff14]/15 border border-[#39ff14]/35 text-[#86ff6d]',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-[#39ff14]/10 border border-white/[0.08] hover:border-[#39ff14]/35 text-zinc-200 hover:text-[#39ff14]',
    statHoverClass: 'hover:bg-[#39ff14]/10',
    statValueHoverClass: 'group-hover/stat:text-[#39ff14]',
    tabActiveTextClass: 'text-[#39ff14]',
    tabIndicatorClass: 'bg-[#39ff14]',
    anthemBorderClass: 'border-[#39ff14]/25 hover:border-[#39ff14]/45',
    anthemBadgeClass: 'text-[#39ff14]',
    eqBarClass: 'bg-[#39ff14]',
    selfChipClass: 'text-[#39ff14] bg-[#39ff14]/10 border-[#39ff14]/30',
  },
  promoter: {
    roleKey: 'promoter',
    roleLabel: 'Promoter',
    hex: '#f59e0b',
    rgb: '245, 158, 11',
    bannerFallbackClass: 'from-amber-950/40 via-[#0d0d11] to-[#070709]',
    handleTextClass: 'text-amber-400',
    accentTextClass: 'text-amber-400',
    accentSoftTextClass: 'text-amber-300',
    accentIconClass: 'text-amber-400',
    roleTagClass: 'text-amber-300 border-amber-500/30 bg-amber-950/40',
    primaryCtaClass: 'bg-amber-500 hover:bg-amber-400 text-zinc-950',
    followedCtaClass: 'bg-amber-950/35 hover:bg-amber-950/55 border border-amber-500/35 text-amber-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-amber-950/30 border border-white/[0.08] hover:border-amber-500/35 text-zinc-200 hover:text-amber-200',
    statHoverClass: 'hover:bg-amber-950/20',
    statValueHoverClass: 'group-hover/stat:text-amber-300',
    tabActiveTextClass: 'text-amber-300',
    tabIndicatorClass: 'bg-amber-400',
    anthemBorderClass: 'border-amber-500/25 hover:border-amber-400/45',
    anthemBadgeClass: 'text-amber-300',
    eqBarClass: 'bg-amber-400',
    selfChipClass: 'text-amber-300 bg-amber-950/40 border-amber-500/30',
  },
  label: {
    roleKey: 'label',
    roleLabel: 'Record Label',
    hex: '#f97316',
    rgb: '249, 115, 22',
    bannerFallbackClass: 'from-orange-950/45 via-[#0d0d11] to-[#070709]',
    handleTextClass: 'text-orange-400',
    accentTextClass: 'text-orange-400',
    accentSoftTextClass: 'text-orange-300',
    accentIconClass: 'text-orange-400',
    roleTagClass: 'text-orange-300 border-orange-500/30 bg-orange-950/40',
    primaryCtaClass: 'bg-orange-500 hover:bg-orange-400 text-zinc-950',
    followedCtaClass: 'bg-orange-950/35 hover:bg-orange-950/55 border border-orange-500/35 text-orange-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-orange-950/30 border border-white/[0.08] hover:border-orange-500/35 text-zinc-200 hover:text-orange-200',
    statHoverClass: 'hover:bg-orange-950/20',
    statValueHoverClass: 'group-hover/stat:text-orange-300',
    tabActiveTextClass: 'text-orange-300',
    tabIndicatorClass: 'bg-orange-400',
    anthemBorderClass: 'border-orange-500/25 hover:border-orange-400/45',
    anthemBadgeClass: 'text-orange-300',
    eqBarClass: 'bg-orange-400',
    selfChipClass: 'text-orange-300 bg-orange-950/40 border-orange-500/30',
  },
  creative: {
    roleKey: 'creative',
    roleLabel: 'Creative',
    hex: '#ec4899',
    rgb: '236, 72, 153',
    bannerFallbackClass: 'from-pink-950/45 via-[#0d0d11] to-[#070709]',
    handleTextClass: 'text-pink-400',
    accentTextClass: 'text-pink-400',
    accentSoftTextClass: 'text-pink-300',
    accentIconClass: 'text-pink-400',
    roleTagClass: 'text-pink-300 border-pink-500/35 bg-pink-950/45',
    primaryCtaClass: 'bg-pink-500 hover:bg-pink-400 text-white',
    followedCtaClass: 'bg-pink-950/40 hover:bg-pink-950/60 border border-pink-500/35 text-pink-200',
    utilityBtnClass: 'bg-white/[0.03] hover:bg-pink-950/30 border border-white/[0.08] hover:border-pink-500/35 text-zinc-200 hover:text-pink-200',
    statHoverClass: 'hover:bg-pink-950/20',
    statValueHoverClass: 'group-hover/stat:text-pink-300',
    tabActiveTextClass: 'text-pink-300',
    tabIndicatorClass: 'bg-pink-400',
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
      borderColor: `rgba(${base.rgb}, 0.28)`,
      boxShadow: `0 20px 50px -20px rgba(0, 0, 0, 0.9)`,
    },
    ambientGlowStyle: {
      background: `none`,
    },
    avatarOuterRingStyle: {
      background: `rgba(${base.rgb}, 0.45)`,
      boxShadow: `none`,
    },
  };
}
