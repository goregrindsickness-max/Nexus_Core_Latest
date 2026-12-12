import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc,
  Edit,
  Eye,
  EyeOff,
  Layers,
  Minus,
  Music,
  Package,
  Pause,
  Play,
  Plus,
  ShoppingBag,
  Tag,
  Volume2,
  X,
} from 'lucide-react';
import { formatCatalogNumber } from '../../../services/labelService';
import { useLocalePreferences, formatCurrency } from '../../../utils/localePreferences';

export interface VinylVariantSpec {
  id: string;
  name: string;
  colorHex?: string;
  pressingLabel?: string;
  qty: number;
}

export interface ReleaseTelemetryMeta {
  upc?: string;
  isrcBatch?: string;
  matrixRunout?: string;
  pressingPlant?: string;
  distributor?: string;
  retailPrice?: number;
  wholesalePrice?: number;
  pressingRunTotal?: number;
  unitsSold?: number;
  promoUnits?: number;
}

export interface CarouselReleaseEntry {
  release: any;
  bandId: string;
  bandName: string;
  imprint?: string;
  catalogNumber: string;
  cover: string;
}

interface VinylCrateCarouselProps {
  entries: CarouselReleaseEntry[];
  labelName?: string;
  labelLogoUrl?: string;
  viewMode: 'simple' | 'full';
  catalogApparel: Record<string, any[]>;
  storefrontSyncRecord: Record<string, boolean>;
  transactions?: Array<{
    id: string;
    bandId: string;
    bandName: string;
    source: string;
    gross: number;
    timestamp: string;
    splitPct: number;
    status?: string;
  }>;
  onUpdateRelease: (
    bandId: string,
    updatedRelease: any,
    toastMsg: string
  ) => Promise<void> | void;
  onToggleStorefrontVisibility: (
    bandId: string,
    release: any,
    nextVisible: boolean
  ) => Promise<void> | void;
  onOpenFullEditor: (bandId: string, release: any) => void;
  selectedReleaseId?: string | null;
  onSelectReleaseId?: (id: string) => void;
}

type FormatFilterKey = 'vinyl' | 'cd' | 'cassette' | 'digital' | 'apparel';

const WAX_PRESETS: Array<{ label: string; colorHex: string; style: 'solid' | 'splatter' }> = [
  { label: 'Pitch Black', colorHex: '#111114', style: 'solid' },
  { label: 'Crimson Splatter', colorHex: '#991b1b', style: 'splatter' },
  { label: 'Bone White', colorHex: '#e5dfd3', style: 'solid' },
  { label: 'Amber Gold', colorHex: '#d97706', style: 'solid' },
  { label: 'Oxblood Red', colorHex: '#7f1d1d', style: 'solid' },
  { label: 'Toxic Neon', colorHex: '#16a34a', style: 'splatter' },
  { label: 'Cobalt Blue', colorHex: '#1d4ed8', style: 'solid' },
  { label: 'Smoked Clear', colorHex: '#71717a', style: 'splatter' },
];

export function resolveWaxStyle(variantName?: string, explicitHex?: string): {
  baseColor: string;
  accentColor: string;
  isSplatter: boolean;
  isLight: boolean;
} {
  const lower = (variantName || '').toLowerCase();
  if (explicitHex) {
    const isLight = ['#e5dfd3', '#f5f5f4', '#fef3c7', '#fde68a'].includes(
      explicitHex.toLowerCase()
    );
    return {
      baseColor: explicitHex,
      accentColor: lower.includes('splatter') ? '#ef4444' : '#ffffff',
      isSplatter: lower.includes('splatter') || lower.includes('swirl'),
      isLight,
    };
  }
  if (lower.includes('crimson') || lower.includes('blood') || lower.includes('red')) {
    return {
      baseColor: lower.includes('splatter') ? '#18181b' : '#7f1d1d',
      accentColor: '#dc2626',
      isSplatter: lower.includes('splatter'),
      isLight: false,
    };
  }
  if (lower.includes('bone') || lower.includes('white') || lower.includes('cream')) {
    return { baseColor: '#e5dfd3', accentColor: '#78716c', isSplatter: lower.includes('splatter'), isLight: true };
  }
  if (lower.includes('gold') || lower.includes('amber') || lower.includes('orange')) {
    return { baseColor: '#b45309', accentColor: '#fbbf24', isSplatter: lower.includes('splatter'), isLight: false };
  }
  if (lower.includes('toxic') || lower.includes('green') || lower.includes('slime')) {
    return { baseColor: '#14532d', accentColor: '#22c55e', isSplatter: true, isLight: false };
  }
  if (lower.includes('blue') || lower.includes('cobalt')) {
    return { baseColor: '#1e3a8a', accentColor: '#60a5fa', isSplatter: lower.includes('splatter'), isLight: false };
  }
  if (lower.includes('clear') || lower.includes('smoke') || lower.includes('silver')) {
    return { baseColor: '#3f3f46', accentColor: '#d4d4d8', isSplatter: true, isLight: false };
  }
  return { baseColor: '#0e0e11', accentColor: '#27272a', isSplatter: false, isLight: false };
}

export function getReleaseMeta(release: any): ReleaseTelemetryMeta {
  const fmtMeta = release?.formats?.meta || {};
  return {
    upc: fmtMeta.upc ?? release?.upc ?? '',
    isrcBatch: fmtMeta.isrcBatch ?? release?.isrcBatch ?? '',
    matrixRunout: fmtMeta.matrixRunout ?? release?.matrixRunout ?? '',
    pressingPlant: fmtMeta.pressingPlant ?? release?.pressingPlant ?? '',
    distributor: fmtMeta.distributor ?? release?.distributor ?? 'Direct / Bandcamp',
    retailPrice:
      typeof fmtMeta.retailPrice === 'number'
        ? fmtMeta.retailPrice
        : typeof release?.retailPrice === 'number'
        ? release.retailPrice
        : undefined,
    wholesalePrice:
      typeof fmtMeta.wholesalePrice === 'number'
        ? fmtMeta.wholesalePrice
        : typeof release?.wholesalePrice === 'number'
        ? release.wholesalePrice
        : undefined,
    pressingRunTotal:
      typeof fmtMeta.pressingRunTotal === 'number'
        ? fmtMeta.pressingRunTotal
        : typeof release?.pressingRunTotal === 'number'
        ? release.pressingRunTotal
        : undefined,
    unitsSold:
      typeof fmtMeta.unitsSold === 'number'
        ? fmtMeta.unitsSold
        : typeof release?.unitsSold === 'number'
        ? release.unitsSold
        : 0,
    promoUnits:
      typeof fmtMeta.promoUnits === 'number'
        ? fmtMeta.promoUnits
        : typeof release?.promoUnits === 'number'
        ? release.promoUnits
        : 0,
  };
}

export function getVinylVariants(release: any): VinylVariantSpec[] {
  const raw = release?.formats?.vinyl?.variants;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((v: any, idx: number) => ({
      id: v.id || `v-${idx}`,
      name: v.name || 'Standard Black Wax',
      colorHex: v.colorHex,
      pressingLabel: v.pressingLabel || (idx === 0 ? '1st Pressing' : `Pressing #${idx + 1}`),
      qty: Math.max(0, Number(v.qty ?? 0)),
    }));
  }
  const qty = Math.max(0, Number(release?.formats?.vinyl?.warehouse_qty ?? release?.formats?.vinyl?.stock ?? 0));
  return [
    {
      id: 'v-default',
      name: 'Pitch Black Wax',
      colorHex: '#111114',
      pressingLabel: '1st Pressing',
      qty,
    },
  ];
}

function isPlayableAudioUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.startsWith('data:image/')) return false;
  if (trimmed.startsWith('data:audio/') || trimmed.startsWith('blob:')) return true;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  return (
    /\.(mp3|wav|ogg|m4a|flac|aac|opus)(\?.*)?$/i.test(trimmed) ||
    trimmed.includes('/audio') ||
    trimmed.includes('audio_vault') ||
    trimmed.includes('audio-masters')
  );
}

function resolveReleaseAudioSource(release: any): { url: string | null; trackLabel: string } {
  if (!release) return { url: null, trackLabel: '' };
  const directCandidates: Array<{ url: unknown; label: string }> = [
    { url: release.audio_vault_path, label: release.title || 'Master Preview' },
    { url: release.preview_url, label: release.title || 'Master Preview' },
    { url: release.stream_url, label: release.title || 'Master Preview' },
    { url: release.audio_url, label: release.title || 'Master Preview' },
    { url: release.sample_url, label: release.title || 'Master Preview' },
    { url: release?.formats?.digital?.audio_url, label: release.title || 'Digital Master' },
    { url: release?.formats?.meta?.previewUrl, label: release.title || 'Master Preview' },
  ];
  for (const cand of directCandidates) {
    if (isPlayableAudioUrl(cand.url)) {
      return { url: cand.url.trim(), trackLabel: cand.label };
    }
  }
  if (Array.isArray(release.tracks)) {
    for (const track of release.tracks) {
      const candidateUrl = track?.audio_url || track?.preview_url || track?.stream_url || track?.url;
      if (isPlayableAudioUrl(candidateUrl)) {
        return {
          url: candidateUrl.trim(),
          trackLabel: track?.title || track?.name || release.title || 'Track Preview',
        };
      }
    }
  }
  if (Array.isArray(release.digital)) {
    for (const item of release.digital) {
      const candidateUrl = item?.audio_url || item?.file_url || item?.url;
      if (isPlayableAudioUrl(candidateUrl)) {
        return {
          url: candidateUrl.trim(),
          trackLabel: item?.title || item?.name || release.title || 'Digital Master',
        };
      }
    }
  }
  return { url: null, trackLabel: '' };
}

export const VinylCrateCarousel: React.FC<VinylCrateCarouselProps> = ({
  entries,
  labelName = '',
  labelLogoUrl = '',
  viewMode,
  catalogApparel,
  storefrontSyncRecord,
  transactions = [],
  onUpdateRelease,
  onToggleStorefrontVisibility,
  onOpenFullEditor,
  selectedReleaseId: controlledReleaseId,
  onSelectReleaseId,
}) => {
  const localePrefs = useLocalePreferences();
  const formatMoney = (val: number) => formatCurrency(val, localePrefs.currency);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [internalSelectedId, setInternalSelectedId] = useState<string>(
    entries[0]?.release?.id || ''
  );
  const activeReleaseId =
    controlledReleaseId && entries.some((e) => e.release?.id === controlledReleaseId)
      ? controlledReleaseId
      : entries.some((e) => e.release?.id === internalSelectedId)
      ? internalSelectedId
      : entries[0]?.release?.id || '';

  const activeIndex = Math.max(
    0,
    entries.findIndex((e) => e.release?.id === activeReleaseId)
  );
  const activeEntry = entries[activeIndex] || entries[0];

  const [activeFormat, setActiveFormat] = useState<FormatFilterKey>('vinyl');
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);

  // Interactive Turntable Spin & Audio Preview state
  const [isSpinning, setIsSpinning] = useState(false);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioPlaybackError, setAudioPlaybackError] = useState(false);

  const activeAudioSource = useMemo(
    () => resolveReleaseAudioSource(activeEntry?.release),
    [activeEntry?.release]
  );

  // Full Command: Add pressing variant inline drawer
  const [isAddingVariant, setIsAddingVariant] = useState(false);
  const [newVariantName, setNewVariantName] = useState('Crimson Splatter');
  const [newVariantHex, setNewVariantHex] = useState('#991b1b');
  const [newVariantPressing, setNewVariantPressing] = useState('2nd Pressing');
  const [newVariantQty, setNewVariantQty] = useState(100);

  // Full Command: Metadata inline state synced to active release
  const [metaUpc, setMetaUpc] = useState('');
  const [metaIsrc, setMetaIsrc] = useState('');
  const [metaMatrix, setMetaMatrix] = useState('');
  const [metaPlant, setMetaPlant] = useState('');
  const [metaDistro, setMetaDistro] = useState('Direct / Bandcamp');

  // Edit Release & Inventory Modal state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCatalogId, setEditCatalogId] = useState('');
  const [editType, setEditType] = useState('Album');
  const [editDate, setEditDate] = useState('');
  const [editVinylQty, setEditVinylQty] = useState(0);
  const [editCdQty, setEditCdQty] = useState(0);
  const [editCassetteQty, setEditCassetteQty] = useState(0);
  const [editPressingRunTotal, setEditPressingRunTotal] = useState(0);
  const [editRetailPrice, setEditRetailPrice] = useState(28);
  const [editWholesalePrice, setEditWholesalePrice] = useState(16);
  const [editUnitsSold, setEditUnitsSold] = useState(0);
  const [isSavingModal, setIsSavingModal] = useState(false);

  const selectRelease = (id: string) => {
    setInternalSelectedId(id);
    onSelectReleaseId?.(id);
  };

  // Sync active format & variant & Full Command inputs whenever active release changes
  useEffect(() => {
    if (!activeEntry) return;
    const rel = activeEntry.release;
    const variants = getVinylVariants(rel);
    const vQty = variants.reduce((sum, v) => sum + v.qty, 0);
    const cdQty = Number(rel?.formats?.cd?.warehouse_qty ?? rel?.formats?.cd?.stock ?? 0);
    const tapeQty = Number(rel?.formats?.cassette?.warehouse_qty ?? rel?.formats?.cassette?.stock ?? 0);

    if (vQty > 0) setActiveFormat('vinyl');
    else if (cdQty > 0) setActiveFormat('cd');
    else if (tapeQty > 0) setActiveFormat('cassette');
    else setActiveFormat('digital');

    setSelectedVariantId(variants[0]?.id || null);

    const meta = getReleaseMeta(rel);
    setMetaUpc(meta.upc || '');
    setMetaIsrc(meta.isrcBatch || '');
    setMetaMatrix(meta.matrixRunout || '');
    setMetaPlant(meta.pressingPlant || '');
    setMetaDistro(meta.distributor || 'Direct / Bandcamp');
    setIsAddingVariant(false);

    // Stop any running audio & reset turntable on release change
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsSpinning(false);
    setIsAudioPlaying(false);
    setAudioProgress(0);
    setAudioDuration(0);
    setAudioPlaybackError(false);
  }, [activeEntry?.release?.id]);

  const toggleTurntable = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const audioEl = audioRef.current;
    if (activeAudioSource.url && audioEl) {
      if (isAudioPlaying) {
        audioEl.pause();
        setIsAudioPlaying(false);
        setIsSpinning(false);
      } else {
        setAudioPlaybackError(false);
        setIsSpinning(true);
        audioEl
          .play()
          .then(() => {
            setIsAudioPlaying(true);
          })
          .catch(() => {
            // Keep wax spinning visually even if audio codec/CORS blocks playback
            setIsAudioPlaying(false);
            setAudioPlaybackError(true);
          });
      }
      return;
    }
    setIsSpinning((prev) => !prev);
  };

  const formatAudioTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec <= 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const scrollToIndex = (idx: number) => {
    const clamped = Math.max(0, Math.min(entries.length - 1, idx));
    const targetEntry = entries[clamped];
    if (!targetEntry) return;
    selectRelease(targetEntry.release.id);
    const slideEl = slideRefs.current[clamped];
    if (slideEl) {
      slideEl.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  };

  const handleTrackScroll = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const container = trackRef.current;
      if (!container) return;
      const center = container.scrollLeft + container.clientWidth / 2;
      let closestIdx = 0;
      let minDist = Infinity;
      slideRefs.current.forEach((slide, idx) => {
        if (!slide) return;
        const slideCenter = slide.offsetLeft + slide.offsetWidth / 2;
        const dist = Math.abs(slideCenter - center);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = idx;
        }
      });
      const candidate = entries[closestIdx];
      if (candidate?.release?.id && candidate.release.id !== activeReleaseId) {
        selectRelease(candidate.release.id);
      }
    });
  };

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  const activeTelemetry = useMemo(() => {
    if (!activeEntry) return null;
    const rel = activeEntry.release;
    const variants = getVinylVariants(rel);
    const vinylQty = variants.reduce((sum, v) => sum + v.qty, 0);
    const cdQty = Math.max(0, Number(rel?.formats?.cd?.warehouse_qty ?? rel?.formats?.cd?.stock ?? 0));
    const cassetteQty = Math.max(0, Number(rel?.formats?.cassette?.warehouse_qty ?? rel?.formats?.cassette?.stock ?? 0));
    const totalPhysicalStock = vinylQty + cdQty + cassetteQty;
    const bandApparel = catalogApparel[activeEntry.bandId] || [];
    const apparelStock = bandApparel.reduce(
      (sum, item) => sum + Math.max(0, Number(item?.warehouse_qty ?? 0)),
      0
    );

    const meta = getReleaseMeta(rel);
    const unitsSold = Math.max(0, Number(meta.unitsSold ?? 0));

    const defaultRetail =
      activeFormat === 'cd'
        ? 14
        : activeFormat === 'cassette'
        ? 10
        : activeFormat === 'digital'
        ? 10
        : vinylQty > 0
        ? 28
        : 15;
    const retailPrice =
      typeof meta.retailPrice === 'number' ? meta.retailPrice : defaultRetail;
    const wholesalePrice =
      typeof meta.wholesalePrice === 'number'
        ? meta.wholesalePrice
        : Number((retailPrice * 0.58).toFixed(2));

    // Match any logged financial ledger transactions for this band & release title
    const matchingTxnGross = transactions
      .filter(
        (t) =>
          t.bandId === activeEntry.bandId &&
          (t.source || '').toLowerCase().includes((rel.title || '').toLowerCase())
      )
      .reduce((acc, t) => acc + (Number(t.gross) || 0), 0);

    const grossRevenue = Number((unitsSold * retailPrice + matchingTxnGross).toFixed(2));

    const selectedStock =
      activeFormat === 'vinyl'
        ? vinylQty
        : activeFormat === 'cd'
        ? cdQty
        : activeFormat === 'cassette'
        ? cassetteQty
        : activeFormat === 'apparel'
        ? apparelStock
        : totalPhysicalStock;

    const pressingRunTotal = Math.max(
      meta.pressingRunTotal || 0,
      totalPhysicalStock + unitsSold
    );

    const remainingPct =
      pressingRunTotal > 0
        ? Math.min(100, Math.max(0, Math.round((totalPhysicalStock / pressingRunTotal) * 100)))
        : 0;
    const isLowStock =
      pressingRunTotal > 0 &&
      totalPhysicalStock > 0 &&
      totalPhysicalStock / pressingRunTotal < 0.15;
    const isSoldOut =
      activeFormat !== 'digital' &&
      pressingRunTotal > 0 &&
      totalPhysicalStock === 0;

    const activeVariant =
      variants.find((v) => v.id === selectedVariantId) || variants[0];

    const isStorefrontLive =
      rel.status === 'archived'
        ? false
        : storefrontSyncRecord[rel.id] ?? true;

    return {
      variants,
      activeVariant,
      vinylQty,
      cdQty,
      cassetteQty,
      totalPhysicalStock,
      bandApparel,
      apparelStock,
      selectedStock,
      pressingRunTotal,
      remainingPct,
      isLowStock,
      isSoldOut,
      retailPrice,
      wholesalePrice,
      unitsSold,
      grossRevenue,
      meta,
      isStorefrontLive,
    };
  }, [activeEntry, activeFormat, selectedVariantId, catalogApparel, transactions, storefrontSyncRecord]);

  if (entries.length === 0 || !activeEntry || !activeTelemetry) return null;

  const openEditModal = () => {
    const rel = activeEntry.release;
    const meta = activeTelemetry.meta;
    setEditTitle(rel.title || '');
    setEditCatalogId(rel.catalogId || rel.catalog_id || '');
    setEditType(rel.type || 'Album');
    setEditDate(rel.releaseDate || rel.release_date || '');
    setEditVinylQty(activeTelemetry.vinylQty);
    setEditCdQty(activeTelemetry.cdQty);
    setEditCassetteQty(activeTelemetry.cassetteQty);
    setEditPressingRunTotal(activeTelemetry.pressingRunTotal);
    setEditRetailPrice(activeTelemetry.retailPrice);
    setEditWholesalePrice(activeTelemetry.wholesalePrice);
    setEditUnitsSold(activeTelemetry.unitsSold);
    setIsEditModalOpen(true);
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingModal) return;
    setIsSavingModal(true);
    const rel = activeEntry.release;
    const existingVariants = getVinylVariants(rel);
    const prevVinylTotal = existingVariants.reduce((s, v) => s + v.qty, 0);
    const updatedVariants = [...existingVariants];
    if (updatedVariants.length > 0) {
      const diff = Number(editVinylQty) - prevVinylTotal;
      updatedVariants[0] = {
        ...updatedVariants[0],
        qty: Math.max(0, updatedVariants[0].qty + diff),
      };
    }

    const updatedRelease = {
      ...rel,
      title: editTitle.trim() || rel.title,
      catalogId: editCatalogId.trim() || rel.catalogId,
      catalog_id: editCatalogId.trim() || rel.catalog_id,
      type: editType,
      releaseDate: editDate,
      release_date: editDate,
      retailPrice: Number(editRetailPrice) || 0,
      wholesalePrice: Number(editWholesalePrice) || 0,
      pressingRunTotal: Number(editPressingRunTotal) || 0,
      unitsSold: Number(editUnitsSold) || 0,
      formats: {
        ...(rel.formats || {}),
        vinyl: {
          ...(rel.formats?.vinyl || {}),
          warehouse_qty: Math.max(0, Number(editVinylQty) || 0),
          variants: updatedVariants,
        },
        cd: {
          ...(rel.formats?.cd || {}),
          warehouse_qty: Math.max(0, Number(editCdQty) || 0),
        },
        cassette: {
          ...(rel.formats?.cassette || {}),
          warehouse_qty: Math.max(0, Number(editCassetteQty) || 0),
        },
        meta: {
          ...(rel.formats?.meta || {}),
          retailPrice: Math.max(0, Number(editRetailPrice) || 0),
          wholesalePrice: Math.max(0, Number(editWholesalePrice) || 0),
          pressingRunTotal: Math.max(0, Number(editPressingRunTotal) || 0),
          unitsSold: Math.max(0, Number(editUnitsSold) || 0),
        },
      },
    };

    await onUpdateRelease(
      activeEntry.bandId,
      updatedRelease,
      `Saved changes to "${updatedRelease.title}"`
    );
    setIsSavingModal(false);
    setIsEditModalOpen(false);
  };

  const handleQuickStockDelta = async (delta: number, isPromo = false) => {
    const rel = activeEntry.release;
    const fmtKey: 'vinyl' | 'cd' | 'cassette' =
      activeFormat === 'cd' || activeFormat === 'cassette' ? activeFormat : 'vinyl';

    const variants = getVinylVariants(rel);
    const curVinyl = activeTelemetry.vinylQty;
    const curCd = activeTelemetry.cdQty;
    const curTape = activeTelemetry.cassetteQty;

    let nextVinyl = curVinyl;
    let nextCd = curCd;
    let nextTape = curTape;
    let nextVariants = [...variants];

    if (fmtKey === 'vinyl') {
      nextVinyl = Math.max(0, curVinyl + delta);
      const targetIdx = Math.max(
        0,
        nextVariants.findIndex((v) => v.id === activeTelemetry.activeVariant?.id)
      );
      if (nextVariants[targetIdx]) {
        nextVariants[targetIdx] = {
          ...nextVariants[targetIdx],
          qty: Math.max(0, nextVariants[targetIdx].qty + delta),
        };
      }
    } else if (fmtKey === 'cd') {
      nextCd = Math.max(0, curCd + delta);
    } else {
      nextTape = Math.max(0, curTape + delta);
    }

    const prevMeta = getReleaseMeta(rel);
    const nextPressingRun =
      delta > 0
        ? Math.max(activeTelemetry.pressingRunTotal, nextVinyl + nextCd + nextTape + activeTelemetry.unitsSold)
        : activeTelemetry.pressingRunTotal;
    const nextPromoUnits = isPromo
      ? (prevMeta.promoUnits || 0) + Math.abs(delta)
      : prevMeta.promoUnits || 0;

    const updatedRelease = {
      ...rel,
      pressingRunTotal: nextPressingRun,
      formats: {
        ...(rel.formats || {}),
        vinyl: {
          ...(rel.formats?.vinyl || {}),
          warehouse_qty: nextVinyl,
          variants: nextVariants,
        },
        cd: {
          ...(rel.formats?.cd || {}),
          warehouse_qty: nextCd,
        },
        cassette: {
          ...(rel.formats?.cassette || {}),
          warehouse_qty: nextTape,
        },
        meta: {
          ...(rel.formats?.meta || {}),
          pressingRunTotal: nextPressingRun,
          promoUnits: nextPromoUnits,
        },
      },
    };

    const label = isPromo
      ? `Logged -1 promo copy (${fmtKey.toUpperCase()}) for ${rel.title}`
      : `Adjusted ${fmtKey.toUpperCase()} stock by ${delta > 0 ? `+${delta}` : delta} units`;
    await onUpdateRelease(activeEntry.bandId, updatedRelease, label);
  };

  const handleAddPressingVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVariantName.trim() || newVariantQty < 1) return;
    const rel = activeEntry.release;
    const existing = getVinylVariants(rel);
    const newVar: VinylVariantSpec = {
      id: `var_${Date.now()}`,
      name: newVariantName.trim(),
      colorHex: newVariantHex,
      pressingLabel: newVariantPressing.trim() || 'Re-Press',
      qty: Number(newVariantQty) || 0,
    };
    const nextVariants = [...existing, newVar];
    const nextVinylQty = nextVariants.reduce((sum, v) => sum + v.qty, 0);
    const nextRunTotal = Math.max(
      activeTelemetry.pressingRunTotal + newVar.qty,
      nextVinylQty + activeTelemetry.cdQty + activeTelemetry.cassetteQty + activeTelemetry.unitsSold
    );

    const updatedRelease = {
      ...rel,
      pressingRunTotal: nextRunTotal,
      formats: {
        ...(rel.formats || {}),
        vinyl: {
          ...(rel.formats?.vinyl || {}),
          warehouse_qty: nextVinylQty,
          variants: nextVariants,
        },
        meta: {
          ...(rel.formats?.meta || {}),
          pressingRunTotal: nextRunTotal,
        },
      },
    };

    await onUpdateRelease(
      activeEntry.bandId,
      updatedRelease,
      `Logged ${newVar.pressingLabel}: ${newVar.name} (+${newVar.qty} LP)`
    );
    setSelectedVariantId(newVar.id);
    setIsAddingVariant(false);
  };

  const handleSavePressingMetadata = async () => {
    const rel = activeEntry.release;
    const updatedRelease = {
      ...rel,
      upc: metaUpc.trim(),
      isrcBatch: metaIsrc.trim(),
      matrixRunout: metaMatrix.trim(),
      pressingPlant: metaPlant.trim(),
      distributor: metaDistro,
      formats: {
        ...(rel.formats || {}),
        meta: {
          ...(rel.formats?.meta || {}),
          upc: metaUpc.trim(),
          isrcBatch: metaIsrc.trim(),
          matrixRunout: metaMatrix.trim(),
          pressingPlant: metaPlant.trim(),
          distributor: metaDistro,
        },
      },
    };
    await onUpdateRelease(
      activeEntry.bandId,
      updatedRelease,
      `Saved UPC / ISRC & matrix runout metadata for "${rel.title}"`
    );
  };

  const formatChips: Array<{
    key: FormatFilterKey;
    label: string;
    count?: number;
    available: boolean;
  }> = [
    {
      key: 'vinyl',
      label: '12" LP',
      count: activeTelemetry.vinylQty,
      available: activeTelemetry.vinylQty > 0 || activeTelemetry.variants.some((v) => v.qty > 0),
    },
    {
      key: 'cd',
      label: 'CD',
      count: activeTelemetry.cdQty,
      available: activeTelemetry.cdQty > 0,
    },
    {
      key: 'cassette',
      label: 'CASSETTE',
      count: activeTelemetry.cassetteQty,
      available: activeTelemetry.cassetteQty > 0,
    },
    {
      key: 'digital',
      label: 'DIGITAL',
      count: Array.isArray(activeEntry.release?.digital) ? activeEntry.release.digital.length : 0,
      available: true,
    },
    {
      key: 'apparel',
      label: 'APPAREL',
      count: activeTelemetry.apparelStock,
      available: activeTelemetry.bandApparel.length > 0,
    },
  ];

  const visibleChips = formatChips.filter((c) => c.available);

  return (
    <div className="space-y-4 w-full">
      {/* CAROUSEL HEADER & CHEVRON NAVIGATION */}
      <div className="bg-[#000000] border border-[#1A1A1A] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-mono font-black text-[#FF9900] uppercase tracking-widest">
              Vinyl Crate Carousel
            </h2>
            <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
              Swipe or select a pressing to inspect stock, pricing &amp; runout data
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-mono font-black text-zinc-300 tabular-nums whitespace-nowrap px-2 py-1 rounded bg-zinc-950 border border-zinc-800">
              {activeIndex + 1} / {entries.length}
            </span>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex - 1)}
              disabled={activeIndex <= 0}
              aria-label="Previous release"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-zinc-950 border border-zinc-800 hover:border-[#FF9900] text-zinc-300 hover:text-[#FF9900] disabled:opacity-35 disabled:hover:border-zinc-800 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex + 1)}
              disabled={activeIndex >= entries.length - 1}
              aria-label="Next release"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-zinc-950 border border-zinc-800 hover:border-[#FF9900] text-zinc-300 hover:text-[#FF9900] disabled:opacity-35 disabled:hover:border-zinc-800 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* HORIZONTAL SNAP VINYL SLEEVE CAROUSEL */}
        <div
          ref={trackRef}
          onScroll={handleTrackScroll}
          className="flex items-stretch gap-4 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-2 px-1 sm:px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {entries.map((entry, idx) => {
            const isActive = entry.release?.id === activeEntry.release?.id;
            const variants = getVinylVariants(entry.release);
            const activeVar =
              isActive && activeTelemetry.activeVariant
                ? activeTelemetry.activeVariant
                : variants[0];
            const wax = resolveWaxStyle(activeVar?.name, activeVar?.colorHex);
            const isSubImprint =
              Boolean(entry.imprint) &&
              (!labelName || entry.imprint!.toLowerCase() !== labelName.toLowerCase());
            const releaseYear = String(
              entry.release?.releaseDate || entry.release?.release_date || ''
            ).slice(0, 4);

            const isSlideSpinning = isActive && (isSpinning || isAudioPlaying);
            const slideAudio = isActive ? activeAudioSource : resolveReleaseAudioSource(entry.release);

            return (
              <div
                key={`vinyl-slide-${entry.release?.id || idx}`}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                role="button"
                tabIndex={0}
                onClick={() => scrollToIndex(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    scrollToIndex(idx);
                  }
                }}
                className={`snap-center shrink-0 w-[280px] sm:w-[330px] rounded-xl p-3.5 text-left transition-all duration-200 cursor-pointer border bg-[#050506] flex flex-col justify-between gap-3 outline-none focus-visible:ring-2 focus-visible:ring-[#FF9900] ${
                  isActive
                    ? isSlideSpinning
                      ? 'border-[#FF9900] shadow-[0_0_32px_rgba(255,153,0,0.32)]'
                      : 'border-[#FF9900] shadow-[0_0_26px_rgba(255,153,0,0.2)]'
                    : 'border-zinc-800/90 opacity-75 hover:opacity-100 hover:border-zinc-700'
                }`}
              >
                {/* LP JACKET + PEEKING VINYL DISC STAGE */}
                <div className="relative flex items-center py-1 pl-1 pr-2">
                  {/* PEEKING GROOVED VINYL DISC (BEHIND / RIGHT OF SLEEVE) */}
                  <div
                    aria-hidden="true"
                    className={`w-36 h-36 sm:w-40 sm:h-40 rounded-full shrink-0 ml-[92px] sm:ml-[108px] relative flex items-center justify-center shadow-2xl border transition-all duration-300 ${
                      isSlideSpinning
                        ? 'translate-x-4 border-[#FF9900]/80 shadow-[0_0_24px_rgba(255,153,0,0.35)] motion-safe:animate-[spin_1.8s_linear_infinite]'
                        : isActive
                        ? 'translate-x-2 border-zinc-600/80 motion-safe:animate-[spin_18s_linear_infinite]'
                        : 'border-zinc-700/70'
                    }`}
                    style={{
                      background: wax.isSplatter
                        ? `radial-gradient(circle at 28% 30%, ${wax.accentColor}66 0%, transparent 22%), radial-gradient(circle at 72% 68%, ${wax.accentColor}55 0%, transparent 18%), radial-gradient(circle at 65% 25%, ${wax.accentColor}44 0%, transparent 15%), repeating-radial-gradient(circle at center, ${wax.baseColor} 0px, ${wax.baseColor} 2px, rgba(255,255,255,0.065) 2.5px, ${wax.baseColor} 4px)`
                        : `repeating-radial-gradient(circle at center, ${wax.baseColor} 0px, ${wax.baseColor} 2px, rgba(255,255,255,0.065) 2.5px, ${wax.baseColor} 4.5px)`,
                    }}
                  >
                    {/* Specular vinyl sheen */}
                    <div
                      className="absolute inset-0 rounded-full pointer-events-none opacity-35"
                      style={{
                        background:
                          'conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.22) 35deg, transparent 70deg, transparent 180deg, rgba(255,255,255,0.16) 215deg, transparent 255deg)',
                      }}
                    />
                    {/* Center Label Emblem */}
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#FF9900] to-amber-700 border-2 border-black/80 flex flex-col items-center justify-center relative shadow-inner overflow-hidden">
                      {labelLogoUrl ? (
                        <img
                          src={labelLogoUrl}
                          alt={labelName || 'Label Emblem'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover opacity-85"
                        />
                      ) : (
                        <span className="text-[6.5px] font-mono font-black text-black uppercase tracking-tight leading-none">
                          {entry.catalogNumber.slice(0, 8)}
                        </span>
                      )}
                      <div className="w-2.5 h-2.5 rounded-full bg-black border border-zinc-700 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* SQUARE LP SLEEVE ON LEFT */}
                  <div className="absolute left-1 top-1/2 -translate-y-1/2 w-40 h-40 sm:w-44 sm:h-44 rounded-lg overflow-hidden bg-zinc-950 border border-zinc-700 shadow-[10px_0_24px_rgba(0,0,0,0.92)] z-10">
                    {entry.cover ? (
                      <img
                        src={entry.cover}
                        alt={entry.release?.title || 'Release Cover'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-zinc-900 via-black to-zinc-950 flex flex-col items-center justify-center p-3 text-center">
                        <Disc className="w-10 h-10 text-[#FF9900]/80 mb-1.5" />
                        <span className="text-[9px] font-mono font-bold text-zinc-400 uppercase line-clamp-2">
                          {entry.release?.title}
                        </span>
                      </div>
                    )}

                    {/* Top Catalog Number & Sub-imprint Badges */}
                    <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1 pointer-events-none">
                      <span className="px-1.5 py-0.5 rounded bg-black/90 border border-zinc-700 text-[9px] font-mono font-black text-[#FF9900] uppercase tracking-wider tabular-nums whitespace-nowrap">
                        {entry.catalogNumber}
                      </span>
                      {isSubImprint && (
                        <span className="px-1.5 py-0.5 rounded bg-black/85 border border-amber-500/40 text-[8.5px] font-mono font-bold text-amber-300 uppercase truncate max-w-[92px] whitespace-nowrap">
                          {entry.imprint}
                        </span>
                      )}
                    </div>

                    {/* Interactive Turntable Play / Spin Button on Active Sleeve */}
                    {isActive && (
                      <button
                        type="button"
                        onClick={toggleTurntable}
                        title={
                          slideAudio.url
                            ? isAudioPlaying
                              ? 'Pause master audio preview'
                              : 'Play master audio & spin wax'
                            : isSpinning
                            ? 'Stop turntable spin'
                            : 'Spin wax at 33⅓ RPM'
                        }
                        aria-label={isSlideSpinning ? 'Pause turntable' : 'Spin turntable'}
                        className={`absolute right-2 bottom-12 z-20 w-9 h-9 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
                          isSlideSpinning
                            ? 'bg-[#FF9900] text-black border-amber-200 shadow-[0_0_18px_rgba(255,153,0,0.85)]'
                            : 'bg-black/85 text-[#FF9900] border-[#FF9900]/70 hover:bg-[#FF9900] hover:text-black shadow-[0_0_14px_rgba(0,0,0,0.85)]'
                        }`}
                      >
                        {isSlideSpinning ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>
                    )}

                    {/* Sleeve Bottom Scrim with Title & Year */}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent p-2.5 pt-6 pointer-events-none">
                      <div className="text-xs font-mono font-black text-white uppercase leading-tight line-clamp-1 pr-8">
                        {entry.release?.title || 'Untitled Release'}
                      </div>
                      <div className="text-[9.5px] font-mono text-zinc-300 flex items-center justify-between gap-1 mt-0.5">
                        <span className="truncate">{entry.bandName}</span>
                        {releaseYear && (
                          <span className="tabular-nums text-[#FF9900] font-bold shrink-0">
                            {releaseYear}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Active Audio Progress Bar along Sleeve Bottom */}
                    {isActive && isAudioPlaying && audioDuration > 0 && (
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-900/90 z-20">
                        <div
                          className="h-full bg-[#FF9900] shadow-[0_0_8px_rgba(255,153,0,0.9)] transition-all duration-150"
                          style={{
                            width: `${Math.min(100, (audioProgress / audioDuration) * 100)}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* SLIDE FOOTER: WAX VARIANT & STOCK LINE */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-900 font-mono text-[10px]">
                  <span className="text-zinc-400 truncate flex items-center gap-1.5">
                    {isSlideSpinning && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FF9900] animate-pulse shrink-0" />
                    )}
                    <span className="truncate">{activeVar?.name || 'Pitch Black'}</span>
                  </span>
                  <span className="text-[#FF9900] font-bold tabular-nums whitespace-nowrap shrink-0">
                    {formatCatalogNumber(
                      entry.release?.catalogId || entry.release?.catalog_id,
                      entry.imprint,
                      labelName,
                      idx + 1
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* HIDDEN HTML5 AUDIO ENGINE FOR MASTER PREVIEW */}
        {activeAudioSource.url && (
          <audio
            ref={audioRef}
            src={activeAudioSource.url}
            preload="metadata"
            onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
            onTimeUpdate={(e) => setAudioProgress(e.currentTarget.currentTime || 0)}
            onEnded={() => {
              setIsAudioPlaying(false);
              setIsSpinning(false);
              setAudioProgress(0);
            }}
            onError={() => {
              setIsAudioPlaying(false);
              setAudioPlaybackError(true);
            }}
          />
        )}

        {/* TACTILE WAX-COLOR VARIANT SWATCHES & TURNTABLE DECK STRIP */}
        <div className="bg-zinc-950/90 border border-zinc-800/90 rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Tactile Wax Disc Swatches */}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-mono font-black text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                <Disc className="w-3 h-3 text-[#FF9900]" /> Wax Pressing Variants
              </span>
              <span className="text-[9.5px] font-mono text-[#FF9900] font-bold tabular-nums">
                {activeTelemetry.activeVariant?.name || 'Pitch Black'} ·{' '}
                {(activeTelemetry.activeVariant?.qty ?? 0).toLocaleString()} in stock
              </span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {activeTelemetry.variants.map((variant) => {
                const vWax = resolveWaxStyle(variant.name, variant.colorHex);
                const isSelectedVar = activeTelemetry.activeVariant?.id === variant.id;
                return (
                  <button
                    key={`wax-swatch-${variant.id}`}
                    type="button"
                    onClick={() => {
                      setSelectedVariantId(variant.id);
                      setActiveFormat('vinyl');
                    }}
                    className={`shrink-0 flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border transition-all cursor-pointer font-mono text-[10px] ${
                      isSelectedVar
                        ? 'bg-[#FF9900]/15 border-[#FF9900] text-white shadow-[0_0_14px_rgba(255,153,0,0.22)]'
                        : 'bg-black/80 border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-5 h-5 rounded-full shrink-0 border flex items-center justify-center relative ${
                        isSelectedVar ? 'border-[#FF9900]' : 'border-zinc-700'
                      }`}
                      style={{
                        background: vWax.isSplatter
                          ? `radial-gradient(circle at 30% 30%, ${vWax.accentColor} 0%, transparent 32%), radial-gradient(circle at 72% 70%, ${vWax.accentColor} 0%, transparent 28%), ${vWax.baseColor}`
                          : vWax.baseColor,
                      }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FF9900] border border-black" />
                    </span>
                    <span className="font-bold whitespace-nowrap max-w-[110px] truncate">
                      {variant.name}
                    </span>
                    <span
                      className={`tabular-nums text-[9.5px] font-black ${
                        variant.qty === 0
                          ? 'text-rose-400'
                          : isSelectedVar
                          ? 'text-[#FF9900]'
                          : 'text-zinc-500'
                      }`}
                    >
                      {variant.qty}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Turntable Audio Deck Trigger */}
          <div className="shrink-0 flex items-center gap-2.5 border-t md:border-t-0 md:border-l border-zinc-800/80 pt-2.5 md:pt-0 md:pl-3">
            <button
              type="button"
              onClick={toggleTurntable}
              className={`px-3 py-2 rounded-lg border font-mono text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                isSpinning || isAudioPlaying
                  ? 'bg-[#FF9900] text-black border-[#FF9900] shadow-[0_0_16px_rgba(255,153,0,0.4)]'
                  : 'bg-black text-[#FF9900] border-[#FF9900]/50 hover:bg-[#FF9900]/15'
              }`}
            >
              {isSpinning || isAudioPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span>{isAudioPlaying ? 'Pause Master' : 'Stop Spin'}</span>
                </>
              ) : (
                <>
                  {activeAudioSource.url ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <Music className="w-3.5 h-3.5" />
                  )}
                  <span>{activeAudioSource.url ? 'Preview Audio' : 'Spin 33⅓ RPM'}</span>
                </>
              )}
            </button>
            <div className="min-w-0 font-mono">
              <div className="text-[9.5px] font-bold text-zinc-300 uppercase truncate max-w-[140px]">
                {activeAudioSource.url
                  ? audioPlaybackError
                    ? 'Wax Spin Mode'
                    : activeAudioSource.trackLabel
                  : isSpinning
                  ? '33⅓ RPM Deck Active'
                  : 'Turntable Ready'}
              </div>
              <div className="text-[9.5px] text-zinc-500 tabular-nums">
                {activeAudioSource.url && audioDuration > 0
                  ? `${formatAudioTime(audioProgress)} / ${formatAudioTime(audioDuration)}`
                  : activeAudioSource.url
                  ? 'Audio Master Linked'
                  : 'Visual Wax Preview'}
              </div>
            </div>
          </div>
        </div>

        {/* PAGINATION DOTS + FORMAT CHIPS */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-zinc-900">
          <div className="flex items-center gap-1.5 overflow-x-auto py-1">
            {entries.map((entry, idx) => {
              const isDotActive = idx === activeIndex;
              return (
                <button
                  key={`dot-${entry.release?.id || idx}`}
                  type="button"
                  onClick={() => scrollToIndex(idx)}
                  aria-label={`Select release ${idx + 1}`}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    isDotActive
                      ? 'w-6 bg-[#FF9900]'
                      : 'w-2 bg-zinc-700 hover:bg-zinc-500'
                  }`}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {visibleChips.map((chip) => {
              const isChipActive = activeFormat === chip.key;
              return (
                <button
                  key={`fmt-chip-${chip.key}`}
                  type="button"
                  onClick={() => setActiveFormat(chip.key)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                    isChipActive
                      ? 'bg-[#FF9900] text-black border-[#FF9900]'
                      : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:border-[#FF9900]/60 hover:text-white'
                  }`}
                >
                  <span>{chip.label}</span>
                  {typeof chip.count === 'number' && (
                    <span
                      className={`tabular-nums text-[9.5px] ${
                        isChipActive ? 'text-black/80 font-black' : 'text-zinc-500'
                      }`}
                    >
                      ({chip.count})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* SELECTED RELEASE TELEMETRY PANEL */}
      <div className="bg-[#000000] border border-[#1A1A1A] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-900 pb-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm sm:text-base font-mono font-black text-white uppercase truncate">
                {activeEntry.release?.title}
              </span>
              <span className="text-[10px] font-mono font-black text-[#FF9900] bg-zinc-950 border border-zinc-800 px-2 py-0.5 rounded tabular-nums whitespace-nowrap">
                {activeEntry.catalogNumber}
              </span>
              {activeTelemetry.isLowStock && (
                <span className="text-[10px] font-mono font-black text-rose-300 bg-rose-950/60 border border-rose-500/40 px-2 py-0.5 rounded uppercase whitespace-nowrap">
                  Low Stock Alert
                </span>
              )}
              {activeTelemetry.isSoldOut && (
                <span className="text-[10px] font-mono font-black text-rose-400 bg-rose-950/50 border border-rose-500/40 px-2 py-0.5 rounded uppercase whitespace-nowrap">
                  Sold Out
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono text-zinc-400 flex items-center gap-2 flex-wrap">
              <span>{activeEntry.bandName}</span>
              <span aria-hidden="true">·</span>
              <span>{activeEntry.release?.type || 'Album'}</span>
              {activeFormat === 'vinyl' && activeTelemetry.activeVariant && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">{activeTelemetry.activeVariant.name}</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={openEditModal}
            className="px-4 py-2.5 bg-[#FF9900] hover:bg-orange-400 text-black font-mono font-black text-[11px] uppercase tracking-wider rounded-lg inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Edit className="w-3.5 h-3.5" /> Edit Release &amp; Inventory
          </button>
        </div>

        {/* REMAINING STOCK / PRESSING RUN PROGRESS BAR */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
            <span className="text-zinc-400 uppercase font-bold">
              {activeFormat === 'digital' && activeTelemetry.totalPhysicalStock === 0
                ? 'Digital Release Status'
                : `Physical Stock (${activeFormat === 'vinyl' ? '12" LP' : activeFormat.toUpperCase()})`}
            </span>
            {activeFormat === 'digital' && activeTelemetry.totalPhysicalStock === 0 ? (
              <span className="font-black tabular-nums text-[#FF9900]">
                Digital Master · {(activeEntry.release?.digital?.length || activeEntry.release?.tracks?.length || 0)} Tracks
              </span>
            ) : (
              <span
                className={`font-black tabular-nums whitespace-nowrap ${
                  activeTelemetry.isSoldOut || activeTelemetry.isLowStock
                    ? 'text-rose-400'
                    : 'text-[#FF9900]'
                }`}
              >
                {activeTelemetry.totalPhysicalStock.toLocaleString()} /{' '}
                {activeTelemetry.pressingRunTotal.toLocaleString()} units ({activeTelemetry.remainingPct}%)
                {activeTelemetry.totalPhysicalStock > 0 && (
                  <span className="text-zinc-400 font-normal ml-2">
                    [V:{activeTelemetry.vinylQty} · CD:{activeTelemetry.cdQty} · CS:{activeTelemetry.cassetteQty}]
                  </span>
                )}
              </span>
            )}
          </div>
          <div className="w-full h-2.5 bg-zinc-950 border border-zinc-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                activeFormat === 'digital' && activeTelemetry.totalPhysicalStock === 0
                  ? 'bg-[#FF9900]'
                  : activeTelemetry.isSoldOut || activeTelemetry.isLowStock
                  ? 'bg-rose-500'
                  : 'bg-[#FF9900]'
              }`}
              style={{
                width: `${
                  activeFormat === 'digital' && activeTelemetry.totalPhysicalStock === 0
                    ? 100
                    : activeTelemetry.remainingPct
                }%`,
              }}
            />
          </div>
        </div>

        {/* SIMPLE VIEW KPI STRIP (4 METRICS) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-lg p-3">
            <div className="text-[9.5px] font-mono text-zinc-500 uppercase whitespace-nowrap">
              Retail / Wholesale
            </div>
            <div className="text-sm sm:text-base font-mono font-black text-white tabular-nums mt-1">
              {formatMoney(activeTelemetry.retailPrice)}{' '}
              <span className="text-xs text-zinc-400 font-bold">
                / {formatMoney(activeTelemetry.wholesalePrice)}
              </span>
            </div>
          </div>

          <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-lg p-3">
            <div className="text-[9.5px] font-mono text-zinc-500 uppercase whitespace-nowrap">
              {activeFormat === 'apparel'
                ? 'Apparel Stock'
                : `${activeFormat === 'vinyl' ? '12" LP' : activeFormat.toUpperCase()} Stock`}
            </div>
            <div className="text-sm sm:text-base font-mono font-black text-[#FF9900] tabular-nums mt-1">
              {activeTelemetry.selectedStock.toLocaleString()} units
            </div>
          </div>

          <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-lg p-3">
            <div className="text-[9.5px] font-mono text-zinc-500 uppercase whitespace-nowrap">
              Units Sold
            </div>
            <div className="text-sm sm:text-base font-mono font-black text-white tabular-nums mt-1">
              {activeTelemetry.unitsSold.toLocaleString()}
            </div>
          </div>

          <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-lg p-3">
            <div className="text-[9.5px] font-mono text-zinc-500 uppercase whitespace-nowrap">
              Gross Revenue
            </div>
            <div className="text-sm sm:text-base font-mono font-black text-emerald-400 tabular-nums mt-1">
              {formatMoney(activeTelemetry.grossRevenue)}
            </div>
          </div>
        </div>

        {/* APPAREL CHIP BREAKDOWN IF SELECTED */}
        {activeFormat === 'apparel' && activeTelemetry.bandApparel.length > 0 && (
          <div className="border-t border-zinc-900 pt-3 space-y-2">
            <div className="text-[10px] font-mono font-bold text-zinc-400 uppercase flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-[#FF9900]" /> Matching Band Apparel SKUs
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeTelemetry.bandApparel.map((item: any, aIdx: number) => (
                <div
                  key={`apparel-chip-${item.id || aIdx}`}
                  className="bg-zinc-950 border border-zinc-800 rounded-lg p-2.5 flex items-center justify-between gap-2 text-xs font-mono"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">{item.title}</div>
                    <div className="text-[10px] text-zinc-500">
                      {item.type} · {formatMoney(Number(item.price || 0))}
                    </div>
                  </div>
                  <span className="text-[#FF9900] font-black tabular-nums whitespace-nowrap shrink-0">
                    {Number(item.warehouse_qty || 0)} units
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* FULL COMMAND EXTENDED CONTROLS */}
        {viewMode === 'full' && (
          <div className="border-t border-amber-500/20 pt-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-[10px] font-mono font-black text-[#FF9900] uppercase tracking-widest">
                Full Command Pressing &amp; Distribution Controls
              </div>

              {/* STOREFRONT VISIBILITY TOGGLE */}
              <button
                type="button"
                onClick={() =>
                  onToggleStorefrontVisibility(
                    activeEntry.bandId,
                    activeEntry.release,
                    !activeTelemetry.isStorefrontLive
                  )
                }
                className={`px-3 py-1.5 rounded-lg border text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  activeTelemetry.isStorefrontLive
                    ? 'bg-emerald-950/40 text-emerald-300 border-emerald-500/40 hover:bg-emerald-950/70'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-700 hover:text-white'
                }`}
              >
                {activeTelemetry.isStorefrontLive ? (
                  <>
                    <Eye className="w-3.5 h-3.5" /> Live on Storefront
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" /> Vault / Archived
                  </>
                )}
              </button>
            </div>

            {/* QUICK STOCK ADJUSTMENTS + PRESSING VARIANT / RE-PRESS MANAGER */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Quick Stock Adjustment */}
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-[#FF9900]" /> Quick Stock Adjustment (
                    {activeFormat === 'cd'
                      ? 'CD'
                      : activeFormat === 'cassette'
                      ? 'Cassette'
                      : '12" LP'}
                    )
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                    Promo logged: {activeTelemetry.meta.promoUnits || 0}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleQuickStockDelta(25, false)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-[#FF9900] text-zinc-200 hover:text-black border border-zinc-700 text-[10px] font-mono font-black uppercase cursor-pointer transition-colors whitespace-nowrap"
                  >
                    +25 Units
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickStockDelta(50, false)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-[#FF9900] text-zinc-200 hover:text-black border border-zinc-700 text-[10px] font-mono font-black uppercase cursor-pointer transition-colors whitespace-nowrap"
                  >
                    +50 Units
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickStockDelta(-1, true)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-600 text-zinc-300 hover:text-white border border-zinc-700 text-[10px] font-mono font-black uppercase inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Minus className="w-3 h-3" /> 1 Promo Copy
                  </button>
                </div>
              </div>

              {/* Pressing Variant & Re-Press Manager */}
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#FF9900]" /> Pressing Variants &amp; Re-Presses
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsAddingVariant((v) => !v)}
                    className="px-2 py-1 rounded bg-[#FF9900]/15 hover:bg-[#FF9900] text-[#FF9900] hover:text-black border border-[#FF9900]/40 text-[9.5px] font-mono font-black uppercase cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {isAddingVariant ? 'Cancel' : '+ Log Variant'}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {activeTelemetry.variants.map((variant) => {
                    const isVarSelected = variant.id === activeTelemetry.activeVariant?.id;
                    const wax = resolveWaxStyle(variant.name, variant.colorHex);
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => setSelectedVariantId(variant.id)}
                        className={`px-2.5 py-1 rounded-md border text-[10px] font-mono inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                          isVarSelected
                            ? 'bg-amber-950/50 border-[#FF9900] text-white'
                            : 'bg-black border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-zinc-600 shrink-0"
                          style={{ backgroundColor: wax.baseColor }}
                        />
                        <span>{variant.pressingLabel || 'Pressing'}:</span>
                        <span className="font-bold">{variant.name}</span>
                        <span className="text-[#FF9900] font-black tabular-nums">
                          ({variant.qty})
                        </span>
                      </button>
                    );
                  })}
                </div>

                {isAddingVariant && (
                  <form
                    onSubmit={handleAddPressingVariant}
                    className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-800"
                  >
                    <select
                      value={newVariantName}
                      onChange={(e) => {
                        const preset = WAX_PRESETS.find((p) => p.label === e.target.value);
                        setNewVariantName(e.target.value);
                        if (preset) setNewVariantHex(preset.colorHex);
                      }}
                      className="bg-black border border-zinc-800 rounded px-2 py-1.5 text-[10px] font-mono text-white focus:outline-none focus:border-[#FF9900]"
                    >
                      {WAX_PRESETS.map((p) => (
                        <option key={p.label} value={p.label}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newVariantPressing}
                      onChange={(e) => setNewVariantPressing(e.target.value)}
                      placeholder="e.g. 2nd Pressing"
                      className="bg-black border border-zinc-800 rounded px-2 py-1.5 text-[10px] font-mono text-white focus:outline-none focus:border-[#FF9900]"
                    />
                    <input
                      type="number"
                      min={1}
                      value={newVariantQty}
                      onChange={(e) => setNewVariantQty(Number(e.target.value))}
                      placeholder="Qty"
                      className="bg-black border border-zinc-800 rounded px-2 py-1.5 text-[10px] font-mono text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 bg-[#FF9900] hover:bg-orange-400 text-black font-mono font-black text-[10px] uppercase rounded cursor-pointer whitespace-nowrap"
                    >
                      Save Re-Press
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* UPC / ISRC & MATRIX RUNOUT METADATA */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#FF9900]" /> UPC / ISRC &amp; Matrix Runout Metadata
                </span>
                <button
                  type="button"
                  onClick={handleSavePressingMetadata}
                  className="px-3 py-1 bg-[#FF9900]/15 hover:bg-[#FF9900] text-[#FF9900] hover:text-black border border-[#FF9900]/40 rounded text-[9.5px] font-mono font-black uppercase cursor-pointer transition-colors whitespace-nowrap"
                >
                  Save Runout &amp; IDs
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                <input
                  type="text"
                  value={metaUpc}
                  onChange={(e) => setMetaUpc(e.target.value)}
                  placeholder="UPC Barcode"
                  className="bg-black border border-zinc-800 rounded px-2.5 py-1.5 text-[11px] font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                />
                <input
                  type="text"
                  value={metaIsrc}
                  onChange={(e) => setMetaIsrc(e.target.value)}
                  placeholder="ISRC Code / Prefix"
                  className="bg-black border border-zinc-800 rounded px-2.5 py-1.5 text-[11px] font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                />
                <input
                  type="text"
                  value={metaMatrix}
                  onChange={(e) => setMetaMatrix(e.target.value)}
                  placeholder="Matrix Runout (A/B)"
                  className="bg-black border border-zinc-800 rounded px-2.5 py-1.5 text-[11px] font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                />
                <input
                  type="text"
                  value={metaPlant}
                  onChange={(e) => setMetaPlant(e.target.value)}
                  placeholder="Pressing Plant"
                  className="bg-black border border-zinc-800 rounded px-2.5 py-1.5 text-[11px] font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                />
                <select
                  value={metaDistro}
                  onChange={(e) => setMetaDistro(e.target.value)}
                  className="bg-black border border-zinc-800 rounded px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-[#FF9900]"
                >
                  <option value="Direct / Bandcamp">Direct / Bandcamp</option>
                  <option value="DistroKid">DistroKid</option>
                  <option value="The Orchard">The Orchard</option>
                  <option value="CD Baby / Alliance">CD Baby / Alliance</option>
                  <option value="Independent Distro">Independent Distro</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* EDIT RELEASE & INVENTORY MODAL */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#050506] border border-[#FF9900]/40 rounded-xl p-5 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-mono font-black text-[#FF9900] uppercase">
                  Edit Release &amp; Inventory
                </h3>
                <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                  {activeEntry.bandName} · {activeEntry.catalogNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditModal} className="space-y-3.5 font-mono">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Release Title
                  </label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Catalog Number
                  </label>
                  <input
                    type="text"
                    value={editCatalogId}
                    onChange={(e) => setEditCatalogId(e.target.value)}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Release Format
                  </label>
                  <select
                    value={editType}
                    onChange={(e) => setEditType(e.target.value)}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF9900]"
                  >
                    <option value="Album">Album</option>
                    <option value="EP">EP</option>
                    <option value="Demo">Demo</option>
                    <option value="Split">Split</option>
                    <option value="Single">Single</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Street / Release Date
                  </label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    12&quot; LP Stock
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editVinylQty}
                    onChange={(e) => setEditVinylQty(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    CD Stock
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editCdQty}
                    onChange={(e) => setEditCdQty(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Cassette Stock
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editCassetteQty}
                    onChange={(e) => setEditCassetteQty(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Retail ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={editRetailPrice}
                    onChange={(e) => setEditRetailPrice(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Wholesale ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={editWholesalePrice}
                    onChange={(e) => setEditWholesalePrice(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Units Sold
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editUnitsSold}
                    onChange={(e) => setEditUnitsSold(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold block">
                    Pressing Run
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editPressingRunTotal}
                    onChange={(e) => setEditPressingRunTotal(Number(e.target.value))}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditModalOpen(false);
                    onOpenFullEditor(activeEntry.bandId, activeEntry.release);
                  }}
                  className="px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-bold text-amber-300 uppercase cursor-pointer whitespace-nowrap"
                >
                  Open Full Audio &amp; Tracklist Editor
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-bold text-zinc-400 uppercase cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingModal}
                    className="px-4 py-2 rounded-lg bg-[#FF9900] hover:bg-orange-400 text-black font-black text-[10px] uppercase cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {isSavingModal ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
