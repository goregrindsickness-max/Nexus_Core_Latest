import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle,
  ClipboardCheck,
  Copy,
  Info,
  Mail,
  Maximize2,
  Phone,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import QRCode from 'react-qr-code';
import type { Band, GuestListItem, Show } from '../../../types';
import { getSupabase } from '../../../supabase';
import { authFetch } from '../../../utils/apiConfig';
import {
  CanonicalGuestPassTier,
  DEFAULT_COMP_ALLOTMENT_CAP,
  GUEST_TIER_META,
  GUEST_TIER_ORDER,
  MASTER_VIP_LIST_ID,
  buildGuestPassQrPayload,
  computeGuestAllocationStats,
  extractBandRosterNames,
  filterGuestsForBand,
  formatGuestListForDoorClipboard,
  generateGuestPassToken,
  isShowEligibleForBand,
  mergeGuestsIntoTargetList,
  normalizeGuestPassTier,
  readScopedCompCap,
  readScopedMasterVipList,
  readScopedShowGuestlist,
  resolveGuestPassShowMeta,
  sortGuestsAlphabetically,
  validateGuestDispatchEmail,
  verifyAndCheckInGuestPassLocal,
  writeScopedCompCap,
  writeScopedMasterVipList,
  writeScopedShowGuestlist,
} from '../../../utils/guestListHelpers';

interface GuestlistsViewProps {
  shows: Show[];
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  initialShowId?: string;
  bandName?: string;
  activeBandId?: string;
  activeBand?: Band | null;
  embedded?: boolean;
}

const PLUS_COUNT_OPTIONS = [0, 1, 2, 3] as const;

export default function GuestlistsView({
  shows,
  setShows,
  onBack,
  triggerNotification,
  addLog,
  initialShowId = '',
  bandName = 'Artist',
  activeBandId = '',
  activeBand = null,
  embedded = false,
}: GuestlistsViewProps) {
  const resolvedBandId = String(activeBand?.id || activeBandId || '').trim();
  const resolvedBandName = (activeBand?.name || bandName || 'Artist').trim();

  // Filter eligible shows strictly for this band
  const eligibleShows = useMemo(() => {
    return (shows || []).filter((show) =>
      isShowEligibleForBand(show, resolvedBandName, resolvedBandId)
    );
  }, [shows, resolvedBandName, resolvedBandId]);

  // Active target list: real show ID or MASTER_VIP_LIST_ID
  const userSelectedVipRef = useRef(false);
  const [activeListId, setActiveListId] = useState<string>(() => {
    if (initialShowId && eligibleShows.some((s) => s.id === initialShowId)) {
      return initialShowId;
    }
    return eligibleShows.length > 0 ? eligibleShows[0].id : MASTER_VIP_LIST_ID;
  });

  // Master VIP / Advance list state scoped strictly to resolvedBandId
  const [masterVipList, setMasterVipList] = useState<GuestListItem[]>(() =>
    readScopedMasterVipList(resolvedBandId)
  );

  // Comp allotment cap per band + target list
  const [compCap, setCompCap] = useState<number>(() =>
    readScopedCompCap(activeListId, resolvedBandId)
  );
  const [isEditingCap, setIsEditingCap] = useState(false);
  const [capDraft, setCapDraft] = useState<string>(String(compCap));

  // Sync Master VIP & reset transient state when switching bands
  useEffect(() => {
    userSelectedVipRef.current = false;
    setMasterVipList(readScopedMasterVipList(resolvedBandId));
    setSearchQuery('');
    setDoorSearchQuery('');
    setConfirmDeleteId(null);
    setSelectedGuest(null);
    setIsDoorViewOpen(false);
    setIsEditingCap(false);
  }, [resolvedBandId]);

  // Keep activeListId synced with eligibleShows & initialShowId
  useEffect(() => {
    if (initialShowId && eligibleShows.some((s) => s.id === initialShowId)) {
      setActiveListId(initialShowId);
      return;
    }
    if (activeListId === MASTER_VIP_LIST_ID) {
      if (!userSelectedVipRef.current && eligibleShows.length > 0) {
        setActiveListId(eligibleShows[0].id);
      }
      return;
    }
    if (!eligibleShows.some((s) => s.id === activeListId)) {
      setActiveListId(eligibleShows.length > 0 ? eligibleShows[0].id : MASTER_VIP_LIST_ID);
    }
  }, [eligibleShows, initialShowId, activeListId]);

  // Load comp cap whenever band or list target changes
  useEffect(() => {
    const loadedCap = readScopedCompCap(activeListId, resolvedBandId);
    setCompCap(loadedCap);
    setCapDraft(String(loadedCap));
    setIsEditingCap(false);
  }, [activeListId, resolvedBandId]);

  // Roster members hydrated strictly from activeBand (zero hardcoded names)
  const bandRosterNames = useMemo(
    () => extractBandRosterNames(activeBand, resolvedBandId),
    [activeBand, resolvedBandId]
  );

  // Search & list filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'checked_in'>('all');

  // Two-row composer states
  const [name, setName] = useState('');
  const [additionalCount, setAdditionalCount] = useState<number>(0);
  const [accessType, setAccessType] = useState<CanonicalGuestPassTier>('COMP');
  const [addedBy, setAddedBy] = useState<string>('');
  const [showContactFields, setShowContactFields] = useState(false);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // Inline 2-tap delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Copy-to-Show state when viewing Master VIP
  const [copyTargetShowId, setCopyTargetShowId] = useState<string>('');

  // Clipboard copied state
  const [copiedDoorList, setCopiedDoorList] = useState(false);

  // Fullscreen Door View modal state
  const [isDoorViewOpen, setIsDoorViewOpen] = useState(false);
  const [doorSearchQuery, setDoorSearchQuery] = useState('');
  const [doorStatusFilter, setDoorStatusFilter] = useState<'all' | 'pending' | 'checked_in'>('all');
  const [doorScanInput, setDoorScanInput] = useState('');
  const [doorScanResult, setDoorScanResult] = useState<{
    valid: boolean;
    message: string;
  } | null>(null);
  const [isVerifyingDoorScan, setIsVerifyingDoorScan] = useState(false);

  // Access Pass QR Transmit modal states
  const [selectedGuest, setSelectedGuest] = useState<GuestListItem | null>(null);
  const [transmitMedium, setTransmitMedium] = useState<'email' | 'sms'>('email');
  const [testEmail, setTestEmail] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const [isTransmitting, setIsTransmitting] = useState(false);
  const [transmitSuccess, setTransmitSuccess] = useState(false);
  const [transmitError, setTransmitError] = useState('');
  const [transmitStatusNote, setTransmitStatusNote] = useState('');

  useEffect(() => {
    if (eligibleShows.length > 0 && !eligibleShows.some((s) => s.id === copyTargetShowId)) {
      setCopyTargetShowId(eligibleShows[0].id);
    } else if (eligibleShows.length === 0) {
      setCopyTargetShowId('');
    }
  }, [eligibleShows, copyTargetShowId]);

  const isMasterVipMode = activeListId === MASTER_VIP_LIST_ID;

  const activeShow = useMemo(() => {
    if (isMasterVipMode) return undefined;
    return eligibleShows.find((s) => s.id === activeListId);
  }, [eligibleShows, activeListId, isMasterVipMode]);

  // Scoped guest list for the selected target
  const guestList = useMemo(() => {
    if (isMasterVipMode) {
      return filterGuestsForBand(masterVipList, resolvedBandId);
    }
    const fromShow = filterGuestsForBand(activeShow?.guest_list, resolvedBandId);
    if (fromShow.length > 0) return fromShow;
    return readScopedShowGuestlist(activeListId, resolvedBandId);
  }, [isMasterVipMode, masterVipList, activeShow, activeListId, resolvedBandId]);

  // Sorted & filtered guest list
  const filteredGuests = useMemo(() => {
    const sorted = sortGuestsAlphabetically(guestList);
    const q = searchQuery.trim().toLowerCase();
    return sorted.filter((g) => {
      if (statusFilter === 'pending' && g.checked_in) return false;
      if (statusFilter === 'checked_in' && !g.checked_in) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        (g.email && g.email.toLowerCase().includes(q)) ||
        (g.added_by && g.added_by.toLowerCase().includes(q)) ||
        normalizeGuestPassTier(g.access_type).toLowerCase().includes(q)
      );
    });
  }, [guestList, searchQuery, statusFilter]);

  const doorFilteredGuests = useMemo(() => {
    const sorted = sortGuestsAlphabetically(guestList);
    const q = doorSearchQuery.trim().toLowerCase();
    return sorted.filter((g) => {
      if (doorStatusFilter === 'pending' && g.checked_in) return false;
      if (doorStatusFilter === 'checked_in' && !g.checked_in) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        (g.added_by && g.added_by.toLowerCase().includes(q)) ||
        normalizeGuestPassTier(g.access_type).toLowerCase().includes(q)
      );
    });
  }, [guestList, doorSearchQuery, doorStatusFilter]);

  const stats = useMemo(
    () => computeGuestAllocationStats(guestList, compCap),
    [guestList, compCap]
  );

  // Sync show guest list from Supabase on show change (real shows only)
  useEffect(() => {
    let cancelled = false;
    const syncSingleShowGuests = async () => {
      if (!activeListId || activeListId === MASTER_VIP_LIST_ID) return;
      const supabase = getSupabase();
      if (!supabase || !navigator.onLine) return;

      try {
        let query = supabase
          .from('guestlists')
          .select(
            'id, show_id, band_id, name, additional_count, access_type, added_by, email, phone, pass_token, pass_sent_at, status, checked_in, checked_in_at, confirmed_sent, confirmed_sent_at, confirmed_sent_via'
          )
          .eq('show_id', activeListId)
          .limit(150);

        if (resolvedBandId) {
          query = query.eq('band_id', resolvedBandId);
        }

        let { data, error } = await query;

        // Graceful fallback if remote table lacks extended columns
        if (error && (error.code === '42703' || String(error.message || '').includes('column'))) {
          const fallback = await supabase
            .from('guestlists')
            .select(
              'id, show_id, name, additional_count, access_type, email, phone, confirmed_sent, confirmed_sent_at, confirmed_sent_via'
            )
            .eq('show_id', activeListId)
            .limit(150);
          data = fallback.data as any;
          error = fallback.error;
        }

        if (!cancelled && !error && Array.isArray(data)) {
          // Merge local check-in/token metadata if remote didn't store all extended columns
          const localById = new Map(
            readScopedShowGuestlist(activeListId, resolvedBandId).map((g) => [g.id, g])
          );

          const mappedGuests: GuestListItem[] = data.map((d: any) => {
            const localItem = localById.get(d.id);
            const isCheckedIn =
              typeof d.checked_in === 'boolean'
                ? d.checked_in
                : d.status === 'checked_in' || Boolean(localItem?.checked_in);
            const isSent = Boolean(d.confirmed_sent || d.pass_sent_at || d.confirmed_sent_at || localItem?.confirmed_sent);
            return {
              id: d.id,
              show_id: d.show_id || activeListId,
              band_id: d.band_id || resolvedBandId || undefined,
              name: d.name,
              additional_count: Number(d.additional_count) || 0,
              access_type: normalizeGuestPassTier(d.access_type),
              added_by: d.added_by || localItem?.added_by || undefined,
              email: d.email || localItem?.email || undefined,
              phone: d.phone || localItem?.phone || undefined,
              pass_token: d.pass_token || localItem?.pass_token || undefined,
              pass_sent_at: d.pass_sent_at || d.confirmed_sent_at || localItem?.pass_sent_at || undefined,
              status:
                d.status ||
                (isCheckedIn ? 'checked_in' : isSent ? 'sent' : localItem?.status || 'pending'),
              checked_in: isCheckedIn,
              checked_in_at: d.checked_in_at || localItem?.checked_in_at || undefined,
              confirmed_sent: isSent,
              confirmed_sent_at: d.confirmed_sent_at || d.pass_sent_at || localItem?.confirmed_sent_at || undefined,
              confirmed_sent_via: d.confirmed_sent_via || localItem?.confirmed_sent_via || undefined,
              is_synced: true,
            };
          });

          if (mappedGuests.length > 0) {
            writeScopedShowGuestlist(activeListId, mappedGuests, resolvedBandId);
            setShows((prev) =>
              prev.map((s) => (s.id === activeListId ? { ...s, guest_list: mappedGuests } : s))
            );
            addLog(`Synchronized ${mappedGuests.length} guests for show ${activeListId}.`);
          }
        }
      } catch (err) {
        console.error('Failed to sync guests from Supabase:', err);
      }
    };

    syncSingleShowGuests();
    return () => {
      cancelled = true;
    };
  }, [activeListId, resolvedBandId]);

  const saveGuestListForTarget = (targetListId: string, updatedList: GuestListItem[]) => {
    const scopedList = updatedList.map((g) => ({
      ...g,
      ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
    }));

    if (targetListId === MASTER_VIP_LIST_ID) {
      setMasterVipList(scopedList);
      writeScopedMasterVipList(scopedList, resolvedBandId);
      return;
    }

    setShows((prev) =>
      prev.map((s) => (s.id === targetListId ? { ...s, guest_list: scopedList } : s))
    );
    writeScopedShowGuestlist(targetListId, scopedList, resolvedBandId);
  };

  const handleSaveCap = (nextCapValue?: number) => {
    const parsed = nextCapValue !== undefined ? nextCapValue : Number(capDraft);
    const saved = writeScopedCompCap(
      activeListId,
      Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_COMP_ALLOTMENT_CAP,
      resolvedBandId
    );
    setCompCap(saved);
    setCapDraft(String(saved));
    setIsEditingCap(false);
  };

  const handleAddGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      triggerNotification('Please enter a guest name');
      return;
    }

    const guestId = `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const passToken = generateGuestPassToken(guestId, activeListId);

    const newGuest: GuestListItem = {
      id: guestId,
      ...(isMasterVipMode ? {} : { show_id: activeListId }),
      ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
      name: name.trim(),
      additional_count: Math.max(0, Number(additionalCount) || 0),
      access_type: accessType,
      added_by: addedBy.trim() || undefined,
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      pass_token: passToken,
      status: 'pending',
      checked_in: false,
      confirmed_sent: false,
      is_synced: isMasterVipMode ? true : Boolean(navigator.onLine),
    };

    const updated = [...guestList, newGuest];
    saveGuestListForTarget(activeListId, updated);

    // Sync to Supabase only for real show targets
    if (!isMasterVipMode) {
      const supabase = getSupabase();
      if (supabase && navigator.onLine) {
        try {
          const basePayload: Record<string, any> = {
            id: newGuest.id,
            show_id: activeListId,
            name: newGuest.name,
            additional_count: newGuest.additional_count,
            access_type: newGuest.access_type,
            email: newGuest.email || null,
            phone: newGuest.phone || null,
            confirmed_sent: false,
          };

          const extendedPayload = {
            ...basePayload,
            ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
            ...(newGuest.added_by ? { added_by: newGuest.added_by } : {}),
            pass_token: passToken,
            status: 'pending',
            checked_in: false,
          };

          let { error } = await supabase.from('guestlists').insert(extendedPayload);
          if (error && (error.code === '42703' || String(error.message || '').includes('column'))) {
            const retry = await supabase.from('guestlists').insert(basePayload);
            error = retry.error;
          }
          if (error) throw error;
          addLog(`Guest synced to Supabase: ${newGuest.name}`);
        } catch (err) {
          console.error('Supabase write guest failed:', err);
        }
      }
    }

    setName('');
    setAdditionalCount(0);
    setEmail('');
    setPhone('');

    addLog(
      `Added "${newGuest.name}" (${newGuest.access_type}) to ${
        isMasterVipMode ? 'Master VIP / Advance List' : activeShow?.name || 'guest list'
      }`
    );
    triggerNotification(
      isMasterVipMode ? 'Added to Master VIP / Advance List' : 'Guest added to door list!'
    );
  };

  const handleToggleCheckIn = async (guest: GuestListItem) => {
    const nextCheckedIn = !(guest.checked_in || guest.status === 'checked_in');
    const checkedInAt = nextCheckedIn ? new Date().toISOString() : undefined;
    const nextStatus = nextCheckedIn ? 'checked_in' : guest.confirmed_sent || guest.pass_sent_at ? 'sent' : 'pending';

    const updated = guestList.map((item) =>
      item.id === guest.id
        ? {
            ...item,
            checked_in: nextCheckedIn,
            checked_in_at: checkedInAt,
            status: nextStatus,
          }
        : item
    );

    saveGuestListForTarget(activeListId, updated);

    if (!isMasterVipMode) {
      const supabase = getSupabase();
      if (supabase && navigator.onLine) {
        try {
          const { error } = await supabase
            .from('guestlists')
            .update({
              status: nextStatus,
              checked_in: nextCheckedIn,
              checked_in_at: checkedInAt || null,
            })
            .eq('id', guest.id);
          if (error && (error.code === '42703' || String(error.message || '').includes('column'))) {
            await supabase
              .from('guestlists')
              .update({
                checked_in: nextCheckedIn,
                checked_in_at: checkedInAt || null,
              })
              .eq('id', guest.id);
          }
        } catch {
          // Safe local persistence if remote column isn't present
        }
      }
    }

    triggerNotification(
      nextCheckedIn ? `✓ ${guest.name} checked in` : `Reset check-in for ${guest.name}`
    );
  };

  const handleDoorTokenCheckIn = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = doorScanInput.trim();
    if (!raw) return;

    setIsVerifyingDoorScan(true);
    setDoorScanResult(null);

    try {
      // Try authoritative server verification first when linked to a show
      if (!isMasterVipMode && navigator.onLine) {
        const res = await authFetch('/api/guestlist/verify-checkin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            showId: activeListId,
            bandId: resolvedBandId,
            qrInput: raw,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 409) {
          setDoorScanResult({ valid: false, message: data.message || 'Pass already checked in — reuse blocked.' });
          triggerNotification(data.message || 'Pass already checked in');
          return;
        }
        if (res.ok && data.valid && data.guest) {
          const nowIso = data.guest.checked_in_at || new Date().toISOString();
          const updated = guestList.map((item) =>
            item.id === data.guest.id
              ? { ...item, checked_in: true, status: 'checked_in', checked_in_at: nowIso }
              : item
          );
          saveGuestListForTarget(activeListId, updated);
          setDoorScanInput('');
          setDoorScanResult({ valid: true, message: data.message || `${data.guest.name} verified & checked in.` });
          triggerNotification(data.message || `${data.guest.name} checked in!`);
          return;
        }
      }

      // Local verification & reuse check (for offline or Master VIP or newly staged tokens)
      const localCheck = verifyAndCheckInGuestPassLocal(guestList, raw, activeListId);
      setDoorScanResult({ valid: localCheck.valid, message: localCheck.message });
      triggerNotification(localCheck.message);

      if (localCheck.valid && localCheck.guest) {
        saveGuestListForTarget(activeListId, localCheck.updatedGuests);
        setDoorScanInput('');
        if (!isMasterVipMode) {
          const supabase = getSupabase();
          if (supabase && navigator.onLine) {
            await supabase
              .from('guestlists')
              .update({
                status: 'checked_in',
                checked_in: true,
                checked_in_at: localCheck.guest.checked_in_at,
              })
              .eq('id', localCheck.guest.id);
          }
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to verify pass token.';
      setDoorScanResult({ valid: false, message: msg });
      triggerNotification(`Error: ${msg}`);
    } finally {
      setIsVerifyingDoorScan(false);
    }
  };

  const handleDeleteGuest = async (id: string, guestName: string) => {
    const updated = guestList.filter((g) => g.id !== id);
    saveGuestListForTarget(activeListId, updated);
    setConfirmDeleteId(null);

    if (!isMasterVipMode) {
      const supabase = getSupabase();
      if (supabase && navigator.onLine) {
        try {
          let query = supabase.from('guestlists').delete().eq('id', id);
          if (resolvedBandId) {
            query = query.eq('band_id', resolvedBandId);
          }
          const { error } = await query;
          if (error && (error.code === '42703' || String(error.message || '').includes('column'))) {
            await supabase.from('guestlists').delete().eq('id', id);
          }
        } catch (err) {
          console.error('Supabase guest deletion failed:', err);
        }
      }
    }

    addLog(`Removed guest "${guestName}" from guest list`);
    triggerNotification(`Removed ${guestName}`);
  };

  const handleCopyMasterToShow = async () => {
    if (!copyTargetShowId || masterVipList.length === 0) return;
    const targetShow = eligibleShows.find((s) => s.id === copyTargetShowId);
    if (!targetShow) return;

    const existingForShow =
      filterGuestsForBand(targetShow.guest_list, resolvedBandId).length > 0
        ? filterGuestsForBand(targetShow.guest_list, resolvedBandId)
        : readScopedShowGuestlist(copyTargetShowId, resolvedBandId);

    const { merged, addedCount } = mergeGuestsIntoTargetList(
      existingForShow,
      masterVipList,
      resolvedBandId
    );

    saveGuestListForTarget(copyTargetShowId, merged);

    if (addedCount > 0) {
      const newlyAdded = merged.slice(existingForShow.length);
      const supabase = getSupabase();
      if (supabase && navigator.onLine) {
        try {
          const rows = newlyAdded.map((g) => ({
            id: g.id,
            show_id: copyTargetShowId,
            ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
            name: g.name,
            additional_count: g.additional_count,
            access_type: g.access_type,
            ...(g.added_by ? { added_by: g.added_by } : {}),
            email: g.email || null,
            phone: g.phone || null,
            checked_in: false,
            confirmed_sent: Boolean(g.confirmed_sent),
          }));
          const { error } = await supabase.from('guestlists').insert(rows);
          if (error && (error.code === '42703' || String(error.message || '').includes('column'))) {
            const baseRows = newlyAdded.map((g) => ({
              id: g.id,
              show_id: copyTargetShowId,
              name: g.name,
              additional_count: g.additional_count,
              access_type: g.access_type,
              email: g.email || null,
              phone: g.phone || null,
              confirmed_sent: Boolean(g.confirmed_sent),
            }));
            await supabase.from('guestlists').insert(baseRows);
          }
        } catch (err) {
          console.error('Supabase copy master VIP failed:', err);
        }
      }
    }

    setActiveListId(copyTargetShowId);
    const label = targetShow.festival_name || targetShow.name;
    triggerNotification(
      addedCount > 0
        ? `Copied ${addedCount} Master VIP ${addedCount === 1 ? 'entry' : 'entries'} to ${label}`
        : `All Master VIP guests are already on ${label}`
    );
    addLog(`Copied ${addedCount} guests from Master VIP to ${label}`);
  };

  const handleCopyForDoor = async () => {
    const listTitle = isMasterVipMode
      ? 'MASTER VIP / ADVANCE LIST'
      : activeShow?.festival_name || activeShow?.name || 'SHOW GUEST LIST';
    const text = formatGuestListForDoorClipboard({
      bandName: resolvedBandName,
      listTitle,
      dateLabel: activeShow?.date,
      guests: guestList,
      compCap,
    });

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedDoorList(true);
      setTimeout(() => setCopiedDoorList(false), 2000);
      triggerNotification('Formatted alphabetical door list copied to clipboard!');
    } catch {
      triggerNotification('Unable to access clipboard — copy manually from Door View');
    }
  };

  const activeTransmitShowMeta = useMemo(
    () =>
      resolveGuestPassShowMeta({
        activeShow,
        guest: selectedGuest,
        eligibleShows,
        isMasterVipMode,
      }),
    [activeShow, selectedGuest, eligibleShows, isMasterVipMode]
  );

  const activeTransmitToken = useMemo(() => {
    if (!selectedGuest) return '';
    return selectedGuest.pass_token || generateGuestPassToken(selectedGuest.id, activeTransmitShowMeta.showId);
  }, [selectedGuest, activeTransmitShowMeta.showId]);

  const activeTransmitQrPayload = useMemo(() => {
    if (!selectedGuest || !activeTransmitToken) return '';
    const emailCheck = validateGuestDispatchEmail(testEmail);
    return buildGuestPassQrPayload({
      guestId: selectedGuest.id,
      showId: activeTransmitShowMeta.showId,
      passToken: activeTransmitToken,
      bandName: resolvedBandName,
      guestName: selectedGuest.name,
      showDate: activeTransmitShowMeta.showDate,
      venueName: activeTransmitShowMeta.venueName,
      passType: normalizeGuestPassTier(selectedGuest.access_type),
      email: emailCheck.valid ? emailCheck.cleanEmail : undefined,
    });
  }, [selectedGuest, activeTransmitToken, activeTransmitShowMeta, resolvedBandName, testEmail]);

  const handleOpenTransmit = (guest: GuestListItem, medium: 'email' | 'sms') => {
    const showMeta = resolveGuestPassShowMeta({
      activeShow,
      guest,
      eligibleShows,
      isMasterVipMode,
    });
    const ensuredToken = guest.pass_token || generateGuestPassToken(guest.id, showMeta.showId);
    const hydratedGuest: GuestListItem =
      guest.pass_token === ensuredToken
        ? guest
        : { ...guest, pass_token: ensuredToken, show_id: guest.show_id || (showMeta.isLinkedToShow ? showMeta.showId : undefined) };

    if (!guest.pass_token) {
      const updated = guestList.map((item) => (item.id === guest.id ? hydratedGuest : item));
      saveGuestListForTarget(activeListId, updated);
    }

    setSelectedGuest(hydratedGuest);
    setTransmitMedium(medium);
    setTestEmail(guest.email || '');
    setTestPhone(guest.phone || '');
    setIsTransmitting(false);
    setTransmitSuccess(false);
    setTransmitStatusNote('');
    if (medium === 'email' && guest.email) {
      const check = validateGuestDispatchEmail(guest.email);
      setTransmitError(check.valid ? '' : check.error || '');
    } else {
      setTransmitError('');
    }
  };

  const triggerTransmit = async () => {
    if (!selectedGuest) return;
    setTransmitError('');

    const showMeta = activeTransmitShowMeta;
    const passToken = activeTransmitToken || generateGuestPassToken(selectedGuest.id, showMeta.showId);

    if (transmitMedium === 'email') {
      const emailCheck = validateGuestDispatchEmail(testEmail);
      if (!emailCheck.valid) {
        const msg = emailCheck.error || 'Enter a valid guest email address.';
        setTransmitError(msg);
        triggerNotification(msg);
        return;
      }
    } else if (!testPhone.trim() || testPhone.replace(/\D/g, '').length < 7) {
      const msg = 'Enter a valid mobile phone number before dispatching an SMS pass.';
      setTransmitError(msg);
      triggerNotification(msg);
      return;
    }

    setIsTransmitting(true);

    let sendSuccess = true;
    let statusNote = '';
    const sentAtIso = new Date().toISOString();
    const cleanRecipientEmail = transmitMedium === 'email' ? testEmail.trim() : selectedGuest.email;
    const cleanRecipientPhone = transmitMedium === 'sms' ? testPhone.trim() : selectedGuest.phone;

    try {
      // Persist unique pass token + sent status to Supabase guestlists table
      if (!isMasterVipMode && showMeta.isLinkedToShow) {
        const supabase = getSupabase();
        if (supabase && navigator.onLine) {
          const fullPatch: Record<string, any> = {
            pass_token: passToken,
            pass_sent_at: sentAtIso,
            status: selectedGuest.checked_in ? 'checked_in' : 'sent',
            confirmed_sent: true,
            confirmed_sent_at: sentAtIso,
            confirmed_sent_via: transmitMedium,
            ...(cleanRecipientEmail ? { email: cleanRecipientEmail } : {}),
            ...(cleanRecipientPhone ? { phone: cleanRecipientPhone } : {}),
          };
          const { error: sbErr } = await supabase
            .from('guestlists')
            .update(fullPatch)
            .eq('id', selectedGuest.id);

          if (sbErr && (sbErr.code === '42703' || String(sbErr.message || '').includes('column'))) {
            await supabase
              .from('guestlists')
              .update({
                confirmed_sent: true,
                confirmed_sent_at: sentAtIso,
                confirmed_sent_via: transmitMedium,
                ...(cleanRecipientEmail ? { email: cleanRecipientEmail } : {}),
                ...(cleanRecipientPhone ? { phone: cleanRecipientPhone } : {}),
              })
              .eq('id', selectedGuest.id);
          }
        }
      }

      if (transmitMedium === 'email') {
        const response = await authFetch('/api/emails/guestlist', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            bandId: resolvedBandId,
            guestId: selectedGuest.id,
            showId: showMeta.showId,
            passToken,
            email: cleanRecipientEmail,
            guestName: selectedGuest.name,
            bandName: resolvedBandName,
            showDate: showMeta.showDate,
            venueName: showMeta.venueName,
            passType: normalizeGuestPassTier(selectedGuest.access_type),
            additionalCount: selectedGuest.additional_count || 0,
          }),
        });

        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(result.error?.message || result.error || 'Failed to dispatch guestlist email.');
        }
        if (result.simulated) {
          statusNote = 'Token persisted to Supabase (email provider in simulation mode).';
        }
      } else {
        const response = await authFetch('/api/guestlist/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            bandId: resolvedBandId,
            guestId: selectedGuest.id,
            showId: showMeta.showId,
            passToken,
            medium: 'sms',
            phone: cleanRecipientPhone,
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(result.error?.message || result.error || 'Failed to dispatch SMS access pass.');
        }
        statusNote = 'Pass token persisted for SMS handoff.';
      }
    } catch (e: any) {
      console.error('Access pass dispatch error:', e);
      const errMsg = e?.message || 'Unable to dispatch access pass.';
      setTransmitError(errMsg);
      triggerNotification(`Error: ${errMsg}`);
      sendSuccess = false;
    }

    setIsTransmitting(false);

    if (sendSuccess && selectedGuest) {
      setTransmitSuccess(true);
      setTransmitStatusNote(statusNote);
      const updatedGuest: GuestListItem = {
        ...selectedGuest,
        pass_token: passToken,
        pass_sent_at: sentAtIso,
        status: selectedGuest.checked_in ? 'checked_in' : 'sent',
        confirmed_sent: true,
        confirmed_sent_at: sentAtIso,
        confirmed_sent_via: transmitMedium,
        email: cleanRecipientEmail,
        phone: cleanRecipientPhone,
      };
      setSelectedGuest(updatedGuest);
      const updatedList = guestList.map((g) => (g.id === selectedGuest.id ? updatedGuest : g));
      saveGuestListForTarget(activeListId, updatedList);
      addLog(`Dispatched ${passToken} via ${transmitMedium.toUpperCase()} to "${selectedGuest.name}"`);
      triggerNotification(
        statusNote
          ? `Entry Pass token saved — ${statusNote}`
          : 'Entry Pass & QR token dispatched successfully!'
      );
    }
  };

  // Segmented bar styling by comp allotment status
  const activeSegments = Math.max(
    stats.totalHeadcount > 0 ? 1 : 0,
    Math.round((stats.percentUsed / 100) * 20)
  );
  const hudAccentBorder =
    stats.status === 'over'
      ? 'border-rose-500/50'
      : stats.status === 'warning'
      ? 'border-amber-500/45'
      : 'border-emerald-500/35';
  const segmentActiveClass =
    stats.status === 'over'
      ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]'
      : stats.status === 'warning'
      ? 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.55)]'
      : 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.55)]';
  const statusPillClass =
    stats.status === 'over'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/45'
      : stats.status === 'warning'
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/45'
      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/45';

  const currentListLabel = isMasterVipMode
    ? 'MASTER VIP / ADVANCE LIST'
    : `${activeShow?.date || ''} · ${activeShow?.festival_name || activeShow?.name || 'Show'}`;

  return (
    <div
      className={`${
        embedded ? 'bg-[#06070a]' : 'bg-[#06070a] min-h-screen pb-24'
      } text-zinc-100 flex flex-col font-sans relative`}
    >
      {/* Compact standalone bar only when NOT embedded inside the accordion */}
      {!embedded && (
        <div className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3 bg-[#090b11]/95 backdrop-blur border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-[#111521] border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700 transition-colors cursor-pointer shrink-0"
              aria-label="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-display font-black uppercase tracking-widest text-white truncate">
                Guest List Manager
              </h1>
              <p className="text-[10px] font-mono text-zinc-400 truncate">
                {resolvedBandName} · Door &amp; VIP Allocations
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsDoorViewOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-purple-500/15 border border-purple-500/40 text-purple-300 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1.5 hover:bg-purple-500/25 transition-colors cursor-pointer shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Door View</span>
          </button>
        </div>
      )}

      <div className="p-3.5 sm:p-4 space-y-3.5">
        {/* UNIFIED SELECTOR + MASTER VIP FALLBACK CARD */}
        <div className="bg-[#0b0d14] border border-zinc-800/90 rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="guestlist-target-select"
              className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5"
            >
              <Ticket className="w-3.5 h-3.5 text-purple-400" />
              <span>GUEST LIST TARGET</span>
            </label>
            <span className="text-[9.5px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#111521] border border-zinc-800 text-zinc-400 truncate max-w-[170px]">
              {resolvedBandName}
            </span>
          </div>

          <select
            id="guestlist-target-select"
            value={activeListId}
            onChange={(e) => {
              const nextVal = e.target.value;
              userSelectedVipRef.current = nextVal === MASTER_VIP_LIST_ID;
              setActiveListId(nextVal);
              setSearchQuery('');
              setConfirmDeleteId(null);
            }}
            className="w-full bg-[#111521] border border-zinc-800 focus:border-purple-500/70 rounded-xl px-3 py-2.5 pr-6 text-xs text-white font-medium focus:outline-none truncate cursor-pointer"
          >
            <option value={MASTER_VIP_LIST_ID}>
              ★ MASTER VIP / ADVANCE LIST ({masterVipList.length}{' '}
              {masterVipList.length === 1 ? 'entry' : 'entries'})
            </option>
            {eligibleShows.map((s, sIdx) => {
              const count = filterGuestsForBand(s.guest_list, resolvedBandId).length;
              return (
                <option key={`${s.id}-${sIdx}`} value={s.id}>
                  {s.date} · {s.festival_name || s.name} ({count}{' '}
                  {count === 1 ? 'entry' : 'entries'})
                </option>
              );
            })}
          </select>

          {eligibleShows.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-purple-950/20 border border-purple-500/30 text-[10.5px] font-mono text-purple-200">
              <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span>
                No shows scheduled yet — pre-stage VIPs &amp; comps here and copy into any show in 1 tap once booked.
              </span>
            </div>
          ) : isMasterVipMode && masterVipList.length > 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 border-t border-zinc-800/80">
              <div className="flex-1 min-w-0">
                <select
                  aria-label="Target show for Master VIP copy"
                  value={copyTargetShowId}
                  onChange={(e) => setCopyTargetShowId(e.target.value)}
                  className="w-full bg-[#090b11] border border-zinc-800 rounded-lg px-2.5 py-1.5 pr-6 text-[11px] text-zinc-200 font-mono truncate focus:outline-none focus:border-emerald-500/60"
                >
                  {eligibleShows.map((s, idx) => (
                    <option key={`copy-${s.id}-${idx}`} value={s.id}>
                      Target: {s.date} · {s.festival_name || s.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleCopyMasterToShow}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/45 text-emerald-300 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                <span>Copy {masterVipList.length} to Show</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : null}
        </div>

        {/* DOOR ALLOCATION TELEMETRY HUD */}
        <div
          className={`bg-[#0b0d14] border ${hudAccentBorder} rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-[0_0_24px_rgba(0,0,0,0.45)] transition-colors`}
        >
          <div className="grid grid-cols-3 gap-2">
            {/* TOTAL HEADCOUNT */}
            <div className="bg-[#07090e] border border-zinc-800/80 rounded-xl px-2.5 py-2.5 flex flex-col justify-between">
              <span className="text-[9px] font-mono uppercase tracking-widest text-zinc-400">
                TOTAL HEADCOUNT
              </span>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-xl font-display font-black text-white leading-none">
                  {stats.totalHeadcount}
                </span>
                <span className="text-[9.5px] font-mono text-zinc-500">
                  ({stats.records})
                </span>
              </div>
            </div>

            {/* CHECKED IN */}
            <div className="bg-[#07090e] border border-zinc-800/80 rounded-xl px-2.5 py-2.5 flex flex-col justify-between">
              <span className="text-[9px] font-mono uppercase tracking-widest text-zinc-400">
                CHECKED IN
              </span>
              <div className="flex items-baseline gap-1 mt-1">
                <span className="text-xl font-display font-black text-emerald-400 leading-none">
                  {stats.checkedInHeadcount}
                </span>
                <span className="text-[9.5px] font-mono text-zinc-500">
                  / {stats.totalHeadcount}
                </span>
              </div>
            </div>

            {/* COMP ALLOTMENT CAP */}
            <div className="bg-[#07090e] border border-zinc-800/80 rounded-xl px-2.5 py-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-mono uppercase tracking-widest text-zinc-400 truncate">
                  COMP CAP
                </span>
                {!isEditingCap && (
                  <button
                    type="button"
                    onClick={() => {
                      setCapDraft(String(compCap));
                      setIsEditingCap(true);
                    }}
                    className="text-[9px] font-mono text-purple-400 hover:text-purple-300 uppercase cursor-pointer"
                  >
                    Edit
                  </button>
                )}
              </div>
              {isEditingCap ? (
                <div className="flex items-center gap-1 mt-1">
                  <input
                    type="number"
                    min={1}
                    max={999}
                    aria-label="Comp allotment cap"
                    value={capDraft}
                    onChange={(e) => setCapDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveCap();
                      }
                    }}
                    className="w-12 bg-[#111521] border border-purple-500/60 rounded px-1.5 py-0.5 text-xs font-mono font-bold text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveCap()}
                    className="px-1.5 py-0.5 rounded bg-emerald-500 text-black font-mono font-bold text-[9px] uppercase cursor-pointer"
                  >
                    Set
                  </button>
                </div>
              ) : (
                <div className="flex items-baseline gap-1 mt-1">
                  <span className="text-xl font-display font-black text-purple-300 leading-none">
                    {stats.compCap}
                  </span>
                  <span className="text-[9.5px] font-mono text-zinc-500">max</span>
                </div>
              )}
            </div>
          </div>

          {/* Segmented Comp Allotment Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono">
              <span className="text-zinc-400 uppercase tracking-wider truncate">
                DOOR ALLOCATION · {stats.totalHeadcount} / {stats.compCap} HEAD
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border font-bold uppercase tracking-wider shrink-0 ${statusPillClass}`}
              >
                {stats.status === 'over'
                  ? `+${stats.overCapBy} OVER CAP`
                  : stats.status === 'warning'
                  ? `${stats.remainingCap} LEFT · NEAR CAP`
                  : `${stats.remainingCap} SLOTS LEFT`}
              </span>
            </div>

            <div
              className="grid grid-cols-20 gap-1 p-1 rounded-lg bg-[#06070b] border border-zinc-800/90"
              role="progressbar"
              aria-valuenow={stats.totalHeadcount}
              aria-valuemin={0}
              aria-valuemax={stats.compCap}
            >
              {Array.from({ length: 20 }).map((_, idx) => (
                <div
                  key={idx}
                  className={`h-2 rounded-[2px] transition-all duration-300 ${
                    idx < activeSegments ? segmentActiveClass : 'bg-zinc-900'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* HUD Utility Bar: COPY FOR DOOR & DOOR VIEW */}
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={handleCopyForDoor}
              className={`py-2 px-3 rounded-xl border font-mono font-bold text-[10.5px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                copiedDoorList
                  ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-300'
                  : 'bg-[#111521] border-zinc-800 hover:border-cyan-500/50 text-zinc-200 hover:text-cyan-300'
              }`}
            >
              {copiedDoorList ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>COPIED FOR DOOR</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-cyan-400" />
                  <span>COPY FOR DOOR</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsDoorViewOpen(true)}
              className="py-2 px-3 rounded-xl border border-purple-500/40 bg-purple-500/15 hover:bg-purple-500/25 text-purple-200 font-mono font-bold text-[10.5px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-[0_0_16px_rgba(168,85,247,0.16)]"
            >
              <Maximize2 className="w-3.5 h-3.5 text-purple-300" />
              <span>DOOR VIEW</span>
            </button>
          </div>
        </div>

        {/* TWO-ROW MOBILE GUEST COMPOSER */}
        <form
          onSubmit={handleAddGuest}
          className="bg-[#090b11] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-300 flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
              <span>ADD TO {isMasterVipMode ? 'MASTER VIP LIST' : 'DOOR LIST'}</span>
            </span>
            <button
              type="button"
              onClick={() => setShowContactFields((prev) => !prev)}
              className="text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 hover:text-cyan-300 cursor-pointer"
            >
              {showContactFields ? '− Hide Contact' : '+ Email / SMS'}
            </button>
          </div>

          {/* Row 1: Guest full name + (+0/+1/+2/+3 stepper) + glowing emerald + ADD */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="Guest full name..."
              aria-label="Guest full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="flex-1 min-w-0 bg-[#111521] border border-zinc-800 focus:border-emerald-400/70 rounded-xl px-3 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none"
            />

            <div className="flex items-center gap-2 shrink-0">
              <div
                role="group"
                aria-label="Additional guests count"
                className="inline-flex items-center bg-[#111521] border border-zinc-800 rounded-xl p-0.5"
              >
                {PLUS_COUNT_OPTIONS.map((countVal) => {
                  const active = additionalCount === countVal;
                  return (
                    <button
                      key={countVal}
                      type="button"
                      onClick={() => setAdditionalCount(countVal)}
                      className={`px-2.5 py-2 rounded-lg text-[10.5px] font-mono font-bold transition-all cursor-pointer ${
                        active
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/60 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                          : 'text-zinc-400 hover:text-white border border-transparent'
                      }`}
                    >
                      +{countVal}
                    </button>
                  );
                })}
              </div>

              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer shadow-[0_0_18px_rgba(16,185,129,0.35)] active:scale-95 transition-all shrink-0"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>ADD</span>
              </button>
            </div>
          </div>

          {/* Row 2: Tappable Pass Tier Pills + Optional Added-By Member Selector */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {GUEST_TIER_ORDER.map((tierKey) => {
                const meta = GUEST_TIER_META[tierKey];
                const isSelected = accessType === tierKey;
                return (
                  <button
                    key={tierKey}
                    type="button"
                    onClick={() => setAccessType(tierKey)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                      isSelected ? meta.activeButtonClass : meta.inactiveButtonClass
                    }`}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>

            {bandRosterNames.length > 0 ? (
              <select
                aria-label="Added by band member"
                value={addedBy}
                onChange={(e) => setAddedBy(e.target.value)}
                className="bg-[#111521] border border-zinc-800 focus:border-purple-500/60 rounded-lg px-2.5 py-1.5 pr-6 text-[10.5px] font-mono text-zinc-200 focus:outline-none truncate sm:max-w-[180px]"
              >
                <option value="">Added by (Optional)</option>
                {bandRosterNames.map((memberName) => (
                  <option key={memberName} value={memberName}>
                    Added by: {memberName}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                aria-label="Added by member"
                placeholder="Added by (optional)..."
                value={addedBy}
                onChange={(e) => setAddedBy(e.target.value)}
                className="bg-[#111521] border border-zinc-800 focus:border-purple-500/60 rounded-lg px-2.5 py-1.5 text-[10.5px] font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none sm:max-w-[180px]"
              />
            )}
          </div>

          {/* Collapsible Email / SMS Contact Drawer */}
          {showContactFields && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-zinc-800/80">
              <input
                type="email"
                placeholder="Guest email (optional, for QR pass)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[#111521] border border-zinc-800 rounded-xl px-3 py-2 text-[11px] font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500/60"
              />
              <input
                type="tel"
                placeholder="Guest phone (optional, for SMS pass)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full bg-[#111521] border border-zinc-800 rounded-xl px-3 py-2 text-[11px] font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500/60"
              />
            </div>
          )}
        </form>

        {/* GUEST ROSTER & CHECK-IN LIST */}
        <div className="bg-[#0b0d14] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[10.5px] font-mono font-black uppercase tracking-widest text-zinc-200">
                DOOR ROSTER ({filteredGuests.length})
              </span>
            </div>

            <div className="inline-flex items-center bg-[#06070b] border border-zinc-800 rounded-lg p-0.5 text-[9.5px] font-mono uppercase">
              {(['all', 'pending', 'checked_in'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                    statusFilter === tab
                      ? 'bg-purple-500/20 text-purple-200 border border-purple-500/40'
                      : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                  }`}
                >
                  {tab === 'all' ? 'All' : tab === 'pending' ? 'Waiting' : 'Checked In'}
                </button>
              ))}
            </div>
          </div>

          {guestList.length > 0 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search by guest, pass tier, or band member..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-[#111521] border border-zinc-800 focus:border-purple-500/60 rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder-zinc-500 focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
            {guestList.length === 0 ? (
              <div className="p-5 rounded-xl border border-dashed border-zinc-800 bg-[#07090e] text-center space-y-1.5">
                <p className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-300">
                  {isMasterVipMode
                    ? 'Master VIP / Advance List Ready'
                    : 'No Guests Registered For This Show Yet'}
                </p>
                <p className="text-[10.5px] font-mono text-zinc-500 max-w-md mx-auto">
                  {isMasterVipMode
                    ? 'Add recurring industry, family, press, or crew contacts above to pre-stage them across upcoming dates.'
                    : 'Use the two-row composer above to register comps, VIP/AAA passes, press, and crew.'}
                </p>
              </div>
            ) : filteredGuests.length === 0 ? (
              <div className="py-6 text-center text-xs font-mono text-zinc-500">
                No guests match the active filter.
              </div>
            ) : (
              filteredGuests.map((g, idx) => {
                const tier = normalizeGuestPassTier(g.access_type);
                const tierMeta = GUEST_TIER_META[tier];
                const isDeleteArmed = confirmDeleteId === g.id;

                return (
                  <div
                    key={`${g.id}-${idx}`}
                    className={`relative rounded-xl border overflow-hidden transition-all ${
                      g.checked_in
                        ? 'bg-emerald-950/15 border-emerald-500/35'
                        : 'bg-[#10141f] border-zinc-800/90 hover:border-zinc-700'
                    }`}
                  >
                    {/* 3px tier-colored left accent rail */}
                    <div className={`absolute left-0 top-0 bottom-0 w-[3px] ${tierMeta.railClass}`} />

                    <div className="pl-3.5 pr-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-white tracking-tight truncate max-w-[200px] sm:max-w-none">
                            {g.name}
                          </span>
                          {g.additional_count > 0 && (
                            <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
                              +{g.additional_count}
                            </span>
                          )}
                          <span
                            className={`text-[9.5px] font-mono font-extrabold px-2 py-0.5 rounded-md border uppercase tracking-wider ${tierMeta.pillClass}`}
                          >
                            {tierMeta.label}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-mono text-zinc-400">
                          {g.added_by && (
                            <span className="text-zinc-300">
                              Added by <span className="text-purple-300 font-semibold">{g.added_by}</span>
                            </span>
                          )}
                          {g.email && <span className="truncate max-w-[165px]">✉ {g.email}</span>}
                          {g.phone && <span>📱 {g.phone}</span>}
                          {g.confirmed_sent && (
                            <span className="text-emerald-400 font-semibold inline-flex items-center gap-1">
                              <Check className="w-3 h-3" />
                              Pass sent ({g.confirmed_sent_via?.toUpperCase()})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenTransmit(g, 'email')}
                          title="Send QR Access Pass via Email"
                          className={`p-1.5 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                            g.confirmed_sent && g.confirmed_sent_via === 'email'
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-[#090b11] border-zinc-800 text-zinc-400 hover:border-cyan-500/50 hover:text-cyan-300'
                          }`}
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenTransmit(g, 'sms')}
                          title="Send QR Access Pass via SMS"
                          className={`p-1.5 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                            g.confirmed_sent && g.confirmed_sent_via === 'sms'
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-[#090b11] border-zinc-800 text-zinc-400 hover:border-cyan-500/50 hover:text-cyan-300'
                          }`}
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </button>

                        {/* 1-tap Check-In toggle */}
                        <button
                          type="button"
                          onClick={() => handleToggleCheckIn(g)}
                          className={`px-2.5 py-1.5 rounded-lg border font-mono font-black text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-all ${
                            g.checked_in
                              ? 'bg-emerald-500 text-black border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                              : 'bg-[#090b11] border-zinc-700 text-zinc-200 hover:border-emerald-400/70 hover:text-emerald-300'
                          }`}
                        >
                          <ClipboardCheck className="w-3 h-3" />
                          <span>{g.checked_in ? 'CHECKED IN' : 'CHECK IN'}</span>
                        </button>

                        {/* Inline 2-tap delete confirmation */}
                        {isDeleteArmed ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteGuest(g.id, g.name)}
                              className="px-2 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-mono font-black text-[9.5px] uppercase cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              aria-label="Cancel delete"
                              className="p-1.5 rounded-lg bg-[#090b11] border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(g.id)}
                            aria-label={`Remove ${g.name}`}
                            title="Remove guest"
                            className="p-1.5 rounded-lg bg-[#090b11] border border-zinc-800 text-zinc-500 hover:text-rose-400 hover:border-rose-500/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* HIGH-CONTRAST MOBILE DOOR VIEW MODAL */}
      {isDoorViewOpen && (
        <div className="fixed inset-0 z-50 bg-[#050608] text-zinc-100 flex flex-col">
          <div className="px-4 py-3.5 bg-[#0b0d14] border-b border-zinc-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono font-black uppercase tracking-widest px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/40">
                  DOOR CHECK-IN MODE
                </span>
                <span className="text-xs font-mono font-bold text-emerald-400">
                  {stats.checkedInHeadcount} / {stats.totalHeadcount} IN
                </span>
              </div>
              <h2 className="text-sm font-display font-black uppercase tracking-wide text-white truncate mt-1">
                {resolvedBandName} · {currentListLabel}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setIsDoorViewOpen(false)}
              className="px-3 py-2 rounded-xl bg-[#161b28] border border-zinc-700 text-xs font-mono font-bold uppercase text-white hover:bg-zinc-800 cursor-pointer shrink-0 flex items-center gap-1"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>

          {/* Search, QR Token Verify & Filter Controls */}
          <div className="p-3.5 bg-[#090b11] border-b border-zinc-800/80 space-y-2.5">
            <form onSubmit={handleDoorTokenCheckIn} className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <QrCode className="w-4 h-4 text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Scan or paste guest pass token / QR URL..."
                  value={doorScanInput}
                  onChange={(e) => setDoorScanInput(e.target.value)}
                  className="w-full bg-[#090a0f] border border-emerald-500/40 focus:border-emerald-400 rounded-xl py-2.5 pl-9 pr-3 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isVerifyingDoorScan || !doorScanInput.trim()}
                className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-black text-[11px] uppercase tracking-wider cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isVerifyingDoorScan ? 'VERIFYING...' : 'VERIFY QR'}
              </button>
            </form>

            {doorScanResult && (
              <div
                className={`p-2.5 rounded-xl border text-xs font-mono flex items-center gap-2 ${
                  doorScanResult.valid
                    ? 'bg-emerald-950/35 border-emerald-500/50 text-emerald-300'
                    : 'bg-rose-950/35 border-rose-500/50 text-rose-300'
                }`}
              >
                {doorScanResult.valid ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{doorScanResult.message}</span>
              </div>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search guest at door..."
                value={doorSearchQuery}
                onChange={(e) => setDoorSearchQuery(e.target.value)}
                className="w-full bg-[#111521] border border-zinc-700 focus:border-emerald-400 rounded-xl py-3 pl-10 pr-4 text-sm text-white placeholder-zinc-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5">
                {(['all', 'pending', 'checked_in'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setDoorStatusFilter(tab)}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-mono font-bold uppercase cursor-pointer ${
                      doorStatusFilter === tab
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-[#111521] border-zinc-800 text-zinc-400'
                    }`}
                  >
                    {tab === 'all'
                      ? `All (${guestList.length})`
                      : tab === 'pending'
                      ? `Waiting (${stats.pendingRecords})`
                      : `In (${stats.checkedInRecords})`}
                  </button>
                ))}
              </div>
              <span className="text-[10.5px] font-mono text-zinc-400">
                {stats.checkedInPercent}% arrived
              </span>
            </div>
          </div>

          {/* Oversized Door Check-In Rows */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
            {doorFilteredGuests.length === 0 ? (
              <div className="py-12 text-center text-sm font-mono text-zinc-500">
                No matching guests in door list.
              </div>
            ) : (
              doorFilteredGuests.map((g, idx) => {
                const tier = normalizeGuestPassTier(g.access_type);
                const tierMeta = GUEST_TIER_META[tier];
                return (
                  <div
                    key={`door-${g.id}-${idx}`}
                    className={`relative rounded-2xl border overflow-hidden p-3.5 pl-4 flex items-center justify-between gap-3 ${
                      g.checked_in
                        ? 'bg-emerald-950/25 border-emerald-500/50'
                        : 'bg-[#10141f] border-zinc-700'
                    }`}
                  >
                    <div className={`absolute left-0 top-0 bottom-0 w-1 ${tierMeta.railClass}`} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-black text-white truncate">{g.name}</span>
                        {g.additional_count > 0 && (
                          <span className="text-xs font-mono font-black px-2 py-0.5 rounded-md bg-cyan-500/20 text-cyan-200 border border-cyan-400/50">
                            +{g.additional_count}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span
                          className={`px-2 py-0.5 rounded border font-bold uppercase ${tierMeta.pillClass}`}
                        >
                          {tierMeta.label}
                        </span>
                        {g.added_by && (
                          <span className="text-zinc-400">via {g.added_by}</span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleCheckIn(g)}
                      className={`min-w-[122px] py-3 px-4 rounded-xl border font-mono font-black text-xs uppercase tracking-wider cursor-pointer transition-all shrink-0 ${
                        g.checked_in
                          ? 'bg-emerald-500 text-black border-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.45)]'
                          : 'bg-[#182032] text-white border-zinc-600 hover:border-emerald-400'
                      }`}
                    >
                      {g.checked_in ? '✓ CHECKED IN' : 'CHECK IN'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* DISPATCH / TRANSMIT ENTRY PASS MODAL */}
      {selectedGuest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm overflow-y-auto">
          <div className="bg-[#090a0f] border border-emerald-500/40 rounded-3xl w-full max-w-sm overflow-hidden shadow-[0_0_55px_rgba(16,185,129,0.18),0_0_28px_rgba(139,92,246,0.16)] flex flex-col relative text-left p-5 space-y-4 my-auto">
            <div className="flex justify-between items-center border-b border-zinc-800/80 pb-2.5">
              <span className="text-[10.5px] font-mono text-emerald-400 font-black tracking-widest uppercase flex items-center gap-1.5">
                <Ticket className="w-4 h-4" />
                TRANSMIT ACCESS PASS
              </span>
              <button
                type="button"
                onClick={() => setSelectedGuest(null)}
                aria-label="Close Transmit Access Pass modal"
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#0d1018] border border-violet-500/25 rounded-2xl p-4 space-y-4 relative overflow-hidden flex flex-col items-center text-center shadow-inner">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-400 via-teal-400 to-violet-500" />

              <div className="w-full flex justify-between items-center gap-2 text-[8px] font-mono text-zinc-400 uppercase tracking-widest font-black">
                <span>OFFICIAL ACCESS PASS</span>
                <span className="truncate text-violet-300">{resolvedBandName.toUpperCase()}</span>
              </div>

              <div className="bg-[#090a0f] p-3.5 rounded-xl border border-emerald-500/30 shadow-md flex flex-col items-center justify-center relative space-y-2 mt-1">
                <div
                  className="bg-white rounded-lg p-2 flex items-center justify-center shadow"
                  style={{ width: '136px', height: '136px' }}
                >
                  <QRCode
                    value={activeTransmitQrPayload || activeTransmitToken}
                    size={256}
                    level="M"
                    style={{ height: 'auto', maxWidth: '100%', width: '100%' }}
                    viewBox="0 0 256 256"
                    fgColor="#090a0f"
                    bgColor="#ffffff"
                  />
                </div>
                <span className="text-[8px] font-mono text-emerald-400 uppercase tracking-widest block font-bold select-all">
                  {activeTransmitToken}
                </span>
              </div>

              <div className="w-full space-y-3 pt-1">
                <div>
                  <h4 className="text-sm font-black uppercase text-white tracking-wide break-words">
                    {selectedGuest.name}
                  </h4>
                  <span className="text-[9px] font-mono text-emerald-300 uppercase tracking-widest bg-emerald-950/50 border border-emerald-500/35 py-0.5 px-2.5 rounded-full inline-block mt-1 font-bold">
                    {normalizeGuestPassTier(selectedGuest.access_type)}{' '}
                    {selectedGuest.additional_count > 0
                      ? `+ ${selectedGuest.additional_count} GUEST${
                          selectedGuest.additional_count > 1 ? 'S' : ''
                        }`
                      : ''}
                  </span>
                </div>

                <div className="border-t border-dashed border-zinc-800 pt-3 flex justify-between gap-3 text-left">
                  <div className="min-w-0 flex-1">
                    <span className="text-[8px] font-mono text-zinc-500 uppercase tracking-wider block">
                      VENUE / LIST
                    </span>
                    <span
                      className="text-[10px] font-sans font-bold text-zinc-200 block break-words"
                      title={activeTransmitShowMeta.venueName}
                    >
                      {activeTransmitShowMeta.venueName}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[8px] font-mono text-zinc-500 uppercase tracking-wider block">
                      GIG DATE
                    </span>
                    <span className="text-[10px] font-mono font-bold text-emerald-400">
                      {activeTransmitShowMeta.showDate}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {isTransmitting ? (
              <div className="bg-[#0d111a] border border-violet-500/30 rounded-2xl p-4 flex flex-col items-center justify-center text-center space-y-2.5">
                <div className="w-7 h-7 rounded-full border-2 border-t-emerald-400 border-zinc-800 animate-spin" />
                <div>
                  <p className="text-xs font-mono font-bold text-white uppercase tracking-widest">
                    TRANSMITTING ACCESS PASS
                  </p>
                  <p className="text-[9px] font-mono text-zinc-400 mt-1">
                    Persisting pass token &amp; dispatching credentials...
                  </p>
                </div>
              </div>
            ) : transmitSuccess ? (
              <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-2xl p-4 flex flex-col items-center justify-center text-center space-y-2">
                <CheckCircle className="w-8 h-8 text-emerald-400" />
                <div>
                  <h4 className="text-xs font-mono font-bold text-white uppercase tracking-widest">
                    TRANSMISSION SUCCESSFUL
                  </h4>
                  <p className="text-[9.5px] text-zinc-300 mt-1">
                    Pass sent to{' '}
                    <span className="font-mono text-emerald-400 font-bold break-all">
                      {transmitMedium === 'email' ? testEmail : testPhone}
                    </span>
                    .
                  </p>
                  {transmitStatusNote && (
                    <p className="text-[9px] font-mono text-violet-300 mt-1">{transmitStatusNote}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGuest(null)}
                  className="w-full mt-2 py-2 font-mono text-[10px] font-bold uppercase tracking-wider bg-emerald-500 text-black hover:bg-emerald-400 rounded-lg transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800/80 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-violet-400 flex-shrink-0 mt-0.5" />
                  <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
                    Dispatches a verifiable QR access pass linked to this show for single-use door check-in.
                  </p>
                </div>

                {transmitMedium === 'email' ? (
                  <div className="space-y-1.5">
                    <label className="text-[9.5px] font-mono text-zinc-400 font-bold uppercase tracking-wider block">
                      EMAIL RECIPIENT
                    </label>
                    <input
                      type="email"
                      value={testEmail}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTestEmail(val);
                        if (transmitError) {
                          const check = validateGuestDispatchEmail(val);
                          setTransmitError(check.valid ? '' : check.error || '');
                        }
                      }}
                      className={`w-full bg-[#111521] border text-xs text-white rounded-xl p-3 focus:outline-none font-mono ${
                        transmitError ? 'border-rose-500/70 focus:border-rose-400' : 'border-zinc-800 focus:border-emerald-400'
                      }`}
                      placeholder="guest@real-domain.com"
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-[9.5px] font-mono text-emerald-400 font-bold uppercase tracking-wider block">
                      SMS MOBILE NUMBER
                    </label>
                    <input
                      type="tel"
                      value={testPhone}
                      onChange={(e) => {
                        setTestPhone(e.target.value);
                        if (transmitError) setTransmitError('');
                      }}
                      className="w-full bg-[#111521] border border-zinc-800 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-emerald-400 font-mono"
                      placeholder="+1 (555) 234-5678"
                    />
                  </div>
                )}

                {transmitError && (
                  <div className="p-2.5 rounded-xl bg-rose-950/35 border border-rose-500/50 text-[10.5px] font-mono text-rose-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{transmitError}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={triggerTransmit}
                  className="w-full py-3 mt-1.5 text-center font-mono font-bold tracking-widest bg-gradient-to-r from-emerald-500 to-violet-500 text-black text-xs hover:brightness-110 rounded-xl transition-all cursor-pointer uppercase shadow-md active:scale-95"
                >
                  Confirm &amp; Dispatch Entry Pass
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
