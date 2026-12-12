import React, { useState, useEffect, useMemo } from 'react';
import { labelCatalogStore } from '../../../utils/indexedDB';
import { V2ExpandableCard } from '../../V2ExpandableCard';
import InventoryView from './InventoryView';
import ReleasesCatalogTab from '../Label/ReleasesCatalogTab';
import PublicStorefrontView from '../../sales/PublicStorefrontView';
import { syncBandDiscographyToPhysicalAndDigital } from '../../../services/discographySyncService';
import { getScopedLabelCatalogKey } from '../../../services/labelService';
import { deduplicateCatalogReleases } from '../../../services/releasesService';
import {
  readBandStorefrontConfig,
  writeBandStorefrontConfig,
  type BandStorefrontSettings,
} from '../../../services/shopCommerceService';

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

  const [bandStorefrontConfig, setBandStorefrontConfig] = useState<BandStorefrontSettings>(() =>
    readBandStorefrontConfig(activeBandId, activeBand)
  );

  useEffect(() => {
    setBandStorefrontConfig(readBandStorefrontConfig(activeBandId, activeBand));
  }, [activeBandId, activeBand]);

  const handleSaveStorefrontConfig = (nextConfig: BandStorefrontSettings) => {
    const persisted = activeBandId
      ? writeBandStorefrontConfig(activeBandId, nextConfig)
      : nextConfig;
    setBandStorefrontConfig(persisted);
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
  const effectiveTaxRate = bandStorefrontConfig.taxRate ?? storefrontConfig.taxRate;
  const effectiveFlatShippingRate =
    bandStorefrontConfig.flatShippingRate ?? storefrontConfig.flatShippingRate;
  const effectiveFreeShippingThreshold =
    bandStorefrontConfig.freeShippingThreshold ?? storefrontConfig.freeShippingThreshold;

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
          onNavigateToPrinters={() => setActiveTab('merchandise-printers')}
          onGoToPublicStore={() => {
            setIsPublicStorefrontOpen(true);
          }}
          stagedDistroItems={stagedDistroItems}
          setStagedDistroItems={setStagedDistroItems}
          bandViewMode={bandViewMode}
        />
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
