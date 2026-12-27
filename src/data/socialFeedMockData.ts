// Shared mock data, themes, and playlists extracted from UniversalSocialFeed.tsx

export const GENRE_REACTION_MATRICES: Record<string, Record<string, { label: string; icon: string; accent: string }>> = {
  metal: {
    hype:                      { label: 'Hype',   icon: '🔥', accent: 'text-red-500' },
    token_heavy_energy:        { label: 'Heavy',  icon: '🔨', accent: 'text-zinc-300' },
    token_movement_vibe:       { label: 'Mosh',   icon: '🌀', accent: 'text-purple-500' },
    token_collectible_classic: { label: 'Grail',  icon: '💿', accent: 'text-cyan-400' },
    token_aesthetic:           { label: 'Grim',   icon: '💀', accent: 'text-orange-500' },
    token_disappointment:      { label: 'Gutted', icon: '🩹', accent: 'text-yellow-600' },
    token_rejection:           { label: 'Whack',  icon: '🚫', accent: 'text-rose-700' }
  },
  electronic: {
    hype:                      { label: 'Hype',      icon: '🔥', accent: 'text-red-500' },
    token_heavy_energy:        { label: 'Electric',  icon: '⚡', accent: 'text-yellow-400' },
    token_movement_vibe:       { label: 'Groove',    icon: '💃', accent: 'text-fuchsia-500' },
    token_collectible_classic: { label: 'Vinyl',     icon: '💿', accent: 'text-cyan-400' },
    token_aesthetic:           { label: 'Vibe',      icon: '🌌', accent: 'text-indigo-400' },
    token_disappointment:      { label: 'Faded',     icon: '📉', accent: 'text-zinc-500' },
    token_rejection:           { label: 'Whack',     icon: '🚫', accent: 'text-rose-700' }
  },
  hiphop: {
    hype:                      { label: 'Hype',    icon: '🔥', accent: 'text-red-500' },
    token_heavy_energy:        { label: 'Cold',    icon: '🥶', accent: 'text-sky-400' },
    token_movement_vibe:       { label: 'Bounce',  icon: '🌊', accent: 'text-cyan-500' },
    token_collectible_classic: { label: 'Classic', icon: '👑', accent: 'text-amber-400' },
    token_aesthetic:           { label: 'Gem',     icon: '💎', accent: 'text-teal-400' },
    token_disappointment:      { label: 'Brick',   icon: '🛑', accent: 'text-red-600' },
    token_rejection:           { label: 'Whack',   icon: '🚫', accent: 'text-rose-700' }
  }
};

export const roleTheme = {
  fan: {
    name: 'Fan',
    textClass: 'text-rose-400',
    borderClass: 'border-rose-500/30',
    hoverBorderClass: 'hover:border-rose-500/50',
    bgClass: 'bg-rose-950/40',
    bgBadge: 'bg-rose-500/20 text-rose-400 border border-rose-500/40',
    glowClass: 'shadow-[0_0_15px_rgba(239,68,68,0.25)]',
    pulseGlow: 'animate-pulse-glow',
    stripClass: 'from-rose-600 via-rose-500 to-rose-900',
    accentColor: '#f43f5e',
    accentColorRgba: 'rgba(244,63,94,0.25)',
    gridColor: 'rgba(239,68,68,0.025)',
    btnClass: 'bg-rose-600 hover:bg-rose-500 text-white',
  },
  creative: {
    name: 'Creative',
    textClass: 'text-pink-400',
    borderClass: 'border-pink-500/35',
    hoverBorderClass: 'hover:border-fuchsia-400/65',
    bgClass: 'bg-pink-950/40',
    bgBadge: 'bg-pink-500/20 text-pink-300 border border-pink-500/45',
    glowClass: 'shadow-[0_0_15px_rgba(236,72,153,0.32)]',
    pulseGlow: 'animate-pulse-glow-magenta',
    stripClass: 'from-pink-500 via-fuchsia-500 to-pink-600',
    accentColor: '#ec4899',
    accentColorRgba: 'rgba(236,72,153,0.32)',
    gridColor: 'rgba(236,72,153,0.025)',
    btnClass: 'bg-pink-600 hover:bg-fuchsia-500 text-white',
  },
  band: {
    name: 'Band',
    textClass: 'text-[#39ff14]',
    borderClass: 'border-[#39ff14]/30',
    hoverBorderClass: 'hover:border-[#39ff14]/50',
    bgClass: 'bg-[#39ff14]/10',
    bgBadge: 'bg-[#39ff14]/20 text-[#39ff14] border border-[#39ff14]/40',
    glowClass: 'shadow-[0_0_15px_rgba(57,255,20,0.3)]',
    pulseGlow: 'animate-pulse-glow-green',
    stripClass: 'from-[#39ff14]/80 via-[#39ff14]/60 to-[#39ff14]/40',
    accentColor: '#39ff14',
    accentColorRgba: 'rgba(57,255,20,0.3)',
    gridColor: 'rgba(57,255,20,0.015)',
    btnClass: 'bg-[#39ff14]/80 hover:bg-[#39ff14] text-black',
  },
  promoter: {
    name: 'Promoter',
    textClass: 'text-yellow-400',
    borderClass: 'border-yellow-500/30',
    hoverBorderClass: 'hover:border-yellow-500/50',
    bgClass: 'bg-yellow-950/40',
    bgBadge: 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/40',
    glowClass: 'shadow-[0_0_15px_rgba(234,179,8,0.3)]',
    pulseGlow: 'animate-pulse-glow-yellow',
    stripClass: 'from-yellow-600 via-yellow-500 to-yellow-900',
    accentColor: '#eab308',
    accentColorRgba: 'rgba(234,179,8,0.3)',
    gridColor: 'rgba(234,179,8,0.02)',
    btnClass: 'bg-yellow-500 hover:bg-yellow-400 text-black font-black',
  },
  label: {
    name: 'Record Label',
    textClass: 'text-orange-500',
    borderClass: 'border-orange-500/30',
    hoverBorderClass: 'hover:border-orange-500/50',
    bgClass: 'bg-orange-950/40',
    bgBadge: 'bg-orange-500/20 text-orange-400 border border-orange-500/40',
    glowClass: 'shadow-[0_0_15px_rgba(249,115,22,0.3)]',
    pulseGlow: 'animate-pulse-glow-orange',
    stripClass: 'from-orange-600 via-orange-500 to-orange-900',
    accentColor: '#f97316',
    accentColorRgba: 'rgba(249,115,22,0.3)',
    gridColor: 'rgba(249,115,22,0.02)',
    btnClass: 'bg-orange-600 hover:bg-orange-500 text-white',
  }
};

export interface DIYEventData {
  id?: string;
  title: string;
  category: string;
  date: string;
  time?: string;
  locationName: string;
  address?: string;
  isSecretLocation?: boolean;
  lineup?: string[];
  flyerUrl?: string;
  description?: string;
  cost?: string;
  rsvpsCount?: number;
  attendees?: string[];
}

export interface FeedItem {
  bookmarked?: boolean;
  is_boosted?: boolean;
  boost_expires_at?: string;
  boost_duration?: '24h' | '72h';
  effective_boost?: boolean;
  id: string;
  type?: 'post' | 'merch_drop' | 'ticket_sale' | 'poll' | 'tape_share' | 'event' | 'gear' | 'classifieds' | string;
  category?: string;
  classifiedData?: any;
  classified_data?: any;
  workspace_type?: string;
  workspaceType?: string;
  eventData?: DIYEventData;
  author: {
    id?: string;
    profile_id?: string;
    name: string;
    avatar: string;
    role: string;
    postedBy?: string;
    isYou?: boolean;
    workspace_type?: string;
    workspaceType?: string;
  };
  authorRole?: string;
  timeAgo?: string;
  timestamp?: string;
  created_at?: string;
  content: string;
  image?: string;
  youtubeId?: string;
  images?: string[];
  location?: string;
  tag?: string;
  genre?: string;
  gallery_folder?: string;
  reactions?: any;
  reactionsArray?: { type: string; count: number; active: boolean }[];
  user_reactions?: Record<string, boolean>;
  user_liked?: boolean;
  likes_count?: number;
  comments?: { 
    id: string; 
    author: string; 
    authorRole?: string;
    text: string; 
    timeAgo: string; 
    parent_comment_id?: string | null;
    likes?: number;
    myVote?: 'up' | 'down';
    replies?: { id: string; author: string; text: string; timeAgo: string; likes?: number; myVote?: 'up' | 'down'; }[];
  }[];
  topComment?: { author: string; text: string; };
  merchData?: {
    name: string;
    price: number;
    thumbnail: string;
    sizes: string[];
    isTimed?: boolean;
    durationHours?: number;
    expiresAt?: string;
    stock?: number;
    allowNegotiation?: boolean;
    condition?: string;
    category?: string;
  };
  isVipExclusive?: boolean;
  requiredTier?: string;
  vipDiscountPct?: number;
  ticketData?: {
    headliner?: string;
    venue: string;
    date: string;
    doorTime: string;
    priceRange: string;
    ticketUrl?: string;
    external_ticket_url?: string;
  };
  songData?: {
    band: string;
    title: string;
    album: string;
    duration: string;
    coverArt?: string;
  };
  albumData?: {
    band: string;
    albumName: string;
    releaseYear: string;
    coverUrl: string;
    tracks: { title: string; duration: string }[];
    purchaseLinks: { format: 'CD' | 'Vinyl' | 'Digital'; price: string; link?: string }[];
  };
  pollData?: {
    pollId?: string;
    question: string;
    variant?: 'standard' | 'encore_setlist' | 'promoter_lineup';
    options: { id: string; text: string; votes: number }[];
    totalVotes: number;
    userVotedId?: string;
    isTimed?: boolean;
    expiresAt?: string | null;
  };
  tapeData?: {
    title: string;
    band: string;
    date: string;
    duration: string;
    audioUrl?: string;
    audio_url?: string;
    audio?: string;
    coverUrl?: string;
  };
  tourData?: {
    tourName: string;
    dates: {
      date: string;
      city: string;
      venue: string;
      ticketStatus: 'available' | 'soon' | 'sold_out';
      priceRange?: string;
      doorTime?: string;
      showId?: string;
    }[];
  };
}

// Static seed catalogs removed from client bundle (moved to server/seeds/seedCatalogsData.ts)
export const mockLiveTonight: any[] = [];

export const bandSetlists: Record<string, string[]> = {};

export const mockStories: any[] = [];

export const mockInAppSongs: any[] = [];

export const mockFeed: FeedItem[] = [];

export const ROSTER_CATALOGS: Record<string, any> = {};

export const RADIO_PLAYLISTS = {
  brutal: {
    name: 'Brutal Death',
    playlistId: 'PLchMzReuuu_8PieB87bPG3rTxWogLuoMB',
    tagline: 'Gutturals, blastbeats & heavy speed'
  },
  death: {
    name: 'Classic Death',
    playlistId: 'PLchMzReuuu_-fffjCRQpc5Mo50-QYzNMI',
    tagline: 'Classic buzzsaw riffs & Old School Death Metal'
  },
  tech: {
    name: 'Tech Death',
    playlistId: 'PLBWvM6w9IQeR1uy-3_eIf2g8fHFccXWzZ',
    tagline: 'Sweeps, hyper-complex scales & polymeters'
  },
  gore: {
    name: 'Goregrind',
    playlistId: 'PLchMzReuuu_9bhcmdqiiwZjzR4TL0Lt1r',
    tagline: 'Micro-songs, raw energy & pitch-shifters'
  },
  grind: {
    name: 'Grindcore',
    playlistId: 'PLchMzReuuu__jJpKhyYVGfavwrgHBdtK2',
    tagline: 'Savage speed, blastbeats & crust punk fusion'
  },
  blackdeath: {
    name: 'Blackened Death',
    playlistId: 'PLchMzReuuu_8av4RYcuW8rptIqmr0kSHS',
    tagline: 'Sinister melodies, blackened speed & heavy atmosphere'
  },
  black: {
    name: 'Black Metal',
    playlistId: 'PLchMzReuuu_8tMyh0UKsCasYz6BlbKGmW',
    tagline: 'Cold tremolos, raw screams & atmospheric blastbeats'
  },
  thrash: {
    name: 'Thrash Metal',
    playlistId: 'PLchMzReuuu_8X8-o1wN3VkESLti7TLAMV',
    tagline: 'Chugging bay area riffs, fast solos & speed'
  },
  lyric: {
    name: 'Lyric Videos',
    playlistId: 'PLchMzReuuu_8FppUXuwggPW9e86Jn6vFu',
    tagline: 'Official dynamic lyric playbacks & visuals'
  }
};

export const FRONTEND_FALLBACK_PLAYLISTS: Record<string, any[]> = {
  'PLchMzReuuu_8PieB87bPG3rTxWogLuoMB': [ // Brutal Death
    { videoId: 'IJ-xt1eyk40', title: 'ANALEPSY - Viral Disease (OFFICIAL LIVE MUSIC VIDEO)', author: 'Analepsy', thumbnailUrl: 'https://i.ytimg.com/vi/IJ-xt1eyk40/hqdefault.jpg' },
    { videoId: 'pN8YzHgLiPY', title: 'Aborted Fetus - Blinded By The Flame', author: 'Aborted Fetus', thumbnailUrl: 'https://i.ytimg.com/vi/pN8YzHgLiPY/hqdefault.jpg' },
    { videoId: 'JbAMVP2Fte0', title: 'Aborted Fetus - Private Judgment Day', author: 'Aborted Fetus', thumbnailUrl: 'https://i.ytimg.com/vi/JbAMVP2Fte0/hqdefault.jpg' },
    { videoId: '_y0ZaZJ2bnY', title: 'Asesino - Asesino', author: 'Asesino', thumbnailUrl: 'https://i.ytimg.com/vi/_y0ZaZJ2bnY/hqdefault.jpg' },
    { videoId: 'v1W9Rk4gjjY', title: 'Benighted - Experience Your Flesh (Official Video - HQ)', author: 'Benighted', thumbnailUrl: 'https://i.ytimg.com/vi/v1W9Rk4gjjY/hqdefault.jpg' },
    { videoId: 'czl8-PRaV-w', title: 'Benighted - Foetus', author: 'Benighted', thumbnailUrl: 'https://i.ytimg.com/vi/czl8-PRaV-w/hqdefault.jpg' }
  ],
  'PLchMzReuuu_-fffjCRQpc5Mo50-QYzNMI': [ // Classic Death
    { videoId: 'ZEtRaoDKQhk', title: 'Abnormality - Mechanisms of Omniscience (OFFICIAL VIDEO)', author: 'Abnormality', thumbnailUrl: 'https://i.ytimg.com/vi/ZEtRaoDKQhk/hqdefault.jpg' },
    { videoId: 'lBf1kM0wBfg', title: 'ABNORMALITY - Monarch Omega - OFFICIAL MUSIC VIDEO', author: 'Abnormality', thumbnailUrl: 'https://i.ytimg.com/vi/lBf1kM0wBfg/hqdefault.jpg' },
    { videoId: 'yHXw88CsLyw', title: 'ABORTED - Dead Wreckoning (OFFICIAL VIDEO)', author: 'Aborted', thumbnailUrl: 'https://i.ytimg.com/vi/yHXw88CsLyw/hqdefault.jpg' },
    { videoId: 'vCGOyvfzd-U', title: 'ABORTED - Divine Impediment (OFFICIAL VIDEO)', author: 'Aborted', thumbnailUrl: 'https://i.ytimg.com/vi/vCGOyvfzd-U/hqdefault.jpg' },
    { videoId: 'F3Njje_lyk4', title: 'ABORTED - Expurgation Euphoria (OFFICIAL VIDEO - Censored)', author: 'Aborted', thumbnailUrl: 'https://i.ytimg.com/vi/F3Njje_lyk4/hqdefault.jpg' },
    { videoId: 'UFQwMxVIwWM', title: 'ABORTED - The Extirpation Agenda (OFFICIAL VIDEO)', author: 'Aborted', thumbnailUrl: 'https://i.ytimg.com/vi/UFQwMxVIwWM/hqdefault.jpg' }
  ],
  'PLBWvM6w9IQeR1uy-3_eIf2g8fHFccXWzZ': [ // Tech Death
    { videoId: 'xjKyzwqIT7s', title: 'FLESHGOD APOCALYPSE - The Violation (OFFICIAL MUSIC VIDEO)', author: 'Fleshgod Apocalypse', thumbnailUrl: 'https://i.ytimg.com/vi/xjKyzwqIT7s/hqdefault.jpg' },
    { videoId: '99KHIkENKBM', title: 'NILE - Enduring The Eternal Molestation Of Flame (OFFICIAL MUSIC VIDEO)', author: 'Nile', thumbnailUrl: 'https://i.ytimg.com/vi/99KHIkENKBM/hqdefault.jpg' },
    { videoId: 'LXLl68Llf8E', title: 'FLESHGOD APOCALYPSE - Epilogue (OFFICIAL MUSIC VIDEO)', author: 'Fleshgod Apocalypse', thumbnailUrl: 'https://i.ytimg.com/vi/LXLl68Llf8E/hqdefault.jpg' },
    { videoId: '09dFfqdVDi0', title: 'NILE - "Sacrifice Unto Sebek" (Official HD Music Video)', author: 'Nile', thumbnailUrl: 'https://i.ytimg.com/vi/09dFfqdVDi0/hqdefault.jpg' },
    { videoId: 'MIMW0aHN0ks', title: 'ORIGIN - "Finite" (Official Music Video)', author: 'Origin', thumbnailUrl: 'https://i.ytimg.com/vi/MIMW0aHN0ks/hqdefault.jpg' },
    { videoId: 'sRXbEt0otHg', title: 'FLESHGOD APOCALYPSE - The Forsaking (OFFICIAL MUSIC VIDEO)', author: 'Fleshgod Apocalypse', thumbnailUrl: 'https://i.ytimg.com/vi/sRXbEt0otHg/hqdefault.jpg' }
  ],
  'PLchMzReuuu_9bhcmdqiiwZjzR4TL0Lt1r': [ // Goregrind
    { videoId: 'DusJOnotMIg', title: 'BIRDFLESH - Nightmare on Bahamas', author: 'Birdflesh', thumbnailUrl: 'https://i.ytimg.com/vi/DusJOnotMIg/hqdefault.jpg' },
    { videoId: 'D57JQKzf2-c', title: 'Carnal Diafragma - Teletrambus', author: 'Carnal Diafragma', thumbnailUrl: 'https://i.ytimg.com/vi/D57JQKzf2-c/hqdefault.jpg' },
    { videoId: 'Ospp9_dyWx8', title: 'G.O.R.E. - Eat Meat or Die', author: 'G.O.R.E.', thumbnailUrl: 'https://i.ytimg.com/vi/Ospp9_dyWx8/hqdefault.jpg' },
    { videoId: 'nJvq47a3zvo', title: 'Haemorrhage - Flesh-devouring Pandemia', author: 'Haemorrhage', thumbnailUrl: 'https://i.ytimg.com/vi/nJvq47a3zvo/hqdefault.jpg' },
    { videoId: 'Hb1Bs_3dCAk', title: 'HAEMORRHAGE - "Traumageddon" (Official Music Video)', author: 'Haemorrhage', thumbnailUrl: 'https://i.ytimg.com/vi/Hb1Bs_3dCAk/hqdefault.jpg' },
    { videoId: '66EJRvDPOiQ', title: 'Impaled - Operating theatre', author: 'Impaled', thumbnailUrl: 'https://i.ytimg.com/vi/66EJRvDPOiQ/hqdefault.jpg' }
  ],
  'PLchMzReuuu__jJpKhyYVGfavwrgHBdtK2': [ // Grindcore
    { videoId: 'jNXh8_gDyhU', title: 'AGORAPHOBIC NOSEBLEED - "Built To Grind" (Official Music Video)', author: 'Agoraphobic Nosebleed', thumbnailUrl: 'https://i.ytimg.com/vi/jNXh8_gDyhU/hqdefault.jpg' },
    { videoId: 'uKOhHBO9M0A', title: 'DEAD INFECTION', author: 'Dead Infection', thumbnailUrl: 'https://i.ytimg.com/vi/uKOhHBO9M0A/hqdefault.jpg' },
    { videoId: '5KKYJD09qCk', title: 'CARCASS - Unfit For Human Consumption (OFFICIAL VIDEO)', author: 'Carcass', thumbnailUrl: 'https://i.ytimg.com/vi/5KKYJD09qCk/hqdefault.jpg' },
    { videoId: 'dc8yOGNzHtc', title: 'Implore - "Sentenced" (official video clip)', author: 'Implore', thumbnailUrl: 'https://i.ytimg.com/vi/dc8yOGNzHtc/hqdefault.jpg' },
    { videoId: 'UmJpdjrXsUg', title: 'LOCK UP "Accelerated Mutation" Official Video', author: 'Lock Up', thumbnailUrl: 'https://i.ytimg.com/vi/UmJpdjrXsUg/hqdefault.jpg' },
    { videoId: 'lMMtxQj5PQE', title: 'LENG TCH\'E - "Derisive Conscience" (Official Music Video)', author: 'Leng Tch\'e', thumbnailUrl: 'https://i.ytimg.com/vi/lMMtxQj5PQE/hqdefault.jpg' }
  ],
  'PLchMzReuuu_8av4RYcuW8rptIqmr0kSHS': [ // Blackened Death (36 verified tracks)
    { videoId: 'JCN8qkWVu1w', title: 'DARK FUNERAL - Let the Devil In (OFFICIAL VIDEO)', author: 'Dark Funeral', thumbnailUrl: 'https://i.ytimg.com/vi/JCN8qkWVu1w/hqdefault.jpg' },
    { videoId: 'Xi70GHpdOSs', title: 'BELPHEGOR - Conjuring The Dead (OFFICIAL MUSIC VIDEO)', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/Xi70GHpdOSs/hqdefault.jpg' },
    { videoId: 'ZVWuutfWY8M', title: 'BELPHEGOR - "Virtus Asinaria - Prayer" [OFFICIAL MUSIC VIDEO]', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/ZVWuutfWY8M/hqdefault.jpg' },
    { videoId: 'klJcOWTNedA', title: 'DIMMU BORGIR - Ascent (OFFICIAL MUSIC VIDEO)', author: 'Dimmu Borgir', thumbnailUrl: 'https://i.ytimg.com/vi/klJcOWTNedA/hqdefault.jpg' },
    { videoId: 'Qmk_PXtem4E', title: 'DARK FUNERAL - Unchain My Soul (OFFICIAL VIDEO)', author: 'Dark Funeral', thumbnailUrl: 'https://i.ytimg.com/vi/Qmk_PXtem4E/hqdefault.jpg' },
    { videoId: 'R84svP3mTJo', title: 'BELPHEGOR - Scarlet Beast — Leviathan (Official Music Video)', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/R84svP3mTJo/hqdefault.jpg' },
    { videoId: 'fWrmIqRNFQw', title: 'BELPHEGOR - "The Devils" [OFFICIAL MUSIC VIDEO]', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/fWrmIqRNFQw/hqdefault.jpg' },
    { videoId: 'riOykB8uB_A', title: 'BELPHEGOR - Der Geistertreiber (OFFICIAL MUSIC VIDEO)', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/riOykB8uB_A/hqdefault.jpg' },
    { videoId: 'HKWqzjQAv14', title: 'Behemoth - Ecclesia Diabolica Catholica (Official Music Video)', author: 'Behemoth', thumbnailUrl: 'https://i.ytimg.com/vi/HKWqzjQAv14/hqdefault.jpg' },
    { videoId: 'gxqC-uKp9Og', title: 'SATYRICON - The Pentagram Burns (OFFICIAL MUSIC VIDEO)', author: 'Satyricon', thumbnailUrl: 'https://i.ytimg.com/vi/gxqC-uKp9Og/hqdefault.jpg' },
    { videoId: 'NiNTrKsQ8TU', title: 'DIMMU BORGIR - Progenies of The Great Apocalypse (OFFICIAL MUSIC VIDEO)', author: 'Dimmu Borgir', thumbnailUrl: 'https://i.ytimg.com/vi/NiNTrKsQ8TU/hqdefault.jpg' },
    { videoId: 'TaBwktSm7zU', title: 'HATE - Iphigenia (Official Video)', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/TaBwktSm7zU/hqdefault.jpg' },
    { videoId: 'HUtHF8Mf6Cw', title: 'HATE - Bellum Regiis (Official)', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/HUtHF8Mf6Cw/hqdefault.jpg' },
    { videoId: 'VfM0PpXMAFA', title: 'Hate - Sovereign Sanctity (OFFICIAL VIDEO)', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/VfM0PpXMAFA/hqdefault.jpg' },
    { videoId: 'WNMFnW34F-0', title: 'HATE - Valley Of Darkness (Official Video) | Napalm Records', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/WNMFnW34F-0/hqdefault.jpg' },
    { videoId: '8-6VyYrMnlw', title: 'Hate - Threnody', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/8-6VyYrMnlw/hqdefault.jpg' },
    { videoId: 'LCjOzrrcIag', title: 'Hate - Exiles of Pantheon (OFFICIAL VIDEO)', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/LCjOzrrcIag/hqdefault.jpg' },
    { videoId: 'VvHPGPSbq5I', title: 'Hate - Resurgence (OFFICIAL VIDEO)', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/VvHPGPSbq5I/hqdefault.jpg' },
    { videoId: '4FgHzTFHUac', title: 'DIMMU BORGIR - The Serpentine Offering', author: 'Dimmu Borgir', thumbnailUrl: 'https://i.ytimg.com/vi/4FgHzTFHUac/hqdefault.jpg' },
    { videoId: 'yCORFvKY6J0', title: 'BELPHEGOR - Sanctus Diaboli Confidimus (Official Music Video)', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/yCORFvKY6J0/hqdefault.jpg' },
    { videoId: '5ws18_MZ-lw', title: 'DIMMU BORGIR - Council Of Wolves And Snakes (OFFICIAL MUSIC VIDEO)', author: 'Dimmu Borgir', thumbnailUrl: 'https://i.ytimg.com/vi/5ws18_MZ-lw/hqdefault.jpg' },
    { videoId: 'PHm0WenekQM', title: 'SKAPHOS (France) - Cult Of Uzura OFFICIAL VIDEO (Death/Black Metal)', author: 'Skaphos', thumbnailUrl: 'https://i.ytimg.com/vi/PHm0WenekQM/hqdefault.jpg' },
    { videoId: '6FvSjRi6Wj8', title: 'Nordjevel - Of Rats and Men (Official Music Video)', author: 'Nordjevel', thumbnailUrl: 'https://i.ytimg.com/vi/6FvSjRi6Wj8/hqdefault.jpg' },
    { videoId: 'kppI8ZZi4ng', title: 'SCOUR - Infusorium (OFFICIAL MUSIC VIDEO)', author: 'Scour', thumbnailUrl: 'https://i.ytimg.com/vi/kppI8ZZi4ng/hqdefault.jpg' },
    { videoId: '7lPolbsFLsA', title: 'Panzerchrist - Sabbath Of The Rat (official video)', author: 'Panzerchrist', thumbnailUrl: 'https://i.ytimg.com/vi/7lPolbsFLsA/hqdefault.jpg' },
    { videoId: 'Hfyeyy35hyk', title: "DARK FUNERAL - The Arrival of Satan's Empire (Live in Stockholm)", author: 'Dark Funeral', thumbnailUrl: 'https://i.ytimg.com/vi/Hfyeyy35hyk/hqdefault.jpg' },
    { videoId: 'Il2hztYEEV4', title: 'BEHEMOTH - As Above So Below (Official Music Video)', author: 'Behemoth', thumbnailUrl: 'https://i.ytimg.com/vi/Il2hztYEEV4/hqdefault.jpg' },
    { videoId: '38j-i8jH7xk', title: 'BEHEMOTH - Conquer All (Official Music Video)', author: 'Behemoth', thumbnailUrl: 'https://i.ytimg.com/vi/38j-i8jH7xk/hqdefault.jpg' },
    { videoId: 'cPcnp-bg_JI', title: 'HATE - Alchemy of Blood | Napalm Records', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/cPcnp-bg_JI/hqdefault.jpg' },
    { videoId: 'VSKhPqvb0jw', title: 'HATE - Threnody (Official Video)', author: 'Hate', thumbnailUrl: 'https://i.ytimg.com/vi/VSKhPqvb0jw/hqdefault.jpg' },
    { videoId: 'eAmMcBQavKE', title: 'DIMMU BORGIR - The Serpentine Offering (OFFICIAL MUSIC VIDEO)', author: 'Dimmu Borgir', thumbnailUrl: 'https://i.ytimg.com/vi/eAmMcBQavKE/hqdefault.jpg' },
    { videoId: 'g-UgVowTXmQ', title: 'PHAZM - Howling for You (OFFICIAL VIDEO)', author: 'Phazm', thumbnailUrl: 'https://i.ytimg.com/vi/g-UgVowTXmQ/hqdefault.jpg' },
    { videoId: '-gt7YWwOmRo', title: 'DIMMU BORGIR - Sorgens Kammer - Del II (OFFICIAL MUSIC VIDEO)', author: 'Dimmu Borgir', thumbnailUrl: 'https://i.ytimg.com/vi/-gt7YWwOmRo/hqdefault.jpg' },
    { videoId: 'GF3wagWwHjM', title: 'DIMMU BORGIR - The Chosen Legacy (OFFICIAL MUSIC VIDEO)', author: 'Dimmu Borgir', thumbnailUrl: 'https://i.ytimg.com/vi/GF3wagWwHjM/hqdefault.jpg' },
    { videoId: 'zzz0YVEgT5U', title: 'BEHEMOTH - "At The Left Hand Ov God" (Official Music Video)', author: 'Behemoth', thumbnailUrl: 'https://i.ytimg.com/vi/zzz0YVEgT5U/hqdefault.jpg' },
    { videoId: '-dzARsas29o', title: 'BEHEMOTH - Decade Ov Therion (Official Music Video)', author: 'Behemoth', thumbnailUrl: 'https://i.ytimg.com/vi/-dzARsas29o/hqdefault.jpg' }
  ],
  'PLchMzReuuu_8tMyh0UKsCasYz6BlbKGmW': [ // Black Metal
    { videoId: 'SvciuteeqPI', title: '1349 - Satanic Propaganda', author: '1349', thumbnailUrl: 'https://i.ytimg.com/vi/SvciuteeqPI/hqdefault.jpg' },
    { videoId: 'eDSSqAF-VdU', title: '1349 - Sculptor of Flesh', author: '1349', thumbnailUrl: 'https://i.ytimg.com/vi/eDSSqAF-VdU/hqdefault.jpg' },
    { videoId: 'Yv-oC5zCwn8', title: 'Abbath - Winterbane (Official Video)', author: 'Abbath', thumbnailUrl: 'https://i.ytimg.com/vi/Yv-oC5zCwn8/hqdefault.jpg' },
    { videoId: 'S4Bc5K9LMmk', title: 'BELPHEGOR - Bondage Goat Zombie (OFFICIAL VIDEO)', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/S4Bc5K9LMmk/hqdefault.jpg' },
    { videoId: 'D0bIQyMsK9Q', title: "BELPHEGOR - Hell's Ambassador (OFFICIAL MUSIC VIDEO)", author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/D0bIQyMsK9Q/hqdefault.jpg' },
    { videoId: 'gkSOpmchJiM', title: 'BELPHEGOR - In Blood - Devour This Sanctity (OFFICIAL MUSIC VIDEO)', author: 'Belphegor', thumbnailUrl: 'https://i.ytimg.com/vi/gkSOpmchJiM/hqdefault.jpg' }
  ],
  'PLchMzReuuu_8X8-o1wN3VkESLti7TLAMV': [ // Thrash Metal
    { videoId: '91bP-Pa0AeI', title: 'Blood of Serpents - King Redeemer (OFFICIAL VIDEO)', author: 'Blood of Serpents', thumbnailUrl: 'https://i.ytimg.com/vi/91bP-Pa0AeI/hqdefault.jpg' },
    { videoId: 'nONjN32eNJ0', title: 'BLOODSPOT - By the Horns (Official Video)', author: 'Bloodspot', thumbnailUrl: 'https://i.ytimg.com/vi/nONjN32eNJ0/hqdefault.jpg' },
    { videoId: '7EiezWqDGq8', title: 'CHRONOSPHERE - Brutal Decay (OFFICIAL VIDEO)', author: 'Chronosphere', thumbnailUrl: 'https://i.ytimg.com/vi/7EiezWqDGq8/hqdefault.jpg' },
    { videoId: 'r7EMx4TBg1Q', title: 'Desaster - Damnatio Ad Bestias (OFFICIAL VIDEO)', author: 'Desaster', thumbnailUrl: 'https://i.ytimg.com/vi/r7EMx4TBg1Q/hqdefault.jpg' },
    { videoId: '7e-zX8RPWx0', title: 'Desaster - Phantom Funeral (OFFICIAL VIDEO)', author: 'Desaster', thumbnailUrl: 'https://i.ytimg.com/vi/7e-zX8RPWx0/hqdefault.jpg' },
    { videoId: 'RfZCQ5XBAbo', title: 'DUST BOLT - Soul Erazor', author: 'Dust Bolt', thumbnailUrl: 'https://i.ytimg.com/vi/RfZCQ5XBAbo/hqdefault.jpg' }
  ],
  'PLchMzReuuu_8FppUXuwggPW9e86Jn6vFu': [ // Lyric Videos
    { videoId: '4F4R8r1223w', title: 'Aeon - Aeons Black (Lyric Video)', author: 'Aeon', thumbnailUrl: 'https://i.ytimg.com/vi/4F4R8r1223w/hqdefault.jpg' },
    { videoId: 'ArrqUWKvq7g', title: 'Acrania - Disillusion in a Discordant System (Lyric Video)', author: 'Acrania', thumbnailUrl: 'https://i.ytimg.com/vi/ArrqUWKvq7g/hqdefault.jpg' },
    { videoId: '31uUpj8euyw', title: 'Acrania - Festering With Dishonesty (Lyric Video)', author: 'Acrania', thumbnailUrl: 'https://i.ytimg.com/vi/31uUpj8euyw/hqdefault.jpg' },
    { videoId: 'OZ0_AEvv5PY', title: 'DYING FETUS - "Subjected To A Beating" (Official Lyric Video)', author: 'Dying Fetus', thumbnailUrl: 'https://i.ytimg.com/vi/OZ0_AEvv5PY/hqdefault.jpg' },
    { videoId: '2Hx81GEwocE', title: 'Gutted Alive - Force Fed Acid', author: 'Gutted Alive', thumbnailUrl: 'https://i.ytimg.com/vi/2Hx81GEwocE/hqdefault.jpg' },
    { videoId: 'gQ81n4mxaFA', title: 'IMMOLATION - Kingdom Of Conspiracy (OFFICIAL LYRIC VIDEO)', author: 'Immolation', thumbnailUrl: 'https://i.ytimg.com/vi/gQ81n4mxaFA/hqdefault.jpg' }
  ]
};
