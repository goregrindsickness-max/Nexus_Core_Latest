import { create } from 'zustand';

export interface CommunityBandsStoreState {
  version: number;
  lastUpdatedAt: number;
  lastDetail: any;
  notifyUpdated: (detail?: any) => void;
  reset: () => void;
}

/**
 * Canonical Zustand notification signal for community bands directory & discography updates.
 * Replaces the legacy `nexus_community_bands_updated` window CustomEvent bus.
 */
export const useCommunityBandsStore = create<CommunityBandsStoreState>((set) => ({
  version: 0,
  lastUpdatedAt: 0,
  lastDetail: null,
  notifyUpdated: (detail = null) =>
    set((state) => ({
      version: state.version + 1,
      lastUpdatedAt: Date.now(),
      lastDetail: detail,
    })),
  reset: () => set({ version: 0, lastUpdatedAt: 0, lastDetail: null }),
}));

export default useCommunityBandsStore;
