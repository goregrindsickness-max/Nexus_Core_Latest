export const DEFAULT_USER_ENDORSEMENTS: Record<string, Record<string, number>> = {
  cryptopsy: { Heaviness: 300, Atmosphere: 95, Energy: 290, Rawness: 250 },
  devourment: { Heaviness: 295, Atmosphere: 120, Energy: 275, Rawness: 240 },
  'dying fetus': { Heaviness: 298, Atmosphere: 110, Energy: 280, Rawness: 210 },
};

export const WORKSPACE_ACCENT_HEX = {
  band: '#39ff14',
  promoter: '#facc15',
  label: '#f97316',
  creative: '#ec4899',
  fan_only: '#22d3ee',
  industry_pro: '#a855f7',
} as const;
