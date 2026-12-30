import { create } from 'zustand';
import { Show } from '../types';
import { getSupabase } from '../lib/supabaseClient';
import { showsStore } from '../utils/indexedDB';
import { tourPackageManager } from '../lib/tourPackageManager';
import { loadAllMergedShows } from '../services/showEventsLoader';
import { getLastShowsLoadError } from '../lib/supabaseQueryCache';
import { isShowEmbargoedOrDraft } from '../utils/showDisplayUtils';

function readInitialWorkspaceShows(): Show[] {
  if (typeof window === 'undefined') return [];
  try {
    const saved = localStorage.getItem('nexus_core_shows_offline');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

/**
 * Pure public-visibility selector: always filters out embargoed/draft/private shows
 * via untouched `src/utils/showDisplayUtils.ts`.
 */
export function selectPublicAnnouncedShows(shows: Show[]): Show[] {
  const allTours = tourPackageManager.getAllTours();
  return shows.filter((show) => !isShowEmbargoedOrDraft(show, allTours));
}

export interface ShowsStoreState {
  /** Editable Band/Promoter workspace shows (may include embargoed/draft stops for workspace owners). */
  workspaceShows: Show[];
  /** Merged public-safe discovery/community shows (embargoed/draft/private strictly excluded). */
  publicShows: Show[];
  publicShowsLoading: boolean;
  publicShowsError: string | null;
  showsRevision: number;
  lastInvalidationReason: 'community' | 'promoter' | 'tour' | 'manual' | null;

  setWorkspaceShows: (updater: Show[] | ((prev: Show[]) => Show[])) => void;
  mergeExtendedMetadata: (extMap: Record<string, Partial<Show>>) => void;
  applyTourPackageUpdate: (payload: Show[] | { tour?: any } | any) => void;
  refreshPublicShows: (
    supabaseClient?: any,
    opts?: { passedShows?: any[] }
  ) => Promise<Show[]>;
  invalidateShows: (reason?: 'community' | 'promoter' | 'tour' | 'manual') => void;
}

export const useShowsStore = create<ShowsStoreState>((set, get) => ({
  workspaceShows: readInitialWorkspaceShows(),
  publicShows: [],
  publicShowsLoading: false,
  publicShowsError: null,
  showsRevision: 0,
  lastInvalidationReason: null,

  setWorkspaceShows: (updater) => {
    set((state) => {
      const nextShows =
        typeof updater === 'function' ? updater(state.workspaceShows) : updater;
      const safeNext = Array.isArray(nextShows) ? nextShows : [];
      return { workspaceShows: safeNext };
    });
  },

  mergeExtendedMetadata: (extMap) => {
    if (!extMap || typeof extMap !== 'object') return;
    set((state) => ({
      workspaceShows: state.workspaceShows.map((s) => {
        const extra = extMap[s.id];
        return extra ? { ...s, ...extra } : s;
      }),
    }));
  },

  applyTourPackageUpdate: (payload) => {
    if (!payload) return;

    // Shape 1: Array of newly pushed tour shows (previously handled in useShows.ts)
    if (Array.isArray(payload)) {
      if (payload.length === 0) return;
      set((state) => {
        const existingIds = new Set(state.workspaceShows.map((s) => s.id));
        const uniqueToAdd = payload.filter((s: Show) => s && !existingIds.has(s.id));
        if (uniqueToAdd.length === 0) return state;
        const updated = [...uniqueToAdd, ...state.workspaceShows];
        return {
          workspaceShows: updated,
          showsRevision: state.showsRevision + 1,
          lastInvalidationReason: 'tour',
        };
      });
      return;
    }

    // Shape 2: Tour publication/embargo toggle payload `{ tour }` (previously duplicated in App.tsx:1442 & 2282)
    const tour = payload?.tour || payload;
    if (!tour || typeof tour !== 'object') return;

    const isEmbargoed = tour.publicationStatus === 'embargoed_private';
    const isPublished = tour.publicationStatus === 'public_announced';

    const stopMap = new Map<string, any>();
    if (Array.isArray(tour.stops)) {
      tour.stops.forEach((st: any) => {
        if (!st?.id) return;
        stopMap.set(st.id, st);
        const hexId = String(st.id)
          .replace(/[^a-f0-9]/gi, '')
          .padEnd(32, '0')
          .slice(0, 32);
        const stopUuid = `${hexId.slice(0, 8)}-${hexId.slice(8, 12)}-4${hexId.slice(13, 16)}-a${hexId.slice(17, 20)}-${hexId.slice(20, 32)}`;
        stopMap.set(stopUuid, st);
      });
    }

    set((state) => {
      const updated = state.workspaceShows.map((s) => {
        let matches = false;
        if (s.additional_notes) {
          try {
            const extra =
              typeof s.additional_notes === 'string'
                ? JSON.parse(s.additional_notes)
                : s.additional_notes;
            if (extra?.tour_id === tour.id || (extra?.stop_id && stopMap.has(extra.stop_id))) {
              matches = true;
            }
          } catch {
            // ignore non-JSON notes
          }
        }
        if (
          !matches &&
          tour.title &&
          (s as any).show_name &&
          String((s as any).show_name)
            .toLowerCase()
            .startsWith(String(tour.title).toLowerCase())
        ) {
          matches = true;
        }
        if (!matches && stopMap.has(s.id)) {
          matches = true;
        }

        if (!matches) return s;

        return {
          ...s,
          status: isEmbargoed ? 'Embargoed' : s.status === 'Embargoed' ? 'Active' : s.status || 'Active',
          is_published: isPublished,
          publication_status: tour.publicationStatus,
          embargo_until_date: tour.embargoUntilDate,
        };
      });

      showsStore.setItem('nexus_master_shows', JSON.stringify(updated)).catch(() => {});
      try {
        localStorage.setItem('nexus_core_shows_offline', JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }

      // Immediately merge updated stop flags into publicShows and re-filter so newly embargoed stops vanish from public discovery
      const allTours = tourPackageManager.getAllTours();
      const updatedById = new Map(updated.map((s) => [s.id, s]));
      const nextPublic = state.publicShows
        .map((s) => updatedById.get(s.id) || s)
        .filter((s) => !isShowEmbargoedOrDraft(s, allTours));

      return {
        workspaceShows: updated,
        publicShows: nextPublic,
        showsRevision: state.showsRevision + 1,
        lastInvalidationReason: 'tour',
      };
    });
  },

  refreshPublicShows: async (supabaseClient, opts) => {
    const client = supabaseClient || getSupabase();
    const sourceShows = opts?.passedShows ?? get().workspaceShows;
    set({ publicShowsLoading: true, publicShowsError: null });
    try {
      const merged = await loadAllMergedShows(client, sourceShows);
      const loadErr = getLastShowsLoadError();
      const allTours = tourPackageManager.getAllTours();
      const safePublic = merged.filter((s) => !isShowEmbargoedOrDraft(s, allTours));
      set({
        publicShows: safePublic,
        publicShowsLoading: false,
        publicShowsError:
          safePublic.length === 0 && loadErr
            ? String(loadErr)
            : null,
      });
      return safePublic;
    } catch (err: any) {
      const message = err?.message || 'Unable to load community shows right now.';
      console.error('[useShowsStore] refreshPublicShows failed:', err);
      set({
        publicShowsLoading: false,
        publicShowsError: message,
      });
      return get().publicShows;
    }
  },

  invalidateShows: (reason = 'manual') => {
    set((state) => ({
      showsRevision: state.showsRevision + 1,
      lastInvalidationReason: reason,
    }));
  },
}));

/**
 * Temporary Wave 2 bidirectional bridges so legacy CustomEvents
 * (`shows_updated_from_tour_manager`, `COMMUNITY_SHOWS_UPDATED`, `nexus_promoter_shows_changed`)
 * automatically route into `useShowsStore` without duplicate listeners across App.tsx & hooks.
 */
export function attachLegacyShowsBridges(target: Pick<EventTarget, 'addEventListener'>): void {
  target.addEventListener('shows_updated_from_tour_manager', ((e: CustomEvent) => {
    if (e?.detail) {
      useShowsStore.getState().applyTourPackageUpdate(e.detail);
    }
  }) as EventListener);

  target.addEventListener('COMMUNITY_SHOWS_UPDATED', () => {
    useShowsStore.getState().invalidateShows('community');
  });

  target.addEventListener('nexus_promoter_shows_changed', () => {
    useShowsStore.getState().invalidateShows('promoter');
  });

  target.addEventListener('nexus_shows_updated', () => {
    useShowsStore.getState().invalidateShows('manual');
  });
}

if (typeof window !== 'undefined') {
  attachLegacyShowsBridges(window);
}
