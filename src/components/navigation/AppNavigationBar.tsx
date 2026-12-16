import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { isMiguelNameOrProfile } from '../social/utils/profileUtils';
import { usePttStore } from '../../store/usePttStore';
import { PTT_MAX_DURATION_MS } from '../../services/pttRadioService';
import {
  Home,
  Plus,
  Radio,
  ShieldCheck,
  ShieldAlert,
  X,
  Sparkles,
  Disc,
  DollarSign,
  Globe,
  Calendar,
  ListTodo,
  User,
  FileText,
  Plane,
  MapPin,
  Package,
  Award,
  BookOpen,
  Printer,
  BarChart2,
  Settings,
  Tag,
  HelpCircle,
  UserPlus,
  LogOut,
  ShoppingCart,
  Loader2,
} from 'lucide-react';
import { Band, UserProfile, normalizeRegisteredWorkspaces, hasRegisteredWorkspace } from '../../types';
import { 
  resolveEffectiveAvatar, 
  resolveCreativeName, 
  resolveCreativeHandle, 
  resolvePromoterName, 
  resolvePromoterHandle,
  resolvePromoterLogo,
  resolveBandName,
  resolveBandHandle,
  isFallbackPersonalCover,
  isPromoterCoverUrl,
  isCreativeCoverUrl,
  isLabelCoverUrl,
} from '../../utils/bandProfileUtils';
import { formatLocationDisplay } from '../../constants/location';

export interface AppNavigationBarProps {
  activeTab: string;
  setActiveTab: (tab: any) => void;
  dashboardV2ActiveNav?: string;
  setDashboardV2ActiveNav: (nav: any) => void;
  promoHubSubTab: 'distro' | 'stories' | 'loyalty';
  setPromoHubSubTab: (tab: 'distro' | 'stories' | 'loyalty') => void;
  triggerNotification?: (msg: string) => void;
  addLog?: (msg: string) => void;
  setIsQuickActionPanelOpen: (open: boolean) => void;
  isPttOpen: boolean;
  setIsPttOpen: (open: boolean) => void;
  isPttRecording?: boolean;
  playPttSound: (sound: 'beep-on' | 'beep-off' | 'static') => void;
  isNavMenuOpen: boolean;
  setIsNavMenuOpen: (open: boolean) => void;
  activeBand: Band | null;
  bandLogoUrl?: string;
  userProfile: UserProfile | null;
  setUserProfile: (profile: any) => void;
  handleOpenMyProfile: () => void;
  setLoginInitialTab?: (tab: any) => void;
  setIsLoggedOut?: (loggedOut: boolean) => void;
  setShowSplash?: (show: boolean) => void;
}

export function AppNavigationBar({
  activeTab,
  setActiveTab,
  dashboardV2ActiveNav,
  setDashboardV2ActiveNav,
  promoHubSubTab,
  setPromoHubSubTab,
  triggerNotification,
  addLog,
  setIsQuickActionPanelOpen,
  isPttOpen,
  setIsPttOpen,
  playPttSound,
  isNavMenuOpen,
  setIsNavMenuOpen,
  activeBand,
  bandLogoUrl,
  userProfile,
  setUserProfile,
  handleOpenMyProfile,
  setLoginInitialTab,
  setIsLoggedOut,
  setShowSplash,
}: AppNavigationBarProps) {
  const {
    isRecording: isPttRecording,
    isUploading: isPttUploading,
    recordingElapsedMs,
    unreadCount: pttUnreadCount,
    activeBandName: pttBandName,
    actions: pttActions,
  } = usePttStore();

  const PTT_HOLD_THRESHOLD_MS = 250;
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didHoldTransmitRef = useRef<boolean>(false);
  const activePointerIdRef = useRef<number | null>(null);
  const pointerDownAtRef = useRef<number>(0);
  const suppressNextClickRef = useRef<boolean>(false);
  const [isRadioPressed, setIsRadioPressed] = useState(false);

  const remainingPttSec = Math.max(
    0,
    Math.ceil((PTT_MAX_DURATION_MS - recordingElapsedMs) / 1000)
  );

  const isHomeActive =
    (activeTab === 'home-v2' || activeTab === 'home') &&
    (!dashboardV2ActiveNav || dashboardV2ActiveNav === 'EVENTS');

  const isShowsActive = ['shows', 'flights', 'setlists', 'guestlist'].includes(activeTab);

  const isSalesActive =
    ['sales', 'new-sale', 'inventory', 'add-item', 'merchandise-printers'].includes(activeTab) ||
    (activeTab === 'home-v2' &&
      (dashboardV2ActiveNav === 'SALES' || dashboardV2ActiveNav === 'MERCH'));

  const handleHomeTap = () => {
    if (isHomeActive) {
      const container = document.getElementById('v2-dashboard-scroll-container');
      container?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setActiveTab('home-v2');
    setDashboardV2ActiveNav('EVENTS');
  };

  const openPttModal = () => {
    pttActions.resetUnread();
    setIsPttOpen(true);
    playPttSound('static');
  };

  const handleRadioPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setIsRadioPressed(true);
    activePointerIdRef.current = e.pointerId;
    pointerDownAtRef.current = Date.now();
    didHoldTransmitRef.current = false;
    suppressNextClickRef.current = false;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}

    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
    }

    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      didHoldTransmitRef.current = true;
      suppressNextClickRef.current = true;
      pttActions.startRecording();
    }, PTT_HOLD_THRESHOLD_MS);
  };

  const handleRadioPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (
      activePointerIdRef.current !== null &&
      e.pointerId !== activePointerIdRef.current
    ) {
      return;
    }

    if (e.type === 'pointerleave') {
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          return;
        }
      } catch {}
    }

    setIsRadioPressed(false);
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    const elapsedMs = pointerDownAtRef.current ? Date.now() - pointerDownAtRef.current : 0;

    if (didHoldTransmitRef.current || isPttRecording) {
      didHoldTransmitRef.current = false;
      suppressNextClickRef.current = true;
      pttActions.stopRecording();
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 350);
    } else if (e.type === 'pointerup' && elapsedMs < PTT_HOLD_THRESHOLD_MS) {
      suppressNextClickRef.current = true;
      openPttModal();
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 350);
    }
  };

  const handleRadioClick = () => {
    if (suppressNextClickRef.current || didHoldTransmitRef.current || isPttRecording) {
      suppressNextClickRef.current = false;
      return;
    }
    openPttModal();
  };

  return (
    <React.Fragment>
        {/* FLOATING DARK-OBSIDIAN BOTTOM DOCK */}
        <div className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-[520px] z-40 bg-transparent pointer-events-none">
          {/* Live Hold-to-Talk Waveform & Timer Pill above dock */}
          <AnimatePresence>
            {(isPttRecording || isPttUploading) && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="mb-2 mx-auto w-fit px-3.5 py-1.5 rounded-full bg-[#090a0f]/95 backdrop-blur-md border border-rose-500/40 shadow-[0_8px_24px_rgba(0,0,0,0.75)] flex items-center gap-2.5 pointer-events-auto"
              >
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase text-rose-400 whitespace-nowrap tabular-nums">
                  {isPttUploading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
                      <span className="text-violet-300">Uploading Clip...</span>
                    </>
                  ) : (
                    <>
                      <span className="w-2 h-2 rounded-full bg-rose-500" />
                      <span>LIVE TX · {remainingPttSec}s</span>
                    </>
                  )}
                </span>
                {!isPttUploading && (
                  <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
                    {[45, 85, 60, 100, 50, 75].map((pct, i) => (
                      <div
                        key={`dock-tx-bar-${i}`}
                        className="w-[2.5px] bg-emerald-400 rounded-full"
                        style={{ height: `${pct}%` }}
                      />
                    ))}
                  </div>
                )}
                <span className="text-[10px] text-zinc-400 truncate max-w-[110px]">
                  {activeBand?.name || pttBandName}
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          <nav
            aria-label="Band workspace dock"
            className="pointer-events-auto bg-[#090a0f]/95 backdrop-blur-xl border border-emerald-400/20 rounded-2xl px-2 py-1.5 shadow-[0_14px_38px_rgba(0,0,0,0.85)] grid grid-cols-5 items-center gap-1"
          >
            {/* 1. HOME (tap again to scroll top) */}
            <button
              type="button"
              onClick={handleHomeTap}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1.5 px-1 rounded-xl border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isHomeActive
                  ? 'bg-emerald-400/12 border-emerald-400/35 text-emerald-300'
                  : 'bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              <Home className="w-4 h-4 stroke-[2]" />
              <span className="text-[10px] font-semibold tracking-tight leading-none">
                Home
              </span>
              {isHomeActive && (
                <span className="w-4 h-0.5 rounded-full bg-emerald-400 mt-0.5" />
              )}
            </button>

            {/* 2. SHOWS */}
            <button
              type="button"
              onClick={() => setActiveTab('shows')}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1.5 px-1 rounded-xl border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isShowsActive
                  ? 'bg-emerald-400/12 border-emerald-400/35 text-emerald-300'
                  : 'bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              <Calendar className="w-4 h-4 stroke-[2]" />
              <span className="text-[10px] font-semibold tracking-tight leading-none">
                Shows
              </span>
              {isShowsActive && (
                <span className="w-4 h-0.5 rounded-full bg-emerald-400 mt-0.5" />
              )}
            </button>

            {/* 3. CONTEXT-AWARE QUICK ADD (+) */}
            <button
              type="button"
              onClick={() => setIsQuickActionPanelOpen(true)}
              aria-label="Open context quick actions"
              title="Quick Actions"
              className="flex items-center justify-center min-h-[44px] h-11 rounded-xl bg-emerald-400 hover:bg-emerald-300 active:scale-95 text-[#090a0f] font-bold transition-all cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.25)]"
            >
              <Plus className="w-5 h-5 stroke-[2.75]" />
            </button>

            {/* 4. SALES / POS */}
            <button
              type="button"
              onClick={() => {
                setActiveTab('home-v2');
                setDashboardV2ActiveNav('SALES');
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1.5 px-1 rounded-xl border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isSalesActive
                  ? 'bg-emerald-400/12 border-emerald-400/35 text-emerald-300'
                  : 'bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              <ShoppingCart className="w-4 h-4 stroke-[2]" />
              <span className="text-[10px] font-semibold tracking-tight leading-none">
                Sales
              </span>
              {isSalesActive && (
                <span className="w-4 h-0.5 rounded-full bg-emerald-400 mt-0.5" />
              )}
            </button>

            {/* 5. PTT RADIO (Tap for modal, Hold >=250ms to transmit directly) */}
            <button
              type="button"
              onPointerDown={handleRadioPointerDown}
              onPointerUp={handleRadioPointerEnd}
              onPointerCancel={handleRadioPointerEnd}
              onPointerLeave={handleRadioPointerEnd}
              onClick={handleRadioClick}
              onContextMenu={(e) => e.preventDefault()}
              style={{ touchAction: isRadioPressed ? 'none' : 'manipulation' }}
              aria-label="Crew Radio — tap for feed or hold to talk"
              title="Tap to open Radio · Hold to transmit"
              className={`pointer-events-auto relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1.5 px-1 rounded-xl border transition-all cursor-pointer select-none whitespace-nowrap shrink-0 ${
                isPttRecording
                  ? 'bg-rose-500/20 border-rose-500/70 text-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.45)]'
                  : isPttOpen
                    ? 'bg-violet-500/15 border-violet-400/40 text-violet-300'
                    : 'bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              <Radio className="w-4 h-4 stroke-[2]" />
              <span className="text-[10px] font-semibold tracking-tight leading-none">
                {isPttRecording ? 'TX' : 'Radio'}
              </span>

              {isPttRecording ? (
                <span className="absolute -top-1.5 right-0.5 px-1 py-0.5 rounded bg-rose-500 text-white text-[8px] font-mono font-bold leading-none uppercase">
                  LIVE TX
                </span>
              ) : pttUnreadCount > 0 ? (
                <span className="absolute -top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-emerald-400 text-[#090a0f] text-[9px] font-mono font-bold flex items-center justify-center tabular-nums">
                  {pttUnreadCount > 9 ? '9+' : pttUnreadCount}
                </span>
              ) : null}
            </button>
          </nav>
        </div>

        {/* Navigation Menu Dropdown */}
        <AnimatePresence>
          {isNavMenuOpen && (
            <motion.div key="nav-menu-wrapper" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-50 flex overflow-hidden pointer-events-none">
              {/* Backdrop */}
              <motion.div 
                key="nav-menu-backdrop"
                initial={{ opacity: 1 }}
                animate={{ opacity: 0.5 }}
                exit={{ opacity: 1 }}
                onClick={() => setIsNavMenuOpen(false)}
                className="absolute inset-0 bg-black/75 backdrop-blur-[2px] cursor-pointer pointer-events-auto"
              />

              {/* Dropdown Body */}
              <motion.div 
                key="nav-menu-body"
                initial={{ opacity: 1, y: -10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 1, y: -10, scale: 0.95 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="absolute left-5 top-16 w-72 max-w-[88vw] h-auto bg-[#0c0e12] border-2 border-[#1c1f26] rounded-2xl flex flex-col shadow-2xl z-20 overflow-hidden pointer-events-auto"
              >
                {/* Header block with band context */}
                <div className="p-4 border-b border-[#1b1e25] bg-[#07080a] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#00ffcc]/40 bg-zinc-800">
                      <img 
                        src={bandLogoUrl || activeBand?.logo_url} 
                        alt={activeBand?.name} 
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white truncate max-w-[130px] font-sans flex items-center gap-1.5">
                        {activeBand?.name}
                        {activeBand?.is_verified ? (
                          <span title="Verified Artist"><ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /></span>
                        ) : (
                          <span title="Unverified / Fan Managed"><ShieldAlert className="w-3.5 h-3.5 text-amber-500" /></span>
                        )}
                      </h4>
                      <p className="text-[10px] text-zinc-500 font-mono tracking-wider uppercase">
                        {userProfile?.role || "Tour Manager"}
                        {!activeBand?.is_verified && " (FAN MANAGED)"}
                      </p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setIsNavMenuOpen(false)}
                    className="p-1 px-1.5 rounded border border-zinc-700 hover:border-zinc-500 bg-zinc-900/40 text-zinc-400 hover:text-white cursor-pointer active:scale-95 transition-all"
                    title="Close Menu"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>                </div>

                {/* Navigation Links */}
                <div className="h-auto max-h-[62vh] overflow-y-auto px-3.5 py-4 space-y-4 scrollbar-thin">
                  {[
                    {
                      groupTitle: "Core Access",
                      items: [
                        { tab: 'home-v2', label: 'Dashboard', icon: Home },
                        { tab: 'studio', label: 'Song Studio & Stems', icon: Disc },
                        { tab: 'new-sale', label: 'Merch POS', icon: DollarSign },
                        { tab: 'social', label: 'Social & Feed', icon: Globe },
                        { tab: 'distro-deck', label: 'Audio & Merch Hub', icon: Radio },
                      ]
                    },
                    {
                      groupTitle: "Shows & Tours",
                      items: [
                        { tab: 'shows', label: 'Shows & Tours', icon: Calendar },
                        { tab: 'setlists', label: 'Setlist Scheduler', icon: ListTodo },
                        { tab: 'guestlist', label: 'Door Guestlists', icon: User },
                        { tab: 'notes', label: 'Tour Notes Scheduler', icon: FileText },
                        { tab: 'flights', label: 'Flight Tracker', icon: Plane },
                        { tab: 'on-route-essentials', label: 'OnRoute Essentials', icon: MapPin },
                      ]
                    },
                    {
                      groupTitle: "Sales & Offline Kits",
                      items: [
                        { tab: 'inventory', label: 'Merch Inventory', icon: Package },
                        { tab: 'loyalty', label: 'VIP Loyalty Club', icon: Award },
                        { tab: 'black-book', label: 'Black Book', icon: BookOpen },
                        { tab: 'merchandise-printers', label: 'Merchandise Printers', icon: Printer },
                        { tab: 'promo-hub', label: 'Promo & Marketing', icon: Sparkles },
                        { tab: 'reports', label: 'Reports & Analytics', icon: BarChart2 },
                      ]
                    },
                    {
                      groupTitle: "Settings & Setup",
                      items: [
                        { tab: 'settings', label: 'Settings', icon: Settings },
                        { tab: 'plans', label: 'Billing & Plans', icon: Tag },
                        { tab: 'terms', label: 'Terms of Service', icon: FileText },
                        { tab: 'help-desk', label: 'Help Desk (Beta)', icon: HelpCircle }
                      ]
                    }
                  ].map((group, groupIdx) => (
                    <div key={`nav-group-${group.groupTitle}-${groupIdx}`} className="space-y-1">
                      <p className="px-2.5 pb-1.5 text-[8.5px] font-extrabold font-mono text-zinc-500 uppercase tracking-widest border-b border-zinc-800/30 pb-1 mb-1">
                        {group.groupTitle}
                      </p>
                      {group.items.map((item, idx) => {
                        const IconComponent = item.icon;
                        const isActive = item.tab === 'loyalty'
                          ? (activeTab === 'promo-hub' && promoHubSubTab === 'loyalty')
                          : item.tab === 'promo-hub'
                            ? (activeTab === 'promo-hub' && promoHubSubTab === 'stories')
                            : activeTab === item.tab;
                        return (
                          <button
                            key={`${item.tab}-${idx}`}
                            onClick={() => {
                              if (item.tab === 'loyalty') {
                                setPromoHubSubTab('loyalty');
                                setActiveTab('promo-hub');
                              } else if (item.tab === 'promo-hub') {
                                setPromoHubSubTab('stories');
                                setActiveTab('promo-hub');
                              } else if (item.tab === 'settings') {
                                setActiveTab('home-v2');
                                setDashboardV2ActiveNav('SETTINGS');
                              } else {
                                setActiveTab(item.tab as any);
                              }
                              setIsNavMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-3 px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left ${
                              isActive 
                                ? 'bg-[#00ffcc]/10 text-[#00ffcc] border-l-2 border-[#00d195] font-bold' 
                                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/20'
                            }`}
                          >
                            <IconComponent className={`w-4 h-4 ${isActive ? 'text-[#00ffcc]' : 'text-zinc-500'}`} />
                            <span>{item.label}</span>
                          </button>                        );
                      })}
                    </div>
                  ))}

                  {/* Omni-Portal Suite Console Switcher */}
                  <div className="pt-3 mt-3 border-t border-zinc-805/60 space-y-1.5">
                    {((userProfile?.email === 'admin@nexus.com' || userProfile?.account_type === 'admin')) && (
                      <React.Fragment>
                        <p className="px-2.5 pb-2 text-[8.5px] font-extrabold font-mono text-[#00ffcc] uppercase tracking-widest flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-[#00ffcc]/80" />
                          OMNI-ROLE SUITE SWITCHER
                        </p>

                    <button
                      type="button"
                      onClick={() => {
                        const updated = {
                          ...userProfile,
                          active_workspace: 'band',
                          account_type: 'industry pro'
                        };
                        setUserProfile(updated as any);
                        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
                        setActiveTab('home-v2');
                        setDashboardV2ActiveNav('EVENTS');
                        setIsNavMenuOpen(false);
                        addLog('Switched user active session to Band console mode.');
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left ${
                        userProfile?.active_workspace === 'band' || userProfile?.account_type === 'band'
                          ? 'bg-emerald-950/20 text-[#00ffcc] font-bold border-l-2 border-[#00d195]'
                          : 'text-zinc-400 hover:text-emerald-350 hover:bg-emerald-950/10'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Home className="w-4 h-4 text-[#00ffcc]" />
                        <span>Band / Artist Workspace</span>
                      </div>
                      {(userProfile?.active_workspace === 'band' || userProfile?.account_type === 'band') && (
                        <span className="text-[7px] uppercase bg-emerald-950 border border-emerald-550 text-emerald-300 px-1.5 py-0.5 rounded leading-none font-black animate-pulse">
                          ACTIVE VIEW
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const registered = normalizeRegisteredWorkspaces(userProfile?.registered_workspaces, ['creative']);
                        const updated = {
                          ...userProfile,
                          active_workspace: 'creative',
                          account_type: 'creative',
                          registered_workspaces: registered,
                          creative_metadata: userProfile?.creative_metadata || {
                            business_name: userProfile?.name + ' Studio',
                            booking_email: userProfile?.email,
                            base_location: userProfile?.target_region || 'Austin, Texas',
                            portfolio_link: '',
                            bio: 'Creative visual artist, designer, or audio tech.',
                            day_rate: '$350 / Day',
                            pricing_notes: 'Rates available upon request',
                            gear: ['Digital Audio Desk', 'Photoshop CC'],
                            skills: ['Art Direction', 'Audio Post'],
                            primary_category: 'Artist/Designer'
                          }
                        };
                        setUserProfile(updated as any);
                        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
                        window.dispatchEvent(new CustomEvent('nexus_core_user_profile_updated', { detail: updated }));
                        setActiveTab('creative');
                        setIsNavMenuOpen(false);
                        addLog?.('Switched user active session to Creative Showcase mode.');
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left ${
                        userProfile?.active_workspace === 'creative' || userProfile?.account_type === 'creative'
                          ? 'bg-violet-950/20 text-violet-300 font-bold border-l-2 border-violet-500'
                          : 'text-zinc-400 hover:text-violet-300 hover:bg-violet-950/15'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Sparkles className="w-4 h-4 text-violet-400 animate-pulse" />
                        <span>Creative / Crew Space</span>
                      </div>
                      {(userProfile?.active_workspace === 'creative' || userProfile?.account_type === 'creative') && (
                        <span className="text-[7px] uppercase bg-violet-950 border border-violet-800 text-violet-300 px-1.5 py-0.5 rounded leading-none font-black animate-pulse">
                          ACTIVE VIEW
                        </span>
                      )}
                    </button>                    
                    <button
                      onClick={() => {
                        const updated = {
                          ...userProfile,
                          active_workspace: 'promoter',
                          account_type: 'industry pro'
                        };
                        setUserProfile(updated as any);
                        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
                        setIsNavMenuOpen(false);
                        addLog?.("Switched user active session to Promoter gateway mode.");
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left ${
                        userProfile?.active_workspace === 'promoter' || userProfile?.account_type === 'promoter'
                          ? 'bg-purple-950/25 text-purple-300 font-bold border-l-2 border-purple-500'
                          : 'text-zinc-400 hover:text-purple-300 hover:bg-purple-950/15'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Radio className="w-4 h-4 text-purple-500" />
                        <span>Venue Promoter Gateway</span>
                      </div>
                      {(userProfile?.active_workspace === 'promoter' || userProfile?.account_type === 'promoter') && (
                        <span className="text-[7px] uppercase bg-purple-950 border border-purple-800 text-purple-300 px-1.5 py-0.5 rounded leading-none font-black animate-pulse">
                          ACTIVE VIEW
                        </span>
                      )}
                    </button>
                    <button
                      onClick={() => {
                        setIsNavMenuOpen(false);
                        if (!hasRegisteredWorkspace(userProfile, 'label')) {
                          try {
                            localStorage.setItem('nexus_target_register_workspace', 'LABEL');
                          } catch {}
                          window.dispatchEvent(
                            new CustomEvent('nexus_target_register_workspace', { detail: { target: 'label' } })
                          );
                          addLog?.("Prompted Label registration gate before entering Label Suite.");
                          return;
                        }
                        const updated = {
                          ...userProfile,
                          active_workspace: 'label',
                          account_type: 'industry_pro'
                        };
                        setUserProfile(updated as any);
                        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
                        window.dispatchEvent(new CustomEvent('nexus_core_user_profile_updated', { detail: updated }));
                        addLog?.("Switched user active session to Label administration mode.");
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left ${
                        userProfile?.active_workspace === 'label' || userProfile?.account_type === 'label'
                          ? 'bg-amber-950/25 text-[#FF9900] font-bold border-l-2 border-[#FF9900]'
                          : 'text-zinc-400 hover:text-amber-300 hover:bg-amber-950/15'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Globe className="w-4 h-4 text-[#FF9900]" />
                        <span>Record Label Suite</span>
                      </div>
                      {(userProfile?.active_workspace === 'label' || userProfile?.account_type === 'label') && (
                        <span className="text-[7px] uppercase bg-amber-950 border border-[#FF9900]/50 text-[#FF9900] px-1.5 py-0.5 rounded leading-none font-black animate-pulse">
                          ACTIVE VIEW
                        </span>
                      )}
                    </button>
                    <button
                      onClick={() => {
                        const updated = {
                          ...userProfile,
                          active_workspace: 'industry_pro',
                          account_type: 'industry pro'
                        };
                        setUserProfile(updated as any);
                        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
                        setActiveTab('social');
                        setIsNavMenuOpen(false);
                        addLog?.("Switched user active session to Industry Pro mode.");
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left ${
                        userProfile?.active_workspace === 'industry_pro' || userProfile?.account_type === 'industry pro' || userProfile?.account_type === 'industry_pro'
                          ? 'bg-rose-950/25 text-rose-400 font-bold border-l-2 border-rose-500'
                          : 'text-zinc-400 hover:text-rose-300 hover:bg-rose-950/15'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <User className="w-4 h-4 text-rose-500" />
                        <span>Industry Pro</span>
                      </div>
                      {userProfile?.account_type === 'industry_pro' && (
                        <span className="text-[7px] uppercase bg-rose-950 border border-rose-500/50 text-rose-400 px-1.5 py-0.5 rounded leading-none font-black animate-pulse">
                          ACTIVE VIEW
                        </span>
                      )}
                    </button>
                      </React.Fragment>
                    )}
                    <button
                      onClick={() => {
                        const currentAcc = userProfile?.account_type || 'fan_only';
                        const isFanAcc = currentAcc === 'fan' || currentAcc === 'fan_only';
                        const isProAcc = currentAcc === 'industry_pro';
                        const isCreativeAcc = currentAcc === 'creative';
                        const isPromoterAcc = currentAcc === 'promoter' || userProfile?.active_workspace === 'promoter' || activeTab === 'promoter';
                        const isLabelAcc = currentAcc === 'label';
                        const isBandAcc = currentAcc === 'band';

                        const updated = {
                          ...userProfile,
                          account_type: currentAcc
                        };
                        setUserProfile(updated as any);
                        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
                        if (isCreativeAcc) setActiveTab('creative');
                        else if (isPromoterAcc) setActiveTab('promoter');
                        else if (isLabelAcc) setActiveTab('label');
                        else if (isBandAcc) setActiveTab('home-v2');
                        else setActiveTab('social');
                        setIsNavMenuOpen(false);
                        
                        // Give React a moment to render the view if it isn't already
                        setTimeout(() => {
                          const isOwnerMiguel = isMiguelNameOrProfile(updated);
                          window.dispatchEvent(new CustomEvent('openPublicProfile', {
                            detail: isCreativeAcc ? {
                              id: updated?.id || null,
                              name: (updated as any)?.creative_metadata?.business_name || (updated as any)?.creative_name || updated?.name || (isOwnerMiguel ? 'Vortex Graphics' : 'Creative Studio'),
                              creative_name: (updated as any)?.creative_name || updated?.name,
                              business_name: (updated as any)?.creative_metadata?.business_name || (updated as any)?.creative_name || updated?.name || (isOwnerMiguel ? 'Vortex Graphics' : 'Creative Studio'),
                              legalName: updated?.full_name || updated?.name,
                              avatar: (updated as any)?.creative_avatar || updated?.avatar_url || null,
                              avatar_url: (updated as any)?.creative_avatar || updated?.avatar_url || null,
                              banner: (updated as any)?.creative_banner || updated?.banner_url || null,
                              banner_url: (updated as any)?.creative_banner || updated?.banner_url || null,
                              cover_url: (updated as any)?.creative_banner || updated?.banner_url || null,
                              location: (updated as any)?.location || updated?.city || 'USA / Global',
                              role: 'Creative',
                              type: 'creative',
                              account_type: 'creative',
                              isCreativeProfile: true,
                              isPersonal: false,
                              isYou: true,
                              badges: ['🛠️ Creative Pro', '🎨 Designer'],
                              customBadges: ['🛠️ Creative Pro', '🎨 Designer'],
                              bio: updated?.bio || (updated as any)?.creative_metadata?.bio || 'Professional creative specialist on the Nexus network.',
                              handle: (updated as any)?.creative_handle || updated?.console_handle || (isOwnerMiguel ? 'vortexgraphics' : 'creative'),
                              console_handle: (updated as any)?.creative_handle || updated?.console_handle || (isOwnerMiguel ? 'vortexgraphics' : 'creative'),
                              creative_metadata: (updated as any)?.creative_metadata || {}
                            } : isPromoterAcc ? {
                              id: (updated as any)?.promoter_id || updated?.id || (isOwnerMiguel ? 'promoter:nexuslive' : 'promoter:user'),
                              name: (updated as any)?.promoter_metadata?.brand_name || (updated as any)?.promoter_metadata?.agency_name || (updated as any)?.promoter_agency || (isOwnerMiguel ? 'Nexus Live Productions' : 'Promoter Operations'),
                              legalName: (updated as any)?.promoter_metadata?.brand_name || (updated as any)?.promoter_agency || (isOwnerMiguel ? 'Nexus Live Productions' : 'Promoter Operations'),
                              handle: isOwnerMiguel ? '@NexusLive' : `@${updated?.console_handle || 'promoter'}`,
                              console_handle: isOwnerMiguel ? '@NexusLive' : `@${updated?.console_handle || 'promoter'}`,
                              username: isOwnerMiguel ? '@NexusLive' : `@${updated?.console_handle || 'promoter'}`,
                              ...(() => {
                                const resolvedPLogo = resolvePromoterLogo(updated);
                                return {
                                  avatar: resolvedPLogo,
                                  avatar_url: resolvedPLogo,
                                  logo: resolvedPLogo,
                                  logo_url: resolvedPLogo,
                                  promoter_logo: resolvedPLogo,
                                };
                              })(),
                              banner: (updated as any)?.promoter_cover_image || (updated as any)?.promoter_metadata?.banner_url || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_cover') : null) || (isOwnerMiguel ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635' : updated?.banner_url || null),
                              banner_url: (updated as any)?.promoter_cover_image || (updated as any)?.promoter_metadata?.banner_url || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_cover') : null) || (isOwnerMiguel ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635' : updated?.banner_url || null),
                              cover: (updated as any)?.promoter_cover_image || (updated as any)?.promoter_metadata?.banner_url || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_cover') : null) || (isOwnerMiguel ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635' : updated?.banner_url || null),
                              cover_url: (updated as any)?.promoter_cover_image || (updated as any)?.promoter_metadata?.banner_url || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_cover') : null) || (isOwnerMiguel ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635' : updated?.banner_url || null),
                              promoter_cover_image: (updated as any)?.promoter_cover_image || (updated as any)?.promoter_metadata?.banner_url || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_cover') : null) || (isOwnerMiguel ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635' : updated?.banner_url || null),
                              location: updated?.city ? `${updated.city}, ${(updated as any)?.state || 'TX'}` : 'Denison, TX',
                              role: 'Event Promoter',
                              type: 'promoter',
                              account_type: 'promoter',
                              isPromoterProfile: true,
                              isPersonal: false,
                              isBandProfile: false,
                              isYou: true,
                              badges: isOwnerMiguel ? ['🎪 Event Promoter', '⚡ Nexus Live'] : ['🎪 Event Promoter'],
                              customBadges: isOwnerMiguel ? ['🎪 Event Promoter', '⚡ Nexus Live'] : ['🎪 Event Promoter'],
                              bio: (updated as any)?.promoter_metadata?.bio || (updated as any)?.promoter_bio || (isOwnerMiguel ? 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.' : 'Independent concert promoter and live events coordinator.'),
                              promoter_metadata: (updated as any)?.promoter_metadata || {}
                            } : (() => {
                              const isOwnerMiguel = isMiguelNameOrProfile(updated);
                              const userFallbackHandle = updated?.console_handle || (updated as any)?.handle || (updated as any)?.username || updated?.screen_name || (updated?.name && !updated.name.toLowerCase().includes('miguel') ? updated.name.replace(/\s+/g, '_').toLowerCase() : (updated?.email ? updated.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') : (isOwnerMiguel ? 'bdmCEO' : 'member')));
                              const personalHandle = updated?.console_handle && (!updated.console_handle.toLowerCase().includes('virulent') || isOwnerMiguel) && (!updated.console_handle.toLowerCase().includes('bdmceo') || isOwnerMiguel) && updated.console_handle !== '@user' && updated.console_handle !== 'user'
                                ? (updated.console_handle.startsWith('@') ? updated.console_handle : `@${updated.console_handle}`) 
                                : (userFallbackHandle.startsWith('@') ? userFallbackHandle : `@${userFallbackHandle}`);
                              const rawPersonalBannerCandidates = [
                                (updated as any)?.profile_cover,
                                (updated as any)?.user_banner,
                                updated?.banner_url,
                                (updated as any)?.banner,
                                (updated as any)?.cover_url,
                                typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_banner') || localStorage.getItem('nexus_banner')) : null,
                              ];
                              const cleanPersonalBanner =
                                rawPersonalBannerCandidates.find(
                                  (cand) =>
                                    typeof cand === 'string' &&
                                    cand.trim() &&
                                    !isFallbackPersonalCover(cand) &&
                                    !isPromoterCoverUrl(cand, updated) &&
                                    !isCreativeCoverUrl(cand, updated) &&
                                    !isLabelCoverUrl(cand, updated)
                                ) || null;
                              const computedLoc = formatLocationDisplay(updated);
                              const storedLoc = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_location') : null;
                              const resolvedLoc =
                                computedLoc && computedLoc !== 'Global'
                                  ? computedLoc
                                  : (storedLoc && storedLoc !== 'USA / Global' && storedLoc !== 'Global'
                                      ? storedLoc
                                      : ((updated as any)?.location && (updated as any).location !== 'USA / Global'
                                          ? (updated as any).location
                                          : 'Global'));
                              const storedBio = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
                              const resolvedBio = (updated as any)?.bio || (updated as any)?.blurb || storedBio || '';
                              const authenticName = updated?.full_name || updated?.name || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : 'Member Profile');
                              return {
                                id: updated?.id || null,
                                email: updated?.email,
                                created_at: (updated as any)?.created_at,
                                name: authenticName,
                                full_name: authenticName,
                                legalName: authenticName,
                                handle: personalHandle,
                                console_handle: personalHandle,
                                username: personalHandle,
                                avatar: updated?.avatar_url || null,
                                avatar_url: updated?.avatar_url || null,
                                banner: cleanPersonalBanner,
                                banner_url: cleanPersonalBanner,
                                cover_url: cleanPersonalBanner,
                                city: (updated as any)?.city,
                                state_province: (updated as any)?.state_province,
                                country: (updated as any)?.country,
                                homebase: (updated as any)?.homebase,
                                location: resolvedLoc,
                                genres: (updated as any)?.genres || (updated as any)?.genre_tags,
                                genre_tags: (updated as any)?.genre_tags || (updated as any)?.genres,
                                fan_genres: (updated as any)?.fan_genres,
                                top_song_title: (updated as any)?.top_song_title || (updated as any)?.favoriteSong,
                                top_song_artist: (updated as any)?.top_song_artist,
                                top_song_url: (updated as any)?.top_song_url,
                                favoriteSong: (updated as any)?.favoriteSong || (updated as any)?.top_song_title,
                                featured_youtube_url: (updated as any)?.featured_youtube_url,
                                birthday_month: (updated as any)?.birthday_month ?? null,
                                birthday_day: (updated as any)?.birthday_day ?? null,
                                show_birthday_shoutout: (updated as any)?.show_birthday_shoutout,
                                update_ticker: (updated as any)?.update_ticker || (updated as any)?.rosterTicker,
                                registered_workspaces: (updated as any)?.registered_workspaces,
                                allowed_workspaces: (updated as any)?.allowed_workspaces,
                                band_id: (updated as any)?.band_id,
                                band_name: (updated as any)?.band_name,
                                promoter_id: (updated as any)?.promoter_id,
                                creative_id: (updated as any)?.creative_id,
                                label_id: (updated as any)?.label_id,
                                is_pro: (updated as any)?.is_pro,
                                role: isFanAcc ? 'Fan Listener' : (isProAcc ? 'Industry Pro' : (updated?.role || 'Member')),
                                type: isFanAcc || isProAcc ? 'user' : (currentAcc || 'user'),
                                account_type: currentAcc,
                                isPersonal: isFanAcc || isProAcc,
                                isBandProfile: false,
                                isYou: true,
                                badges: (updated as any)?.badges || (isFanAcc ? ['🤘 Fan'] : ['💼 Industry Pro']),
                                customBadges: (updated as any)?.badges || (isFanAcc ? ['🤘 Fan'] : ['💼 Industry Pro']),
                                bio: resolvedBio,
                                followersCount: 0,
                                followingCount: 0,
                                hasProAccess: !isFanAcc
                              };
                            })()
                          }));
                        }, 100);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left text-zinc-400 hover:text-emerald-300 hover:bg-emerald-950/15"
                    >
                      <User className="w-4 h-4 text-emerald-500" />
                      <span>{userProfile?.active_workspace === 'band' ? 'View Band Profile' : 'View My Profile'}</span>
                    </button>
                    <button
                      onClick={() => {
                        setLoginInitialTab('signup');
                        setIsLoggedOut(true);
                        setShowSplash(false);
                        setIsNavMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded font-medium text-xs font-mono tracking-wide transition-all duration-150 cursor-pointer text-left text-zinc-400 hover:text-emerald-300 hover:bg-emerald-950/15"
                    >
                      <UserPlus className="w-4 h-4 text-emerald-500" />
                      <span>Create Another Account</span>
                    </button>                  </div>
                </div>

                {/* Footer Section with User Profile and LOGOUT */}
                <div className="p-4 border-t border-[#1b1e25] bg-[#07080a]/50 space-y-4">
                  {/* User avatar/name block */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-full overflow-hidden border border-emerald-500/30 bg-zinc-800 flex items-center justify-center text-xs font-black">
                        {(() => {
                          const r = userProfile?.active_workspace || userProfile?.account_type || 'industry_pro';
                          const avatar = resolveEffectiveAvatar(r, activeBand, userProfile);
                          if (avatar) {
                            return (
                              <img 
                                src={avatar} 
                                alt={userProfile?.name} 
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            );
                          }
                          const name = r === 'band' 
                            ? resolveBandName(activeBand, userProfile) 
                            : r === 'creative' 
                            ? resolveCreativeName(userProfile) 
                            : r === 'promoter' 
                            ? resolvePromoterName(userProfile) 
                            : (userProfile?.name || 'U');
                          return (
                            <span className="text-emerald-400">
                              {name?.charAt(0).toUpperCase() || 'U'}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="min-w-0">
                        <h5 className="text-[11px] font-bold text-white truncate">
                          {(() => {
                            const r = userProfile?.active_workspace || userProfile?.account_type || 'industry_pro';
                            if (r === 'industry_pro') return 'Industry Pro';
                            if (r === 'fan_only') return 'Fan Only';
                            if (r === 'promoter') return resolvePromoterName(userProfile);
                            if (r === 'creative') return resolveCreativeName(userProfile);
                            if (r === 'label') return userProfile?.label_company_name || 'Pro Label';
                            return resolveBandName(activeBand, userProfile);
                          })()}
                        </h5>
                        <p className="text-[10px] text-zinc-500 font-mono truncate">
                          {(() => {
                            const r = userProfile?.active_workspace || userProfile?.account_type || 'industry_pro';
                            if (r === 'industry_pro') return '@' + (userProfile?.console_handle || userProfile?.screen_name || 'pro_user').replace(/^@+/, '').replace(/\s+/g, '');
                            if (r === 'fan_only') return '@' + (userProfile?.console_handle || userProfile?.screen_name || 'fan_only').replace(/^@+/, '').replace(/\s+/g, '');
                            if (r === 'promoter') return '@' + resolvePromoterHandle(userProfile).replace(/^@+/, '');
                            if (r === 'creative') return '@' + resolveCreativeHandle(userProfile).replace(/^@+/, '');
                            if (r === 'label') return '@' + (userProfile?.label_url_slug || 'label_pro').replace(/^@+/, '');
                            return '@' + resolveBandHandle(activeBand, userProfile).replace(/^@+/, '');
                          })()}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setIsNavMenuOpen(false);
                        handleOpenMyProfile();
                      }}
                      className="text-[8.5px] font-mono font-bold uppercase text-rose-400 hover:text-rose-300 border border-rose-500/30 hover:border-rose-400 px-2 py-1 rounded transition-colors"
                    >
                      View Profile
                    </button>                  </div>

                  <button
                    onClick={() => {
                      setActiveTab('distro-deck');
                      setIsNavMenuOpen(false);
                    }}
                    className="w-full text-left py-2 px-3 text-zinc-500 hover:text-zinc-300 font-mono text-[8.5px] uppercase tracking-wider flex items-center justify-between transition-colors group border-b border-transparent hover:border-[#39ff14]"
                  >
                    <span className="group-hover:text-[#39ff14] transition-colors flex items-center gap-2 font-bold font-mono">
                      ⚡ [ OUR FEED & MUSIC ALLIANCES ]
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setActiveTab('landing' as any);
                      setIsNavMenuOpen(false);
                    }}
                    className="w-full text-left py-2 px-3 text-zinc-500/80 hover:text-zinc-300 font-mono text-[8.5px] uppercase tracking-wider flex items-center justify-between transition-colors group border-b border-transparent hover:border-[#A855F7]"
                  >
                    <span className="group-hover:text-[#A855F7] transition-colors flex items-center gap-2 font-bold">
                      ● [ DEV TOOL // VIEW PUBLIC LANDING GATEWAY ]
                    </span>
                  </button>
                  {/* Logout Button */}
                  <button
                    onClick={() => {
                      localStorage.removeItem('nexus_core_user_profile'); setUserProfile(null); window.location.reload();
                      setIsNavMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-red-950/20 hover:bg-red-950/40 border border-red-900/40 hover:border-red-500/50 text-red-300 hover:text-red-200 rounded font-mono font-black text-xs uppercase tracking-wider transition-all duration-300 cursor-pointer shadow-md active:scale-[0.98]"
                    title="Terminate active session and lock console"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>


    </React.Fragment>
  );
}
