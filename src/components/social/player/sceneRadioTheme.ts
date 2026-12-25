export interface RoleAccentTheme {
  name: string;
  primaryBg: string;
  activeBadge: string;
  subtleBg: string;
  text: string;
  textBright: string;
  border: string;
  ring: string;
  glow: string;
  progressFromTo: string;
  playButton: string;
  playIcon: string;
  dotBg: string;
  accentHex: string;
}

/**
 * Obsidian Scene Radio palette, with orange controls in the Record Label workspace.
 * Emerald remains reserved for live playback and active status dots.
 */
export const getRoleAccentTheme = (
  portalRole?: string,
  activeWorkspace?: string
): RoleAccentTheme => {
  const isLabelWorkspace = [portalRole, activeWorkspace].some(
    (role) => String(role || '').toLowerCase() === 'label'
  );
  return {
    name: isLabelWorkspace ? 'obsidian-orange' : 'obsidian-pink',
    primaryBg:
      'bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white font-semibold shadow-md shadow-pink-950/50',
    activeBadge: 'bg-pink-500/15 text-pink-300 border-pink-500/40',
    subtleBg: 'bg-pink-500/10 border-pink-500/30 text-pink-300',
    text: 'text-pink-400',
    textBright: 'text-fuchsia-300',
    border: 'border-pink-500/30',
    ring: 'ring-pink-500/50',
    glow: 'shadow-[0_8px_32px_rgba(236,72,153,0.2)]',
    progressFromTo: isLabelWorkspace
      ? 'from-orange-500 via-amber-500 to-orange-400'
      : 'from-pink-500 via-fuchsia-500 to-pink-400',
    playButton: isLabelWorkspace
      ? 'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-white shadow-lg shadow-orange-950/60'
      : 'bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white shadow-lg shadow-pink-950/60',
    playIcon: 'fill-white text-white',
    dotBg: 'bg-emerald-500',
    accentHex: isLabelWorkspace ? '#f97316' : '#ec4899',
  };
};
