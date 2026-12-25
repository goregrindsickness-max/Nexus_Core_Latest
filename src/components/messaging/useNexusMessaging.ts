import { useState, useRef, useEffect, useCallback } from 'react';
import { getSupabase, normalizeLoadedProfile } from '../../supabase';
import { extractUUID } from '../../utils/socialFeedUtils';
import { getValidUserId, sendDirectMessage, openFloatingChat, useChatStore } from '../../store/useChatStore';
import { markChatAsRead } from '../../lib/chat';
import { useChats } from '../../hooks/useChats';
import { presenceManager } from '../../lib/presence';
import { pushManager } from '../../lib/pushNotifications';
import { fetchCachedProfilesDirectory, fetchCachedUserFollows, fetchCachedUserNexusChats } from '../../lib/supabaseQueryCache';
import { InboxWorkspaceType } from '../../utils/groupMessagingUtils';

export type MessageType = {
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
  status?: 'sent' | 'delivered' | 'read';
};

export type ChatType = {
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
  };
};

interface UseNexusMessagingOptions {
  userProfile: any;
  setAllProfiles?: React.Dispatch<React.SetStateAction<any[]>>;
  setAllFollows?: React.Dispatch<React.SetStateAction<any[]>>;
}

export function useNexusMessaging({ userProfile, setAllProfiles, setAllFollows }: UseNexusMessagingOptions) {
  const { totalUnreadCount: hookUnreadCount, refetch: refetchChats } = useChats();

  const [chats, setChats] = useState<ChatType[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const selectedChatIdRef = useRef<string | null>(selectedChatId);
  selectedChatIdRef.current = selectedChatId;
  const [chatSearch, setChatSearch] = useState('');
  const [typedMessage, setTypedMessage] = useState('');
  const [replyingToMessage, setReplyingToMessage] = useState<MessageType | null>(null);
  const [showConversationSettings, setShowConversationSettings] = useState(false);
  const [showInboxSettings, setShowInboxSettings] = useState(false);
  const [globalReadReceipts, setGlobalReadReceipts] = useState(true);
  const [globalActiveStatus, setGlobalActiveStatus] = useState(true);
  const [whoCanReachMe, setWhoCanReachMe] = useState<'everyone' | 'artists_bands' | 'mutuals'>('everyone');
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [activeReactionMessageId, setActiveReactionMessageId] = useState<string | null>(null);

  const isIncomingChatSync = useRef(false);
  const sendingRef = useRef(false);

  // Chat sync/read window events are handled directly inside useChats() with debouncing

  const getRecipientEmail = useCallback(async (chat: ChatType) => {
    if (chat.id && chat.id.includes('@')) {
      return chat.id;
    }
    const supabaseClient = getSupabase();
    if (!supabaseClient) return null;
    try {
      const profiles = await fetchCachedProfilesDirectory(supabaseClient);
      if (profiles) {
        const chatNameLower = chat.name.toLowerCase().trim();
        const chatIdLower = chat.id.toLowerCase().trim();
        const found = profiles.find((p: any) => {
          const pName = (p?.name || p?.full_name || p?.email || '').toLowerCase().trim();
          const pHandle = (p.console_handle || '').toLowerCase().trim();
          const pLabel = (p.label_company_name || '').toLowerCase().trim();
          const pBand = (p.bandName || '').toLowerCase().trim();
          const pCreative = (p.creative_name || p.creative_metadata?.business_name || '').toLowerCase().trim();
          const pPromoter = (p.promoter_name || p.promoter_metadata?.brand_name || '').toLowerCase().trim();
          const pEmail = (p.email || '').toLowerCase().trim();
          const pId = (p.id || '').toLowerCase().trim();
          return pName === chatNameLower || 
                 pHandle === chatNameLower || 
                 pHandle === chatIdLower ||
                 pLabel === chatNameLower || 
                 pBand === chatNameLower || 
                 pCreative === chatNameLower || 
                 pPromoter === chatNameLower ||
                 pEmail === chatNameLower ||
                 pId === chatIdLower ||
                 pEmail === chatIdLower;
        });
        if (found && found.email) {
          return found.email;
        }
      }
    } catch (e) {
      console.warn("Failed to lookup recipient email:", e);
    }
    return `${chat.name.toLowerCase().replace(/[^a-z0-9]/g, '')}@nexus.network`;
  }, []);

  const loadChatsFromSupabase = useCallback(async () => {
    const supabaseClient = getSupabase();
    if (!supabaseClient || !userProfile?.id || !userProfile?.email) return;

    try {
      const emailKey = userProfile.email.toLowerCase().trim();

      // 1. Fetch all profiles safely via cached directory (persisted in sessionStorage)
      let profiles: any[] = [];
      try {
        profiles = await fetchCachedProfilesDirectory(supabaseClient);
      } catch (err: any) {
        console.warn('Notice fetching profiles in useNexusMessaging:', err?.message || err);
      }

      if (setAllProfiles) {
        const normalizedProfiles = (profiles || []).map((p: any) => normalizeLoadedProfile(p));
        setAllProfiles(normalizedProfiles);
      }

      let myUuid = extractUUID(userProfile.id) || userProfile.id;
      const isValidUUIDFollow = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
      let authUid = '';
      if (!myUuid || !isValidUUIDFollow(String(myUuid))) {
        try {
          const { data: { session } } = await supabaseClient.auth.getSession();
          if (session?.user?.id) authUid = session.user.id;
        } catch (e) {}
      }

      const myIds = Array.from(new Set([
        userProfile.id,
        userProfile.email,
        emailKey,
        myUuid,
        authUid
      ].filter(Boolean)));

      const validFollowerUuids = myIds.filter(id => typeof id === 'string' && isValidUUIDFollow(id));

      if (setAllFollows) {
        if (validFollowerUuids.length > 0) {
          const followsData = await fetchCachedUserFollows(supabaseClient, validFollowerUuids);
          setAllFollows(followsData.map((f: any) => ({
            follower_id: f.follower_id,
            followed_id: f.followed_id,
            fan_profile_id: f.follower_id,
            artist_id: f.followed_id
          })));
        } else {
          setAllFollows([]);
        }
      }

      // 2. Fetch all relational messages involving current user via shared cache
      let messages: any[] = [];
      try {
        if (validFollowerUuids.length > 0) {
          const rawRemoteMsgs = await fetchCachedUserNexusChats(supabaseClient, validFollowerUuids, { limit: 50 });
          if (Array.isArray(rawRemoteMsgs)) {
            messages = rawRemoteMsgs.slice().reverse();
          }
        }
      } catch (err) {
        console.warn("Exception fetching nexus_chats in useNexusMessaging:", err);
      }

      const threadsMap = new Map<string, ChatType>();

      messages?.forEach((msg: any) => {
        const receiverId = msg.receiver_id || msg.recipient_id;
        if (!msg.sender_id || !receiverId) return;
        const rawBody = String(msg.message || msg.content || '');
        if (rawBody.includes('"reactionUpdate"')) return;

        const isMeSender = (myIds || []).some(id => String(id).toLowerCase() === String(msg.sender_id).toLowerCase());
        const otherUserId = isMeSender ? receiverId : msg.sender_id;

        const otherProfile = profiles?.find((p: any) =>
          p.id === otherUserId ||
          p.email?.toLowerCase().trim() === String(otherUserId).toLowerCase().trim() ||
          (p?.name || p?.full_name || '').toLowerCase().trim() === String(otherUserId).toLowerCase().trim() ||
          p.username?.toLowerCase().trim() === String(otherUserId).toLowerCase().trim() ||
          p.console_handle?.toLowerCase().trim() === String(otherUserId).toLowerCase().trim()
        );

        const otherEmail = otherProfile?.email ? otherProfile.email.toLowerCase().trim() : String(otherUserId).toLowerCase().trim();

        if (!threadsMap.has(otherEmail)) {
          const roleStr = otherProfile?.account_type || 'User';

          let resolvedAvatar = otherProfile?.avatar_url;
          if (roleStr.toLowerCase().includes('label') && otherProfile?.label_avatar) resolvedAvatar = otherProfile.label_avatar;
          else if (roleStr.toLowerCase().includes('creative') && otherProfile?.creative_avatar) resolvedAvatar = otherProfile.creative_avatar;
          else if (roleStr.toLowerCase().includes('promoter') && otherProfile?.promoter_logo) resolvedAvatar = otherProfile.promoter_logo;

          threadsMap.set(otherEmail, {
            id: otherEmail,
            name: otherProfile?.full_name || otherProfile?.console_handle || otherProfile?.name || otherEmail,
            avatar: resolvedAvatar || '',
            role: roleStr,
            roleBadge: roleStr.toUpperCase().split(' / ')[0],
            roleColor: 'text-purple-400 bg-purple-950/30 border-purple-900/30',
            online: presenceManager.isOnline(otherProfile || otherEmail),
            unread: 0,
            messages: []
          });
        }

        const thread = threadsMap.get(otherEmail)!;

        const formattedMsg: MessageType & { rawTime: number } = {
          id: msg.id,
          sender: isMeSender ? 'user' : 'them',
          text: msg.message || msg.content || '',
          time: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          rawTime: new Date(msg.created_at).getTime()
        };

        if (
          !(thread?.messages || []).some(
            (m: any) =>
              m.id === msg.id ||
              (m.text === formattedMsg.text &&
                m.sender === formattedMsg.sender &&
                Math.abs((m.rawTime || 0) - formattedMsg.rawTime) < 5000)
          )
        ) {
          thread.messages.push(formattedMsg);
        }

        if ((msg.is_read === false || msg.is_read === null || msg.is_read === undefined) && !isMeSender) {
          thread.unread += 1;
        }
      });

      const remoteChats = Array.from(threadsMap.values());

      // Merge any unsynced local-only threads/messages without clobbering remote unread counts
      try {
        const localSaved = localStorage.getItem(`nexus_chats_${emailKey}`);
        if (localSaved) {
          const localChats = JSON.parse(localSaved);
          if (Array.isArray(localChats)) {
            localChats.forEach((lc: any) => {
              if (!Array.isArray(lc?.messages) || lc.messages.length === 0) return;
              const rc = remoteChats.find((c: any) =>
                c.id === lc.id ||
                c.id === lc.contactId ||
                (lc.email && c.id.toLowerCase() === String(lc.email).toLowerCase()) ||
                (lc.contactId && c.id.toLowerCase() === String(lc.contactId).toLowerCase()) ||
                (c.name && lc.name && c.name.toLowerCase() === lc.name.toLowerCase()) ||
                (c.name && lc.profileName && c.name.toLowerCase() === lc.profileName.toLowerCase())
              );
              if (rc) {
                lc.messages.forEach((lm: any) => {
                  if (
                    !(rc?.messages || []).some(
                      (rm: any) =>
                        rm.id === lm.id ||
                        (rm.text === lm.text &&
                          rm.sender === lm.sender &&
                          Math.abs((rm.rawTime || 0) - (lm.rawTime || 0)) < 5000)
                    )
                  ) {
                    rc.messages.push(lm);
                  }
                });
              } else {
                remoteChats.push(lc);
              }
            });
          }
        }
      } catch (e) {}

      // Force currently open thread to be read
      const activeSelectedId = selectedChatIdRef.current;
      remoteChats.forEach(rc => {
        if (activeSelectedId && (rc.id === activeSelectedId || rc.id.toLowerCase() === activeSelectedId.toLowerCase())) {
          rc.unread = 0;
        }
      });

      // Sort by latest message timestamp
      const sortedRemoteChats = remoteChats.sort((a, b) => {
        const aHasMsgs = a.messages && a.messages.length > 0;
        const bHasMsgs = b.messages && b.messages.length > 0;
        if (aHasMsgs && !bHasMsgs) return -1;
        if (!aHasMsgs && bHasMsgs) return 1;
        if (aHasMsgs && bHasMsgs) {
          const timeA = (a.messages[a.messages.length - 1] as any).rawTime || 0;
          const timeB = (b.messages[b.messages.length - 1] as any).rawTime || 0;
          return timeB - timeA;
        }
        return 0;
      });

      isIncomingChatSync.current = true;
      setChats(sortedRemoteChats);

      try {
        const persistable = sortedRemoteChats
          .filter((c) => Array.isArray(c.messages) && c.messages.length > 0)
          .slice(0, 50);
        localStorage.setItem(`nexus_chats_${emailKey}`, JSON.stringify(persistable));
      } catch (e) {}

    } catch (err) {
      console.warn("Error loading relational chats in useNexusMessaging:", err);
    }
  }, [userProfile?.id, userProfile?.email, setAllProfiles, setAllFollows]);

  // Handle message sending (supports optional { chatId, text, workspaceType, bandId, promoterId } override from DirectMessageDrawer)
  const handleSendMessage = useCallback((customData?: any) => {
    if (sendingRef.current) return;
    const targetChatId = customData?.chatId || selectedChatId;
    const textToSend = typeof customData?.text === 'string' ? customData.text : typedMessage;
    if (!targetChatId) return;
    if (!textToSend.trim() && !customData) return;

    sendingRef.current = true;
    const {
      chatId: _ignoredChatId,
      workspaceType: customWorkspaceType,
      bandId: customBandId,
      promoterId: customPromoterId,
      ...restCustom
    } = customData && typeof customData === 'object' ? customData : {};
    const tempMsgId = `sent-${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newMessage = {
      id: tempMsgId,
      sender: 'user',
      text: textToSend,
      time: 'Just now',
      rawTime: Date.now(),
      replyTo: replyingToMessage || undefined,
      ...restCustom
    };

    const emailKey = userProfile?.email?.toLowerCase().trim();
    const rollbackOptimisticMessage = () => {
      setChats(prev => {
        const cleaned = prev.map(c =>
          c.id === targetChatId
            ? { ...c, messages: c.messages.filter(m => m.id !== tempMsgId) }
            : c
        );
        if (emailKey) {
          try {
            localStorage.setItem(`nexus_chats_${emailKey}`, JSON.stringify(cleaned));
          } catch (_) {}
        }
        return cleaned;
      });
      if (!customData?.text) {
        setTypedMessage(curr => (curr ? curr : textToSend));
      }
    };

    setChats(prev => {
      const newList = prev.map(c => {
        if (c.id === targetChatId) {
          return {
            ...c,
            messages: [...c.messages, newMessage]
          };
        }
        return c;
      });
      if (emailKey) {
        try {
          localStorage.setItem(`nexus_chats_${emailKey}`, JSON.stringify(newList));
        } catch (e) {}
      }
      return newList;
    });

    useChatStore.getState().notifyChatsUpdated('use_nexus_messaging');

    if (!customData?.text) {
      setTypedMessage('');
    }
    setReplyingToMessage(null);
    setAttachmentMenuOpen(false);

    // Sync to real recipient in Supabase relationally
    const syncMessageToRecipient = async () => {
      try {
        const supabaseClient = getSupabase();
        if (!supabaseClient || !userProfile?.email) {
          return;
        }

        const activeChat = chats.find(c => c.id === targetChatId);
        if (!activeChat) return;

        const rawRecipientEmail = await getRecipientEmail(activeChat);
        const recipientEmail = rawRecipientEmail ? rawRecipientEmail.toLowerCase().trim() : '';

        let liveAuthUid: string | null = null;
        try {
          const {
            data: { session },
          } = await supabaseClient.auth.getSession();
          liveAuthUid = session?.user?.id || null;
        } catch {
          liveAuthUid = null;
        }
        const senderId = liveAuthUid || userProfile?.id || (await getValidUserId(supabaseClient));

        let profileData: { id?: string; email?: string } | null = null;
        if (recipientEmail) {
          const { data } = await supabaseClient
            .from('profiles')
            .select('id, email')
            .eq('email', recipientEmail)
            .maybeSingle();
          profileData = data;
        } else if (activeChat.id) {
          const chatUuid = extractUUID(activeChat.id);
          const { data } = await supabaseClient
            .from('profiles')
            .select('id, email')
            .eq(chatUuid ? 'id' : 'console_handle', chatUuid || activeChat.id)
            .maybeSingle();
          profileData = data;
        }

        const resolvedEmail = (profileData?.email || recipientEmail || '').toLowerCase().trim() || undefined;
        const receiverId = profileData?.id || extractUUID(activeChat.id) || extractUUID(recipientEmail) || recipientEmail || activeChat.id;

        if (senderId && receiverId && senderId !== receiverId) {
          const msgContent = newMessage.text || 'Sent an attachment';
          const senderDisplayName = userProfile?.name || userProfile?.full_name || userProfile?.console_handle || 'Nexus Contact';

          const rawRole = String(
            customWorkspaceType ||
              userProfile?.active_portal_role ||
              userProfile?.account_type ||
              ''
          )
            .toLowerCase()
            .trim();
          const resolvedBandId = customBandId ?? null;
          const resolvedPromoterId =
            customPromoterId ??
            (rawRole === 'promoter'
              ? userProfile?.promoter_id ||
                userProfile?.registered_promoter_id ||
                userProfile?.promoter_metadata?.id ||
                null
              : null);
          const resolvedWorkspaceType: InboxWorkspaceType =
            customWorkspaceType ||
            (resolvedBandId
              ? 'band'
              : rawRole === 'promoter' ||
                rawRole === 'creative' ||
                rawRole === 'label' ||
                rawRole === 'venue' ||
                rawRole === 'industry_pro'
              ? (rawRole as InboxWorkspaceType)
              : 'personal');

          const dmResult: any = await sendDirectMessage(senderId, receiverId, msgContent, {
            skipPush: true,
            senderName: senderDisplayName,
            senderAvatar: userProfile?.avatar_url || userProfile?.avatar || undefined,
            recipientEmail: resolvedEmail,
            workspaceType: resolvedWorkspaceType,
            bandId: resolvedBandId,
            promoterId: resolvedPromoterId,
          });
          const { success, data: chatData, error: insertErr, serverDispatched } = dmResult || {};

          if (!success || insertErr) {
            console.error('[Chat Engine] Failed to write message to Supabase:', insertErr);
            rollbackOptimisticMessage();
            return;
          }

          // Swap optimistic temp ID to real persisted DB ID for clean deduping
          if (chatData?.id) {
            const persistedId = String(chatData.id);
            setChats(prev => {
              const updated = prev.map(c =>
                c.id === targetChatId
                  ? {
                      ...c,
                      messages: c.messages.map(m =>
                        m.id === tempMsgId ? { ...m, id: persistedId } : m
                      ),
                    }
                  : c
              );
              if (emailKey) {
                try {
                  localStorage.setItem(`nexus_chats_${emailKey}`, JSON.stringify(updated));
                } catch (_) {}
              }
              return updated;
            });
          }

          if (!serverDispatched) {
            // Insert notification using valid UUID
            const receiverUUID = (profileData?.id && extractUUID(profileData.id)) || extractUUID(receiverId);
            if (receiverUUID) {
              const newNotifId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '00000000-0000-0000-0000-000000000000';
              await supabaseClient
                .from('nexus_notifications')
                .insert([{
                  id: newNotifId,
                  user_id: receiverUUID,
                  actor_id: extractUUID(senderId) || null,
                  title: '💬 NEW MESSAGE',
                  message: `New message from ${senderDisplayName}: "${(newMessage.text || 'Sent an attachment').substring(0, 60)}"`,
                  category: 'CHAT',
                  type: 'chat_message',
                  is_read: false,
                  created_at: new Date().toISOString()
                }]);
            }

            // Trigger fallback push notification to the recipient
            pushManager.sendPushToServer({
              userId: receiverUUID || receiverId,
              userEmail: resolvedEmail,
              excludeUserId: senderId,
              excludeUserEmail: userProfile?.email,
              title: `💬 Direct Message from ${senderDisplayName}`,
              body: (newMessage.text || 'Sent an attachment').substring(0, 120),
              category: 'direct_messages',
              targetTab: 'messages',
              priority: 'P1',
              tag: `nexus-dm-${senderId}`,
              data: {
                senderId: senderId,
                senderName: senderDisplayName
              }
            }).catch(pErr => console.warn('[Messaging] Push send notice:', pErr));
          }
        }
      } catch (err) {
        console.warn("Failed to sync message to recipient relationally:", err);
        rollbackOptimisticMessage();
      } finally {
        sendingRef.current = false;
      }
    };

    syncMessageToRecipient();
  }, [typedMessage, selectedChatId, replyingToMessage, userProfile, chats, getRecipientEmail]);

  // Load chats on mount / profile change
  useEffect(() => {
    try {
      if (userProfile?.email) {
        const emailKey = userProfile.email.toLowerCase().trim();
        const saved = localStorage.getItem(`nexus_chats_${emailKey}`);
        if (saved) {
          setChats(JSON.parse(saved));
        }
      }
    } catch (e) {
      console.warn("Failed to load chats from localStorage:", e);
    }

    loadChatsFromSupabase();
  }, [userProfile?.email, userProfile?.id, loadChatsFromSupabase]);

  // Automatically mark messages as read when selectedChatId changes
  useEffect(() => {
    if (!selectedChatId || !userProfile?.id) return;

    markChatAsRead(selectedChatId, userProfile.id);

    const supabaseClient = getSupabase();

    setChats(prev => {
      const updated = prev.map(c => {
        if (c.id === selectedChatId || c.name?.toLowerCase() === selectedChatId.toLowerCase()) {
          return {
            ...c,
            unread: 0,
            isRead: true,
            is_read: true,
            messages: Array.isArray(c.messages)
              ? c.messages.map(m => ({ ...m, status: 'read' as const }))
              : c.messages
          };
        }
        return c;
      });
      if (userProfile?.email) {
        const emailKey = userProfile.email.toLowerCase().trim();
        try {
          const persistable = updated
            .filter((c) => Array.isArray(c.messages) && c.messages.length > 0)
            .slice(0, 50);
          localStorage.setItem(`nexus_chats_${emailKey}`, JSON.stringify(persistable));
        } catch (e) {
          console.warn("Failed to write chats to localStorage inside select setter:", e);
        }
      }
      return updated;
    });

    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('nexus_chat_read', { detail: { chatId: selectedChatId } }));
    }, 0);

    if (!supabaseClient) return;

    const myProfileUuid = extractUUID(userProfile.id) || userProfile.id;

    // Only mark the actively opened thread as read (never globally wipe all threads/notifications)
    if (String(selectedChatId).startsWith('grp_')) {
      return;
    }

    const isUuid = extractUUID(selectedChatId);
    if (isUuid) {
      supabaseClient.rpc('mark_thread_as_read', {
        p_chat_id: selectedChatId,
        p_profile_id: myProfileUuid
      }).then(({ error }) => {
        if (error) {
          console.warn('[useNexusMessaging] RPC mark_thread_as_read error:', error.message);
        }
      }, () => {});

      // Direct update matching false OR null
      supabaseClient
        .from('nexus_chats')
        .update({ is_read: true })
        .eq('sender_id', selectedChatId)
        .or(`receiver_id.eq.${myProfileUuid},recipient_id.eq.${myProfileUuid}`)
        .or('is_read.eq.false,is_read.is.null')
        .then(({ error }) => {
          if (error) {
            console.warn("[useNexusMessaging] Direct update warning:", error);
          }
        });
    } else {
      // It's an email or username, resolve from profiles
      supabaseClient
        .from('profiles')
        .select('id')
        .eq('email', selectedChatId)
        .maybeSingle()
        .then(({ data: profData }) => {
          if (profData?.id) {
            const senderUuid = extractUUID(profData.id) || profData.id;
            supabaseClient.rpc('mark_thread_as_read', {
              p_chat_id: senderUuid,
              p_profile_id: myProfileUuid
            }).then(() => {}, () => {});

            supabaseClient
              .from('nexus_chats')
              .update({ is_read: true })
              .eq('sender_id', senderUuid)
              .or(`receiver_id.eq.${myProfileUuid},recipient_id.eq.${myProfileUuid}`)
              .or('is_read.eq.false,is_read.is.null')
              .then(() => {});
          }
        });
    }
  }, [selectedChatId, userProfile?.id, userProfile?.email]);

  // Save only active conversation threads (with messages) to localStorage
  useEffect(() => {
    if (!userProfile?.email) return;
    try {
      const emailKey = userProfile.email.toLowerCase().trim();
      const persistable = chats
        .filter((c) => Array.isArray(c.messages) && c.messages.length > 0)
        .slice(0, 50);
      localStorage.setItem(`nexus_chats_${emailKey}`, JSON.stringify(persistable));
    } catch (e) {
      console.warn("Failed to save chats to localStorage:", e);
    }
  }, [chats, userProfile?.email]);

  return {
    chats,
    setChats,
    selectedChatId,
    setSelectedChatId,
    chatSearch,
    setChatSearch,
    typedMessage,
    setTypedMessage,
    replyingToMessage,
    setReplyingToMessage,
    showConversationSettings,
    setShowConversationSettings,
    showInboxSettings,
    setShowInboxSettings,
    globalReadReceipts,
    setGlobalReadReceipts,
    globalActiveStatus,
    setGlobalActiveStatus,
    whoCanReachMe,
    setWhoCanReachMe,
    attachmentMenuOpen,
    setAttachmentMenuOpen,
    isRecordingVoice,
    setIsRecordingVoice,
    recordingTime,
    setRecordingTime,
    activeReactionMessageId,
    setActiveReactionMessageId,
    loadChatsFromSupabase,
    getRecipientEmail,
    handleSendMessage,
    openFloatingChat,
    hookUnreadCount,
    refetchChats
  };
}
