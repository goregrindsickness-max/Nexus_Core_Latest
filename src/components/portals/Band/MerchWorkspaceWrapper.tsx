import React, { useState, useEffect, useMemo } from 'react';
import { labelCatalogStore } from '../../../utils/indexedDB';
import { V2ExpandableCard } from '../../V2ExpandableCard';
import InventoryView from './InventoryView';
import ReleasesCatalogTab from '../Label/ReleasesCatalogTab';
import PublicStorefrontView from '../../sales/PublicStorefrontView';
import { syncBandDiscographyToPhysicalAndDigital } from '../../../services/discographySyncService';
import { getScopedLabelCatalogKey } from '../../../services/labelService';
import { deduplicateCatalogReleases } from '../../../services/releasesService';
import { stagePendingPrinterReorderIntent } from '../../../services/merchPrintersService';
import {
  Truck,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Save,
  Sparkles,
  Package,
} from 'lucide-react';
import {
  readBandStorefrontConfig,
  writeBandStorefrontConfig,
  resolveBandShippingSettings,
  saveBandShippingSettingsToSupabase,
  getCurrencyShippingDefaults,
  type BandStorefrontSettings,
  type BandShippingSettings,
} from '../../../services/shopCommerceService';
import { normalizeCurrencyCode, getCurrencySymbol, formatCurrency } from '../../../utils/localePreferences';

interface MerchWorkspaceWrapperProps {
  filteredInventory: any[];
  setInventory: React.Dispatch<React.SetStateAction<any[]>>;
  commitInventoryMutation?: (itemsData: any) => void;
  inventoryAudits: any[];
  setInventoryAudits: React.Dispatch<React.SetStateAction<any[]>>;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandId: string;
  activeBand: any;
  bands?: any[];
  shows?: any[];
  onOpenTransferModal: (itemId: string | null) => void;
  stagedDistroItems: any[];
  setStagedDistroItems: React.Dispatch<React.SetStateAction<any[]>>;
  setEditingItem: (item: any) => void;
  setActiveTab: (tab: any) => void;
  bandViewMode?: 'simple' | 'full';
  userProfile?: any;
}

const buildBandRosterEntry = (band: any) => ({
  id: String(band?.id || ''),
  band_id: String(band?.id || ''),
  name: band?.band_name || band?.name || 'Artist',
  handle:
    band?.custom_slug ||
    band?.handle ||
    String(band?.band_name || band?.name || 'artist')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ''),
  status: band?.status || 'ACTIVE',
  avatar: band?.logo_url || band?.avatar_url || band?.avatar || '',
  avatar_url: band?.logo_url || band?.avatar_url || band?.avatar || '',
  imprint: band?.imprint || '',
  inventory_level: 100,
  revenue_split: 100,
  digital_split: 100,
  pending_ledger: 0,
  active_lp: '',
});

export default function MerchWorkspaceWrapper({
  filteredInventory,
  setInventory,
  commitInventoryMutation,
  inventoryAudits,
  setInventoryAudits,
  triggerNotification,
  addLog,
  activeBandId,
  activeBand,
  bands = [],
  shows = [],
  onOpenTransferModal,
  stagedDistroItems,
  setStagedDistroItems,
  setEditingItem,
  setActiveTab,
  bandViewMode = 'simple',
  userProfile,
}: MerchWorkspaceWrapperProps) {
  const initialRoster = useMemo(() => {
    const sourceBands =
      Array.isArray(bands) && bands.length > 0
        ? bands
        : activeBand
          ? [activeBand]
          : [];
    return sourceBands.filter((b) => b?.id).map(buildBandRosterEntry);
  }, [bands, activeBand]);

  const [labelRosterData, setLabelRosterData] = useState<any[]>(initialRoster);

  useEffect(() => {
    setLabelRosterData(initialRoster);
  }, [initialRoster]);

  const [catalogReleases, setCatalogReleases] = useState<Record<string, any[]>>({});
  const [catalogApparel, setCatalogApparel] = useState<Record<string, any[]>>({});
  const [storefrontSyncRecord, setStorefrontSyncRecord] = useState<Record<string, boolean>>({});
  const [vanApparelStocks, setVanApparelStocks] = useState<Record<string, any>>({});
  const [isPublicStorefrontOpen, setIsPublicStorefrontOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const releasesStorageKey = getScopedLabelCatalogKey(activeBandId || undefined, 'releases');
  const apparelStorageKey = getScopedLabelCatalogKey(activeBandId || undefined, 'apparel');
  const syncStorageKey = activeBandId
    ? `nexus_core_${activeBandId}_storefront_sync`
    : 'label_storefront_sync_record';
  const vanStorageKey = activeBandId
    ? `nexus_core_${activeBandId}_van_apparel_stocks`
    : 'label_van_apparel_stocks';

  const activeBandCurrency = normalizeCurrencyCode(
    activeBand?.default_currency || activeBand?.currency || userProfile?.preferred_currency,
    'USD'
  );
  const currencySymbol = getCurrencySymbol(activeBandCurrency);

  const [bandStorefrontConfig, setBandStorefrontConfig] = useState<BandStorefrontSettings>(() =>
    readBandStorefrontConfig(activeBandId, activeBand)
  );
  const [shippingSettings, setShippingSettings] = useState<BandShippingSettings>(() =>
    resolveBandShippingSettings(activeBandId, activeBand, activeBandCurrency)
  );
  const [isShippingPanelOpen, setIsShippingPanelOpen] = useState(false);
  const [isSavingShipping, setIsSavingShipping] = useState(false);

  useEffect(() => {
    setBandStorefrontConfig(readBandStorefrontConfig(activeBandId, activeBand));
    setShippingSettings(resolveBandShippingSettings(activeBandId, activeBand, activeBandCurrency));
  }, [activeBandId, activeBand, activeBandCurrency]);

  useEffect(() => {
    const onShippingUpdated = (e: any) => {
      if (e?.detail?.bandId && activeBandId && String(e.detail.bandId) !== String(activeBandId)) return;
      setBandStorefrontConfig(readBandStorefrontConfig(activeBandId, activeBand));
      setShippingSettings(resolveBandShippingSettings(activeBandId, activeBand, activeBandCurrency));
    };
    window.addEventListener('nexus_band_shipping_updated', onShippingUpdated);
    return () => window.removeEventListener('nexus_band_shipping_updated', onShippingUpdated);
  }, [activeBandId, activeBand, activeBandCurrency]);

  const handleSaveStorefrontConfig = (nextConfig: BandStorefrontSettings) => {
    const persisted = activeBandId
      ? writeBandStorefrontConfig(activeBandId, nextConfig)
      : nextConfig;
    setBandStorefrontConfig(persisted);
    setShippingSettings(resolveBandShippingSettings(activeBandId, activeBand, activeBandCurrency));
  };

  const handleSaveShippingSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeBandId) {
      triggerNotification('Select an active band before saving shipping rules.');
      return;
    }
    setIsSavingShipping(true);
    try {
      const normalized: BandShippingSettings = {
        ...shippingSettings,
        base_flat_rate: Math.max(0, Number(shippingSettings.base_flat_rate) || 0),
        free_shipping_threshold: Math.max(0, Number(shippingSettings.free_shipping_threshold) || 0),
        free_shipping_enabled: Boolean(shippingSettings.free_shipping_enabled),
        digital_only_free: Boolean(shippingSettings.digital_only_free),
        standard_cd_tape_surcharge: Math.max(0, Number(shippingSettings.standard_cd_tape_surcharge) || 0),
        heavy_vinyl_hoodie_surcharge: Math.max(0, Number(shippingSettings.heavy_vinyl_hoodie_surcharge) || 0),
        international_flat: Math.max(0, Number(shippingSettings.international_flat) || 0),
        tax_rate: Math.min(40, Math.max(0, Number(shippingSettings.tax_rate) || 0)),
        carrier_provider: shippingSettings.carrier_provider || 'flat_rules',
      };
      const result = await saveBandShippingSettingsToSupabase(activeBandId, normalized, activeBandCurrency);
      setShippingSettings(result.settings);
      setBandStorefrontConfig(readBandStorefrontConfig(activeBandId, activeBand));
      addLog?.(`Saved shipping rules for band ${activeBand?.band_name || activeBand?.name || activeBandId}.`);
      triggerNotification(
        `Saved shipping rules (${formatCurrency(result.settings.base_flat_rate, activeBandCurrency)} base${
          result.settings.free_shipping_enabled
            ? `, free at ${formatCurrency(result.settings.free_shipping_threshold, activeBandCurrency)}+`
            : ', free threshold off'
        })`
      );
    } finally {
      setIsSavingShipping(false);
    }
  };

  const handleResetShippingDefaults = async () => {
    const defaults = getCurrencyShippingDefaults(activeBandCurrency);
    const resetSettings: BandShippingSettings = {
      base_flat_rate: defaults.flatRate,
      free_shipping_threshold: defaults.freeThreshold,
      free_shipping_enabled: true,
      digital_only_free: true,
      standard_cd_tape_surcharge: 0,
      heavy_vinyl_hoodie_surcharge: 0,
      international_flat: defaults.flatRate * 3,
      tax_rate: 0,
      carrier_provider: 'flat_rules',
    };
    setShippingSettings(resetSettings);
    if (activeBandId) {
      await saveBandShippingSettingsToSupabase(activeBandId, resetSettings, activeBandCurrency);
    }
    triggerNotification('Reset shipping rules to currency defaults.');
  };

  // Auto-sync band discography to physical release inventory and music catalog on activeBand change
  useEffect(() => {
    if (!activeBand?.id) return;
    let cancelled = false;
    syncBandDiscographyToPhysicalAndDigital(activeBand)
      .then((res) => {
        if (cancelled) return;
        if (res.physicalCreated > 0 || res.tracksPopulated > 0) {
          labelCatalogStore.getItem('label_catalog_releases').then((globalReleases) => {
            if (cancelled || !globalReleases) return;
            try {
              const parsed = JSON.parse(globalReleases as string);
              const bandList = parsed?.[activeBand.id];
              if (Array.isArray(bandList) && bandList.length > 0) {
                setCatalogReleases((prev) => {
                  const existing = prev[activeBand.id] || [];
                  const merged = deduplicateCatalogReleases([...existing, ...bandList], {
                    bandName: activeBand?.band_name || activeBand?.name,
                  }).deduped;
                  if (merged.length === existing.length) return prev;
                  return {
                    ...prev,
                    [activeBand.id]: merged,
                  };
                });
              }
            } catch (_) {}
          });
        }
      })
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, [activeBand?.id]);

  // Hydrate band-scoped catalog stores whenever activeBandId changes
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setCatalogReleases({});
    setCatalogApparel({});
    setStorefrontSyncRecord({});
    setVanApparelStocks({});

    const hydrateBandCatalog = async () => {
      try {
        // 1. Load releases for activeBandId
        let nextReleases: Record<string, any[]> = {};
        const scopedReleasesRaw = await labelCatalogStore.getItem(releasesStorageKey);
        if (scopedReleasesRaw) {
          try {
            const parsed = JSON.parse(scopedReleasesRaw as string);
            if (parsed && typeof parsed === 'object') {
              nextReleases = parsed;
            }
          } catch (_) {}
        } else {
          // Migrate active band's legacy discography entries if present
          const legacyRaw = await labelCatalogStore.getItem('label_catalog_releases');
          if (legacyRaw) {
            try {
              const parsedLegacy = JSON.parse(legacyRaw as string);
              if (activeBandId && Array.isArray(parsedLegacy?.[activeBandId])) {
                nextReleases = { [activeBandId]: parsedLegacy[activeBandId] };
              }
            } catch (_) {}
          }
        }
        if (Object.keys(nextReleases).length > 0) {
          const bandDisplayName = activeBand?.band_name || activeBand?.name;
          Object.keys(nextReleases).forEach((k) => {
            if (Array.isArray(nextReleases[k])) {
              nextReleases[k] = deduplicateCatalogReleases(nextReleases[k], {
                bandName: bandDisplayName,
              }).deduped;
            }
          });
        }
        if (!cancelled) {
          setCatalogReleases(nextReleases);
        }

        // 2. Load apparel for activeBandId
        let nextApparel: Record<string, any[]> = {};
        const scopedApparelRaw = await labelCatalogStore.getItem(apparelStorageKey);
        if (scopedApparelRaw) {
          try {
            const parsed = JSON.parse(scopedApparelRaw as string);
            if (parsed && typeof parsed === 'object') {
              nextApparel = parsed;
            }
          } catch (_) {}
        }
        if (!cancelled) {
          setCatalogApparel(nextApparel);
        }

        // 3. Load storefront visibility record scoped to activeBandId
        let nextSync: Record<string, boolean> = {};
        try {
          const cachedSync = localStorage.getItem(syncStorageKey);
          if (cachedSync) {
            const parsed = JSON.parse(cachedSync);
            if (parsed && typeof parsed === 'object') nextSync = parsed;
          }
        } catch (_) {}
        if (!cancelled) {
          setStorefrontSyncRecord(nextSync);
        }

        // 4. Load van stocks scoped to activeBandId
        let nextVan: Record<string, any> = {};
        try {
          const cachedVan = localStorage.getItem(vanStorageKey);
          if (cachedVan) {
            const parsed = JSON.parse(cachedVan);
            if (parsed && typeof parsed === 'object') nextVan = parsed;
          }
        } catch (_) {}
        if (!cancelled) {
          setVanApparelStocks(nextVan);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    hydrateBandCatalog();
    return () => {
      cancelled = true;
    };
  }, [activeBandId, releasesStorageKey, apparelStorageKey, syncStorageKey, vanStorageKey]);

  // Persist updates reliably even when collections become empty
  useEffect(() => {
    if (!isLoading) {
      labelCatalogStore.setItem(releasesStorageKey, JSON.stringify(catalogReleases)).catch(() => {});
    }
  }, [catalogReleases, isLoading, releasesStorageKey]);

  useEffect(() => {
    if (!isLoading) {
      labelCatalogStore.setItem(apparelStorageKey, JSON.stringify(catalogApparel)).catch(() => {});
    }
  }, [catalogApparel, isLoading, apparelStorageKey]);

  useEffect(() => {
    if (!isLoading) {
      try {
        localStorage.setItem(syncStorageKey, JSON.stringify(storefrontSyncRecord));
      } catch (_) {}
    }
  }, [storefrontSyncRecord, isLoading, syncStorageKey]);

  useEffect(() => {
    if (!isLoading) {
      try {
        localStorage.setItem(vanStorageKey, JSON.stringify(vanApparelStocks));
      } catch (_) {}
    }
  }, [vanApparelStocks, isLoading, vanStorageKey]);

  const handleDispatchToVanIndexedDB = (
    bandId: string,
    title: string,
    format: 'vinyl' | 'cd' | 'cassette',
    qty: number
  ) => {
    if (qty < 1) return;

    const releases = catalogReleases[bandId] || [];
    const target = releases.find((r) => r.title === title);
    if (!target) return;
    const safeFormats = target.formats || {
      vinyl: { warehouse_qty: 0 },
      cd: { warehouse_qty: 0 },
      cassette: { warehouse_qty: 0 },
    };
    const currentQty = safeFormats[format]?.warehouse_qty || 0;
    if (currentQty < qty) {
      triggerNotification(`CRITICAL: INSUFFICIENT MASTER WAREHOUSE INVENTORY OF ${format.toUpperCase()}`);
      return;
    }

    setCatalogReleases((prev) => {
      const updated = { ...prev };
      const list = updated[bandId] || [];
      updated[bandId] = list.map((r) => {
        if (r.title === title) {
          const sFormats = r.formats || {
            vinyl: { warehouse_qty: 0 },
            cd: { warehouse_qty: 0 },
            cassette: { warehouse_qty: 0 },
          };
          const sFormatVal = sFormats[format] || { warehouse_qty: 0 };
          return {
            ...r,
            formats: {
              ...sFormats,
              [format]: {
                ...sFormatVal,
                warehouse_qty: Math.max(0, sFormatVal.warehouse_qty - qty),
              },
            },
          };
        }
        return r;
      });
      return updated;
    });

    try {
      const openRequest = indexedDB.open('nexus_van_stock_db', 1);
      openRequest.onupgradeneeded = (e: any) => {
        const db = e.target?.result;
        if (!db.objectStoreNames.contains('van_stock')) {
          db.createObjectStore('van_stock', { keyPath: 'id' });
        }
      };

      openRequest.onsuccess = (e: any) => {
        const db = e.target?.result;
        const transaction = db.transaction('van_stock', 'readwrite');
        const store = transaction.objectStore('van_stock');

        const txnRecordId = `dispatch_${bandId}_${Date.now()}`;
        store.put({
          id: txnRecordId,
          bandId,
          releaseTitle: title,
          format,
          quantity: qty,
          dispatchedAt: new Date().toISOString(),
        });
      };
    } catch (dbErr) {
      console.warn('IndexedDB execution restricted:', dbErr);
    }

    triggerNotification(`SUCCESS: Allocated ${qty} ${format.toUpperCase()} to Tour Van Database.`);
  };

  const storefrontConfig = (activeBand as any)?.storefront_config || (activeBand as any)?.metadata?.storefront || {};
  const effectiveTaxRate =
    shippingSettings.tax_rate ?? bandStorefrontConfig.taxRate ?? storefrontConfig.taxRate;
  const effectiveFlatShippingRate =
    shippingSettings.base_flat_rate ??
    bandStorefrontConfig.flatShippingRate ??
    storefrontConfig.flatShippingRate;
  const effectiveFreeShippingThreshold =
    shippingSettings.free_shipping_threshold ??
    bandStorefrontConfig.freeShippingThreshold ??
    storefrontConfig.freeShippingThreshold;

  return (
    <div className="flex flex-col gap-4 bg-[#090a0f] w-full pb-6">
      {/* SECTION 1: FULL-SIZE INVENTORY MANAGER (ALWAYS OPEN) */}
      <div className="w-full bg-[#090a0f] border-b border-zinc-800/80 overflow-hidden">
        <InventoryView
          inventory={filteredInventory}
          setInventory={setInventory}
          commitInventoryMutation={commitInventoryMutation}
          inventoryAudits={inventoryAudits}
          setInventoryAudits={setInventoryAudits}
          onBack={() => {}}
          onAddNew={() => {
            setEditingItem(null);
            setActiveTab('add-item');
          }}
          onEditItem={(item) => {
            setEditingItem(item);
            setActiveTab('add-item');
          }}
          triggerNotification={triggerNotification}
          addLog={addLog}
          activeBandId={activeBandId}
          activeBand={activeBand}
          onOpenTransferModal={(itemId) => {
            onOpenTransferModal(itemId);
          }}
          onNavigateToPrinters={(reorderItem) => {
            if (reorderItem) {
              stagePendingPrinterReorderIntent(reorderItem);
            }
            setActiveTab('merchandise-printers');
          }}
          onGoToPublicStore={() => {
            setIsPublicStorefrontOpen(true);
          }}
          stagedDistroItems={stagedDistroItems}
          setStagedDistroItems={setStagedDistroItems}
          bandViewMode={bandViewMode}
        />
      </div>

      {/* SECTION 1B: BAND SHIPPING & CARRIER RULES */}
      <div className="mx-3 sm:mx-4 rounded-2xl bg-[#090a0f] border border-emerald-500/25 overflow-hidden shadow-[0_0_24px_rgba(16,185,129,0.08)]">
        <button
          type="button"
          onClick={() => setIsShippingPanelOpen((prev) => !prev)}
          aria-expanded={isShippingPanelOpen}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 bg-[#0c0e15] hover:bg-[#10131d] transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex items-center justify-center text-emerald-400 shrink-0">
              <Truck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs font-mono font-black uppercase tracking-wider text-white">
                  Shipping Rules &amp; Carrier Engine
                </h3>
                <span className="px-2 py-0.5 rounded bg-violet-500/15 border border-violet-500/35 text-[9px] font-mono font-bold uppercase text-violet-300">
                  {shippingSettings.carrier_provider === 'shippo'
                    ? 'Shippo Connector'
                    : shippingSettings.carrier_provider === 'easypost'
                      ? 'EasyPost Connector'
                      : 'Flat Rules Engine'}
                </span>
              </div>
              <p className="text-[10px] font-mono text-zinc-400 truncate mt-0.5 tabular-nums">
                Base {formatCurrency(shippingSettings.base_flat_rate, activeBandCurrency)} ·{' '}
                {shippingSettings.free_shipping_enabled
                  ? `Free at ${formatCurrency(shippingSettings.free_shipping_threshold, activeBandCurrency)}+`
                  : 'Free threshold disabled'}
                {shippingSettings.digital_only_free ? ' · Digital $0' : ''}
                {shippingSettings.heavy_vinyl_hoodie_surcharge > 0
                  ? ` · Heavy +${formatCurrency(shippingSettings.heavy_vinyl_hoodie_surcharge, activeBandCurrency)}`
                  : ''}
              </p>
            </div>
          </div>
          {isShippingPanelOpen ? (
            <ChevronUp className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
          )}
        </button>

        {isShippingPanelOpen && (
          <form
            onSubmit={handleSaveShippingSettings}
            className="p-4 border-t border-zinc-800/80 bg-[#090a0f] space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="block text-[10px] font-mono uppercase text-zinc-400">
                  Base Flat Rate ({currencySymbol})
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={shippingSettings.base_flat_rate}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      base_flat_rate: Math.max(0, parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-zinc-400">
                    Free Threshold ({currencySymbol})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setShippingSettings((prev) => ({
                        ...prev,
                        free_shipping_enabled: !prev.free_shipping_enabled,
                      }))
                    }
                    className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold uppercase border cursor-pointer ${
                      shippingSettings.free_shipping_enabled
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    {shippingSettings.free_shipping_enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!shippingSettings.free_shipping_enabled}
                  value={shippingSettings.free_shipping_threshold}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      free_shipping_threshold: Math.max(0, parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-400 disabled:opacity-40 rounded-xl px-3 py-2 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="block text-[10px] font-mono uppercase text-zinc-400">
                  Sales Tax Rate (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  step="0.1"
                  value={shippingSettings.tax_rate ?? 0}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      tax_rate: Math.min(40, Math.max(0, parseFloat(e.target.value) || 0)),
                    }))
                  }
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-violet-400 rounded-xl px-3 py-2 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="block text-[10px] font-mono uppercase text-zinc-400">
                  CD / Cassette Surcharge ({currencySymbol})
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={shippingSettings.standard_cd_tape_surcharge}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      standard_cd_tape_surcharge: Math.max(0, parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-zinc-400">
                    Heavy Vinyl / Hoodie ({currencySymbol})
                  </span>
                  {shippingSettings.heavy_vinyl_hoodie_surcharge === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setShippingSettings((prev) => ({
                          ...prev,
                          heavy_vinyl_hoodie_surcharge: 3,
                        }))
                      }
                      className="text-[9px] font-mono text-violet-300 hover:text-violet-200 underline cursor-pointer"
                    >
                      +3.00
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={shippingSettings.heavy_vinyl_hoodie_surcharge}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      heavy_vinyl_hoodie_surcharge: Math.max(0, parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-violet-400 rounded-xl px-3 py-2 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="block text-[10px] font-mono uppercase text-zinc-400">
                  International Flat ({currencySymbol})
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={shippingSettings.international_flat}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      international_flat: Math.max(0, parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-violet-400 rounded-xl px-3 py-2 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0c0e15] border border-zinc-800">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    Digital-Only Carts Free ({formatCurrency(0, activeBandCurrency)})
                  </div>
                  <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                    Skip shipping fees automatically when all items are digital downloads.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={shippingSettings.digital_only_free}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      digital_only_free: e.target.checked,
                    }))
                  }
                  className="accent-emerald-400 w-4 h-4 shrink-0 cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0c0e15] border border-zinc-800">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono font-bold text-white flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-violet-400" />
                    Carrier Calculation Provider
                  </div>
                  <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                    Pluggable engine ready for live Shippo / EasyPost rates.
                  </p>
                </div>
                <select
                  value={shippingSettings.carrier_provider || 'flat_rules'}
                  onChange={(e) =>
                    setShippingSettings((prev) => ({
                      ...prev,
                      carrier_provider: e.target.value,
                    }))
                  }
                  className="bg-[#090a0f] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-[10px] font-mono text-violet-300 focus:outline-none focus:border-violet-400"
                >
                  <option value="flat_rules">Built-in Class Rules</option>
                  <option value="shippo">Shippo Adapter (Fallback Rules)</option>
                  <option value="easypost">EasyPost Adapter (Fallback Rules)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/80">
              <button
                type="button"
                onClick={handleResetShippingDefaults}
                className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono font-bold uppercase text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
              </button>
              <button
                type="submit"
                disabled={isSavingShipping}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black text-[11px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer shadow-[0_0_16px_rgba(16,185,129,0.25)]"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingShipping ? 'Saving...' : 'Save Band Shipping Rules'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* SECTION 2: MUSIC CATALOG (COLLAPSIBLE) */}
      <V2ExpandableCard title="Music Catalog & Master Releases" defaultExpanded={false}>
        <div className="bg-[#090a0f] border-t border-zinc-900 p-1">
          {!isLoading && (
            <ReleasesCatalogTab
              labelRosterData={labelRosterData}
              setLabelRosterData={setLabelRosterData}
              catalogReleases={catalogReleases}
              setCatalogReleases={setCatalogReleases}
              catalogApparel={catalogApparel}
              setCatalogApparel={setCatalogApparel}
              vanApparelStocks={vanApparelStocks}
              setVanApparelStocks={setVanApparelStocks}
              handleDispatchToVanIndexedDB={handleDispatchToVanIndexedDB}
              showLocalToast={triggerNotification}
              forcedBandId={activeBandId}
              isCompactWorkspaceMode={true}
              viewMode={bandViewMode}
              storefrontSyncRecord={storefrontSyncRecord}
              setStorefrontSyncRecord={setStorefrontSyncRecord}
              userProfile={userProfile}
            />
          )}
        </div>
      </V2ExpandableCard>

      {/* SECTION 3: BAND'S PUBLIC STOREFRONT (DIRECT) */}
      <V2ExpandableCard title="Public Storefront" defaultExpanded={false}>
        <div className="bg-[#090a0f] border-t border-zinc-900 p-2 sm:p-3">
          <PublicStorefrontView
            catalogReleases={catalogReleases}
            catalogApparel={catalogApparel}
            filteredInventory={filteredInventory}
            liveEvents={shows}
            storefrontSyncRecord={storefrontSyncRecord}
            setStorefrontSyncRecord={setStorefrontSyncRecord}
            setCatalogReleases={setCatalogReleases}
            setCatalogApparel={setCatalogApparel}
            labelName={activeBand?.band_name || activeBand?.name || 'Official Store'}
            activeBandId={activeBandId}
            activeBand={activeBand}
            userProfile={userProfile}
            promoCodes={storefrontConfig.promoCodes}
            taxRate={effectiveTaxRate}
            flatShippingRate={effectiveFlatShippingRate}
            freeShippingThreshold={effectiveFreeShippingThreshold}
            storefrontThemeColor={storefrontConfig.themeColor || activeBand?.accent_color}
            storefrontBannerUrl={storefrontConfig.bannerUrl || activeBand?.banner_url || activeBand?.cover_url}
            onClose={() => setIsPublicStorefrontOpen(false)}
            onOpenFullscreen={() => setIsPublicStorefrontOpen(true)}
            onSaveStorefrontConfig={handleSaveStorefrontConfig}
            triggerNotification={triggerNotification}
            isInline={true}
          />
        </div>
      </V2ExpandableCard>

      {/* FULLSCREEN PUBLIC STOREFRONT OVERLAY */}
      {isPublicStorefrontOpen && (
        <PublicStorefrontView
          catalogReleases={catalogReleases}
          catalogApparel={catalogApparel}
          filteredInventory={filteredInventory}
          liveEvents={shows}
          storefrontSyncRecord={storefrontSyncRecord}
          setStorefrontSyncRecord={setStorefrontSyncRecord}
          setCatalogReleases={setCatalogReleases}
          setCatalogApparel={setCatalogApparel}
          labelName={activeBand?.band_name || activeBand?.name || 'Official Store'}
          activeBandId={activeBandId}
          activeBand={activeBand}
          userProfile={userProfile}
          promoCodes={storefrontConfig.promoCodes}
          taxRate={effectiveTaxRate}
          flatShippingRate={effectiveFlatShippingRate}
          freeShippingThreshold={effectiveFreeShippingThreshold}
          storefrontThemeColor={storefrontConfig.themeColor || activeBand?.accent_color}
          storefrontBannerUrl={storefrontConfig.bannerUrl || activeBand?.banner_url || activeBand?.cover_url}
          onClose={() => setIsPublicStorefrontOpen(false)}
          triggerNotification={triggerNotification}
        />
      )}
    </div>
  );
}
