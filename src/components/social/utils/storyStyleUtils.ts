import type React from 'react';

export type StoryCreatorTextStyleId =
  | 'bold'
  | 'neon'
  | 'subtle'
  | 'gothic'
  | 'sticker_tag'
  | 'flyer_condensed'
  | 'stencil_grind'
  | 'clean_modern'
  | 'zine_mono'
  | 'neon_outline';

export type StoryTextStyleId = StoryCreatorTextStyleId | 'metal' | 'cyber';

export type StoryTextAlign = 'left' | 'center' | 'right';
export type StoryFilterId =
  | 'normal'
  | 'vhs'
  | 'grunge'
  | 'noir'
  | 'toxic'
  | 'hyper'
  | 'xerox'
  | 'crimson';

export type StoryTextBackingMode = 'none' | 'pill' | 'box' | 'frosted';

export interface StoryTextEffects {
  backing: StoryTextBackingMode;
  backingOpacity: number;
  backingBlur: number;
  strokeWidth: number;
  strokeColor: string;
  shadowOffset: number;
  shadowColor: string;
}

export const DEFAULT_STORY_TEXT_STYLE: StoryCreatorTextStyleId = 'bold';
export const DEFAULT_STORY_TEXT_ALIGN: StoryTextAlign = 'center';
export const DEFAULT_STORY_TEXT_SIZE = 16;
export const STORY_PREVIEW_BASELINE_WIDTH_PX = 240;

export const DEFAULT_STORY_TEXT_EFFECTS: StoryTextEffects = {
  backing: 'none',
  backingOpacity: 75,
  backingBlur: 6,
  strokeWidth: 0,
  strokeColor: '#000000',
  shadowOffset: 2,
  shadowColor: '#000000',
};

export interface StoryTextStyleOption {
  id: StoryCreatorTextStyleId;
  label: string;
  sample: string;
  fontFamily?: string;
}

export const STORY_CREATOR_TEXT_STYLES: StoryTextStyleOption[] = [
  { id: 'bold', label: 'HEAVY SLAM BOLD', sample: 'SLAM' },
  { id: 'neon', label: 'NEON GLOW', sample: 'NEON' },
  { id: 'subtle', label: 'CLEAN MONO', sample: 'MONO' },
  { id: 'gothic', label: 'GOTHIC RED', sample: 'CRYPT' },
  { id: 'sticker_tag', label: 'YELLOW TAG', sample: 'LIVE!' },
  {
    id: 'flyer_condensed',
    label: 'FLYER CONDENSED',
    sample: 'SHOW',
    fontFamily: "'Oswald', 'Arial Narrow', 'Impact', sans-serif",
  },
  {
    id: 'stencil_grind',
    label: 'STENCIL GRIND',
    sample: 'GRIND',
    fontFamily: "'Impact', 'Haettenschweiler', 'Arial Black', sans-serif",
  },
  {
    id: 'clean_modern',
    label: 'CLEAN MODERN',
    sample: 'Clean',
    fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  {
    id: 'zine_mono',
    label: 'ZINE MONO',
    sample: 'ZINE',
    fontFamily: "ui-monospace, 'SFMono-Regular', 'Courier New', monospace",
  },
  {
    id: 'neon_outline',
    label: 'NEON OUTLINE',
    sample: 'GLOW',
    fontFamily: "'Impact', 'Arial Black', sans-serif",
  },
];

export const STORY_TEXT_STYLE_FONT_FAMILIES: Partial<Record<StoryTextStyleId, string>> = {
  flyer_condensed: "'Oswald', 'Arial Narrow', 'Impact', sans-serif",
  stencil_grind: "'Impact', 'Haettenschweiler', 'Arial Black', sans-serif",
  clean_modern: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  zine_mono: "ui-monospace, 'SFMono-Regular', 'Courier New', monospace",
  neon_outline: "'Impact', 'Arial Black', sans-serif",
};

export const STORY_TEXT_STYLE_CLASSES: Record<StoryTextStyleId, string> = {
  neon: 'bg-black/60 border border-current shadow-[0_0_15px_currentColor] font-bold tracking-wide rounded-lg',
  bold: 'bg-black/80 font-black uppercase tracking-wider rounded-lg',
  subtle: 'bg-zinc-900/90 backdrop-blur font-mono tracking-normal rounded-lg',
  gothic: 'bg-red-950/80 border border-red-500/40 font-black font-serif tracking-widest rounded-lg',
  sticker_tag: 'bg-yellow-400 font-black uppercase -rotate-2 shadow-lg rounded-md',
  flyer_condensed: 'bg-black/80 font-black uppercase tracking-tight leading-none rounded-sm',
  stencil_grind: 'bg-black/75 border-y-2 border-current font-black uppercase tracking-[0.2em] rounded-none',
  clean_modern: 'bg-black/55 font-semibold tracking-tight leading-snug rounded-lg',
  zine_mono: 'bg-zinc-950/90 border border-white/25 font-mono font-bold uppercase tracking-widest rounded-none',
  neon_outline: 'bg-black/35 border border-current font-black uppercase tracking-wider rounded-lg',
  metal: 'font-serif font-black uppercase tracking-widest drop-shadow-[0_4px_12px_rgba(0,0,0,0.95)]',
  cyber: 'font-mono font-black uppercase tracking-wider bg-black/55 border border-current/40 rounded-lg',
};

export interface StoryFilterOption {
  id: StoryFilterId;
  label: string;
  desc: string;
}

export const STORY_FILTER_OPTIONS: StoryFilterOption[] = [
  { id: 'normal', label: 'NORMAL', desc: 'Raw feed' },
  { id: 'vhs', label: '90s VHS', desc: 'CRT tape glow' },
  { id: 'grunge', label: 'GRUNGE', desc: 'Sepia slam grit' },
  { id: 'noir', label: 'NOIR MONO', desc: 'High-contrast bw' },
  { id: 'toxic', label: 'TOXIC SLIME', desc: 'Acid hue shift' },
  { id: 'hyper', label: 'HYPER BEAST', desc: 'Ultra saturation' },
  { id: 'xerox', label: 'XEROX ZINE', desc: 'Photocopy contrast' },
  { id: 'crimson', label: 'CRIMSON PIT', desc: 'Dark red wash' },
];

export const STORY_FILTER_CLASSES: Record<StoryFilterId, string> = {
  normal: '',
  vhs: 'contrast-125 saturate-150 hue-rotate-15',
  grunge: 'sepia contrast-150 brightness-90',
  noir: 'grayscale contrast-150 brightness-95',
  toxic: 'hue-rotate-90 saturate-200 contrast-125',
  hyper: 'saturate-200 contrast-150 brightness-110',
  xerox: 'grayscale contrast-200 brightness-105',
  crimson: 'contrast-125 saturate-150 sepia hue-rotate-[-35deg]',
};

export interface StoryBgPreset {
  id: string;
  label: string;
}

export const STORY_BG_PRESETS: StoryBgPreset[] = [
  { id: 'from-rose-950/80 via-zinc-950 to-purple-950/80', label: 'SLAM VOID' },
  { id: 'from-cyan-950/80 via-zinc-950 to-fuchsia-950/80', label: 'CYAN NEON' },
  { id: 'from-emerald-950/80 via-zinc-950 to-lime-950/80', label: 'TOXIC GREEN' },
  { id: 'from-red-950/90 via-black to-red-900/80', label: 'BLOOD MOON' },
];

export const DEFAULT_STORY_PRESET_BG = STORY_BG_PRESETS[0].id;

export const STORY_FALLBACK_IMAGE_URL =
  'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&q=80&w=1200';

export const STORY_SAFE_ZONE = {
  topPct: 14,
  bottomPct: 82,
  leftPct: 8,
  rightPct: 92,
  snapThresholdPct: 3,
} as const;

export function normalizeStoryHexColor(raw?: string | null, fallback = '#ffffff'): string {
  const cleaned = String(raw || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  if (/^#[0-9a-f]{3}$/i.test(cleaned)) {
    const r = cleaned[1];
    const g = cleaned[2];
    const b = cleaned[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback.toLowerCase();
}

export function getRelativeLuminance(hex: string): number {
  const normalized = normalizeStoryHexColor(hex, '#000000');
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastingInkColor(bgHex: string): '#111111' | '#ffffff' {
  return getRelativeLuminance(bgHex) > 0.45 ? '#111111' : '#ffffff';
}

export function getStoryPresetColorSwatches(workspaceHex?: string | null): string[] {
  const base = ['#ffffff', '#f43f5e', '#38bdf8', '#a855f7', '#39ff14', '#eab308'];
  const normalizedWs = workspaceHex ? normalizeStoryHexColor(workspaceHex, '') : '';
  if (!normalizedWs) return base;
  const merged = ['#ffffff', normalizedWs, ...base.slice(1)];
  const deduped: string[] = [];
  for (const hex of merged) {
    const n = normalizeStoryHexColor(hex);
    if (!deduped.includes(n)) deduped.push(n);
    if (deduped.length === 6) break;
  }
  return deduped;
}

export function normalizeStoryTextStyle(raw?: string | null): StoryTextStyleId {
  const key = String(raw || '').trim().toLowerCase();
  if (key in STORY_TEXT_STYLE_CLASSES) {
    return key as StoryTextStyleId;
  }
  return DEFAULT_STORY_TEXT_STYLE;
}

export function getStoryTextStyleClasses(raw?: string | null): string {
  const styleId = normalizeStoryTextStyle(raw);
  return STORY_TEXT_STYLE_CLASSES[styleId];
}

export function normalizeStoryTextEffects(raw?: any): StoryTextEffects {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STORY_TEXT_EFFECTS };
  }
  const backingRaw = String(raw.backing || 'none').toLowerCase();
  const backing: StoryTextBackingMode =
    backingRaw === 'pill' || backingRaw === 'box' || backingRaw === 'frosted' || backingRaw === 'none'
      ? backingRaw
      : 'none';
  const clampNum = (v: unknown, min: number, max: number, def: number) => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
  };
  return {
    backing,
    backingOpacity: Math.round(clampNum(raw.backingOpacity, 0, 100, DEFAULT_STORY_TEXT_EFFECTS.backingOpacity)),
    backingBlur: Math.round(clampNum(raw.backingBlur, 0, 16, DEFAULT_STORY_TEXT_EFFECTS.backingBlur)),
    strokeWidth: Math.round(clampNum(raw.strokeWidth, 0, 3, DEFAULT_STORY_TEXT_EFFECTS.strokeWidth) * 10) / 10,
    strokeColor: normalizeStoryHexColor(raw.strokeColor, DEFAULT_STORY_TEXT_EFFECTS.strokeColor),
    shadowOffset: Math.round(clampNum(raw.shadowOffset, 0, 8, DEFAULT_STORY_TEXT_EFFECTS.shadowOffset)),
    shadowColor: normalizeStoryHexColor(raw.shadowColor, DEFAULT_STORY_TEXT_EFFECTS.shadowColor),
  };
}

export function getStoryTextInlineColor(
  rawStyle?: string | null,
  colorHex?: string | null,
  rawEffects?: Partial<StoryTextEffects> | null
): string {
  const styleId = normalizeStoryTextStyle(rawStyle);
  const cleaned = normalizeStoryHexColor(colorHex, '#ffffff');
  if (styleId === 'sticker_tag' && cleaned === '#ffffff') {
    return '#111111';
  }
  // If user chose an extremely dark ink on a dark translucent backing, keep it readable unless explicitly styled
  if (rawEffects?.backing && rawEffects.backing !== 'none' && getRelativeLuminance(cleaned) < 0.04) {
    return '#ffffff';
  }
  return cleaned;
}

export interface StoryTextEffectRenderSpec {
  className: string;
  style: React.CSSProperties;
}

/**
 * Computes composable className + inline style for text overlays so preview and viewer stay 1:1.
 */
export function getStoryTextEffectStyles(
  rawStyle?: string | null,
  colorHex?: string | null,
  rawEffects?: Partial<StoryTextEffects> | null
): StoryTextEffectRenderSpec {
  const styleId = normalizeStoryTextStyle(rawStyle);
  const effects = normalizeStoryTextEffects(rawEffects);
  const inkColor = getStoryTextInlineColor(styleId, colorHex, effects);
  const baseClass = getStoryTextStyleClasses(styleId);

  const backingClasses: Record<StoryTextBackingMode, string> = {
    none: '',
    pill: 'rounded-full px-4 py-1.5',
    box: 'rounded-md px-3 py-1.5',
    frosted: 'rounded-xl px-3.5 py-1.5 border border-white/15',
  };

  const style: React.CSSProperties = {
    color: inkColor,
  };

  const fontFamily = STORY_TEXT_STYLE_FONT_FAMILIES[styleId];
  if (fontFamily) {
    style.fontFamily = fontFamily;
  }

  if (effects.backing !== 'none') {
    const alpha = Math.max(0, Math.min(1, effects.backingOpacity / 100));
    const isLightInk = getRelativeLuminance(inkColor) >= 0.25;
    const rgb = isLightInk ? '9, 10, 15' : '244, 244, 248';
    style.backgroundColor = `rgba(${rgb}, ${alpha.toFixed(2)})`;
    if (effects.backingBlur > 0) {
      style.backdropFilter = `blur(${effects.backingBlur}px)`;
      (style as any).WebkitBackdropFilter = `blur(${effects.backingBlur}px)`;
    }
  }

  const shadows: string[] = [];
  if (effects.strokeWidth > 0) {
    const sw = effects.strokeWidth;
    const sc = effects.strokeColor;
    (style as any).WebkitTextStroke = `${sw}px ${sc}`;
    shadows.push(
      `${sw}px 0 0 ${sc}`,
      `${-sw}px 0 0 ${sc}`,
      `0 ${sw}px 0 ${sc}`,
      `0 ${-sw}px 0 ${sc}`
    );
  } else if (styleId === 'neon_outline') {
    (style as any).WebkitTextStroke = `1px ${inkColor}`;
    style.color = 'transparent';
    shadows.push(`0 0 12px ${inkColor}`);
  }

  if (effects.shadowOffset > 0) {
    const off = effects.shadowOffset;
    shadows.push(`${off}px ${off}px ${Math.max(4, off * 2)}px ${effects.shadowColor}`);
  }

  if (styleId === 'neon') {
    shadows.push(`0 0 14px ${inkColor}`);
  }

  if (shadows.length > 0) {
    style.textShadow = shadows.join(', ');
  }

  const combinedClass = [baseClass, backingClasses[effects.backing]].filter(Boolean).join(' ');
  return { className: combinedClass, style };
}

export function normalizeStoryTextAlign(raw?: string | null): StoryTextAlign {
  const key = String(raw || '').trim().toLowerCase();
  if (key === 'left' || key === 'right' || key === 'center') return key;
  return DEFAULT_STORY_TEXT_ALIGN;
}

export function getStoryFilterClass(raw?: string | null): string {
  const key = String(raw || '').trim().toLowerCase() as StoryFilterId;
  return STORY_FILTER_CLASSES[key] || '';
}

export function normalizeStoryPresetBg(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Only allow safe Tailwind gradient token classes (from-/via-/to-)
  if (/^(from|via|to)-[\w\-/\[\]#]+(\s+(from|via|to)-[\w\-/\[\]#]+)*$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

/**
 * Returns a proportional CSS font-size using container query width (`cqw`)
 * so a 16px overlay on a 240px creator preview scales identically on a 430px viewer.
 */
export function getStoryProportionalFontSizeCss(pxSize?: number | null): string {
  const numeric = typeof pxSize === 'number' && Number.isFinite(pxSize) ? pxSize : DEFAULT_STORY_TEXT_SIZE;
  const clamped = Math.max(10, Math.min(40, numeric));
  const cqw = (clamped / STORY_PREVIEW_BASELINE_WIDTH_PX) * 100;
  return `${cqw.toFixed(2)}cqw`;
}

/**
 * Proportional emoji sticker sizing shared between creator preview and viewer.
 */
export function getStoryEmojiStickerFontSizeCss(): string {
  return '10cqw';
}

export interface StoryDragSnapResult {
  x: number;
  y: number;
  snappedCenterX: boolean;
  snappedCenterY: boolean;
  inTopUnsafeZone: boolean;
  inBottomUnsafeZone: boolean;
}

/**
 * Computes clamped 0-100 canvas coordinates from pointer coordinates with center-axis snapping
 * and safe-zone warnings so dragged overlays stay aligned and clear of viewer chrome.
 */
export function computeStoryDragPosition(
  clientX: number,
  clientY: number,
  stageRect: { left: number; top: number; width: number; height: number },
  options?: { snapThresholdPct?: number; minPct?: number; maxPct?: number }
): StoryDragSnapResult {
  const width = Math.max(1, stageRect.width);
  const height = Math.max(1, stageRect.height);
  const minPct = options?.minPct ?? 6;
  const maxPct = options?.maxPct ?? 94;
  const snapThreshold = options?.snapThresholdPct ?? STORY_SAFE_ZONE.snapThresholdPct;

  const rawX = ((clientX - stageRect.left) / width) * 100;
  const rawY = ((clientY - stageRect.top) / height) * 100;

  let x = Math.round(Math.max(minPct, Math.min(maxPct, rawX)));
  let y = Math.round(Math.max(minPct, Math.min(maxPct, rawY)));

  const snappedCenterX = Math.abs(x - 50) <= snapThreshold;
  const snappedCenterY = Math.abs(y - 50) <= snapThreshold;

  if (snappedCenterX) x = 50;
  if (snappedCenterY) y = 50;

  return {
    x,
    y,
    snappedCenterX,
    snappedCenterY,
    inTopUnsafeZone: y < STORY_SAFE_ZONE.topPct,
    inBottomUnsafeZone: y > STORY_SAFE_ZONE.bottomPct,
  };
}

export interface StoryUrlValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

export function validateStoryHttpUrl(
  raw?: string | null,
  label = 'URL'
): StoryUrlValidationResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '', error: null };
  }

  if (/^(javascript|vbscript|data|file|blob):/i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: `${label} must start with http:// or https://`,
    };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: `${label} must start with http:// or https://`,
    };
  }

  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return {
        valid: false,
        normalized: '',
        error: `Enter a valid ${label.toLowerCase()}.`,
      };
    }
    return { valid: true, normalized: parsed.toString(), error: null };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: `Enter a valid ${label.toLowerCase()}.`,
    };
  }
}

export interface StoryStickerPlacement {
  x: number;
  y: number;
  scale: number;
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Resolves sticker coordinates honoring per-sticker x/y/scale first,
 * falling back to story-level defaults only when a sticker omits them.
 */
export function resolveStickerPlacement(
  sticker: any,
  fallback: Partial<StoryStickerPlacement> = {}
): StoryStickerPlacement {
  const isObj = sticker && typeof sticker === 'object';
  const defaultX = isFiniteNum(fallback.x) ? fallback.x : 50;
  const defaultY = isFiniteNum(fallback.y) ? fallback.y : 35;
  const defaultScale = isFiniteNum(fallback.scale) ? fallback.scale : 1.0;

  return {
    x: isObj && isFiniteNum(sticker.x) ? sticker.x : defaultX,
    y: isObj && isFiniteNum(sticker.y) ? sticker.y : defaultY,
    scale: isObj && isFiniteNum(sticker.scale) ? sticker.scale : defaultScale,
  };
}

/**
 * Ensures stickers serialized for a published story preserve explicit per-sticker x/y/scale.
 */
export function serializeStoryStickers(
  stickers: any[],
  fallback: StoryStickerPlacement
): any[] {
  if (!Array.isArray(stickers)) return [];
  return stickers.map((stk, idx) => {
    if (stk && typeof stk === 'object') {
      const placement = resolveStickerPlacement(stk, fallback);
      return {
        ...stk,
        x: placement.x,
        y: placement.y,
        scale: placement.scale,
      };
    }
    const label = String(stk ?? '').trim();
    return {
      id: `emoji_sticker_${idx}_${Date.now()}`,
      type: 'emoji',
      emoji: label || '🔥',
      x: fallback.x,
      y: fallback.y,
      scale: fallback.scale,
    };
  });
}
