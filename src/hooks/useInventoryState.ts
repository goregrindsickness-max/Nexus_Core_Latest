import { create } from 'zustand';
import { InventoryItem, InventoryAudit } from '../types';

interface InventoryState {
  activeBandScope: string;
  setActiveBandScope: (bandScope?: string | null) => void;
  inventory: InventoryItem[];
  setInventory: (items: InventoryItem[] | ((prev: InventoryItem[]) => InventoryItem[])) => void;
  editingItem: InventoryItem | null;
  setEditingItem: (item: InventoryItem | null) => void;
  stagedDistroItems: any[];
  setStagedDistroItems: (items: any[] | ((prev: any[]) => any[])) => void;
  inventoryAudits: InventoryAudit[];
  setInventoryAudits: (audits: InventoryAudit[] | ((prev: InventoryAudit[]) => InventoryAudit[])) => void;
}

const getScopedAuditsKey = (bandScope: string) =>
  `nexus_core_${bandScope || 'offline'}_audits_offline`;

const getScopedStagedDistroKey = (bandScope: string) =>
  `nexus_core_${bandScope || 'offline'}_staged_distro`;

const readScopedAudits = (bandScope: string): InventoryAudit[] => {
  try {
    const scopedSaved = localStorage.getItem(getScopedAuditsKey(bandScope));
    if (scopedSaved) return JSON.parse(scopedSaved);
    if (!bandScope || bandScope === 'offline') {
      const legacySaved = localStorage.getItem('nexus_core_audits_offline');
      if (legacySaved) return JSON.parse(legacySaved);
    }
  } catch (_) {}
  return [];
};

const readScopedStagedDistro = (bandScope: string): any[] => {
  try {
    const saved = localStorage.getItem(getScopedStagedDistroKey(bandScope));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return bandScope && bandScope !== 'offline'
          ? parsed.filter((item: any) => !item?.band_id || item.band_id === bandScope)
          : parsed;
      }
    }
  } catch (_) {}
  return [];
};

export const useInventoryState = create<InventoryState>((set) => ({
  activeBandScope: 'offline',
  setActiveBandScope: (bandScope) =>
    set((state) => {
      const nextScope = String(bandScope || 'offline').trim() || 'offline';
      if (state.activeBandScope === nextScope) return state;
      return {
        activeBandScope: nextScope,
        inventoryAudits: readScopedAudits(nextScope),
        stagedDistroItems: readScopedStagedDistro(nextScope),
      };
    }),
  inventory: [],
  setInventory: (items) =>
    set((state) => ({
      inventory: typeof items === 'function' ? items(state.inventory) : items,
    })),
  editingItem: null,
  setEditingItem: (item) => set({ editingItem: item }),
  stagedDistroItems: [],
  setStagedDistroItems: (items) =>
    set((state) => {
      const nextVal = typeof items === 'function' ? items(state.stagedDistroItems) : items;
      try {
        localStorage.setItem(getScopedStagedDistroKey(state.activeBandScope), JSON.stringify(nextVal));
      } catch (_) {}
      return { stagedDistroItems: nextVal };
    }),
  inventoryAudits: readScopedAudits('offline'),
  setInventoryAudits: (audits) =>
    set((state) => {
      const newVal = typeof audits === 'function' ? audits(state.inventoryAudits) : audits;
      try {
        localStorage.setItem(getScopedAuditsKey(state.activeBandScope), JSON.stringify(newVal));
      } catch (_) {}
      return { inventoryAudits: newVal };
    }),
}));
