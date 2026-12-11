import { useState, useEffect, useRef } from 'react';
import { TourNote, ChecklistItem, BankItem } from '../types';
import { getSupabase } from '../supabase';

interface UseTourNotesOptions {
  notes: TourNote[];
  setNotes: React.Dispatch<React.SetStateAction<TourNote[]>>;
  isOnline: boolean;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  queueOfflineAction: (type: string, action: string, payload: any) => void;
  activeBandId?: string;
  userId?: string;
}

const DEFAULT_BANK_TEMPLATES: BankItem[] = [
  { id: 'b_1', text: 'Merch inventory & gear loaded in van', priority: 'HIGH', phase: 'TRANSIT' },
  { id: 'b_2', text: 'Merch cash counted & drawer settled', priority: 'HIGH', phase: 'LOAD-OUT' },
  { id: 'b_3', text: 'Settlement report sent to tour manager', priority: 'MED', phase: 'LOAD-OUT' },
  { id: 'b_4', text: 'Door guest list sign-offs verified', priority: 'MED', phase: 'LOAD-IN' },
  { id: 'b_5', text: 'Van locks & master deadbolts check', priority: 'HIGH', phase: 'LOAD-OUT' },
];

export function resolveChecklistScopeKey(activeBandId?: string, userId?: string): string {
  const cleanBand = String(activeBandId || '').trim();
  if (cleanBand) return `band_${cleanBand}`;
  const cleanUser = String(userId || '').trim();
  if (cleanUser) return `user_${cleanUser}`;
  return 'default';
}

export function readScopedChecklistItems(scopeKey: string, activeBandId?: string): ChecklistItem[] {
  const scopedStorageKey = `nexus_core_${scopeKey}_checklist_items`;
  try {
    const saved = localStorage.getItem(scopedStorageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item: ChecklistItem) =>
            !activeBandId || !item.band_id || String(item.band_id) === String(activeBandId)
        );
      }
    }

    // One-time safe migration from legacy global key for the first active band only
    const claimedBy = localStorage.getItem('nexus_core_checklist_legacy_claimed_by');
    if (!claimedBy || claimedBy === scopeKey) {
      const legacyRaw = localStorage.getItem('nexus_core_checklist_items');
      if (legacyRaw) {
        const legacyItems = JSON.parse(legacyRaw);
        if (Array.isArray(legacyItems) && legacyItems.length > 0) {
          let legacyPriorities: Record<string, 'LOW' | 'MED' | 'HIGH'> = {};
          try {
            const pRaw = localStorage.getItem('nexus_core_checklist_priorities');
            if (pRaw) legacyPriorities = JSON.parse(pRaw);
          } catch (_) {}

          const migrated = legacyItems
            .filter(
              (item: any) =>
                !activeBandId || !item?.band_id || String(item.band_id) === String(activeBandId)
            )
            .map((item: any) => ({
              ...item,
              priority: item.priority || legacyPriorities[item.id] || 'MED',
              phase: item.phase || 'GENERAL',
              ...(activeBandId ? { band_id: activeBandId } : {}),
            }));

          localStorage.setItem('nexus_core_checklist_legacy_claimed_by', scopeKey);
          localStorage.setItem(scopedStorageKey, JSON.stringify(migrated));
          return migrated;
        }
      }
    }
  } catch (_) {}
  return [];
}

export function readScopedChecklistBank(scopeKey: string, activeBandId?: string): BankItem[] {
  const scopedBankKey = `nexus_core_${scopeKey}_checklist_bank`;
  try {
    const saved = localStorage.getItem(scopedBankKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item: BankItem) =>
            !activeBandId || !item.band_id || String(item.band_id) === String(activeBandId)
        );
      }
    }

    const claimedBy = localStorage.getItem('nexus_core_checklist_bank_claimed_by');
    if (!claimedBy || claimedBy === scopeKey) {
      const legacyRaw = localStorage.getItem('nexus_core_checklist_bank');
      if (legacyRaw) {
        const parsedLegacy = JSON.parse(legacyRaw);
        if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
          localStorage.setItem('nexus_core_checklist_bank_claimed_by', scopeKey);
          const migrated = parsedLegacy.map((item: BankItem) => ({
            ...item,
            ...(activeBandId ? { band_id: activeBandId } : {}),
          }));
          localStorage.setItem(scopedBankKey, JSON.stringify(migrated));
          return migrated;
        }
      }
    }
  } catch (_) {}

  return DEFAULT_BANK_TEMPLATES.map((item) => ({
    ...item,
    ...(activeBandId ? { band_id: activeBandId } : {}),
  }));
}

export function useTourNotes({
  notes,
  setNotes,
  isOnline,
  triggerNotification,
  addLog,
  queueOfflineAction,
  activeBandId,
  userId,
}: UseTourNotesOptions) {
  const [isNoteExpanded, setIsNoteExpanded] = useState(false);
  const [inlineNoteEditingId, setInlineNoteEditingId] = useState<string | null>(null);
  const [inlineNoteText, setInlineNoteText] = useState('');
  const [inlineNoteCategory, setInlineNoteCategory] = useState<'NOTE' | 'TASK' | 'MEETING'>('NOTE');
  const [inlineNoteTag, setInlineNoteTag] = useState('GENERAL INFO');
  const [activeNoteIndex, setActiveNoteIndex] = useState(0);
  const [isTourNotesCardCollapsed, setIsTourNotesCardCollapsed] = useState<boolean>(true);

  const NOTE_CATEGORIES = ['NOTE', 'TASK', 'MEETING', 'IMPORTANT'];
  const NOTE_STATUSES = ['ACTIVE', 'COMPLETED', 'ARCHIVED'];

  const handleNoteTouchStart = (_e: any) => {};
  const handleNoteTouchMove = (_e: any) => {};
  const handleNoteTouchEnd = (_e: any) => {};

  // Delete Note helper
  const handleDeleteNote = async (id: string) => {
    const supabase = getSupabase();
    if (supabase && isOnline) {
      addLog(`Sending delete request to Supabase notes table for ID [${id}]`);
      try {
        const { error } = await supabase.from('notes').delete().eq('id', id);
        if (error) {
          addLog(`Supabase delete error: ${error.message}`);
          queueOfflineAction('note', 'delete', { id });
        }
      } catch (_e: any) {
        addLog(`Network failed during delete note. Added to sync queue.`);
        queueOfflineAction('note', 'delete', { id });
      }
    } else {
      queueOfflineAction('note', 'delete', { id });
      addLog(`Local note removed offline.`);
    }
    setNotes(prev => prev.filter(n => n.id !== id));
    setActiveNoteIndex(0);
  };

  // Update Note helper
  const handleUpdateNote = async (id: string, updates: Partial<TourNote>) => {
    const supabase = getSupabase();
    
    // Optimistic update locally
    setNotes(prev => prev.map(n => n.id === id ? { ...n, ...updates } : n));
    addLog(`Note [${id}] updated locally.`);

    if (supabase && isOnline) {
      try {
        const dbUpdates = { ...updates };
        delete dbUpdates.band_id; // don't mutate relations just in case
        const { error } = await supabase.from('notes').update(dbUpdates).eq('id', id);
        if (error) {
          addLog(`Supabase error: ${error.message}`);
          queueOfflineAction('note', 'update', { id, ...dbUpdates });
        }
      } catch (_e: any) {
        addLog(`Note update failed networking. Queued globally.`);
        queueOfflineAction('note', 'update', { id, ...updates });
      }
    } else {
      queueOfflineAction('note', 'update', { id, ...updates });
    }
  };

  // Core Crew Checklist states (strictly scoped by activeBandId)
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false);
  const [isFlightModalOpen, setIsFlightModalOpen] = useState(false);

  const scopeKey = resolveChecklistScopeKey(activeBandId, userId);
  const loadedScopeRef = useRef<string>(scopeKey);

  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>(() =>
    readScopedChecklistItems(scopeKey, activeBandId)
  );

  const [checklistBank, setChecklistBank] = useState<BankItem[]>(() =>
    readScopedChecklistBank(scopeKey, activeBandId)
  );

  // Swap checklist collections immediately whenever activeBandId / userId changes
  useEffect(() => {
    if (loadedScopeRef.current !== scopeKey) {
      loadedScopeRef.current = scopeKey;
      setChecklistItems(readScopedChecklistItems(scopeKey, activeBandId));
      setChecklistBank(readScopedChecklistBank(scopeKey, activeBandId));
    }
  }, [scopeKey, activeBandId]);

  useEffect(() => {
    if (loadedScopeRef.current !== scopeKey) return;
    try {
      const scoped = activeBandId
        ? checklistItems.map((item) => ({ ...item, band_id: item.band_id || activeBandId }))
        : checklistItems;
      localStorage.setItem(`nexus_core_${scopeKey}_checklist_items`, JSON.stringify(scoped));
    } catch (_) {}
  }, [checklistItems, scopeKey, activeBandId]);

  useEffect(() => {
    if (loadedScopeRef.current !== scopeKey) return;
    try {
      const scoped = activeBandId
        ? checklistBank.map((item) => ({ ...item, band_id: item.band_id || activeBandId }))
        : checklistBank;
      localStorage.setItem(`nexus_core_${scopeKey}_checklist_bank`, JSON.stringify(scoped));
    } catch (_) {}
  }, [checklistBank, scopeKey, activeBandId]);

  const toggleChecklistItem = (id: string) => {
    setChecklistItems(prev => {
      const updated = prev.map(item => {
        if (item.id === id) {
          const nextState = !item.completed;
          const status = nextState ? 'COMPLETED' : 'REOPENED';
          addLog(`Checklist task: "${item.text}" marked as ${status}`);
          return { ...item, completed: nextState };
        }
        return item;
      });
      return updated;
    });
  };

  return {
    isNoteExpanded,
    setIsNoteExpanded,
    inlineNoteEditingId,
    setInlineNoteEditingId,
    inlineNoteText,
    setInlineNoteText,
    inlineNoteCategory,
    setInlineNoteCategory,
    inlineNoteTag,
    setInlineNoteTag,
    activeNoteIndex,
    setActiveNoteIndex,
    isTourNotesCardCollapsed,
    setIsTourNotesCardCollapsed,
    NOTE_CATEGORIES,
    NOTE_STATUSES,
    handleNoteTouchStart,
    handleNoteTouchMove,
    handleNoteTouchEnd,
    handleDeleteNote,
    handleUpdateNote,
    isChecklistModalOpen,
    setIsChecklistModalOpen,
    isFlightModalOpen,
    setIsFlightModalOpen,
    checklistItems,
    setChecklistItems,
    checklistBank,
    setChecklistBank,
    toggleChecklistItem
  };
}
