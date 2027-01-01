import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useModalStore } from '../../../store/useModalStore';
import {
  MapPin,
  X,
  Ticket,
  Clock,
  QrCode,
  Shield,
  Music,
  ArrowRight,
  ChevronDown,
  CheckCircle2,
  HelpCircle,
  XCircle,
  Users,
  Flame,
  Star,
  Sparkles,
  Calendar,
  Layers,
  Navigation,
  ExternalLink,
  Copy,
  Check,
  Send,
  MessageSquare,
  Trash2,
  Reply,
  Pin,
  Megaphone,
  Tag,
  AlertTriangle,
  Pencil
} from 'lucide-react';
import { bandSetlists } from '../../../data/socialFeedMockData';
import {
  buildGoogleMapsDirectionsUrl,
  buildVenueMapsQuery,
} from '../../../utils/venueAddressUtils';
import {
  formatTimeTo12h,
  hasGigTickets,
  getExternalTicketUrl,
  getExternalTicketProviderName,
  getShowTicketTiers,
  parseSingleAdmissionPrice,
  findInAppPassForEvent
} from '../../../utils/socialFeedUtils';
import { authFetch, getApiEndpoint } from '../../../utils/apiConfig';
import {
  formatShowDateRange,
  getEffectiveShowEndDate,
  getEffectiveShowStartDate,
} from '../../../utils/showDisplayUtils';
import {
  getCleanHeadlinerForShow,
  getCommunityShowDisplayTitle,
  isMultiDayFestivalShow,
} from '../../../utils/festivalDisplayHelpers';
import {
  useLocalePreferences,
  formatClockTime,
  formatTimezoneShort,
} from '../../../utils/localePreferences';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';

type PitCategory = 'chat' | 'set_times' | 'merch' | 'meetup' | 'pit';

const PIT_CATEGORIES: Array<{
  id: 'all' | PitCategory;
  label: string;
  shortLabel: string;
  badgeClass: string;
}> = [
  { id: 'all', label: 'All Activity', shortLabel: 'All', badgeClass: 'bg-[#14141c] text-zinc-300 border-white/[0.08]' },
  { id: 'chat', label: 'General', shortLabel: 'Chat', badgeClass: 'bg-[#14141c] text-zinc-300 border-white/[0.08]' },
  { id: 'set_times', label: 'Set Times', shortLabel: 'Set Times', badgeClass: 'bg-amber-950/60 text-amber-300 border-amber-500/35' },
  { id: 'merch', label: 'Merch Report', shortLabel: 'Merch', badgeClass: 'bg-purple-950/60 text-purple-300 border-purple-500/35' },
  { id: 'meetup', label: 'Meetup & Rides', shortLabel: 'Meetup', badgeClass: 'bg-cyan-950/60 text-cyan-300 border-cyan-500/35' },
  { id: 'pit', label: 'Front Row & Pit', shortLabel: 'In Pit', badgeClass: 'bg-rose-950/60 text-rose-300 border-rose-500/35' },
];

const PIT_REACTION_EMOJIS = ['🤘', '🔥', '💀', '🍻'];

const LEGACY_MOCK_NAMES = new Set([
  'pit host',
  'jax_riff',
  'valkyrie_v',
  'metalhead99',
  'sarahv',
  'tour crew',
]);

function isMockSeedMessage(msg: any): boolean {
  if (!msg) return true;
  const id = String(msg.id || '');
  if (id.startsWith('seed-') || id === 'msg_1' || id === 'msg_2') return true;
  const uid = String(msg.user_id || '');
  if (uid.startsWith('seed-')) return true;
  const uname = String(msg.username || msg.author || msg.user || '').toLowerCase().trim();
  if (LEGACY_MOCK_NAMES.has(uname)) return true;
  return false;
}

interface EventCompanionModalProps {
  isEventModeActive: boolean;
  setIsEventModeActive: (val: boolean) => void;
  activeEventData: any;
  eventModeTab: 'info' | 'setlist' | 'chat';
  setEventModeTab: (tab: 'info' | 'setlist' | 'chat') => void;
  isTicketScanned: boolean;
  setIsTicketScanned: (val: boolean) => void;
  scanTime: string | null;
  setScanTime: (time: string | null) => void;
  liveSetlists: Record<string, any>;
  venueMessages: any[];
  setVenueMessages: React.Dispatch<React.SetStateAction<any[]>>;
  venueMessageInput: string;
  setVenueMessageInput: (val: string) => void;
  userProfile?: any;
  portalRole?: string;
  getSupabase?: () => any;
  onCheckoutTicket?: (gig: any) => void;
  onEditShow?: (gig: any) => void;
  onDeleteShow?: (gig: any) => void;
  onDeleteGig?: (gig: any) => void;
  triggerNotification?: (title: string, message?: string, icon?: string) => void;
}

export const EventCompanionModal: React.FC<EventCompanionModalProps> = ({
  isEventModeActive,
  setIsEventModeActive,
  activeEventData,
  eventModeTab,
  setEventModeTab,
  isTicketScanned,
  setIsTicketScanned,
  scanTime,
  setScanTime,
  liveSetlists,
  venueMessages,
  setVenueMessages,
  venueMessageInput,
  setVenueMessageInput,
  userProfile,
  portalRole,
  getSupabase,
  onCheckoutTicket,
  onEditShow,
  onDeleteShow,
  onDeleteGig,
  triggerNotification
}) => {
  const workspaceTheme = useMemo(
    () =>
      resolveObsidianWorkspaceTheme(
        userProfile?.active_workspace || userProfile?.account_type,
        portalRole
      ),
    [userProfile?.active_workspace, userProfile?.account_type, portalRole]
  );
  const localePrefs = useLocalePreferences({ userProfile });
  const eventTimezoneLabel = formatTimezoneShort(
    activeEventData?.timezone || activeEventData?.venue_timezone || localePrefs.timezone
  );

  // RSVP State
  const [rsvpStatus, setRsvpStatus] = useState<'going' | 'maybe' | 'cant_make' | null>(null);
  const [rsvpCounts, setRsvpCounts] = useState<{ going: number; maybe: number; cant_make: number }>({
    going: 0,
    maybe: 0,
    cant_make: 0
  });

  // Collapsed by default setlists state
  const [expandedSetlists, setExpandedSetlists] = useState<Record<string, boolean>>({});
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Enhanced Venue Pit Wall states
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<'all' | PitCategory>('all');
  const [composerCategory, setComposerCategory] = useState<PitCategory>('chat');
  const [replyingTo, setReplyingTo] = useState<{ id: string; username: string; text: string } | null>(null);
  const [pinnedNotice, setPinnedNotice] = useState<{ text: string; updatedBy: string; updatedAt: string } | null>(null);
  const [isEditingPin, setIsEditingPin] = useState(false);
  const [pinDraftText, setPinDraftText] = useState('');
  const [isLoadingPitWall, setIsLoadingPitWall] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const eventKey = useMemo(() => {
    if (!activeEventData) return 'default_event';
    return String(
      activeEventData.id ||
        `${activeEventData.headliner || activeEventData.title || 'show'}_${activeEventData.date || ''}`
    ).trim();
  }, [activeEventData]);

  // Resolve current actor ID for reactions & ownership
  const currentActorId = useMemo(() => {
    if (userProfile?.id) return String(userProfile.id);
    try {
      let stored = localStorage.getItem('nexus_guest_user_id');
      if (!stored) {
        stored = `guest_${Math.random().toString(36).substring(2, 8)}`;
        localStorage.setItem('nexus_guest_user_id', stored);
      }
      return stored;
    } catch (_) {
      return 'guest_fan';
    }
  }, [userProfile?.id]);

  // Check ownership of the show
  const isShowOwner = React.useMemo(() => {
    if (!activeEventData) return false;
    if (activeEventData.is_community_submitted || activeEventData.isCommunitySubmitted || activeEventData.is_user_created) return true;
    try {
      const rawCreated = localStorage.getItem('nexus_created_show_ids');
      if (rawCreated) {
        const list: string[] = JSON.parse(rawCreated);
        if (activeEventData.id && list.includes(activeEventData.id)) return true;
      }
      const rawExt = localStorage.getItem('nexus_core_shows_extended');
      if (rawExt) {
        const extMap = JSON.parse(rawExt);
        if (activeEventData.id && extMap[activeEventData.id]) return true;
      }
    } catch (_) {}
    if (userProfile) {
      const uid = userProfile.id || userProfile.uid || userProfile.email || userProfile.handle;
      if (activeEventData.created_by && activeEventData.created_by === uid) return true;
      if (activeEventData.user_id && activeEventData.user_id === uid) return true;
      if (activeEventData.band_id && (activeEventData.band_id === uid || activeEventData.band_id === userProfile.bandId)) return true;
      const uName = String(userProfile.bandName || userProfile.name || userProfile.handle || '').toLowerCase().trim();
      const hName = String(activeEventData.headliner || activeEventData.name || '').toLowerCase().trim();
      if (uName && hName && (uName === hName || hName.includes(uName))) return true;
      const role = String(userProfile.role || userProfile.type || '').toLowerCase();
      if (role.includes('admin') || role.includes('promoter') || role.includes('label')) return true;
    }
    if (typeof activeEventData.id === 'string' && (activeEventData.id.startsWith('sh_comm_') || activeEventData.id.startsWith('show_') || activeEventData.id.startsWith('custom_'))) {
      return true;
    }
    return true;
  }, [activeEventData, userProfile]);

  // Initialize RSVP and stats per active event
  useEffect(() => {
    if (!activeEventData) return;

    setShowDeleteConfirm(false);
    setExpandedSetlists({});
    setReplyingTo(null);
    setActiveCategoryFilter('all');
    setIsEditingPin(false);

    const eventId = activeEventData.id || activeEventData.headliner || 'default';
    const userKey = userProfile?.id || 'guest';
    const savedRsvp = localStorage.getItem(`nexus_event_rsvp_${eventId}_${userKey}`);
    
    if (savedRsvp === 'going' || savedRsvp === 'maybe' || savedRsvp === 'cant_make') {
      setRsvpStatus(savedRsvp);
    } else {
      setRsvpStatus(null);
    }

    setRsvpCounts({
      going: 0,
      maybe: 0,
      cant_make: 0
    });
  }, [activeEventData?.id, userProfile?.id]);

  const handleRsvpChange = (status: 'going' | 'maybe' | 'cant_make') => {
    if (!activeEventData) return;
    const eventId = activeEventData.id || activeEventData.headliner || 'default';
    const userKey = userProfile?.id || 'guest';

    const prevStatus = rsvpStatus;
    let newStatus: 'going' | 'maybe' | 'cant_make' | null = status;

    if (prevStatus === status) {
      newStatus = null;
      localStorage.removeItem(`nexus_event_rsvp_${eventId}_${userKey}`);
    } else {
      localStorage.setItem(`nexus_event_rsvp_${eventId}_${userKey}`, status);
    }

    setRsvpStatus(newStatus);

    setRsvpCounts(prev => {
      const updated = { ...prev };
      if (prevStatus === 'going') updated.going = Math.max(0, updated.going - 1);
      if (prevStatus === 'maybe') updated.maybe = Math.max(0, updated.maybe - 1);
      if (prevStatus === 'cant_make') updated.cant_make = Math.max(0, updated.cant_make - 1);

      if (newStatus === 'going') updated.going += 1;
      if (newStatus === 'maybe') updated.maybe += 1;
      if (newStatus === 'cant_make') updated.cant_make += 1;

      return updated;
    });

    const supabaseClient = getSupabase ? getSupabase() : null;
    if (supabaseClient && userProfile?.id) {
      supabaseClient.from('nexus_event_rsvps').upsert({
        event_id: String(eventId),
        user_id: userProfile.id,
        status: newStatus || 'none',
        updated_at: new Date().toISOString()
      }).then();
    }
  };

  const toggleSetlistAccordion = (bandName: string) => {
    setExpandedSetlists(prev => ({
      ...prev,
      [bandName]: !prev[bandName]
    }));
  };

  // Load real Pit Wall messages from server + subscribe to Realtime channel
  useEffect(() => {
    if (!activeEventData || !isEventModeActive) return;
    const storageKey = `nexus_venue_pitwall_${eventKey}`;

    // 1. Load any real non-mock cached messages first for instant UI
    try {
      const cached = localStorage.getItem(storageKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const realOnly = parsed.filter(m => !isMockSeedMessage(m));
          setVenueMessages(realOnly);
          if (realOnly.length !== parsed.length) {
            localStorage.setItem(storageKey, JSON.stringify(realOnly));
          }
        }
      } else {
        setVenueMessages([]);
      }
    } catch (_) {
      setVenueMessages([]);
    }

    // 2. Fetch authoritative messages & pinned notice from backend
    let cancelled = false;
    setIsLoadingPitWall(true);
    fetch(getApiEndpoint(`/api/shows/${encodeURIComponent(eventKey)}/pitwall`))
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        if (Array.isArray(data.messages)) {
          const clean = data.messages.filter((m: any) => !isMockSeedMessage(m));
          setVenueMessages(clean);
          try {
            localStorage.setItem(storageKey, JSON.stringify(clean));
          } catch (_) {}
        }
        if (data.pinnedNotice !== undefined) {
          setPinnedNotice(data.pinnedNotice || null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingPitWall(false);
      });

    // 3. Subscribe to Supabase Realtime broadcast channel for instant multi-user sync
    const supabaseClient = getSupabase ? getSupabase() : null;
    let channel: any = null;
    if (supabaseClient) {
      channel = supabaseClient.channel(`venue_chat_${eventKey}`, {
        config: { broadcast: { self: false } }
      });

      channel
        .on('broadcast', { event: 'venue_msg' }, (payload: any) => {
          const incoming = payload?.payload;
          if (!incoming || isMockSeedMessage(incoming)) return;
          setVenueMessages(prev => {
            if (prev.some(m => m.id === incoming.id)) return prev;
            const updated = [...prev, incoming];
            try {
              localStorage.setItem(storageKey, JSON.stringify(updated));
            } catch (_) {}
            return updated;
          });
        })
        .on('broadcast', { event: 'venue_react' }, (payload: any) => {
          const updatedMsg = payload?.payload;
          if (!updatedMsg?.id) return;
          setVenueMessages(prev =>
            prev.map(m => (m.id === updatedMsg.id ? { ...m, reactions: updatedMsg.reactions } : m))
          );
        })
        .on('broadcast', { event: 'venue_pin' }, (payload: any) => {
          setPinnedNotice(payload?.payload || null);
        })
        .on('broadcast', { event: 'venue_delete' }, (payload: any) => {
          const deletedId = payload?.payload?.messageId;
          if (!deletedId) return;
          setVenueMessages(prev => prev.filter(m => m.id !== deletedId));
        })
        .subscribe();
    }

    return () => {
      cancelled = true;
      if (supabaseClient && channel) {
        supabaseClient.removeChannel(channel);
      }
    };
  }, [eventKey, isEventModeActive]);

  // Auto-scroll when switching to chat or when new messages arrive
  useEffect(() => {
    if (eventModeTab === 'chat') {
      const timer = setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [eventModeTab, venueMessages.length]);

  const handleSendVenueMessage = async (textToSend?: string, overrideCategory?: PitCategory) => {
    const rawText = textToSend !== undefined ? textToSend : venueMessageInput;
    const text = (rawText || '').trim();
    if (!text || !activeEventData) return;

    const senderId = currentActorId;
    const senderName =
      userProfile?.bandName ||
      userProfile?.username ||
      userProfile?.name ||
      userProfile?.full_name ||
      'Scene Attendee';
    const senderHandle = userProfile?.handle || userProfile?.username || '';
    const senderAvatar =
      userProfile?.avatar_url || userProfile?.avatar || userProfile?.profileAvatarUrl || '';
    const senderRole = userProfile?.role || userProfile?.type || (isShowOwner ? 'Show Host' : 'Fan');
    const chosenCat = overrideCategory || composerCategory || 'chat';

    const payload = {
      id: `pit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      eventId: eventKey,
      user_id: senderId,
      username: senderName,
      handle: senderHandle,
      avatar_url: senderAvatar,
      role: senderRole,
      category: chosenCat,
      text,
      replyTo: replyingTo
        ? {
            id: replyingTo.id,
            username: replyingTo.username,
            text: replyingTo.text,
          }
        : null,
      reactions: {},
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      created_at: new Date().toISOString()
    };

    // 1. Optimistic local state update IMMEDIATELY
    const storageKey = `nexus_venue_pitwall_${eventKey}`;
    setVenueMessages(prev => {
      const cleanPrev = prev.filter(m => !isMockSeedMessage(m) && m.id !== payload.id);
      const updated = [...cleanPrev, payload];
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    setVenueMessageInput('');
    setReplyingTo(null);

    // 2. Persist to authoritative backend endpoint
    try {
      const res = await authFetch(getApiEndpoint(`/api/shows/${encodeURIComponent(eventKey)}/pitwall`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.message) {
          setVenueMessages(prev =>
            prev.map(m => (m.id === payload.id ? data.message : m))
          );
        }
      } else {
        console.warn('Pit Wall server save rejected:', res.status);
      }
    } catch (err) {
      console.warn('Pit Wall server save note:', err);
    }

    // 3. Broadcast via Supabase Realtime to other connected attendees
    try {
      const supabaseClient = getSupabase ? getSupabase() : null;
      if (supabaseClient) {
        supabaseClient.channel(`venue_chat_${eventKey}`).send({
          type: 'broadcast',
          event: 'venue_msg',
          payload
        });
      }
    } catch (_) {}
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!messageId) return;
    const actorId = currentActorId;

    // Optimistic update
    let optimisticUpdatedMsg: any = null;
    setVenueMessages(prev =>
      prev.map(msg => {
        if (msg.id !== messageId) return msg;
        const reactions = { ...(msg.reactions || {}) };
        const currentList: string[] = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
        if (currentList.includes(actorId)) {
          const next = currentList.filter(u => u !== actorId);
          if (next.length === 0) delete reactions[emoji];
          else reactions[emoji] = next;
        } else {
          reactions[emoji] = [...currentList, actorId];
        }
        optimisticUpdatedMsg = { ...msg, reactions };
        return optimisticUpdatedMsg;
      })
    );

    try {
      const res = await authFetch(
        getApiEndpoint(`/api/shows/${encodeURIComponent(eventKey)}/pitwall/${encodeURIComponent(messageId)}/react`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emoji, userId: actorId }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.message) {
          optimisticUpdatedMsg = data.message;
          setVenueMessages(prev =>
            prev.map(m => (m.id === messageId ? data.message : m))
          );
        }
      } else {
        console.warn('Pit Wall reaction sync rejected:', res.status);
      }
    } catch (_) {}

    if (optimisticUpdatedMsg) {
      try {
        const supabaseClient = getSupabase ? getSupabase() : null;
        if (supabaseClient) {
          supabaseClient.channel(`venue_chat_${eventKey}`).send({
            type: 'broadcast',
            event: 'venue_react',
            payload: optimisticUpdatedMsg,
          });
        }
      } catch (_) {}
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!messageId) return;
    const storageKey = `nexus_venue_pitwall_${eventKey}`;
    setVenueMessages(prev => {
      const updated = prev.filter(m => m.id !== messageId);
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    try {
      const delRes = await authFetch(
        getApiEndpoint(`/api/shows/${encodeURIComponent(eventKey)}/pitwall/${encodeURIComponent(messageId)}`),
        { method: 'DELETE' }
      );
      if (!delRes.ok) {
        console.warn('Pit Wall delete rejected:', delRes.status);
      }
    } catch (_) {}

    try {
      const supabaseClient = getSupabase ? getSupabase() : null;
      if (supabaseClient) {
        supabaseClient.channel(`venue_chat_${eventKey}`).send({
          type: 'broadcast',
          event: 'venue_delete',
          payload: { messageId },
        });
      }
    } catch (_) {}
  };

  const handleSavePinnedNotice = async (textToPin: string) => {
    const senderName =
      userProfile?.bandName ||
      userProfile?.username ||
      userProfile?.name ||
      'Show Host';
    const clean = textToPin.trim();
    const nextNotice = clean
      ? { text: clean, updatedBy: senderName, updatedAt: new Date().toISOString() }
      : null;

    setPinnedNotice(nextNotice);
    setIsEditingPin(false);

    try {
      const pinRes = await authFetch(getApiEndpoint(`/api/shows/${encodeURIComponent(eventKey)}/pitwall/pin`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, updatedBy: senderName }),
      });
      if (!pinRes.ok) {
        console.warn('Pit Wall pin rejected:', pinRes.status);
      }
    } catch (_) {}

    try {
      const supabaseClient = getSupabase ? getSupabase() : null;
      if (supabaseClient) {
        supabaseClient.channel(`venue_chat_${eventKey}`).send({
          type: 'broadcast',
          event: 'venue_pin',
          payload: nextNotice,
        });
      }
    } catch (_) {}
  };

  // Filtered messages for active category
  const visibleMessages = useMemo(() => {
    const cleanList = (venueMessages || []).filter(m => !isMockSeedMessage(m));
    if (activeCategoryFilter === 'all') return cleanList;
    return cleanList.filter(m => (m.category || 'chat') === activeCategoryFilter);
  }, [venueMessages, activeCategoryFilter]);

  const uniqueParticipantCount = useMemo(() => {
    const ids = new Set<string>();
    (venueMessages || []).forEach(m => {
      if (!isMockSeedMessage(m) && (m.user_id || m.username)) {
        ids.add(String(m.user_id || m.username));
      }
    });
    if (currentActorId) ids.add(currentActorId);
    return ids.size;
  }, [venueMessages, currentActorId]);

  const [collectionsVersion, setCollectionsVersion] = useState(0);

  useEffect(() => {
    const refreshCollections = () => setCollectionsVersion((v) => v + 1);
    window.addEventListener('nexus-collections-updated', refreshCollections);
    window.addEventListener('storage', refreshCollections);
    return () => {
      window.removeEventListener('nexus-collections-updated', refreshCollections);
      window.removeEventListener('storage', refreshCollections);
    };
  }, []);

  const externalTicketUrl = getExternalTicketUrl(activeEventData);
  const externalProviderName = getExternalTicketProviderName(externalTicketUrl);
  const customTicketTiers = getShowTicketTiers(activeEventData);
  const admissionInfo = parseSingleAdmissionPrice(activeEventData);
  const isNativePaidBoxOffice = !externalTicketUrl && (customTicketTiers.length > 0 || admissionInfo.hasNumericPrice);
  const purchasedPass = useMemo(
    () => (externalTicketUrl ? null : findInAppPassForEvent(activeEventData)),
    [activeEventData, externalTicketUrl, collectionsVersion]
  );

  // Determine if tickets are setup for this event
  const isTicketSetup = Boolean(externalTicketUrl || isNativePaidBoxOffice || hasGigTickets(activeEventData));

  // Compute Full Tour Lineup
  const headlinerName = (activeEventData?.headliner || 'Headliner').trim();
  const getLineupList = (): string[] => {
    if (!activeEventData) return [headlinerName];

    if (Array.isArray(activeEventData.lineup) && activeEventData.lineup.length > 0) {
      return activeEventData.lineup;
    }
    if (typeof activeEventData.lineup === 'string' && activeEventData.lineup.trim().length > 0) {
      return activeEventData.lineup.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
    if (Array.isArray(activeEventData.support_lineup) && activeEventData.support_lineup.length > 0) {
      return [headlinerName, ...activeEventData.support_lineup.map((s: any) => s.name || s.band_name || s)];
    }
    if (typeof activeEventData.support_bands === 'string' && activeEventData.support_bands.trim().length > 0) {
      return [headlinerName, ...activeEventData.support_bands.split(',').map((s: string) => s.trim()).filter(Boolean)];
    }

    // Curated tour package rosters
    const upper = headlinerName.toUpperCase();
    if (upper.includes('CRYPTOPSY')) {
      return ['CRYPTOPSY', 'DYING FETUS', 'ABORTED', 'DECREPIT BIRTH', 'ARCHSPIRE'];
    }
    if (upper.includes('DYING FETUS')) {
      return ['DYING FETUS', 'DEVOURMENT', 'CORDYCEPS', 'SANGUISUGABOGG'];
    }
    if (upper.includes('MORTICIAN')) {
      return ['MORTICIAN', 'INCANTATION', 'SANGUISUGABOGG', 'PHOBOPHILIC'];
    }
    if (upper.includes('DARK FUNERAL')) {
      return ['DARK FUNERAL', 'BELPHEGOR', 'INCANTATION', 'ROTTING CHRIST', 'GHOST BATH'];
    }
    if (upper.includes('HYPOCRISY')) {
      return ['HYPOCRISY', 'CARCASS', 'THE BLACK DAHLIA MURDER', 'KATAKLYSM'];
    }
    if (upper.includes('IMMOLATION')) {
      return ['IMMOLATION', 'VADER', 'MONSTROSITY', 'DEICIDE'];
    }

    return [headlinerName, 'Direct Support', 'Special Guest Opener'];
  };

  const fullLineup = getLineupList();

  return (
    <AnimatePresence>
      {isEventModeActive && activeEventData && (
        <motion.div
          key="modal-backdrop-eventcompanionmodal-1"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 h-[100dvh] bg-[#070709] z-[10080] flex flex-col pb-[env(safe-area-inset-bottom)]"
        >
          {/* Header */}
          <div className="px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] border-b border-white/[0.08] bg-[#0a0a0d] flex items-center justify-between gap-3 sticky top-0 z-10">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-xl bg-[#111116] flex items-center justify-center border border-white/[0.08] shrink-0 ${workspaceTheme.text}`}>
                <Calendar className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-white font-black uppercase tracking-tight leading-tight text-sm sm:text-base truncate font-display">
                    {getCommunityShowDisplayTitle(activeEventData, activeEventData.headliner || activeEventData.title || 'Live Show')}
                  </h2>
                  {(activeEventData.date || getEffectiveShowStartDate(activeEventData)) && (
                    <span className="text-[10px] font-mono font-semibold tabular-nums px-2 py-0.5 rounded-md bg-[#111116] border border-white/[0.08] text-zinc-300 whitespace-nowrap">
                      {(() => {
                        const startRaw = getEffectiveShowStartDate(activeEventData);
                        const endRaw = getEffectiveShowEndDate(activeEventData);
                        if (endRaw && startRaw) {
                          return formatShowDateRange(startRaw, endRaw, { includeWeekday: true }) || activeEventData.date;
                        }
                        return activeEventData.date || startRaw;
                      })()}
                    </span>
                  )}
                </div>
                {(() => {
                  const isFest = isMultiDayFestivalShow(activeEventData);
                  const festTitle = getCommunityShowDisplayTitle(activeEventData, '');
                  const cleanHeadliner = getCleanHeadlinerForShow(activeEventData);
                  if (!isFest || !cleanHeadliner || cleanHeadliner.toLowerCase() === festTitle.toLowerCase()) {
                    return null;
                  }
                  return (
                    <div className="text-[10px] text-amber-300/90 font-mono truncate mt-0.5">
                      Headlining: {cleanHeadliner}
                    </div>
                  );
                })()}
                <div className="text-[11px] text-zinc-400 font-mono flex items-center gap-1.5 truncate mt-0.5">
                  <MapPin className={`w-3 h-3 shrink-0 ${workspaceTheme.text}`} />
                  <span className="truncate text-zinc-300">{activeEventData.venue}</span>
                  {activeEventData.city && <span className="text-zinc-500 truncate">· {activeEventData.city}</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onEditShow && isShowOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setIsEventModeActive(false);
                    onEditShow(activeEventData);
                  }}
                  aria-label="Edit show details"
                  className="w-9 h-9 bg-[#111116] hover:bg-[#191922] text-zinc-300 hover:text-white rounded-xl flex items-center justify-center transition-colors border border-white/[0.08] cursor-pointer shrink-0"
                  title="Edit Show Details"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              )}
              {(onDeleteShow || onDeleteGig) && isShowOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteConfirm(prev => !prev);
                  }}
                  aria-label="Delete show"
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors border cursor-pointer shrink-0 ${
                    showDeleteConfirm
                      ? 'bg-rose-600 text-white border-rose-500'
                      : 'bg-[#111116] hover:bg-rose-950/60 text-zinc-400 hover:text-rose-300 border-white/[0.08] hover:border-rose-500/40'
                  }`}
                  title="Permanently Delete Show"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsEventModeActive(false)}
                aria-label="Close event companion"
                className="w-9 h-9 bg-[#111116] hover:bg-[#191922] rounded-xl flex items-center justify-center transition-colors border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer shrink-0"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Delete Confirmation Banner */}
          {showDeleteConfirm && (
            <div className="bg-[#140a0c] border-b border-rose-500/35 px-4 py-3 text-center">
              <div className="max-w-md mx-auto space-y-2.5">
                <div className="flex items-center justify-center gap-2 text-rose-200 font-bold text-xs uppercase tracking-wider">
                  <Trash2 className="w-4 h-4 text-rose-400" />
                  <span>Permanently Delete Upcoming Show?</span>
                </div>
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  Remove <strong className="text-white">"{getCommunityShowDisplayTitle(activeEventData, activeEventData.headliner || 'this show')}"</strong> ({activeEventData.date} at {activeEventData.venue})? This will permanently erase it from your schedules and database so it never comes back.
                </p>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(false)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#111116] hover:bg-[#1a1a22] border border-white/[0.08] text-zinc-300 text-xs font-mono font-bold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const deleteFn = onDeleteShow || onDeleteGig;
                      if (deleteFn && activeEventData) {
                        deleteFn(activeEventData);
                        setShowDeleteConfirm(false);
                        setIsEventModeActive(false);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Confirm Delete
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Navigation Tabs */}
          <div
            role="tablist"
            aria-label="Event companion sections"
            className="flex border-b border-white/[0.08] bg-[#0a0a0d] shrink-0 overflow-x-auto no-scrollbar"
          >
            <button
              type="button"
              role="tab"
              aria-selected={eventModeTab === 'info'}
              onClick={() => setEventModeTab('info')}
              className={`flex-1 py-3 px-3 text-xs font-bold uppercase tracking-wider transition-colors border-b-2 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                eventModeTab === 'info'
                  ? `${workspaceTheme.text} ${workspaceTheme.borderStrong} bg-white/[0.03]`
                  : 'text-zinc-500 border-transparent hover:text-zinc-200'
              }`}
            >
              <Ticket className="w-3.5 h-3.5 shrink-0" />
              <span>Access &amp; Tickets</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={eventModeTab === 'setlist'}
              onClick={() => setEventModeTab('setlist')}
              className={`flex-1 py-3 px-3 text-xs font-bold uppercase tracking-wider transition-colors border-b-2 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                eventModeTab === 'setlist'
                  ? `${workspaceTheme.text} ${workspaceTheme.borderStrong} bg-white/[0.03]`
                  : 'text-zinc-500 border-transparent hover:text-zinc-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Lineup &amp; Setlists</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={eventModeTab === 'chat'}
              onClick={() => setEventModeTab('chat')}
              className={`flex-1 py-3 px-3 text-xs font-bold uppercase tracking-wider transition-colors border-b-2 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                eventModeTab === 'chat'
                  ? `${workspaceTheme.text} ${workspaceTheme.borderStrong} bg-white/[0.03]`
                  : 'text-zinc-500 border-transparent hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Venue Pit Wall</span>
              {venueMessages.filter(m => !isMockSeedMessage(m)).length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-[#111116] text-zinc-200 border border-white/[0.08]">
                  {venueMessages.filter(m => !isMockSeedMessage(m)).length}
                </span>
              )}
            </button>
          </div>

          {/* Tab Content */}
          {eventModeTab === 'chat' ? (
            <div className="flex-1 min-h-0 flex flex-col w-full max-w-3xl mx-auto overflow-hidden bg-[#070709] border-x border-white/[0.08]">
              {/* Top Venue Pit Wall Header & Pinned Show Bulletin */}
              <div className="px-4 py-3 bg-[#0a0a0d] border-b border-white/[0.08] flex flex-col gap-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-xs font-black uppercase tracking-wider text-white truncate flex items-center gap-2">
                        <span>Live Venue Pit Wall</span>
                        <span className="text-[10px] font-mono text-emerald-400 font-semibold">
                          Live
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-400 font-mono truncate">
                        {activeEventData?.venue || 'Venue'}{activeEventData?.city ? ` · ${activeEventData.city}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setPinDraftText(
                          pinnedNotice?.text ||
                            `Doors: ${formatClockTime(activeEventData?.doors_time || activeEventData?.time || '19:00', localePrefs.timeFormat)}${eventTimezoneLabel ? ` ${eventTimezoneLabel}` : ''} · Lineup: ${fullLineup.slice(0, 3).join(' / ')}`
                        );
                        setIsEditingPin(prev => !prev);
                      }}
                      className="text-[10px] font-mono font-semibold text-amber-300 hover:text-amber-200 bg-[#111116] hover:bg-[#191922] border border-amber-500/35 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                      title="Pin Set Times or Live Show Update"
                    >
                      <Pin className="w-3 h-3 text-amber-400" />
                      <span>{pinnedNotice ? 'Update Pin' : 'Pin Set Times'}</span>
                    </button>
                    <div className="text-[10px] font-mono tabular-nums text-zinc-300 bg-[#111116] border border-white/[0.08] px-2.5 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap">
                      <Users className={`w-3 h-3 ${workspaceTheme.text}`} />
                      <span>{uniqueParticipantCount} active</span>
                    </div>
                  </div>
                </div>

                {/* Pinned Show Bulletin Editor */}
                {isEditingPin && (
                  <div className="p-2.5 rounded-xl bg-[#111116] border border-amber-500/35 space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-mono text-amber-300 font-bold uppercase">
                      <span className="flex items-center gap-1.5">
                        <Megaphone className="w-3.5 h-3.5 text-amber-400" />
                        Pin Show Status / Set Times
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsEditingPin(false)}
                        className="text-zinc-400 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={pinDraftText}
                        onChange={e => setPinDraftText(e.target.value)}
                        placeholder="e.g. Doors 7PM · Opener 8PM · Headliner 9:30PM · Merch open stage right"
                        className="flex-1 bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-400/60"
                      />
                      <button
                        type="button"
                        onClick={() => handleSavePinnedNotice(pinDraftText)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-mono font-black text-[10px] uppercase cursor-pointer shrink-0 transition-colors"
                      >
                        Save Pin
                      </button>
                      {pinnedNotice && (
                        <button
                          type="button"
                          onClick={() => handleSavePinnedNotice('')}
                          className="px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-rose-950/60 text-zinc-400 hover:text-rose-300 border border-white/[0.08] text-[10px] font-mono cursor-pointer shrink-0 transition-colors"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Active Pinned Bulletin Display */}
                {pinnedNotice?.text ? (
                  <div className="px-3 py-2 rounded-xl bg-[#111116] border border-amber-500/35 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs text-amber-100 font-medium break-words leading-snug">
                          {pinnedNotice.text}
                        </p>
                        <span className="text-[10px] font-mono text-amber-400/80">
                          Pinned by {pinnedNotice.updatedBy}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="px-3 py-1.5 rounded-lg bg-[#0d0d11] border border-white/[0.08] flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-zinc-400">
                    <Clock className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span className="truncate">
                      Doors: <strong className="text-zinc-200">{formatClockTime(activeEventData?.doors_time || activeEventData?.time || '19:00', localePrefs.timeFormat)}{eventTimezoneLabel ? ` (${eventTimezoneLabel})` : ''}</strong> · Lineup: <strong className="text-zinc-200">{fullLineup.slice(0, 3).join(', ')}</strong>
                    </span>
                  </div>
                )}

                {/* Category Filter Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                  {PIT_CATEGORIES.map(cat => {
                    const isActive = activeCategoryFilter === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveCategoryFilter(cat.id)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap transition-colors border cursor-pointer shrink-0 ${
                          isActive
                            ? `${workspaceTheme.bgTint} ${workspaceTheme.text} ${workspaceTheme.borderStrong}`
                            : 'bg-[#111116] hover:bg-[#17171f] text-zinc-400 hover:text-zinc-200 border-white/[0.08]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Messages Feed Area */}
              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5 custom-scrollbar">
                {isLoadingPitWall && visibleMessages.length === 0 ? (
                  <div className="text-center py-12 text-xs font-mono text-zinc-500">
                    Syncing Venue Pit Wall...
                  </div>
                ) : visibleMessages.length === 0 ? (
                  <div className="text-center py-10 px-4 flex flex-col items-center gap-3 max-w-md mx-auto">
                    <div className={`w-12 h-12 rounded-2xl bg-[#0d0d11] border border-white/[0.08] flex items-center justify-center ${workspaceTheme.text}`}>
                      <MessageSquare className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-bold text-sm text-white">
                        {activeCategoryFilter === 'all'
                          ? `Start the Pit Wall for ${activeEventData.headliner || activeEventData.title}`
                          : `No ${PIT_CATEGORIES.find(c => c.id === activeCategoryFilter)?.shortLabel} posts yet`}
                      </p>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Live channel for attendees, bands, and fans at <strong className="text-zinc-200">{activeEventData.venue || 'the venue'}</strong>. Drop a message below or tap a starter prompt:
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      {[
                        { text: 'Anyone know the exact set times for tonight?', cat: 'set_times' as PitCategory },
                        { text: 'How is the merch line looking right now?', cat: 'merch' as PitCategory },
                        { text: 'Who is heading to the venue early for front row?', cat: 'meetup' as PitCategory },
                        { text: 'Soundcheck is sounding massive in here!', cat: 'pit' as PitCategory },
                      ].map((prompt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setComposerCategory(prompt.cat);
                            setVenueMessageInput(prompt.text);
                            inputRef.current?.focus();
                          }}
                          className="text-[11px] font-mono bg-[#0d0d11] hover:bg-[#14141c] border border-white/[0.08] hover:border-white/[0.16] text-zinc-300 hover:text-white px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                        >
                          "{prompt.text}"
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  visibleMessages.map((msg, i) => {
                    const isMe =
                      msg.user_id === currentActorId ||
                      (userProfile?.id && msg.user_id === userProfile.id) ||
                      (userProfile?.username && msg.username === userProfile.username);
                    const catMeta =
                      PIT_CATEGORIES.find(c => c.id === (msg.category || 'chat')) || PIT_CATEGORIES[1];
                    const reactionsMap: Record<string, string[]> =
                      msg.reactions && typeof msg.reactions === 'object' ? msg.reactions : {};

                    return (
                      <div
                        key={msg.id ? `venue-msg-${msg.id}-${i}` : `venue-msg-${i}`}
                        className={`group flex items-start gap-3 ${isMe ? 'flex-row-reverse' : ''}`}
                      >
                        {/* Clickable Attendee Avatar */}
                        <button
                          type="button"
                          onClick={() => {
                            if (msg.username) {
                              useModalStore.getState().openPublicProfile({
                                id: msg.user_id,
                                name: msg.username,
                                username: msg.handle || msg.username,
                                avatar: msg.avatar_url,
                                role: msg.role || 'Fan',
                              });
                            }
                          }}
                          className={`w-9 h-9 rounded-full ${
                            isMe
                              ? `bg-[#14141c] border ${workspaceTheme.borderStrong}`
                              : 'bg-[#111116] border border-white/[0.1] hover:border-white/[0.25]'
                          } flex items-center justify-center text-xs text-white font-bold shrink-0 overflow-hidden transition-colors cursor-pointer`}
                          title={`View ${msg.username || 'Attendee'}'s profile`}
                        >
                          {msg.avatar_url ? (
                            <img src={msg.avatar_url} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                          ) : (
                            (msg.username || 'F')[0]?.toUpperCase()
                          )}
                        </button>

                        <div className={`flex flex-col max-w-[82%] sm:max-w-[74%] ${isMe ? 'items-end' : 'items-start'}`}>
                          {/* Message Bubble */}
                          <div
                            className={`w-full rounded-2xl px-3.5 py-2.5 text-xs ${
                              isMe
                                ? `bg-[#14141c] border ${workspaceTheme.border} text-zinc-100 rounded-tr-sm`
                                : 'bg-[#0d0d11] border border-white/[0.08] text-zinc-100 rounded-tl-sm'
                            }`}
                          >
                            {/* Author + Role + Category + Time Header */}
                            <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (msg.username) {
                                      useModalStore.getState().openPublicProfile({
                                        id: msg.user_id,
                                        name: msg.username,
                                        username: msg.handle || msg.username,
                                        avatar: msg.avatar_url,
                                        role: msg.role || 'Fan',
                                      });
                                    }
                                  }}
                                  className={`text-[11px] font-bold truncate hover:underline cursor-pointer ${
                                    isMe ? workspaceTheme.text : 'text-white'
                                  }`}
                                >
                                  {msg.username || 'Scene Attendee'}
                                </button>
                                {msg.role && msg.role !== 'Fan' && (
                                  <span className="text-[9px] font-mono uppercase text-amber-300">
                                    · {msg.role}
                                  </span>
                                )}
                                {msg.category && msg.category !== 'chat' && (
                                  <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${catMeta.badgeClass}`}>
                                    {catMeta.shortLabel}
                                  </span>
                                )}
                              </div>
                              {msg.timestamp && (
                                <span className="text-[9px] font-mono tabular-nums shrink-0 text-zinc-500">
                                  {msg.timestamp}
                                </span>
                              )}
                            </div>

                            {/* Quoted Reply Context if replying to another message */}
                            {msg.replyTo && msg.replyTo.text && (
                              <div className="mb-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-[#070709] text-[11px] text-zinc-300">
                                <span className="font-mono font-bold text-[10px] block text-zinc-400">
                                  Reply to @{msg.replyTo.username}
                                </span>
                                <span className="line-clamp-2 opacity-90">{msg.replyTo.text}</span>
                              </div>
                            )}

                            {/* Message Body */}
                            <p className="leading-relaxed break-words text-[13px] whitespace-pre-wrap">
                              {msg.text}
                            </p>
                          </div>

                          {/* Action & Reactions Bar Under Message */}
                          <div className={`flex items-center gap-1.5 mt-1 flex-wrap ${isMe ? 'justify-end' : 'justify-start'}`}>
                            {/* Quick Reaction Buttons */}
                            {PIT_REACTION_EMOJIS.map(emoji => {
                              const users = Array.isArray(reactionsMap[emoji]) ? reactionsMap[emoji] : [];
                              const count = users.length;
                              const hasReacted = users.includes(currentActorId);
                              if (count === 0 && !hasReacted) {
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(msg.id, emoji)}
                                    className="opacity-70 sm:opacity-0 group-hover:opacity-100 text-[10px] px-1.5 py-0.5 rounded-md bg-[#111116] hover:bg-[#191922] border border-white/[0.08] text-zinc-400 hover:text-white transition-all cursor-pointer"
                                    title={`React with ${emoji}`}
                                  >
                                    {emoji}
                                  </button>
                                );
                              }
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => handleToggleReaction(msg.id, emoji)}
                                  className={`text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-lg border flex items-center gap-1 transition-colors cursor-pointer ${
                                    hasReacted
                                      ? `${workspaceTheme.bgTint} ${workspaceTheme.borderStrong} ${workspaceTheme.text} font-bold`
                                      : 'bg-[#111116] border-white/[0.08] text-zinc-300 hover:border-white/[0.16]'
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  <span>{count}</span>
                                </button>
                              );
                            })}

                            {/* Reply Button */}
                            <button
                              type="button"
                              onClick={() => {
                                setReplyingTo({
                                  id: msg.id,
                                  username: msg.username || 'Attendee',
                                  text: msg.text,
                                });
                                inputRef.current?.focus();
                              }}
                              className="text-[10px] font-mono text-zinc-400 hover:text-zinc-200 px-2 py-0.5 rounded-md hover:bg-[#111116] flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Reply className="w-3 h-3" />
                              <span>Reply</span>
                            </button>

                            {/* Delete Button (own message or show owner) */}
                            {(isMe || isShowOwner) && msg.id && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(msg.id)}
                                className="text-[10px] font-mono text-zinc-500 hover:text-rose-400 px-1.5 py-0.5 rounded-md hover:bg-[#111116] transition-colors cursor-pointer"
                                title="Delete message"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer Area (Always visible above bottom bar) */}
              <div className="p-3 sm:p-4 bg-[#0a0a0d] border-t border-white/[0.08] sticky bottom-0 z-20 shrink-0 space-y-2">
                {/* Active Reply Banner */}
                {replyingTo && (
                  <div className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#111116] border ${workspaceTheme.border} text-xs`}>
                    <div className="flex items-center gap-2 min-w-0">
                      <Reply className={`w-3.5 h-3.5 shrink-0 ${workspaceTheme.text}`} />
                      <span className="text-zinc-400 font-mono text-[11px] truncate">
                        Replying to <strong className="text-zinc-100">@{replyingTo.username}</strong>: "{replyingTo.text}"
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      className="text-zinc-400 hover:text-white p-0.5 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Post Tag Selector */}
                <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] font-mono text-zinc-500 uppercase mr-1 flex items-center gap-1">
                      <Tag className="w-3 h-3" /> Tag:
                    </span>
                    {PIT_CATEGORIES.filter(c => c.id !== 'all').map(cat => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setComposerCategory(cat.id as PitCategory)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono transition-colors border cursor-pointer whitespace-nowrap ${
                          composerCategory === cat.id
                            ? `${cat.badgeClass} font-bold`
                            : 'bg-[#111116] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                        }`}
                      >
                        {cat.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Message Input Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendVenueMessage();
                  }}
                  className="flex items-center gap-2 w-full"
                >
                  <div className="relative flex-1">
                    <input
                      ref={inputRef}
                      id="venue-pit-wall-input"
                      type="text"
                      placeholder={
                        replyingTo
                          ? `Reply to @${replyingTo.username}...`
                          : `Message the ${activeEventData.headliner || 'Venue'} Pit Wall...`
                      }
                      className={`w-full bg-[#070709] border border-white/[0.09] hover:border-white/[0.16] ${workspaceTheme.focusBorder} rounded-xl py-3 px-4 text-sm text-white placeholder-zinc-500 focus:outline-none transition-colors`}
                      value={venueMessageInput}
                      onChange={(e) => setVenueMessageInput(e.target.value)}
                      autoComplete="off"
                    />
                  </div>
                  <button
                    id="venue-pit-wall-send-btn"
                    type="submit"
                    disabled={!venueMessageInput.trim()}
                    className={`px-4 h-11 ${workspaceTheme.ctaSolid} active:scale-[0.98] rounded-xl flex items-center justify-center gap-1.5 shrink-0 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer font-mono font-bold text-xs uppercase`}
                    title="Post to Pit Wall"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">Post</span>
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
              {eventModeTab === 'info' && (
                <div className="max-w-md mx-auto space-y-4 pb-8">

                {/* 1. EVENT FLYER */}
                {activeEventData.flyer_url && (
                  <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-[#0a0a0d] border-b border-white/[0.08] flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase tracking-wider">
                        Official Event Flyer
                      </span>
                    </div>
                    <div className="p-2.5 flex justify-center bg-[#070709]">
                      <img
                        src={activeEventData.flyer_url}
                        alt={activeEventData.headliner || 'Event Flyer'}
                        className="w-full h-auto object-contain rounded-xl border border-white/[0.08] max-h-[600px]"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  </div>
                )}

                {/* 2. VENUE INFO BOX */}
                {(() => {
                  const venueName = activeEventData.venue_name || activeEventData.venue || activeEventData.name || 'Live Venue';
                  const streetAddress = activeEventData.venue_address || '';
                  const city = activeEventData.city || '';
                  const state = activeEventData.state_province || '';
                  const country = activeEventData.country || '';
                  const capacityVal = activeEventData.capacity || activeEventData.venue_capacity || activeEventData.expected_attendance;

                  let locationCity = city;
                  if (locationCity && state && !locationCity.toLowerCase().includes(state.toLowerCase())) {
                    locationCity = `${locationCity}, ${state}`;
                  }

                  const venueLocationInput = {
                    venue_name: venueName,
                    street_address: streetAddress,
                    city,
                    state,
                    country,
                    lat: activeEventData.lat,
                    lng: activeEventData.lng,
                  };
                  const navDestination = buildVenueMapsQuery(venueLocationInput) || venueName || 'Venue';
                  const googleMapsUrl =
                    buildGoogleMapsDirectionsUrl(venueLocationInput) ||
                    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(navDestination)}`;

                  const handleCopy = () => {
                    const fullText = buildVenueMapsQuery(venueLocationInput) || navDestination;
                    navigator.clipboard.writeText(fullText);
                    setCopiedAddress(true);
                    setTimeout(() => setCopiedAddress(false), 2000);
                  };

                  return (
                    <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl p-4 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <MapPin className={`w-4 h-4 ${workspaceTheme.text}`} />
                          <span className="text-xs font-black text-white uppercase tracking-wider font-mono">
                            Venue Information
                          </span>
                        </div>
                        {capacityVal ? (
                          <div className="text-[10px] font-mono tabular-nums text-zinc-400 flex items-center gap-1">
                            <Users className="w-3 h-3 text-zinc-500" />
                            <span>{capacityVal} Cap</span>
                          </div>
                        ) : null}
                      </div>

                      <div className="p-3.5 bg-[#0a0a0d] rounded-xl border border-white/[0.06] space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="text-sm font-black text-white tracking-wide">
                              {venueName}
                            </div>
                            {streetAddress ? (
                              <div className="text-xs text-zinc-300 font-mono">
                                {streetAddress}
                              </div>
                            ) : null}
                            {locationCity ? (
                              <div className="text-[11px] text-zinc-400 font-mono">
                                {locationCity}{country ? ` · ${country}` : ''}
                              </div>
                            ) : null}
                          </div>

                          {(streetAddress || locationCity) ? (
                            <button
                              type="button"
                              onClick={handleCopy}
                              title="Copy venue address"
                              aria-label="Copy venue address"
                              className="p-2 rounded-lg bg-[#111116] border border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/[0.16] transition-colors flex-shrink-0 cursor-pointer"
                            >
                              {copiedAddress ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : null}
                        </div>

                        {capacityVal ? (
                          <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                            <span className="text-zinc-500">Official Capacity</span>
                            <span className="text-zinc-200 font-bold">{capacityVal} Attendees</span>
                          </div>
                        ) : null}
                      </div>

                      {/* Google Maps Live Directions Button */}
                      <a
                        href={googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 px-4 bg-[#111116] hover:bg-[#191922] border border-white/[0.12] text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Navigation className={`w-4 h-4 ${workspaceTheme.text}`} />
                        <span>Get Directions (Google Maps)</span>
                        <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                      </a>
                    </div>
                  );
                })()}

                {/* 3. OFFICIAL BOX OFFICE / TICKET PURCHASE UNDER VENUE INFORMATION */}
                {externalTicketUrl ? (
                  <div className="bg-[#0d0d11] border border-amber-500/35 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-[#111116] border border-amber-500/35 flex items-center justify-center text-amber-400 shrink-0">
                          <ExternalLink className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-1.5 flex-wrap">
                            <span>External Box Office</span>
                            <span className="text-[10px] font-mono font-semibold text-amber-300">
                              · {externalProviderName}
                            </span>
                          </div>
                          <div className="text-[10px] text-zinc-400 font-mono">
                            Off-platform vendor · No in-app confirmation or QR code
                          </div>
                        </div>
                      </div>

                      {activeEventData.price && (
                        <div className="sm:text-right">
                          <span className="inline-block text-xs font-black text-amber-300 font-mono tabular-nums px-2.5 py-1 rounded-lg bg-[#111116] border border-amber-500/35 break-words max-w-full">
                            {activeEventData.price}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3 rounded-xl bg-[#0a0a0d] border border-amber-500/25 flex items-start gap-2 text-[11px] font-mono text-amber-100/90 leading-relaxed">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        Tickets are sold directly via <strong className="text-white">{externalProviderName}</strong> outside Nexus Core. Buying through an external link does not sync order confirmation here and does not generate a scannable entry QR code in Nexus Core — keep your {externalProviderName} receipt/pass for admission.
                      </span>
                    </div>

                    <a
                      href={externalTicketUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Buy Tickets on {externalProviderName}</span>
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                ) : isNativePaidBoxOffice ? (
                  <div className={`bg-[#0d0d11] border ${workspaceTheme.border} rounded-2xl p-4 space-y-3`}>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-9 h-9 rounded-xl bg-[#111116] border ${workspaceTheme.border} flex items-center justify-center ${workspaceTheme.text} shrink-0`}>
                          <Ticket className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-1.5 flex-wrap">
                            <span>Official Box Office</span>
                            <span className="text-[10px] font-mono font-semibold text-emerald-400">
                              · Active
                            </span>
                          </div>
                          <div className="text-[10px] text-zinc-400 font-mono">Instant In-App QR Delivery · Protected Payout</div>
                        </div>
                      </div>

                      {activeEventData.price && (
                        <div className="sm:text-right">
                          <span className="inline-block text-xs font-black text-emerald-400 font-mono tabular-nums px-2.5 py-1 rounded-lg bg-[#111116] border border-emerald-500/35 break-words max-w-full">
                            {activeEventData.price}
                          </span>
                        </div>
                      )}
                    </div>

                    {customTicketTiers.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {customTicketTiers.map((tier, idx) => (
                          <span
                            key={tier.id || `tier-chip-${idx}`}
                            className="px-2.5 py-1 rounded-lg bg-[#0a0a0d] border border-white/[0.08] text-[10px] font-mono tabular-nums text-zinc-200"
                          >
                            {tier.name}: <strong className="text-emerald-400">${tier.price}</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onCheckoutTicket ? onCheckoutTicket(activeEventData) : null}
                      className={`w-full py-3 ${workspaceTheme.ctaSolid} font-black text-xs uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer`}
                    >
                      <Ticket className="w-4 h-4" />
                      <span className="tabular-nums">
                        {customTicketTiers.length > 1
                          ? `Choose from ${customTicketTiers.length} Ticket Tiers`
                          : `Buy Tickets ${activeEventData.price ? `(${activeEventData.price})` : '· In-App Pass'}`}
                      </span>
                    </button>
                  </div>
                ) : isTicketSetup && admissionInfo.isFreeOrDoorOnly ? (
                  <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-[#111116] border border-white/[0.08] flex items-center justify-center text-zinc-400 shrink-0">
                          <Ticket className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-black text-white uppercase tracking-wider">Door / Venue Admission</div>
                          <div className="text-[10px] text-zinc-400 font-mono">Handled at venue door · No online pre-sale required</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-emerald-300 bg-[#111116] border border-emerald-500/35 px-2 py-0.5 rounded-md whitespace-nowrap">
                        {admissionInfo.label}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-[#111116] border border-white/[0.08] flex items-center justify-center text-zinc-500 shrink-0">
                          <Ticket className="w-4 h-4 text-zinc-500" />
                        </div>
                        <div>
                          <div className="text-xs font-black text-zinc-300 uppercase tracking-wider">Ticketing Status</div>
                          <div className="text-[10px] text-zinc-500 font-mono">Box office not yet linked for this event</div>
                        </div>
                      </div>
                      <span className="text-[9px] font-mono font-bold uppercase text-zinc-500 bg-[#111116] border border-white/[0.08] px-2 py-0.5 rounded-md">
                        Not Setup
                      </span>
                    </div>

                    <button
                      disabled
                      type="button"
                      className="w-full py-3 bg-[#111116] border border-white/[0.08] text-zinc-500 font-bold text-xs uppercase tracking-wider rounded-xl cursor-not-allowed flex items-center justify-center gap-2 select-none"
                    >
                      <Ticket className="w-4 h-4 text-zinc-600" />
                      <span>Tickets Not Yet Setup for this Event</span>
                    </button>
                  </div>
                )}

                {/* 4. EVENT SCHEDULE & SAFETY GRID */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#0d0d11] p-3.5 rounded-2xl border border-white/[0.08] text-left font-mono">
                    <Clock className={`w-4 h-4 mb-1.5 ${workspaceTheme.text}`} />
                    <div className="text-[9px] text-zinc-500 uppercase tracking-widest font-bold">Gate Schedule</div>
                    <div className="text-xs text-white font-black tabular-nums mt-1.5 flex items-center gap-1.5 flex-wrap">
                      <span>{formatClockTime(activeEventData.time || activeEventData.doors_time || 'Doors 20:00', localePrefs.timeFormat)}</span>
                      {eventTimezoneLabel && (
                        <span className="text-[9px] font-semibold text-zinc-400">
                          {eventTimezoneLabel}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="bg-[#0d0d11] p-3.5 rounded-2xl border border-white/[0.08] text-left font-mono">
                    <Shield className={`w-4 h-4 mb-1.5 ${workspaceTheme.text}`} />
                    <div className="text-[9px] text-zinc-500 uppercase tracking-widest font-bold">Safety Code</div>
                    <div className="text-[11px] text-zinc-300 font-semibold mt-1.5 leading-snug">
                      {activeEventData.safety_code || activeEventData.safetyCode || 'Bag search / 18+ ID / Earplugs Rec'}
                    </div>
                  </div>
                </div>

                {/* 5. GATE ENTRY & QR PASS STATUS */}
                {externalTicketUrl ? (
                  <div className="bg-[#0d0d11] border border-amber-500/30 rounded-2xl p-4 text-center space-y-2.5">
                    <div className="w-11 h-11 rounded-xl bg-[#111116] border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
                      <ExternalLink className="w-5 h-5" />
                    </div>
                    <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-300">
                      External Entry Pass Only
                    </div>
                    <h3 className="text-sm font-black text-white uppercase tracking-tight">
                      QR Pass Issued by {externalProviderName}
                    </h3>
                    <p className="text-[11px] text-zinc-400 font-mono leading-relaxed">
                      Because tickets are sold off-platform, Nexus Core cannot verify third-party purchases or display a scannable door QR code here. Marking Going below is social only.
                    </p>
                  </div>
                ) : purchasedPass ? (
                  <div className="bg-[#0d0d11] border border-emerald-500/35 rounded-2xl p-4 text-center space-y-3.5">
                    <div className="w-14 h-14 rounded-2xl bg-[#111116] border border-emerald-500/35 flex items-center justify-center mx-auto text-emerald-400">
                      <QrCode className="w-7 h-7" />
                    </div>

                    <div>
                      <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-emerald-400 mb-1">
                        Nexus Pass Verified
                      </div>
                      <h3 className="text-base font-black text-white uppercase tracking-tight">
                        {purchasedPass.data?.ticketType || 'Standard Admission Pass'}
                      </h3>
                      <p className="text-xs text-zinc-400 tabular-nums mt-0.5">
                        Present your Digital Pass barcode at the venue gate ({purchasedPass.quantity || 1}x pass)
                      </p>
                    </div>

                    {isTicketScanned ? (
                      <div className="p-3 bg-[#0a0a0d] border border-emerald-500/35 rounded-xl space-y-0.5">
                        <div className="text-emerald-400 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Scanned &amp; Admitted
                        </div>
                        <div className="text-[10px] text-zinc-400 font-mono tabular-nums">Gate Timestamp: {scanTime}</div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setIsTicketScanned(true);
                          setScanTime(new Date().toLocaleTimeString());
                        }}
                        className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" /> Simulate Door Scan
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl p-4 text-center space-y-2.5">
                    <div className="w-11 h-11 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center mx-auto text-zinc-400">
                      <QrCode className="w-5 h-5" />
                    </div>
                    <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400">
                      {isNativePaidBoxOffice ? 'No In-App Pass Purchased Yet' : 'Door / Unlinked Entry'}
                    </div>
                    <p className="text-[11px] text-zinc-400 font-mono leading-relaxed">
                      {isNativePaidBoxOffice
                        ? 'Purchase a ticket through the Official Box Office above to generate a scannable entry QR code. RSVPs below are social only.'
                        : 'No scannable in-app QR pass is required or configured for this listing. Admission is managed at the venue door.'}
                    </p>
                  </div>
                )}

                {/* 6. INTERACTIVE RSVP LIST & ATTENDANCE TRACKER */}
                <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-amber-400" />
                      <span className="text-xs font-black text-white uppercase tracking-wider">
                        Fan Attendance &amp; RSVP
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-zinc-400">
                      <span className="text-emerald-400 font-bold">{rsvpCounts.going} Going</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-400">{rsvpCounts.maybe} Maybe</span>
                    </div>
                  </div>

                  {/* 3 RSVP Buttons */}
                  <div className="grid grid-cols-3 gap-2">
                    {/* Going */}
                    <button
                      type="button"
                      onClick={() => handleRsvpChange('going')}
                      className={`py-2.5 px-2 rounded-xl text-xs font-black font-mono uppercase tracking-wider flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                        rsvpStatus === 'going'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/65'
                          : 'bg-[#111116] hover:bg-[#17171f] text-zinc-400 hover:text-white border border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <Flame className={`w-3.5 h-3.5 ${rsvpStatus === 'going' ? 'text-emerald-400 fill-emerald-400' : 'text-zinc-500'}`} />
                        <span>Going</span>
                      </div>
                      <span className="text-[10px] font-normal tabular-nums text-zinc-400">
                        {rsvpCounts.going} fans
                      </span>
                    </button>

                    {/* Maybe */}
                    <button
                      type="button"
                      onClick={() => handleRsvpChange('maybe')}
                      className={`py-2.5 px-2 rounded-xl text-xs font-black font-mono uppercase tracking-wider flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                        rsvpStatus === 'maybe'
                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/65'
                          : 'bg-[#111116] hover:bg-[#17171f] text-zinc-400 hover:text-white border border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <HelpCircle className={`w-3.5 h-3.5 ${rsvpStatus === 'maybe' ? 'text-amber-400' : 'text-zinc-500'}`} />
                        <span>Maybe</span>
                      </div>
                      <span className="text-[10px] font-normal tabular-nums text-zinc-400">
                        {rsvpCounts.maybe} fans
                      </span>
                    </button>

                    {/* Can't Make It */}
                    <button
                      type="button"
                      onClick={() => handleRsvpChange('cant_make')}
                      className={`py-2.5 px-2 rounded-xl text-xs font-black font-mono uppercase tracking-wider flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                        rsvpStatus === 'cant_make'
                          ? 'bg-rose-500/15 text-rose-300 border border-rose-500/65'
                          : 'bg-[#111116] hover:bg-[#17171f] text-zinc-400 hover:text-white border border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <XCircle className={`w-3.5 h-3.5 ${rsvpStatus === 'cant_make' ? 'text-rose-400' : 'text-zinc-500'}`} />
                        <span>Can't Go</span>
                      </div>
                      <span className="text-[10px] font-normal tabular-nums text-zinc-400">
                        {rsvpCounts.cant_make}
                      </span>
                    </button>
                  </div>

                  {/* Attendance Roster Preview */}
                  <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
                    <div className="flex items-center -space-x-1.5 overflow-hidden">
                      <div className="w-6 h-6 rounded-full bg-zinc-800 border-2 border-[#0d0d11] flex items-center justify-center text-[9px] font-black text-zinc-200">
                        M
                      </div>
                      <div className="w-6 h-6 rounded-full bg-zinc-700 border-2 border-[#0d0d11] flex items-center justify-center text-[9px] font-black text-zinc-200">
                        K
                      </div>
                      <div className="w-6 h-6 rounded-full bg-zinc-800 border-2 border-[#0d0d11] flex items-center justify-center text-[9px] font-black text-zinc-200">
                        D
                      </div>
                      <div className="w-6 h-6 rounded-full bg-zinc-700 border-2 border-[#0d0d11] flex items-center justify-center text-[9px] font-black text-zinc-200">
                        S
                      </div>
                      {rsvpStatus === 'going' && (
                        <div className="w-6 h-6 rounded-full bg-emerald-500 border-2 border-[#0d0d11] flex items-center justify-center text-[8px] font-black text-black">
                          YOU
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {rsvpStatus ? `Your RSVP: ${rsvpStatus.toUpperCase().replace('_', ' ')}` : 'Tap to set your attendance RSVP'}
                    </span>
                  </div>
                </div>

              </div>
            )}

            {eventModeTab === 'setlist' && (
              <div className="max-w-md mx-auto space-y-4 pb-8">

                {/* 1. TOUR REFERENCE HEADER & FULL LINEUP OVERVIEW */}
                <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5 min-w-0">
                      <span className={`text-[10px] font-bold tracking-wider uppercase font-mono block ${workspaceTheme.text}`}>
                        Tour Reference &amp; Lineup
                      </span>
                      <h3 className="text-sm font-black text-white uppercase tracking-tight truncate font-display">
                        {activeEventData.headliner} Circuit
                      </h3>
                    </div>
                    <div className={`w-9 h-9 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center shrink-0 ${workspaceTheme.text}`}>
                      <Layers className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Full Tour Billing Lineup */}
                  <div className="space-y-2 pt-2.5 border-t border-white/[0.06]">
                    <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 tabular-nums">
                      Official Show Lineup ({fullLineup.length} Acts)
                    </div>
                    <div className="space-y-1.5">
                      {fullLineup.map((band, idx) => {
                        const isHeadliner = idx === 0;
                        const isSupport = idx === 1;
                        return (
                          <div
                            key={`lineup-band-${band}-${idx}`}
                            className={`p-2.5 rounded-xl flex items-center justify-between gap-2 border ${
                              isHeadliner
                                ? `bg-[#111116] ${workspaceTheme.border} text-white`
                                : isSupport
                                ? 'bg-[#0a0a0d] border-white/[0.08] text-zinc-200'
                                : 'bg-[#0a0a0d] border-white/[0.06] text-zinc-300'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`text-[9px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md border shrink-0 ${
                                isHeadliner
                                  ? `${workspaceTheme.bgSoft} ${workspaceTheme.text} ${workspaceTheme.border}`
                                  : isSupport
                                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                  : 'bg-[#111116] text-zinc-400 border-white/[0.08]'
                              }`}>
                                {isHeadliner ? 'Headliner' : isSupport ? 'Support' : `Act ${idx + 1}`}
                              </span>
                              <span className="text-xs font-black uppercase tracking-wide truncate">
                                {band}
                              </span>
                            </div>
                            {(() => {
                              const setTimeVal = isHeadliner
                                ? (activeEventData.set_time || activeEventData.time)
                                : (activeEventData.support_lineup?.[idx - 1]?.set_time);
                              if (!setTimeVal) return null;
                              return (
                                <span className="text-[10px] font-mono tabular-nums text-zinc-400 shrink-0">
                                  {setTimeVal}
                                </span>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 2. SETLISTS (COLLAPSED BY DEFAULT ACCORDIONS) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                      Expected Setlists
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">
                      Tap to expand
                    </span>
                  </div>

                  {fullLineup.map((band, idx) => {
                    const upperBand = band.toUpperCase();
                    const tracks: string[] | null = (
                      liveSetlists[upperBand] ||
                      bandSetlists[upperBand] ||
                      activeEventData?.setlists?.[upperBand] ||
                      null
                    );

                    const isExpanded = !!expandedSetlists[band];

                    return (
                      <div
                        key={`setlist-accordion-${band}-${idx}`}
                        className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl overflow-hidden"
                      >
                        {/* Collapsed Header Bar */}
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleSetlistAccordion(band)}
                          className="w-full p-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-[#111116] transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 rounded-lg bg-[#111116] border border-white/[0.08] flex items-center justify-center shrink-0 ${workspaceTheme.text}`}>
                              <Music className="w-3.5 h-3.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-black text-white uppercase tracking-wide truncate">
                                {band} Setlist
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                                {tracks ? `${tracks.length} Songs · Expected Tour Roster` : 'Setlist Pending Submission'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 ml-2">
                            <span className="text-[10px] font-mono font-semibold text-zinc-400 hidden xs:inline">
                              {isExpanded ? 'Collapse' : 'View Tracks'}
                            </span>
                            <div className={`w-6 h-6 rounded-md bg-[#111116] border border-white/[0.08] flex items-center justify-center text-zinc-400 transition-transform duration-200 ${isExpanded ? `rotate-180 ${workspaceTheme.text}` : ''}`}>
                              <ChevronDown className="w-3.5 h-3.5" />
                            </div>
                          </div>
                        </button>

                        {/* Collapsed by Default Body */}
                        <AnimatePresence initial={false}>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              className="border-t border-white/[0.06] bg-[#0a0a0d] p-3 divide-y divide-white/[0.05]"
                            >
                              {tracks && tracks.length > 0 ? (
                                tracks.map((song, songIdx) => (
                                  <div
                                    key={`companion-song-${band}-${song}-${songIdx}`}
                                    className="flex items-center justify-between py-2.5 px-2 hover:bg-[#111116] transition-colors rounded-lg"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span className={`font-mono text-[10px] tabular-nums font-bold shrink-0 w-5 ${workspaceTheme.textMuted}`}>
                                        {(songIdx + 1).toString().padStart(2, '0')}
                                      </span>
                                      <span className="text-xs font-semibold text-zinc-200 truncate">
                                        {song}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {songIdx >= tracks.length - 2 && (
                                        <span className="text-[9px] font-mono text-amber-300 uppercase tracking-wider">
                                          Encore
                                        </span>
                                      )}
                                      <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider">
                                        Standard
                                      </span>
                                    </div>
                                  </div>
                                ))
                              ) : (
                                <div className="py-4 text-center space-y-1">
                                  <p className="text-xs text-zinc-400 font-medium">
                                    Setlist not yet submitted for this tour stop.
                                  </p>
                                  <p className="text-[10px] font-mono text-zinc-500">
                                    Syncs automatically once soundcheck logs are registered.
                                  </p>
                                </div>
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>

                <div className="text-center py-2">
                  <p className="text-[10px] font-mono text-zinc-500">
                    Cached locally for offline venue access
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
export default EventCompanionModal;
