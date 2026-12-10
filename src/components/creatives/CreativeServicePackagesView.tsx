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
} from 'lucide-react';
import { authFetch, getApiEndpoint } from '../../utils/apiConfig';
import { compressImageViaCanvas, MAX_UPLOAD_SIZE_BYTES } from '../../lib/uploadGuard';
import { getSupabase } from '../../supabase';
import { EmbargoPortfolioModal, PublishPortfolioSubmission } from '../portals/Creative/CreativeWorkflowPanels';
import { executeWithSchemaResilience, generateUUID } from '../../services/schemaResilienceService';
import { invalidateCreativeProfileCache } from '../../services/creativeService';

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

export interface CreativeServicePackage {
  id: string;
  creative_id: string;
  owner_user_id: string;
  creative_name: string;
  title: string;
  category: string;
  description?: string | null;
  price_cents: number;
  turnaround_days: number;
  revisions_included: number;
  cover_image_url?: string | null;
  is_active: boolean;
  orders_count?: number;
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
  order_id: string;
  project_brief?: string | null;
  delivery_url?: string | null;
  status: 'awaiting_payment' | 'funded' | 'delivered' | 'completed' | 'disputed' | 'cancelled';
  creative_confirmed_delivery_at?: string | null;
  buyer_confirmed_delivery_at?: string | null;
  released_at?: string | null;
  created_at?: string;
}

export interface CreativeServicePackagesViewProps {
  mode?: 'marketplace' | 'manage';
  currentUserId?: string;
  isCreativeUser?: boolean;
  buyerName?: string;
  onNotify?: (msg: string) => void;
}

function formatDollars(cents: number): string {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
}

function computeCreativeNetCents(grossCents: number): number {
  const fee = Math.round(grossCents * 0.0777);
  return Math.max(0, grossCents - fee);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode compressed image.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image.'));
    reader.readAsDataURL(blob);
  });
}

const ORDER_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  awaiting_payment: {
    label: 'Awaiting Payment',
    className: 'bg-zinc-900 text-zinc-400 border-zinc-700',
  },
  funded: {
    label: 'Funded — In Production',
    className: 'bg-[#A855F7]/15 text-purple-300 border-[#A855F7]/40',
  },
  delivered: {
    label: 'Awaiting Dual Confirmation',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  completed: {
    label: 'Completed & Payout Released',
    className: 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/40',
  },
  disputed: {
    label: 'Disputed',
    className: 'bg-[#E11D48]/15 text-rose-300 border-[#E11D48]/40',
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
  buyerName,
  onNotify,
}) => {
  const [subView, setSubView] = useState<'packages' | 'orders'>('packages');
  const [selectedCategory, setSelectedCategory] = useState<string>('Everything');
  const [packages, setPackages] = useState<CreativeServicePackage[]>([]);
  const [orders, setOrders] = useState<CreativePackageOrder[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Publish modal state
  const [publishModalOpen, setPublishModalOpen] = useState<boolean>(false);
  const [title, setTitle] = useState<string>('');
  const [category, setCategory] = useState<string>('Logo Design');
  const [price, setPrice] = useState<string>('250');
  const [turnaroundDays, setTurnaroundDays] = useState<string>('5');
  const [revisionsIncluded, setRevisionsIncluded] = useState<string>('2');
  const [description, setDescription] = useState<string>('');
  const [coverImageUrl, setCoverImageUrl] = useState<string>('');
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

  const fetchPackages = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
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
        throw new Error(data?.error || 'Failed to load service packages.');
      }
      setPackages(Array.isArray(data.packages) ? data.packages : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load service packages.');
    } finally {
      setLoading(false);
    }
  }, [mode, selectedCategory]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authFetch(getApiEndpoint('/api/creative-package-orders'));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load package orders.');
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load package orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subView === 'packages') {
      fetchPackages();
    } else {
      fetchOrders();
    }
  }, [subView, fetchPackages, fetchOrders]);

  const grossPublishPreviewCents = useMemo(() => {
    const val = Number(price);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0;
  }, [price]);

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
      const res = await authFetch(getApiEndpoint('/api/creative-packages'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          category,
          price: Number(price),
          turnaroundDays: Number(turnaroundDays),
          revisionsIncluded: Number(revisionsIncluded),
          description: description.trim(),
          coverImageUrl: coverImageUrl.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to publish service package.');
      }
      notify(`Published "${data.package?.title || title}" to Service Packages.`);
      setPublishModalOpen(false);
      setTitle('');
      setDescription('');
      setCoverImageUrl('');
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
      notify(pkg.is_active ? 'Package paused.' : 'Package activated.');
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
        notify('Both sides confirmed delivery — 92.23% net payout released to the creative!');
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
    <div className="w-full space-y-5 text-zinc-100">
      {/* Header Banner */}
      <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#A855F7]/15 border border-[#A855F7]/40 text-[#A855F7]">
              <Package className="w-4 h-4" />
            </span>
            <h3 className="text-base sm:text-lg font-mono font-black uppercase tracking-wider text-white">
              {mode === 'manage' ? 'Your Fixed-Scope Service Packages' : 'Productized Creative Service Packages'}
            </h3>
          </div>
          <p className="text-xs text-zinc-400 max-w-2xl">
            1-click fixed-price gigs alongside custom day-rate quotes. Checkout locks protected funds and releases 92.23% net (7.77% platform fee) once both sides confirm file delivery.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {(mode === 'manage' || isCreativeUser) && (
            <button
              type="button"
              onClick={() => setPublishModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-[#A855F7] hover:bg-purple-500 text-white text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              Publish Service Package
            </button>
          )}
          <button
            type="button"
            onClick={() => (subView === 'packages' ? fetchPackages() : fetchOrders())}
            disabled={loading}
            className="p-2 rounded-xl bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
            title="Refresh packages"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#00ffcc]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Sub-view Switcher: Catalog vs Active Orders */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('packages')}
            className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
              subView === 'packages'
                ? 'bg-[#A855F7]/20 text-purple-300 border border-[#A855F7]/50'
                : 'bg-[#18181b] text-zinc-400 border border-zinc-800 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            {mode === 'manage' ? 'My Published Packages' : 'Browse Packages'}
          </button>
          <button
            type="button"
            onClick={() => setSubView('orders')}
            className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
              subView === 'orders'
                ? 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/40'
                : 'bg-[#18181b] text-zinc-400 border border-zinc-800 hover:text-white'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            Package Orders & Delivery
          </button>
        </div>

        <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-wider">
          7.77% Platform Fee • 92.23% Net Creative Payout
        </span>
      </div>

      {errorMsg && (
        <div className="bg-[#E11D48]/10 border border-[#E11D48]/40 rounded-xl px-4 py-3 text-xs font-mono text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#E11D48]" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* VIEW 1: SERVICE PACKAGES CATALOG */}
      {subView === 'packages' && (
        <div className="space-y-4">
          {/* Category Filter Bar */}
          {mode !== 'manage' && (
            <div className="flex flex-wrap gap-1.5 bg-[#121216] border border-zinc-800 rounded-xl p-2">
              {CREATIVE_PACKAGE_FILTER_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A855F7] text-white'
                        : 'bg-[#18181b] text-zinc-400 hover:text-white border border-zinc-800'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-xs font-mono text-zinc-500">
              Loading creative service packages...
            </div>
          ) : packages.length === 0 ? (
            <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-8 text-center space-y-3">
              <Package className="w-7 h-7 text-zinc-600 mx-auto" />
              <div className="text-sm font-mono font-bold text-zinc-300 uppercase">
                {mode === 'manage'
                  ? 'No Published Service Packages Yet'
                  : `No Packages Found in "${selectedCategory}"`}
              </div>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                {mode === 'manage'
                  ? 'Publish fixed-scope packages (logos, album covers, lyric videos, stem mastering) so bands and promoters can order in 1 click.'
                  : 'Try switching to "Everything" or check back as verified creatives publish fixed-scope gigs.'}
              </p>
              {(mode === 'manage' || isCreativeUser) && (
                <button
                  type="button"
                  onClick={() => setPublishModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-[#A855F7] text-white text-xs font-mono font-black uppercase cursor-pointer"
                >
                  Publish Your First Package
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {packages.map((pkg) => {
                const isOwner = currentUserId && String(pkg.owner_user_id) === String(currentUserId);
                const netCents = computeCreativeNetCents(pkg.price_cents);

                return (
                  <div
                    key={pkg.id}
                    className="bg-[#18181b] border border-zinc-800 hover:border-[#A855F7]/50 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors"
                  >
                    <div>
                      {/* Cover Art */}
                      <div className="relative h-40 bg-[#09090b] border-b border-zinc-800 overflow-hidden">
                        {pkg.cover_image_url ? (
                          <img
                            src={pkg.cover_image_url}
                            alt={pkg.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#121216] via-[#18181b] to-[#1e122b] p-4 text-center">
                            <Sparkles className="w-6 h-6 text-[#A855F7] mb-1.5" />
                            <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-400">
                              {pkg.category}
                            </span>
                          </div>
                        )}
                        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/85 border border-[#A855F7]/40 text-[10px] font-mono font-bold uppercase text-purple-300">
                          {pkg.category}
                        </span>
                        {!pkg.is_active && (
                          <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-[#E11D48]/90 text-[10px] font-mono font-bold uppercase text-white">
                            Paused
                          </span>
                        )}
                      </div>

                      {/* Card Body */}
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                              {pkg.creative_name}
                            </div>
                            <h4 className="text-sm font-mono font-black text-white mt-0.5 leading-snug">
                              {pkg.title}
                            </h4>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-base font-mono font-black text-[#00ffcc]">
                              {formatDollars(pkg.price_cents)}
                            </div>
                            <div className="text-[9px] font-mono text-zinc-500 uppercase">
                              Fixed Scope
                            </div>
                          </div>
                        </div>

                        {pkg.description && (
                          <p className="text-xs text-zinc-400 line-clamp-2">{pkg.description}</p>
                        )}

                        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-[#09090b] border border-zinc-800/80 rounded-xl p-2.5">
                          <div className="flex items-center gap-1.5 text-zinc-300">
                            <Clock className="w-3.5 h-3.5 text-[#A855F7] shrink-0" />
                            <span>{pkg.turnaround_days}d turnaround</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-zinc-300">
                            <RefreshCw className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
                            <span>{pkg.revisions_included} revisions</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer Action */}
                    <div className="px-4 pb-4 pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2">
                      {mode === 'manage' || isOwner ? (
                        <>
                          <span className="text-[10px] font-mono text-zinc-500">
                            Net: <strong className="text-[#00ffcc]">{formatDollars(netCents)}</strong> •{' '}
                            {pkg.orders_count || 0} orders
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === pkg.id}
                              onClick={() => handleToggleActive(pkg)}
                              className="p-2 rounded-lg bg-[#09090b] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
                              title={pkg.is_active ? 'Pause package' : 'Activate package'}
                            >
                              {pkg.is_active ? (
                                <PauseCircle className="w-4 h-4 text-amber-400" />
                              ) : (
                                <PlayCircle className="w-4 h-4 text-[#00ffcc]" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === pkg.id}
                              onClick={() => handleDeletePackage(pkg)}
                              className="p-2 rounded-lg bg-[#09090b] hover:bg-[#E11D48]/20 border border-zinc-800 text-rose-400 cursor-pointer"
                              title="Delete package"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="text-[10px] font-mono text-zinc-500 flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#00ffcc]" />
                            Protected Payout
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setOrderingPackage(pkg);
                              setProjectBrief('');
                            }}
                            className="px-3.5 py-2 rounded-xl bg-[#00ffcc] hover:bg-teal-300 text-black text-xs font-mono font-black uppercase tracking-wider cursor-pointer transition-colors"
                          >
                            1-Click Order
                          </button>
                        </>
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
        <div className="space-y-4">
          {loading ? (
            <div className="py-12 text-center text-xs font-mono text-zinc-500">
              Loading package orders...
            </div>
          ) : orders.length === 0 ? (
            <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-8 text-center space-y-2">
              <FileCheck2 className="w-7 h-7 text-zinc-600 mx-auto" />
              <div className="text-sm font-mono font-bold text-zinc-300 uppercase">
                No Active Package Orders
              </div>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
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
                  className="bg-[#18181b] border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${badge.className}`}>
                          {badge.label}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400 uppercase">
                          {order.category} • {order.order_id}
                        </span>
                      </div>
                      <h4 className="text-sm font-mono font-black text-white">
                        {order.package_title}
                      </h4>
                      <div className="text-xs text-zinc-400">
                        Role:{' '}
                        <span className="text-zinc-200 font-semibold">
                          {isCreativeParty ? 'Creative Provider' : 'Ordering Band / Promoter'}
                        </span>
                        {order.buyer_name ? ` • Client: ${order.buyer_name}` : ''}
                      </div>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <div className="text-base font-mono font-black text-white">
                        {formatDollars(order.price_cents)}
                      </div>
                      <div className="text-[10px] font-mono text-[#00ffcc]">
                        Creative Net: {formatDollars(computeCreativeNetCents(order.price_cents))}
                      </div>
                    </div>
                  </div>

                  {order.project_brief && (
                    <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3 text-xs text-zinc-300">
                      <span className="text-[10px] font-mono uppercase text-zinc-500 block mb-1">
                        Project Brief
                      </span>
                      {order.project_brief}
                    </div>
                  )}

                  {/* Dual Confirmation Status Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
                    <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3 flex items-center justify-between">
                      <span className="text-zinc-400">Creative Delivery Confirmed</span>
                      {order.creative_confirmed_delivery_at ? (
                        <span className="text-[#00ffcc] flex items-center gap-1 font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed
                        </span>
                      ) : (
                        <span className="text-zinc-500">Pending</span>
                      )}
                    </div>
                    <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3 flex items-center justify-between">
                      <span className="text-zinc-400">Buyer Receipt Confirmed</span>
                      {order.buyer_confirmed_delivery_at ? (
                        <span className="text-[#00ffcc] flex items-center gap-1 font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed
                        </span>
                      ) : (
                        <span className="text-zinc-500">Pending</span>
                      )}
                    </div>
                  </div>

                  {order.delivery_url && (
                    <div className="flex items-center justify-between bg-[#09090b] border border-[#00ffcc]/30 rounded-xl px-3.5 py-2.5 text-xs font-mono">
                      <span className="text-zinc-300 truncate mr-3">
                        Delivered Files: {order.delivery_url}
                      </span>
                      <a
                        href={order.delivery_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#00ffcc] hover:underline flex items-center gap-1 shrink-0"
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
                          className="flex-1 px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-[#A855F7]"
                        />
                      )}
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => handleConfirmDelivery(order)}
                        className="px-4 py-2 rounded-xl bg-[#00ffcc] hover:bg-teal-300 text-black text-xs font-mono font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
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
                      <span className="text-[10px] font-mono text-zinc-400">
                        {publishedOrderIds.includes(order.id)
                          ? '✓ Published to your Verified Portfolio.'
                          : 'Showcase this completed order with optional release-date embargo protection.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPortfolioOrderTarget(order)}
                        className="px-3.5 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[10px] font-mono font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {publishedOrderIds.includes(order.id) ? 'Publish Another Piece' : 'Publish to Verified Portfolio'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* MODAL 1: PUBLISH FIXED-SCOPE SERVICE PACKAGE */}
      {publishModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPublishModalOpen(false)}
        >
          <div
            className="bg-[#121216] border border-zinc-800 rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#A855F7]" />
                <h4 className="text-sm font-mono font-black uppercase tracking-wider text-white">
                  Publish Fixed-Scope Service Package
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setPublishModalOpen(false)}
                className="p-1.5 rounded-lg bg-[#18181b] text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePublishPackage} className="p-5 space-y-4">
              <div>
                <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                  Package Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Brutal Hand-Drawn Death Metal Band Logo + Vector Pack"
                  className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                  >
                    {CREATIVE_PACKAGE_PUBLISH_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Fixed Price (USD) *
                  </label>
                  <input
                    type="number"
                    required
                    min={5}
                    max={25000}
                    step="1"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#00ffcc]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Turnaround Days *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={90}
                    value={turnaroundDays}
                    onChange={(e) => setTurnaroundDays(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Revisions Included *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={20}
                    value={revisionsIncluded}
                    onChange={(e) => setRevisionsIncluded(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                  Deliverables & Scope Notes
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="List exact file formats delivered (PNG, SVG, AI, 24-bit WAV, 4K MP4, etc.)."
                  className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Cover Preview Image (Upload or HTTPS URL)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={coverImageUrl}
                    onChange={(e) => setCoverImageUrl(e.target.value)}
                    placeholder="https://... or upload compressed cover art"
                    className="flex-1 px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                  />
                  <label className="px-3 py-2 rounded-xl bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-xs font-mono font-bold text-zinc-200 flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5 text-[#00ffcc]" />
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

              <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3 flex items-center justify-between text-xs font-mono">
                <span className="text-zinc-400">
                  Your 92.23% Net Payout:{' '}
                  <strong className="text-[#00ffcc]">
                    {formatDollars(computeCreativeNetCents(grossPublishPreviewCents))}
                  </strong>
                </span>
                <span className="text-zinc-500">7.77% platform fee</span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPublishModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#18181b] border border-zinc-800 text-xs font-mono text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing}
                  className="px-4 py-2 rounded-xl bg-[#A855F7] hover:bg-purple-500 text-white text-xs font-mono font-black uppercase tracking-wider cursor-pointer"
                >
                  {publishing ? 'Publishing...' : 'Publish Package'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: 1-CLICK ORDER PACKAGE CHECKOUT */}
      {orderingPackage && (
        <div
          className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setOrderingPackage(null)}
        >
          <div
            className="bg-[#121216] border border-zinc-800 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#00ffcc]" />
                <h4 className="text-sm font-mono font-black uppercase tracking-wider text-white">
                  1-Click Protected Package Order
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setOrderingPackage(null)}
                className="p-1.5 rounded-lg bg-[#18181b] text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmOrder} className="p-5 space-y-4">
              <div className="bg-[#18181b] border border-zinc-800 rounded-xl p-3.5 space-y-1">
                <div className="text-[10px] font-mono uppercase text-purple-300">
                  {orderingPackage.category} • {orderingPackage.creative_name}
                </div>
                <div className="text-sm font-mono font-black text-white">
                  {orderingPackage.title}
                </div>
                <div className="text-xs font-mono text-zinc-400">
                  {orderingPackage.turnaround_days}-day turnaround • {orderingPackage.revisions_included} revisions included
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                  Project Brief / References (Optional)
                </label>
                <textarea
                  rows={3}
                  value={projectBrief}
                  onChange={(e) => setProjectBrief(e.target.value)}
                  placeholder="Share band name, album title, reference links, dimensions, or deadline notes..."
                  className="w-full px-3 py-2 bg-[#09090b] border border-zinc-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#00ffcc]"
                />
              </div>

              <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3.5 space-y-1 text-xs font-mono">
                <div className="flex justify-between text-zinc-300">
                  <span>Fixed Package Total</span>
                  <strong className="text-white">{formatDollars(orderingPackage.price_cents)}</strong>
                </div>
                <div className="flex justify-between text-zinc-500 text-[11px]">
                  <span>Creative Net Payout (92.23% upon dual delivery confirmation)</span>
                  <span className="text-[#00ffcc]">
                    {formatDollars(computeCreativeNetCents(orderingPackage.price_cents))}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOrderingPackage(null)}
                  className="px-4 py-2 rounded-xl bg-[#18181b] border border-zinc-800 text-xs font-mono text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOrder}
                  className="px-4 py-2 rounded-xl bg-[#00ffcc] hover:bg-teal-300 text-black text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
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
            subtitle: `Verified Order • Client: ${submission.client}`,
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

          // Notify CreativeDashboardViewV2 if mounted
          window.dispatchEvent(
            new CustomEvent('nexus_creative_publish_verified_portfolio', {
              detail: { item: newItem },
            })
          );

          // Also persist directly to Supabase creative metadata & creatives.gallery_items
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
              ? `🔒 Saved "${submission.title}" to Verified Portfolio (Embargoed until ${submission.embargoUntil}).`
              : `✨ Published "${submission.title}" to your Verified Portfolio!`
          );
        }}
      />
    </div>
  );
};

export default CreativeServicePackagesView;
