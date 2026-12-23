import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Briefcase,
  Calendar,
  Package,
  Folder,
  Users,
  Globe,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { UserProfile } from '../../../types';
import { resolveCreativeName } from '../../../utils/bandProfileUtils';
import { readScopedStorageItem, writeScopedStorageItem } from '../../../utils/scopedStorage';

export interface CreativeWorkspaceNavBannerProps {
  userProfile?: UserProfile | null;
  onNavigateToTab?: (tab: string, subNav?: string) => void;
  setActiveTab?: (tab: any) => void;
  triggerNotification?: (msg: string) => void;
  portalRole?: string;
}

export function CreativeWorkspaceNavBanner({
  userProfile,
  onNavigateToTab,
  setActiveTab,
  portalRole
}: CreativeWorkspaceNavBannerProps) {
  const isCreativeRole = portalRole === 'creative';
  const scopeId = userProfile?.id || null;
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    try {
      return readScopedStorageItem('nexus_social_creative_nav_expanded', scopeId) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      const saved = readScopedStorageItem('nexus_social_creative_nav_expanded', scopeId);
      if (saved === 'true' || saved === 'false') {
        setIsExpanded(saved === 'true');
      }
    } catch {
      // Ignore storage read errors
    }
  }, [scopeId]);

  if (!isCreativeRole) {
    return null;
  }

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        writeScopedStorageItem('nexus_social_creative_nav_expanded', scopeId, String(next));
      } catch {}
      return next;
    });
  };

  const creativeStudioName =
    resolveCreativeName(userProfile) ||
    (userProfile as any)?.creative_business_name ||
    userProfile?.creative_name ||
    userProfile?.creative_metadata?.business_name ||
    'Creative HQ';

  const workspaceNavItems = [
    { id: 'JOBS', label: 'JOBS', icon: Briefcase, description: 'Open Gig Leads & Job Board' },
    { id: 'BOOKINGS', label: 'BOOKINGS', icon: Calendar, description: 'Direct Client Bookings & Schedule' },
    { id: 'PACKAGES', label: 'PACKAGES', icon: Package, description: 'Fixed-Scope Service Packages' },
    { id: 'PORTFOLIO', label: 'PORTFOLIO', icon: Folder, description: 'Showreel Gallery & Work Showcase' },
    { id: 'TEAMS', label: 'TEAMS', icon: Users, description: 'Crew Splits & Shared Projects' },
    { id: 'SOCIAL', label: 'SOCIAL', icon: Globe, description: 'Underground Social Network' }
  ];

  const handleNavClick = (itemId: string) => {
    if (itemId === 'SOCIAL') {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (typeof window !== 'undefined') {
      writeScopedStorageItem('creative_active_tab', scopeId, itemId);
    }

    if (onNavigateToTab) {
      onNavigateToTab('creative', itemId);
    } else if (setActiveTab) {
      setActiveTab('creative');
    } else {
      window.dispatchEvent(
        new CustomEvent('nexus_navigate', {
          detail: { tab: 'creative', subNav: itemId }
        })
      );
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_creative_nav', { detail: itemId }));
    }
  };

  return (
    <div className="w-full bg-[#090a0f] border-b border-pink-500/25 shadow-[0_4px_20px_rgba(0,0,0,0.65)] relative z-20">
      {/* Collapsible Bar Header / Quick Drawer Trigger */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#090a0f]/95 border-b border-pink-500/15 select-none">
        <button
          type="button"
          onClick={toggleExpanded}
          className="flex items-center gap-2 text-left group cursor-pointer focus:outline-none min-w-0"
        >
          <div className="w-2 h-2 rounded-full bg-pink-500 shadow-[0_0_9px_rgba(236,72,153,0.9)] shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] font-mono font-black text-white group-hover:text-pink-400 tracking-widest uppercase transition-colors truncate">
              {creativeStudioName}
            </span>
            <span className="text-[8px] font-mono px-1.5 py-0.5 rounded bg-pink-500/15 border border-pink-500/45 text-pink-300 font-bold tracking-wider uppercase hidden sm:inline-block whitespace-nowrap shrink-0">
              CREATIVE PRO
            </span>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-wider hidden sm:inline-block">
            {isExpanded ? 'Active: SOCIAL' : 'Workspace Switcher'}
          </span>
          <button
            type="button"
            onClick={toggleExpanded}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-900/80 hover:bg-pink-950/50 border border-pink-500/25 hover:border-pink-400/60 text-zinc-300 hover:text-pink-200 transition-all text-[9px] font-mono font-bold tracking-wider uppercase cursor-pointer"
            title={isExpanded ? 'Collapse Workspace Nav' : 'Expand Workspace Nav'}
          >
            <span className="text-[8px] text-zinc-300">{isExpanded ? 'COLLAPSE' : 'EXPAND'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-pink-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-pink-400/80" />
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
            <div className="flex items-center justify-around px-1 py-[7px] relative w-full bg-[#090a0f] overflow-x-auto no-scrollbar">
              {workspaceNavItems.map((item, idx) => {
                const IconComponent = item.icon;
                const isActive = item.id === 'SOCIAL';

                return (
                  <button
                    key={`creative-workspace-nav-${item.id}-${idx}`}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    title={item.description}
                    className="flex flex-col items-center justify-center w-full min-w-[52px] pt-0.5 pb-1 group relative transition-colors cursor-pointer"
                  >
                    {isActive && (
                      <div className="absolute inset-0 bg-pink-500/20 blur-xl rounded-full w-10 h-10 mx-auto -z-10" />
                    )}
                    <IconComponent
                      className={`w-5 h-5 mb-0.5 transition-all ${
                        isActive
                          ? 'text-pink-400 drop-shadow-[0_0_8px_rgba(236,72,153,0.9)] scale-110'
                          : 'text-zinc-500 group-hover:text-pink-300 group-hover:scale-105'
                      }`}
                    />
                    <span
                      className={`text-[8.5px] font-bold tracking-wider uppercase transition-colors whitespace-nowrap ${
                        isActive ? 'text-pink-400 font-black drop-shadow-[0_0_6px_rgba(236,72,153,0.6)]' : 'text-zinc-500 group-hover:text-pink-200'
                      }`}
                    >
                      {item.label}
                    </span>
                    {isActive && (
                      <div className="w-8 h-[3px] bg-gradient-to-r from-pink-500 via-fuchsia-500 to-pink-500 shadow-[0_0_12px_rgba(236,72,153,0.9)] rounded-t-full absolute bottom-0" />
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
