import React, { useMemo, useState } from 'react';
import { Users, Coins, Package, ShoppingBag, TrendingUp } from 'lucide-react';
import { V2ExpandableCard } from '../../V2ExpandableCard';
import SalesDashboardView from '../../sales/SalesDashboardView';
import PromoHubView from './PromoHubView';
import RecentSalesFeed from './RecentSalesFeed';
import { CashDrawerLedgerCard } from '../../dashboard/CashDrawerLedgerCard';
import { useLocalePreferences } from '../../../utils/localePreferences';
import { computeBoothHudMetrics } from '../../../utils/salesPosHelpers';
import { useModalStore } from '../../../store/useModalStore';

export default function SalesWorkspace(props: any) {
  const {
    activeBand,
    activeBandId,
    addLog,
    bandCoverUrl,
    commitInventoryMutation,
    filteredInventory,
    filteredSales,
    handleDataSubmit,
    inventory,
    loyaltyMembers,
    cashTransactions = [],
    setCashTransactions,
    setSelectedSaleReceipt,
    setIsGlobalHoverPaused,
    renderCashDrawerLedgerSection,
    renderRecentSalesFeed,
    sales,
    setSales,
    setInventory,
    setLoyaltyMembers,
    setShows,
    setStagedDistroItems,
    shows,
    stagedDistroItems,
    triggerNotification,
    onOpenTransferModal,
    onOpenCashDrawer,
    onSettleShow,
    setActiveTab,
    setDashboardV2ActiveNav,
    setEditingItem,
    userProfile,
  } = props;

  const [hasCartItems, setHasCartItems] = useState(false);
  const { preferences: localePrefs } = useLocalePreferences();
  const resolvedBandId = activeBandId || activeBand?.id || '';
  const bandInventory = filteredInventory || inventory || [];
  const bandSales = filteredSales || sales || [];

  const bandCashTransactions = useMemo(
    () =>
      (cashTransactions || []).filter(
        (t: any) => !resolvedBandId || !t.band_id || t.band_id === resolvedBandId
      ),
    [cashTransactions, resolvedBandId]
  );

  const hud = useMemo(
    () =>
      computeBoothHudMetrics({
        sales: bandSales,
        inventory: bandInventory,
        cashTransactions: bandCashTransactions,
        activeCurrency: localePrefs.currency,
      }),
    [bandSales, bandInventory, bandCashTransactions, localePrefs.currency]
  );

  const grossTonightDisplay = hud.grossTonightLabel;
  const cashDrawerDisplay = hud.cashDrawerLabel;

  return (
    <div className={`flex flex-col gap-0 transition-[padding] duration-200 ${hasCartItems ? 'pb-40' : 'pb-28'}`}>
      {/* Large full width customized band card (Preserved active band visual guard) */}
      <div className="bg-[#090a0f] px-5 pt-4">
        <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-[#0e1117] h-44 md:h-52 w-full shadow-2xl flex items-center justify-center">
          {/* Background subtle glow */}
          <div className="absolute inset-0 bg-gradient-to-r from-emerald-500/10 via-[#00ffcc]/5 to-purple-500/10 opacity-30 pointer-events-none" />

          {bandCoverUrl || activeBand?.logo_url ? (
            <img
              src={bandCoverUrl || activeBand?.logo_url}
              alt={activeBand?.name}
              className="w-full h-full object-cover relative z-10"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 text-zinc-500 font-mono text-xs relative z-10">
              <Users className="w-12 h-12 text-zinc-600 animate-pulse" />
              <span>NO BRAND LOGO SET</span>
            </div>
          )}
        </div>

        {/* Band Name and Genre outside / underneath the card */}
        <div className="text-center mt-4">
          <h2 className="text-2xl md:text-3xl font-black tracking-wider uppercase font-sans text-white drop-shadow-[0_0_10px_rgba(0,255,204,0.4)] truncate max-w-full leading-tight">
            {activeBand?.name || 'Artist'}
          </h2>

          <p className="text-[10px] font-mono tracking-widest uppercase text-emerald-400 mt-1.5 leading-none">
            {activeBand?.genre || 'ACTIVE CONTEXT'}
          </p>
        </div>
      </div>

      {/* Live 4-Metric Booth HUD (Replaces legacy carousel + duplicate CTA blocks) */}
      <div className="bg-[#090a0f] px-5 pt-4 pb-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {/* Tile 1: Gross Tonight */}
          <div className="bg-[#0e1117] border border-zinc-800/90 rounded-xl p-3 flex flex-col justify-between min-h-[76px]">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                Gross Tonight
              </span>
              <TrendingUp className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
            </div>
            <div className="text-base sm:text-lg font-mono font-black text-[#00ffcc] tabular-nums truncate mt-1">
              {grossTonightDisplay}
            </div>
          </div>

          {/* Tile 2: Units Sold */}
          <div className="bg-[#0e1117] border border-zinc-800/90 rounded-xl p-3 flex flex-col justify-between min-h-[76px]">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                Units Sold
              </span>
              <ShoppingBag className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            </div>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-base sm:text-lg font-mono font-black text-white tabular-nums">
                {hud.unitsSoldTonight}
              </span>
              <span className="text-[9px] font-mono text-zinc-500 uppercase">today</span>
            </div>
          </div>

          {/* Tile 3: Cash Drawer (Tappable to open Cash Drawer Audit modal) */}
          <button
            type="button"
            onClick={() => onOpenCashDrawer?.()}
            className="bg-[#0e1117] hover:bg-[#131823] border border-zinc-800/90 hover:border-[#00ffcc]/50 rounded-xl p-3 flex flex-col justify-between min-h-[76px] text-left transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-1 w-full">
              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500 group-hover:text-zinc-300">
                Cash Drawer
              </span>
              <Coins className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            </div>
            <div className="text-base sm:text-lg font-mono font-black text-emerald-400 tabular-nums truncate w-full mt-1">
              {cashDrawerDisplay}
            </div>
          </button>

          {/* Tile 4: Table Stock (Tappable to jump to Merch Inventory) */}
          <button
            type="button"
            onClick={() => {
              if (setDashboardV2ActiveNav) setDashboardV2ActiveNav('MERCH');
              else if (setActiveTab) setActiveTab('inventory');
            }}
            className="bg-[#0e1117] hover:bg-[#131823] border border-zinc-800/90 hover:border-violet-400/50 rounded-xl p-3 flex flex-col justify-between min-h-[76px] text-left transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-1 w-full">
              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500 group-hover:text-zinc-300">
                Table Stock
              </span>
              <Package className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            </div>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-base sm:text-lg font-mono font-black text-white tabular-nums">
                {hud.tableStockTotal}
              </span>
              {hud.lowStockSkuCount > 0 ? (
                <span className="text-[9px] font-mono font-bold text-rose-400 uppercase">
                  {hud.lowStockSkuCount} low
                </span>
              ) : (
                <span className="text-[9px] font-mono text-zinc-500 uppercase">ready</span>
              )}
            </div>
          </button>
        </div>
      </div>

      {/* Spot 1: POS Checkout System */}
      <V2ExpandableCard title="POS Checkout System" defaultExpanded={true}>
        <div className="w-full">
          <SalesDashboardView
            hideBackButton={true}
            onSubmitSale={handleDataSubmit}
            inventory={bandInventory}
            setInventory={setInventory}
            commitInventoryMutation={commitInventoryMutation}
            shows={props.filteredShows || shows}
            setShows={setShows}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandId={resolvedBandId}
            activeBandName={activeBand?.name || 'Artist'}
            activeBand={activeBand}
            userProfile={userProfile}
            activeBandStripeAccountId={
              activeBand?.stripe_account_id || userProfile?.stripe_account_id || ''
            }
            onOpenTransferModal={onOpenTransferModal}
            onOpenCashDrawer={onOpenCashDrawer}
            onSettleShow={onSettleShow}
            loyaltyMembers={loyaltyMembers}
            setLoyaltyMembers={setLoyaltyMembers}
            onCartCountChange={(count) => setHasCartItems(count > 0)}
            onAddFirstMerchItem={() => {
              setDashboardV2ActiveNav?.('MERCH');
              setEditingItem?.(null);
              setActiveTab?.('add-item');
            }}
          />
        </div>
      </V2ExpandableCard>

      {/* Padding under POS Checkout System */}
      <div className="bg-[#090a0f] h-4" />

      {/* Spot 2: Cash Drawer Ledger */}
      {renderCashDrawerLedgerSection ? (
        renderCashDrawerLedgerSection()
      ) : (
        <CashDrawerLedgerCard
          activeBandId={resolvedBandId}
          cashTransactions={bandCashTransactions}
          setCashTransactions={setCashTransactions || (() => {})}
          triggerNotification={triggerNotification || (() => {})}
          addLog={addLog || (() => {})}
        />
      )}

      {/* Spot 3: VIP Club */}
      <V2ExpandableCard title="VIP Club" defaultExpanded={false}>
        <div className="bg-[#090a0f]">
          <PromoHubView
            inventory={bandInventory}
            onBack={() => {}}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandId={resolvedBandId}
            activeBandName={activeBand?.name || 'Artist'}
            activeBand={activeBand}
            stagedDistroItems={stagedDistroItems}
            setStagedDistroItems={setStagedDistroItems}
            initialSubTab="loyalty"
            subTabMode="loyalty_only"
            loyaltyMembers={loyaltyMembers}
            setLoyaltyMembers={setLoyaltyMembers}
          />
        </div>
      </V2ExpandableCard>

      {/* Spot 4: Recent Sales Feed */}
      <V2ExpandableCard title="Recent Sales Feed" defaultExpanded={false}>
        <div className="bg-[#090a0f] overflow-hidden">
          {renderRecentSalesFeed ? (
            renderRecentSalesFeed()
          ) : (
            <RecentSalesFeed
              activeBandId={resolvedBandId}
              activeBand={activeBand}
              sales={bandSales}
              inventory={bandInventory}
              setSales={setSales || (() => {})}
              addLog={addLog || (() => {})}
              setSelectedSaleReceipt={
                setSelectedSaleReceipt ||
                ((sale) => useModalStore.getState().setSelectedSaleReceipt(sale))
              }
              setIsGlobalHoverPaused={setIsGlobalHoverPaused || (() => {})}
            />
          )}
        </div>
      </V2ExpandableCard>
    </div>
  );
}
