import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ChevronDown, 
  ChevronUp, 
  Eye, 
  EyeOff, 
  Shield, 
  ShieldAlert, 
  Volume2, 
  VolumeX, 
  Download, 
  Play, 
  UserX, 
  UserCheck, 
  Archive, 
  Check, 
  AlertTriangle,
  Info,
  Search,
  X,
  Plus,
  Loader2,
  Trash2,
  Smartphone,
  Zap,
  BellRing,
  Radio,
  MapPin,
  Ticket,
  ShoppingBag,
  DollarSign,
  Clock,
  Flame,
  Sparkles,
  MessageCircle,
  ExternalLink
} from 'lucide-react';
import { getSupabase } from '../../supabase';
import {
  pushManager,
  INDUSTRY_PRO_PUSH_CATEGORIES,
  FAN_PUSH_CATEGORIES,
  PushNotificationPreferences,
  getDefaultPushPreferences,
  PushPermissionStatus,
  isIframeEnvironment
} from '../../lib/pushNotifications';
import {
  getNativeBubbleStatus,
  setNativeBubblesEnabled,
  openAndroidBubbleSettings,
  triggerNativeTestBubble,
  NativeBubbleStatus
} from '../../lib/nativeChatBubbles';
import {
  INBOX_PROFILE_SELECT_COLUMNS,
  deriveProfileRoleLabel,
  fetchHiddenConversationIds,
  unhideConversationRecord,
  isValidUuidString
} from '../../utils/inboxModerationHelpers';
import { useSessionStore } from '../../store/useSessionStore';

interface MessageType { 
  id: string; 
  sender: string; 
  text?: string; 
  time: string; 
  image?: string; 
  link?: string; 
  voice?: boolean; 
  voiceDuration?: string; 
  voiceAudioUrl?: string; 
  reactions?: { emoji: string; by: string }[]; 
  replyTo?: MessageType; 
  status?: 'sent' | 'delivered' | 'read' 
}

interface ChatType { 
  id: string; 
  name: string; 
  avatar: string; 
  role: string; 
  roleBadge: string; 
  roleColor: string; 
  online: boolean; 
  unread: number; 
  messages: MessageType[]; 
  settings?: { 
    muted?: boolean; 
    notifications?: boolean; 
    autoSavePhotos?: boolean; 
    disappearing?: 'Off' | '24 hours' | '7 days'; 
    readReceipts?: boolean; 
    typingIndicator?: boolean; 
    blocked?: boolean; 
    restricted?: boolean; 
    hidden?: boolean; 
  } 
}

interface InboxPreferencesProps {
  userProfile: any;
  chats: ChatType[];
  setChats: React.Dispatch<React.SetStateAction<ChatType[]>>;
  globalReadReceipts: boolean;
  setGlobalReadReceipts: (val: boolean) => void;
  globalActiveStatus: boolean;
  setGlobalActiveStatus: (val: boolean) => void;
  whoCanReachMe: 'everyone' | 'artists_bands' | 'mutuals';
  setWhoCanReachMe: (val: 'everyone' | 'artists_bands' | 'mutuals') => void;
  triggerNotification?: (msg: string) => void;
  accentVariant?: 'default' | 'promoter';
}

// Reusable Accordion module - COLLAPSED BY DEFAULT
const Accordion: React.FC<{
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  badge?: string;
  isPromoterAccent?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, icon, badge, isPromoterAccent = false, children }) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="border border-zinc-900 bg-black/40 rounded-xl overflow-hidden transition-all duration-200">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-900/30 transition-all group cursor-pointer"
      >
        <div className="flex items-center gap-3">
          <div
            className={`p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 transition-colors ${
              isPromoterAccent ? 'group-hover:text-amber-400' : 'group-hover:text-purple-400'
            }`}
          >
            {icon}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-zinc-200 group-hover:text-white transition-colors font-mono">
                {title}
              </span>
              {badge && (
                <span
                  className={`text-[8px] font-mono font-bold bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 rounded ${
                    isPromoterAccent ? 'text-amber-400' : 'text-purple-400'
                  }`}
                >
                  {badge}
                </span>
              )}
            </div>
            {subtitle && (
              <p className="text-[10px] text-zinc-500 font-sans mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div>
          {isOpen ? (
            <ChevronUp className="w-4 h-4 text-zinc-500 group-hover:text-zinc-300 transition-colors" />
          ) : (
            <ChevronDown className="w-4 h-4 text-zinc-500 group-hover:text-zinc-300 transition-colors" />
          )}
        </div>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
          >
            <div className="p-4 pt-1 border-t border-zinc-900 bg-black/60 space-y-4">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const InboxPreferences: React.FC<InboxPreferencesProps> = ({
  userProfile,
  chats,
  setChats,
  globalReadReceipts,
  setGlobalReadReceipts,
  globalActiveStatus,
  setGlobalActiveStatus,
  whoCanReachMe,
  setWhoCanReachMe,
  triggerNotification,
  accentVariant = 'default',
}) => {
  const isPromoterAccent = accentVariant === 'promoter';
  const activeSwitchBg = isPromoterAccent ? 'bg-amber-500' : 'bg-purple-600';
  // Section 4: Signal Notifications & Media states
  const [soundEffectsEnabled, setSoundEffectsEnabled] = useState(true);
  const [autoDownloadMedia, setAutoDownloadMedia] = useState(true);
  const [autoplayAudio, setAutoplayAudio] = useState(false);

  // Section 5: Device Push Matrix states
  const [pushPrefs, setPushPrefs] = useState<PushNotificationPreferences>(pushManager.getPreferences());
  const [permissionStatus, setPermissionStatus] = useState<PushPermissionStatus>(pushManager.getPermissionStatus());
  const [pushWorkspaceTab, setPushWorkspaceTab] = useState<'industry_pro' | 'fan_only' | 'device'>('industry_pro');
  const [isRequestingPush, setIsRequestingPush] = useState(false);
  const [bubbleStatus, setBubbleStatus] = useState<NativeBubbleStatus>(() => getNativeBubbleStatus());
  const inIframe = isIframeEnvironment();

  useEffect(() => {
    const handleSyncStatus = () => {
      setPermissionStatus(pushManager.getPermissionStatus());
      setBubbleStatus(getNativeBubbleStatus());
    };
    window.addEventListener('focus', handleSyncStatus);
    document.addEventListener('visibilitychange', handleSyncStatus);
    return () => {
      window.removeEventListener('focus', handleSyncStatus);
      document.removeEventListener('visibilitychange', handleSyncStatus);
    };
  }, []);

  // DB Sync status
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Management Drawer controls
  const [activeDrawer, setActiveDrawer] = useState<'blocked' | 'restricted' | 'hidden' | null>(null);
  
  // Drawer data lists
  const [blockedProfiles, setBlockedProfiles] = useState<any[]>([]);
  const [restrictedProfiles, setRestrictedProfiles] = useState<any[]>([]);
  const [hiddenConversations, setHiddenConversations] = useState<any[]>([]);
  
  // Global search inside drawers
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  // 1. Initial State Fetch and Supabase sync
  useEffect(() => {
    const fetchDBSettings = async () => {
      const supabase = getSupabase();
      if (!supabase || !userProfile?.id) {
        // Fallback to local storage if offline or not logged in
        const cached = localStorage.getItem(`nexus_inbox_pref_s4_${userProfile?.id || 'default'}`);
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            setSoundEffectsEnabled(parsed.soundEffectsEnabled ?? true);
            setAutoDownloadMedia(parsed.autoDownloadMedia ?? true);
            setAutoplayAudio(parsed.autoplayAudio ?? false);
          } catch (e) {}
        }
        return;
      }

      try {
        setSyncing(true);
        const isValidUUID = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
        if (!isValidUUID(userProfile.id)) {
          setSyncing(false);
          return;
        }

        const { data, error } = await supabase
          .from('profiles')
          .select('show_active_status, read_receipts_enabled, gatekeeper_setting, sound_effects_enabled, auto_download_media, autoplay_audio')
          .eq('id', userProfile.id)
          .single();

        if (error) {
          console.warn("Missing custom preference columns. Using fallback mode.", error.message);
          return;
        }

        if (data) {
          if (data.show_active_status !== null) setGlobalActiveStatus(data.show_active_status);
          if (data.read_receipts_enabled !== null) setGlobalReadReceipts(data.read_receipts_enabled);
          if (data.gatekeeper_setting) setWhoCanReachMe(data.gatekeeper_setting as any);
          if (data.sound_effects_enabled !== null) setSoundEffectsEnabled(data.sound_effects_enabled);
          if (data.auto_download_media !== null) setAutoDownloadMedia(data.auto_download_media);
          if (data.autoplay_audio !== null) setAutoplayAudio(data.autoplay_audio);
        }
      } catch (err: any) {
        setSyncError(err.message);
      } finally {
        setSyncing(false);
      }
    };

    fetchDBSettings();
  }, [userProfile?.id]);

  // Fetch drawer-specific data from Supabase
  useEffect(() => {
    if (!activeDrawer || !userProfile?.id) return;
    
    const fetchDrawerData = async () => {
      const supabase = getSupabase();
      if (!supabase) return;

      try {
        setSyncing(true);
        if (activeDrawer === 'blocked') {
          const { data: blockRecords, error } = await supabase
            .from('blocks')
            .select('blocked_id')
            .eq('blocker_id', userProfile.id);

          if (error) throw error;
          
          if (blockRecords && blockRecords.length > 0) {
            const ids = blockRecords.map(b => b.blocked_id).filter(isValidUuidString);
            if (ids.length > 0) {
              const { data: profiles } = await supabase
                .from('profiles')
                .select(INBOX_PROFILE_SELECT_COLUMNS)
                .in('id', ids);
              const mapped = (profiles || []).map(p => ({
                id: p.id,
                name: p.display_name || p.full_name || p.console_handle || 'Unknown',
                avatar: p.avatar_url || '',
                role_badge: deriveProfileRoleLabel(p)
              }));
              setBlockedProfiles(mapped);
            } else {
              setBlockedProfiles([]);
            }
          } else {
            setBlockedProfiles([]);
          }
        } else if (activeDrawer === 'restricted') {
          const { data: restrictRecords, error } = await supabase
            .from('restricted_profiles')
            .select('restricted_id')
            .eq('restricting_id', userProfile.id);

          if (error) throw error;
          
          if (restrictRecords && restrictRecords.length > 0) {
            const ids = restrictRecords.map(r => r.restricted_id).filter(isValidUuidString);
            if (ids.length > 0) {
              const { data: profiles } = await supabase
                .from('profiles')
                .select(INBOX_PROFILE_SELECT_COLUMNS)
                .in('id', ids);
              const mapped = (profiles || []).map(p => ({
                id: p.id,
                name: p.display_name || p.full_name || p.console_handle || 'Unknown',
                avatar: p.avatar_url || '',
                role_badge: deriveProfileRoleLabel(p)
              }));
              setRestrictedProfiles(mapped);
            } else {
              setRestrictedProfiles([]);
            }
          } else {
            setRestrictedProfiles([]);
          }
        } else if (activeDrawer === 'hidden') {
          const { ids: hiddenIds, error } = await fetchHiddenConversationIds(
            supabase,
            userProfile.id
          );

          if (error) {
            // Fallback: search locally hidden chats
            const localHidden = chats.filter(c => c.settings?.hidden);
            setHiddenConversations(localHidden);
          } else if (hiddenIds.length > 0) {
            const uuidIds = hiddenIds.filter(isValidUuidString);
            const nonUuidIds = hiddenIds.filter(id => !isValidUuidString(id));
            let profiles: any[] = [];
            if (uuidIds.length > 0) {
              const { data: fetchedProfiles } = await supabase
                .from('profiles')
                .select(INBOX_PROFILE_SELECT_COLUMNS)
                .in('id', uuidIds);
              profiles = fetchedProfiles || [];
            }

            const profileById = new Map<string, any>();
            profiles.forEach((p: any) => profileById.set(String(p.id), p));

            const mappedUuid = uuidIds.map((id) => {
              const p = profileById.get(id);
              const matchedChat = chats.find(c => c.id === id);
              return {
                id,
                name: p?.display_name || p?.full_name || p?.console_handle || matchedChat?.name || 'Unknown User',
                avatar: p?.avatar_url || matchedChat?.avatar || '',
                role: matchedChat?.role || deriveProfileRoleLabel(p) || 'Operator',
                roleBadge: deriveProfileRoleLabel(p) || matchedChat?.roleBadge || ''
              };
            });

            const mappedNonUuid = nonUuidIds.map((id) => {
              const matchedChat = chats.find(c => c.id === id);
              return {
                id,
                name: matchedChat?.name || (id.startsWith('grp_') ? 'Group Thread' : 'Archived Thread'),
                avatar: matchedChat?.avatar || '',
                role: matchedChat?.role || (id.startsWith('grp_') ? 'Group' : 'Thread'),
                roleBadge: matchedChat?.roleBadge || ''
              };
            });

            setHiddenConversations([...mappedUuid, ...mappedNonUuid]);
          } else {
            setHiddenConversations([]);
          }
        }
      } catch (err: any) {
        console.error(`Error loading ${activeDrawer} data from Supabase:`, err.message);
        // Resilient Fallback to local chats state
        if (activeDrawer === 'blocked') {
          setBlockedProfiles(chats.filter(c => c.settings?.blocked));
        } else if (activeDrawer === 'restricted') {
          setRestrictedProfiles(chats.filter(c => c.settings?.restricted));
        } else if (activeDrawer === 'hidden') {
          setHiddenConversations(chats.filter(c => c.settings?.hidden));
        }
      } finally {
        setSyncing(false);
      }
    };

    fetchDrawerData();
  }, [activeDrawer, chats, userProfile?.id]);

  // Profile Search handler for Block/Restrict actions
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }

    const delayDebounceFn = setTimeout(async () => {
      const supabase = getSupabase();
      if (!supabase) return;

      try {
        // Strip PostgREST filter metacharacters (commas, parens, quotes, wildcards, backslashes)
        const sanitizedSearch = searchQuery.replace(/[,().%_*\\'"`]/g, '').trim().slice(0, 80);
        if (!sanitizedSearch) {
          setSearchResults([]);
          return;
        }
        setSearching(true);
        const { data, error } = await supabase
          .from('profiles')
          .select(INBOX_PROFILE_SELECT_COLUMNS)
          .or(`full_name.ilike.%${sanitizedSearch}%,console_handle.ilike.%${sanitizedSearch}%`)
          .neq('id', userProfile?.id || '')
          .limit(6);

        if (!error && data) {
          const mapped = data.map((p: any) => ({
            id: p.id,
            name: p.display_name || p.full_name || p.console_handle || 'Unknown',
            avatar: p.avatar_url || '',
            role_badge: deriveProfileRoleLabel(p)
          }));
          setSearchResults(mapped);
        }
      } catch (err) {
        console.error("Profile search error:", err);
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery, userProfile?.id]);

  // DB Sync Helper
  const syncColumn = async (columnName: string, value: any) => {
    const s4Cache = { soundEffectsEnabled, autoDownloadMedia, autoplayAudio, [columnName]: value };
    localStorage.setItem(`nexus_inbox_pref_s4_${userProfile?.id || 'default'}`, JSON.stringify(s4Cache));

    if (
      columnName === 'read_receipts_enabled' ||
      columnName === 'show_active_status' ||
      columnName === 'gatekeeper_setting'
    ) {
      const sessionStore = useSessionStore.getState();
      if (typeof sessionStore.patchUserProfile === 'function') {
        sessionStore.patchUserProfile({ [columnName]: value });
      }
    }

    const supabase = getSupabase();
    if (!supabase || !userProfile?.id || !isValidUuidString(userProfile.id)) return;

    try {
      setSyncing(true);
      setSyncError(null);
      const { error } = await supabase
        .from('profiles')
        .update({ [columnName]: value })
        .eq('id', userProfile.id);

      if (error) {
        console.warn(`Local preference updated. Supabase column "${columnName}" error:`, error.message);
      }
    } catch (err: any) {
      console.error(`Failed to sync database column: ${columnName}`, err);
    } finally {
      setSyncing(false);
    }
  };

  // BLOCK PROFILE ACTION
  const handleBlockUser = async (targetId: string, targetName: string) => {
    const supabase = getSupabase();
    
    // Update local parent chat settings
    setChats(prev => prev.map(c => c.id === targetId ? { ...c, settings: { ...c.settings, blocked: true } } : c));
    triggerNotification?.(`Profile "${targetName}" blocked.`);

    if (supabase && userProfile?.id) {
      try {
        setSyncing(true);
        const { error } = await supabase
          .from('blocks')
          .insert({ blocker_id: userProfile.id, blocked_id: targetId });

        if (error && error.code !== '23505') { // Ignore unique constraint violation
          throw error;
        }

        // Refresh blocked list
        setBlockedProfiles(prev => [...prev.filter(p => p.id !== targetId), { id: targetId, name: targetName }]);
      } catch (err: any) {
        console.warn("Blocks db upload fallback:", err.message);
      } finally {
        setSyncing(false);
      }
    }
  };

  // UNBLOCK PROFILE ACTION
  const handleUnblockUser = async (targetId: string, targetName: string) => {
    const supabase = getSupabase();

    setChats(prev => prev.map(c => c.id === targetId ? { ...c, settings: { ...c.settings, blocked: false } } : c));
    setBlockedProfiles(prev => prev.filter(p => p.id !== targetId));
    triggerNotification?.(`Profile "${targetName}" unblocked.`);

    if (supabase && userProfile?.id) {
      try {
        setSyncing(true);
        await supabase
          .from('blocks')
          .delete()
          .eq('blocker_id', userProfile.id)
          .eq('blocked_id', targetId);
      } catch (err: any) {
        console.warn("Blocks db delete fallback:", err.message);
      } finally {
        setSyncing(false);
      }
    }
  };

  // RESTRICT PROFILE ACTION
  const handleRestrictUser = async (targetId: string, targetName: string) => {
    const supabase = getSupabase();

    setChats(prev => prev.map(c => c.id === targetId ? { ...c, settings: { ...c.settings, restricted: true } } : c));
    triggerNotification?.(`Profile "${targetName}" restricted.`);

    if (supabase && userProfile?.id) {
      try {
        setSyncing(true);
        const { error } = await supabase
          .from('restricted_profiles')
          .insert({ restricting_id: userProfile.id, restricted_id: targetId });

        if (error && error.code !== '23505') {
          throw error;
        }

        setRestrictedProfiles(prev => [...prev.filter(p => p.id !== targetId), { id: targetId, name: targetName }]);
      } catch (err: any) {
        console.warn("Restricted db upload fallback:", err.message);
      } finally {
        setSyncing(false);
      }
    }
  };

  // UNRESTRICT PROFILE ACTION
  const handleUnrestrictUser = async (targetId: string, targetName: string) => {
    const supabase = getSupabase();

    setChats(prev => prev.map(c => c.id === targetId ? { ...c, settings: { ...c.settings, restricted: false } } : c));
    setRestrictedProfiles(prev => prev.filter(p => p.id !== targetId));
    triggerNotification?.(`Restrictions removed for "${targetName}".`);

    if (supabase && userProfile?.id) {
      try {
        setSyncing(true);
        await supabase
          .from('restricted_profiles')
          .delete()
          .eq('restricting_id', userProfile.id)
          .eq('restricted_id', targetId);
      } catch (err: any) {
        console.warn("Restricted db delete fallback:", err.message);
      } finally {
        setSyncing(false);
      }
    }
  };

  // UNHIDE CONVERSATION ACTION
  const handleUnhideConversation = async (targetId: string, targetName: string) => {
    const supabase = getSupabase();

    setChats(prev => prev.map(c => c.id === targetId ? { ...c, settings: { ...c.settings, hidden: false } } : c));
    setHiddenConversations(prev => prev.filter(c => c.id !== targetId));
    triggerNotification?.(`Conversation with "${targetName}" unhidden.`);

    if (supabase && userProfile?.id && targetId) {
      try {
        setSyncing(true);
        const { error } = await unhideConversationRecord(supabase, userProfile.id, targetId);
        if (error) {
          console.warn("Hidden conversation delete warning:", error.message);
        }
      } catch (err: any) {
        console.warn("Hidden conversation update fallback:", err.message);
      } finally {
        setSyncing(false);
      }
    }
  };

  return (
    <div className="space-y-4 font-sans text-zinc-300 relative">

      {/* 1. PRESENCE & PRIVACY ACCORDION */}
      <Accordion
        title="1. Presence & Privacy"
        subtitle="Control online status and read receipts"
        icon={<Eye className="w-4 h-4" />}
        badge={globalActiveStatus ? 'VISIBLE' : 'HIDDEN'}
        isPromoterAccent={isPromoterAccent}
      >
        {/* Show Active Status */}
        <div className="flex items-start justify-between gap-4 pt-2">
          <div className="space-y-1 font-sans">
            <span className="text-xs font-bold text-zinc-200">Show Active Status</span>
            <p className="text-[10px] text-zinc-500 leading-normal">
              When disabled, other users will not see when you are online, and you will not see their activity status.
            </p>
          </div>
          <button
            onClick={async () => {
              const newVal = !globalActiveStatus;
              setGlobalActiveStatus(newVal);
              await syncColumn('show_active_status', newVal);
              triggerNotification?.(newVal ? 'Active status restored.' : 'Active status hidden.');
            }}
            className={`w-10 h-6 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${globalActiveStatus ? activeSwitchBg : 'bg-zinc-800'}`}
          >
            <span className={`w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${globalActiveStatus ? 'translate-x-4' : 'translate-x-0'}`} />
          </button>
        </div>

        {/* Read Receipts */}
        <div className="flex items-start justify-between gap-4 pt-4 border-t border-zinc-900/60">
          <div className="space-y-1 font-sans">
            <span className="text-xs font-bold text-zinc-200">Read Receipts</span>
            <p className="text-[10px] text-zinc-500 leading-normal">
              Show read indicator ticks. If either sender or recipient has read receipts disabled, read ticks are hidden.
            </p>
          </div>
          <button
            onClick={async () => {
              const newVal = !globalReadReceipts;
              setGlobalReadReceipts(newVal);
              await syncColumn('read_receipts_enabled', newVal);
              triggerNotification?.(`Read receipts set to ${newVal ? 'ON' : 'OFF'}`);
            }}
            className={`w-10 h-6 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${globalReadReceipts ? activeSwitchBg : 'bg-zinc-800'}`}
          >
            <span className={`w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${globalReadReceipts ? 'translate-x-4' : 'translate-x-0'}`} />
          </button>
        </div>
      </Accordion>

      {/* 2. GATEKEEPER CONTROLS ACCORDION */}
      <Accordion
        title="2. Message Permissions"
        subtitle="Choose who can start new conversations with you"
        icon={<Shield className="w-4 h-4" />}
        badge={whoCanReachMe === 'everyone' ? 'OPEN' : whoCanReachMe === 'artists_bands' ? 'ARTISTS ONLY' : 'MUTUALS'}
        isPromoterAccent={isPromoterAccent}
      >
        <span className="text-xs font-bold text-zinc-200 block mb-1">Who can start conversations with you?</span>
        <p className="text-[10px] text-zinc-500 leading-normal mb-3 font-sans">
          Filter incoming direct messages to keep your inbox focused.
        </p>

        <div className="space-y-2">
          {[
            { id: 'everyone', label: 'Everyone', desc: 'Any verified user or workspace account.' },
            { id: 'artists_bands', label: 'Artists & Bands Only', desc: 'Only accounts registered as band or artist workspaces.' },
            { id: 'mutuals', label: 'Mutuals & Collaborators', desc: 'Only accounts you actively follow back.' }
          ].map((opt, idx) => (
            <button
              key={`${opt.id}-${idx}`}
              onClick={async () => {
                const targetId = opt.id as 'everyone' | 'artists_bands' | 'mutuals';
                setWhoCanReachMe(targetId);
                await syncColumn('gatekeeper_setting', targetId);
                triggerNotification?.(`Message permissions set to: ${opt.label}`);
              }}
              className={`w-full text-left p-3 rounded-xl border transition-all flex items-start justify-between cursor-pointer ${
                whoCanReachMe === opt.id
                  ? isPromoterAccent
                    ? 'bg-amber-950/20 border-amber-500/45 text-amber-300'
                    : 'bg-purple-950/10 border-purple-500/40 text-purple-400'
                  : 'bg-zinc-900/20 border-zinc-900 text-zinc-400 hover:bg-zinc-900/50 hover:text-zinc-200'
              }`}
            >
              <div className="space-y-0.5 min-w-0 pr-2">
                <span className="text-xs font-bold block font-mono">{opt.label}</span>
                <span className="text-[9px] opacity-80 leading-normal block font-sans">{opt.desc}</span>
              </div>
              {whoCanReachMe === opt.id && (
                <span
                  className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                    isPromoterAccent ? 'bg-amber-400' : 'bg-purple-500'
                  }`}
                />
              )}
            </button>
          ))}
        </div>
      </Accordion>

      {/* 3. BLOCKED, RESTRICTED & HIDDEN ACCOUNTS ACCORDION */}
      <Accordion
        title="3. Blocked & Hidden Accounts"
        subtitle="Manage blocked profiles, restricted accounts, and hidden threads"
        icon={<ShieldAlert className="w-4 h-4" />}
        badge="MANAGE"
        isPromoterAccent={isPromoterAccent}
      >
        <p className="text-[10px] text-zinc-500 leading-normal mb-3 font-sans">
          Select a category below to review, add, or restore blocked, restricted, or hidden conversations.
        </p>
        <div className="grid grid-cols-1 gap-2">
          {/* Blocked Button */}
          <button
            onClick={() => {
              setSearchQuery('');
              setActiveDrawer('blocked');
            }}
            className={`flex items-center justify-between p-3 rounded-xl border border-zinc-900 bg-zinc-950/40 hover:bg-zinc-900/30 transition-all text-left cursor-pointer ${
              isPromoterAccent ? 'hover:border-amber-500/50' : 'hover:border-purple-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <UserX className={`w-4 h-4 ${isPromoterAccent ? 'text-amber-400' : 'text-purple-400'}`} />
              <span className="text-xs font-bold font-mono text-zinc-300">Blocked Profiles</span>
            </div>
            <span
              className={`text-[10px] px-2 py-0.5 rounded font-mono font-black border ${
                isPromoterAccent
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-400'
                  : 'bg-purple-500/10 border-purple-500/20 text-purple-400'
              }`}
            >
              MANAGE
            </span>
          </button>

          {/* Restricted Button */}
          <button
            onClick={() => {
              setSearchQuery('');
              setActiveDrawer('restricted');
            }}
            className={`flex items-center justify-between p-3 rounded-xl border border-zinc-900 bg-zinc-950/40 hover:bg-zinc-900/30 transition-all text-left cursor-pointer ${
              isPromoterAccent ? 'hover:border-amber-500/50' : 'hover:border-purple-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-500" />
              <span className="text-xs font-bold font-mono text-zinc-300">Restricted Profiles</span>
            </div>
            <span className="text-[10px] bg-amber-500/10 border border-amber-500/20 text-amber-500 px-2 py-0.5 rounded font-mono font-black">
              MANAGE
            </span>
          </button>

          {/* Hidden Button */}
          <button
            onClick={() => {
              setSearchQuery('');
              setActiveDrawer('hidden');
            }}
            className={`flex items-center justify-between p-3 rounded-xl border border-zinc-900 bg-zinc-950/40 hover:bg-zinc-900/30 transition-all text-left cursor-pointer ${
              isPromoterAccent ? 'hover:border-amber-500/50' : 'hover:border-purple-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Archive className={`w-4 h-4 ${isPromoterAccent ? 'text-amber-400' : 'text-cyan-400'}`} />
              <span className="text-xs font-bold font-mono text-zinc-300">Hidden Conversations</span>
            </div>
            <span
              className={`text-[10px] px-2 py-0.5 rounded font-mono font-black border ${
                isPromoterAccent
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-400'
                  : 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400'
              }`}
            >
              MANAGE
            </span>
          </button>
        </div>
      </Accordion>

      {/* 4. NOTIFICATIONS & MEDIA ACCORDION */}
      <Accordion
        title="4. Sound & Media"
        subtitle="Manage inbox chimes and attachment loading behavior"
        icon={<Volume2 className="w-4 h-4" />}
        badge="LIVE"
        isPromoterAccent={isPromoterAccent}
      >
        {/* Inbox Sound FX */}
        <div className="flex items-start justify-between gap-4 pt-2">
          <div className="space-y-1 font-sans">
            <span className="text-xs font-bold text-zinc-200">Inbox Sound FX</span>
            <p className="text-[10px] text-zinc-500 leading-normal">
              Play audio chimes for incoming messages and notifications.
            </p>
          </div>
          <button
            onClick={async () => {
              const newVal = !soundEffectsEnabled;
              setSoundEffectsEnabled(newVal);
              await syncColumn('sound_effects_enabled', newVal);
              triggerNotification?.(newVal ? 'Sound FX enabled.' : 'Inbox audio muted.');
            }}
            className={`w-10 h-6 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${soundEffectsEnabled ? activeSwitchBg : 'bg-zinc-800'}`}
          >
            <span className={`w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${soundEffectsEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
          </button>
        </div>

        {/* Auto-Download Media */}
        <div className="flex items-start justify-between gap-4 pt-4 border-t border-zinc-900/60">
          <div className="space-y-1 font-sans">
            <span className="text-xs font-bold text-zinc-200">Auto-Download Assets</span>
            <p className="text-[10px] text-zinc-500 leading-normal">
              Automatically pre-load voice notes, photos, and audio attachments.
            </p>
          </div>
          <button
            onClick={async () => {
              const newVal = !autoDownloadMedia;
              setAutoDownloadMedia(newVal);
              await syncColumn('auto_download_media', newVal);
              triggerNotification?.(newVal ? 'Auto-download enabled for attachments.' : 'Tap-to-download enabled for attachments.');
            }}
            className={`w-10 h-6 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${autoDownloadMedia ? activeSwitchBg : 'bg-zinc-800'}`}
          >
            <span className={`w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${autoDownloadMedia ? 'translate-x-4' : 'translate-x-0'}`} />
          </button>
        </div>

        {/* Audio File Autoplay */}
        <div className="flex items-start justify-between gap-4 pt-4 border-t border-zinc-900/60">
          <div className="space-y-1 font-sans">
            <span className="text-xs font-bold text-zinc-200">Audio File Auto-Play</span>
            <p className="text-[10px] text-zinc-500 leading-normal">
              Automatically play voice notes and audio demos when opening a thread.
            </p>
          </div>
          <button
            onClick={async () => {
              const newVal = !autoplayAudio;
              setAutoplayAudio(newVal);
              await syncColumn('autoplay_audio', newVal);
              triggerNotification?.(newVal ? 'Audio autoplay enabled.' : 'Audio autoplay disabled.');
            }}
            className={`w-10 h-6 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${autoplayAudio ? activeSwitchBg : 'bg-zinc-800'}`}
          >
            <span className={`w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${autoplayAudio ? 'translate-x-4' : 'translate-x-0'}`} />
          </button>
        </div>
      </Accordion>

      {/* 5. DEVICE PUSH NOTIFICATIONS */}
      <Accordion
        title="5. Device Push Notifications"
        subtitle="Manage push alerts for Industry Pro and Fan updates"
        icon={<Smartphone className={`w-4 h-4 ${isPromoterAccent ? 'text-amber-400' : 'text-rose-500'}`} />}
        badge={
          permissionStatus === 'granted'
            ? pushPrefs.enabled ? 'ENABLED' : 'MUTED'
            : permissionStatus === 'denied'
            ? 'BLOCKED'
            : 'SETUP'
        }
        isPromoterAccent={isPromoterAccent}
      >
        {/* Permission Request Header */}
        <div className="p-3 rounded-xl border border-zinc-800 bg-gradient-to-r from-zinc-950 via-zinc-900/40 to-zinc-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5 font-mono">
                <BellRing className={`w-3.5 h-3.5 ${isPromoterAccent ? 'text-amber-400' : 'text-rose-500'}`} /> Device Notifications
              </span>
              <span className={`text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border ${
                permissionStatus === 'granted'
                  ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-400'
                  : 'bg-amber-950/80 border-amber-500/40 text-amber-400'
              }`}>
                {permissionStatus === 'granted' ? 'GRANTED' : 'PROMPT NEEDED'}
              </span>
            </div>
            <p className="text-[10px] text-zinc-400 leading-normal">
              Sends native system banners, sound alerts, and vibration to your mobile or desktop device.
            </p>
          </div>

          {permissionStatus !== 'granted' ? (
            <button
              onClick={async () => {
                setIsRequestingPush(true);
                try {
                  const status = await pushManager.requestPermission({ id: userProfile?.id, email: userProfile?.email });
                  setPermissionStatus(status);
                  if (status === 'granted') {
                    triggerNotification?.('Device Push Notifications authorized.');
                  } else if (inIframe) {
                    triggerNotification?.('Open the app directly in a standalone browser tab to authorize push notifications.');
                  }
                } catch (err) {
                  if (inIframe) {
                    triggerNotification?.('Open the app directly in a standalone browser tab to authorize push notifications.');
                  }
                } finally {
                  setIsRequestingPush(false);
                }
              }}
              disabled={isRequestingPush}
              className={`px-3 py-1.5 rounded-lg font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-md shrink-0 cursor-pointer disabled:opacity-60 ${
                isPromoterAccent
                  ? 'bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-[#090a0f]'
                  : 'bg-gradient-to-r from-emerald-500 to-violet-600 hover:from-emerald-400 hover:to-violet-500 text-white'
              }`}
            >
              <Zap className="w-3 h-3 fill-current" />
              {isRequestingPush ? 'Authorizing...' : 'Allow Device Notifications'}
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  const updated = await pushManager.updatePreferences({ enabled: !pushPrefs.enabled }, userProfile?.id);
                  setPushPrefs(updated);
                  triggerNotification?.(updated.enabled ? 'Push notifications enabled.' : 'Push notifications muted.');
                }}
                className={`w-10 h-6 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${
                  pushPrefs.enabled ? (isPromoterAccent ? 'bg-amber-500' : 'bg-rose-600') : 'bg-zinc-800'
                }`}
              >
                <span className={`w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${pushPrefs.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
              </button>
            </div>
          )}
        </div>

        {/* Floating Chat Bubbles (Android 11+) Status Card & Controls */}
        <div className="p-3 rounded-xl border border-zinc-800/90 bg-[#090a0f] space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center flex-wrap gap-2">
                <span className="text-xs font-bold text-white flex items-center gap-1.5 font-mono">
                  <MessageCircle className={`w-3.5 h-3.5 ${isPromoterAccent ? 'text-amber-400' : 'text-emerald-400'}`} />
                  Floating Chat Bubbles (Android)
                </span>
                {bubbleStatus.isNativeAndroid ? (
                  bubbleStatus.supported ? (
                    bubbleStatus.notificationsEnabled &&
                    bubbleStatus.bubblesAllowed &&
                    bubbleStatus.channelCanBubble &&
                    bubbleStatus.userEnabledPref ? (
                      <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border bg-emerald-950/80 border-emerald-500/40 text-emerald-400">
                        ACTIVE{bubbleStatus.bubblePreference === 'selected' ? ' • SELECTED' : ''}
                      </span>
                    ) : !bubbleStatus.userEnabledPref ? (
                      <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border bg-zinc-900 border-zinc-700 text-zinc-400">
                        PAUSED
                      </span>
                    ) : (
                      <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border bg-amber-950/80 border-amber-500/40 text-amber-400">
                        ENABLE IN ANDROID
                      </span>
                    )
                  ) : (
                    <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border bg-zinc-900 border-zinc-700 text-zinc-400">
                      ANDROID 11+ REQUIRED
                    </span>
                  )
                ) : (
                  <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border bg-zinc-900 border-zinc-800 text-zinc-400">
                    ANDROID APP ONLY
                  </span>
                )}
              </div>
              <p className="text-[10px] text-zinc-400 leading-normal">
                {bubbleStatus.isNativeAndroid
                  ? bubbleStatus.supported
                    ? bubbleStatus.bubblesAllowed && bubbleStatus.channelCanBubble
                      ? 'Incoming DMs pop into native floating bubbles over other apps with inline Direct Reply and full workspace routing.'
                      : 'Allow Bubbles for Nexus Core in Android notification settings so DMs can float over other apps.'
                    : 'Your device runs an older Android release. Incoming DMs still arrive as standard high-priority alerts.'
                  : 'Native floating bubbles over other apps are supported in the Nexus Core Android app (Android 11+). In-app chat heads remain active here.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                const nextEnabled = !bubbleStatus.userEnabledPref;
                setNativeBubblesEnabled(nextEnabled);
                const refreshed = getNativeBubbleStatus();
                setBubbleStatus(refreshed);
                if (nextEnabled && refreshed.isNativeAndroid && refreshed.supported && (!refreshed.bubblesAllowed || !refreshed.channelCanBubble)) {
                  openAndroidBubbleSettings();
                  triggerNotification?.('Enable "All conversations can bubble" in Android Settings.');
                } else {
                  triggerNotification?.(
                    nextEnabled
                      ? 'Android Floating Chat Bubbles enabled.'
                      : 'Android Floating Chat Bubbles paused.'
                  );
                }
              }}
              aria-label="Toggle Android Floating Chat Bubbles"
              className={`w-10 h-6 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${
                bubbleStatus.userEnabledPref
                  ? isPromoterAccent
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
                  : 'bg-zinc-800'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${
                  bubbleStatus.userEnabledPref ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-zinc-900/80">
            {bubbleStatus.isNativeAndroid && bubbleStatus.supported && (!bubbleStatus.bubblesAllowed || !bubbleStatus.channelCanBubble || !bubbleStatus.notificationsEnabled) && (
              <button
                type="button"
                onClick={() => {
                  const opened = openAndroidBubbleSettings();
                  if (!opened) {
                    triggerNotification?.('Open Android Settings -> Apps -> Nexus Core -> Notifications -> Bubbles.');
                  }
                }}
                className={`px-2.5 py-1.5 rounded-lg font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
                  isPromoterAccent
                    ? 'bg-amber-500 hover:bg-amber-400 text-[#090a0f]'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-[#090a0f]'
                }`}
              >
                <ExternalLink className="w-3 h-3" />
                Open Bubble Settings
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (!bubbleStatus.isNativeAndroid) {
                  triggerNotification?.('Test Bubble is available in the Nexus Core Android app (Android 11+).');
                  return;
                }
                if (!bubbleStatus.supported) {
                  triggerNotification?.('Android 11 (API 30+) is required for native Conversation Bubbles.');
                  return;
                }
                if (!bubbleStatus.notificationsEnabled || !bubbleStatus.bubblesAllowed || !bubbleStatus.channelCanBubble) {
                  openAndroidBubbleSettings();
                  triggerNotification?.('Allow Bubbles in Android Settings first, then tap Test Bubble again.');
                  return;
                }
                const posted = triggerNativeTestBubble({
                  senderName: isPromoterAccent ? 'Promoter Dispatch' : 'Nexus Dispatch',
                  message: 'Floating chat bubble verified! Tap to reply inline or expand into Inbox.',
                  workspaceType: isPromoterAccent ? 'promoter' : 'personal',
                });
                triggerNotification?.(
                  posted
                    ? 'Test bubble dispatched to Android system tray.'
                    : 'Unable to post test bubble. Verify notification permissions.'
                );
              }}
              className={`px-2.5 py-1.5 rounded-lg border font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
                isPromoterAccent
                  ? 'bg-amber-950/30 border-amber-500/40 text-amber-300 hover:bg-amber-950/60'
                  : 'bg-zinc-900 border-zinc-700 text-emerald-400 hover:bg-zinc-800'
              }`}
            >
              <Zap className="w-3 h-3" />
              Test Bubble
            </button>

            {bubbleStatus.isNativeAndroid && bubbleStatus.supported && bubbleStatus.bubblesAllowed && bubbleStatus.channelCanBubble && (
              <button
                type="button"
                onClick={() => openAndroidBubbleSettings()}
                className="px-2 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 font-mono text-[10px] uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                OS Settings
              </button>
            )}
          </div>
        </div>

        {/* Tab Navigator */}
        <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-900 mt-2">
          <button
            onClick={() => setPushWorkspaceTab('industry_pro')}
            className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              pushWorkspaceTab === 'industry_pro'
                ? isPromoterAccent
                  ? 'bg-amber-950/60 border border-amber-500/45 text-amber-300 shadow-sm'
                  : 'bg-purple-950/80 border border-purple-600/50 text-purple-300 shadow-sm'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span>💼</span> Industry Pro Triggers
          </button>
          <button
            onClick={() => setPushWorkspaceTab('fan_only')}
            className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              pushWorkspaceTab === 'fan_only'
                ? isPromoterAccent
                  ? 'bg-amber-950/60 border border-amber-500/45 text-amber-300 shadow-sm'
                  : 'bg-cyan-950/80 border border-cyan-600/50 text-cyan-300 shadow-sm'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span>🤘</span> Fan Triggers
          </button>
          <button
            onClick={() => setPushWorkspaceTab('device')}
            className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              pushWorkspaceTab === 'device'
                ? 'bg-zinc-800 border border-zinc-700 text-white shadow-sm'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span>⚙️</span> Device & Audio
          </button>
        </div>

        {/* TAB 1: INDUSTRY PRO TRIGGERS */}
        {pushWorkspaceTab === 'industry_pro' && (
          <div className="space-y-2.5 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider">
                Industry Pro Event Channels
              </span>
              <span
                className={`text-[9px] font-mono px-2 py-0.5 rounded border ${
                  isPromoterAccent
                    ? 'text-amber-300 bg-amber-950/40 border-amber-500/35'
                    : 'text-purple-400 bg-purple-950/40 border-purple-800/30'
                }`}
              >
                PRIORITY ALERTS
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {INDUSTRY_PRO_PUSH_CATEGORIES.map((cat, idx) => {
                const isEnabled = pushPrefs.categories[cat.id] !== false;
                return (
                  <div
                    key={`${cat.id}-${idx}`}
                    className="p-3 rounded-xl border border-zinc-900 hover:border-zinc-800 bg-zinc-950/50 flex items-start justify-between gap-3 transition-colors"
                  >
                    <div className="space-y-1 min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm">{cat.icon}</span>
                        <span className="text-xs font-bold text-zinc-200 font-mono">{cat.label}</span>
                        <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded ${
                          cat.priority === 'P0' ? 'bg-red-950/80 text-red-400 border border-red-800/40' : 'bg-zinc-900 text-zinc-400'
                        }`}>
                          {cat.priority}
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-500 leading-normal font-sans">{cat.description}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          pushManager.simulatePush(cat.id as any);
                        }}
                        className={`rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9px] font-mono font-bold px-2 py-1 cursor-pointer transition-colors ${
                          isPromoterAccent ? 'text-amber-400' : 'text-purple-400'
                        }`}
                        title={`Send test push for ${cat.label}`}
                      >
                        TEST
                      </button>
                      <button
                        onClick={async () => {
                          const updatedCats = { ...pushPrefs.categories, [cat.id]: !isEnabled };
                          const updated = await pushManager.updatePreferences({ categories: updatedCats }, userProfile?.id);
                          setPushPrefs(updated);
                        }}
                        className={`w-9 h-5 rounded-full transition-colors flex items-center p-0.5 cursor-pointer ${isEnabled ? activeSwitchBg : 'bg-zinc-800'}`}
                      >
                        <span className={`w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${isEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: FAN TRIGGERS */}
        {pushWorkspaceTab === 'fan_only' && (
          <div className="space-y-2.5 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider">
                Fan Event Channels
              </span>
              <span
                className={`text-[9px] font-mono px-2 py-0.5 rounded border ${
                  isPromoterAccent
                    ? 'text-amber-300 bg-amber-950/40 border-amber-500/35'
                    : 'text-cyan-400 bg-cyan-950/40 border-cyan-800/30'
                }`}
              >
                LIVE ACCESS
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {FAN_PUSH_CATEGORIES.map((cat, idx) => {
                const isEnabled = pushPrefs.categories[cat.id] !== false;
                return (
                  <div
                    key={`${cat.id}-${idx}`}
                    className="p-3 rounded-xl border border-zinc-900 hover:border-zinc-800 bg-zinc-950/50 flex items-start justify-between gap-3 transition-colors"
                  >
                    <div className="space-y-1 min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm">{cat.icon}</span>
                        <span className="text-xs font-bold text-zinc-200 font-mono">{cat.label}</span>
                        <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded ${
                          cat.priority === 'P0' ? 'bg-red-950/80 text-red-400 border border-red-800/40' : 'bg-zinc-900 text-zinc-400'
                        }`}>
                          {cat.priority}
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-500 leading-normal font-sans">{cat.description}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          pushManager.simulatePush(cat.id as any);
                        }}
                        className={`rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9px] font-mono font-bold px-2 py-1 cursor-pointer transition-colors ${
                          isPromoterAccent ? 'text-amber-400' : 'text-cyan-400'
                        }`}
                        title={`Send test push for ${cat.label}`}
                      >
                        TEST
                      </button>
                      <button
                        onClick={async () => {
                          const updatedCats = { ...pushPrefs.categories, [cat.id]: !isEnabled };
                          const updated = await pushManager.updatePreferences({ categories: updatedCats }, userProfile?.id);
                          setPushPrefs(updated);
                        }}
                        className={`w-9 h-5 rounded-full transition-colors flex items-center p-0.5 cursor-pointer ${
                          isEnabled ? (isPromoterAccent ? 'bg-amber-500' : 'bg-cyan-600') : 'bg-zinc-800'
                        }`}
                      >
                        <span className={`w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${isEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: DEVICE & AUDIO CONTROLS */}
        {pushWorkspaceTab === 'device' && (
          <div className="space-y-3 pt-2">
            {/* Sound Effects for Push */}
            <div className="p-3 rounded-xl border border-zinc-900 bg-zinc-950/50 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-zinc-200 font-mono flex items-center gap-2">
                  <Volume2 className={`w-3.5 h-3.5 ${isPromoterAccent ? 'text-amber-400' : 'text-purple-400'}`} /> Push Alert Chimes
                </span>
                <p className="text-[10px] text-zinc-500 leading-normal">
                  Play audio chimes based on notification priority level.
                </p>
              </div>
              <button
                onClick={async () => {
                  const updated = await pushManager.updatePreferences({ soundEnabled: !pushPrefs.soundEnabled }, userProfile?.id);
                  setPushPrefs(updated);
                  triggerNotification?.(updated.soundEnabled ? 'Push audio chimes enabled.' : 'Push audio chimes muted.');
                }}
                className={`w-9 h-5 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${pushPrefs.soundEnabled ? activeSwitchBg : 'bg-zinc-800'}`}
              >
                <span className={`w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${pushPrefs.soundEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
              </button>
            </div>

            {/* Device Vibration Patterns */}
            <div className="p-3 rounded-xl border border-zinc-900 bg-zinc-950/50 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-zinc-200 font-mono flex items-center gap-2">
                  <Smartphone className={`w-3.5 h-3.5 ${isPromoterAccent ? 'text-amber-400' : 'text-cyan-400'}`} /> Haptic Vibration Feedback
                </span>
                <p className="text-[10px] text-zinc-500 leading-normal">
                  Trigger vibration alerts on supported mobile devices and tablets.
                </p>
              </div>
              <button
                onClick={async () => {
                  const updated = await pushManager.updatePreferences({ vibrationEnabled: !pushPrefs.vibrationEnabled }, userProfile?.id);
                  setPushPrefs(updated);
                  triggerNotification?.(updated.vibrationEnabled ? 'Device vibration enabled.' : 'Vibration muted.');
                }}
                className={`w-9 h-5 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${
                  pushPrefs.vibrationEnabled ? (isPromoterAccent ? 'bg-amber-500' : 'bg-cyan-600') : 'bg-zinc-800'
                }`}
              >
                <span className={`w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${pushPrefs.vibrationEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
              </button>
            </div>

            {/* Quiet Hours */}
            <div className="p-3 rounded-xl border border-zinc-900 bg-zinc-950/50 space-y-2">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-zinc-200 font-mono flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-amber-400" /> Quiet Hours Suppressor
                  </span>
                  <p className="text-[10px] text-zinc-500 leading-normal">
                    Suppress non-critical P1 alerts during rest hours. P0 critical logistics still pass through.
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const updated = await pushManager.updatePreferences({ quietHoursEnabled: !pushPrefs.quietHoursEnabled }, userProfile?.id);
                    setPushPrefs(updated);
                    triggerNotification?.(updated.quietHoursEnabled ? '🌙 Quiet hours activated.' : '☀️ Quiet hours disabled.');
                  }}
                  className={`w-9 h-5 rounded-full transition-colors flex items-center p-0.5 cursor-pointer shrink-0 ${pushPrefs.quietHoursEnabled ? 'bg-amber-600' : 'bg-zinc-800'}`}
                >
                  <span className={`w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${pushPrefs.quietHoursEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
                </button>
              </div>

              {pushPrefs.quietHoursEnabled && (
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-900">
                  <div className="space-y-1">
                    <label className="text-[9px] font-mono text-zinc-400 uppercase">Start Time</label>
                    <input
                      type="time"
                      value={pushPrefs.quietHoursStart}
                      onChange={async (e) => {
                        const updated = await pushManager.updatePreferences({ quietHoursStart: e.target.value }, userProfile?.id);
                        setPushPrefs(updated);
                      }}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-mono text-zinc-400 uppercase">End Time</label>
                    <input
                      type="time"
                      value={pushPrefs.quietHoursEnd}
                      onChange={async (e) => {
                        const updated = await pushManager.updatePreferences({ quietHoursEnd: e.target.value }, userProfile?.id);
                        setPushPrefs(updated);
                      }}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-xs font-mono text-white"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Accordion>

      {/* DETACHED SUB-DRAWERS (AnimatePresence slide-over) */}
      <AnimatePresence>
        {activeDrawer && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10075] bg-black/85 backdrop-blur-md flex justify-end"
            onClick={() => setActiveDrawer(null)}
          >
            {/* Drawer Body */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 24, stiffness: 220 }}
              className="w-full max-w-md h-full bg-[#090a0f] border-l border-zinc-800 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl flex flex-col justify-between"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col h-full overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between pb-4 border-b border-zinc-900 mb-4">
                  <div className="flex items-center gap-2">
                    {activeDrawer === 'blocked' && (
                      <UserX className={`w-5 h-5 ${isPromoterAccent ? 'text-amber-400' : 'text-purple-400'}`} />
                    )}
                    {activeDrawer === 'restricted' && <ShieldAlert className="w-5 h-5 text-amber-500" />}
                    {activeDrawer === 'hidden' && (
                      <Archive className={`w-5 h-5 ${isPromoterAccent ? 'text-amber-400' : 'text-cyan-400'}`} />
                    )}

                    <h3 className="text-xs font-black uppercase tracking-wider text-white font-mono">
                      {activeDrawer === 'blocked' && 'Blocked Accounts'}
                      {activeDrawer === 'restricted' && 'Restricted Accounts'}
                      {activeDrawer === 'hidden' && 'Hidden Conversations'}
                    </h3>
                  </div>
                  <button
                    onClick={() => setActiveDrawer(null)}
                    className="p-1.5 rounded-full hover:bg-zinc-900 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Search Bar for Block/Restrict */}
                {activeDrawer !== 'hidden' && (
                  <div className="mb-4 relative">
                    <span className="absolute left-3 top-2.5 text-zinc-500">
                      <Search className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      placeholder="Search profiles to add..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className={`w-full bg-zinc-950/80 border border-zinc-900 rounded-lg pl-9 pr-8 py-2 text-xs text-white placeholder:text-zinc-600 focus:outline-none transition-colors font-sans ${
                        isPromoterAccent ? 'focus:border-amber-500/60' : 'focus:border-purple-800'
                      }`}
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3 top-2.5 text-zinc-500 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Profile Search Results Grid */}
                {activeDrawer !== 'hidden' && searchQuery.trim() !== '' && (
                  <div className="mb-4 bg-zinc-950 border border-zinc-900 rounded-xl p-3 max-h-48 overflow-y-auto space-y-2 no-scrollbar">
                    <span
                      className={`text-[9px] font-mono font-black uppercase tracking-widest block mb-1 ${
                        isPromoterAccent ? 'text-amber-400' : 'text-purple-400'
                      }`}
                    >
                      Search Results
                    </span>

                    {searching ? (
                      <div className="flex items-center gap-2 text-[10px] text-zinc-500 font-mono py-2">
                        <Loader2
                          className={`w-3.5 h-3.5 animate-spin ${
                            isPromoterAccent ? 'text-amber-400' : 'text-purple-400'
                          }`}
                        />
                        Searching profiles...
                      </div>
                    ) : searchResults.length === 0 ? (
                      <div className="text-[10px] text-zinc-600 italic font-sans py-2">
                        No profiles matching &ldquo;{searchQuery}&rdquo; found.
                      </div>
                    ) : (
                      searchResults.map((p, pIdx) => {
                        const isAlreadyBlocked = (blockedProfiles || []).some((b) => b.id === p.id);
                        const isAlreadyRestricted = (restrictedProfiles || []).some((r) => r.id === p.id);
                        const displayName = p.name || 'Member';

                        return (
                          <div key={`${p.id}-${pIdx}`} className="flex items-center justify-between p-2 rounded-lg bg-zinc-900/40 hover:bg-zinc-900/80 transition-colors border border-transparent hover:border-zinc-800">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-6 h-6 rounded-full bg-zinc-800 border border-zinc-700 overflow-hidden flex items-center justify-center text-[9px] font-bold text-zinc-300 shrink-0">
                                {p.avatar ? (
                                  <img src={p.avatar} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                                ) : (
                                  displayName.slice(0, 2).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0">
                                <span className="text-xs font-bold text-zinc-200 truncate block">{displayName}</span>
                                {p.role_badge && (
                                  <span
                                    className={`text-[8px] font-mono font-bold uppercase tracking-widest block ${
                                      isPromoterAccent ? 'text-amber-400' : 'text-purple-400'
                                    }`}
                                  >
                                    {p.role_badge}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div>
                              {activeDrawer === 'blocked' ? (
                                <button
                                  disabled={isAlreadyBlocked}
                                  onClick={() => {
                                    handleBlockUser(p.id, displayName);
                                    setSearchQuery('');
                                  }}
                                  className={`text-[9px] font-mono font-bold px-2 py-1 rounded transition-colors ${
                                    isAlreadyBlocked
                                      ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                                      : isPromoterAccent
                                        ? 'bg-amber-500 text-[#090a0f] hover:bg-amber-400 cursor-pointer'
                                        : 'bg-purple-600 text-white hover:bg-purple-500 cursor-pointer'
                                  }`}
                                >
                                  {isAlreadyBlocked ? 'BLOCKED' : 'BLOCK'}
                                </button>
                              ) : (
                                <button
                                  disabled={isAlreadyRestricted}
                                  onClick={() => {
                                    handleRestrictUser(p.id, displayName);
                                    setSearchQuery('');
                                  }}
                                  className={`text-[9px] font-mono font-bold px-2 py-1 rounded transition-colors ${
                                    isAlreadyRestricted
                                      ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                                      : 'bg-amber-600 text-white hover:bg-amber-500 cursor-pointer'
                                  }`}
                                >
                                  {isAlreadyRestricted ? 'RESTRICTED' : 'RESTRICT'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Active Records List */}
                <div className="flex-1 overflow-y-auto no-scrollbar space-y-2">
                  <span className="text-[9px] font-mono font-black text-zinc-500 uppercase tracking-widest block mb-2">
                    {activeDrawer === 'hidden' ? 'Hidden Threads' : `Active ${activeDrawer} Accounts`}
                  </span>

                  {/* 1. Blocked Items list */}
                  {activeDrawer === 'blocked' && (
                    blockedProfiles.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-12 text-center bg-zinc-950/40 rounded-xl border border-dashed border-zinc-900">
                        <UserX className="w-8 h-8 text-zinc-700 mb-2" />
                        <p className="text-[11px] text-zinc-500 font-sans">No blocked accounts on record.</p>
                      </div>
                    ) : (
                      blockedProfiles.map((p, pIdx) => (
                        <div key={`${p.id}-${pIdx}`} className="flex items-center justify-between bg-zinc-950/60 p-3 rounded-xl border border-zinc-900 hover:border-zinc-800 transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 overflow-hidden flex items-center justify-center text-[10px] font-bold text-zinc-300 shrink-0">
                              {p.avatar ? (
                                <img src={p.avatar} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                              ) : (
                                (p.name || 'U').slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-zinc-200 truncate block">{p.name}</span>
                              <span className="text-[9px] font-mono text-zinc-500 uppercase">Blocked</span>
                            </div>
                          </div>
                          <button
                            onClick={() => handleUnblockUser(p.id, p.name)}
                            className={`text-[9px] font-mono hover:text-white font-bold px-2.5 py-1 rounded border transition-all cursor-pointer ${
                              isPromoterAccent
                                ? 'text-amber-400 bg-amber-500/10 hover:bg-amber-600/30 border-amber-500/20'
                                : 'text-purple-400 bg-purple-500/10 hover:bg-purple-600/30 border-purple-500/15'
                            }`}
                          >
                            UNBLOCK
                          </button>
                        </div>
                      ))
                    )
                  )}

                  {/* 2. Restricted Items list */}
                  {activeDrawer === 'restricted' && (
                    restrictedProfiles.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-12 text-center bg-zinc-950/40 rounded-xl border border-dashed border-zinc-900">
                        <ShieldAlert className="w-8 h-8 text-zinc-700 mb-2" />
                        <p className="text-[11px] text-zinc-500 font-sans">No restricted accounts on record.</p>
                      </div>
                    ) : (
                      restrictedProfiles.map((p, pIdx) => (
                        <div key={`${p.id}-${pIdx}`} className="flex items-center justify-between bg-zinc-950/60 p-3 rounded-xl border border-zinc-900 hover:border-zinc-800 transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 overflow-hidden flex items-center justify-center text-[10px] font-bold text-zinc-300 shrink-0">
                              {p.avatar ? (
                                <img src={p.avatar} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                              ) : (
                                (p.name || 'U').slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-zinc-200 truncate block">{p.name}</span>
                              <span className="text-[9px] font-mono text-zinc-500 uppercase">Restricted</span>
                            </div>
                          </div>
                          <button
                            onClick={() => handleUnrestrictUser(p.id, p.name)}
                            className="text-[9px] font-mono text-amber-500 hover:text-white font-bold px-2.5 py-1 rounded bg-amber-500/10 hover:bg-amber-600/30 border border-amber-500/15 transition-all cursor-pointer"
                          >
                            RESTORE
                          </button>
                        </div>
                      ))
                    )
                  )}

                  {/* 3. Hidden Conversations list */}
                  {activeDrawer === 'hidden' && (
                    hiddenConversations.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-12 text-center bg-zinc-950/40 rounded-xl border border-dashed border-zinc-900">
                        <Archive className="w-8 h-8 text-zinc-700 mb-2" />
                        <p className="text-[11px] text-zinc-500 font-sans">No hidden conversation threads found.</p>
                      </div>
                    ) : (
                      hiddenConversations.map((c, cIdx) => (
                        <div key={`${c.id}-${cIdx}`} className="flex items-center justify-between bg-zinc-950/60 p-3 rounded-xl border border-zinc-900 hover:border-zinc-800 transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 overflow-hidden flex items-center justify-center text-[10px] font-bold text-zinc-300 shrink-0">
                              {c.avatar ? (
                                <img src={c.avatar} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                              ) : (
                                (c.name || 'C').slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-zinc-200 truncate block">{c.name}</span>
                              <span className="text-[9px] font-mono text-zinc-500 uppercase">Hidden thread</span>
                            </div>
                          </div>
                          <button
                            onClick={() => handleUnhideConversation(c.id, c.name)}
                            className={`text-[9px] font-mono hover:text-white font-bold px-2.5 py-1 rounded border transition-all cursor-pointer ${
                              isPromoterAccent
                                ? 'text-amber-400 bg-amber-500/10 hover:bg-amber-600/30 border-amber-500/20'
                                : 'text-cyan-400 bg-cyan-500/10 hover:bg-cyan-600/30 border-cyan-500/15'
                            }`}
                          >
                            UNHIDE
                          </button>
                        </div>
                      ))
                    )
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
};
