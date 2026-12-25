export type ComposerRoleTheme = 'band' | 'creative' | 'promoter' | 'label' | 'industry_pro' | 'fan_only';

export interface ComposerThemeConfig {
  key: ComposerRoleTheme;
  roleTitle: string;
  cardBg: string;
  panelBg: string;
  innerPanelBg: string;
  attachedTagBg: string;
  attachedTagIcon: string;
  gradientBtn: string;
  cardBorderGlow: string;
  badgeBg: string;
  badgeText: string;
  accentText: string;
  accentBg: string;
  accentHoverBg: string;
  accentBorder: string;
  inputBorder: string;
  inputFocus: string;
  buttonBg: string;
  panelBorder: string;
  panelHeaderBg: string;
  activeBtnStyle: string;
  inactiveBtnStyle: string;
  glowHex: string;
}

export function getComposerRoleTheme(roleOrTheme?: string): ComposerThemeConfig {
  const r = (roleOrTheme || '').toLowerCase();

  if (r === 'band' || r.includes('band') || r.includes('artist')) {
    return {
      key: 'band',
      roleTitle: 'BAND / ARTIST COMPOSER',
      cardBg: 'bg-[#090a0f]',
      panelBg: 'bg-[#06080a]',
      innerPanelBg: 'bg-[#0a120d]',
      attachedTagBg: 'bg-emerald-950 border-emerald-800 text-emerald-200',
      attachedTagIcon: 'text-[#39ff14]',
      gradientBtn: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500',
      cardBorderGlow: 'border-[#39ff14]/45 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_24px_rgba(57,255,20,0.22)] hover:border-[#39ff14]/75',
      badgeBg: 'bg-emerald-950/80',
      badgeText: 'text-[#39ff14]',
      accentText: 'text-[#39ff14]',
      accentBg: 'bg-emerald-900/50',
      accentHoverBg: 'hover:bg-emerald-900/80',
      accentBorder: 'border-[#39ff14]/50',
      inputBorder: 'border-emerald-900/40',
      inputFocus: 'focus:border-[#39ff14] focus:ring-1 focus:ring-[#39ff14]/30',
      buttonBg: 'bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white shadow-[0_0_20px_rgba(57,255,20,0.3)] border border-[#39ff14]/30',
      panelBorder: 'border-emerald-900/60',
      panelHeaderBg: 'bg-emerald-950/60',
      activeBtnStyle: 'bg-emerald-950/70 border-[#39ff14] text-emerald-200 shadow-[0_0_12px_rgba(57,255,20,0.3)]',
      inactiveBtnStyle: 'bg-[#0a120e] border-emerald-900/40 text-zinc-400 hover:border-[#39ff14]/60 hover:text-white',
      glowHex: '#39ff14'
    };
  }

  if (r === 'creative' || r.includes('creative')) {
    return {
      key: 'creative',
      roleTitle: 'CREATIVE COMPOSER',
      cardBg: 'bg-[#090a0f]',
      panelBg: 'bg-[#080206]',
      innerPanelBg: 'bg-[#12030d]',
      attachedTagBg: 'bg-pink-950 border-pink-800 text-pink-200',
      attachedTagIcon: 'text-[#ec4899]',
      gradientBtn: 'bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500',
      cardBorderGlow: 'border-[#ec4899]/50 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_24px_rgba(236,72,153,0.28)] hover:border-[#ec4899]/80',
      badgeBg: 'bg-pink-950/80',
      badgeText: 'text-pink-300',
      accentText: 'text-[#ec4899]',
      accentBg: 'bg-pink-900/50',
      accentHoverBg: 'hover:bg-pink-900/80',
      accentBorder: 'border-[#ec4899]/50',
      inputBorder: 'border-pink-900/40',
      inputFocus: 'focus:border-[#ec4899] focus:ring-1 focus:ring-[#ec4899]/30',
      buttonBg: 'bg-pink-600 hover:bg-pink-500 active:bg-pink-700 text-white shadow-[0_0_20px_rgba(236,72,153,0.35)] border border-[#ec4899]/30',
      panelBorder: 'border-pink-900/60',
      panelHeaderBg: 'bg-pink-950/60',
      activeBtnStyle: 'bg-pink-950/70 border-[#ec4899] text-pink-200 shadow-[0_0_12px_rgba(236,72,153,0.3)]',
      inactiveBtnStyle: 'bg-[#120a10] border-pink-900/40 text-zinc-400 hover:border-[#ec4899]/60 hover:text-white',
      glowHex: '#ec4899'
    };
  }

  if (r === 'promoter' || r.includes('promoter') || r.includes('venue')) {
    return {
      key: 'promoter',
      roleTitle: 'PROMOTER COMPOSER',
      cardBg: 'bg-[#090a0f]',
      panelBg: 'bg-[#080802]',
      innerPanelBg: 'bg-[#121103]',
      attachedTagBg: 'bg-yellow-950 border-yellow-800 text-yellow-200',
      attachedTagIcon: 'text-[#facc15]',
      gradientBtn: 'bg-gradient-to-r from-yellow-500 to-amber-600 hover:from-yellow-400 hover:to-amber-500',
      cardBorderGlow: 'border-[#facc15]/50 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_24px_rgba(250,204,21,0.28)] hover:border-[#facc15]/80',
      badgeBg: 'bg-yellow-950/80',
      badgeText: 'text-[#facc15]',
      accentText: 'text-[#facc15]',
      accentBg: 'bg-yellow-900/50',
      accentHoverBg: 'hover:bg-yellow-900/80',
      accentBorder: 'border-[#facc15]/50',
      inputBorder: 'border-yellow-900/40',
      inputFocus: 'focus:border-[#facc15] focus:ring-1 focus:ring-[#facc15]/30',
      buttonBg: 'bg-yellow-500 hover:bg-yellow-400 active:bg-yellow-600 text-black font-bold shadow-[0_0_20px_rgba(250,204,21,0.35)] border border-[#facc15]/40',
      panelBorder: 'border-yellow-900/60',
      panelHeaderBg: 'bg-yellow-950/60',
      activeBtnStyle: 'bg-yellow-950/70 border-[#facc15] text-yellow-200 shadow-[0_0_12px_rgba(250,204,21,0.3)]',
      inactiveBtnStyle: 'bg-[#12110a] border-yellow-900/40 text-zinc-400 hover:border-[#facc15]/60 hover:text-white',
      glowHex: '#facc15'
    };
  }

  if (r === 'label' || r.includes('label')) {
    return {
      key: 'label',
      roleTitle: 'RECORD LABEL COMPOSER',
      cardBg: 'bg-[#090a0f]',
      panelBg: 'bg-[#080502]',
      innerPanelBg: 'bg-[#120903]',
      attachedTagBg: 'bg-orange-950 border-orange-800 text-orange-200',
      attachedTagIcon: 'text-[#f97316]',
      gradientBtn: 'bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500',
      cardBorderGlow: 'border-[#f97316]/50 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_24px_rgba(249,115,22,0.28)] hover:border-[#f97316]/80',
      badgeBg: 'bg-orange-950/80',
      badgeText: 'text-orange-300',
      accentText: 'text-[#f97316]',
      accentBg: 'bg-orange-900/50',
      accentHoverBg: 'hover:bg-orange-900/80',
      accentBorder: 'border-[#f97316]/50',
      inputBorder: 'border-orange-900/40',
      inputFocus: 'focus:border-[#f97316] focus:ring-1 focus:ring-[#f97316]/30',
      buttonBg: 'bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white shadow-[0_0_20px_rgba(249,115,22,0.35)] border border-[#f97316]/30',
      panelBorder: 'border-orange-900/60',
      panelHeaderBg: 'bg-orange-950/60',
      activeBtnStyle: 'bg-orange-950/70 border-[#f97316] text-orange-200 shadow-[0_0_12px_rgba(249,115,22,0.3)]',
      inactiveBtnStyle: 'bg-[#120e0a] border-orange-900/40 text-zinc-400 hover:border-[#f97316]/60 hover:text-white',
      glowHex: '#f97316'
    };
  }

  if (r === 'fan_only' || r.includes('fan')) {
    return {
      key: 'fan_only',
      roleTitle: 'FAN COMPOSER',
      cardBg: 'bg-[#090a0f]',
      panelBg: 'bg-[#040914]',
      innerPanelBg: 'bg-[#061224]',
      attachedTagBg: 'bg-cyan-950 border-cyan-800 text-cyan-200',
      attachedTagIcon: 'text-[#22d3ee]',
      gradientBtn: 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500',
      cardBorderGlow: 'border-[#22d3ee]/50 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_24px_rgba(34,211,238,0.28)] hover:border-[#22d3ee]/80',
      badgeBg: 'bg-cyan-950/80',
      badgeText: 'text-[#22d3ee]',
      accentText: 'text-[#22d3ee]',
      accentBg: 'bg-cyan-900/50',
      accentHoverBg: 'hover:bg-cyan-900/80',
      accentBorder: 'border-[#22d3ee]/50',
      inputBorder: 'border-cyan-900/40',
      inputFocus: 'focus:border-[#22d3ee] focus:ring-1 focus:ring-[#22d3ee]/30',
      buttonBg: 'bg-cyan-600 hover:bg-cyan-500 active:bg-cyan-700 text-white shadow-[0_0_20px_rgba(34,211,238,0.35)] border border-[#22d3ee]/30',
      panelBorder: 'border-cyan-900/60',
      panelHeaderBg: 'bg-cyan-950/60',
      activeBtnStyle: 'bg-cyan-950/70 border-[#22d3ee] text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.3)]',
      inactiveBtnStyle: 'bg-[#061224] border-cyan-900/40 text-zinc-400 hover:border-[#22d3ee]/60 hover:text-white',
      glowHex: '#22d3ee'
    };
  }

  return {
    key: 'industry_pro',
    roleTitle: 'INDUSTRY PRO COMPOSER',
    cardBg: 'bg-[#090a0f]',
    panelBg: 'bg-[#050308]',
    innerPanelBg: 'bg-[#090612]',
    attachedTagBg: 'bg-purple-950 border-purple-800 text-purple-200',
    attachedTagIcon: 'text-[#a855f7]',
    gradientBtn: 'bg-gradient-to-r from-purple-700 to-indigo-600 hover:from-purple-600 hover:to-indigo-500',
    cardBorderGlow: 'border-[#a855f7]/50 shadow-[0_10px_35px_rgba(0,0,0,0.8),0_0_24px_rgba(168,85,247,0.28)] hover:border-[#a855f7]/80',
    badgeBg: 'bg-purple-950/80',
    badgeText: 'text-purple-300',
    accentText: 'text-[#a855f7]',
    accentBg: 'bg-purple-900/50',
    accentHoverBg: 'hover:bg-purple-900/80',
    accentBorder: 'border-[#a855f7]/50',
    inputBorder: 'border-purple-900/40',
    inputFocus: 'focus:border-[#a855f7] focus:ring-1 focus:ring-[#a855f7]/30',
    buttonBg: 'bg-purple-600 hover:bg-purple-500 active:bg-purple-700 text-white shadow-[0_0_20px_rgba(168,85,247,0.35)] border border-[#a855f7]/30',
    panelBorder: 'border-purple-900/60',
    panelHeaderBg: 'bg-purple-950/60',
    activeBtnStyle: 'bg-purple-950/70 border-[#a855f7] text-purple-200 shadow-[0_0_12px_rgba(168,85,247,0.3)]',
    inactiveBtnStyle: 'bg-[#0d0914] border-purple-900/40 text-zinc-400 hover:border-[#a855f7]/60 hover:text-white',
    glowHex: '#a855f7'
  };
}
