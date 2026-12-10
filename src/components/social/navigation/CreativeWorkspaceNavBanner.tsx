import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Briefcase,
  Calendar,
  Folder,
  Users,
  Globe,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { UserProfile } from '../../../types';
import { resolveCreativeName } from '../../../utils/bandProfileUtils';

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
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  if (!isCreativeRole) {
    return null;
  }

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nexus_social_creative_nav_expanded', String(next));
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
      localStorage.setItem('creative_active_tab', itemId);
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
    <div className="w-full bg-[#08090c] border-b border-zinc-900/90 shadow-[0_4px_20px_rgba(0,0,0,0.6)] relative z-25">
      {/* Collapsible Bar Header / Quick Drawer Trigger */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#0c0e12]/90 border-b border-zinc-900/60 select-none">
        <button
          type="button"
          onClick={toggleExpanded}
          className="flex items-center gap-2 text-left group cursor-pointer focus:outline-none"
        >
          <div className="w-2 h-2 rounded-full bg-purple-400 shadow-[0_0_8px_rgba(168,85,247,0.85)] animate-pulse" />
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono font-black text-white group-hover:text-purple-400 tracking-widest uppercase transition-colors">
              {creativeStudioName}
            </span>
            <span className="text-[8px] font-mono px-1.5 py-0.5 rounded bg-purple-500/10 border border-purple-500/30 text-purple-400 font-bold tracking-wider uppercase hidden xs:inline-block">
              CREATIVE PRO
            </span>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-wider hidden sm:inline-block">
            {isExpanded ? 'Active: SOCIAL' : 'Workspace Switcher'}
          </span>
          <button
            type="button"
            onClick={toggleExpanded}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800/80 hover:border-zinc-700 text-zinc-400 hover:text-white transition-all text-[9px] font-mono font-bold tracking-wider uppercase cursor-pointer"
            title={isExpanded ? 'Collapse Workspace Nav' : 'Expand Workspace Nav'}
          >
            <span className="text-[8px] text-zinc-400">{isExpanded ? 'COLLAPSE' : 'EXPAND'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-purple-400" />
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
            <div className="flex items-center justify-around px-1 py-[7px] relative w-full bg-[#0c0e12] overflow-x-auto no-scrollbar">
              {workspaceNavItems.map((item, idx) => {
                const IconComponent = item.icon;
                const isActive = item.id === 'SOCIAL';

                return (
                  <button
                    key={`creative-workspace-nav-${item.id}-${idx}`}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    title={item.description}
                    className="flex flex-col items-center justify-center w-full min-w-[44px] pt-0.5 pb-1 group relative transition-colors cursor-pointer"
                  >
                    {isActive && (
                      <div className="absolute inset-0 bg-purple-500/15 blur-xl rounded-full w-10 h-10 mx-auto -z-10 animate-pulse" />
                    )}
                    <IconComponent
                      className={`w-5 h-5 mb-0.5 transition-all ${
                        isActive
                          ? 'text-purple-400 drop-shadow-[0_0_8px_rgba(168,85,247,0.85)] scale-110'
                          : 'text-zinc-500 group-hover:text-zinc-300 group-hover:scale-105'
                      }`}
                    />
                    <span
                      className={`text-[8.5px] font-bold tracking-wider uppercase transition-colors ${
                        isActive ? 'text-purple-400 font-black drop-shadow-[0_0_5px_rgba(168,85,247,0.5)]' : 'text-zinc-500 group-hover:text-zinc-300'
                      }`}
                    >
                      {item.label}
                    </span>
                    {isActive && (
                      <div className="w-8 h-[3px] bg-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.85)] rounded-t-full absolute bottom-0" />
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
