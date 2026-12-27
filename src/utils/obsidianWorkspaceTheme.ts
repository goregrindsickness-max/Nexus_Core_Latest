export type ObsidianWorkspaceKey =
  | 'band'
  | 'label'
  | 'promoter'
  | 'creative'
  | 'fan'
  | 'industry_pro';

export interface ObsidianWorkspaceTheme {
  key: ObsidianWorkspaceKey;
  label: string;
  hex: string;
  text: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  bgSoft: string;
  bgTint: string;
  ctaSolid: string;
  ctaSolidText: string;
  ring: string;
  dot: string;
  badge: string;
  focusBorder: string;
  hoverBorder: string;
  hoverText: string;
  toggleTrackOn: string;
}

export const OBSIDIAN_WORKSPACE_THEMES: Record<ObsidianWorkspaceKey, ObsidianWorkspaceTheme> = {
  band: {
    key: 'band',
    label: 'Band',
    hex: '#39ff14',
    text: 'text-[#39ff14]',
    textMuted: 'text-[#39ff14]/80',
    border: 'border-[#39ff14]/35',
    borderStrong: 'border-[#39ff14]/65',
    bgSoft: 'bg-[#39ff14]/10',
    bgTint: 'bg-[#39ff14]/15',
    ctaSolid: 'bg-emerald-600 hover:bg-emerald-500 text-white',
    ctaSolidText: 'text-white',
    ring: 'ring-[#39ff14]/30',
    dot: 'bg-[#39ff14]',
    badge: 'bg-[#39ff14]/10 border-[#39ff14]/35 text-[#39ff14]',
    focusBorder: 'focus:border-[#39ff14]/60',
    hoverBorder: 'hover:border-[#39ff14]/50',
    hoverText: 'hover:text-[#39ff14]',
    toggleTrackOn: 'bg-emerald-600',
  },
  label: {
    key: 'label',
    label: 'Record Label',
    hex: '#f97316',
    text: 'text-orange-400',
    textMuted: 'text-orange-400/80',
    border: 'border-orange-500/35',
    borderStrong: 'border-orange-500/65',
    bgSoft: 'bg-orange-500/10',
    bgTint: 'bg-orange-500/15',
    ctaSolid: 'bg-orange-600 hover:bg-orange-500 text-white',
    ctaSolidText: 'text-white',
    ring: 'ring-orange-500/30',
    dot: 'bg-orange-400',
    badge: 'bg-orange-500/10 border-orange-500/35 text-orange-300',
    focusBorder: 'focus:border-orange-500/60',
    hoverBorder: 'hover:border-orange-500/50',
    hoverText: 'hover:text-orange-300',
    toggleTrackOn: 'bg-orange-600',
  },
  promoter: {
    key: 'promoter',
    label: 'Promoter / Venue',
    hex: '#f59e0b',
    text: 'text-amber-400',
    textMuted: 'text-amber-400/80',
    border: 'border-amber-500/35',
    borderStrong: 'border-amber-500/65',
    bgSoft: 'bg-amber-500/10',
    bgTint: 'bg-amber-500/15',
    ctaSolid: 'bg-amber-600 hover:bg-amber-500 text-black',
    ctaSolidText: 'text-black',
    ring: 'ring-amber-500/30',
    dot: 'bg-amber-400',
    badge: 'bg-amber-500/10 border-amber-500/35 text-amber-300',
    focusBorder: 'focus:border-amber-500/60',
    hoverBorder: 'hover:border-amber-500/50',
    hoverText: 'hover:text-amber-300',
    toggleTrackOn: 'bg-amber-600',
  },
  creative: {
    key: 'creative',
    label: 'Creative',
    hex: '#ec4899',
    text: 'text-pink-400',
    textMuted: 'text-pink-400/80',
    border: 'border-pink-500/35',
    borderStrong: 'border-pink-500/65',
    bgSoft: 'bg-pink-500/10',
    bgTint: 'bg-pink-500/15',
    ctaSolid: 'bg-pink-600 hover:bg-pink-500 text-white',
    ctaSolidText: 'text-white',
    ring: 'ring-pink-500/30',
    dot: 'bg-pink-400',
    badge: 'bg-pink-500/10 border-pink-500/35 text-pink-300',
    focusBorder: 'focus:border-pink-500/60',
    hoverBorder: 'hover:border-pink-500/50',
    hoverText: 'hover:text-pink-300',
    toggleTrackOn: 'bg-pink-600',
  },
  fan: {
    key: 'fan',
    label: 'Fan',
    hex: '#06b6d4',
    text: 'text-cyan-400',
    textMuted: 'text-cyan-400/80',
    border: 'border-cyan-500/35',
    borderStrong: 'border-cyan-500/65',
    bgSoft: 'bg-cyan-500/10',
    bgTint: 'bg-cyan-500/15',
    ctaSolid: 'bg-cyan-600 hover:bg-cyan-500 text-white',
    ctaSolidText: 'text-white',
    ring: 'ring-cyan-500/30',
    dot: 'bg-cyan-400',
    badge: 'bg-cyan-500/10 border-cyan-500/35 text-cyan-300',
    focusBorder: 'focus:border-cyan-500/60',
    hoverBorder: 'hover:border-cyan-500/50',
    hoverText: 'hover:text-cyan-300',
    toggleTrackOn: 'bg-cyan-600',
  },
  industry_pro: {
    key: 'industry_pro',
    label: 'Industry Pro',
    hex: '#a855f7',
    text: 'text-purple-400',
    textMuted: 'text-purple-400/80',
    border: 'border-purple-500/35',
    borderStrong: 'border-purple-500/65',
    bgSoft: 'bg-purple-500/10',
    bgTint: 'bg-purple-500/15',
    ctaSolid: 'bg-purple-700 hover:bg-purple-600 text-white',
    ctaSolidText: 'text-white',
    ring: 'ring-purple-500/30',
    dot: 'bg-purple-400',
    badge: 'bg-purple-500/10 border-purple-500/35 text-purple-300',
    focusBorder: 'focus:border-purple-500/60',
    hoverBorder: 'hover:border-purple-500/50',
    hoverText: 'hover:text-purple-300',
    toggleTrackOn: 'bg-purple-700',
  },
};

export function normalizeObsidianWorkspaceKey(
  role?: string | null,
  activeWorkspace?: string | null
): ObsidianWorkspaceKey {
  const raw = String(activeWorkspace || role || '')
    .trim()
    .toLowerCase();

  if (raw === 'band' || raw === 'artist' || raw === 'musician') return 'band';
  if (raw === 'label' || raw === 'record_label' || raw === 'distro') return 'label';
  if (raw === 'promoter' || raw === 'venue' || raw === 'booking' || raw === 'booker') return 'promoter';
  if (raw === 'creative' || raw === 'photographer' || raw === 'designer' || raw === 'videographer') {
    return 'creative';
  }
  if (raw === 'fan' || raw === 'fan_only' || raw === 'listener' || raw === 'member') return 'fan';
  if (raw === 'industry_pro' || raw === 'industry' || raw === 'pro' || raw === 'manager') {
    return 'industry_pro';
  }
  return 'industry_pro';
}

export function resolveObsidianWorkspaceTheme(
  portalRole?: string | null,
  activeWorkspace?: string | null
): ObsidianWorkspaceTheme {
  const key = normalizeObsidianWorkspaceKey(portalRole, activeWorkspace);
  return OBSIDIAN_WORKSPACE_THEMES[key];
}
