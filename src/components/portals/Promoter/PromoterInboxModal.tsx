import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, MessageSquare, Bell, CheckCircle2 } from 'lucide-react';
import { UserProfile } from '../../../types';
import { InboxTerminal } from '../../messaging/InboxTerminal';
import { supabase } from '../../../lib/supabase';
import { isValidUuid } from '../../../utils/groupMessagingUtils';

interface PromoterInboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSubTab?: string;
  userProfile: UserProfile;
  notifications?: any[];
  onMarkAsRead?: (id: string) => void;
  triggerNotification?: (msg: string) => void;
}

export default function PromoterInboxModal({
  isOpen,
  onClose,
  initialSubTab = 'conversations',
  userProfile,
  notifications = [],
  onMarkAsRead,
  triggerNotification,
}: PromoterInboxModalProps) {
  const [activeSubTab, setActiveSubTab] = useState<'conversations' | 'notifications'>(
    initialSubTab === 'notifications' ? 'notifications' : 'conversations'
  );
  const [threadSummary, setThreadSummary] = useState<{ total: number; unread: number }>({
    total: 0,
    unread: 0,
  });

  const activePromoterId = useMemo(
    () =>
      (userProfile as any)?.promoter_id ||
      (userProfile as any)?.registered_promoter_id ||
      (userProfile as any)?.promoter_metadata?.id ||
      userProfile?.id ||
      null,
    [userProfile]
  );

  useEffect(() => {
    if (isOpen) {
      setActiveSubTab(initialSubTab === 'notifications' ? 'notifications' : 'conversations');
    }
  }, [isOpen, initialSubTab]);

  useEffect(() => {
    setThreadSummary({ total: 0, unread: 0 });
  }, [activePromoterId]);

  const handleReportSubmit = useCallback(
    async (targetId: string, reason: string, type: string, details?: string) => {
      const { data: sessionData } = await supabase.auth.getSession();
      const reporterId = sessionData?.session?.user?.id || userProfile?.id || null;
      if (!reporterId || !isValidUuid(reporterId)) {
        throw new Error('Authentication required to submit a moderation report.');
      }

      const payload: Record<string, any> = {
        reporter_id: reporterId,
        reason,
        details: details || null,
        status: 'open',
      };

      if (type === 'message') {
        payload.message_id = targetId;
      } else if (type === 'group_thread') {
        payload.conversation_id = targetId;
      } else {
        payload.conversation_id = targetId;
        if (isValidUuid(targetId)) {
          payload.reported_user_id = targetId;
        }
      }

      const { error } = await supabase.from('message_reports').insert(payload);
      if (error) {
        throw error;
      }
    },
    [userProfile?.id]
  );

  const bookingNotifications = useMemo(() => {
    return (notifications || []).slice().sort((a, b) =>
      String(b?.created_at || '').localeCompare(String(a?.created_at || ''))
    );
  }, [notifications]);

  const unreadNotificationsCount = useMemo(
    () => bookingNotifications.filter((n) => !n.is_read).length,
    [bookingNotifications]
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[10040] flex items-center justify-center p-2 sm:p-5">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/85 backdrop-blur-md"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="relative z-10 w-full max-w-5xl h-[88dvh] sm:h-[85dvh] max-h-[820px] bg-[#090a0f] border border-amber-500/35 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Top Obsidian & Amber Accent Hairline */}
            <div className="h-[2px] w-full bg-gradient-to-r from-amber-600/80 via-amber-400/90 to-amber-600/60 shrink-0" />

            {/* Header */}
            <div className="px-4 sm:px-5 py-3 bg-[#090a0f] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4 text-amber-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                    Booking Message Center
                  </h3>
                  <p className="text-[10px] text-zinc-400 tracking-wide leading-tight">
                    Direct booking threads &amp; notifications
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
                title="Close"
                aria-label="Close Booking Message Center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-tab switch */}
            <div className="flex border-b border-white/[0.08] bg-[#0c0e14] text-[10px] sm:text-[11px] font-black uppercase tracking-wider shrink-0">
              <button
                type="button"
                onClick={() => setActiveSubTab('conversations')}
                className={`flex-1 py-2.5 px-2.5 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                  activeSubTab === 'conversations'
                    ? 'text-amber-300 border-b-2 border-amber-400 bg-amber-500/10'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>Direct Messages</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none tabular-nums ${
                    threadSummary.unread > 0
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-white/[0.06] text-zinc-400 border border-white/[0.08]'
                  }`}
                >
                  {threadSummary.unread > 0 ? `${threadSummary.unread} new` : threadSummary.total}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('notifications')}
                className={`flex-1 py-2.5 px-2.5 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                  activeSubTab === 'notifications'
                    ? 'text-amber-300 border-b-2 border-amber-400 bg-amber-500/10'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Bell className="w-3.5 h-3.5 shrink-0" />
                <span>Notifications</span>
                {unreadNotificationsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[9px] font-bold leading-none">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-[#090a0f]">
              {activeSubTab === 'conversations' ? (
                <InboxTerminal
                  embedded
                  scope="promoter"
                  promoterId={activePromoterId}
                  accentVariant="promoter"
                  portalRole="promoter"
                  userProfile={userProfile}
                  handleReportSubmit={handleReportSubmit}
                  triggerNotification={triggerNotification}
                  onConversationsChange={setThreadSummary}
                />
              ) : (
                <div className="flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5">
                  {bookingNotifications.length === 0 ? (
                    <div className="py-16 text-center space-y-2">
                      <Bell className="w-7 h-7 text-zinc-700 mx-auto" />
                      <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                        No booking notifications yet
                      </p>
                    </div>
                  ) : (
                    bookingNotifications.map((notif, idx) => (
                      <div
                        key={notif.id || `notif-${idx}`}
                        className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 transition-colors ${
                          notif.is_read
                            ? 'bg-white/[0.02] border-white/[0.06] text-zinc-400'
                            : 'bg-amber-950/20 border-amber-500/35 text-white'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-bold uppercase tracking-wide">
                            {notif.title || notif.type || 'Booking Notice'}
                          </p>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            {notif.message || notif.body || ''}
                          </p>
                          {notif.created_at && (
                            <p className="text-[9px] text-zinc-500">
                              {new Date(notif.created_at).toLocaleString()}
                            </p>
                          )}
                        </div>
                        {!notif.is_read && onMarkAsRead && notif.id && (
                          <button
                            type="button"
                            onClick={() => onMarkAsRead(notif.id)}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[9px] text-amber-300 font-bold uppercase shrink-0 flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Mark Read</span>
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
