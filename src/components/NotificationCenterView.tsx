import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { getSupabase } from '../supabase';
import { DbNotification, UserProfile } from '../types';
import { pushManager } from '../lib/pushNotifications';
import { syncGlobalUnreadBadge } from '../utils/appBadgeService';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useSessionStore } from '../store/useSessionStore';
import { useNotificationStore } from '../store/useNotificationStore';
import { useSettingsAccent } from './settings/SettingsShell';
import {
  Bell,
  X,
  Check,
  ArrowRight,
  Search,
  Trash2,
  CheckCheck,
  Sparkles,
  Volume2,
  VolumeX,
  AlertTriangle,
  ShieldAlert,
  Tag,
  Zap,
  Eye,
  PlusCircle,
  Inbox,
  Package,
  Clock,
  Radio,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface NotificationCenterViewProps {
  userProfile?: UserProfile | null;
  notifications?: DbNotification[];
  setNotifications?: React.Dispatch<React.SetStateAction<DbNotification[]>>;
  onMarkAsRead?: (id: string) => void;
  onNavigateToInventory: () => void;
  onNavigateToPost?: (postId: string) => void;
  isOpen: boolean;
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
  hideTrigger?: boolean;
}

const FILTER_CATEGORIES = [
  'ALL',
  'INVENTORY REFILL',
  'CURFEW UPDATE',
  'MARKET OFFER',
  'SYSTEM',
] as const;

export default function NotificationCenterView({
  userProfile: propUserProfile,
  notifications: propNotifications,
  setNotifications: propSetNotifications,
  onMarkAsRead: propOnMarkAsRead,
  onNavigateToInventory,
  onNavigateToPost,
  isOpen,
  onClose,
  triggerNotification,
  hideTrigger = false,
}: NotificationCenterViewProps) {
  // Direct Zustand store bindings (props remain supported for backwards compatibility)
  const storeUserProfile = useSessionStore((s) => s.userProfile);
  const storeNotifications = useNotificationStore((s) => s.items);
  const storeSetNotifications = useNotificationStore((s) => s.setNotifications);
  const storeMarkAsRead = useNotificationStore((s) => s.markAsRead);
  const storeMarkAllRead = useNotificationStore((s) => s.markAllRead);
  const storeClearAll = useNotificationStore((s) => s.clearAll);
  const storeShowToast = useNotificationStore((s) => s.showToast);

  // Dynamic 6-workspace accent (band #39ff14, promoter #facc15, label #f97316, creative #ec4899, fan_only #22d3ee, industry_pro #a855f7)
  const accent = useSettingsAccent();

  const userProfile = propUserProfile ?? storeUserProfile;
  const notifications = propNotifications ?? storeNotifications;

  const [liveBanner, setLiveBanner] = useState<DbNotification | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [showSimulateBlock, setShowSimulateBlock] = useState(false);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);

  // Keep refs stable so Supabase realtime subscription is never torn down on UI re-renders
  const userProfileRef = React.useRef(userProfile);
  const isSoundEnabledRef = React.useRef(isSoundEnabled);
  const propSetNotificationsRef = React.useRef(propSetNotifications);
  const triggerNotificationRef = React.useRef(triggerNotification);

  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  useEffect(() => {
    isSoundEnabledRef.current = isSoundEnabled;
  }, [isSoundEnabled]);

  useEffect(() => {
    propSetNotificationsRef.current = propSetNotifications;
  }, [propSetNotifications]);

  useEffect(() => {
    triggerNotificationRef.current = triggerNotification;
  }, [triggerNotification]);

  const emitToast = React.useCallback(
    (msg: string) => {
      storeShowToast(msg);
      triggerNotificationRef.current?.(msg);
    },
    [storeShowToast]
  );

  const commitNotifications = React.useCallback(
    (updater: DbNotification[] | ((prev: DbNotification[]) => DbNotification[])) => {
      storeSetNotifications(updater);
      if (propSetNotificationsRef.current && propSetNotificationsRef.current !== (storeSetNotifications as any)) {
        propSetNotificationsRef.current(updater);
      }
    },
    [storeSetNotifications]
  );

  const handleMarkItemRead = React.useCallback(
    (id: string) => {
      storeMarkAsRead(id);
      propOnMarkAsRead?.(id);
    },
    [storeMarkAsRead, propOnMarkAsRead]
  );

  // Client-side Web Audio feedback cue
  const playBeep = React.useCallback(
    (freq = 600, type: OscillatorType = 'sine', duration = 0.08) => {
      if (!isSoundEnabledRef.current || typeof window === 'undefined') return;
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(0.04, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + duration);
      } catch (e) {
        console.warn('Web Audio blocked', e);
      }
    },
    []
  );

  const currentUserId = userProfile?.id ? String(userProfile.id).trim() : '';

  // Supabase Live Subscription Pipeline
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || !currentUserId) return;

    const channelId = `notifications-realtime-${currentUserId}-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'nexus_notifications',
          filter: `user_id=eq.${currentUserId}`,
        },
        (payload: any) => {
          const rawNotif = payload.new as any;
          if (!rawNotif) return;

          const newNotif: DbNotification = {
            ...rawNotif,
            message: rawNotif.message || rawNotif.content || rawNotif.title || rawNotif.body || '',
            category: rawNotif.category || rawNotif.type || 'SYSTEM',
          };

          const currentUser = userProfileRef.current;
          const myId = currentUser?.id;
          const myEmail = currentUser?.email;

          // Never notify the actor who triggered the event
          const isActor = Boolean(
            (rawNotif.actor_id && (rawNotif.actor_id === myId || rawNotif.actor_id === myEmail)) ||
              (rawNotif.actor_email && rawNotif.actor_email === myEmail) ||
              (rawNotif.data?.actor_id &&
                (rawNotif.data?.actor_id === myId || rawNotif.data?.actor_id === myEmail)) ||
              (rawNotif.data?.actor_email && rawNotif.data?.actor_email === myEmail)
          );
          if (isActor) return;

          // Reaction notifications must target the post author directly
          const isReaction =
            newNotif.category === 'REACTION' ||
            (newNotif as any).type === 'post_reaction' ||
            (rawNotif.title && String(rawNotif.title).toUpperCase().includes('REACTION'));
          if (isReaction) {
            const isDirectRecipient = Boolean(
              (myId && newNotif.user_id === myId) ||
                (myEmail && (newNotif.user_id === myEmail || (rawNotif.data as any)?.user_id === myEmail))
            );
            if (!isDirectRecipient) return;
          } else {
            const matchesUser = !newNotif.user_id || newNotif.user_id === myId || newNotif.user_id === myEmail;
            if (!matchesUser) return;
          }

          let wasDuplicate = false;
          commitNotifications((prev) => {
            const safePrev = prev || [];
            if (safePrev.some((n) => n.id === newNotif.id)) {
              wasDuplicate = true;
              return safePrev;
            }

            const newNotifTime = new Date(newNotif.created_at || Date.now()).getTime();
            const isDuplicate = safePrev.some(
              (n) =>
                n.category === newNotif.category &&
                n.message === newNotif.message &&
                Math.abs(new Date(n.created_at || Date.now()).getTime() - newNotifTime) < 15000
            );
            if (isDuplicate) {
              wasDuplicate = true;
              return safePrev;
            }

            return [newNotif, ...safePrev];
          });

          if (wasDuplicate) return;

          if (newNotif.requires_push) {
            playBeep(880, 'triangle', 0.15);
            pushManager.notify({
              title: `Nexus Alert [${newNotif.category}]`,
              body: newNotif.message,
              category: newNotif.category?.toLowerCase() || 'system',
              priority: 'P0',
              targetTab: 'social',
              data: {
                notificationId: newNotif.id,
                category: newNotif.category,
              },
            });
            setLiveBanner(newNotif);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel).then();
    };
  }, [commitNotifications, currentUserId, playBeep]);

  const handleActionLink = (notif: DbNotification) => {
    playBeep(440, 'sine', 0.05);
    handleMarkItemRead(notif.id);
    onNavigateToInventory();
  };

  // Display-level deduplication safeguard
  const deduplicatedNotifications = useMemo(() => {
    const seenIds = new Set<string>();
    const seenMessages = new Map<string, number>();

    return (notifications || []).filter((notif) => {
      if (!notif || !notif.id) return false;
      if (seenIds.has(notif.id)) return false;
      seenIds.add(notif.id);

      const msgKey = `${notif.category || ''}:${notif.message}`;
      const notifTime = new Date(notif.created_at).getTime();

      if (seenMessages.has(msgKey)) {
        const prevTime = seenMessages.get(msgKey)!;
        if (Math.abs(notifTime - prevTime) < 5000) {
          return false;
        }
      }
      seenMessages.set(msgKey, notifTime);
      return true;
    });
  }, [notifications]);

  const unreadCount = useMemo(
    () => deduplicatedNotifications.filter((n) => !n.is_read).length,
    [deduplicatedNotifications]
  );

  useEffect(() => {
    syncGlobalUnreadBadge();
  }, [unreadCount]);

  const handleMarkAllAsRead = () => {
    playBeep(520, 'sine', 0.1);
    storeMarkAllRead();
    if (propOnMarkAsRead) {
      deduplicatedNotifications.forEach((n) => {
        if (!n.is_read) propOnMarkAsRead(n.id);
      });
    }
    setTimeout(syncGlobalUnreadBadge, 50);
  };

  const handleClearAll = () => {
    playBeep(330, 'sawtooth', 0.12);
    setShowClearAllConfirm(true);
  };

  const executeClearAll = () => {
    storeClearAll();
    if (propSetNotificationsRef.current && propSetNotificationsRef.current !== (storeSetNotifications as any)) {
      propSetNotificationsRef.current([]);
    }
    setTimeout(syncGlobalUnreadBadge, 50);
    setShowClearAllConfirm(false);
    emitToast('Notification feed cleared.');
  };

  // Trigger simulated demo alert
  const simulateNotification = (category: string) => {
    const id = `sim-${Date.now()}`;
    const timestamp = new Date().toISOString();

    let message = '';
    let requires_push = false;
    let resolvedCategory = category;

    if (category === 'INVENTORY REFILL') {
      const items = [
        'Classic Vintage Tee',
        'Skull Emblem Pullover',
        'Alternative Logo Hoodie',
        'Enamel Band Pins [Set of 3]',
      ];
      const item = items[Math.floor(Math.random() * items.length)];
      const sizes = ['S', 'M', 'L', 'XL'];
      const size = sizes[Math.floor(Math.random() * sizes.length)];
      message = `Low Stock warning: Only 3 units remaining of "${item} (${size})" in primary venue bins. Pull from backup van stockpile advised!`;
      requires_push = true;
    } else if (category === 'CURFEW UPDATE') {
      const venueAlerts = [
        'Head promoter confirmed strict 11:00 PM curfew limit tonight due to city ordinance. Excess time triggers stage mute.',
        'Local DB meter active at center sound mixing dock. Please balance guitar frequency peaks below 98dB.',
        'Set adjustment alert: Backline changeovers running 12 mins delayed. Curfew hard shut unchanged at midnight.',
      ];
      message = venueAlerts[Math.floor(Math.random() * venueAlerts.length)];
      requires_push = true;
    } else if (category === 'MARKET OFFER') {
      const guarantee = 1500 + Math.floor(Math.random() * 20) * 100;
      const venue = [
        'Starlight Ballroom',
        'Underground Vaults',
        'Electric Oasis',
        'The Iron Foundry',
        'Cosmic Lounge',
      ][Math.floor(Math.random() * 5)];
      message = `New verified flash booking inquiry: "${venue}" offered a $${guarantee} direct guarantee plus 85% merch cut for next open Thursday.`;
      requires_push = false;
    } else {
      const telemetry = [
        'Cloud transaction log partition verified. Backup encryption locked securely.',
        'Automatic sync check complete across Supabase and Stripe endpoints.',
        'Master venue settlement calculated cleanly with zero manual overrides.',
      ];
      message = telemetry[Math.floor(Math.random() * telemetry.length)];
      resolvedCategory = 'SYSTEM';
      requires_push = false;
    }

    const mockNotif: DbNotification = {
      id,
      created_at: timestamp,
      message,
      category: resolvedCategory,
      requires_push,
      is_read: false,
    };

    commitNotifications((prev) => {
      const safePrev = prev || [];
      const newNotifTime = new Date(mockNotif.created_at).getTime();
      const isDuplicate = safePrev.some(
        (n) =>
          n.category === mockNotif.category &&
          n.message === mockNotif.message &&
          Math.abs(new Date(n.created_at).getTime() - newNotifTime) < 5000
      );
      if (isDuplicate) return safePrev;
      return [mockNotif, ...safePrev];
    });

    playBeep(980, 'sine', 0.12);

    pushManager
      .notify({
        title: `${resolvedCategory} Alert`,
        body: message,
        category: 'general',
        targetTab: 'social',
      })
      .catch((err) => console.warn('[Sim] Push trigger notice:', err));

    if (requires_push) {
      setLiveBanner(mockNotif);
    } else {
      emitToast(`[Sim] ${resolvedCategory} alert added.`);
    }
  };

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return deduplicatedNotifications.filter((notif) => {
      const matchesSearch =
        !q ||
        notif.message.toLowerCase().includes(q) ||
        (notif.category || '').toLowerCase().includes(q);

      const matchesCategory =
        selectedCategory === 'ALL' ||
        notif.category?.toUpperCase() === selectedCategory.toUpperCase();

      return matchesSearch && matchesCategory;
    });
  }, [deduplicatedNotifications, searchQuery, selectedCategory]);

  const getCategoryStyles = (category: string) => {
    const cleanCat = (category || '').toUpperCase();
    if (cleanCat.includes('REFILL') || cleanCat.includes('STOCK')) {
      return {
        bg: 'bg-amber-500/10',
        border: 'border-amber-500/35',
        text: 'text-amber-300',
        accentLine: 'bg-amber-400',
        Icon: Package,
      };
    }
    if (cleanCat.includes('CURFEW') || cleanCat.includes('ALERT')) {
      return {
        bg: 'bg-rose-500/10',
        border: 'border-rose-500/35',
        text: 'text-rose-300',
        accentLine: 'bg-rose-500',
        Icon: ShieldAlert,
      };
    }
    if (cleanCat.includes('OFFER') || cleanCat.includes('MARKET')) {
      return {
        bg: 'bg-emerald-500/10',
        border: 'border-emerald-500/35',
        text: 'text-emerald-300',
        accentLine: 'bg-emerald-400',
        Icon: Sparkles,
      };
    }
    return {
      bg: accent.softBgClass,
      border: accent.borderClass,
      text: accent.textClass,
      accentLine: '',
      Icon: Radio,
    };
  };

  return (
    <>
      {/* Optional Compact Bell Trigger */}
      {!hideTrigger && (
        <button
          id="dashboard-header-bell"
          type="button"
          onClick={() => {
            playBeep(700, 'sine', 0.05);
            onClose();
          }}
          className="relative flex items-center justify-center gap-2 px-3 h-9 cursor-pointer select-none font-mono text-[11px] font-bold border border-white/[0.1] rounded-xl bg-[#090a0f]/95 hover:bg-white/[0.04] active:scale-95 transition-all z-20 group"
          style={unreadCount > 0 ? { borderColor: `${accent.hex}66` } : undefined}
          title="Toggle Notification Center"
        >
          <Bell
            className="w-3.5 h-3.5 transition-transform duration-200 group-hover:scale-110"
            style={{ color: unreadCount > 0 ? accent.hex : '#a1a1aa' }}
          />
          <span className="text-zinc-400 uppercase tracking-wider text-[9px] font-bold">Alerts</span>
          <span
            className="font-mono font-black tabular-nums"
            style={{ color: unreadCount > 0 ? accent.hex : '#71717a' }}
          >
            {unreadCount}
          </span>
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
              <span
                className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                style={{ backgroundColor: accent.hex }}
              />
              <span
                className="relative inline-flex rounded-full h-2.5 w-2.5"
                style={{ backgroundColor: accent.hex }}
              />
            </span>
          )}
        </button>
      )}

      {/* OBSIDIAN 2.0 SLIDE DRAWER */}
      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                playBeep(400, 'sine', 0.05);
                onClose();
              }}
              className="fixed inset-0 bg-black/75 backdrop-blur-md z-40"
            />

            <motion.aside
              initial={{ x: '100%', opacity: 0.96 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '100%', opacity: 0.96 }}
              transition={{ type: 'spring', damping: 28, stiffness: 220 }}
              className="fixed right-0 top-0 bottom-0 w-full sm:w-[448px] bg-[#090a0f] text-zinc-100 z-50 flex flex-col shadow-[-16px_0_60px_rgba(0,0,0,0.9)] border-l border-white/[0.08] font-sans overflow-hidden"
              id="notification-central-drawer"
              aria-label="Notification Center"
            >
              {/* Dynamic Workspace Accent Top Hairline */}
              <div
                className="h-[2px] w-full shrink-0"
                style={{
                  background: `linear-gradient(90deg, transparent, ${accent.hex}, transparent)`,
                }}
              />

              {/* Obsidian 2.0 Drawer Header */}
              <header className="px-5 pt-4 pb-3.5 border-b border-white/[0.07] bg-[#090a0f]/95 relative shrink-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${accent.hex}18`,
                        borderColor: `${accent.hex}45`,
                      }}
                    >
                      <Bell className="w-4.5 h-4.5" style={{ color: accent.hex }} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-black tracking-tight text-white uppercase truncate">
                          Notification Center
                        </h2>
                        {unreadCount > 0 && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums border"
                            style={{
                              backgroundColor: `${accent.hex}18`,
                              borderColor: `${accent.hex}55`,
                              color: accent.hex,
                            }}
                          >
                            {unreadCount} new
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {accent.label} · {userProfile?.email || 'Active Operator'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !isSoundEnabled;
                        setIsSoundEnabled(next);
                        if (next) {
                          isSoundEnabledRef.current = true;
                          playBeep(660, 'sine', 0.08);
                        }
                      }}
                      className="w-9 h-9 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] flex items-center justify-center transition-colors cursor-pointer"
                      style={isSoundEnabled ? { color: accent.hex, borderColor: `${accent.hex}44` } : { color: '#71717a' }}
                      title={isSoundEnabled ? 'Mute alert chimes' : 'Unmute alert chimes'}
                      aria-label={isSoundEnabled ? 'Mute alert chimes' : 'Unmute alert chimes'}
                    >
                      {isSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playBeep(450, 'sine', 0.05);
                        onClose();
                      }}
                      className="w-9 h-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                      aria-label="Close Notification Center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </header>

              {/* Search & Category Filter Bar */}
              <div className="px-4 py-3 bg-[#050608]/80 border-b border-white/[0.07] flex flex-col gap-2.5 shrink-0">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter alerts, offers, or venue logs..."
                    className="w-full bg-[#12151e] border border-white/[0.08] focus:border-white/25 rounded-xl pl-9 pr-8 py-2 text-xs text-white focus:outline-none placeholder:text-zinc-500 transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar items-center">
                  <Tag className="w-3 h-3 shrink-0 mr-0.5" style={{ color: accent.hex }} />
                  {FILTER_CATEGORIES.map((catName) => {
                    const isSelected = selectedCategory === catName;
                    const count =
                      catName === 'ALL'
                        ? deduplicatedNotifications.length
                        : deduplicatedNotifications.filter(
                            (n) => n.category?.toUpperCase() === catName
                          ).length;

                    return (
                      <button
                        key={catName}
                        type="button"
                        onClick={() => {
                          playBeep(650, 'sine', 0.05);
                          setSelectedCategory(catName);
                        }}
                        className={`text-[10px] font-mono tracking-wider px-2.5 py-1 rounded-lg border transition-all shrink-0 cursor-pointer ${
                          isSelected
                            ? 'font-bold text-white'
                            : 'bg-[#12151e] hover:bg-white/[0.06] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                        }`}
                        style={
                          isSelected
                            ? {
                                backgroundColor: `${accent.hex}20`,
                                borderColor: `${accent.hex}66`,
                                color: accent.hex,
                              }
                            : undefined
                        }
                      >
                        {catName} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Main Notification Feed */}
              <div className="flex-1 overflow-y-auto bg-[#050608] p-4 space-y-2.5 no-scrollbar">
                <AnimatePresence mode="popLayout">
                  {filteredNotifications.length === 0 ? (
                    <motion.div
                      key="empty-state"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="py-16 text-center space-y-4"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-[#12151e] mx-auto flex items-center justify-center border border-white/[0.08]">
                        <Inbox className="w-7 h-7 text-zinc-600" />
                      </div>
                      <div className="space-y-1 px-4">
                        <h3 className="font-semibold text-sm text-zinc-200">
                          {searchQuery || selectedCategory !== 'ALL'
                            ? 'No matching alerts'
                            : 'All caught up'}
                        </h3>
                        <p className="text-xs text-zinc-500 max-w-xs mx-auto leading-relaxed">
                          {searchQuery || selectedCategory !== 'ALL'
                            ? 'Try adjusting your search query or switching category filters above.'
                            : 'Venue signals, merch stock alerts, and booking updates will appear here in real time.'}
                        </p>
                      </div>

                      {!(searchQuery || selectedCategory !== 'ALL') && (
                        <button
                          type="button"
                          onClick={() => {
                            playBeep(750, 'sine', 0.08);
                            simulateNotification('INVENTORY REFILL');
                          }}
                          className="inline-flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-xl border transition-all font-semibold cursor-pointer"
                          style={{
                            color: accent.hex,
                            backgroundColor: `${accent.hex}14`,
                            borderColor: `${accent.hex}44`,
                          }}
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          <span>Test Sample Alert</span>
                        </button>
                      )}
                    </motion.div>
                  ) : (
                    filteredNotifications.map((notif, index) => {
                      const styles = getCategoryStyles(notif.category);
                      const CategoryIcon = styles.Icon;
                      const isUnread = !notif.is_read;
                      const isExpanded = expandedCardId === notif.id;
                      const hasFulfillment =
                        notif.category?.toUpperCase() === 'INVENTORY REFILL' ||
                        notif.message.toLowerCase().includes('low') ||
                        notif.message.toLowerCase().includes('stock');

                      return (
                        <motion.div
                          key={`${notif.id}-${index}`}
                          initial={{ opacity: 0, x: 14, y: 4 }}
                          animate={{ opacity: isUnread ? 1 : 0.68, x: 0, y: 0 }}
                          exit={{ opacity: 0, x: -16, transition: { duration: 0.14 } }}
                          transition={{ delay: Math.min(index * 0.025, 0.12) }}
                          onClick={() => {
                            playBeep(600, 'sine', 0.02);
                            if (isUnread) {
                              handleMarkItemRead(notif.id);
                            }
                            if (notif.post_id && onNavigateToPost) {
                              onNavigateToPost(notif.post_id);
                            } else {
                              setExpandedCardId(isExpanded ? null : notif.id);
                            }
                          }}
                          className={`group relative overflow-hidden rounded-xl border p-3 transition-all duration-200 text-left select-none cursor-pointer ${
                            isExpanded
                              ? 'bg-[#141824] border-white/[0.16]'
                              : 'bg-[#0d1017] hover:bg-[#121622] border-white/[0.07] hover:border-white/[0.14]'
                          }`}
                          style={
                            isUnread && !isExpanded
                              ? { borderColor: `${accent.hex}35` }
                              : undefined
                          }
                        >
                          {/* Category Left Accent Rail */}
                          <div
                            className={`absolute top-0 bottom-0 left-0 w-[3px] ${styles.accentLine}`}
                            style={!styles.accentLine ? { backgroundColor: accent.hex } : undefined}
                          />

                          {/* Top Row: Category Badge & Timestamp */}
                          <div className="flex items-center justify-between gap-2 pl-1.5">
                            <span
                              className={`inline-flex items-center gap-1 text-[9.5px] font-mono font-bold tracking-wider px-2 py-0.5 rounded-md border ${styles.bg} ${styles.border} ${styles.text}`}
                            >
                              <CategoryIcon className="w-3 h-3 shrink-0" />
                              <span>{notif.category || 'BROADCAST'}</span>
                            </span>

                            <div className="flex items-center gap-2 font-mono text-[10px] text-zinc-500 tabular-nums">
                              <span>
                                {new Date(notif.created_at).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {isUnread && (
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{
                                    backgroundColor: accent.hex,
                                    boxShadow: `0 0 8px ${accent.hex}`,
                                  }}
                                  title="Unread alert"
                                />
                              )}
                            </div>
                          </div>

                          {/* Message Body */}
                          <p
                            className={`text-xs mt-2 pl-1.5 leading-relaxed ${
                              isUnread
                                ? 'text-zinc-100 font-medium'
                                : 'text-zinc-400'
                            }`}
                          >
                            {notif.message}
                          </p>

                          {/* Expandable Detail Drawer */}
                          <AnimatePresence>
                            {isExpanded && (
                              <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                className="overflow-hidden mt-3 pt-3 pl-1.5 border-t border-white/[0.07] text-[11px] text-zinc-400 space-y-2.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="grid grid-cols-2 gap-2.5 bg-[#07080c] p-2.5 rounded-lg border border-white/[0.06] font-mono text-[10px]">
                                  <div>
                                    <span className="text-zinc-500 block">EVENT ID</span>
                                    <span className="text-zinc-200 font-semibold">
                                      #{notif.id.slice(0, 10).toUpperCase()}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-zinc-500 block">PRIORITY</span>
                                    <span
                                      className={`font-semibold ${
                                        notif.requires_push ? 'text-rose-400' : accent.textClass
                                      }`}
                                    >
                                      {notif.requires_push ? 'High Priority Push' : 'Standard Feed'}
                                    </span>
                                  </div>
                                  <div className="col-span-2">
                                    <span className="text-zinc-500 block">TIMESTAMP</span>
                                    <span className="text-zinc-300">
                                      {new Date(notif.created_at).toLocaleString()}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex gap-2 justify-end">
                                  {hasFulfillment && (
                                    <button
                                      type="button"
                                      onClick={() => handleActionLink(notif)}
                                      className={`font-bold uppercase text-[10px] px-3 py-1.5 rounded-lg tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${accent.buttonClass}`}
                                    >
                                      <Zap className="w-3 h-3" />
                                      <span>Open Inventory</span>
                                    </button>
                                  )}

                                  {isUnread ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        playBeep(800, 'sine', 0.05);
                                        handleMarkItemRead(notif.id);
                                      }}
                                      className="text-[10px] bg-white/[0.06] hover:bg-white/[0.11] text-zinc-200 hover:text-white px-3 py-1.5 rounded-lg uppercase font-semibold transition-all flex items-center gap-1 cursor-pointer border border-white/[0.1]"
                                    >
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span>Mark Read</span>
                                    </button>
                                  ) : (
                                    <span className="text-[10px] text-zinc-500 border border-white/[0.06] bg-white/[0.02] px-2.5 py-1 rounded-lg select-none self-center font-mono">
                                      Read
                                    </span>
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* Hover Quick Action Row */}
                          {!isExpanded && (
                            <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 mt-2 pt-1.5 pl-1.5 border-t border-white/[0.05] opacity-0 group-hover:opacity-100 transition-opacity">
                              {notif.post_id ? (
                                <span
                                  className="flex items-center gap-1 font-semibold"
                                  style={{ color: accent.hex }}
                                >
                                  <ArrowRight className="w-3 h-3" />
                                  <span>View Related Post</span>
                                </span>
                              ) : (
                                <span className="text-zinc-400 flex items-center gap-1 font-medium">
                                  <Eye className="w-3 h-3" />
                                  <span>Expand Details</span>
                                </span>
                              )}
                              {isUnread && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    playBeep(700, 'sine', 0.05);
                                    handleMarkItemRead(notif.id);
                                  }}
                                  className="text-[9.5px] hover:text-white transition-colors uppercase font-bold cursor-pointer"
                                  style={{ color: accent.hex }}
                                >
                                  Mark Read
                                </button>
                              )}
                            </div>
                          )}
                        </motion.div>
                      );
                    })
                  )}
                </AnimatePresence>
              </div>

              {/* Collapsible Test Trigger Block */}
              <div className="px-4 py-2.5 bg-[#090a0f] border-t border-white/[0.07] flex flex-col gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playBeep(550, 'sine', 0.05);
                    setShowSimulateBlock((prev) => !prev);
                  }}
                  className="w-full flex items-center justify-between text-[10px] font-mono font-semibold text-zinc-400 hover:text-zinc-100 px-2.5 py-1.5 rounded-lg bg-[#12151e] border border-white/[0.06] hover:border-white/[0.14] transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Zap className="w-3 h-3" style={{ color: accent.hex }} />
                    <span>ALERT SIMULATION LABS</span>
                  </span>
                  {showSimulateBlock ? (
                    <ChevronUp className="w-3.5 h-3.5 text-zinc-500" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
                  )}
                </button>

                <AnimatePresence>
                  {showSimulateBlock && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden bg-[#0d1017] border border-white/[0.07] rounded-xl p-2.5 space-y-2 text-left"
                    >
                      <p className="text-[10px] text-zinc-400 leading-relaxed">
                        Send a local test alert to verify push delivery, chimes, and live banners.
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => simulateNotification('INVENTORY REFILL')}
                          className="bg-[#090a0f] hover:bg-amber-500/10 text-zinc-300 hover:text-amber-300 border border-white/[0.07] hover:border-amber-500/35 px-2.5 py-1.5 rounded-lg text-[10px] font-mono text-left transition-colors cursor-pointer flex items-center gap-1.5"
                        >
                          <Package className="w-3 h-3 text-amber-400 shrink-0" />
                          <span>Inventory Refill</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => simulateNotification('CURFEW UPDATE')}
                          className="bg-[#090a0f] hover:bg-rose-500/10 text-zinc-300 hover:text-rose-300 border border-white/[0.07] hover:border-rose-500/35 px-2.5 py-1.5 rounded-lg text-[10px] font-mono text-left transition-colors cursor-pointer flex items-center gap-1.5"
                        >
                          <Clock className="w-3 h-3 text-rose-400 shrink-0" />
                          <span>Curfew Update</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => simulateNotification('MARKET OFFER')}
                          className="bg-[#090a0f] hover:bg-emerald-500/10 text-zinc-300 hover:text-emerald-300 border border-white/[0.07] hover:border-emerald-500/35 px-2.5 py-1.5 rounded-lg text-[10px] font-mono text-left transition-colors cursor-pointer flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span>Booking Offer</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => simulateNotification('SYSTEM')}
                          className="bg-[#090a0f] hover:bg-white/[0.06] text-zinc-300 hover:text-white border border-white/[0.07] hover:border-white/[0.2] px-2.5 py-1.5 rounded-lg text-[10px] font-mono text-left transition-colors cursor-pointer flex items-center gap-1.5"
                        >
                          <Radio className="w-3 h-3 shrink-0" style={{ color: accent.hex }} />
                          <span>System Notice</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Sticky Footer Actions */}
              <footer className="px-4 py-3 border-t border-white/[0.07] bg-[#090a0f] flex justify-between items-center gap-2 shrink-0">
                <div className="flex gap-2">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllAsRead}
                      className="text-[11px] font-semibold px-3 py-1.5 rounded-xl border transition-all flex items-center gap-1.5 cursor-pointer"
                      style={{
                        backgroundColor: `${accent.hex}18`,
                        borderColor: `${accent.hex}45`,
                        color: accent.hex,
                      }}
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Mark all read</span>
                    </button>
                  )}
                  {deduplicatedNotifications.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="text-[11px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 hover:text-white px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Clear all</span>
                    </button>
                  )}
                </div>

                <span className="text-[10px] text-zinc-500 font-mono select-none">
                  {deduplicatedNotifications.length} total
                </span>
              </footer>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Live High-Priority Interrupt Banner */}
      <AnimatePresence>
        {liveBanner && (
          <motion.div
            initial={{ opacity: 0, y: -90, scale: 0.94 }}
            animate={{ opacity: 1, y: 20, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94, y: -40 }}
            className="fixed top-0 left-4 right-4 md:left-[33%] md:right-[33%] bg-[#090a0f]/98 backdrop-blur-xl border border-white/[0.12] text-zinc-100 p-4 rounded-2xl z-[100] shadow-[0_24px_60px_rgba(0,0,0,0.9)] flex flex-col space-y-3 border-l-4 font-sans"
            style={{ borderLeftColor: accent.hex }}
            id="workspace-interrupt-banner"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-2">
              <span
                className="text-[10px] font-mono uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-md border flex items-center gap-1.5"
                style={{
                  backgroundColor: `${accent.hex}1a`,
                  borderColor: `${accent.hex}44`,
                  color: accent.hex,
                }}
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>LIVE: {liveBanner.category || 'ALERT'}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  playBeep(450, 'sine', 0.05);
                  setLiveBanner(null);
                }}
                className="text-zinc-400 hover:text-white transition-colors cursor-pointer p-1 rounded-lg hover:bg-white/[0.06]"
                aria-label="Dismiss alert banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-200 leading-relaxed text-left font-medium">
              {liveBanner.message}
            </p>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              {(liveBanner.category?.toUpperCase() === 'INVENTORY REFILL' ||
                liveBanner.message.toLowerCase().includes('low') ||
                liveBanner.message.toLowerCase().includes('stock')) && (
                <button
                  type="button"
                  onClick={() => {
                    handleActionLink(liveBanner);
                    setLiveBanner(null);
                  }}
                  className={`font-bold uppercase text-[10px] px-3.5 py-1.5 rounded-lg tracking-wider transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${accent.buttonClass}`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Open Inventory</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  playBeep(500, 'sine', 0.05);
                  handleMarkItemRead(liveBanner.id);
                  setLiveBanner(null);
                }}
                className="text-[10px] font-semibold cursor-pointer text-zinc-300 hover:text-white hover:bg-white/[0.08] border border-white/[0.1] px-3 py-1.5 rounded-lg ml-auto transition-all"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={showClearAllConfirm}
        title="Clear All Notifications?"
        description="Are you sure you want to clear all notifications from your notification list?"
        confirmLabel="Clear All"
        tone="danger"
        onCancel={() => setShowClearAllConfirm(false)}
        onConfirm={executeClearAll}
      />
    </>
  );
}
