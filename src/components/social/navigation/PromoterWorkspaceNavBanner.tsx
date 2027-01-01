import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  MapPin,
  CheckSquare,
  Banknote,
  Flame,
  ShoppingCart,
  Globe,
  Settings,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { UserProfile } from '../../../types';
import { readScopedStorageItem, writeScopedStorageItem } from '../../../utils/scopedStorage';

export interface PromoterWorkspaceNavBannerProps {
  userProfile?: UserProfile | null;
  onNavigateToTab?: (tab: string, subNav?: string) => void;
  setActiveTab?: (tab: any) => void;
  triggerNotification?: (msg: string) => void;
  portalRole?: string;
}

export function PromoterWorkspaceNavBanner({
  userProfile,
  onNavigateToTab,
  setActiveTab,
  portalRole
}: PromoterWorkspaceNavBannerProps) {
  const isPromoterRole = portalRole === 'promoter';
  const scopeId = userProfile?.id || null;
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    try {
      return readScopedStorageItem('nexus_social_promoter_nav_expanded', scopeId) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      const saved = readScopedStorageItem('nexus_social_promoter_nav_expanded', scopeId);
      if (saved === 'true' || saved === 'false') {
        setIsExpanded(saved === 'true');
      }
    } catch {
      // Ignore storage read errors
    }
  }, [scopeId]);

  if (!isPromoterRole) {
    return null;
  }

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        writeScopedStorageItem('nexus_social_promoter_nav_expanded', scopeId, String(next));
      } catch {}
      return next;
    });
  };

  const promoterAgencyName = userProfile?.promoter_metadata?.business_name || 'Promoter HQ';

  const workspaceNavItems = [
    { id: 'ROUTING', label: 'ROUTING', icon: MapPin, description: 'Tour Routing & Gig Beacons' },
    { id: 'WORKSPACE', label: 'WORKSPACE', icon: CheckSquare, description: 'Event Builder & Festival Planner' },
    { id: 'OFFERS', label: 'OFFERS', icon: Banknote, description: 'Contracts & In-App Offers Hub' },
    { id: 'STREET_TEAM', label: 'STREET TEAM', icon: Flame, description: 'Street Team Flyer Runs' },
    { id: 'SALES', label: 'SALES', icon: ShoppingCart, description: 'Live Ticket Sales & Ledger' },
    { id: 'SOCIAL', label: 'SOCIAL', icon: Globe, description: 'Promoter Alliance Social Network' }
  ];

  const handleNavClick = (itemId: string) => {
    if (itemId === 'SOCIAL') {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (typeof window !== 'undefined') {
      try {
        writeScopedStorageItem('promoter_active_tab', scopeId, itemId);
      } catch {}
    }

    if (onNavigateToTab) {
      onNavigateToTab('promoter', itemId);
    } else if (setActiveTab) {
      setActiveTab('promoter');
    } else {
      window.dispatchEvent(
        new CustomEvent('nexus_navigate', {
          detail: { tab: 'promoter', subNav: itemId }
        })
      );
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_promoter_nav', { detail: itemId }));
    }
  };

  return (
    <div className="w-full bg-[#070709] border-b border-white/[0.08] relative z-25">
      {/* Collapsible Bar Header / Quick Drawer Trigger */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#0d0d11] border-b border-white/[0.06] select-none">
        <button
          type="button"
          onClick={toggleExpanded}
          className="flex items-center gap-2 text-left group cursor-pointer focus:outline-none"
        >
          <div className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" />
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono font-bold text-white group-hover:text-amber-400 tracking-wider uppercase transition-colors">
              {promoterAgencyName}
            </span>
            <span className="text-[9px] font-mono text-amber-400/90 font-semibold tracking-wider uppercase hidden xs:inline-block">
              · Promoter
            </span>
          </div>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-wider hidden sm:inline-block">
            {isExpanded ? 'Active: SOCIAL' : 'Workspace Switcher'}
          </span>
          <button
            type="button"
            onClick={() => handleNavClick('SETTINGS')}
            aria-label="Open Promoter Settings"
            title="Promoter Settings"
            className="p-1 rounded-md bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] hover:border-amber-500/45 text-zinc-400 hover:text-amber-400 transition-colors cursor-pointer flex items-center justify-center"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleExpanded}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] hover:border-white/[0.16] text-zinc-400 hover:text-white transition-colors text-[9px] font-mono font-bold tracking-wider uppercase cursor-pointer"
            title={isExpanded ? 'Collapse Workspace Nav' : 'Expand Workspace Nav'}
          >
            <span className="text-[8px] text-zinc-400">{isExpanded ? 'COLLAPSE' : 'EXPAND'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
            )}
          </button>
        </div>
      </div>

      {/* Nav Bar Items (Collapsible) */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <div className="flex items-center justify-around px-1 py-[7px] relative w-full bg-[#0d0d11] overflow-x-auto no-scrollbar">
              {workspaceNavItems.map((item, idx) => {
                const IconComponent = item.icon;
                const isActive = item.id === 'SOCIAL';

                return (
                  <button
                    key={`promoter-workspace-nav-${item.id}-${idx}`}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    title={item.description}
                    className="flex flex-col items-center justify-center w-full min-w-[44px] pt-0.5 pb-1 group relative transition-colors cursor-pointer"
                  >
                    <IconComponent
                      className={`w-5 h-5 mb-0.5 transition-colors ${
                        isActive
                          ? 'text-amber-400'
                          : 'text-zinc-500 group-hover:text-zinc-200'
                      }`}
                    />
                    <span
                      className={`text-[8.5px] font-bold tracking-wider uppercase transition-colors ${
                        isActive ? 'text-amber-400' : 'text-zinc-500 group-hover:text-zinc-200'
                      }`}
                    >
                      {item.label}
                    </span>
                    {isActive && (
                      <div className="w-8 h-[2px] bg-[#f59e0b] rounded-t-full absolute bottom-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
