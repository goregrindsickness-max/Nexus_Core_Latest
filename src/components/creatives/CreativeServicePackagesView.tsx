import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Package,
  Plus,
  Clock,
  RefreshCw,
  CheckCircle2,
  ShieldCheck,
  DollarSign,
  ExternalLink,
  Trash2,
  PauseCircle,
  PlayCircle,
  Upload,
  X,
  AlertTriangle,
  Sparkles,
  FileCheck2,
  Send,
  Layers,
  Info,
  Copy,
  Check,
  CopyPlus,
  Image as ImageIcon,
  Users,
} from 'lucide-react';
import { authFetch, getApiEndpoint } from '../../utils/apiConfig';
import { compressImageViaCanvas, MAX_UPLOAD_SIZE_BYTES } from '../../lib/uploadGuard';
import { getSupabase } from '../../supabase';
import { EmbargoPortfolioModal, PublishPortfolioSubmission } from '../portals/Creative/CreativeWorkflowPanels';
import { executeWithSchemaResilience, generateUUID } from '../../services/schemaResilienceService';
import { invalidateCreativeProfileCache } from '../../services/creativeService';
import { isSchemaCacheOrMissingTableError } from '../../utils/creativesHubHelpers';
import { readScopedStorageItem, writeScopedStorageItem } from '../../utils/scopedStorage';
import {
  SUPPORTED_CURRENCIES,
  formatMinorCurrency,
  fromStripeMinorUnits,
  isZeroDecimalCurrency,
  normalizeCurrencyCode,
  toStripeMinorUnits,
  useLocalePreferences,
} from '../../utils/localePreferences';

export const CREATIVE_PACKAGE_FILTER_CATEGORIES = [
  'Everything',
  'Logo Design',
  'Album Covers',
  'Merch Design',
  'Flyer Layout',
  'Lyric Videos',
  'Music Videos',
  'Mix / Master / Stems',
  'Social Promo',
] as const;

export const CREATIVE_PACKAGE_PUBLISH_CATEGORIES = CREATIVE_PACKAGE_FILTER_CATEGORIES.slice(1);

export interface PackageSampleItem {
  id: string;
  title: string;
  imageUrl: string;
}

export interface CreativePackageStarterPreset {
  id: string;
  label: string;
  title: string;
  category: (typeof CREATIVE_PACKAGE_PUBLISH_CATEGORIES)[number];
  suggestedPriceUsd: number;
  turnaroundDays: number;
  revisionsIncluded: number;
  description: string;
}

export const CREATIVE_PACKAGE_STARTER_PRESETS: readonly CreativePackageStarterPreset[] = [
  {
    id: 'logo-original-revamp',
    label: 'Logo Original / Revamp',
    title: 'Band Logo Original / Revamp + Vector Pack',
    category: 'Logo Design',
    suggestedPriceUsd: 250,
    turnaroundDays: 5,
    revisionsIncluded: 2,
    description:
      'Custom concept sketch + finalized band logo or revamp. Delivered in print-ready vector (SVG, AI, EPS) and high-res transparent PNGs (black, white, full color).',
  },
  {
    id: 'event-flyer',
    label: 'Event Flyer',
    title: 'Show / Tour Event Flyer Pack',
    category: 'Flyer Layout',
    suggestedPriceUsd: 120,
    turnaroundDays: 3,
    revisionsIncluded: 2,
    description:
      'Custom event or tour date flyer formatted for print (11×17 CMYK 300 DPI PDF) plus square (1:1) and story (9:16) social crops.',
  },
  {
    id: 'album-merch-layout',
    label: 'Album / Merch Layout',
    title: 'Album Cover & Merch Print Layout',
    category: 'Album Covers',
    suggestedPriceUsd: 350,
    turnaroundDays: 7,
    revisionsIncluded: 3,
    description:
      'Original cover artwork + print-ready vinyl/CD/cassette or tee layout templates with color separations and streaming-ready 3000×3000 master.',
  },
  {
    id: 'mix-master-single',
    label: 'Mix / Master Single',
    title: 'Single Track Mix & Master',
    category: 'Mix / Master / Stems',
    suggestedPriceUsd: 150,
    turnaroundDays: 4,
    revisionsIncluded: 2,
    description:
      'Full multi-track mix & loudness-optimized master delivered as 24-bit WAV, 16-bit CD WAV, instrumental, and performance stems.',
  },
] as const;

export function buildCreativePackageShareUrl(
  pkg: { id: string; creative_id?: string | null },
  studioHandle?: string | null
): string {
  const cleanHandle = String(studioHandle || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/^\/+|\/+$/g, '');
  const pkgParam = encodeURIComponent(String(pkg.id || '').trim());
  if (cleanHandle) {
    return `https://nexus-core.app/${cleanHandle}?package=${pkgParam}`;
  }
  return `https://nexus-core.app/creatives?package=${pkgParam}`;
}

export interface CreativeServicePackage {
  id: string;
  creative_id: string;
  owner_user_id: string;
  creative_name: string;
  title: string;
  category: string;
  description?: string | null;
  price_cents: number;
  currency?: string | null;
  turnaround_days: number;
  revisions_included: number;
  cover_image_url?: string | null;
  is_active: boolean;
  orders_count?: number;
  max_active_orders?: number | null;
  sample_items?: PackageSampleItem[] | null;
  created_at?: string;
}

export interface CreativePackageOrder {
  id: string;
  package_id: string;
  creative_id: string;
  creative_user_id: string;
  buyer_user_id: string;
  buyer_name?: string | null;
  package_title: string;
  category: string;
  price_cents: number;
  currency?: string | null;
  order_id: string;
  project_brief?: string | null;
  delivery_url?: string | null;
  status: 'awaiting_payment' | 'funded' | 'delivered' | 'completed' | 'disputed' | 'cancelled';
  creative_confirmed_delivery_at?: string | null;
  buyer_confirmed_delivery_at?: string | null;
  released_at?: string | null;
  created_at?: string;
}

export interface PortfolioSampleCandidate {
  id?: string;
  title?: string;
  imageUrl?: string;
  mediaType?: string;
}

export interface CreativeServicePackagesViewProps {
  mode?: 'marketplace' | 'manage';
  currentUserId?: string;
  isCreativeUser?: boolean;
  activeBandId?: string;
  buyerName?: string;
  studioHandle?: string;
  portfolioItems?: PortfolioSampleCandidate[];
  onNotify?: (msg: string) => void;
}

interface StoredPackageExtra {
  max_active_orders?: number | null;
  sample_items?: PackageSampleItem[];
}

const PACKAGE_EXTRAS_STORAGE_KEY = 'nexus_core_creative_package_extras_v1';
const MAX_PORTFOLIO_SAMPLES = 4;

function formatPackageMoney(minorUnits: number, currency?: string | null): string {
  return formatMinorCurrency(Number(minorUnits || 0), normalizeCurrencyCode(currency, 'USD'));
}

function computeCreativeNetCents(grossCents: number): number {
  const fee = Math.round(grossCents * 0.0777);
  return Math.max(0, grossCents - fee);
}

function normalizeSampleCandidates(raw: unknown): PackageSampleItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PackageSampleItem[] = [];
  raw.forEach((item: any, idx: number) => {
    const imageUrl = String(item?.imageUrl || item?.image_url || '').trim();
    if (!imageUrl || imageUrl.startsWith('data:')) return;
    const mediaType = String(item?.mediaType || item?.media_type || '').toLowerCase();
    if (mediaType === 'audio' || /\.(mp3|wav|ogg|flac)(\?|$)/i.test(imageUrl)) return;
    if (seen.has(imageUrl)) return;
    seen.add(imageUrl);
    out.push({
      id: String(item?.id || `portfolio-sample-${idx}`),
      title: String(item?.title || 'Portfolio Sample').trim() || 'Portfolio Sample',
      imageUrl,
    });
  });
  return out;
}

const ORDER_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  awaiting_payment: {
    label: 'Awaiting Payment',
    className: 'bg-zinc-900 text-zinc-400 border-zinc-700',
  },
  funded: {
    label: 'Funded — In Production',
    className: 'bg-pink-500/15 text-pink-200 border-pink-500/40',
  },
  delivered: {
    label: 'Awaiting Dual Confirmation',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  completed: {
    label: 'Completed & Payout Released',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  disputed: {
    label: 'Disputed',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-zinc-900 text-zinc-500 border-zinc-800',
  },
};

export const CreativeServicePackagesView: React.FC<CreativeServicePackagesViewProps> = ({
  mode = 'marketplace',
  currentUserId,
  isCreativeUser = false,
  activeBandId,
  buyerName,
  studioHandle,
  portfolioItems,
  onNotify,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const [subView, setSubView] = useState<'packages' | 'orders'>('packages');
  const [selectedCategory, setSelectedCategory] = useState<string>('Everything');
  const [packages, setPackages] = useState<CreativeServicePackage[]>([]);
  const [orders, setOrders] = useState<CreativePackageOrder[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [schemaSyncNotice, setSchemaSyncNotice] = useState<string | null>(null);
  const [copiedPkgId, setCopiedPkgId] = useState<string | null>(null);

  // Persisted extras (max_active_orders + sample_items) resilient to older DB schemas
  const [packageExtras, setPackageExtras] = useState<Record<string, StoredPackageExtra>>(() => {
    try {
      const raw = readScopedStorageItem(PACKAGE_EXTRAS_STORAGE_KEY, currentUserId);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (_) {}
    return {};
  });
  const [fallbackPortfolio, setFallbackPortfolio] = useState<PackageSampleItem[]>([]);

  // Publish / Duplicate modal state
  const [publishModalOpen, setPublishModalOpen] = useState<boolean>(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [duplicatingFromTitle, setDuplicatingFromTitle] = useState<string | null>(null);
  const [title, setTitle] = useState<string>('');
  const [category, setCategory] = useState<string>('Logo Design');
  const [packageCurrency, setPackageCurrency] = useState<string>(() => normalizeCurrencyCode(localePrefs.currency, 'USD'));
  const [price, setPrice] = useState<string>('250');
  const [turnaroundDays, setTurnaroundDays] = useState<string>('5');
  const [revisionsIncluded, setRevisionsIncluded] = useState<string>('2');
  const [maxActiveOrdersInput, setMaxActiveOrdersInput] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [coverImageUrl, setCoverImageUrl] = useState<string>('');
  const [selectedSamples, setSelectedSamples] = useState<PackageSampleItem[]>([]);
  const [uploadingCover, setUploadingCover] = useState<boolean>(false);
  const [publishing, setPublishing] = useState<boolean>(false);

  // 1-Click Order modal state
  const [orderingPackage, setOrderingPackage] = useState<CreativeServicePackage | null>(null);
  const [projectBrief, setProjectBrief] = useState<string>('');
  const [submittingOrder, setSubmittingOrder] = useState<boolean>(false);

  // Delivery confirmation state per order
  const [deliveryUrls, setDeliveryUrls] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [portfolioOrderTarget, setPortfolioOrderTarget] = useState<CreativePackageOrder | null>(null);
  const [publishedOrderIds, setPublishedOrderIds] = useState<string[]>([]);

  const notify = useCallback(
    (msg: string) => {
      onNotify?.(msg);
    },
    [onNotify]
  );

  // Hydrate portfolio samples fallback + package_extras from Supabase creative_metadata
  useEffect(() => {
    if (!currentUserId || (mode !== 'manage' && !isCreativeUser)) return;
    let active = true;
    (async () => {
      try {
        const supabase = getSupabase();
        if (!supabase) return;
        const { data: profRow } = await supabase
          .from('profiles')
          .select('creative_metadata')
          .eq('id', currentUserId)
          .maybeSingle();
        if (!active) return;
        const meta = (profRow as any)?.creative_metadata || {};
        if (meta.package_extras && typeof meta.package_extras === 'object') {
          setPackageExtras((prev) => {
            const merged = { ...prev, ...meta.package_extras };
            try {
              writeScopedStorageItem(PACKAGE_EXTRAS_STORAGE_KEY, currentUserId, JSON.stringify(merged));
            } catch (_) {}
            return merged;
          });
        }
        if (!portfolioItems && Array.isArray(meta.gallery_items)) {
          setFallbackPortfolio(normalizeSampleCandidates(meta.gallery_items));
        }
      } catch (_) {}
    })();
    return () => {
      active = false;
    };
  }, [currentUserId, mode, isCreativeUser, portfolioItems]);

  const availablePortfolioSamples = useMemo(() => {
    const fromProp = normalizeSampleCandidates(portfolioItems);
    return fromProp.length > 0 ? fromProp : fallbackPortfolio;
  }, [portfolioItems, fallbackPortfolio]);

  const persistPackageExtras = useCallback(
    async (nextMap: Record<string, StoredPackageExtra>) => {
      setPackageExtras(nextMap);
      try {
        writeScopedStorageItem(PACKAGE_EXTRAS_STORAGE_KEY, currentUserId, JSON.stringify(nextMap));
      } catch (_) {}
      try {
        const supabase = getSupabase();
        if (supabase && currentUserId) {
          const { data: profRow } = await supabase
            .from('profiles')
            .select('creative_metadata')
            .eq('id', currentUserId)
            .maybeSingle();
          const existingMeta = (profRow as any)?.creative_metadata || {};
          await executeWithSchemaResilience(
            async (p) => supabase.from('profiles').update(p).eq('id', currentUserId),
            { creative_metadata: { ...existingMeta, package_extras: nextMap } }
          );
          invalidateCreativeProfileCache(currentUserId);
        }
      } catch (_) {}
    },
    [currentUserId]
  );

  const fetchPackages = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setSchemaSyncNotice(null);
    try {
      const params = new URLSearchParams();
      if (mode === 'manage') {
        params.set('mine', 'true');
      } else if (selectedCategory && selectedCategory !== 'Everything') {
        params.set('category', selectedCategory);
      }
      const res = await authFetch(getApiEndpoint(`/api/creative-packages?${params.toString()}`));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = String(data?.error || 'Failed to load service packages.');
        if (isSchemaCacheOrMissingTableError(msg)) {
          setPackages([]);
          setSchemaSyncNotice(
            'Fixed-scope service packages catalog is awaiting database schema sync. Direct talent hiring and job bulletin contracts remain active.'
          );
          return;
        }
        throw new Error(msg);
      }
      setPackages(Array.isArray(data.packages) ? data.packages : []);
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to load service packages.');
      if (isSchemaCacheOrMissingTableError(msg)) {
        setPackages([]);
        setSchemaSyncNotice(
          'Fixed-scope service packages catalog is awaiting database schema sync.'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [mode, selectedCategory]);

  const fetchOrders = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = Boolean(opts?.silent);
    if (!silent) {
      setLoading(true);
      setErrorMsg(null);
      setSchemaSyncNotice(null);
    }
    try {
      const res = await authFetch(getApiEndpoint('/api/creative-package-orders'));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = String(data?.error || 'Failed to load package orders.');
        if (isSchemaCacheOrMissingTableError(msg) || res.status === 401) {
          setOrders([]);
          if (!silent) {
            setSchemaSyncNotice(
              res.status === 401
                ? 'Sign in to view your protected package orders and file delivery confirmations.'
                : 'Package orders ledger is awaiting database schema sync — completed checkouts will appear once enabled.'
            );
          }
          return;
        }
        throw new Error(msg);
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (err: any) {
      if (silent) return;
      const msg = String(err?.message || 'Unable to load package orders.');
      if (isSchemaCacheOrMissingTableError(msg)) {
        setOrders([]);
        setSchemaSyncNotice(
          'Package orders ledger is awaiting database schema sync — completed checkouts will appear once enabled.'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subView === 'packages') {
      fetchPackages();
      // Silently hydrate orders count badge & active cap telemetry on mount
      fetchOrders({ silent: true });
    } else {
      fetchOrders();
    }
  }, [subView, fetchPackages, fetchOrders, activeBandId]);

  const enrichedPackages = useMemo(() => {
    return packages.map((pkg) => {
      const extra = packageExtras[pkg.id];
      const mergedCap = pkg.max_active_orders ?? extra?.max_active_orders ?? null;
      const mergedSamples =
        Array.isArray(pkg.sample_items) && pkg.sample_items.length > 0
          ? pkg.sample_items
          : Array.isArray(extra?.sample_items)
            ? extra.sample_items
            : [];
      return {
        ...pkg,
        max_active_orders: mergedCap,
        sample_items: mergedSamples,
      };
    });
  }, [packages, packageExtras]);

  const activeOrderCountByPackage = useMemo(() => {
    const counts: Record<string, number> = {};
    orders.forEach((order) => {
      if (order.status === 'funded' || order.status === 'delivered') {
        counts[order.package_id] = (counts[order.package_id] || 0) + 1;
      }
    });
    return counts;
  }, [orders]);

  const activeAttentionOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'funded' || o.status === 'delivered').length,
    [orders]
  );

  const zeroDecimalPackage = isZeroDecimalCurrency(packageCurrency);
  const grossPublishPreviewCents = useMemo(() => {
    const val = Number(price);
    return Number.isFinite(val) && val > 0 ? toStripeMinorUnits(val, packageCurrency) : 0;
  }, [price, packageCurrency]);

  const resetPublishForm = useCallback(() => {
    setActivePresetId(null);
    setDuplicatingFromTitle(null);
    setTitle('');
    setCategory('Logo Design');
    setPackageCurrency(normalizeCurrencyCode(localePrefs.currency, 'USD'));
    setPrice('250');
    setTurnaroundDays('5');
    setRevisionsIncluded('2');
    setMaxActiveOrdersInput('');
    setDescription('');
    setCoverImageUrl('');
    setSelectedSamples([]);
  }, [localePrefs.currency]);

  const openCreateModal = () => {
    resetPublishForm();
    setPublishModalOpen(true);
  };

  const applyStarterPreset = (preset: CreativePackageStarterPreset) => {
    setActivePresetId(preset.id);
    setDuplicatingFromTitle(null);
    setTitle(preset.title);
    setCategory(preset.category);
    setPrice(String(zeroDecimalPackage ? preset.suggestedPriceUsd * 100 : preset.suggestedPriceUsd));
    setTurnaroundDays(String(preset.turnaroundDays));
    setRevisionsIncluded(String(preset.revisionsIncluded));
    setDescription(preset.description);
  };

  const handleDuplicatePackage = (pkg: CreativeServicePackage) => {
    const pkgCurr = normalizeCurrencyCode(pkg.currency, localePrefs.currency || 'USD');
    const majorPrice = fromStripeMinorUnits(pkg.price_cents, pkgCurr);
    setActivePresetId(null);
    setDuplicatingFromTitle(pkg.title);
    setTitle(`${pkg.title} (Copy)`.slice(0, 140));
    setCategory(pkg.category || 'Logo Design');
    setPackageCurrency(pkgCurr);
    setPrice(String(majorPrice));
    setTurnaroundDays(String(pkg.turnaround_days || 5));
    setRevisionsIncluded(String(pkg.revisions_included ?? 2));
    setMaxActiveOrdersInput(pkg.max_active_orders ? String(pkg.max_active_orders) : '');
    setDescription(pkg.description || '');
    setCoverImageUrl(pkg.cover_image_url || '');
    setSelectedSamples(Array.isArray(pkg.sample_items) ? pkg.sample_items.slice(0, MAX_PORTFOLIO_SAMPLES) : []);
    setPublishModalOpen(true);
  };

  const handleCopyPackageLink = async (pkg: CreativeServicePackage) => {
    const shareUrl = buildCreativePackageShareUrl(pkg, studioHandle);
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopiedPkgId(pkg.id);
      setTimeout(() => {
        setCopiedPkgId((curr) => (curr === pkg.id ? null : curr));
      }, 2000);
      notify(`✓ Package link copied: ${shareUrl}`);
    } catch {
      notify(`Package link: ${shareUrl}`);
    }
  };

  const handleTogglePortfolioSample = (item: PackageSampleItem) => {
    setSelectedSamples((prev) => {
      const exists = prev.some((s) => s.imageUrl === item.imageUrl);
      if (exists) {
        return prev.filter((s) => s.imageUrl !== item.imageUrl);
      }
      if (prev.length >= MAX_PORTFOLIO_SAMPLES) {
        notify(`You can attach up to ${MAX_PORTFOLIO_SAMPLES} portfolio samples per package.`);
        return prev;
      }
      const next = [...prev, item];
      if (!coverImageUrl.trim()) {
        setCoverImageUrl(item.imageUrl);
      }
      return next;
    });
  };

  const handleCoverUpload = async (file?: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    setErrorMsg(null);
    try {
      const compressed = await compressImageViaCanvas(file, {
        maxDimension: 1600,
        quality: 0.82,
      });
      if (compressed.size > MAX_UPLOAD_SIZE_BYTES) {
        throw new Error('Compressed cover image exceeds 5 MB upload limit.');
      }
      const supabase = getSupabase();
      let finalUrl = '';
      if (supabase) {
        const ext = compressed.type === 'image/webp' ? 'webp' : 'jpg';
        const path = `creative-packages/${currentUserId || 'creative'}-${Date.now()}.${ext}`;
        const { error } = await supabase.storage
          .from('flyers')
          .upload(path, compressed, { contentType: compressed.type, cacheControl: '31536000', upsert: true });
        if (!error) {
          const { data } = supabase.storage.from('flyers').getPublicUrl(path);
          if (data?.publicUrl && !data.publicUrl.startsWith('data:')) finalUrl = data.publicUrl;
        } else {
          throw new Error(error.message || 'Cover image upload failed.');
        }
      }
      if (!finalUrl) {
        throw new Error('Cover image upload failed. Please check your connection and try again.');
      }
      setCoverImageUrl(finalUrl);
      notify('Cover artwork compressed and ready.');
    } catch (err: any) {
      const msg = err?.message || 'Cover image upload failed.';
      setErrorMsg(msg);
      notify(msg);
    } finally {
      setUploadingCover(false);
    }
  };

  const handlePublishPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    setErrorMsg(null);
    try {
      const parsedCap =
        maxActiveOrdersInput.trim() !== '' ? Math.max(1, Math.min(50, Math.round(Number(maxActiveOrdersInput)))) : null;
      const effectiveCoverUrl = coverImageUrl.trim() || selectedSamples[0]?.imageUrl || null;

      const res = await authFetch(getApiEndpoint('/api/creative-packages'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          category,
          price: Number(price),
          currency: normalizeCurrencyCode(packageCurrency, 'USD'),
          turnaroundDays: Number(turnaroundDays),
          revisionsIncluded: Number(revisionsIncluded),
          maxActiveOrders: parsedCap,
          sampleItems: selectedSamples,
          description: description.trim(),
          coverImageUrl: effectiveCoverUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to publish service package.');
      }

      const createdId = data.package?.id;
      if (createdId && (parsedCap !== null || selectedSamples.length > 0)) {
        await persistPackageExtras({
          ...packageExtras,
          [createdId]: {
            max_active_orders: parsedCap,
            sample_items: selectedSamples,
          },
        });
      }

      notify(`Published "${data.package?.title || title}" to Service Packages.`);
      setPublishModalOpen(false);
      resetPublishForm();
      await fetchPackages();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not publish service package.');
      notify(err?.message || 'Could not publish service package.');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleActive = async (pkg: CreativeServicePackage) => {
    setBusyId(pkg.id);
    try {
      const res = await authFetch(getApiEndpoint(`/api/creative-packages/${pkg.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !pkg.is_active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to update package.');
      notify(pkg.is_active ? `Paused "${pkg.title}".` : `Activated "${pkg.title}".`);
      await fetchPackages();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to toggle package.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePackage = async (pkg: CreativeServicePackage) => {
    setBusyId(pkg.id);
    try {
      const res = await authFetch(getApiEndpoint(`/api/creative-packages/${pkg.id}`), {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to delete package.');
      if (packageExtras[pkg.id]) {
        const { [pkg.id]: _removed, ...rest } = packageExtras;
        await persistPackageExtras(rest);
      }
      notify(`Deleted "${pkg.title}".`);
      await fetchPackages();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to delete package.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderingPackage) return;
    setSubmittingOrder(true);
    setErrorMsg(null);
    try {
      const res = await authFetch(getApiEndpoint(`/api/creative-packages/${orderingPackage.id}/order`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectBrief: projectBrief.trim(),
          buyerName: buyerName || undefined,
          bandId: activeBandId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to start Stripe Checkout for package.');
      }
      notify('Redirecting to Stripe Checkout to lock protected creative payout...');
      if (data?.url && typeof window !== 'undefined') {
        window.location.assign(data.url);
      } else {
        setOrderingPackage(null);
        setProjectBrief('');
        setSubView('orders');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not place package order.');
      notify(err?.message || 'Could not place package order.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleConfirmDelivery = async (order: CreativePackageOrder) => {
    setBusyId(order.id);
    setErrorMsg(null);
    try {
      const deliveryUrl = (deliveryUrls[order.id] || '').trim();
      const res = await authFetch(
        getApiEndpoint(`/api/creative-package-orders/${order.id}/confirm-delivery`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(deliveryUrl ? { deliveryUrl } : {}),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to confirm delivery.');
      }
      if (data.bothConfirmed) {
        notify('Both sides confirmed delivery — 92.23% net payout released to the creative.');
      } else {
        notify('Your delivery confirmation is logged. Waiting on the other party to confirm.');
      }
      await fetchOrders();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Delivery confirmation failed.');
      notify(err?.message || 'Delivery confirmation failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="w-full space-y-3 sm:space-y-4 text-zinc-100">
      {/* Compact Toolbar & Sub-View Switcher */}
      <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 bg-black/60 p-1 rounded-xl border border-zinc-800/80">
          <button
            type="button"
            onClick={() => setSubView('packages')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
              subView === 'packages'
                ? 'bg-pink-500/20 text-pink-200 border border-pink-500/45 shadow-[0_0_12px_rgba(236,72,153,0.18)]'
                : 'text-zinc-400 hover:text-white border border-transparent'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{mode === 'manage' ? 'My Packages' : 'Browse Packages'}</span>
            {mode === 'manage' && enrichedPackages.length > 0 && (
              <span className="px-1.5 py-0.25 rounded-md text-[10px] font-mono font-bold tabular-nums bg-pink-950/80 text-pink-200 border border-pink-500/30">
                {enrichedPackages.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubView('orders')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
              subView === 'orders'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                : 'text-zinc-400 hover:text-white border border-transparent'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Orders &amp; Delivery</span>
            <span
              className={`px-1.5 py-0.25 rounded-md text-[10px] font-mono font-bold tabular-nums border ${
                activeAttentionOrdersCount > 0
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-zinc-900 text-zinc-400 border-zinc-800'
              }`}
            >
              {orders.length}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-mono text-zinc-400 hidden md:inline">
            Payout Protection · 92.23% Net
          </span>
          {(mode === 'manage' || isCreativeUser) && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 border border-pink-400/35 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow-[0_0_14px_rgba(236,72,153,0.28)] active:scale-95 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Publish Package
            </button>
          )}
          <button
            type="button"
            onClick={() => (subView === 'packages' ? fetchPackages() : fetchOrders())}
            disabled={loading}
            className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer transition-colors"
            title="Refresh packages"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
        </div>
      </div>

      {schemaSyncNotice && (
        <div className="bg-[#090a0f] border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Info className="w-4 h-4 shrink-0 text-pink-400" />
            <span>{schemaSyncNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => (subView === 'packages' ? fetchPackages() : fetchOrders())}
            className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-rose-950/20 border border-rose-500/40 rounded-xl px-3.5 py-2.5 text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* VIEW 1: SERVICE PACKAGES CATALOG */}
      {subView === 'packages' && (
        <div className="space-y-3.5">
          {mode !== 'manage' && (
            <div className="flex flex-wrap gap-1.5 bg-[#090a0f] border border-zinc-800/80 rounded-xl p-2">
              {CREATIVE_PACKAGE_FILTER_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-gradient-to-r from-pink-600 to-fuchsia-600 text-white'
                        : 'bg-black/40 text-zinc-400 hover:text-white border border-zinc-800/80'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-xs font-mono text-zinc-400">
              Loading service packages...
            </div>
          ) : enrichedPackages.length === 0 ? (
            <div className="bg-[#090a0f] border border-dashed border-zinc-800 rounded-2xl p-5 sm:p-7 text-center space-y-3">
              <div className="w-10 h-10 rounded-xl bg-pink-950/40 border border-pink-500/30 flex items-center justify-center mx-auto">
                <Package className="w-5 h-5 text-pink-400" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-zinc-100">
                  {mode === 'manage'
                    ? 'No Published Service Packages Yet'
                    : selectedCategory === 'Everything'
                      ? 'No Fixed-Scope Packages Listed Yet'
                      : `No Packages in "${selectedCategory}"`}
                </div>
                <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                  {mode === 'manage'
                    ? 'Publish fixed-scope packages (logos, flyers, album layouts, stem mastering) so bands and promoters can order in 1 click.'
                    : selectedCategory === 'Everything'
                      ? 'Verified creatives have not published fixed-scope service packages yet. Browse the Talent directory or post a custom job on the Bulletin.'
                      : `No packages are currently available under ${selectedCategory}. Switch back to Everything to view all categories.`}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 flex-wrap pt-0.5">
                {selectedCategory !== 'Everything' && mode !== 'manage' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('Everything')}
                    className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Show All Categories
                  </button>
                )}
                {(mode === 'manage' || isCreativeUser) && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 border border-pink-400/35 text-white text-xs font-bold cursor-pointer shadow-[0_0_16px_rgba(236,72,153,0.3)] active:scale-95 transition-all inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Publish Your First Package
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
              {enrichedPackages.map((pkg) => {
                const isOwner = currentUserId && String(pkg.owner_user_id) === String(currentUserId);
                const netCents = computeCreativeNetCents(pkg.price_cents);
                const activeCountForPkg = activeOrderCountByPackage[pkg.id] || 0;
                const maxCap = pkg.max_active_orders && pkg.max_active_orders > 0 ? pkg.max_active_orders : null;
                const isCapReached = Boolean(maxCap && activeCountForPkg >= maxCap);
                const samples = Array.isArray(pkg.sample_items) ? pkg.sample_items : [];
                const isCopied = copiedPkgId === pkg.id;

                return (
                  <div
                    key={pkg.id}
                    className={`bg-[#090a0f] border rounded-2xl overflow-hidden flex flex-col justify-between transition-colors ${
                      pkg.is_active
                        ? 'border-zinc-800 hover:border-pink-500/45'
                        : 'border-zinc-800/80 opacity-85 hover:border-amber-500/40'
                    }`}
                  >
                    <div>
                      <div className="relative h-36 sm:h-40 bg-black/60 border-b border-zinc-800/90 overflow-hidden">
                        {pkg.cover_image_url ? (
                          <img
                            src={pkg.cover_image_url}
                            alt={pkg.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#090a0f] via-[#130d18] to-pink-950/35 p-4 text-center">
                            <Sparkles className="w-6 h-6 text-pink-400 mb-1.5" />
                            <span className="text-[11px] font-medium text-zinc-400">
                              {pkg.category}
                            </span>
                          </div>
                        )}
                        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/90 to-transparent pointer-events-none" />
                        <span className="absolute bottom-2.5 left-3 text-[11px] font-semibold text-pink-300">
                          {pkg.category}
                        </span>
                        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                          {maxCap && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border backdrop-blur-sm ${
                                isCapReached
                                  ? 'bg-amber-950/90 border-amber-500/50 text-amber-200'
                                  : 'bg-black/75 border-zinc-700/80 text-zinc-200'
                              }`}
                            >
                              {isCapReached ? `Cap ${activeCountForPkg}/${maxCap}` : `Max ${maxCap} active`}
                            </span>
                          )}
                          {(mode === 'manage' || isOwner) && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border backdrop-blur-sm ${
                                pkg.is_active
                                  ? 'bg-emerald-950/85 border-emerald-500/45 text-emerald-300'
                                  : 'bg-amber-950/90 border-amber-500/45 text-amber-200'
                              }`}
                            >
                              {pkg.is_active ? 'Active' : 'Paused'}
                            </span>
                          )}
                          {!(mode === 'manage' || isOwner) && !pkg.is_active && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-950/90 border border-amber-500/45 text-[10px] font-bold uppercase text-amber-200">
                              Paused
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-3.5 sm:p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs text-zinc-400 truncate">
                              {pkg.creative_name}
                            </div>
                            <h4 className="text-sm font-bold text-white mt-0.5 leading-snug">
                              {pkg.title}
                            </h4>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-base font-mono font-bold tabular-nums text-emerald-400">
                              {formatPackageMoney(pkg.price_cents, pkg.currency)}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              Fixed Scope
                            </div>
                          </div>
                        </div>

                        {pkg.description && (
                          <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{pkg.description}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-300 pt-0.5">
                          <span className="flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                            <span className="tabular-nums">{pkg.turnaround_days}d turnaround</span>
                          </span>
                          <span className="text-zinc-600" aria-hidden="true">·</span>
                          <span className="flex items-center gap-1.5">
                            <RefreshCw className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span className="tabular-nums">{pkg.revisions_included} revisions</span>
                          </span>
                        </div>

                        {samples.length > 0 && (
                          <div className="pt-1.5 border-t border-zinc-900/90 space-y-1.5">
                            <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 uppercase tracking-wider">
                              <span className="inline-flex items-center gap-1">
                                <ImageIcon className="w-3 h-3 text-pink-400" />
                                Portfolio Samples
                              </span>
                              <span className="tabular-nums">{samples.length}</span>
                            </div>
                            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                              {samples.slice(0, MAX_PORTFOLIO_SAMPLES).map((sample) => (
                                <a
                                  key={sample.id}
                                  href={sample.imageUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={sample.title}
                                  className="w-11 h-11 rounded-lg overflow-hidden border border-zinc-800 hover:border-pink-500/60 shrink-0 bg-black block transition-colors"
                                >
                                  <img
                                    src={sample.imageUrl}
                                    alt={sample.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="px-3.5 py-2.5 border-t border-zinc-800/80 bg-black/35 space-y-2">
                      {mode === 'manage' || isOwner ? (
                        <>
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-400">
                            <span>
                              Net: <strong className="text-emerald-400">{formatPackageMoney(netCents, pkg.currency)}</strong> ·{' '}
                              {pkg.orders_count || 0} orders
                            </span>
                            {maxCap && (
                              <span className="inline-flex items-center gap-1 text-zinc-400">
                                <Users className="w-3 h-3 text-pink-400" />
                                {activeCountForPkg}/{maxCap}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === pkg.id}
                              onClick={() => handleToggleActive(pkg)}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                pkg.is_active
                                  ? 'bg-emerald-950/40 hover:bg-amber-950/50 border-emerald-500/35 hover:border-amber-500/45 text-emerald-300 hover:text-amber-200'
                                  : 'bg-amber-950/40 hover:bg-emerald-950/50 border-amber-500/40 hover:border-emerald-500/45 text-amber-200 hover:text-emerald-300'
                              }`}
                              title={pkg.is_active ? 'Pause package' : 'Activate package'}
                            >
                              {pkg.is_active ? (
                                <>
                                  <PauseCircle className="w-3.5 h-3.5" />
                                  Active
                                </>
                              ) : (
                                <>
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  Paused
                                </>
                              )}
                            </button>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopyPackageLink(pkg)}
                                className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                  isCopied
                                    ? 'bg-emerald-950/50 border-emerald-500/45 text-emerald-300'
                                    : 'bg-zinc-900 hover:bg-pink-950/40 border-zinc-800 hover:border-pink-500/40 text-zinc-300 hover:text-pink-200'
                                }`}
                                title="Copy package share link"
                              >
                                {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                <span>{isCopied ? 'Copied' : 'Link'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicatePackage(pkg)}
                                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-pink-950/40 border border-zinc-800 hover:border-pink-500/40 text-zinc-300 hover:text-pink-200 cursor-pointer transition-colors"
                                title="Duplicate package"
                              >
                                <CopyPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busyId === pkg.id}
                                onClick={() => handleDeletePackage(pkg)}
                                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 text-rose-400 cursor-pointer transition-colors"
                                title="Delete package"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-zinc-400 flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                            Payout Protection
                          </span>
                          <button
                            type="button"
                            disabled={isCapReached}
                            onClick={() => {
                              setOrderingPackage(pkg);
                              setProjectBrief('');
                            }}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                              isCapReached
                                ? 'bg-zinc-900 border border-zinc-800 text-zinc-500 cursor-not-allowed'
                                : 'bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer'
                            }`}
                          >
                            {isCapReached ? 'Queue Full' : '1-Click Order'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: ACTIVE PACKAGE ORDERS & DUAL-SIDE DELIVERY CONFIRMATION */}
      {subView === 'orders' && (
        <div className="space-y-3.5">
          {loading ? (
            <div className="py-10 text-center text-xs font-mono text-zinc-400">
              Loading package orders...
            </div>
          ) : orders.length === 0 ? (
            <div className="bg-[#090a0f] border border-dashed border-zinc-800 rounded-2xl p-6 sm:p-7 text-center space-y-2">
              <FileCheck2 className="w-6 h-6 text-zinc-500 mx-auto" />
              <div className="text-sm font-bold text-zinc-200">
                No Active Package Orders
              </div>
              <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                Orders placed or received through 1-click Service Packages appear here with dual-side delivery confirmation and automatic 92.23% payout release.
              </p>
            </div>
          ) : (
            orders.map((order) => {
              const badge = ORDER_STATUS_BADGE[order.status] || ORDER_STATUS_BADGE.funded;
              const isCreativeParty = currentUserId && String(order.creative_user_id) === String(currentUserId);
              const isBuyerParty = currentUserId && String(order.buyer_user_id) === String(currentUserId);
              const mySideConfirmed = isCreativeParty
                ? Boolean(order.creative_confirmed_delivery_at)
                : Boolean(order.buyer_confirmed_delivery_at);
              const canConfirm =
                (order.status === 'funded' || order.status === 'delivered') &&
                !mySideConfirmed &&
                (isCreativeParty || isBuyerParty);

              return (
                <div
                  key={order.id}
                  className="bg-[#090a0f] border border-zinc-800 rounded-2xl p-3.5 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                        <span className="text-zinc-400 font-mono">
                          {order.category} · {order.order_id}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-white">
                        {order.package_title}
                      </h4>
                      <div className="text-xs text-zinc-400">
                        Role:{' '}
                        <span className="text-zinc-200 font-semibold">
                          {isCreativeParty ? 'Creative Provider' : 'Ordering Band / Promoter'}
                        </span>
                        {order.buyer_name ? ` · Client: ${order.buyer_name}` : ''}
                      </div>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <div className="text-base font-mono font-bold tabular-nums text-white">
                        {formatPackageMoney(order.price_cents, order.currency)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-emerald-400">
                        Creative Net: {formatPackageMoney(computeCreativeNetCents(order.price_cents), order.currency)}
                      </div>
                    </div>
                  </div>

                  {order.project_brief && (
                    <div className="bg-black/40 border border-zinc-800/80 rounded-xl p-3 text-xs text-zinc-300">
                      <span className="text-[11px] font-semibold text-zinc-400 block mb-1">
                        Project Brief
                      </span>
                      {order.project_brief}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="bg-black/40 border border-zinc-800/80 rounded-xl p-3 flex items-center justify-between">
                      <span className="text-zinc-400">Creative Delivery</span>
                      {order.creative_confirmed_delivery_at ? (
                        <span className="text-emerald-400 flex items-center gap-1 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed
                        </span>
                      ) : (
                        <span className="text-zinc-500">Pending</span>
                      )}
                    </div>
                    <div className="bg-black/40 border border-zinc-800/80 rounded-xl p-3 flex items-center justify-between">
                      <span className="text-zinc-400">Buyer Receipt</span>
                      {order.buyer_confirmed_delivery_at ? (
                        <span className="text-emerald-400 flex items-center gap-1 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed
                        </span>
                      ) : (
                        <span className="text-zinc-500">Pending</span>
                      )}
                    </div>
                  </div>

                  {order.delivery_url && (
                    <div className="flex items-center justify-between bg-black/40 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 text-xs font-mono">
                      <span className="text-zinc-300 truncate mr-3">
                        Delivered Files: {order.delivery_url}
                      </span>
                      <a
                        href={order.delivery_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-400 hover:underline flex items-center gap-1 shrink-0"
                      >
                        Open Files <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}

                  {canConfirm && (
                    <div className="pt-2 border-t border-zinc-800 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      {isCreativeParty && (
                        <input
                          type="url"
                          value={deliveryUrls[order.id] || ''}
                          onChange={(e) =>
                            setDeliveryUrls((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          placeholder="https:// link to final mastered stems / artwork ZIP (optional)"
                          className="flex-1 px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-pink-500"
                        />
                      )}
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => handleConfirmDelivery(order)}
                        className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {busyId === order.id
                          ? 'Confirming...'
                          : isCreativeParty
                            ? 'Confirm File Delivery'
                            : 'Confirm Receipt & Release Payout'}
                      </button>
                    </div>
                  )}

                  {order.status === 'completed' && isCreativeParty && (
                    <div className="pt-2 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-zinc-400">
                        {publishedOrderIds.includes(order.id)
                          ? 'Published to your Verified Portfolio.'
                          : 'Showcase this completed order with optional release-date embargo protection.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPortfolioOrderTarget(order)}
                        className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {publishedOrderIds.includes(order.id) ? 'Publish Another Piece' : 'Publish to Portfolio'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* MODAL 1: PUBLISH / DUPLICATE FIXED-SCOPE SERVICE PACKAGE */}
      {publishModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setPublishModalOpen(false)}
        >
          <div
            className="bg-[#090a0f] border border-pink-500/30 rounded-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800/90 flex items-center justify-between gap-2 sticky top-0 bg-[#090a0f] z-10">
              <div className="flex items-center gap-2 min-w-0">
                <Package className="w-4 h-4 text-pink-400 shrink-0" />
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-white truncate">
                    {duplicatingFromTitle ? 'Duplicate Service Package' : 'Publish Fixed-Scope Package'}
                  </h4>
                  {duplicatingFromTitle && (
                    <p className="text-[11px] text-zinc-400 truncate">
                      Cloned from &ldquo;{duplicatingFromTitle}&rdquo; — edit any field before publishing
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPublishModalOpen(false)}
                className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePublishPackage} className="p-4 sm:p-5 space-y-4">
              {/* Optional One-Tap Starter Presets */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold">
                    Starter Presets <span className="text-zinc-600 font-normal">(Optional — pre-fills editable fields)</span>
                  </label>
                  {activePresetId && (
                    <button
                      type="button"
                      onClick={resetPublishForm}
                      className="text-[10px] font-mono uppercase font-bold text-pink-400 hover:text-pink-300 cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CREATIVE_PACKAGE_STARTER_PRESETS.map((preset) => {
                    const isSelected = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyStarterPreset(preset)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer active:scale-95 ${
                          isSelected
                            ? 'bg-pink-950/60 border-pink-500/70 text-pink-200 shadow-[0_0_10px_rgba(236,72,153,0.2)]'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:text-white hover:border-pink-500/40'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Package Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Custom Hand-Drawn Band Logo + Vector Pack"
                  className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs text-white focus:outline-none focus:border-pink-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs text-white focus:outline-none focus:border-pink-500"
                  >
                    {CREATIVE_PACKAGE_PUBLISH_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Currency *
                  </label>
                  <select
                    value={packageCurrency}
                    onChange={(e) => setPackageCurrency(normalizeCurrencyCode(e.target.value, 'USD'))}
                    className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Fixed Price ({packageCurrency}) *
                  </label>
                  <input
                    type="number"
                    required
                    min={zeroDecimalPackage ? 500 : 5}
                    max={zeroDecimalPackage ? 5000000 : 25000}
                    step={zeroDecimalPackage ? '100' : '1'}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Max Active Orders <span className="text-zinc-600">(Optional cap)</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={maxActiveOrdersInput}
                    onChange={(e) => setMaxActiveOrdersInput(e.target.value)}
                    placeholder="Unlimited"
                    className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-pink-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Turnaround Days *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={90}
                    value={turnaroundDays}
                    onChange={(e) => setTurnaroundDays(e.target.value)}
                    className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-pink-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Revisions Included *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={20}
                    value={revisionsIncluded}
                    onChange={(e) => setRevisionsIncluded(e.target.value)}
                    className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-pink-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Deliverables &amp; Scope Notes
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="List exact file formats delivered (PNG, SVG, AI, 24-bit WAV, 4K MP4, etc.)."
                  className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs text-white focus:outline-none focus:border-pink-500"
                />
              </div>

              {/* Attach Portfolio Samples Picker */}
              <div className="space-y-2 border-t border-zinc-900 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-zinc-300 font-semibold flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-pink-400" />
                    Attach Portfolio Samples
                    <span className="text-[11px] font-mono text-zinc-500 font-normal">
                      ({selectedSamples.length}/{MAX_PORTFOLIO_SAMPLES})
                    </span>
                  </label>
                  {selectedSamples.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSamples([])}
                      className="text-[10px] font-mono uppercase font-bold text-zinc-400 hover:text-pink-300 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {availablePortfolioSamples.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 bg-black/40 border border-dashed border-zinc-800 rounded-xl px-3 py-2.5">
                    Add visual slides in your PORTFOLIO tab (or Import from Photo Pit) to attach verified work samples directly to packages.
                  </p>
                ) : (
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 max-h-40 overflow-y-auto pr-0.5">
                    {availablePortfolioSamples.map((item) => {
                      const isPicked = selectedSamples.some((s) => s.imageUrl === item.imageUrl);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleTogglePortfolioSample(item)}
                          title={item.title}
                          className={`relative aspect-square rounded-xl overflow-hidden border transition-all cursor-pointer group ${
                            isPicked
                              ? 'border-pink-400 ring-2 ring-pink-500/60'
                              : 'border-zinc-800 hover:border-pink-500/45'
                          }`}
                        >
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-1 py-1">
                            <span className="text-[9px] text-zinc-200 font-medium block truncate">
                              {item.title}
                            </span>
                          </div>
                          {isPicked && (
                            <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-pink-500 text-white flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-zinc-400">
                  Cover Preview Image (Upload, URL, or auto-uses first attached sample)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={coverImageUrl}
                    onChange={(e) => setCoverImageUrl(e.target.value)}
                    placeholder="https://... or upload cover art"
                    className="flex-1 px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-pink-500"
                  />
                  <label className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5 text-emerald-400" />
                    {uploadingCover ? 'Compressing...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingCover}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleCoverUpload(f);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="bg-black/50 border border-zinc-800 rounded-xl p-3 flex items-center justify-between text-xs font-mono">
                <span className="text-zinc-400">
                  92.23% Net Payout:{' '}
                  <strong className="text-emerald-400 tabular-nums">
                    {formatPackageMoney(computeCreativeNetCents(grossPublishPreviewCents), packageCurrency)}
                  </strong>
                </span>
                <span className="text-zinc-500">7.77% fee</span>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPublishModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 border border-pink-400/35 text-white text-xs font-bold cursor-pointer shadow-[0_0_16px_rgba(236,72,153,0.28)]"
                >
                  {publishing ? 'Publishing...' : duplicatingFromTitle ? 'Publish Duplicate' : 'Publish Package'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: 1-CLICK ORDER PACKAGE CHECKOUT */}
      {orderingPackage && (
        <div
          className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setOrderingPackage(null)}
        >
          <div
            className="bg-[#090a0f] border border-zinc-800 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h4 className="text-sm font-bold text-white">
                  Protected Package Order
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setOrderingPackage(null)}
                className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmOrder} className="p-4 sm:p-5 space-y-4">
              <div className="bg-black/40 border border-zinc-800 rounded-xl p-3.5 space-y-1.5">
                <div className="text-xs text-pink-300 font-medium">
                  {orderingPackage.category} · {orderingPackage.creative_name}
                </div>
                <div className="text-sm font-bold text-white">
                  {orderingPackage.title}
                </div>
                <div className="text-xs text-zinc-400 font-mono tabular-nums">
                  {orderingPackage.turnaround_days}-day turnaround · {orderingPackage.revisions_included} revisions included
                </div>
                {Array.isArray(orderingPackage.sample_items) && orderingPackage.sample_items.length > 0 && (
                  <div className="flex items-center gap-1.5 pt-1.5">
                    {orderingPackage.sample_items.slice(0, MAX_PORTFOLIO_SAMPLES).map((sample) => (
                      <a
                        key={sample.id}
                        href={sample.imageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-11 h-11 rounded-lg overflow-hidden border border-zinc-800 hover:border-pink-500/60 shrink-0 bg-black block"
                        title={sample.title}
                      >
                        <img
                          src={sample.imageUrl}
                          alt={sample.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Project Brief / References (Optional)
                </label>
                <textarea
                  rows={3}
                  value={projectBrief}
                  onChange={(e) => setProjectBrief(e.target.value)}
                  placeholder="Share band name, album title, reference links, dimensions, or deadline notes..."
                  className="w-full px-3 py-2 bg-black/60 border border-zinc-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="bg-black/50 border border-zinc-800 rounded-xl p-3.5 space-y-1.5 text-xs font-mono">
                <div className="flex justify-between text-zinc-300">
                  <span>Fixed Package Total</span>
                  <strong className="text-white tabular-nums">{formatPackageMoney(orderingPackage.price_cents, orderingPackage.currency)}</strong>
                </div>
                <div className="flex justify-between text-zinc-400 text-[11px]">
                  <span>Creative Net Payout (92.23% upon dual delivery confirmation)</span>
                  <span className="text-emerald-400 tabular-nums">
                    {formatPackageMoney(computeCreativeNetCents(orderingPackage.price_cents), orderingPackage.currency)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOrderingPackage(null)}
                  className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOrder}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <DollarSign className="w-4 h-4" />
                  {submittingOrder ? 'Opening Stripe Checkout...' : 'Order via Stripe Checkout'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EMBARGO-AWARE PUBLISH TO VERIFIED PORTFOLIO MODAL */}
      <EmbargoPortfolioModal
        isOpen={Boolean(portfolioOrderTarget)}
        userId={currentUserId || 'creative'}
        initialTitle={portfolioOrderTarget?.package_title || ''}
        initialClient={portfolioOrderTarget?.buyer_name || 'Verified Client'}
        initialMediaUrl={portfolioOrderTarget?.delivery_url || ''}
        verifiedOrderId={portfolioOrderTarget?.id}
        onClose={() => setPortfolioOrderTarget(null)}
        triggerNotification={notify}
        onPublish={async (submission: PublishPortfolioSubmission) => {
          const newItem = {
            id: generateUUID(),
            title: submission.title,
            subtitle: `Verified Order · Client: ${submission.client}`,
            client: submission.client,
            year: String(new Date().getFullYear()),
            imageUrl: submission.mediaUrl,
            mediaType: /\.(mp4|webm|mov)(\?|$)/i.test(submission.mediaUrl)
              ? 'video'
              : /\.(mp3|wav|ogg|flac)(\?|$)/i.test(submission.mediaUrl)
                ? 'audio'
                : 'image',
            embargo_until: submission.embargoUntil,
            verified_order_id: submission.verifiedOrderId || portfolioOrderTarget?.id || null,
            verified_badge: true,
          };

          window.dispatchEvent(
            new CustomEvent('nexus_creative_publish_verified_portfolio', {
              detail: { item: newItem },
            })
          );

          try {
            const supabase = getSupabase();
            if (supabase && currentUserId) {
              const { data: profRow } = await supabase
                .from('profiles')
                .select('creative_metadata')
                .eq('id', currentUserId)
                .maybeSingle();
              const existingMeta = (profRow as any)?.creative_metadata || {};
              const existingGallery = Array.isArray(existingMeta.gallery_items) ? existingMeta.gallery_items : [];
              const nextGallery = [newItem, ...existingGallery.filter((g: any) => g.id !== newItem.id)];

              await executeWithSchemaResilience(
                async (p) => supabase.from('profiles').update(p).eq('id', currentUserId),
                { creative_metadata: { ...existingMeta, gallery_items: nextGallery } }
              );
              await executeWithSchemaResilience(
                async (p) => supabase.from('creatives').update(p).or(`creator_id.eq.${currentUserId},user_id.eq.${currentUserId}`),
                { gallery_items: nextGallery }
              );
              invalidateCreativeProfileCache(currentUserId);
            }
          } catch (_) {}

          if (portfolioOrderTarget?.id) {
            setPublishedOrderIds((prev) =>
              prev.includes(portfolioOrderTarget.id) ? prev : [...prev, portfolioOrderTarget.id]
            );
          }
          notify(
            submission.embargoUntil
              ? `Saved "${submission.title}" to Verified Portfolio (Embargoed until ${submission.embargoUntil}).`
              : `Published "${submission.title}" to your Verified Portfolio.`
          );
        }}
      />
    </div>
  );
};

export default CreativeServicePackagesView;
