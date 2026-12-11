import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, MessageSquare, Bell, Send, RefreshCw, CheckCircle2 } from 'lucide-react';
import { getSupabase, executeWithSchemaResilience } from '../../../supabase';
import { UserProfile } from '../../../types';

interface PromoterInboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSubTab?: string;
  userProfile: UserProfile;
  notifications?: any[];
  onMarkAsRead?: (id: string) => void;
  triggerNotification?: (msg: string) => void;
}

interface DirectMessageRow {
  id: string;
  sender_id: string;
  receiver_id?: string | null;
  recipient_id?: string | null;
  message?: string | null;
  content?: string | null;
  is_read?: boolean | null;
  created_at: string;
}

interface ThreadSummary {
  partnerId: string;
  partnerName: string;
  lastMessage: string;
  lastTimestamp: string;
  unreadCount: number;
  messages: DirectMessageRow[];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  const [messages, setMessages] = useState<DirectMessageRow[]>([]);
  const [partnerNames, setPartnerNames] = useState<Record<string, string>>({});
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [draftReply, setDraftReply] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveSubTab(initialSubTab === 'notifications' ? 'notifications' : 'conversations');
    }
  }, [isOpen, initialSubTab]);

  const myIds = useMemo(() => {
    return Array.from(
      new Set([userProfile?.id, (userProfile as any)?.promoter_id].filter((v): v is string => Boolean(v)))
    );
  }, [userProfile?.id, (userProfile as any)?.promoter_id]);

  const myIdSet = useMemo(() => new Set(myIds.map((id) => id.toLowerCase())), [myIds]);

  const fetchDirectMessages = async () => {
    const supabase = getSupabase();
    const validUuids = myIds.filter((id) => UUID_REGEX.test(id));
    if (!supabase || validUuids.length === 0) return;

    setIsLoading(true);
    try {
      const orConditions: string[] = [];
      validUuids.forEach((uid) => {
        orConditions.push(`sender_id.eq.${uid}`);
        orConditions.push(`receiver_id.eq.${uid}`);
        orConditions.push(`recipient_id.eq.${uid}`);
      });

      const { data, error } = await supabase
        .from('nexus_chats')
        .select('id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at')
        .or(orConditions.join(','))
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        const chronological = data.slice().reverse() as DirectMessageRow[];
        setMessages(chronological);

        const partnerIds = new Set<string>();
        chronological.forEach((msg) => {
          const senderLower = String(msg.sender_id || '').toLowerCase();
          const partner = myIdSet.has(senderLower)
            ? String(msg.receiver_id || msg.recipient_id || '')
            : String(msg.sender_id || '');
          if (partner && UUID_REGEX.test(partner) && !myIdSet.has(partner.toLowerCase())) {
            partnerIds.add(partner);
          }
        });

        if (partnerIds.size > 0) {
          const { data: profileRows } = await supabase
            .from('profiles')
            .select('id, full_name, name, console_handle, band_name, promoter_agency')
            .in('id', Array.from(partnerIds));
          if (Array.isArray(profileRows)) {
            const nameMap: Record<string, string> = {};
            profileRows.forEach((p: any) => {
              nameMap[String(p.id)] =
                p.band_name || p.promoter_agency || p.full_name || p.name || p.console_handle || 'Nexus Member';
            });
            setPartnerNames((prev) => ({ ...prev, ...nameMap }));
          }
        }
      }
    } catch (err) {
      console.warn('[PromoterInboxModal] Failed to load direct messages:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void fetchDirectMessages();
    }
  }, [isOpen, userProfile?.id]);

  const threads = useMemo<ThreadSummary[]>(() => {
    const grouped = new Map<string, DirectMessageRow[]>();
    messages.forEach((msg) => {
      const senderLower = String(msg.sender_id || '').toLowerCase();
      const partnerId = myIdSet.has(senderLower)
        ? String(msg.receiver_id || msg.recipient_id || '')
        : String(msg.sender_id || '');
      if (!partnerId) return;
      const existing = grouped.get(partnerId) || [];
      existing.push(msg);
      grouped.set(partnerId, existing);
    });

    return Array.from(grouped.entries())
      .map(([partnerId, list]) => {
        const sorted = list.slice().sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
        const last = sorted[sorted.length - 1];
        const unreadCount = sorted.filter(
          (m) => !myIdSet.has(String(m.sender_id || '').toLowerCase()) && m.is_read === false
        ).length;
        return {
          partnerId,
          partnerName: partnerNames[partnerId] || `Contact ${partnerId.slice(0, 6)}`,
          lastMessage: last?.message || last?.content || '',
          lastTimestamp: last?.created_at || '',
          unreadCount,
          messages: sorted,
        };
      })
      .sort((a, b) => (b.lastTimestamp || '').localeCompare(a.lastTimestamp || ''));
  }, [messages, myIdSet, partnerNames]);

  useEffect(() => {
    if (!selectedPartnerId && threads.length > 0) {
      setSelectedPartnerId(threads[0].partnerId);
    }
  }, [threads, selectedPartnerId]);

  const activeThread = useMemo(
    () => threads.find((t) => t.partnerId === selectedPartnerId) || null,
    [threads, selectedPartnerId]
  );

  const bookingNotifications = useMemo(() => {
    return (notifications || []).slice().sort((a, b) =>
      String(b?.created_at || '').localeCompare(String(a?.created_at || ''))
    );
  }, [notifications]);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftReply.trim() || !selectedPartnerId || !userProfile?.id) return;

    const text = draftReply.trim();
    if (text.includes('data:image/')) {
      triggerNotification?.('Inline base64 images are not allowed in messages.');
      return;
    }
    setIsSending(true);
    const optimisticId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dm-${Date.now()}`;
    const createdAt = new Date().toISOString();
    const optimisticRow: DirectMessageRow = {
      id: optimisticId,
      sender_id: userProfile.id,
      receiver_id: selectedPartnerId,
      recipient_id: selectedPartnerId,
      message: text,
      content: text,
      is_read: false,
      created_at: createdAt,
    };

    setMessages((prev) => [...prev, optimisticRow]);
    setDraftReply('');

    try {
      const supabase = getSupabase();
      if (supabase) {
        const payload = {
          id: optimisticId,
          sender_id: userProfile.id,
          receiver_id: selectedPartnerId,
          recipient_id: selectedPartnerId,
          message: text,
          content: text,
          is_read: false,
          created_at: createdAt,
        };
        const { error } = await executeWithSchemaResilience(
          async (clean) => await supabase.from('nexus_chats').insert([clean]),
          payload
        );
        if (error) {
          console.warn('[PromoterInboxModal] Failed to persist DM:', error);
          triggerNotification?.('Message queued locally; cloud sync unavailable.');
        } else {
          // Notify recipient
          try {
            await executeWithSchemaResilience(
              async (clean) => await supabase.from('nexus_notifications').insert([clean]),
              {
                id:
                  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                    ? crypto.randomUUID()
                    : `notif-${Date.now()}`,
                user_id: selectedPartnerId,
                actor_id: UUID_REGEX.test(userProfile.id) ? userProfile.id : null,
                title: `Booking Message from ${userProfile?.promoter_metadata?.business_name || userProfile?.name || 'Promoter'}`,
                message: text.slice(0, 140),
                type: 'direct_message',
                is_read: false,
                created_at: createdAt,
              }
            );
          } catch (_) {}
        }
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6">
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
            className="relative z-10 w-full max-w-4xl max-h-[85vh] bg-[#090b0e] border border-lime-500/30 rounded-2xl shadow-2xl overflow-hidden flex flex-col font-mono"
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 bg-zinc-950 border-b border-zinc-800/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageSquare className="w-4 h-4 text-[#ccff00] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white truncate">
                    BOOKING MESSAGE CENTER
                  </h3>
                  <p className="text-[9px] text-zinc-500 uppercase tracking-wider truncate">
                    Direct booking threads & booking notifications
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void fetchDirectMessages()}
                  className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-[#ccff00] transition-colors cursor-pointer"
                  title="Refresh Messages"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Sub-tab switch */}
            <div className="flex border-b border-zinc-900 bg-black/60 text-[10px] font-black uppercase tracking-wider">
              <button
                type="button"
                onClick={() => setActiveSubTab('conversations')}
                className={`flex-1 py-2.5 px-3 flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                  activeSubTab === 'conversations'
                    ? 'text-[#ccff00] border-b-2 border-[#ccff00] bg-lime-950/20'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Direct Messages ({threads.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('notifications')}
                className={`flex-1 py-2.5 px-3 flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                  activeSubTab === 'notifications'
                    ? 'text-[#ccff00] border-b-2 border-[#ccff00] bg-lime-950/20'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  Notifications ({bookingNotifications.filter((n) => !n.is_read).length} unread)
                </span>
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
              {activeSubTab === 'conversations' ? (
                threads.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2">
                    <MessageSquare className="w-8 h-8 text-zinc-700" />
                    <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                      {isLoading ? 'Loading direct messages...' : 'No active booking conversations yet'}
                    </p>
                    <p className="text-[10px] text-zinc-600 max-w-sm">
                      Direct messages with bands, agents, and venue partners will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3">
                    {/* Thread List */}
                    <div className="border-b md:border-b-0 md:border-r border-zinc-900 overflow-y-auto max-h-48 md:max-h-none divide-y divide-zinc-900/70">
                      {threads.map((thread) => {
                        const isSelected = thread.partnerId === selectedPartnerId;
                        return (
                          <button
                            key={thread.partnerId}
                            type="button"
                            onClick={() => setSelectedPartnerId(thread.partnerId)}
                            className={`w-full text-left p-3 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-lime-950/25 border-l-2 border-l-[#ccff00]'
                                : 'hover:bg-zinc-900/50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-black text-white truncate uppercase">
                                {thread.partnerName}
                              </span>
                              {thread.unreadCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-[#ccff00]/20 text-[#ccff00] text-[9px] font-black">
                                  {thread.unreadCount}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-zinc-500 truncate mt-1">
                              {thread.lastMessage || 'No message text'}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Conversation */}
                    <div className="md:col-span-2 flex flex-col min-h-[280px] max-h-[56vh] md:max-h-none">
                      <div className="px-4 py-2.5 border-b border-zinc-900 bg-zinc-950/60 flex items-center justify-between">
                        <span className="text-[11px] font-black text-lime-400 uppercase tracking-wider">
                          {activeThread?.partnerName || 'Select a conversation'}
                        </span>
                        <span className="text-[9px] text-zinc-500">
                          {activeThread ? `${activeThread.messages.length} messages` : ''}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                        {activeThread?.messages.map((msg) => {
                          const isMine = myIdSet.has(String(msg.sender_id || '').toLowerCase());
                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                            >
                              <div
                                className={`max-w-[82%] px-3 py-2 rounded-xl text-xs font-sans leading-relaxed ${
                                  isMine
                                    ? 'bg-lime-500/20 border border-lime-500/40 text-lime-100'
                                    : 'bg-zinc-900 border border-zinc-800 text-zinc-200'
                                }`}
                              >
                                {msg.message || msg.content || ''}
                              </div>
                              <span className="text-[8.5px] text-zinc-600 mt-0.5">
                                {msg.created_at
                                  ? new Date(msg.created_at).toLocaleString([], {
                                      month: 'short',
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {activeThread && (
                        <form
                          onSubmit={handleSendReply}
                          className="p-3 border-t border-zinc-900 bg-zinc-950 flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={draftReply}
                            onChange={(e) => setDraftReply(e.target.value)}
                            placeholder={`Reply to ${activeThread.partnerName}...`}
                            className="flex-1 bg-black border border-zinc-800 focus:border-lime-500/50 rounded-lg px-3 py-2 text-xs text-white outline-none"
                          />
                          <button
                            type="submit"
                            disabled={isSending || !draftReply.trim()}
                            className="px-3.5 py-2 rounded-lg bg-[#ccff00] hover:bg-lime-300 text-black font-black text-[10px] uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Send</span>
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                )
              ) : (
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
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
                        className={`p-3 rounded-xl border flex items-start justify-between gap-3 ${
                          notif.is_read
                            ? 'bg-zinc-950/40 border-zinc-900 text-zinc-400'
                            : 'bg-lime-950/15 border-lime-500/30 text-white'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-bold uppercase tracking-wide">
                            {notif.title || notif.type || 'Booking Notice'}
                          </p>
                          <p className="text-[11px] text-zinc-400 font-sans leading-relaxed">
                            {notif.message || notif.body || ''}
                          </p>
                          {notif.created_at && (
                            <p className="text-[9px] text-zinc-600">
                              {new Date(notif.created_at).toLocaleString()}
                            </p>
                          )}
                        </div>
                        {!notif.is_read && onMarkAsRead && notif.id && (
                          <button
                            type="button"
                            onClick={() => onMarkAsRead(notif.id)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9px] text-lime-400 font-bold uppercase shrink-0 flex items-center gap-1 cursor-pointer"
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
