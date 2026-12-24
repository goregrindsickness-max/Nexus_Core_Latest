import React from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { InboxPreferences } from './InboxPreferences';
import { InboxConversation } from '../../utils/groupMessagingUtils';
import { SettingsWorkspaceAccent } from '../settings/SettingsShell';

interface InboxGlobalSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceAccent: SettingsWorkspaceAccent;
  isPromoterAccent: boolean;
  userProfile: any;
  conversations: InboxConversation[];
  threadNicknames: Record<string, string>;
  mutedThreads: Record<string, boolean>;
  setMutedThreads: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  blockedContacts: Record<string, boolean>;
  setBlockedContacts: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  restrictedContacts: Record<string, boolean>;
  setRestrictedContacts: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  archivedThreads: Record<string, boolean>;
  setArchivedThreads: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  globalReadReceipts: boolean;
  setGlobalReadReceipts: React.Dispatch<React.SetStateAction<boolean>>;
  globalActiveStatus: boolean;
  setGlobalActiveStatus: React.Dispatch<React.SetStateAction<boolean>>;
  whoCanReachMe: 'everyone' | 'artists_bands' | 'mutuals';
  setWhoCanReachMe: React.Dispatch<React.SetStateAction<'everyone' | 'artists_bands' | 'mutuals'>>;
  onMarkAllRead: () => void;
  onToast: (msg: string) => void;
}

export const InboxGlobalSettingsModal: React.FC<InboxGlobalSettingsModalProps> = ({
  isOpen,
  onClose,
  workspaceAccent,
  isPromoterAccent,
  userProfile,
  conversations,
  threadNicknames,
  mutedThreads,
  setMutedThreads,
  blockedContacts,
  setBlockedContacts,
  restrictedContacts,
  setRestrictedContacts,
  archivedThreads,
  setArchivedThreads,
  globalReadReceipts,
  setGlobalReadReceipts,
  globalActiveStatus,
  setGlobalActiveStatus,
  whoCanReachMe,
  setWhoCanReachMe,
  onMarkAllRead,
  onToast,
}) => {
  if (!isOpen) return null;

  const mapChatsForPrefs = () =>
    conversations.map((c) => ({
      id: c.contactId,
      name: threadNicknames[c.contactId] || c.profileName,
      avatar: c.avatarUrl || '',
      role: c.roleBadge || 'USER',
      roleBadge: c.roleBadge || 'USER',
      roleColor: 'emerald',
      online: globalActiveStatus,
      unread: c.isRead ? 0 : 1,
      messages: [],
      settings: {
        muted: Boolean(mutedThreads[c.contactId]),
        blocked: Boolean(blockedContacts[c.contactId]),
        restricted: Boolean(restrictedContacts[c.contactId]),
        hidden: Boolean(archivedThreads[c.contactId]),
      },
    }));

  return (
    <div
      className="fixed inset-0 z-[10060] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85dvh] bg-[#090a0f] border border-white/[0.1] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="h-[2px] w-full shrink-0"
          style={{
            background: `linear-gradient(90deg, transparent, ${workspaceAccent.hex}, transparent)`,
          }}
        />
        <div className="p-5 sm:p-6 flex flex-col flex-1 min-h-0">
          <div className="flex items-center justify-between pb-4 border-b border-white/[0.07] mb-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: `${workspaceAccent.hex}18`,
                  borderColor: `${workspaceAccent.hex}44`,
                }}
              >
                <SlidersHorizontal className="w-4 h-4" style={{ color: workspaceAccent.hex }} />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">Inbox Preferences</h3>
                <p className="text-xs text-zinc-400 truncate">
                  {workspaceAccent.label} · Active status, read receipts, and reach controls.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onMarkAllRead}
                className="px-3 min-h-[36px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
              >
                Mark all read
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                aria-label="Close inbox preferences"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-h-0 pr-1 no-scrollbar space-y-4">
            <InboxPreferences
              userProfile={userProfile}
              chats={mapChatsForPrefs()}
              setChats={(updater) => {
                const currentMapped = mapChatsForPrefs();
                const nextList =
                  typeof updater === 'function' ? updater(currentMapped as any) : updater;
                if (!Array.isArray(nextList)) return;
                const nextMuted: Record<string, boolean> = { ...mutedThreads };
                const nextBlocked: Record<string, boolean> = { ...blockedContacts };
                const nextRestricted: Record<string, boolean> = { ...restrictedContacts };
                const nextArchived: Record<string, boolean> = { ...archivedThreads };
                nextList.forEach((item: any) => {
                  if (!item?.id || !item.settings) return;
                  if (typeof item.settings.muted === 'boolean') nextMuted[item.id] = item.settings.muted;
                  if (typeof item.settings.blocked === 'boolean') nextBlocked[item.id] = item.settings.blocked;
                  if (typeof item.settings.restricted === 'boolean') nextRestricted[item.id] = item.settings.restricted;
                  if (typeof item.settings.hidden === 'boolean') nextArchived[item.id] = item.settings.hidden;
                });
                setMutedThreads(nextMuted);
                setBlockedContacts(nextBlocked);
                setRestrictedContacts(nextRestricted);
                setArchivedThreads(nextArchived);
              }}
              globalReadReceipts={globalReadReceipts}
              setGlobalReadReceipts={setGlobalReadReceipts}
              globalActiveStatus={globalActiveStatus}
              setGlobalActiveStatus={setGlobalActiveStatus}
              whoCanReachMe={whoCanReachMe}
              setWhoCanReachMe={setWhoCanReachMe}
              triggerNotification={onToast}
              accentVariant={isPromoterAccent ? 'promoter' : 'default'}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
