import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Search,
  Plus,
  Trash2,
  Star,
  Mail,
  Phone,
  MapPin,
  ThumbsUp,
  Heart,
  MessageSquare,
  Ban,
  AlertTriangle,
  AlertCircle,
  Printer,
  X,
  Camera,
  Image as ImageIcon,
  Eye,
  Check,
  Copy,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { InventoryItem } from '../../../types';
import { getSupabase } from '../../../supabase';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';
import {
  MerchPrinterRecord,
  StagedPrinterAssignment,
  loadLocalMerchPrinters,
  saveLocalMerchPrinters,
  fetchCloudMerchPrinters,
  mergeCloudPrintersWithLocal,
  upsertMerchPrinterToCloud,
  deleteMerchPrinterFromCloud,
  isPrinterOnTourRoute,
  loadScopedCreativeAlliances,
  loadStagedAlliancePrinters,
  persistStagedAlliancePrinterAssignment,
  resolveSpecialtyForInventoryItem,
  buildReorderQuoteBrief,
  consumePendingPrinterReorderIntent,
} from '../../../services/merchPrintersService';

export type MerchandisePrintersVariant = 'band' | 'label' | 'promoter' | 'creative';

interface MerchandisePrintersViewProps {
  onBack?: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  inventory?: InventoryItem[];
  variant?: MerchandisePrintersVariant;
  userId?: string | null;
  tourRouteCities?: string[];
  initialReorderItem?: InventoryItem | null;
}

const PRESET_WORK_PHOTOS = [
  {
    name: 'Heavy Vintage Tee',
    url: 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?w=500&auto=format&fit=crop&q=60',
  },
  {
    name: 'Logo Pull-over Hoodie',
    url: 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?w=500&auto=format&fit=crop&q=60',
  },
  {
    name: 'Custom Colored Vinyl Record',
    url: 'https://images.unsplash.com/photo-1603048588665-791ca8aea617?w=500&auto=format&fit=crop&q=60',
  },
  {
    name: 'Die-cut Holographic Stickers',
    url: 'https://images.unsplash.com/photo-1572375995301-3b188a101c40?w=500&auto=format&fit=crop&q=60',
  },
  {
    name: 'Embroidered Dad Hat / Cap',
    url: 'https://images.unsplash.com/photo-1588850561407-ed78c282e89b?w=500&auto=format&fit=crop&q=60',
  },
];

const INITIAL_NEW_PRINTER_FORM = {
  name: '',
  company_name: '',
  email: '',
  phone: '',
  notes: '',
  price_range: 'moderate' as 'budget' | 'moderate' | 'premium',
  rating: '5.0',
  region: '',
  specialties: '',
  offers_dtg: false,
  offers_dtf: false,
  max_screen_colors: 6,
};

export default function MerchandisePrintersView({
  onBack,
  triggerNotification,
  addLog,
  inventory = [],
  variant = 'band',
  userId = null,
  tourRouteCities = [],
  initialReorderItem = null,
}: MerchandisePrintersViewProps) {
  const isLabel = variant === 'label';
  const theme = useMemo(
    () => resolveObsidianWorkspaceTheme(variant, variant),
    [variant]
  );

  const resolvedTourRoute = useMemo(
    () =>
      (Array.isArray(tourRouteCities) ? tourRouteCities : [])
        .map((city) => String(city || '').trim())
        .filter(Boolean),
    [tourRouteCities]
  );

  // Resolved owner/user ID for scoped storage (Creative Alliances & staged assignments)
  const [resolvedUserId, setResolvedUserId] = useState<string | null>(userId);

  // Canonical printer contacts state
  const [printers, setPrinters] = useState<MerchPrinterRecord[]>(() =>
    loadLocalMerchPrinters()
  );

  // New Printer form states
  const [showAddPrinterForm, setShowAddPrinterForm] = useState(false);
  const [newPrinter, setNewPrinter] = useState(INITIAL_NEW_PRINTER_FORM);

  // Filter and view state variables
  const [printerSearchQuery, setPrinterSearchQuery] = useState('');
  const [printerSpecialtyFilter, setPrinterSpecialtyFilter] = useState('All');
  const [printerPriceFilter, setPrinterPriceFilter] = useState('All');
  const [printerTechFilter, setPrinterTechFilter] = useState<'All' | 'screen' | 'digital'>('All');
  const [printerSortBy, setPrinterSortBy] = useState<'rating' | 'likes' | 'name' | 'proximity'>('rating');
  const [printerViewMode, setPrinterViewMode] = useState<'active' | 'blacklisted' | 'all'>('active');

  // Expanded views
  const [expandedPrinterId, setExpandedPrinterId] = useState<string | null>(null);
  const [blacklistingId, setBlacklistingId] = useState<string | null>(null);
  const [blacklistNotes, setBlacklistNotes] = useState('');
  const [newReviewForm, setNewReviewForm] = useState({ name: '', text: '', rating: 5 });

  // Crowd-sourced photo gallery states
  const [printerActiveTabs, setPrinterActiveTabs] = useState<Record<string, 'reviews' | 'gallery'>>({});
  const [activeLightboxPhoto, setActiveLightboxPhoto] = useState<{ printerId: string; photo: any } | null>(null);
  const [showAddWorkFormId, setShowAddWorkFormId] = useState<string | null>(null);
  const [failedImageUrls, setFailedImageUrls] = useState<Record<string, true>>({});
  const [newWorkForm, setNewWorkForm] = useState({
    submittedBy: '',
    description: '',
    urlType: 'preset' as 'preset' | 'custom',
    presetIdx: 0,
    customUrl: '',
  });

  // Reorder / Quick Quote wizard state
  const [reorderItem, setReorderItem] = useState<InventoryItem | null>(() => initialReorderItem || null);
  const [reorderQuantity, setReorderQuantity] = useState<number>(() => initialReorderItem?.initial_batch_size || 100);
  const [reorderFormatSpec, setReorderFormatSpec] = useState<string>(() =>
    String(initialReorderItem?.item_type || '').trim()
  );
  const [reorderPrintColors, setReorderPrintColors] = useState<string>('');
  const [reorderDeadlineDate, setReorderDeadlineDate] = useState<string>('');
  const [copiedQuoteBrief, setCopiedQuoteBrief] = useState<boolean>(false);
  const [selectedPrinterForReorder, setSelectedPrinterForReorder] = useState<MerchPrinterRecord | null>(() => {
    if (!initialReorderItem) return null;
    const active = printers.filter((p) => !p.blacklisted);
    return active.length > 0 ? active[0] : null;
  });
  const [reorderDraftNotes, setReorderDraftNotes] = useState<string>(() => {
    if (!initialReorderItem) return '';
    const active = printers.filter((p) => !p.blacklisted);
    return buildReorderQuoteBrief({
      itemName: initialReorderItem.name || 'Merch Item',
      remainingStock: (initialReorderItem.table_stock || 0) + (initialReorderItem.van_stock || 0),
      quantity: initialReorderItem.initial_batch_size || 100,
      supplierName: active[0]?.company_name,
      formatSpec: String(initialReorderItem.item_type || '').trim(),
    });
  });

  // Scoped Creative Alliance routing state
  const [stagingAlliancePrinterId, setStagingAlliancePrinterId] = useState<string | null>(null);
  const [selectedAllianceId, setSelectedAllianceId] = useState<string>('');
  const [alliances, setAlliances] = useState<any[]>(() =>
    loadScopedCreativeAlliances(userId)
  );
  const [stagedAssignments, setStagedAssignments] = useState<StagedPrinterAssignment[]>(() =>
    loadStagedAlliancePrinters(userId)
  );

  const markImageFailed = useCallback((url?: string) => {
    if (!url) return;
    setFailedImageUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  // Resolve active user ID from session if not passed as a prop, and refresh scoped alliances/staging
  useEffect(() => {
    let active = true;
    const syncScopedData = async () => {
      let uid = userId || null;
      if (!uid) {
        try {
          const sb = getSupabase();
          const res = await sb?.auth?.getSession?.();
          uid = res?.data?.session?.user?.id || null;
        } catch {
          uid = null;
        }
      }
      if (!active) return;
      setResolvedUserId(uid);
      setAlliances(loadScopedCreativeAlliances(uid));
      setStagedAssignments(loadStagedAlliancePrinters(uid));
    };
    syncScopedData();
    return () => {
      active = false;
    };
  }, [userId]);

  // Synchronize cloud printers from verified public.vendor_printers table on mount
  useEffect(() => {
    let active = true;
    const loadFromCloud = async () => {
      const { rows, connected } = await fetchCloudMerchPrinters();
      if (!active) return;
      if (connected && rows.length > 0) {
        setPrinters((prev) => mergeCloudPrintersWithLocal(prev, rows));
        addLog('[CLOUD SUCCESS] Loaded live community-driven production printer database.');
      }
    };
    loadFromCloud();
    return () => {
      active = false;
    };
  }, [addLog]);

  // Persist normalized printer changes locally
  useEffect(() => {
    saveLocalMerchPrinters(printers);
  }, [printers]);

  // Escape-key close handler for Reorder and Lightbox modals
  useEffect(() => {
    if (!reorderItem && !activeLightboxPhoto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (activeLightboxPhoto) {
        setActiveLightboxPhoto(null);
      } else if (reorderItem) {
        setReorderItem(null);
        setSelectedPrinterForReorder(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [reorderItem, activeLightboxPhoto]);

  const isLow10Percent = (item: InventoryItem) => {
    const total = (item.table_stock || 0) + (item.van_stock || 0);
    const limit = Math.ceil(0.1 * (item.initial_batch_size || 100));
    return total <= limit;
  };

  const handleStageAlliance = (printer: MerchPrinterRecord) => {
    const matchedAlliance = alliances.find(
      (a) => String(a?.id || '') === String(selectedAllianceId)
    );
    const allianceId = matchedAlliance ? String(matchedAlliance.id) : 'standalone_run';
    const allianceName = matchedAlliance
      ? String(matchedAlliance.project_name || matchedAlliance.id)
      : 'Standalone Merch Run';

    const { allAssignments } = persistStagedAlliancePrinterAssignment(
      {
        allianceId,
        allianceName,
        printer,
      },
      resolvedUserId
    );
    setStagedAssignments(allAssignments);
    setAlliances(loadScopedCreativeAlliances(resolvedUserId));

    triggerNotification(
      `Staged "${allianceName}" production specs with ${printer.company_name}.`
    );
    addLog(
      `Staged layout assets & separation specs for "${allianceName}" to ${printer.company_name}`
    );
    setStagingAlliancePrinterId(null);
    setSelectedAllianceId('');
  };

  const handleTriggerReorder = useCallback(
    (item: InventoryItem, prefilterSpecialty = false) => {
      const batchQty = item.initial_batch_size || 100;
      const remaining = (item.table_stock || 0) + (item.van_stock || 0);
      const defaultFormat = String(item.item_type || '').trim();
      const activePool = printers.filter((p) => !p.blacklisted);

      let chosenPool = activePool;
      if (prefilterSpecialty) {
        const inferred = resolveSpecialtyForInventoryItem(item);
        if (inferred !== 'All') {
          const specLower = inferred.toLowerCase();
          const matching = activePool.filter((p) =>
            p.specialties?.some((s) => {
              const lowerS = s.toLowerCase();
              return lowerS.includes(specLower) || specLower.includes(lowerS);
            })
          );
          if (matching.length > 0) {
            setPrinterSpecialtyFilter(inferred);
            chosenPool = matching;
          }
        }
      }

      const defaultPrinter = chosenPool.length > 0 ? chosenPool[0] : activePool[0] || null;
      setReorderItem(item);
      setReorderQuantity(batchQty);
      setReorderFormatSpec(defaultFormat);
      setReorderPrintColors('');
      setReorderDeadlineDate('');
      setCopiedQuoteBrief(false);
      setSelectedPrinterForReorder(defaultPrinter);
      setReorderDraftNotes(
        buildReorderQuoteBrief({
          itemName: item?.name || 'Merch Item',
          remainingStock: remaining,
          quantity: batchQty,
          supplierName: defaultPrinter?.company_name,
          formatSpec: defaultFormat,
        })
      );
    },
    [printers]
  );

  // Consume contextual low-stock restock handoff from InventoryView (prop or session intent)
  useEffect(() => {
    const handedOff = initialReorderItem || (consumePendingPrinterReorderIntent() as InventoryItem | null);
    if (!handedOff) return;
    handleTriggerReorder(handedOff, true);
  }, [initialReorderItem]);

  const rebuildReorderBrief = (
    item: InventoryItem,
    overrides: {
      quantity?: number;
      supplierName?: string;
      formatSpec?: string;
      printColors?: string;
      deadlineDate?: string;
    } = {}
  ) => {
    const remaining = (item.table_stock || 0) + (item.van_stock || 0);
    setReorderDraftNotes(
      buildReorderQuoteBrief({
        itemName: item.name || 'Merch Item',
        remainingStock: remaining,
        quantity: overrides.quantity ?? reorderQuantity,
        supplierName: overrides.supplierName ?? selectedPrinterForReorder?.company_name,
        formatSpec: overrides.formatSpec ?? reorderFormatSpec,
        printColors: overrides.printColors ?? reorderPrintColors,
        deadlineDate: overrides.deadlineDate ?? reorderDeadlineDate,
      })
    );
  };

  const handleCopyQuoteBrief = async () => {
    if (!reorderItem) return;
    const subjectLine = `Subject: Urgent Re-order Request — ${reorderItem.name}`;
    const fullText = `${subjectLine}\n\n${reorderDraftNotes}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullText);
      } else if (typeof document !== 'undefined') {
        const helper = document.createElement('textarea');
        helper.value = fullText;
        helper.setAttribute('readonly', 'true');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      setCopiedQuoteBrief(true);
      setTimeout(() => setCopiedQuoteBrief(false), 2200);
      addLog(
        `Copied quote brief for ${reorderQuantity}x "${reorderItem.name}"${
          selectedPrinterForReorder ? ` (${selectedPrinterForReorder.company_name})` : ''
        }.`
      );
      triggerNotification('Quote brief copied — paste into Gmail, WhatsApp, or DMs.');
    } catch {
      triggerNotification('Could not access clipboard — select and copy the draft text manually.');
    }
  };

  const handleAddPrinter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPrinter.name.trim() || !newPrinter.company_name.trim()) {
      triggerNotification('Please enter both Representative Name and Company Name.');
      return;
    }

    const parsedMaxColors = Number(newPrinter.max_screen_colors);
    const createdPrinter: MerchPrinterRecord = {
      id: `printer_${Date.now()}`,
      name: newPrinter.name.trim(),
      company_name: newPrinter.company_name.trim(),
      email: newPrinter.email.trim() || 'orders@example.com',
      phone: newPrinter.phone.trim(),
      notes: newPrinter.notes.trim(),
      rating: parseFloat(newPrinter.rating) || 5.0,
      price_range: newPrinter.price_range,
      region: newPrinter.region.trim(),
      specialties: newPrinter.specialties
        ? newPrinter.specialties
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : ['Screenprint'],
      likes: 1,
      liked_by_user: false,
      offers_dtg: Boolean(newPrinter.offers_dtg),
      offers_dtf: Boolean(newPrinter.offers_dtf),
      max_screen_colors:
        Number.isFinite(parsedMaxColors) && parsedMaxColors >= 0
          ? Math.min(16, Math.round(parsedMaxColors))
          : 6,
      reviews: [],
      finished_works: [],
    };

    setPrinters((prev) => [...prev, createdPrinter]);
    void upsertMerchPrinterToCloud(createdPrinter);
    setNewPrinter(INITIAL_NEW_PRINTER_FORM);
    setShowAddPrinterForm(false);
    triggerNotification('New community production printer registered successfully.');
    addLog(
      `Registered custom production printer: "${createdPrinter.company_name}" (${createdPrinter.name})`
    );
  };

  const handleDeletePrinter = async (printerId: string) => {
    setPrinters((prev) => prev.filter((p) => p.id !== printerId));
    await deleteMerchPrinterFromCloud(printerId);
    triggerNotification('Custom printer removed from local directory.');
  };

  const handleToggleLikePrinter = (printerId: string) => {
    setPrinters((prevPrinters) =>
      prevPrinters.map((p) => {
        if (p.id === printerId) {
          const isUpvoted = !p.liked_by_user;
          const updated: MerchPrinterRecord = {
            ...p,
            liked_by_user: isUpvoted,
            likes: isUpvoted ? (p.likes || 0) + 1 : Math.max(0, (p.likes || 0) - 1),
          };
          void upsertMerchPrinterToCloud(updated);
          return updated;
        }
        return p;
      })
    );
  };

  const handleAddReview = (e: React.FormEvent, printerId: string) => {
    e.preventDefault();
    if (!newReviewForm.name.trim() || !newReviewForm.text.trim()) return;

    setPrinters((prevPrinters) =>
      prevPrinters.map((p) => {
        if (p.id === printerId) {
          const currentReviews = p.reviews || [];
          const newReviewObj = {
            name: newReviewForm.name.trim(),
            rating: newReviewForm.rating,
            text: newReviewForm.text.trim(),
            date: new Date().toISOString().split('T')[0],
          };
          const updatedReviews = [newReviewObj, ...currentReviews];
          const sum = updatedReviews.reduce((acc, r) => acc + r.rating, 0);
          const avg = Math.round((sum / updatedReviews.length) * 10) / 10;

          const updated: MerchPrinterRecord = {
            ...p,
            rating: avg,
            reviews: updatedReviews,
          };
          void upsertMerchPrinterToCloud(updated);
          triggerNotification('Added verification feedback.');
          return updated;
        }
        return p;
      })
    );

    setNewReviewForm({ name: '', text: '', rating: 5 });
  };

  const handleLikeFinishedWork = (printerId: string, workId: string) => {
    setPrinters((prevPrinters) =>
      prevPrinters.map((p) => {
        if (p.id === printerId) {
          const finished_works = p.finished_works || [];
          const updated_works = finished_works.map((work) =>
            work.id === workId ? { ...work, likes: (work.likes || 0) + 1 } : work
          );
          const updated: MerchPrinterRecord = {
            ...p,
            finished_works: updated_works,
          };
          void upsertMerchPrinterToCloud(updated);
          return updated;
        }
        return p;
      })
    );
  };

  const handleAddFinishedWork = (e: React.FormEvent, printerId: string) => {
    e.preventDefault();
    if (!newWorkForm.submittedBy.trim() || !newWorkForm.description.trim()) {
      triggerNotification('Please specify both Submitter/Band and Work Description.');
      return;
    }

    const imgUrl =
      newWorkForm.urlType === 'preset'
        ? PRESET_WORK_PHOTOS[newWorkForm.presetIdx]?.url
        : newWorkForm.customUrl.trim();

    if (!imgUrl) {
      triggerNotification('Please enter a custom photo web URL or choose a preset.');
      return;
    }

    setPrinters((prevPrinters) =>
      prevPrinters.map((p) => {
        if (p.id === printerId) {
          const currentWorks = p.finished_works || [];
          const newWorkObj = {
            id: `fw_${Date.now()}`,
            url: imgUrl,
            description: newWorkForm.description.trim(),
            submittedBy: newWorkForm.submittedBy.trim(),
            date: new Date().toISOString().split('T')[0],
            likes: 1,
          };
          const updated: MerchPrinterRecord = {
            ...p,
            finished_works: [newWorkObj, ...currentWorks],
          };
          void upsertMerchPrinterToCloud(updated);
          triggerNotification('Finished production proof logged.');
          addLog(
            `[GALLERY] Logged finished merch photo by "${newWorkForm.submittedBy.trim()}" to printer "${p.company_name}"`
          );
          return updated;
        }
        return p;
      })
    );

    setNewWorkForm({
      submittedBy: '',
      description: '',
      urlType: 'preset',
      presetIdx: 0,
      customUrl: '',
    });
    setShowAddWorkFormId(null);
  };

  const handleBlacklistPrinter = (printerId: string, reason: string) => {
    setPrinters((prevPrinters) =>
      prevPrinters.map((p) => {
        if (p.id === printerId) {
          const updated: MerchPrinterRecord = {
            ...p,
            blacklisted: true,
            blacklist_reason: reason.trim() || 'Flagged for dispatch or communication failures.',
          };
          void upsertMerchPrinterToCloud(updated);
          triggerNotification('Supplier blacklisted. Contact links locked.');
          addLog(`[BLACKLIST ACTIVE] Marked "${p.company_name}" as blocked. Reason: ${reason}`);
          return updated;
        }
        return p;
      })
    );

    setBlacklistingId(null);
    setBlacklistNotes('');
  };

  const handleUnblacklistPrinter = (printerId: string) => {
    setPrinters((prevPrinters) =>
      prevPrinters.map((p) => {
        if (p.id === printerId) {
          const updated: MerchPrinterRecord = {
            ...p,
            blacklisted: false,
            blacklist_reason: null,
          };
          void upsertMerchPrinterToCloud(updated);
          triggerNotification('Supplier restored to active directory.');
          addLog(`[BLACKLIST REMOVED] Cleared active blocks for "${p.company_name}"`);
          return updated;
        }
        return p;
      })
    );
  };

  const filteredPrinters = useMemo(() => {
    let result = [...printers];

    if (printerViewMode === 'active') {
      result = result.filter((p) => !p.blacklisted);
    } else if (printerViewMode === 'blacklisted') {
      result = result.filter((p) => !!p.blacklisted);
    }

    if (printerSearchQuery.trim()) {
      const q = printerSearchQuery.toLowerCase();
      result = result.filter(
        (p) =>
          (p.company_name || '').toLowerCase().includes(q) ||
          (p.name || '').toLowerCase().includes(q) ||
          (p.notes || '').toLowerCase().includes(q) ||
          (p.region || '').toLowerCase().includes(q) ||
          p.specialties?.some((s) => s.toLowerCase().includes(q))
      );
    }

    if (printerSpecialtyFilter !== 'All') {
      const spec = printerSpecialtyFilter.toLowerCase();
      result = result.filter((p) =>
        p.specialties?.some((s) => {
          const lowerS = s.toLowerCase();
          return lowerS.includes(spec) || spec.includes(lowerS);
        })
      );
    }

    if (printerPriceFilter !== 'All') {
      result = result.filter((p) => p.price_range === printerPriceFilter);
    }

    if (printerTechFilter !== 'All') {
      if (printerTechFilter === 'digital') {
        result = result.filter((p) => p.offers_dtg || p.offers_dtf);
      } else if (printerTechFilter === 'screen') {
        result = result.filter((p) => !p.offers_dtg && !p.offers_dtf);
      }
    }

    result.sort((a, b) => {
      if (printerSortBy === 'proximity') {
        const isAOnRoute = isPrinterOnTourRoute(a.region, resolvedTourRoute);
        const isBOnRoute = isPrinterOnTourRoute(b.region, resolvedTourRoute);
        if (isAOnRoute && !isBOnRoute) return -1;
        if (!isAOnRoute && isBOnRoute) return 1;
        return (b.rating || 0) - (a.rating || 0);
      }
      if (printerSortBy === 'rating') {
        return (b.rating || 0) - (a.rating || 0);
      }
      if (printerSortBy === 'likes') {
        return (b.likes || 0) - (a.likes || 0);
      }
      return (a.company_name || '').localeCompare(b.company_name || '');
    });

    return result;
  }, [
    printers,
    printerSearchQuery,
    printerSpecialtyFilter,
    printerPriceFilter,
    printerTechFilter,
    printerSortBy,
    printerViewMode,
    resolvedTourRoute,
  ]);

  const lowStockItems = useMemo(
    () => (Array.isArray(inventory) ? inventory.filter(isLow10Percent) : []),
    [inventory]
  );

  const inputBaseClass = `w-full bg-[#070709] border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 font-mono focus:outline-none transition-colors ${theme.focusBorder}`;
  const selectBaseClass = `w-full h-9 bg-[#070709] border border-white/[0.08] rounded-lg px-2.5 text-[11px] font-mono text-zinc-200 focus:outline-none cursor-pointer transition-colors ${theme.focusBorder}`;

  return (
    <div
      className={
        isLabel
          ? 'flex flex-col w-full bg-[#070709] text-white relative'
          : 'flex flex-col h-full bg-[#070709] text-white relative'
      }
    >
      {/* PAGE HEADER */}
      <header
        className={
          isLabel
            ? 'border-b border-white/[0.08] pb-5 pt-2 flex flex-col sm:flex-row sm:items-end justify-between gap-4 bg-[#070709]'
            : 'border-b border-white/[0.08] px-5 py-4 bg-[#0a0a0d] sticky top-0 z-30 flex flex-col sm:flex-row sm:items-center justify-between gap-3'
        }
      >
        <div className="flex items-start gap-3 min-w-0 text-left">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="mt-0.5 shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-white/[0.08] text-zinc-300 hover:text-white text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <div className="min-w-0 space-y-1">
            <h1 className="text-lg sm:text-xl font-display font-black text-white tracking-tight uppercase">
              {isLabel ? (
                <>
                  <span className={theme.text}>Merchandise &amp; Pressing</span> Suppliers
                </>
              ) : (
                <>
                  <span className={theme.text}>Merchandise</span> Printers Database
                </>
              )}
            </h1>
            <p className="text-zinc-400 font-mono text-[11px] max-w-2xl leading-relaxed">
              {isLabel
                ? 'Vetted pressing plants, CD/cassette duplicators, and merch print houses with verified community reviews and direct contact channels.'
                : 'A vetted directory of global merch print houses and pressing plants with crowd-verified ratings and direct contact channels.'}
            </p>
          </div>
        </div>
      </header>

      <div
        className={
          isLabel
            ? 'pt-5 pb-12 space-y-5'
            : 'flex-1 overflow-y-auto p-5 pb-16 space-y-5 scrollbar-barely-visible'
        }
      >
        {/* Low stock alerts panel */}
        {lowStockItems.length > 0 && (
          <section
            aria-label="Low Inventory Warnings"
            className="bg-[#0d0d11] border border-red-500/30 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-red-400">
              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wider font-mono tabular-nums">
                Low Inventory Warnings ({lowStockItems.length}{' '}
                {lowStockItems.length === 1 ? 'style requires' : 'styles require'} printing)
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed text-left">
              These styles are at 10% or below initial batch allocation. Draft a restock run with any active supplier below:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-40 overflow-y-auto scrollbar-barely-visible pr-1">
              {lowStockItems.map((item, idx) => {
                const totalSec = (item.table_stock || 0) + (item.van_stock || 0);
                const batchSize = item.initial_batch_size || 100;
                const pct = Math.round((totalSec / batchSize) * 100);
                return (
                  <div
                    key={`${item.id}-${idx}`}
                    className="flex items-center justify-between gap-2 bg-[#111116] p-3 rounded-xl border border-white/[0.06] hover:border-red-500/40 transition-colors"
                  >
                    <div className="text-left min-w-0">
                      <span className="text-xs text-white truncate block max-w-[200px] font-semibold">
                        {item?.name}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400 block tabular-nums">
                        Remaining: {totalSec} / {batchSize} ({pct}%)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTriggerReorder(item)}
                      className="shrink-0 bg-red-500/15 text-red-400 border border-red-500/35 hover:bg-red-600 hover:text-white font-mono font-bold text-[10px] px-3 py-1.5 rounded-lg uppercase transition-colors cursor-pointer"
                    >
                      Draft Order →
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Filters and searching controls bar */}
        <section
          aria-label="Search and Filter Controls"
          className="bg-[#0a0a0d] border border-white/[0.08] rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
            <span
              className={`text-xs font-mono uppercase tracking-widest font-bold text-left ${theme.text}`}
            >
              Search &amp; Filter Controls
            </span>
            <button
              type="button"
              onClick={() => setShowAddPrinterForm((prev) => !prev)}
              className={`w-full sm:w-auto justify-center font-mono font-bold text-[10px] px-3.5 py-2 rounded-lg uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${theme.ctaSolid}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddPrinterForm ? 'Close Recommender' : 'Recommend a Workshop'}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-4 sm:gap-5 items-center">
            <label className="flex items-center gap-2 cursor-pointer font-mono text-[10.5px] uppercase tracking-wider text-zinc-400 hover:text-white transition-colors select-none">
              <input
                type="checkbox"
                checked={printerTechFilter === 'screen'}
                onChange={() =>
                  setPrinterTechFilter((prev) => (prev === 'screen' ? 'All' : 'screen'))
                }
                className="sr-only"
              />
              <span
                className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] ${
                  printerTechFilter === 'screen'
                    ? `${theme.bgSoft} ${theme.border} ${theme.text}`
                    : 'bg-[#070709] border-white/[0.12] text-transparent'
                }`}
              >
                <Check className="w-2.5 h-2.5" />
              </span>
              <span>Traditional Screen</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer font-mono text-[10.5px] uppercase tracking-wider text-zinc-400 hover:text-white transition-colors select-none">
              <input
                type="checkbox"
                checked={printerTechFilter === 'digital'}
                onChange={() =>
                  setPrinterTechFilter((prev) => (prev === 'digital' ? 'All' : 'digital'))
                }
                className="sr-only"
              />
              <span
                className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] ${
                  printerTechFilter === 'digital'
                    ? `${theme.bgSoft} ${theme.border} ${theme.text}`
                    : 'bg-[#070709] border-white/[0.12] text-transparent'
                }`}
              >
                <Check className="w-2.5 h-2.5" />
              </span>
              <span>Digital Production (DTG / DTF)</span>
            </label>

            <div className="w-px h-4 bg-white/[0.08] hidden sm:block" />

            <button
              type="button"
              onClick={() =>
                setPrinterSortBy((prev) => (prev === 'proximity' ? 'rating' : 'proximity'))
              }
              aria-pressed={printerSortBy === 'proximity'}
              className={`font-mono text-[10.5px] uppercase tracking-wider font-bold transition-colors select-none flex items-center gap-1.5 cursor-pointer ${
                printerSortBy === 'proximity'
                  ? theme.text
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>
                Sort by Tour Route Proximity
                {resolvedTourRoute.length > 0 ? ` (${resolvedTourRoute.length})` : ''}
              </span>
            </button>
          </div>

          {printerSortBy === 'proximity' && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#070709] border border-white/[0.06] text-[10px] font-mono text-zinc-400">
              {resolvedTourRoute.length > 0 ? (
                <span className="truncate">
                  Matching upcoming tour stops:{' '}
                  <span className={theme.text}>{resolvedTourRoute.slice(0, 6).join(' · ')}</span>
                  {resolvedTourRoute.length > 6 ? ` +${resolvedTourRoute.length - 6} more` : ''}
                </span>
              ) : (
                <span>
                  No upcoming show cities scheduled yet — showing highest-rated workshops first.
                </span>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500 pointer-events-none" />
              <input
                type="text"
                aria-label="Search printers by name, region, or notes"
                placeholder="Search name, region, notes..."
                value={printerSearchQuery}
                onChange={(e) => setPrinterSearchQuery(e.target.value)}
                className={`${inputBaseClass} pl-9 h-9`}
              />
            </div>

            <div>
              <select
                aria-label="Filter by specialty"
                value={printerSpecialtyFilter}
                onChange={(e) => setPrinterSpecialtyFilter(e.target.value)}
                className={selectBaseClass}
              >
                <option value="All">All Specialties</option>
                <option value="Vinyl Pressing">Vinyl Pressing</option>
                <option value="CD / Cassette Duplication">CD / Cassette Duplication</option>
                <option value="T-Shirts, Hoodies, Shorts (Screen-print)">
                  T-Shirts, Hoodies, Shorts (Screen-print)
                </option>
                <option value="T-Shirts, Hoodies, Shorts (DTF/DTG)">
                  T-Shirts, Hoodies, Shorts (DTF/DTG)
                </option>
                <option value="Stickers (Standard/ Holographic)">
                  Stickers (Standard/ Holographic)
                </option>
                <option value="Vinyl Logo Stickers">Vinyl Logo Stickers</option>
                <option value="Sublimation (Wall Flags/ Accessories)">
                  Sublimation (Wall Flags/ Accessories)
                </option>
                <option value="Embroidery (Hats/ Patches)">Embroidery (Hats/ Patches)</option>
              </select>
            </div>

            <div>
              <select
                aria-label="Filter by pricing band"
                value={printerPriceFilter}
                onChange={(e) => setPrinterPriceFilter(e.target.value)}
                className={selectBaseClass}
              >
                <option value="All">All Pricing Bands</option>
                <option value="budget">$ Budget Supplier</option>
                <option value="moderate">$$ Moderate Rates</option>
                <option value="premium">$$$ Premium Boutique</option>
              </select>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <select
                aria-label="Sort suppliers"
                value={printerSortBy}
                onChange={(e) =>
                  setPrinterSortBy(
                    e.target.value as 'rating' | 'likes' | 'name' | 'proximity'
                  )
                }
                className={`${selectBaseClass} sm:flex-1 ${theme.text}`}
              >
                <option value="rating">Sort: High Rating ★</option>
                <option value="likes">Sort: Upvote Count</option>
                <option value="name">Sort: Shop A-Z</option>
                <option value="proximity">Sort: Tour Route Proximity</option>
              </select>

              <div
                role="tablist"
                aria-label="Supplier pool filter"
                className="flex bg-[#070709] p-1 rounded-lg border border-white/[0.08] h-9 items-center justify-around sm:justify-start gap-0.5"
              >
                {(['active', 'blacklisted', 'all'] as const).map((mode) => {
                  const selected = printerViewMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setPrinterViewMode(mode)}
                      className={`px-2.5 py-1 text-[9.5px] font-mono uppercase font-bold rounded-md transition-colors h-full flex items-center cursor-pointer border ${
                        selected
                          ? mode === 'blacklisted'
                            ? 'bg-red-500/15 text-red-400 border-red-500/35'
                            : `${theme.bgTint} ${theme.text} ${theme.border}`
                          : 'border-transparent text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      {mode === 'all' ? 'All' : mode === 'blacklisted' ? 'Blocks' : 'Active'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Inline recommender form */}
        <AnimatePresence>
          {showAddPrinterForm && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleAddPrinter}
              className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-5 space-y-4 text-left overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-white/[0.06] pb-2.5">
                <h2 className={`text-xs font-mono font-bold uppercase tracking-wider ${theme.text}`}>
                  Introduce Verified Production Supplier
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddPrinterForm(false)}
                  className="text-zinc-400 hover:text-white transition-colors cursor-pointer p-1 rounded-md hover:bg-white/[0.06]"
                  title="Close Form"
                  aria-label="Close Form"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    Representative Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newPrinter.name}
                    onChange={(e) => setNewPrinter((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. Liam Cross"
                    className={inputBaseClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    Company / Shop Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newPrinter.company_name}
                    onChange={(e) =>
                      setNewPrinter((prev) => ({ ...prev, company_name: e.target.value }))
                    }
                    placeholder="e.g. Silver Screen Press"
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    Email Dispatcher *
                  </label>
                  <input
                    type="email"
                    required
                    value={newPrinter.email}
                    onChange={(e) => setNewPrinter((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder="sales@silverscreen.com"
                    className={inputBaseClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    Phone Line
                  </label>
                  <input
                    type="text"
                    value={newPrinter.phone}
                    onChange={(e) => setNewPrinter((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="e.g. +1-512-555-0322"
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    Pricing Range
                  </label>
                  <select
                    value={newPrinter.price_range}
                    onChange={(e) =>
                      setNewPrinter((prev) => ({
                        ...prev,
                        price_range: e.target.value as 'budget' | 'moderate' | 'premium',
                      }))
                    }
                    className={selectBaseClass}
                  >
                    <option value="budget">$ Budget Rates</option>
                    <option value="moderate">$$ Moderate Rates</option>
                    <option value="premium">$$$ Boutique Premium</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    Initial Rating
                  </label>
                  <select
                    value={newPrinter.rating}
                    onChange={(e) => setNewPrinter((prev) => ({ ...prev, rating: e.target.value }))}
                    className={selectBaseClass}
                  >
                    <option value="5.0">5.0 ★ Excellent</option>
                    <option value="4.5">4.5 ★ Great choice</option>
                    <option value="4.0">4.0 ★ Trustworthy</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    Region / City
                  </label>
                  <input
                    type="text"
                    value={newPrinter.region}
                    onChange={(e) => setNewPrinter((prev) => ({ ...prev, region: e.target.value }))}
                    placeholder="e.g. Denver, CO"
                    className={`${inputBaseClass} h-9`}
                  />
                </div>
              </div>

              {/* Production capabilities (DTG, DTF, Max Screen Colors) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#111116] border border-white/[0.06] rounded-xl p-3">
                <label className="flex items-center gap-2 cursor-pointer font-mono text-[10.5px] uppercase tracking-wider text-zinc-300 select-none">
                  <input
                    type="checkbox"
                    checked={newPrinter.offers_dtg}
                    onChange={(e) =>
                      setNewPrinter((prev) => ({ ...prev, offers_dtg: e.target.checked }))
                    }
                    className="rounded border-white/[0.15] bg-[#070709] cursor-pointer"
                  />
                  <span>Offers DTG Printing</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-mono text-[10.5px] uppercase tracking-wider text-zinc-300 select-none">
                  <input
                    type="checkbox"
                    checked={newPrinter.offers_dtf}
                    onChange={(e) =>
                      setNewPrinter((prev) => ({ ...prev, offers_dtf: e.target.checked }))
                    }
                    className="rounded border-white/[0.15] bg-[#070709] cursor-pointer"
                  />
                  <span>Offers DTF Transfers</span>
                </label>

                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="new-printer-max-colors"
                    className="text-[10px] font-mono text-zinc-400 uppercase whitespace-nowrap"
                  >
                    Max Screen Colors
                  </label>
                  <input
                    id="new-printer-max-colors"
                    type="number"
                    min={0}
                    max={16}
                    value={newPrinter.max_screen_colors}
                    onChange={(e) =>
                      setNewPrinter((prev) => ({
                        ...prev,
                        max_screen_colors: Math.max(0, Math.min(16, parseInt(e.target.value, 10) || 0)),
                      }))
                    }
                    className="w-20 bg-[#070709] border border-white/[0.08] rounded-lg px-2 py-1 text-xs text-white font-mono tabular-nums text-center focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                  Specialty Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={newPrinter.specialties}
                  onChange={(e) =>
                    setNewPrinter((prev) => ({ ...prev, specialties: e.target.value }))
                  }
                  placeholder="e.g. T-Shirts, Hoodies, Shorts (Screen-print), Stickers (Standard/ Holographic)"
                  className={inputBaseClass}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono text-zinc-400 uppercase font-semibold block">
                  Community Notes
                </label>
                <textarea
                  value={newPrinter.notes}
                  onChange={(e) => setNewPrinter((prev) => ({ ...prev, notes: e.target.value }))}
                  rows={2}
                  placeholder="Heavy cotton stock weight options, 7-day tour emergency turnaround support, spot colors..."
                  className={inputBaseClass}
                />
              </div>

              <button
                type="submit"
                className={`w-full font-mono font-black text-xs py-2.5 rounded-lg uppercase tracking-wider transition-colors cursor-pointer ${theme.ctaSolid}`}
              >
                Register Supplier into Shared Pool
              </button>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Database List segment */}
        <section aria-label="Suppliers Directory" className="space-y-4">
          <div className="text-left border-b border-white/[0.06] pb-2 flex justify-between items-center">
            <span className="text-xs font-mono uppercase tracking-widest text-zinc-400 font-bold tabular-nums">
              Suppliers ({filteredPrinters.length})
            </span>
          </div>

          {filteredPrinters.length === 0 ? (
            <div className="text-center py-12 bg-[#0a0a0d] rounded-xl border border-dashed border-white/[0.08]">
              <Printer className="w-8 h-8 text-zinc-700 mx-auto mb-3" />
              <p className="text-xs text-zinc-400 font-mono">
                No matching suppliers found. Adjust your filters or recommend a new workshop.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredPrinters.map((printer, idx) => {
                const isExpanded = expandedPrinterId === printer.id;
                const activeDrawerTab = printerActiveTabs[printer.id] || 'reviews';
                const onRoute =
                  printerSortBy === 'proximity' &&
                  isPrinterOnTourRoute(printer.region, resolvedTourRoute);
                const printerStagedCount = stagedAssignments.filter(
                  (a) => a.printer_id === printer.id
                ).length;

                return (
                  <article
                    key={`${printer.id}-${idx}`}
                    className={`relative p-5 text-left transition-colors flex flex-col justify-between gap-4 rounded-xl border ${
                      printer.blacklisted
                        ? 'bg-[#0a0a0d] border-red-900/40'
                        : `bg-[#0d0d11] border-white/[0.08] ${theme.hoverBorder}`
                    }`}
                  >
                    {/* Delete button for custom-registered entries */}
                    {printer.id.startsWith('printer_') && (
                      <button
                        type="button"
                        onClick={() => handleDeletePrinter(printer.id)}
                        className="absolute top-4 right-4 text-zinc-500 hover:text-red-400 cursor-pointer transition-colors p-1 rounded-md hover:bg-white/[0.05]"
                        title="Remove custom recommendation"
                        aria-label={`Remove ${printer.company_name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <div className="space-y-3">
                      <div className="flex justify-between items-start gap-3 pr-6">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3
                              className={`text-sm font-bold font-sans ${
                                printer.blacklisted
                                  ? 'text-red-400/80 line-through'
                                  : 'text-white'
                              }`}
                            >
                              {printer.company_name}
                            </h3>
                            <span
                              className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold uppercase tracking-wider whitespace-nowrap border ${
                                printer.blacklisted
                                  ? 'bg-red-950/60 border-red-500/30 text-red-400'
                                  : theme.badge
                              }`}
                            >
                              {printer.price_range === 'budget'
                                ? '$ Budget'
                                : printer.price_range === 'premium'
                                  ? '$$$ Premium'
                                  : '$$ Mid'}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 font-mono mt-0.5">
                            Rep: {printer.name}
                          </p>
                        </div>

                        {/* Star Rating & upvote controls */}
                        <div className="flex flex-col items-end shrink-0 gap-1.5 select-none">
                          <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#111116] border border-white/[0.08] text-[10.5px] font-mono text-amber-400 tabular-nums">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            <span>{printer.rating ? printer.rating.toFixed(1) : '5.0'}</span>
                          </div>
                          {!printer.blacklisted && (
                            <button
                              type="button"
                              onClick={() => handleToggleLikePrinter(printer.id)}
                              aria-pressed={Boolean(printer.liked_by_user)}
                              className={`flex items-center gap-1.5 text-[9.5px] font-mono px-2 py-0.5 rounded-md border transition-colors tabular-nums cursor-pointer ${
                                printer.liked_by_user
                                  ? `${theme.bgTint} ${theme.border} ${theme.text}`
                                  : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:text-white'
                              }`}
                            >
                              {printer.liked_by_user ? (
                                <Heart className="w-2.5 h-2.5 fill-current" />
                              ) : (
                                <ThumbsUp className="w-2.5 h-2.5" />
                              )}
                              <span>{printer.likes || 0}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Clean unboxed metadata row */}
                      <div className="flex items-center gap-2 flex-wrap text-[10px] font-mono text-zinc-300">
                        <span className="inline-flex items-center gap-1 text-zinc-300">
                          <MapPin className={`w-3.5 h-3.5 ${theme.text}`} />
                          <span>{printer.region || 'Region Unspecified'}</span>
                        </span>
                        <span className="text-zinc-600" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`uppercase tracking-wider font-bold tabular-nums ${
                            printer.offers_dtg || printer.offers_dtf
                              ? theme.text
                              : 'text-zinc-300'
                          }`}
                        >
                          {printer.offers_dtg || printer.offers_dtf
                            ? `Digital: ${[
                                printer.offers_dtg ? 'DTG' : '',
                                printer.offers_dtf ? 'DTF' : '',
                              ]
                                .filter(Boolean)
                                .join(' / ')}`
                            : `Screen · Max ${printer.max_screen_colors ?? 6} Colors`}
                        </span>
                        {onRoute && (
                          <>
                            <span className="text-zinc-600" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-emerald-400 font-bold uppercase tracking-wider">
                              On Tour Route
                            </span>
                          </>
                        )}
                        {printerStagedCount > 0 && (
                          <>
                            <span className="text-zinc-600" aria-hidden="true">
                              ·
                            </span>
                            <span className={`${theme.text} font-bold uppercase tracking-wider tabular-nums`}>
                              Staged ({printerStagedCount})
                            </span>
                          </>
                        )}
                      </div>

                      {/* Specialties list */}
                      {printer.specialties && printer.specialties.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {printer.specialties.map((spec, sIdx) => (
                            <span
                              key={`${spec}-${sIdx}`}
                              className={`text-[9px] font-mono font-semibold uppercase rounded-md px-2 py-0.5 border ${
                                printer.blacklisted
                                  ? 'bg-[#070709] border-white/[0.04] text-zinc-600'
                                  : 'bg-[#111116] border-white/[0.06] text-zinc-300'
                              }`}
                            >
                              {spec}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Supplier notes */}
                      {printer.notes && (
                        <p className="text-[11px] font-mono text-zinc-300 bg-[#111116] border border-white/[0.06] p-2.5 rounded-lg leading-relaxed">
                          &ldquo;{printer.notes}&rdquo;
                        </p>
                      )}

                      {/* Blacklist banner */}
                      {printer.blacklisted && (
                        <div className="bg-red-500/10 border border-red-500/25 rounded-lg p-3 space-y-1">
                          <span className="text-[9.5px] font-mono uppercase tracking-widest text-red-400 font-bold flex items-center gap-1.5">
                            <Ban className="w-3.5 h-3.5" />
                            <span>Block Active</span>
                          </span>
                          <p className="text-[10.5px] font-mono text-red-300 leading-relaxed pl-5">
                            &ldquo;{printer.blacklist_reason || 'Missed routing delivery specifications.'}&rdquo;
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Bottom Actions Row */}
                    <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {!printer.blacklisted ? (
                          <>
                            {printer.email && (
                              <a
                                href={`mailto:${printer.email}`}
                                className={`py-1 px-2.5 rounded-lg text-[10px] font-mono flex items-center gap-1.5 transition-colors text-zinc-300 hover:text-white bg-[#111116] border border-white/[0.08] ${theme.hoverBorder}`}
                              >
                                <Mail className={`w-3 h-3 ${theme.text}`} />
                                <span>{printer.email}</span>
                              </a>
                            )}
                            {printer.phone && (
                              <a
                                href={`tel:${printer.phone}`}
                                className={`py-1 px-2.5 rounded-lg text-[10px] font-mono flex items-center gap-1.5 transition-colors text-zinc-300 hover:text-white bg-[#111116] border border-white/[0.08] ${theme.hoverBorder}`}
                              >
                                <Phone className="w-3 h-3 text-amber-400" />
                                <span className="tabular-nums">{printer.phone}</span>
                              </a>
                            )}
                          </>
                        ) : (
                          <span className="text-[10px] font-mono text-red-400 uppercase font-bold flex items-center gap-1">
                            Comms Locked
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {!printer.blacklisted ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setBlacklistingId(
                                  blacklistingId === printer.id ? null : printer.id
                                );
                                setBlacklistNotes('');
                              }}
                              className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-lg cursor-pointer border transition-colors ${
                                blacklistingId === printer.id
                                  ? 'bg-red-600 text-white border-red-500'
                                  : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:text-red-400 hover:border-red-500/40'
                              }`}
                            >
                              Block
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedPrinterId(
                                  isExpanded && activeDrawerTab === 'reviews'
                                    ? null
                                    : printer.id
                                );
                                setPrinterActiveTabs((prev) => ({
                                  ...prev,
                                  [printer.id]: 'reviews',
                                }));
                              }}
                              className={`text-[10px] font-mono font-bold flex items-center gap-1.5 py-1 px-2.5 rounded-lg border transition-colors cursor-pointer tabular-nums ${
                                isExpanded && activeDrawerTab === 'reviews'
                                  ? `${theme.bgTint} ${theme.border} ${theme.text}`
                                  : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:text-white'
                              }`}
                            >
                              <MessageSquare className={`w-3.5 h-3.5 ${theme.text}`} />
                              <span>Reviews ({printer.reviews?.length || 0})</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedPrinterId(
                                  isExpanded && activeDrawerTab === 'gallery'
                                    ? null
                                    : printer.id
                                );
                                setPrinterActiveTabs((prev) => ({
                                  ...prev,
                                  [printer.id]: 'gallery',
                                }));
                              }}
                              className={`text-[10px] font-mono font-bold flex items-center gap-1.5 py-1 px-2.5 rounded-lg border transition-colors cursor-pointer tabular-nums ${
                                isExpanded && activeDrawerTab === 'gallery'
                                  ? `${theme.bgTint} ${theme.border} ${theme.text}`
                                  : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:text-white'
                              }`}
                            >
                              <Camera className={`w-3.5 h-3.5 ${theme.text}`} />
                              <span>Gallery ({printer.finished_works?.length || 0})</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUnblacklistPrinter(printer.id)}
                            className="bg-red-500/15 border border-red-500/35 text-red-400 hover:bg-red-600 hover:text-white px-2.5 py-1 text-[10px] font-mono font-bold rounded-lg cursor-pointer transition-colors"
                          >
                            Restore Shop
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline blacklisting description form */}
                    {blacklistingId === printer.id && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleBlacklistPrinter(printer.id, blacklistNotes);
                        }}
                        className="bg-[#111116] p-3.5 border border-red-500/30 rounded-xl space-y-2.5 w-full"
                      >
                        <span className="text-[9.5px] font-mono uppercase tracking-widest text-red-400 block font-bold text-left">
                          Reason for blacklisting
                        </span>
                        <textarea
                          required
                          rows={2}
                          value={blacklistNotes}
                          onChange={(e) => setBlacklistNotes(e.target.value)}
                          placeholder="Missed routing schedule, print misalignment, or communication failure..."
                          className="w-full bg-[#070709] border border-white/[0.08] rounded-lg p-2 text-xs text-zinc-200 font-mono resize-none focus:outline-none focus:border-red-500/60"
                        />
                        <div className="flex justify-end gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setBlacklistingId(null)}
                            className="bg-[#0a0a0d] border border-white/[0.08] text-zinc-400 hover:text-white px-2.5 py-1 rounded-lg font-mono text-[10px] uppercase cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="bg-red-600 hover:bg-red-500 text-white font-mono text-[10px] px-3 py-1 rounded-lg uppercase font-bold cursor-pointer"
                          >
                            Confirm Block
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Feedback / Gallery Drawer Container */}
                    {isExpanded && (
                      <div className="bg-[#0a0a0d] p-4 rounded-xl border border-white/[0.08] space-y-4 w-full text-left">
                        {/* Tab Headers switcher */}
                        <div className="flex border-b border-white/[0.06] pb-2.5 items-center justify-between gap-2 flex-wrap">
                          <div
                            role="tablist"
                            aria-label={`${printer.company_name} details tabs`}
                            className="flex gap-1.5"
                          >
                            <button
                              type="button"
                              role="tab"
                              aria-selected={activeDrawerTab === 'reviews'}
                              onClick={() =>
                                setPrinterActiveTabs((prev) => ({
                                  ...prev,
                                  [printer.id]: 'reviews',
                                }))
                              }
                              className={`text-[10px] font-mono uppercase tracking-wider font-bold py-1 px-3 rounded-lg border transition-colors cursor-pointer tabular-nums ${
                                activeDrawerTab === 'reviews'
                                  ? `${theme.bgTint} ${theme.border} ${theme.text}`
                                  : 'bg-[#111116] text-zinc-400 border-white/[0.06] hover:text-white'
                              }`}
                            >
                              Verification Logs ({printer.reviews?.length || 0})
                            </button>
                            <button
                              type="button"
                              role="tab"
                              aria-selected={activeDrawerTab === 'gallery'}
                              onClick={() =>
                                setPrinterActiveTabs((prev) => ({
                                  ...prev,
                                  [printer.id]: 'gallery',
                                }))
                              }
                              className={`text-[10px] font-mono uppercase tracking-wider font-bold py-1 px-3 rounded-lg border transition-colors cursor-pointer tabular-nums ${
                                activeDrawerTab === 'gallery'
                                  ? `${theme.bgTint} ${theme.border} ${theme.text}`
                                  : 'bg-[#111116] text-zinc-400 border-white/[0.06] hover:text-white'
                              }`}
                            >
                              Finished Work Gallery ({printer.finished_works?.length || 0})
                            </button>
                          </div>

                          <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest hidden sm:inline">
                            {activeDrawerTab === 'reviews'
                              ? 'Supplier Audits'
                              : 'Crowd-Sourced Proof'}
                          </span>
                        </div>

                        {/* REVIEWS TAB */}
                        {activeDrawerTab === 'reviews' && (
                          <div className="space-y-3">
                            {!printer.reviews || printer.reviews.length === 0 ? (
                              <p className="text-[11px] font-mono text-zinc-500 text-center py-2">
                                No verification logs yet. Be the first tour manager to verify.
                              </p>
                            ) : (
                              <div className="space-y-2 max-h-52 overflow-y-auto scrollbar-barely-visible pr-1">
                                {printer.reviews.map((rev, rIdx) => (
                                  <div
                                    key={`printer-rev-${rIdx}`}
                                    className="bg-[#111116] border border-white/[0.06] p-2.5 rounded-lg text-left text-xs space-y-1"
                                  >
                                    <div className="flex justify-between items-center text-[9.5px] font-mono text-zinc-500">
                                      <span className="text-white font-bold">{rev.name}</span>
                                      <span className="tabular-nums">{rev.date}</span>
                                    </div>
                                    <div className="flex items-center gap-0.5 select-none">
                                      {Array.from({ length: 5 }).map((_, st) => (
                                        <Star
                                          key={`rev-star-${printer.id}-${rIdx}-${st}`}
                                          className={`w-2.5 h-2.5 ${
                                            st < rev.rating
                                              ? 'text-amber-400 fill-amber-400'
                                              : 'text-zinc-700'
                                          }`}
                                        />
                                      ))}
                                    </div>
                                    <p className="text-[10.5px] font-mono text-zinc-300">
                                      &ldquo;{rev.text}&rdquo;
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Add Review form */}
                            <form
                              onSubmit={(e) => handleAddReview(e, printer.id)}
                              className="space-y-2 pt-3 border-t border-white/[0.06]"
                            >
                              <span
                                className={`text-[9.5px] font-mono uppercase tracking-wider block font-bold ${theme.text}`}
                              >
                                Write Verification Log
                              </span>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  required
                                  placeholder="Owner / Tour Lead"
                                  value={newReviewForm.name}
                                  onChange={(e) =>
                                    setNewReviewForm((prev) => ({
                                      ...prev,
                                      name: e.target.value,
                                    }))
                                  }
                                  className={inputBaseClass}
                                />
                                <select
                                  value={newReviewForm.rating}
                                  onChange={(e) =>
                                    setNewReviewForm((prev) => ({
                                      ...prev,
                                      rating: parseInt(e.target.value, 10),
                                    }))
                                  }
                                  className={`${selectBaseClass} ${theme.text}`}
                                >
                                  <option value="5">★★★★★ 5/5 Stars</option>
                                  <option value="4">★★★★☆ 4/5 Stars</option>
                                  <option value="3">★★★☆☆ 3/5 Stars</option>
                                </select>
                              </div>
                              <textarea
                                required
                                rows={2}
                                placeholder="Garment weight, pressing quality, turnaround comments..."
                                value={newReviewForm.text}
                                onChange={(e) =>
                                  setNewReviewForm((prev) => ({
                                    ...prev,
                                    text: e.target.value,
                                  }))
                                }
                                className={`${inputBaseClass} resize-none`}
                              />
                              <button
                                type="submit"
                                className={`w-full py-1.5 text-[10px] font-mono font-bold rounded-lg uppercase tracking-wider transition-colors cursor-pointer border ${theme.bgSoft} ${theme.border} ${theme.text} hover:opacity-90`}
                              >
                                Submit Verification
                              </button>
                            </form>
                          </div>
                        )}

                        {/* GALLERY TAB */}
                        {activeDrawerTab === 'gallery' && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[9.5px] font-mono text-zinc-400 uppercase tracking-widest tabular-nums">
                                Showing {printer.finished_works?.length || 0} production proofs
                              </span>

                              <button
                                type="button"
                                onClick={() =>
                                  setShowAddWorkFormId(
                                    showAddWorkFormId === printer.id ? null : printer.id
                                  )
                                }
                                className={`text-[9.5px] font-mono font-bold px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 border ${theme.bgSoft} ${theme.border} ${theme.text}`}
                              >
                                <Camera className="w-3 h-3" />
                                <span>
                                  {showAddWorkFormId === printer.id
                                    ? 'Hide Upload Form'
                                    : 'Share Finished Work'}
                                </span>
                              </button>
                            </div>

                            {/* Log Finished Work Form */}
                            {showAddWorkFormId === printer.id && (
                              <form
                                onSubmit={(e) => handleAddFinishedWork(e, printer.id)}
                                className="border border-white/[0.08] bg-[#111116] p-3.5 rounded-xl space-y-3.5 text-left"
                              >
                                <span
                                  className={`text-[10px] font-mono font-bold uppercase tracking-wider block border-b border-white/[0.06] pb-1.5 ${theme.text}`}
                                >
                                  Submit Merch Proof Photo
                                </span>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div>
                                    <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                                      Band or Tour Name *
                                    </label>
                                    <input
                                      type="text"
                                      required
                                      placeholder="e.g. Iron Sentinel Tour"
                                      value={newWorkForm.submittedBy}
                                      onChange={(e) =>
                                        setNewWorkForm((prev) => ({
                                          ...prev,
                                          submittedBy: e.target.value,
                                        }))
                                      }
                                      className={inputBaseClass}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                                      Photo Source Type
                                    </label>
                                    <div
                                      role="tablist"
                                      aria-label="Proof photo source"
                                      className="flex gap-1.5 text-xs font-mono"
                                    >
                                      <button
                                        type="button"
                                        role="tab"
                                        aria-selected={newWorkForm.urlType === 'preset'}
                                        onClick={() =>
                                          setNewWorkForm((prev) => ({
                                            ...prev,
                                            urlType: 'preset',
                                          }))
                                        }
                                        className={`flex-1 py-1.5 rounded-lg border text-[10px] cursor-pointer uppercase font-bold transition-colors ${
                                          newWorkForm.urlType === 'preset'
                                            ? `${theme.bgTint} ${theme.border} ${theme.text}`
                                            : 'bg-[#070709] text-zinc-400 border-white/[0.08] hover:text-white'
                                        }`}
                                      >
                                        Template Mockup
                                      </button>
                                      <button
                                        type="button"
                                        role="tab"
                                        aria-selected={newWorkForm.urlType === 'custom'}
                                        onClick={() =>
                                          setNewWorkForm((prev) => ({
                                            ...prev,
                                            urlType: 'custom',
                                          }))
                                        }
                                        className={`flex-1 py-1.5 rounded-lg border text-[10px] cursor-pointer uppercase font-bold transition-colors ${
                                          newWorkForm.urlType === 'custom'
                                            ? `${theme.bgTint} ${theme.border} ${theme.text}`
                                            : 'bg-[#070709] text-zinc-400 border-white/[0.08] hover:text-white'
                                        }`}
                                      >
                                        Custom Web URL
                                      </button>
                                    </div>
                                  </div>
                                </div>

                                {newWorkForm.urlType === 'preset' && (
                                  <div className="space-y-1.5">
                                    <label className="text-[9px] font-mono uppercase text-zinc-400 block">
                                      Select Mockup Template
                                    </label>
                                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                                      {PRESET_WORK_PHOTOS.map((preset, pIdx) => {
                                        const isFailed = Boolean(failedImageUrls[preset.url]);
                                        return (
                                          <button
                                            key={`preset-${pIdx}`}
                                            type="button"
                                            onClick={() =>
                                              setNewWorkForm((prev) => ({
                                                ...prev,
                                                presetIdx: pIdx,
                                              }))
                                            }
                                            className={`relative p-1 rounded-lg border text-left flex flex-col items-center justify-between text-center overflow-hidden h-20 group transition-colors cursor-pointer ${
                                              newWorkForm.presetIdx === pIdx
                                                ? `${theme.border} ${theme.bgSoft}`
                                                : 'border-white/[0.08] bg-[#070709] hover:border-white/[0.2]'
                                            }`}
                                          >
                                            {isFailed ? (
                                              <div className="w-full h-11 rounded bg-[#111116] flex items-center justify-center">
                                                <ImageIcon className="w-4 h-4 text-zinc-600" />
                                              </div>
                                            ) : (
                                              <img
                                                src={preset.url}
                                                alt={preset.name}
                                                referrerPolicy="no-referrer"
                                                onError={() => markImageFailed(preset.url)}
                                                className="w-full h-11 object-cover rounded opacity-80 group-hover:opacity-100 transition-opacity"
                                              />
                                            )}
                                            <span className="text-[8px] font-mono leading-none tracking-tight block truncate w-full mt-1 text-zinc-300">
                                              {preset.name}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {newWorkForm.urlType === 'custom' && (
                                  <div>
                                    <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                                      Custom Photo Web URL *
                                    </label>
                                    <input
                                      type="url"
                                      required
                                      placeholder="https://..."
                                      value={newWorkForm.customUrl}
                                      onChange={(e) =>
                                        setNewWorkForm((prev) => ({
                                          ...prev,
                                          customUrl: e.target.value,
                                        }))
                                      }
                                      className={inputBaseClass}
                                    />
                                  </div>
                                )}

                                <div>
                                  <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                                    Merch Proof Description *
                                  </label>
                                  <textarea
                                    required
                                    rows={2}
                                    placeholder="Fabric weight, ink registration, print alignment quality..."
                                    value={newWorkForm.description}
                                    onChange={(e) =>
                                      setNewWorkForm((prev) => ({
                                        ...prev,
                                        description: e.target.value,
                                      }))
                                    }
                                    className={`${inputBaseClass} resize-none`}
                                  />
                                </div>

                                <div className="flex justify-end gap-2 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => setShowAddWorkFormId(null)}
                                    className="px-3 py-1.5 bg-[#0a0a0d] border border-white/[0.08] text-zinc-400 hover:text-white rounded-lg font-mono uppercase text-[10px] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="submit"
                                    className={`px-4 py-1.5 rounded-lg font-mono uppercase text-[10px] font-bold cursor-pointer transition-colors ${theme.ctaSolid}`}
                                  >
                                    Publish Proof
                                  </button>
                                </div>
                              </form>
                            )}

                            {/* Gallery List of Proofs */}
                            {!printer.finished_works || printer.finished_works.length === 0 ? (
                              <div className="py-6 text-center bg-[#111116] rounded-xl border border-dashed border-white/[0.08]">
                                <ImageIcon className="w-6 h-6 text-zinc-700 mx-auto mb-2" />
                                <p className="text-[11px] font-mono text-zinc-500">
                                  No proof photos shared yet. Share one above to help other tours.
                                </p>
                              </div>
                            ) : (
                              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                {printer.finished_works.map((work, wIdx) => {
                                  const isFailed = Boolean(failedImageUrls[work.url]);
                                  return (
                                    <div
                                      key={`${work.id}-${wIdx}`}
                                      onClick={() =>
                                        setActiveLightboxPhoto({
                                          printerId: printer.id,
                                          photo: work,
                                        })
                                      }
                                      className={`group relative bg-[#111116] border border-white/[0.08] ${theme.hoverBorder} rounded-xl overflow-hidden flex flex-col justify-between transition-colors cursor-pointer`}
                                    >
                                      <div className="relative aspect-video overflow-hidden bg-[#070709] flex items-center justify-center">
                                        {isFailed ? (
                                          <ImageIcon className="w-6 h-6 text-zinc-700" />
                                        ) : (
                                          <img
                                            src={work.url}
                                            alt={work.description}
                                            referrerPolicy="no-referrer"
                                            onError={() => markImageFailed(work.url)}
                                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                          />
                                        )}
                                        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                          <span className="bg-[#0a0a0d] text-[8.5px] font-mono text-zinc-200 font-bold uppercase tracking-wider px-2 py-1 rounded-md border border-white/[0.12] flex items-center gap-1">
                                            <Eye className={`w-3 h-3 ${theme.text}`} />
                                            <span>Inspect</span>
                                          </span>
                                        </div>
                                      </div>

                                      <div className="p-2 space-y-1.5 flex-grow flex flex-col justify-between">
                                        <p className="text-[10px] text-zinc-300 font-mono line-clamp-2 leading-relaxed text-left flex-grow">
                                          &ldquo;{work.description}&rdquo;
                                        </p>

                                        <div className="flex justify-between items-center pt-1.5 border-t border-white/[0.06] text-[8.5px] font-mono text-zinc-500">
                                          <span className="font-bold text-zinc-400 truncate pr-2">
                                            {work.submittedBy}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleLikeFinishedWork(printer.id, work.id);
                                            }}
                                            className="flex items-center gap-1 text-red-400 hover:bg-red-500/15 transition-colors text-[9.5px] px-1.5 py-0.5 rounded cursor-pointer shrink-0 tabular-nums"
                                          >
                                            <Heart className="w-2.5 h-2.5 fill-red-400 text-red-400" />
                                            <span>{work.likes || 0}</span>
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ALLIANCE STAGING UI (persists to scoped Creative Alliance storage) */}
                    {!isLabel && isExpanded && stagingAlliancePrinterId !== printer.id && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStagingAlliancePrinterId(printer.id);
                        }}
                        className={`w-full font-mono text-[10px] font-bold uppercase tracking-widest bg-[#111116] border border-white/[0.08] ${theme.text} ${theme.hoverBorder} py-2 rounded-lg transition-colors cursor-pointer`}
                      >
                        Stage for Alliance Production
                      </button>
                    )}

                    {isExpanded && stagingAlliancePrinterId === printer.id && (
                      <div className="bg-[#111116] p-3.5 border border-white/[0.08] rounded-xl space-y-3">
                        <span
                          className={`text-[10px] font-mono font-bold uppercase tracking-widest block border-b border-white/[0.06] pb-1.5 ${theme.text}`}
                        >
                          Select Project Ledger
                        </span>
                        <select
                          aria-label="Select Creative Alliance project"
                          className={selectBaseClass}
                          value={selectedAllianceId}
                          onChange={(e) => setSelectedAllianceId(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <option value="">Select Alliance Project</option>
                          {alliances.map((a, aIdx) => (
                            <option
                              key={`alliance-${printer.id}-${a.id}-${aIdx}`}
                              value={a.id}
                            >
                              {a.project_name || a.id}
                            </option>
                          ))}
                          {alliances.length === 0 && (
                            <option value="standalone_run">
                              Standalone Merch Run (No Saved Alliances)
                            </option>
                          )}
                        </select>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setStagingAlliancePrinterId(null);
                            }}
                            className="flex-1 bg-[#0a0a0d] text-zinc-400 border border-white/[0.08] font-mono text-[10px] uppercase font-bold py-2 rounded-lg cursor-pointer hover:text-white transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStageAlliance(printer);
                            }}
                            disabled={!selectedAllianceId && alliances.length > 0}
                            className={`flex-1 font-mono text-[10px] uppercase font-bold py-2 rounded-lg transition-colors cursor-pointer ${
                              selectedAllianceId || alliances.length === 0
                                ? theme.ctaSolid
                                : 'bg-[#0a0a0d] border border-white/[0.06] text-zinc-600 cursor-not-allowed'
                            }`}
                          >
                            Save Routing
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Urgent reorder config and dispatch email modal */}
      <AnimatePresence>
        {reorderItem && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setReorderItem(null);
                setSelectedPrinterForReorder(null);
              }}
              className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="reorder-modal-title"
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.97 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0d0d11] border border-white/[0.12] w-full max-w-lg max-h-[90vh] rounded-2xl overflow-hidden z-50 flex flex-col shadow-2xl mx-auto"
            >
              {/* Header */}
              <div className="bg-[#0a0a0d] border-b border-white/[0.08] px-5 py-4 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 text-left min-w-0">
                  <AlertCircle className="w-5 h-5 text-red-500 shrink-0" />
                  <div className="min-w-0">
                    <h2
                      id="reorder-modal-title"
                      className="text-sm font-black text-white font-mono uppercase tracking-wider truncate"
                    >
                      Configure Batch Re-Order &amp; Quick Quote
                    </h2>
                    <p className="text-[10px] text-zinc-400 font-mono truncate">
                      Requisition package for: {reorderItem.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close reorder modal"
                  onClick={() => {
                    setReorderItem(null);
                    setSelectedPrinterForReorder(null);
                  }}
                  className="text-zinc-400 hover:text-white bg-[#111116] border border-white/[0.08] rounded-lg p-1.5 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4 text-left overflow-y-auto">
                <div className="grid grid-cols-2 gap-3 bg-[#111116] p-3.5 rounded-xl border border-white/[0.06] text-left">
                  <div className="space-y-1">
                    <span className="text-[9px] font-mono text-zinc-500 uppercase block">
                      Current stock count
                    </span>
                    <span className="text-sm font-bold text-red-400 font-mono tabular-nums">
                      {(reorderItem.table_stock || 0) + (reorderItem.van_stock || 0)} pcs left
                    </span>
                  </div>
                  <div className="space-y-1 border-l border-white/[0.06] pl-3">
                    <span className="text-[9px] font-mono text-zinc-500 uppercase block">
                      Capacity Limit
                    </span>
                    <span className="text-sm font-semibold text-zinc-300 font-mono tabular-nums">
                      10% of {reorderItem.initial_batch_size || 100} run
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">
                    Select Merchandise Printer Supplier
                  </label>
                  {printers.filter((p) => !p.blacklisted).length === 0 ? (
                    <div className="bg-[#111116] p-3 rounded-xl border border-white/[0.08] text-center space-y-2">
                      <p className="text-[10px] font-mono text-zinc-400">
                        No active printers configured. Register your first supplier contact.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setReorderItem(null);
                          setShowAddPrinterForm(true);
                        }}
                        className={`py-1.5 px-3 rounded-lg text-[9.5px] font-mono uppercase font-bold cursor-pointer border ${theme.bgSoft} ${theme.border} ${theme.text}`}
                      >
                        Register Workshop Now
                      </button>
                    </div>
                  ) : (
                    <select
                      aria-label="Select merchandise printer supplier"
                      value={selectedPrinterForReorder ? selectedPrinterForReorder.id : ''}
                      onChange={(e) => {
                        const ptr = printers.find((p) => p.id === e.target.value) || null;
                        setSelectedPrinterForReorder(ptr);
                        rebuildReorderBrief(reorderItem, {
                          supplierName: ptr?.company_name,
                        });
                      }}
                      className={selectBaseClass}
                    >
                      {printers
                        .filter((p) => !p.blacklisted)
                        .map((p, pIdx) => (
                          <option key={`${p.id}-${pIdx}`} value={p.id}>
                            {p.company_name} ({p.name})
                            {p.region ? ` — ${p.region}` : ''}
                          </option>
                        ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">
                      Batch Volume (Pcs)
                    </label>
                    <input
                      type="number"
                      min={5}
                      step={5}
                      value={reorderQuantity}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10) || 0;
                        setReorderQuantity(val);
                        rebuildReorderBrief(reorderItem, { quantity: val });
                      }}
                      className={`${inputBaseClass} tabular-nums text-sm`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">
                      Target Deadline (Optional)
                    </label>
                    <input
                      type="date"
                      aria-label="Target deadline date"
                      value={reorderDeadlineDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReorderDeadlineDate(val);
                        rebuildReorderBrief(reorderItem, { deadlineDate: val });
                      }}
                      className={`${inputBaseClass} tabular-nums [color-scheme:dark]`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">
                      Garment / Format (Optional)
                    </label>
                    <input
                      type="text"
                      aria-label="Garment or format spec"
                      placeholder="e.g. Heavyweight Tee, 180g LP, 18x24 Poster"
                      value={reorderFormatSpec}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReorderFormatSpec(val);
                        rebuildReorderBrief(reorderItem, { formatSpec: val });
                      }}
                      className={inputBaseClass}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">
                      Print Colors (Optional)
                    </label>
                    <input
                      type="text"
                      aria-label="Print colors spec"
                      placeholder="e.g. 4-color front + 1-color back"
                      value={reorderPrintColors}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReorderPrintColors(val);
                        rebuildReorderBrief(reorderItem, { printColors: val });
                      }}
                      className={inputBaseClass}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold block">
                    Drafted Quote Brief
                  </label>
                  <textarea
                    rows={5}
                    value={reorderDraftNotes}
                    onChange={(e) => setReorderDraftNotes(e.target.value)}
                    className={`${inputBaseClass} resize-y`}
                  />
                </div>
              </div>

              {/* Footer */}
              <div className="bg-[#0a0a0d] border-t border-white/[0.08] px-5 py-4 flex flex-wrap gap-2.5 justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setReorderItem(null);
                    setSelectedPrinterForReorder(null);
                  }}
                  className="bg-[#111116] border border-white/[0.08] hover:bg-zinc-900 text-zinc-300 font-mono text-[10px] uppercase font-bold px-3.5 py-2.5 rounded-lg cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCopyQuoteBrief}
                  className={`inline-flex items-center gap-1.5 font-mono font-bold text-[10px] uppercase tracking-wider px-4 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    copiedQuoteBrief
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : `bg-[#111116] ${theme.border} ${theme.text} hover:bg-white/[0.05]`
                  }`}
                >
                  {copiedQuoteBrief ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied Brief</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Quote Brief</span>
                    </>
                  )}
                </button>
                {selectedPrinterForReorder && (
                  <a
                    href={`mailto:${selectedPrinterForReorder.email}?subject=${encodeURIComponent(
                      `Urgent Re-order Request: ${reorderItem.name}`
                    )}&body=${encodeURIComponent(reorderDraftNotes)}`}
                    onClick={() => {
                      addLog(
                        `Launched email dispatcher to reorder ${reorderQuantity}x "${reorderItem.name}" from ${selectedPrinterForReorder.company_name}.`
                      );
                      triggerNotification(
                        `Reorder email drafted for ${selectedPrinterForReorder.company_name}.`
                      );
                      setReorderItem(null);
                      setSelectedPrinterForReorder(null);
                    }}
                    className={`font-mono font-black text-[10px] uppercase tracking-wider px-5 py-2.5 rounded-lg text-center transition-colors cursor-pointer ${theme.ctaSolid}`}
                  >
                    Open Mail App
                  </a>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Lightbox Modal for viewing crowd-sourced proof photos */}
      <AnimatePresence>
        {activeLightboxPhoto && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveLightboxPhoto(null)}
              className="fixed inset-0 bg-black/90 backdrop-blur-md z-50 cursor-zoom-out"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="proof-lightbox-title"
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="fixed inset-4 sm:inset-x-auto sm:inset-y-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 w-full max-w-4xl max-h-[90vh] bg-[#0d0d11] border border-white/[0.12] rounded-2xl overflow-hidden z-50 flex flex-col shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-[#0a0a0d] px-4 py-3 flex items-center justify-between border-b border-white/[0.08] shrink-0">
                <span
                  id="proof-lightbox-title"
                  className="text-[10px] font-mono uppercase tracking-widest text-zinc-300 font-bold"
                >
                  Production Proof Verification
                </span>
                <button
                  type="button"
                  onClick={() => setActiveLightboxPhoto(null)}
                  className="text-zinc-400 hover:text-white bg-[#111116] border border-white/[0.08] rounded-lg px-2.5 py-1 transition-colors cursor-pointer text-[10px] font-mono font-bold"
                >
                  Close [ESC]
                </button>
              </div>

              {/* Body */}
              <div className="flex-grow overflow-y-auto bg-[#070709] flex flex-col md:flex-row items-stretch select-none md:max-h-[60vh]">
                <div className="flex-grow bg-[#070709] relative flex items-center justify-center min-h-[240px] md:min-h-[380px] p-4">
                  {failedImageUrls[activeLightboxPhoto.photo.url] ? (
                    <div className="flex flex-col items-center gap-2 text-zinc-500">
                      <ImageIcon className="w-10 h-10" />
                      <span className="text-[10px] font-mono uppercase">
                        Preview image unavailable
                      </span>
                    </div>
                  ) : (
                    <img
                      src={activeLightboxPhoto.photo.url}
                      alt={activeLightboxPhoto.photo.description}
                      referrerPolicy="no-referrer"
                      onError={() => markImageFailed(activeLightboxPhoto.photo.url)}
                      className="max-w-full max-h-[50vh] md:max-h-[58vh] object-contain rounded-lg"
                    />
                  )}
                </div>

                <div className="w-full md:w-80 bg-[#0d0d11] p-5 flex flex-col justify-between border-t md:border-t-0 md:border-l border-white/[0.08] text-left">
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <span className="text-[9px] font-mono uppercase text-zinc-500 block">
                        Verified Provider
                      </span>
                      <p className="text-sm font-bold text-white font-mono">
                        {activeLightboxPhoto.photo.submittedBy}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <span className={`text-[9px] font-mono uppercase block ${theme.text}`}>
                        Proof Log Date
                      </span>
                      <p className="text-[11px] text-zinc-300 font-mono tabular-nums">
                        {activeLightboxPhoto.photo.date || 'Live Session Proof'}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[9px] font-mono uppercase text-zinc-500 block">
                        Auditor Specifications
                      </span>
                      <p className="text-[11.5px] text-zinc-300 font-mono leading-relaxed bg-[#111116] p-3 rounded-lg border border-white/[0.06]">
                        &ldquo;{activeLightboxPhoto.photo.description}&rdquo;
                      </p>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-white/[0.08] mt-4 md:mt-0 flex items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="text-[8.5px] font-mono uppercase text-zinc-500 block">
                        Approvals
                      </span>
                      <span className="text-xs font-mono font-bold text-zinc-300 tabular-nums">
                        {activeLightboxPhoto.photo.likes || 0} vouched
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        handleLikeFinishedWork(
                          activeLightboxPhoto.printerId,
                          activeLightboxPhoto.photo.id
                        );
                        setActiveLightboxPhoto((prev) => {
                          if (!prev) return null;
                          return {
                            ...prev,
                            photo: {
                              ...prev.photo,
                              likes: (prev.photo.likes || 0) + 1,
                            },
                          };
                        });
                      }}
                      className="bg-red-600 hover:bg-red-500 text-white font-mono font-bold text-[10px] uppercase tracking-wider py-2 px-3.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Heart className="w-3.5 h-3.5 fill-white text-white" />
                      <span>Approve Proof</span>
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
