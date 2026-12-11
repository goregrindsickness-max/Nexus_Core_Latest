import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Users,
  Database,
  ShoppingCart,
  TrendingUp,
  Globe,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { UserProfile } from '../../../types';
import { formatCaseSensitiveEntityName } from './SwipableWorkspaceEntityCard';

export interface LabelWorkspaceNavBannerProps {
  userProfile?: UserProfile | null;
  onNavigateToTab?: (tab: string, subNav?: string) => void;
  setActiveTab?: (tab: any) => void;
  triggerNotification?: (msg: string) => void;
  portalRole?: string;
}

export function LabelWorkspaceNavBanner({
  userProfile,
  onNavigateToTab,
  setActiveTab,
  portalRole,
}: LabelWorkspaceNavBannerProps) {
  const isLabelRole = portalRole === 'label' || userProfile?.active_workspace === 'label';
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  if (!isLabelRole) {
    return null;
  }

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nexus_social_label_nav_expanded', String(next));
      } catch {}
      return next;
    });
  };

  const labelDisplayName = formatCaseSensitiveEntityName(
    userProfile?.label_company_name ||
      (userProfile as any)?.label_name ||
      (userProfile as any)?.label_metadata?.label_company_name ||
      'Record Label'
  );

  const workspaceNavItems = [
    { id: 'ROSTER', label: 'ROSTER', icon: Users, description: 'Active Artist Roster & Signed Bands' },
    { id: 'CATALOG', label: 'CATALOG', icon: Database, description: 'Releases, Masters & Apparel SKUs' },
    { id: 'SALES', label: 'SALES', icon: ShoppingCart, description: 'Storefront, Mailorder & POS' },
    { id: 'FINANCE', label: 'FINANCE', icon: TrendingUp, description: 'Payout Ledger, Splits & Cash Logs' },
    { id: 'SOCIAL', label: 'SOCIAL', icon: Globe, description: 'Underground Social Network' },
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
        localStorage.setItem('label_active_tab', itemId);
      } catch {}
    }

    if (onNavigateToTab) {
      onNavigateToTab('label', itemId);
    } else if (setActiveTab) {
      setActiveTab('label');
    } else {
      window.dispatchEvent(
        new CustomEvent('nexus_navigate', {
          detail: { tab: 'label', subNav: itemId },
        })
      );
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_label_nav', { detail: itemId }));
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
          <div className="w-2 h-2 rounded-full bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.85)] animate-pulse" />
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono font-black text-white group-hover:text-orange-400 tracking-wide transition-colors">
              {labelDisplayName}
            </span>
            <span className="text-[8px] font-mono px-1.5 py-0.5 rounded bg-orange-500/10 border border-orange-500/30 text-orange-400 font-bold tracking-wider uppercase hidden xs:inline-block">
              RECORD LABEL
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
              <ChevronUp className="w-3.5 h-3.5 text-orange-400" />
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
                    key={`label-workspace-nav-${item.id}-${idx}`}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    title={item.description}
                    className="flex flex-col items-center justify-center w-full min-w-[44px] pt-0.5 pb-1 group relative transition-colors cursor-pointer"
                  >
                    {isActive && (
                      <div className="absolute inset-0 bg-orange-500/15 blur-xl rounded-full w-10 h-10 mx-auto -z-10 animate-pulse" />
                    )}
                    <IconComponent
                      className={`w-5 h-5 mb-0.5 transition-all ${
                        isActive
                          ? 'text-orange-400 drop-shadow-[0_0_8px_rgba(249,115,22,0.85)] scale-110'
                          : 'text-zinc-500 group-hover:text-zinc-300 group-hover:scale-105'
                      }`}
                    />
                    <span
                      className={`text-[8.5px] font-bold tracking-wider uppercase transition-colors ${
                        isActive
                          ? 'text-orange-400 font-black drop-shadow-[0_0_5px_rgba(249,115,22,0.5)]'
                          : 'text-zinc-500 group-hover:text-zinc-300'
                      }`}
                    >
                      {item.label}
                    </span>
                    {isActive && (
                      <div className="w-8 h-[3px] bg-orange-400 shadow-[0_0_12px_rgba(249,115,22,0.85)] rounded-t-full absolute bottom-0" />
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
