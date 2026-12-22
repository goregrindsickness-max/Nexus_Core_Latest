import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  ExternalLink,
  Flag,
  Info,
  LogOut,
  Palette,
  Pin,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  UserX,
  VolumeX,
  X,
} from 'lucide-react';
import { presenceManager, formatPresenceStatus } from '../../lib/presence';
import { GroupMember, InboxConversation } from '../../utils/groupMessagingUtils';
import type { ComposerContact } from './InboxComposerModal';
import { THREAD_THEMES, getThreadTheme } from './threadThemes';

const REPORT_REASONS = [
  'Spam or unsolicited promotion',
  'Harassment or abusive language',
  'Scam or fraudulent booking offer',
  'Impersonation of a band, venue, or artist',
  'Other safety concern',
];

interface InboxThreadDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  conversation: InboxConversation | null;
  currentUserId: string | null;
  presenceFormatted: any;
  nickname: string;
  onNicknameChange: (value: string) => void;
  themeId?: string;
  onThemeChange?: (themeId: string) => void;
  isMuted: boolean;
  isPinned: boolean;
  isArchived?: boolean;
  isBlocked: boolean;
  isRestricted: boolean;
  onToggleMute: () => void;
  onTogglePin: () => void;
  onToggleArchive?: () => void;
  onToggleRestrict: () => void;
  onToggleBlock: () => void;
  onDeleteThread?: () => void;
  onReportThread?: (reason: string, details: string) => void;
  onClearHistory?: () => void;
  onViewProfile: (profileId: string) => void;
  availableContacts: ComposerContact[];
  onRenameGroup?: (newName: string) => void;
  onAddGroupMembers?: (newMembers: GroupMember[]) => void;
  onLeaveGroup?: () => void;
  accentVariant?: 'default' | 'promoter';
}

export const InboxThreadDetailsModal: React.FC<InboxThreadDetailsModalProps> = ({
  isOpen,
  onClose,
  conversation,
  currentUserId,
  presenceFormatted,
  nickname,
  onNicknameChange,
  themeId,
  onThemeChange,
  isMuted,
  isPinned,
  isArchived = false,
  isBlocked,
  isRestricted,
  onToggleMute,
  onTogglePin,
  onToggleArchive,
  onToggleRestrict,
  onToggleBlock,
  onDeleteThread,
  onReportThread,
  onClearHistory,
  onViewProfile,
  availableContacts,
  onRenameGroup,
  onAddGroupMembers,
  onLeaveGroup,
  accentVariant = 'default',
}) => {
  const isPromoterAccent = accentVariant === 'promoter';
  const activeTheme = getThreadTheme(themeId);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [isAddingMembers, setIsAddingMembers] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [pendingNewIds, setPendingNewIds] = useState<string[]>([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');

  const isGroup = Boolean(conversation?.isGroup);
  const existingMemberIds = useMemo(() => {
    const set = new Set<string>();
    (conversation?.members || []).forEach((m) => {
      if (m?.id) set.add(String(m.id).toLowerCase());
    });
    if (currentUserId) set.add(String(currentUserId).toLowerCase());
    return set;
  }, [conversation?.members, currentUserId]);

  const addableContacts = useMemo(() => {
    const q = addSearch.toLowerCase().trim();
    return availableContacts.filter((c) => {
      if (!c.id || existingMemberIds.has(String(c.id).toLowerCase())) return false;
      if (!q) return true;
      return (
        c.name?.toLowerCase().includes(q) ||
        c.handle?.toLowerCase().includes(q) ||
        c.role?.toLowerCase().includes(q)
      );
    });
  }, [availableContacts, existingMemberIds, addSearch]);

  if (!isOpen || !conversation) return null;

  const activeGroupName = groupTitleDraft || conversation.groupName || conversation.profileName;

  const handleSaveGroupName = () => {
    const trimmed = groupTitleDraft.trim();
    if (trimmed && onRenameGroup && trimmed !== conversation.groupName) {
      onRenameGroup(trimmed);
    }
    setGroupTitleDraft('');
  };

  const handleConfirmAddMembers = () => {
    if (pendingNewIds.length === 0 || !onAddGroupMembers) return;
    const contactMap = new Map(availableContacts.map((c) => [String(c.id), c]));
    const newMembers: GroupMember[] = pendingNewIds
      .map((id) => contactMap.get(id))
      .filter(Boolean)
      .map((c) => ({
        id: c!.id,
        name: c!.name,
        avatarUrl: c!.avatar,
        handle: c!.handle,
        role: c!.role,
        email: c!.email,
      }));
    if (newMembers.length > 0) {
      onAddGroupMembers(newMembers);
    }
    setPendingNewIds([]);
    setAddSearch('');
    setIsAddingMembers(false);
  };

  const handleSubmitReport = () => {
    onReportThread?.(reportReason, reportDetails.trim());
    setReportDetails('');
    setReportOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[10060] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] bg-[#090a0f] border border-white/[0.1] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/[0.08] bg-[#0c0e16] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {isGroup ? (
              <Users className={`w-4 h-4 ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`} />
            ) : (
              <Info className={`w-4 h-4 ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`} />
            )}
            <h3 className="text-sm font-bold tracking-tight text-white">
              {isGroup ? 'Group Details & Members' : 'Thread Details'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 -mr-1.5 rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="Close thread details"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 no-scrollbar">
          {/* Identity Summary */}
          <div className="bg-[#11141e] border border-white/[0.07] rounded-xl p-4 flex flex-col items-center text-center">
            {isGroup ? (
              <div className="relative w-16 h-16 mb-2.5 flex items-center justify-center">
                {(conversation.members || []).slice(0, 2).map((m, idx) => (
                  <div
                    key={m.id || idx}
                    className={`w-11 h-11 rounded-full bg-zinc-800 border-2 border-[#11141e] overflow-hidden flex items-center justify-center text-xs font-semibold text-zinc-200 ${
                      idx === 0 ? 'absolute top-0 left-0 z-10' : 'absolute bottom-0 right-0'
                    }`}
                  >
                    {m.avatarUrl ? (
                      <img src={m.avatarUrl} alt={m.name} className="w-full h-full object-cover" />
                    ) : (
                      (m.name || 'M').slice(0, 2).toUpperCase()
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="w-16 h-16 rounded-full bg-zinc-800 border border-white/[0.1] flex items-center justify-center text-lg font-bold text-zinc-200 overflow-hidden mb-2.5">
                {conversation.avatarUrl ? (
                  <img
                    src={conversation.avatarUrl}
                    alt={conversation.profileName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  conversation.profileName.slice(0, 2).toUpperCase()
                )}
              </div>
            )}

            <h4 className="text-base font-bold text-white tracking-tight">
              {nickname || conversation.profileName}
            </h4>

            <p className="text-xs text-zinc-400 mt-1 flex items-center justify-center gap-1.5">
              {isGroup ? (
                <span className="tabular-nums">
                  Private Group · {(conversation.members || []).length} members
                </span>
              ) : (
                <>
                  {conversation.roleBadge && <span>{conversation.roleBadge} ·</span>}
                  <span className={`w-2 h-2 rounded-full ${presenceFormatted.dotClass}`} />
                  <span
                    className={
                      presenceFormatted.isOnline
                        ? 'text-emerald-400 font-medium'
                        : presenceFormatted.isRecentlyActive
                          ? 'text-amber-400'
                          : 'text-zinc-400'
                    }
                  >
                    {presenceFormatted.text}
                  </span>
                </>
              )}
            </p>

            {!isGroup && (
              <button
                type="button"
                onClick={() => onViewProfile(conversation.contactId)}
                className="mt-3.5 w-full min-h-[44px] bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ExternalLink className={`w-3.5 h-3.5 ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`} />
                <span>View Full Profile</span>
              </button>
            )}
          </div>

          {/* Group Name Editor + Member Roster */}
          {isGroup ? (
            <>
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">Group Name</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder={conversation.groupName || conversation.profileName}
                    value={groupTitleDraft}
                    onChange={(e) => setGroupTitleDraft(e.target.value.slice(0, 64))}
                    className={`flex-1 bg-[#121520] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${
                      isPromoterAccent ? 'focus:border-amber-400/60' : 'focus:border-[#00ffcc]/60'
                    }`}
                  />
                  <button
                    type="button"
                    disabled={!groupTitleDraft.trim() || activeGroupName === conversation.groupName}
                    onClick={handleSaveGroupName}
                    className={`px-4 min-h-[40px] rounded-xl disabled:bg-white/[0.05] disabled:bg-none disabled:text-zinc-500 text-xs font-semibold transition-colors cursor-pointer ${
                      isPromoterAccent
                        ? 'bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-[#090a0f]'
                        : 'bg-gradient-to-r from-emerald-500 to-violet-600 hover:from-emerald-400 hover:to-violet-500 text-white'
                    }`}
                  >
                    Save
                  </button>
                </div>
              </div>

              {/* Group Members Roster + Add People */}
              <div className="bg-[#11141e] border border-white/[0.07] rounded-xl overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-white/[0.06] flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-200 tabular-nums">
                    Members ({(conversation.members || []).length})
                  </span>
                  {onAddGroupMembers && (
                    <button
                      type="button"
                      onClick={() => setIsAddingMembers((v) => !v)}
                      className={`text-xs font-semibold flex items-center gap-1 cursor-pointer py-1 px-2 rounded-lg transition-colors ${
                        isPromoterAccent
                          ? 'text-amber-400 hover:text-amber-300 hover:bg-amber-500/10'
                          : 'text-[#00ffcc] hover:text-emerald-300 hover:bg-emerald-500/10'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{isAddingMembers ? 'Done' : 'Add People'}</span>
                    </button>
                  )}
                </div>

                {isAddingMembers && (
                  <div className="p-3 border-b border-white/[0.06] bg-[#0a0c12] space-y-2.5">
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        value={addSearch}
                        onChange={(e) => setAddSearch(e.target.value)}
                        placeholder="Search people to add..."
                        className={`w-full bg-[#121520] border border-white/[0.08] rounded-lg pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${
                          isPromoterAccent ? 'focus:border-amber-400/60' : 'focus:border-[#00ffcc]/60'
                        }`}
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1 no-scrollbar">
                      {addableContacts.length === 0 ? (
                        <p className="text-[11px] text-zinc-500 text-center py-3">
                          No additional contacts available.
                        </p>
                      ) : (
                        addableContacts.slice(0, 20).map((c) => {
                          const checked = pendingNewIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() =>
                                setPendingNewIds((prev) =>
                                  prev.includes(c.id)
                                    ? prev.filter((id) => id !== c.id)
                                    : [...prev, c.id]
                                )
                              }
                              className="w-full px-2.5 py-2 rounded-lg hover:bg-white/[0.05] flex items-center justify-between text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-7 h-7 rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-[10px] font-semibold shrink-0">
                                  {c.avatar ? (
                                    <img
                                      src={c.avatar}
                                      alt={c.name}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    c.name.slice(0, 2).toUpperCase()
                                  )}
                                </div>
                                <span className="text-xs font-medium text-zinc-200 truncate">
                                  {c.name}
                                </span>
                              </div>
                              <div
                                className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                  checked
                                    ? isPromoterAccent
                                      ? 'bg-amber-400 border-amber-300 text-[#090a0f]'
                                      : 'bg-emerald-500 border-[#00ffcc] text-[#090a0f]'
                                    : 'border-zinc-700 text-transparent'
                                }`}
                              >
                                <Check className="w-3 h-3" />
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                    {pendingNewIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleConfirmAddMembers}
                        className={`w-full min-h-[40px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                          isPromoterAccent
                            ? 'bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-[#090a0f]'
                            : 'bg-gradient-to-r from-emerald-500 to-violet-600 hover:from-emerald-400 hover:to-violet-500 text-white'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add {pendingNewIds.length} to Group</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="divide-y divide-white/[0.05] max-h-52 overflow-y-auto no-scrollbar">
                  {(conversation.members || []).map((m) => {
                    const isMe =
                      currentUserId && String(m.id).toLowerCase() === currentUserId.toLowerCase();
                    const mPresence = presenceManager.getPresence(m);
                    const mFormatted = formatPresenceStatus(mPresence);

                    return (
                      <div
                        key={m.id}
                        onClick={() => !isMe && onViewProfile(m.id)}
                        className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 ${
                          !isMe ? 'hover:bg-white/[0.04] cursor-pointer' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            <div className="w-8 h-8 rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-[11px] font-semibold text-zinc-200">
                              {m.avatarUrl ? (
                                <img
                                  src={m.avatarUrl}
                                  alt={m.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                (m.name || 'M').slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <span
                              className={`w-2 h-2 rounded-full border border-[#11141e] absolute -bottom-0.5 -right-0.5 ${mFormatted.dotClass}`}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-zinc-100 truncate">
                              {m.name} {isMe && <span className="text-zinc-500 font-normal">(You)</span>}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate">
                              {m.role || 'Member'} · {mFormatted.shortText}
                            </p>
                          </div>
                        </div>
                        {!isMe && <ExternalLink className="w-3.5 h-3.5 text-zinc-600 shrink-0" />}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-zinc-400">Thread Alias</label>
              <input
                type="text"
                placeholder="Set custom nickname..."
                value={nickname}
                onChange={(e) => onNicknameChange(e.target.value)}
                className={`w-full bg-[#121520] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-600 focus:outline-none ${
                  isPromoterAccent ? 'focus:border-amber-400/60' : 'focus:border-[#00ffcc]/60'
                }`}
              />
            </div>
          )}

          {/* Thread Theme & Color Picker */}
          {onThemeChange && (
            <div className="bg-[#11141e] border border-white/[0.07] rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Palette className={`w-4 h-4 ${activeTheme.accentIconClass}`} />
                  <div>
                    <h5 className="text-xs font-semibold text-white">Thread Theme &amp; Color</h5>
                    <p className="text-[11px] text-zinc-400">
                      Styles chat bubbles, atmosphere &amp; unread glow
                    </p>
                  </div>
                </div>
                <span className={`text-[11px] font-semibold ${activeTheme.accentIconClass}`}>
                  {activeTheme.name}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {THREAD_THEMES.map((theme) => {
                  const isSelected = activeTheme.id === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => onThemeChange(theme.id)}
                      className={`p-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                        isSelected
                          ? 'bg-white/[0.09] border-white/30 shadow-sm'
                          : 'bg-[#141720]/80 hover:bg-white/[0.05] border-white/[0.06]'
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center border border-white/20 shadow-inner"
                        style={{ background: theme.swatchGradient }}
                      >
                        {isSelected && <Check className="w-3 h-3 text-white drop-shadow" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold text-white truncate leading-tight">
                          {theme.name.split(' ')[0]}
                        </p>
                        <p className="text-[9px] text-zinc-400 truncate leading-tight mt-0.5">
                          {theme.vibe}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Report Inline Panel */}
          {reportOpen && (
            <div className="bg-[#11141e] border border-amber-500/35 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5" />
                  Report {isGroup ? 'Group Thread' : 'User / Conversation'}
                </span>
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full bg-[#090a0f] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-amber-400/60"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value.slice(0, 300))}
                placeholder="Optional context for moderation..."
                className="w-full bg-[#090a0f] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/60 resize-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSubmitReport}
                  className="flex-1 min-h-[38px] rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Submit Report
                </button>
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="px-3 min-h-[38px] rounded-lg bg-white/[0.06] text-zinc-300 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Delete Thread In-App Confirmation */}
          {confirmDeleteOpen && (
            <div className="bg-rose-950/35 border border-rose-500/40 rounded-xl p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-rose-200">
                Delete this conversation from your inbox?
              </p>
              <p className="text-[11px] text-zinc-400">
                This hides the thread from this workspace across reloads. New messages from this contact will reopen it.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteOpen(false);
                    if (onDeleteThread) {
                      onDeleteThread();
                    } else {
                      onClearHistory?.();
                    }
                  }}
                  className="flex-1 min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="px-3 min-h-[38px] rounded-lg bg-white/[0.06] text-zinc-300 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Controls */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              className="w-full min-h-[44px] px-3.5 bg-[#11141e] hover:bg-white/[0.05] border border-white/[0.06] rounded-xl flex items-center justify-between text-xs text-zinc-200 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <VolumeX className="w-4 h-4 text-zinc-400" />
                <span>Mute Notifications</span>
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  isMuted ? (isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]') : 'text-zinc-500'
                }`}
              >
                {isMuted ? 'Muted' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={onTogglePin}
              className="w-full min-h-[44px] px-3.5 bg-[#11141e] hover:bg-white/[0.05] border border-white/[0.06] rounded-xl flex items-center justify-between text-xs text-zinc-200 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Pin className="w-4 h-4 text-zinc-400" />
                <span>Pin Conversation</span>
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  isPinned ? (isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]') : 'text-zinc-500'
                }`}
              >
                {isPinned ? 'Pinned' : 'Off'}
              </span>
            </button>

            {onToggleArchive && (
              <button
                type="button"
                onClick={onToggleArchive}
                className="w-full min-h-[44px] px-3.5 bg-[#11141e] hover:bg-white/[0.05] border border-white/[0.06] rounded-xl flex items-center justify-between text-xs text-zinc-200 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Archive className={`w-4 h-4 ${isPromoterAccent ? 'text-amber-400' : 'text-violet-400'}`} />
                  <span>{isArchived ? 'Unarchive Thread' : 'Archive Thread'}</span>
                </span>
                <span
                  className={`text-[11px] font-semibold ${
                    isArchived ? (isPromoterAccent ? 'text-amber-400' : 'text-violet-400') : 'text-zinc-500'
                  }`}
                >
                  {isArchived ? 'Archived' : 'Archive'}
                </span>
              </button>
            )}

            {!isGroup && (
              <>
                <button
                  type="button"
                  onClick={onToggleRestrict}
                  className="w-full min-h-[44px] px-3.5 bg-[#11141e] hover:bg-white/[0.05] border border-white/[0.06] rounded-xl flex items-center justify-between text-xs text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-amber-400" />
                    <span>Restrict Account</span>
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      isRestricted ? 'text-amber-400' : 'text-zinc-500'
                    }`}
                  >
                    {isRestricted ? 'Restricted' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onToggleBlock}
                  className="w-full min-h-[44px] px-3.5 bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/25 rounded-xl flex items-center justify-between text-xs text-rose-300 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <UserX className="w-4 h-4 text-rose-400" />
                    <span>Block Contact</span>
                  </span>
                  <span className="text-[11px] font-semibold text-rose-400">
                    {isBlocked ? 'Blocked' : 'Block'}
                  </span>
                </button>
              </>
            )}

            {onReportThread && (
              <button
                type="button"
                onClick={() => setReportOpen((v) => !v)}
                className="w-full min-h-[44px] px-3.5 bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/25 rounded-xl flex items-center justify-between text-xs text-amber-300 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Flag className="w-4 h-4 text-amber-400" />
                  <span>Report {isGroup ? 'Group' : 'User / Conversation'}</span>
                </span>
                <span className="text-[11px] font-semibold text-amber-400">Report</span>
              </button>
            )}

            {isGroup && onLeaveGroup && (
              <button
                type="button"
                onClick={onLeaveGroup}
                className="w-full min-h-[44px] px-3.5 bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/25 rounded-xl flex items-center justify-between text-xs text-rose-300 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <LogOut className="w-4 h-4 text-rose-400" />
                  <span>Leave Group</span>
                </span>
                <span className="text-[11px] font-semibold text-rose-400">Leave</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="w-full min-h-[44px] px-3.5 bg-[#11141e] hover:bg-rose-500/10 border border-white/[0.06] hover:border-rose-500/25 rounded-xl flex items-center justify-between text-xs text-zinc-400 hover:text-rose-400 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Trash2 className="w-4 h-4" />
                <span>Delete Thread</span>
              </span>
              <span className="text-[11px] text-zinc-500">Delete</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
