import React, { Suspense } from 'react';
import { useBandState } from '../../hooks/useBandState';
import { useInventoryState } from '../../hooks/useInventoryState';
import { useOffersManagement } from '../../hooks/useOffersManagement';
import PremiumGate from '../PremiumGate';
import { UniversalSocialFeed } from '../social/UniversalSocialFeed';
import { saveInventoryItem, deleteInventoryItem } from '../../services/inventoryService';
import { filterOffersForBand } from '../../utils/routingOffersHelpers';
import { readBandStorefrontConfig } from '../../services/shopCommerceService';
import {
  extractUpcomingTourCities,
  stagePendingPrinterReorderIntent,
} from '../../services/merchPrintersService';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const InventoryView = lazyWithRetry(() => import('../portals/Band/InventoryView'));
const SalesDashboardView = lazyWithRetry(() => import('../sales/SalesDashboardView'));
const AddItemView = lazyWithRetry(() => import('../portals/Band/AddItemView'));
const ShowsView = lazyWithRetry(() => import('../portals/Band/ShowsView'));
const TourNotesView = lazyWithRetry(() => import('../portals/Band/TourNotesView'));
const SettingsView = lazyWithRetry(() => import('../SettingsView'));
const SetlistsView = lazyWithRetry(() => import('../portals/Band/SetlistsView'));
const GuestlistsView = lazyWithRetry(() => import('../portals/Band/GuestlistsView'));
const ReportsView = lazyWithRetry(() => import('../portals/Band/ReportsView'));
const PromoHubView = lazyWithRetry(() => import('../portals/Band/PromoHubView'));
const PlansView = lazyWithRetry(() => import('../PlansView'));
const TermsOfServiceView = lazyWithRetry(() => import('../TermsOfServiceView'));
const CreativesHubView = lazyWithRetry(() => import('../portals/Band/CreativesHubView'));
const CreativeDashboardViewV2 = lazyWithRetry(() => import('../portals/Creative/CreativeDashboardViewV2'));
const MerchandisePrintersView = lazyWithRetry(() => import('../portals/Band/MerchandisePrintersView'));
const OnRouteEssentialsView = lazyWithRetry(() => import('../portals/Band/OnRouteEssentialsView'));
const ChecklistView = lazyWithRetry(() => import('./ChecklistView'));
const HelpDeskView = lazyWithRetry(() => import('./HelpDeskView'));
const FlightsView = lazyWithRetry(() => import('./FlightsView'));
const BlackBookView = lazyWithRetry(() => import('./BlackBookView'));
const DistroDeckView = lazyWithRetry(() => import('./DistroDeckView'));
const StudioView = lazyWithRetry(() => import('./StudioView'));
const PublicStorefrontView = lazyWithRetry(() => import('../sales/PublicStorefrontView'));

import {
  Show,
  Sale,
  InventoryItem,
  TourNote,
  Band,
  UserProfile,
  ChecklistItem,
  BankItem,
  Flight,
  InventoryAudit,
  UserReview,
  LoyaltyMember,
  Offer,
  StagedDistroItem,
} from '../../types';

export interface MainTabRouterProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;

  // Home Legacy (v1) & V2 Custom Render Nodes
  dashboardRef?: React.RefObject<HTMLDivElement | null>;
  dashboardScrollPos?: React.MutableRefObject<number>;
  homeV1Content?: React.ReactNode;
  homeV2Content?: React.ReactNode;

  // Inventory
  filteredInventory: InventoryItem[];
  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  inventoryAudits: InventoryAudit[];
  setInventoryAudits: React.Dispatch<React.SetStateAction<InventoryAudit[]>>;
  setEditingItem: (item: any) => void;
  editingItem: any;
  activeBandId: string;
  setTransferPreselectedId: (id: string | null) => void;
  setIsTransferModalOpen: (open: boolean) => void;
  setDistroDeckSubTab: (tab: any) => void;
  stagedDistroItems: StagedDistroItem[];
  setStagedDistroItems: React.Dispatch<React.SetStateAction<StagedDistroItem[]>>;
  activeClearanceLevel: number;

  // Sales / Shows
  shows: Show[];
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  filteredShows: Show[];
  filteredSales: Sale[];
  sales: Sale[];
  setSales: React.Dispatch<React.SetStateAction<Sale[]>>;
  commitInventoryMutation: (items: any) => void;
  handleDataSubmit: (type: "sale" | "show" | "note", payload: any) => Promise<void>;
  activeBand: Band | null;
  setIsCashDrawerOpen: (open: boolean) => void;
  setAutoOpenSettlementShowId: (id: string | null) => void;
  loyaltyMembers: LoyaltyMember[];
  setLoyaltyMembers: React.Dispatch<React.SetStateAction<LoyaltyMember[]>>;

  // Add Item
  isOfflineSimActive: boolean;
  isOnline: boolean;
  processingGlobalSyncQueue: () => void;
  getSupabase: () => any;
  inventoryStore: any;

  // Shows Modal & Form State
  setModalType: (type: "sale" | "show" | "note" | null) => void;
  setIsModalOpen: (open: boolean) => void;
  pendingOpenShowsForm: boolean;
  setPendingOpenShowsForm: (open: boolean) => void;
  autoExpandShowId: string | null;
  setAutoExpandShowId: (id: string | null) => void;
  autoOpenSettlementShowId: string | null;
  setOnRouteVenueAddress: (addr: string | null) => void;
  offers: Offer[];
  blockedPromoters: string[];
  handleAcceptOffer: (id: string) => void;
  handleDeclineOffer: (id: string) => void;
  handleRenegotiateOffer: (id: string, text: string, targetGuarantee?: number) => void;
  handleBlockPromoter: (id: string) => void;
  handleUpdateOffer: (offer: Offer) => void;
  handleCreateOffer?: (offer: Offer) => void;
  handleCreateBatchOffers?: (offers: Offer[]) => void;

  // Tour Notes
  filteredNotes: TourNote[];
  handleDeleteNote: (id: string) => void;
  handleUpdateNote: (id: string, updates: Partial<TourNote>) => void;

  // Settings
  userProfile: UserProfile | null;
  setUserProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  venues: any[];
  setVenues: React.Dispatch<React.SetStateAction<any[]>>;
  setSettingsExpandedSection: (sec: string) => void;
  logs: string[];
  handleRestock: () => void;
  dbStatus: any;
  supabaseUrl: string;
  supabaseKey: string;
  bands: Band[];
  setBands: React.Dispatch<React.SetStateAction<Band[]>>;
  setActiveBandId: (id: string) => void;
  setIsBandModalOpen: (open: boolean) => void;
  settingsExpandedSection: string;

  // Guestlists
  selectedGuestlistShowId: string | null;
  setSelectedGuestlistShowId?: (id: string) => void;

  // Reports
  expenses: any[];
  filteredExpenses?: any[];
  setExpenses: React.Dispatch<React.SetStateAction<any[]>>;
  handleAddExpense?: (description: string, amount: number, category?: string) => void;
  handleDeleteExpense?: (id: string, name?: string) => void;

  // Promo Hub
  promoHubSubTab: any;
  promoHubSelectedItemId: string | null;

  // Plans
  userReviews: UserReview[];
  setUserReviews: React.Dispatch<React.SetStateAction<UserReview[]>>;
  activePlan: string;
  setActivePlan: (plan: string) => void;

  // Flights
  flights: Flight[];
  setFlights: React.Dispatch<React.SetStateAction<Flight[]>>;
  commitFlightMutation: (flights: Flight[]) => void;
  pendingFlightIsAdding: boolean;
  setPendingFlightIsAdding: (val: boolean) => void;

  // Checklist
  checklistItems: ChecklistItem[];
  setChecklistItems: React.Dispatch<React.SetStateAction<ChecklistItem[]>>;
  checklistBank: BankItem[];
  setChecklistBank: React.Dispatch<React.SetStateAction<BankItem[]>>;

  // On Route
  onRouteVenueAddress: string | null;

  // Distro Deck
  distroDeckSubTab: string;

  // Navigation V2 Workspace
  dashboardV2ActiveNav?: string;
  setDashboardV2ActiveNav?: (nav: any) => void;
  onNavigateToTab?: (tab: string, subNav?: string) => void;

  // Trial / Billing Read-Only Write Guards
  accountBillingStatus?: any;
  guardBandWriteAction?: (actionLabel: string) => boolean;
}

export const MainTabRouter: React.FC<MainTabRouterProps> = (props) => {
  const { bands, setBands, activeBandId, setActiveBandId, currentLoadedBandId, setCurrentLoadedBandId, editingBand, setEditingBand, deletingBandId, setDeletingBandId, bandLineup, setBandLineup, crewMembers, setCrewMembers, bandLogoUrl, setBandLogoUrl, bandCoverUrl, setBandCoverUrl, selectedMicroGenres, setSelectedMicroGenres, bandJoinRequests, setBandJoinRequests } = useBandState();
  const { inventory, setInventory, editingItem, setEditingItem, stagedDistroItems, setStagedDistroItems, inventoryAudits, setInventoryAudits } = useInventoryState();
  const { offers, setOffers, blockedPromoters, setBlockedPromoters } = useOffersManagement();
  const [isPublicStorefrontOpen, setIsPublicStorefrontOpen] = React.useState(false);

  const {
    activeTab,
    setActiveTab,
    triggerNotification,
    addLog,
    dashboardRef,
    dashboardScrollPos,
    homeV1Content,
    homeV2Content,
    filteredInventory,







    setTransferPreselectedId,
    setIsTransferModalOpen,
    setDistroDeckSubTab,


    activeClearanceLevel,
    shows,
    setShows,
    filteredShows,
    filteredSales,
    sales,
    setSales,
    commitInventoryMutation,
    handleDataSubmit,
    activeBand,
    setIsCashDrawerOpen,
    setAutoOpenSettlementShowId,
    loyaltyMembers,
    setLoyaltyMembers,
    isOfflineSimActive,
    isOnline,
    processingGlobalSyncQueue,
    getSupabase,
    inventoryStore,
    setModalType,
    setIsModalOpen,
    pendingOpenShowsForm,
    setPendingOpenShowsForm,
    autoExpandShowId,
    setAutoExpandShowId,
    autoOpenSettlementShowId,
    setOnRouteVenueAddress,


    handleAcceptOffer,
    handleDeclineOffer,
    handleRenegotiateOffer,
    handleBlockPromoter,
    handleUpdateOffer,
    handleCreateOffer,
    filteredNotes,
    handleDeleteNote,
    handleUpdateNote,
    userProfile,
    setUserProfile,
    venues,
    setVenues,
    setSettingsExpandedSection,
    logs,
    handleRestock,
    dbStatus,
    supabaseUrl,
    supabaseKey,



    setIsBandModalOpen,
    settingsExpandedSection,
    selectedGuestlistShowId,
    expenses,
    filteredExpenses,
    setExpenses,
    handleAddExpense,
    handleDeleteExpense,
    promoHubSubTab,
    promoHubSelectedItemId,
    userReviews,
    setUserReviews,
    activePlan,
    setActivePlan,
    flights,
    setFlights,
    commitFlightMutation,
    pendingFlightIsAdding,
    setPendingFlightIsAdding,
    checklistItems,
    setChecklistItems,
    checklistBank,
    setChecklistBank,
    onRouteVenueAddress,
    distroDeckSubTab,
    accountBillingStatus,
    guardBandWriteAction,
  } = props;

  const renderActiveTab = () => {
    switch (activeTab) {
      case 'home':
      return (
        <div
          className="flex-grow overflow-y-auto pb-4 scrollbar-thin"
          ref={dashboardRef}
          onScroll={(e) => {
            if (dashboardScrollPos) {
              dashboardScrollPos.current = e.currentTarget.scrollTop;
            }
          }}
        >
          {homeV1Content}
        </div>
      );

    case 'home-v2':
      return homeV2Content ? <>{homeV2Content}</> : null;

    case 'inventory':
      return (
        <div className="flex-grow overflow-y-auto">
          <InventoryView
            inventory={filteredInventory}
            setInventory={setInventory}
            commitInventoryMutation={commitInventoryMutation}
            inventoryAudits={inventoryAudits}
            setInventoryAudits={setInventoryAudits}
            onBack={() => { setActiveTab('home-v2'); }}
            onAddNew={() => { setEditingItem(null); setActiveTab('add-item'); }}
            onEditItem={(item) => { setEditingItem(item); setActiveTab('add-item'); }}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandId={activeBandId}
            activeBand={activeBand}
            onOpenTransferModal={(itemId) => {
              setTransferPreselectedId(itemId || null);
              setIsTransferModalOpen(true);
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
            activeClearanceLevel={activeClearanceLevel}
          />
          {isPublicStorefrontOpen && (() => {
            const storeCfg = readBandStorefrontConfig(activeBandId, activeBand);
            return (
              <Suspense fallback={<div className="fixed inset-0 z-[99999] bg-black" />}>
                <PublicStorefrontView
                  labelName={activeBand?.name || 'Merch Storefront'}
                  activeBand={activeBand}
                  activeBandId={activeBandId}
                  userProfile={userProfile}
                  filteredInventory={filteredInventory}
                  liveEvents={filteredShows}
                  taxRate={storeCfg.taxRate}
                  flatShippingRate={storeCfg.flatShippingRate}
                  freeShippingThreshold={storeCfg.freeShippingThreshold}
                  onClose={() => setIsPublicStorefrontOpen(false)}
                  triggerNotification={triggerNotification}
                />
              </Suspense>
            );
          })()}
        </div>
      );

    case 'new-sale':
      return (
        <div className="flex-grow overflow-y-auto">
          <SalesDashboardView
            inventory={filteredInventory || inventory}
            setInventory={setInventory}
            commitInventoryMutation={commitInventoryMutation}
            shows={filteredShows || shows}
            setShows={setShows}
            onSubmitSale={handleDataSubmit}
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandId={activeBandId}
            activeBandName={activeBand?.name}
            activeBand={activeBand}
            userProfile={userProfile}
            activeBandStripeAccountId={(activeBand as any)?.stripe_account_id || userProfile?.stripe_account_id || ''}
            onOpenTransferModal={(itemId) => {
              setTransferPreselectedId(itemId || null);
              setIsTransferModalOpen(true);
            }}
            onOpenCashDrawer={() => setIsCashDrawerOpen(true)}
            onSettleShow={(showId) => {
              setAutoOpenSettlementShowId(showId);
              setActiveTab('shows');
            }}
            loyaltyMembers={loyaltyMembers}
            setLoyaltyMembers={setLoyaltyMembers}
          />
        </div>
      );

    case 'add-item':
      return (
        <div className="flex-grow overflow-y-auto">
          <AddItemView
            isOffline={isOfflineSimActive || !isOnline}
            activeBand={activeBand}
            initialItem={editingItem || undefined}
            onBack={() => {
              setEditingItem(null);
              if (props.setDashboardV2ActiveNav) props.setDashboardV2ActiveNav('MERCH');
              setActiveTab('home-v2');
            }}
            onSave={async (savedItem) => {
              const completeItem = { ...savedItem, band_id: activeBandId } as InventoryItem;
              const saveRes = await saveInventoryItem(completeItem);
              const finalItem = saveRes.data || completeItem;
              commitInventoryMutation(finalItem);
              processingGlobalSyncQueue();
              setEditingItem(null);
              if (props.setDashboardV2ActiveNav) props.setDashboardV2ActiveNav('MERCH');
              setActiveTab('home-v2');
              return true;
            }}
            onDelete={async (itemId) => {
              await deleteInventoryItem(itemId);
              setInventory(prev => {
                const updated = prev.filter(inv => inv.id !== itemId);
                inventoryStore.setItem('nexus_master_inventory', JSON.stringify(updated)).catch(console.warn);
                return updated;
              });
              addLog(`Successfully deleted inventory item ${itemId}.`);
              setEditingItem(null);
              if (props.setDashboardV2ActiveNav) props.setDashboardV2ActiveNav('MERCH');
              setActiveTab('home-v2');
            }}
            triggerNotification={triggerNotification}
          />
        </div>
      );

    case 'shows':
      return (
        <div className="flex-grow overflow-y-auto">
          <ShowsView
            shows={filteredShows}
            setShows={setShows}
            sales={filteredSales}
            triggerNotification={triggerNotification}
            addLog={addLog}
            setModalType={setModalType}
            setIsModalOpen={setIsModalOpen}
            onBack={() => setActiveTab('home-v2')}
            bandName={activeBand?.name}
            activeBandId={activeBandId}
            initialOpenForm={pendingOpenShowsForm}
            onCloseForm={() => setPendingOpenShowsForm(false)}
            inventory={filteredInventory}
            initialExpandedShowId={autoExpandShowId}
            initialSettlementShowId={autoOpenSettlementShowId}
            onClearInitialSettlementShowId={() => setAutoOpenSettlementShowId(null)}
            onOpenOnRouteEssentials={(address: string) => {
              setOnRouteVenueAddress(address);
              setActiveTab('on-route-essentials');
            }}
            onClearInitialExpandedShowId={() => setAutoExpandShowId(null)}
            offers={filterOffersForBand(offers, activeBandId, blockedPromoters)}
            onAcceptOffer={handleAcceptOffer}
            onDeclineOffer={handleDeclineOffer}
            onRenegotiateOffer={handleRenegotiateOffer}
            onBlockPromoter={handleBlockPromoter}
            onUpdateOffer={handleUpdateOffer}
            onCreateBatchOffers={props.handleCreateBatchOffers}
            onOpenPosForShow={() => {
              setActiveTab('new-sale');
            }}
            onOpenGuestlistForShow={(showId: string) => {
              if (props.setSelectedGuestlistShowId) props.setSelectedGuestlistShowId(showId);
              setActiveTab('guestlist');
            }}
            activeBand={activeBand}
            userProfile={userProfile}
            isOffline={isOfflineSimActive || !isOnline}
            activeClearanceLevel={activeClearanceLevel}
          />
        </div>
      );

    case 'notes':
      return (
        <div className="flex-grow overflow-y-auto">
          <TourNotesView
            notes={filteredNotes}
            shows={shows}
            onBack={() => setActiveTab('home-v2')}
            onAddNote={() => { setModalType('note'); setIsModalOpen(true); }}
            onDeleteNote={handleDeleteNote}
            triggerNotification={triggerNotification}
            addLog={addLog}
            onUpdateNote={(id, updates) => handleUpdateNote(id, updates)}
            onSubmitNote={(payload) => handleDataSubmit('note', payload)}
            isOffline={isOfflineSimActive || !isOnline}
            activeBandId={activeBandId || activeBand?.id || ''}
            activeBand={activeBand}
            sales={filteredSales}
          />
        </div>
      );

    case 'settings':
      return (
        <div className="flex-grow overflow-y-auto">
          <SettingsView
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            shows={shows}
            setShows={setShows}
            inventory={filteredInventory}
            setInventory={setInventory}
            sales={sales}
            setSales={setSales}
            venues={venues}
            setVenues={setVenues}
            onBack={() => { setActiveTab('home-v2'); setSettingsExpandedSection(''); }}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandName={activeBand?.name}
            logs={logs}
            onSubmitSale={handleDataSubmit}
            handleRestock={handleRestock}
            dbStatus={dbStatus === 'unconfigured' ? 'idle' : dbStatus}
            supabaseUrl={supabaseUrl || ''}
            supabaseKey={supabaseKey || ''}
            bands={bands}
            setBands={setBands}
            activeBand={activeBand}
            setActiveBandId={setActiveBandId}
            setIsBandModalOpen={setIsBandModalOpen}
            setActiveTab={setActiveTab}
            initialExpandedSection={settingsExpandedSection}
          />
        </div>
      );

    case 'setlists':
      return (
        <div className="flex-grow overflow-y-auto">
          <SetlistsView
            shows={filteredShows || shows}
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            bandName={activeBand?.name || 'Artist'}
            activeBandId={activeBand?.id || activeBandId}
          />
        </div>
      );

    case 'guestlist':
      return (
        <div className="flex-grow overflow-y-auto">
          <GuestlistsView
            shows={filteredShows || shows}
            setShows={setShows}
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            initialShowId={selectedGuestlistShowId}
            bandName={activeBand?.name || 'Artist'}
            activeBandId={activeBand?.id || activeBandId}
            activeBand={activeBand}
          />
        </div>
      );

    case 'reports':
      return (
        <div className="flex-grow overflow-y-auto">
          <ReportsView
            sales={filteredSales || []}
            shows={filteredShows || []}
            setShows={setShows}
            inventory={filteredInventory || []}
            expenses={filteredExpenses || []}
            setExpenses={setExpenses}
            activeBandId={activeBand?.id || activeBandId}
            bandLineup={bandLineup}
            crewMembers={crewMembers}
            handleAddExpenseProp={handleAddExpense}
            handleDeleteExpenseProp={handleDeleteExpense}
            isOnline={isOnline}
            isWriteLocked={Boolean(accountBillingStatus?.isWriteLocked)}
            guardBandWriteAction={guardBandWriteAction}
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            bandName={activeBand?.name || 'Artist'}
          />
        </div>
      );

    case 'promo-hub':
      return (
        <div className="flex-grow overflow-y-auto">
          <PromoHubView
            inventory={filteredInventory}
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandName={activeBand?.name}
            loyaltyMembers={loyaltyMembers}
            setLoyaltyMembers={setLoyaltyMembers}
            initialSubTab={promoHubSubTab}
            initialSelectedItemId={promoHubSelectedItemId}
            onNavigateToTab={(tab) => setActiveTab(tab as any)}
            stagedDistroItems={stagedDistroItems}
            setStagedDistroItems={setStagedDistroItems}
          />
        </div>
      );

    case 'plans':
      return (
        <div className="flex-grow overflow-y-auto">
          <PlansView
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            userReviews={userReviews}
            setUserReviews={setUserReviews}
            activePlan={activePlan}
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            activeBand={activeBand}
            activeClearanceLevel={activeClearanceLevel}
            onSelectPlan={(plan) => {
              setActivePlan(plan);
              try {
                localStorage.setItem('nexus_core_active_plan', plan);
              } catch (_) {}
            }}
          />
        </div>
      );

    case 'terms':
      return (
        <div className="flex-grow overflow-y-auto">
          <TermsOfServiceView
            onBack={() => setActiveTab('settings')}
            triggerNotification={triggerNotification}
          />
        </div>
      );

    case 'black-book':
      return (
        <BlackBookView
          onBack={() => setActiveTab('home-v2')}
          triggerNotification={triggerNotification}
          userProfile={userProfile}
          setUserProfile={setUserProfile}
          activeBandId={activeBandId}
          activeBandName={activeBand?.name || ''}
          activeBand={activeBand}
          offers={filterOffersForBand(offers, activeBandId, blockedPromoters)}
          blockedPromoters={blockedPromoters}
          onUpdateOffer={handleUpdateOffer}
          onCreateOffer={handleCreateOffer}
          userReviews={userReviews}
          venues={venues}
          setVenues={setVenues}
        />
      );

    case 'creative':
      return (
        <div className="flex-grow overflow-y-auto bg-black">
          <CreativeDashboardViewV2
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            onLogout={() => {
              localStorage.removeItem('nexus_core_user_profile');
              window.location.reload();
            }}
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
          />
        </div>
      );

    case 'creatives-hub':
      return (
        <div className="flex-grow overflow-y-auto bg-black">
          <CreativesHubView
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandId={activeBandId || activeBand?.id || ''}
            activeBandName={activeBand?.name || 'Artist'}
            activeBand={activeBand}
            shows={filteredShows || shows}
            userProfile={userProfile}
          />
        </div>
      );

    case 'flights':
      return (
        <FlightsView
          onClose={() => {
            setActiveTab('home-v2');
            setPendingFlightIsAdding(false);
          }}
          flights={flights}
          setFlights={setFlights}
          commitFlightMutation={commitFlightMutation}
          triggerNotification={triggerNotification}
          addLog={addLog}
          initialIsAdding={pendingFlightIsAdding}
          isOffline={isOfflineSimActive || !isOnline}
        />
      );

    case 'merchandise-printers':
      return (
        <div className="flex-grow overflow-hidden">
          <MerchandisePrintersView
            onBack={() => setActiveTab('home-v2')}
            triggerNotification={triggerNotification}
            addLog={addLog}
            inventory={filteredInventory}
            userId={userProfile?.id || null}
            tourRouteCities={extractUpcomingTourCities(filteredShows || shows)}
          />
        </div>
      );

    case 'help-desk':
      return (
        <HelpDeskView
          onBack={() => setActiveTab('home-v2')}
          triggerNotification={triggerNotification}
        />
      );

    case 'checklist':
      return (
        <ChecklistView
          onBack={() => setActiveTab('home-v2')}
          checklistItems={checklistItems}
          setChecklistItems={setChecklistItems}
          checklistBank={checklistBank}
          setChecklistBank={setChecklistBank}
          triggerNotification={triggerNotification}
          addLog={addLog}
          activeBandId={activeBand?.id || activeBandId}
          activeBandName={activeBand?.name}
          shows={filteredShows || shows}
        />
      );

    case 'on-route-essentials':
      return (
        <div className="flex-grow overflow-y-auto">
          <OnRouteEssentialsView
            onBack={() => {
              setActiveTab('home-v2');
              setOnRouteVenueAddress(null);
            }}
            venueAddress={onRouteVenueAddress}
            shows={filteredShows || shows}
            activeBand={activeBand}
            activeBandId={activeBand?.id || activeBandId}
          />
        </div>
      );

    case 'studio':
      return (
        <StudioView
          activeBand={activeBand}
          activeBandId={activeBand?.id || activeBandId}
          userProfile={userProfile}
          activeClearanceLevel={activeClearanceLevel}
          onBack={() => setActiveTab('home-v2')}
          triggerNotification={triggerNotification}
        />
      );

    case 'distro-deck':
      return (
        <DistroDeckView
          inventory={filteredInventory}
          triggerNotification={triggerNotification}
          onBack={() => setActiveTab('home-v2')}
          onNavigateToTab={(tab) => setActiveTab(tab)}
          stagedDistroItems={stagedDistroItems}
          setStagedDistroItems={setStagedDistroItems}
          initialSubTab={distroDeckSubTab}
        />
      );

    case 'social':
    case 'feed':
    case 'messages':
    case 'inbox':
    case 'shop':
    case 'forum':
    case 'photopit':
    case 'gallery':
    case 'reels':
    case 'clips':
      return (
        <div className="fixed inset-0 z-50 bg-[#030303] overflow-hidden w-full h-full flex flex-col">
          <UniversalSocialFeed
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            portalRole={
              (userProfile?.account_type === 'fan' || userProfile?.account_type === 'fan_only' || userProfile?.active_workspace === 'fan_only') ? 'fan_only' :
              userProfile?.active_workspace === 'creative' ? 'creative' :
              userProfile?.active_workspace === 'label' ? 'label' :
              userProfile?.active_workspace === 'promoter' ? 'promoter' :
              userProfile?.active_workspace === 'band' ? 'band' :
              'industry_pro'
            }
            activeBand={activeBand}
            bands={bands}
            setBands={setBands}
            shows={shows}
            setShows={setShows}
            onLogout={() => {
              localStorage.removeItem('nexus_core_user_profile');
              setUserProfile(null);
              window.location.reload();
            }}
            onBack={() => {
              const target = userProfile?.active_workspace;
              if (target === 'creative') setActiveTab('creative');
              else if (target === 'label') setActiveTab('label');
              else if (target === 'promoter') setActiveTab('promoter');
              else setActiveTab('home-v2');
            }}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandId={activeBandId}
            setActiveBandId={props.setActiveBandId}
            onNavigateToTab={props.onNavigateToTab || ((tab: string, subNav?: string) => {
              if (subNav && props.setDashboardV2ActiveNav) {
                props.setDashboardV2ActiveNav(subNav as any);
              }
              setActiveTab(tab);
            })}
            setActiveTab={setActiveTab}
            setDashboardV2ActiveNav={props.setDashboardV2ActiveNav}
            dashboardV2ActiveNav={props.dashboardV2ActiveNav}
            onUpdateBandLogo={(newUrl) => {
              if (activeBand) {
                const updatedBand = { ...activeBand, logo_url: newUrl };
                setBands((prevBands) =>
                  prevBands.map((b) => (b.id === activeBand.id ? updatedBand : b))
                );
              }
            }}
          />
        </div>
      );

      default:
        return null;
    }
  };

  const isSecondaryDockTab = [
    'shows',
    'sales',
    'new-sale',
    'inventory',
    'add-item',
    'studio',
    'finance',
    'reports',
    'flights',
    'checklist',
    'notes',
    'guestlist',
    'setlists',
    'merchandise-printers',
    'black-book',
    'promo-hub',
    'distro-deck',
    'on-route-essentials',
  ].includes(activeTab as string);

  return (
    <Suspense fallback={null}>
      {isSecondaryDockTab ? (
        <div className="flex-1 w-full pb-24 flex flex-col">
          {renderActiveTab()}
        </div>
      ) : (
        renderActiveTab()
      )}
    </Suspense>
  );
};

export default MainTabRouter;
