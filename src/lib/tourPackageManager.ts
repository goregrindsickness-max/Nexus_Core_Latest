// Tour Package Sync & Multi-Tour Management Module
import { supabase } from './supabaseClient';
import { authFetch, getSupabaseAccessToken } from '../utils/apiConfig';
import { isShowEmbargoedOrDraft } from '../utils/showDisplayUtils';
import { fetchCachedShowsList, invalidateSupabaseQueryCache } from './supabaseQueryCache';
import { isEgressCircuitBreakerActive } from './egressCircuitBreaker';
import { ensureShowFlyerUploaded } from '../services/schemaResilienceService';
import { TourRouteConfig } from '../types';
import {
  normalizeScopeId,
  resolveActiveAuthScopeId,
  scopedKey,
} from '../utils/scopedStorage';

export interface TourVehicle {
  id: string;
  name: string; // e.g. "Lead Tour Sleeper Bus (Prevost H3)", "16ft Dual-Axle Cargo Trailer", "Support Band Mercedes Sprinter 3500"
  type: 'sleeper_bus' | 'sprinter' | 'passenger_van' | 'cargo_trailer' | 'box_truck' | 'car';
  licensePlate?: string;
  driverName?: string;
  driverPhone?: string;
  assignedBands?: string[]; // IDs or names of bands traveling in this vehicle
  capacityPax?: number;
  cargoNotes?: string;
  shorePowerReq?: string;
  status?: 'active' | 'in_repair' | 'backup';
  notes?: string;
}

export interface SharedBacklineConfig {
  drumKitNotes: string;
  drumProviderBandId?: string;
  drumSupportRules?: string;
  bassRigNotes: string;
  bassProviderBandId?: string;
  bassSupportRules?: string;
  trailerNotes: string;
  guitarCabNotes?: string;
  paMonitorsNotes?: string;
  stagePlotNotes?: string;
}

export type TourPackageStatus = 'ACTIVE' | 'CANCELED' | 'ARCHIVED';

export interface TourPackageBand {
  id: string;
  bandId?: string; // Canonical Nexus Core bands.id for live Promoter <-> Band sync
  name: string;
  role: 'headliner' | 'direct_support' | 'opener' | 'local_support';
  setMinutes: number;
  guarantee: number;
  guaranteeType: 'fixed' | 'percentage';
  percentageSplit?: number;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  sharedGearNotes: string;
  membersCount: number;
  avatarColor: string;
  avatarUrl?: string;
  city?: string;
  assignedVehicleId?: string;
}

export interface TourPackageStop {
  id: string;
  date: string;
  venueName: string;
  city: string;
  state: string;
  capacity?: number;
  status: 'confirmed' | 'advancing' | 'pending' | 'settled';
  loadInTime: string;
  soundcheckTime: string;
  doorsTime: string;
  showStartTime: string;
  curfewTime: string;
  venueContactName: string;
  venueContactPhone: string;
  venueContactEmail: string;
  grossDeal: number;
  merchCutVenuePct: number;
  parkingNotes: string;
  hospitalityNotes: string;
  advancingDone: boolean;
  advancingStatus?: string;
  blackBookVenueId?: string;
  venueId?: string;
  isOffDay?: boolean;
  notes?: string;
  venue_lat?: number;
  venue_lng?: number;
}

export interface TourPackageRecord {
  id: string;
  title: string;
  headlinerClientName: string;
  publicationStatus: 'embargoed_private' | 'confirmed_routing' | 'public_announced';
  embargoUntilDate: string;
  status: TourPackageStatus;
  organizer_promoter_id?: string;
  organizerPromoterName?: string;
  creator_id?: string;
  tour_manager_id?: string;
  tour_manager_name?: string;
  lineup_band_ids: string[];
  bands: TourPackageBand[];
  stops: TourPackageStop[];
  vehicles: TourVehicle[];
  backlineConfig: SharedBacklineConfig;
  backlineNotes?: {
    drumKitNotes?: string;
    bassRigNotes?: string;
    trailerNotes?: string;
  };
  routeConfig?: TourRouteConfig;
  createdAt: string;
  updatedAt: string;
}

export interface PromoterTourFilterOptions {
  promoterId?: string | null;
  promoterIds?: string[];
  userId?: string | null;
  includeInactive?: boolean;
}

export interface BandTourFilterOptions {
  bandId?: string | null;
  bandName?: string | null;
  userId?: string | null;
  includeInactive?: boolean;
}

export interface CreateTourOptions {
  organizerPromoterId?: string;
  organizerPromoterName?: string;
  creatorId?: string;
  tourManagerId?: string;
  tourManagerName?: string;
  status?: TourPackageStatus;
  bands?: TourPackageBand[];
  lineupBandIds?: string[];
  stops?: TourPackageStop[];
  publicationStatus?: 'embargoed_private' | 'confirmed_routing' | 'public_announced';
}

export function normalizeTourStatus(raw: any): TourPackageStatus {
  const upper = String(raw || 'ACTIVE').trim().toUpperCase();
  if (upper === 'CANCELED' || upper === 'CANCELLED') return 'CANCELED';
  if (upper === 'ARCHIVED') return 'ARCHIVED';
  return 'ACTIVE';
}

export function deriveLineupBandIds(bands?: TourPackageBand[], explicitIds?: string[]): string[] {
  const idSet = new Set<string>();
  if (Array.isArray(explicitIds)) {
    for (const id of explicitIds) {
      if (typeof id === 'string' && id.trim()) idSet.add(id.trim());
    }
  }
  if (Array.isArray(bands)) {
    for (const b of bands) {
      if (b?.bandId && b.bandId.trim()) {
        idSet.add(b.bandId.trim());
      } else if (
        b?.id &&
        b.id.trim() &&
        !b.id.startsWith('pkg-b') &&
        !b.id.startsWith('pkg-band-') &&
        !b.id.startsWith('pkg-ve')
      ) {
        idSet.add(b.id.trim());
      }
    }
  }
  return Array.from(idSet);
}

/**
 * Strict Promoter ownership filter:
 * Loads ONLY tour packages explicitly organized/operated by this promoter (`organizer_promoter_id`).
 * Never matches solely on `creator_id === userId`, so tours entered for community bands by the same
 * account never leak onto the Promoter routing map.
 * Hides CANCELED and ARCHIVED tours unless includeInactive is true.
 */
export function isTourVisibleToPromoter(
  tour: Partial<TourPackageRecord> | null | undefined,
  options: PromoterTourFilterOptions
): boolean {
  if (!tour || isCommunityTourPackage(tour) || isLegacyMockSeedTour(tour)) return false;
  if ((tour as any).is_community_submitted === true || (tour as any).source === 'community') {
    return false;
  }
  const status = normalizeTourStatus(tour.status);
  if (!options.includeInactive && (status === 'CANCELED' || status === 'ARCHIVED')) {
    return false;
  }
  const allowedIds = new Set(
    [options.promoterId, options.userId, ...(options.promoterIds || [])]
      .filter(Boolean)
      .map((v) => String(v).trim())
  );
  if (allowedIds.size === 0) return false;

  const tourOrganizerId = (tour.organizer_promoter_id || '').trim();
  if (!tourOrganizerId) return false;

  return allowedIds.has(tourOrganizerId);
}

/**
 * Strict Band & Hired Tour Manager filter:
 * Surfaces ONLY tours where:
 *   1. activeBand.id is on the tour lineup (lineup_band_ids or bands[].bandId / bands[].id, or exact band name slot when unlinked), OR
 *   2. userProfile.id is explicitly assigned as tour_manager_id.
 * Never leaks Promoter-only tour packages onto an unrelated band's map or TM view.
 */
export function isTourVisibleToBand(
  tour: Partial<TourPackageRecord> | null | undefined,
  options: BandTourFilterOptions
): boolean {
  if (!tour || isCommunityTourPackage(tour) || isLegacyMockSeedTour(tour)) return false;
  const status = normalizeTourStatus(tour.status);
  if (!options.includeInactive && (status === 'CANCELED' || status === 'ARCHIVED')) {
    return false;
  }

  const bandId = (options.bandId || '').trim();
  const bandNameNorm = (options.bandName || '').trim().toLowerCase();
  const userId = (options.userId || '').trim();

  // Rule 2: Explicit hired Tour Manager assignment
  if (userId && tour.tour_manager_id && tour.tour_manager_id.trim() === userId) {
    return true;
  }

  // Rule 1a: Explicit canonical lineup_band_ids match
  const lineupIds = deriveLineupBandIds(tour.bands, tour.lineup_band_ids);
  if (bandId && lineupIds.includes(bandId)) {
    return true;
  }

  // Rule 1b: Match against bands array (strict ID match, or exact unlinked name match)
  if (Array.isArray(tour.bands) && tour.bands.length > 0) {
    for (const b of tour.bands) {
      if (!b) continue;
      if (bandId && (b.bandId === bandId || b.id === bandId)) {
        return true;
      }
      // Name fallback only when this lineup slot is not bound to a different real bandId
      if (bandNameNorm && b.name && b.name.trim().toLowerCase() === bandNameNorm) {
        if (!b.bandId || !bandId || b.bandId === bandId) {
          return true;
        }
      }
    }
  }

  return false;
}

const LOCAL_STORAGE_KEY_ALL_TOURS_BASE = 'tm_all_tour_packages_v2';
const LOCAL_STORAGE_KEY_ACTIVE_TOUR_ID_BASE = 'tm_active_tour_package_id_v2';

/**
 * Filter to determine whether a tour package was mistakenly created from a community directory show.
 * Community shows entered into the community list (e.g. Dying Fetus) are public database entries,
 * not booked tour packages, and must NEVER be imported as tour packages or map tour layers.
 */
export function isCommunityTourPackage(tour: Partial<TourPackageRecord>): boolean {
  if (!tour) return false;
  const headliner = (tour.headlinerClientName || '').toLowerCase().trim();
  const title = (tour.title || '').toLowerCase().trim();
  const id = (tour.id || '').toLowerCase().trim();

  // Dying Fetus was entered into community shows list only (not booked/involved)
  if (
    headliner.includes('dying fetus') || 
    title.includes('dying fetus') || 
    id.includes('dying-fetus') || 
    id.includes('dying_fetus') ||
    headliner.includes('dying') ||
    title.includes('dying')
  ) {
    return true;
  }
  if (
    title.includes('us and canada tour 2026') || 
    title.includes('us and canada') || 
    title.includes('us & canada') || 
    id.includes('us-and-canada') ||
    id.includes('us_and_canada') ||
    title.includes('canada tour')
  ) {
    return true;
  }
  // Vader Reign Forever Kingdom of Blood community show
  if (
    headliner.includes('vader') || 
    title.includes('reign forever') || 
    title.includes('kingdom of blood') ||
    id.includes('vader')
  ) {
    return true;
  }
  // Other known community bands that are not booked tour packages
  if (
    headliner.includes('nile') ||
    headliner.includes('nekrogoblikon') ||
    headliner.includes('havok')
  ) {
    return true;
  }

  // Check if stops contain community-submitted shows or Dying Fetus IDs
  if (Array.isArray(tour.stops) && tour.stops.length > 0) {
    const hasCommunityStops = tour.stops.some((s: any) => 
      s.is_community_submitted === true || 
      (typeof s.id === 'string' && (s.id.includes('df000') || s.id.includes('sh_comm_'))) ||
      (typeof s.venueName === 'string' && s.venueName.toLowerCase().includes('dying fetus')) ||
      (typeof (s as any).headliner === 'string' && (s as any).headliner.toLowerCase().includes('dying fetus')) ||
      (typeof (s as any).name === 'string' && (s as any).name.toLowerCase().includes('dying fetus')) ||
      (typeof (s as any).show_name === 'string' && (s as any).show_name.toLowerCase().includes('dying fetus'))
    );
    if (hasCommunityStops) return true;
  }

  return false;
}

const LEGACY_MOCK_SEED_TOUR_IDS = new Set([
  'tour-pkg-europe-summer',
  'tour-pkg-fall-2026',
]);

const LEGACY_MOCK_SEED_STOP_IDS = new Set([
  'pkg-eu1',
]);

/**
 * Identifies retired built-in demo/seed tour packages (such as "European Festival & Club Siege 2026"
 * and "West Coast Heavy Package 2026") so stale copies cached in localStorage or previously synced
 * to cloud/shows tables are stripped and never re-rendered on Band or Promoter maps.
 */
export function isLegacyMockSeedTour(tour: Partial<TourPackageRecord> | null | undefined): boolean {
  if (!tour) return false;
  const id = (tour.id || '').toLowerCase().trim();
  const title = (tour.title || '').toLowerCase().trim();

  if (LEGACY_MOCK_SEED_TOUR_IDS.has(id)) {
    return true;
  }
  if (
    title === 'european festival & club siege 2026' ||
    title.includes('european festival & club siege') ||
    title === 'west coast heavy package 2026'
  ) {
    return true;
  }
  if (
    Array.isArray(tour.stops) &&
    tour.stops.length > 0 &&
    tour.stops.every((s: any) => {
      const stopId = typeof s?.id === 'string' ? s.id.toLowerCase().trim() : '';
      return LEGACY_MOCK_SEED_STOP_IDS.has(stopId);
    })
  ) {
    return true;
  }
  return false;
}

function isExcludedTourPackage(tour: Partial<TourPackageRecord> | null | undefined): boolean {
  return !tour || isCommunityTourPackage(tour) || isLegacyMockSeedTour(tour);
}

export const DEFAULT_BACKLINE_CONFIG: SharedBacklineConfig = {
  drumKitNotes: 'Pearl Reference 5-piece Drum Kit provided by Headliner (22" Kick, 10"/12"/14" Toms, DW heavy-duty hardware). Support acts supply snare, cymbals, kick pedal, and throne.',
  drumProviderBandId: 'pkg-b1',
  drumSupportRules: 'No moving rack locks. 15-minute stage turnaround between sets.',
  bassRigNotes: 'Ampeg SVT-CL + 8x10 Stage Rig provided. All bassists patch direct preamp pedals (Darkglass / SansAmp) with DI output to FOH.',
  bassProviderBandId: 'pkg-b1',
  bassSupportRules: 'Direct balanced XLR out required.',
  trailerNotes: '6x12 Dual-Axle Cargo Trailer: Row 1 = Headliner fly-rigs & drum vault; Row 2 = Support guitar cabs; Row 3 = Merch bins & soft luggage.',
  guitarCabNotes: 'Headliner and Direct Support share 2x 4x12 Marshall/Mesa stage cabs. Openers bring compact heads or modelers.',
  paMonitorsNotes: 'In-Ear Monitor transmitters racked in Trailer Rack A. Coordinated wireless frequencies per venue sweep.',
  stagePlotNotes: 'Standard 4-piece heavy package setup with dual guitar stage left/right and centered bass wedge.'
};

export const DEFAULT_SEED_VEHICLES: TourVehicle[] = [
  {
    id: 'veh-1',
    name: 'Lead Sleeper Bus (Prevost H3-45)',
    type: 'sleeper_bus',
    licensePlate: 'OH-TOUR-88',
    driverName: 'Ray Delgado',
    driverPhone: '(555) 391-0492',
    assignedBands: ['Sanguisugabogg', '200 Stab Wounds'],
    capacityPax: 12,
    cargoNotes: 'Tows 16ft heavy cargo trailer. Shore power 50A hookup required.',
    shorePowerReq: '50A 240V Shore Power Drop',
    status: 'active',
    notes: 'Primary crew & artist sleeper bus. Driver sleeper bunk #1.'
  },
  {
    id: 'veh-2',
    name: '16ft Dual-Axle Cargo Trailer',
    type: 'cargo_trailer',
    licensePlate: 'OH-TR-9941',
    driverName: 'Ray Delgado (Towed)',
    driverPhone: '(555) 391-0492',
    assignedBands: ['All Package Bands'],
    capacityPax: 0,
    cargoNotes: 'Heavy stage backline, drum cases, 8x10 bass cab, merch master bins.',
    shorePowerReq: 'None',
    status: 'active',
    notes: 'Ramp door loading. Padlocked hitch lock #4820.'
  },
  {
    id: 'veh-3',
    name: 'Support Band Sprinter 2500 High-Roof',
    type: 'sprinter',
    licensePlate: 'NV-SPR-441',
    driverName: 'Marcus Vance',
    driverPhone: '(555) 620-4491',
    assignedBands: ['Cerebral Incubation'],
    capacityPax: 7,
    cargoNotes: 'Rear partition holds personal cymbals, pedalboards, merch totes.',
    shorePowerReq: '15A standard 110V for trickle charge',
    status: 'active',
    notes: 'Secondary convoy runner van.'
  }
];

// Built-in starter tours removed — real band/promoter tours load exclusively from saved workspace data
export const SEED_TOURS: TourPackageRecord[] = [];

class TourPackageManagerService {
  private memoryTours: TourPackageRecord[] = [];
  private activeTourId: string = '';
  private hasInitialized: boolean = false;
  private scopeUserId: string | null = null;
  private syncDebounceTimers: Map<string, any> = new Map();

  constructor() {
    this.init();
  }

  private resolveScopeUserId(explicitUserId?: string | null): string | null {
    return (
      normalizeScopeId(explicitUserId) ||
      normalizeScopeId(this.scopeUserId) ||
      resolveActiveAuthScopeId()
    );
  }

  public setScopeUser(userId?: string | null) {
    const nextScope = normalizeScopeId(userId);
    if (nextScope === this.scopeUserId && this.hasInitialized) return;
    this.scopeUserId = nextScope;
    this.memoryTours = [];
    this.activeTourId = '';
    this.init(nextScope);
    this.notifyChanges();
  }

  private ensureScope(userId?: string | null) {
    const nextScope = normalizeScopeId(userId);
    if (nextScope && nextScope !== this.scopeUserId) {
      this.scopeUserId = nextScope;
      this.memoryTours = [];
      this.activeTourId = '';
      this.init(nextScope);
    } else if (!this.hasInitialized) {
      this.init(nextScope);
    }
  }

  private normalizeTour(raw: any): TourPackageRecord {
    const dataObj = raw.data || raw.payload || {};
    const bands: TourPackageBand[] = Array.isArray(raw.bands)
      ? raw.bands
      : (Array.isArray(dataObj.bands) ? dataObj.bands : []);
    const rawLineupIds = Array.isArray(raw.lineup_band_ids)
      ? raw.lineup_band_ids
      : Array.isArray(raw.lineupBandIds)
        ? raw.lineupBandIds
        : Array.isArray(dataObj.lineup_band_ids)
          ? dataObj.lineup_band_ids
          : Array.isArray(dataObj.lineupBandIds)
            ? dataObj.lineupBandIds
            : [];

    return {
      id: raw.id || dataObj.id || `tour-${Date.now()}`,
      title: raw.title || dataObj.title || 'Tour Package Workspace',
      headlinerClientName: raw.headlinerClientName || raw.headliner_client_name || dataObj.headlinerClientName || dataObj.headliner_client_name || 'Headliner Band',
      publicationStatus: raw.publicationStatus || raw.publication_status || dataObj.publicationStatus || dataObj.publication_status || 'embargoed_private',
      embargoUntilDate: raw.embargoUntilDate || raw.embargo_until_date || dataObj.embargoUntilDate || dataObj.embargo_until_date || new Date().toISOString().slice(0, 16),
      status: normalizeTourStatus(raw.status || raw.tour_status || dataObj.status || dataObj.tour_status),
      organizer_promoter_id: raw.organizer_promoter_id || raw.organizerPromoterId || raw.promoterId || dataObj.organizer_promoter_id || dataObj.organizerPromoterId || undefined,
      organizerPromoterName: raw.organizerPromoterName || raw.organizer_promoter_name || dataObj.organizerPromoterName || dataObj.organizer_promoter_name || undefined,
      creator_id: raw.creator_id || raw.creatorId || raw.owner_id || dataObj.creator_id || dataObj.creatorId || undefined,
      tour_manager_id: raw.tour_manager_id || raw.tourManagerId || dataObj.tour_manager_id || dataObj.tourManagerId || undefined,
      tour_manager_name: raw.tour_manager_name || raw.tourManagerName || dataObj.tour_manager_name || dataObj.tourManagerName || undefined,
      lineup_band_ids: deriveLineupBandIds(bands, rawLineupIds),
      bands,
      stops: Array.isArray(raw.stops) ? raw.stops : (Array.isArray(dataObj.stops) ? dataObj.stops : []),
      vehicles: Array.isArray(raw.vehicles) && raw.vehicles.length > 0 
        ? raw.vehicles 
        : (Array.isArray(dataObj.vehicles) && dataObj.vehicles.length > 0 ? dataObj.vehicles : [...DEFAULT_SEED_VEHICLES]),
      backlineConfig: raw.backlineConfig || raw.backline_config || dataObj.backlineConfig || dataObj.backline_config || {
        ...DEFAULT_BACKLINE_CONFIG,
        drumKitNotes: raw.backlineNotes?.drumKitNotes || dataObj.backlineNotes?.drumKitNotes || DEFAULT_BACKLINE_CONFIG.drumKitNotes,
        bassRigNotes: raw.backlineNotes?.bassRigNotes || dataObj.backlineNotes?.bassRigNotes || DEFAULT_BACKLINE_CONFIG.bassRigNotes,
        trailerNotes: raw.backlineNotes?.trailerNotes || dataObj.backlineNotes?.trailerNotes || DEFAULT_BACKLINE_CONFIG.trailerNotes
      },
      routeConfig: raw.routeConfig || raw.route_config || dataObj.routeConfig || dataObj.route_config || (
        raw.tour_shape || raw.start_city || dataObj.tour_shape
          ? {
              tourShape: raw.tour_shape || dataObj.tour_shape || 'circle',
              startCity: raw.start_city || dataObj.start_city || '',
              flyOutCity: raw.fly_out_city || dataObj.fly_out_city || '',
              startDate: raw.start_date || dataObj.start_date || '',
              endDate: raw.end_date || dataObj.end_date || '',
              idealMinMiles: Number(raw.ideal_min_miles ?? dataObj.ideal_min_miles ?? 250),
              idealMaxMiles: Number(raw.ideal_max_miles ?? dataObj.ideal_max_miles ?? 310),
              ceilingMiles: Number(raw.ceiling_miles ?? dataObj.ceiling_miles ?? 400),
              offDayPolicy: raw.off_day_policy || dataObj.off_day_policy || 'max_1_per_week',
              mustVisitCities: Array.isArray(raw.must_visit_cities)
                ? raw.must_visit_cities
                : Array.isArray(dataObj.must_visit_cities)
                  ? dataObj.must_visit_cities
                  : [],
            }
          : undefined
      ),
      createdAt: raw.createdAt || raw.created_at || dataObj.createdAt || dataObj.created_at || new Date().toISOString(),
      updatedAt: raw.updatedAt || raw.updated_at || dataObj.updatedAt || dataObj.updated_at || new Date().toISOString()
    };
  }

  private init(explicitScopeUserId?: string | null) {
    if (typeof window === 'undefined') return;
    const scopeId = this.resolveScopeUserId(explicitScopeUserId);
    const allToursKey = scopedKey(LOCAL_STORAGE_KEY_ALL_TOURS_BASE, scopeId);
    const activeTourKey = scopedKey(LOCAL_STORAGE_KEY_ACTIVE_TOUR_ID_BASE, scopeId);
    if (!allToursKey || !activeTourKey) {
      // Refuse to fall back to 'default' or unscoped keys when userId is missing during hydration
      this.memoryTours = [];
      this.activeTourId = '';
      this.hasInitialized = false;
      return;
    }

    try {
      const stored = localStorage.getItem(allToursKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const normalized = parsed.map(t => this.normalizeTour(t));
          const hadLegacyMock = normalized.some(t => isLegacyMockSeedTour(t));
          this.memoryTours = normalized.filter(t => !isExcludedTourPackage(t));
          if (hadLegacyMock) {
            this.saveToLocal();
          }
        } else {
          this.memoryTours = [];
        }
      } else {
        this.memoryTours = [];
      }

      const activeId = localStorage.getItem(activeTourKey);
      if (activeId && this.memoryTours.some(t => t.id === activeId) && !isExcludedTourPackage({ id: activeId })) {
        this.activeTourId = activeId;
      } else if (this.memoryTours.length > 0) {
        this.activeTourId = this.memoryTours[0].id;
        try {
          localStorage.setItem(activeTourKey, this.activeTourId);
        } catch (_) {}
      } else {
        this.activeTourId = '';
        try {
          localStorage.removeItem(activeTourKey);
        } catch (_) {}
      }
    } catch {
      this.memoryTours = [];
      this.activeTourId = '';
    }
    this.hasInitialized = true;
  }

  public purgeCommunityTours() {
    const beforeCount = this.memoryTours.length;
    this.memoryTours = this.memoryTours.filter(t => !isExcludedTourPackage(t));
    if (!this.memoryTours.some(t => t.id === this.activeTourId)) {
      this.activeTourId = this.memoryTours[0]?.id || '';
    }
    this.saveToLocal();
    if (this.memoryTours.length !== beforeCount) {
      this.notifyChanges();
    }
  }

  public getAllTours(): TourPackageRecord[] {
    if (!this.hasInitialized) this.init();
    return this.memoryTours.filter(t => !isExcludedTourPackage(t));
  }

  public getToursForPromoter(options: PromoterTourFilterOptions): TourPackageRecord[] {
    this.ensureScope(options.userId || options.promoterId);
    return this.memoryTours.filter(t => isTourVisibleToPromoter(t, options));
  }

  public getToursForBand(options: BandTourFilterOptions): TourPackageRecord[] {
    this.ensureScope(options.userId);
    return this.memoryTours.filter(t => isTourVisibleToBand(t, options));
  }

  public getActiveTour(): TourPackageRecord | null {
    if (!this.hasInitialized) this.init();
    const validTours = this.memoryTours.filter(t => !isExcludedTourPackage(t));
    const tour = validTours.find(t => t.id === this.activeTourId);
    return tour || validTours[0] || null;
  }

  public setActiveTourId(id: string) {
    if (this.memoryTours.some(t => t.id === id)) {
      this.activeTourId = id;
      const activeTourKey = scopedKey(
        LOCAL_STORAGE_KEY_ACTIVE_TOUR_ID_BASE,
        this.resolveScopeUserId()
      );
      if (activeTourKey) {
        try {
          localStorage.setItem(activeTourKey, id);
        } catch {}
      }
      this.notifyChanges();
    }
  }

  public async saveTour(tour: TourPackageRecord, immediateSync = false): Promise<TourPackageRecord> {
    const existing = this.memoryTours.find(t => t.id === tour.id);
    const updatedTour: TourPackageRecord = this.normalizeTour({
      ...(existing || {}),
      ...tour,
      lineup_band_ids: deriveLineupBandIds(tour.bands, tour.lineup_band_ids),
      updatedAt: new Date().toISOString()
    });

    const index = this.memoryTours.findIndex(t => t.id === tour.id);
    if (index >= 0) {
      this.memoryTours[index] = updatedTour;
    } else {
      this.memoryTours.unshift(updatedTour);
    }

    this.saveToLocal();
    this.notifyChanges();

    // Debounced async sync to Supabase table `tour_packages` (400ms throttle)
    if (this.syncDebounceTimers.has(tour.id)) {
      clearTimeout(this.syncDebounceTimers.get(tour.id));
    }

    if (immediateSync) {
      this.syncDebounceTimers.delete(tour.id);
      this.syncToCloud(updatedTour);
    } else {
      const timer = setTimeout(() => {
        this.syncDebounceTimers.delete(tour.id);
        this.syncToCloud(updatedTour);
      }, 400);
      this.syncDebounceTimers.set(tour.id, timer);
    }

    return updatedTour;
  }

  public createNewTour(
    title: string,
    headlinerClientName: string,
    options?: CreateTourOptions
  ): TourPackageRecord {
    const newId = `tour-pkg-${Date.now()}`;
    const initialBands: TourPackageBand[] =
      Array.isArray(options?.bands) && options!.bands!.length > 0
        ? options!.bands!
        : [
            {
              id: `pkg-b-${Date.now()}-1`,
              bandId: options?.lineupBandIds?.[0],
              name: headlinerClientName || 'Headliner Band',
              role: 'headliner',
              setMinutes: 60,
              guarantee: 2000,
              guaranteeType: 'percentage',
              percentageSplit: 50,
              contactName: 'Tour Director',
              contactPhone: '',
              contactEmail: '',
              sharedGearNotes: 'Provides drum shells & bass cab.',
              membersCount: 4,
              avatarColor: 'from-amber-600 to-yellow-950',
              city: 'USA'
            }
          ];

    const newTour: TourPackageRecord = this.normalizeTour({
      id: newId,
      title: title || 'New Tour Package 2026',
      headlinerClientName: headlinerClientName || initialBands[0]?.name || 'Headliner Band',
      publicationStatus: options?.publicationStatus || 'embargoed_private',
      embargoUntilDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 16),
      status: options?.status || 'ACTIVE',
      organizer_promoter_id: options?.organizerPromoterId,
      organizerPromoterName: options?.organizerPromoterName,
      creator_id: options?.creatorId,
      tour_manager_id: options?.tourManagerId,
      tour_manager_name: options?.tourManagerName,
      lineup_band_ids: deriveLineupBandIds(initialBands, options?.lineupBandIds),
      bands: initialBands,
      stops: Array.isArray(options?.stops) ? options!.stops! : [],
      vehicles: [...DEFAULT_SEED_VEHICLES],
      backlineConfig: { ...DEFAULT_BACKLINE_CONFIG },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    this.memoryTours.unshift(newTour);
    this.activeTourId = newId;
    this.saveToLocal();
    this.notifyChanges();
    this.syncToCloud(newTour);
    return newTour;
  }

  public duplicateTour(sourceTourId: string, newTitle?: string): TourPackageRecord | null {
    const source = this.memoryTours.find(t => t.id === sourceTourId);
    if (!source) return null;

    const clonedId = `tour-pkg-clone-${Date.now()}`;
    const clonedTour: TourPackageRecord = this.normalizeTour({
      ...source,
      id: clonedId,
      title: newTitle || `${source.title} (Copy)`,
      publicationStatus: 'embargoed_private',
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    this.memoryTours.unshift(clonedTour);
    this.activeTourId = clonedId;
    this.saveToLocal();
    this.notifyChanges();
    this.syncToCloud(clonedTour);
    return clonedTour;
  }

  public deleteTour(tourId: string): boolean {
    const exists = this.memoryTours.some(t => t.id === tourId);
    if (!exists) return false;
    this.memoryTours = this.memoryTours.filter(t => t.id !== tourId);
    if (this.activeTourId === tourId) {
      this.activeTourId = this.memoryTours[0]?.id || '';
    }
    this.saveToLocal();
    this.notifyChanges();
    this.deleteFromCloud(tourId);
    return true;
  }

  // Cloud Database Sync Methods (Multi-tier resilient cloud & Supabase synchronization)
  public async pullFromCloud(): Promise<TourPackageRecord[]> {
    let cloudTours: TourPackageRecord[] = [];

    // 1. Fetch from server-side persistent endpoint (works across all devices & APK)
    try {
      const token = await getSupabaseAccessToken();
      if (token) {
        const res = await authFetch('/api/tour-packages');
        if (res.ok) {
          const json = await res.json();
          if (json.success && Array.isArray(json.tours) && json.tours.length > 0) {
            cloudTours = json.tours.map((t: any) => this.normalizeTour(t));
          }
        }
      }
    } catch (_) {}

    // 2. Query Supabase tour_packages table if accessible
    try {
      const { data, error } = await supabase
        .from('tour_packages')
        .select('id, title, headliner_client_name, publication_status, embargo_until_date, bands, stops, vehicles, backline_config, data, payload, created_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(100);

      if (!error && data && data.length > 0) {
        const dbTours = data.map((item: any) => this.normalizeTour(item));
        // Merge dbTours into cloudTours
        const map = new Map<string, TourPackageRecord>();
        cloudTours.forEach(t => map.set(t.id, t));
        dbTours.forEach(t => map.set(t.id, t));
        cloudTours = Array.from(map.values());
      }
    } catch (_) {}

    // 3. Query Supabase shows table directly (via shared 60s cache + 200-row cap)
    try {
      const showsData = isEgressCircuitBreakerActive()
        ? []
        : await fetchCachedShowsList(supabase, { limit: 200, ascending: true });

      if (showsData && Array.isArray(showsData) && showsData.length > 0) {
        this.incorporateShowsFromDb(showsData, cloudTours.length > 0 ? cloudTours : this.memoryTours);
      }
    } catch (_) {}

    // 4. Reconcile with local memory tours (Cloud takes precedence over stale local state)
    if (cloudTours.length > 0) {
      const legacyCloudMockIds = cloudTours
        .filter(t => isLegacyMockSeedTour(t))
        .map(t => t.id);
      if (legacyCloudMockIds.length > 0) {
        legacyCloudMockIds.forEach(mockId => {
          this.deleteFromCloud(mockId).catch(() => {});
        });
      }

      const mergedMap = new Map<string, TourPackageRecord>();

      // Seed initial from memory
      for (const local of this.memoryTours) {
        if (!isExcludedTourPackage(local)) {
          mergedMap.set(local.id, local);
        }
      }

      for (const cloud of cloudTours) {
        if (isExcludedTourPackage(cloud)) continue;
        const local = mergedMap.get(cloud.id);
        if (!local) {
          mergedMap.set(cloud.id, cloud);
        } else {
          // Cloud always takes precedence if cloud has more or equal fresh info
          const cloudTime = new Date(cloud.updatedAt || 0).getTime();
          const localTime = new Date(local.updatedAt || 0).getTime();

          if (cloudTime >= localTime || cloud.stops.length > local.stops.length) {
            mergedMap.set(cloud.id, cloud);
          }
        }
      }

      this.memoryTours = Array.from(mergedMap.values()).filter(t => !isExcludedTourPackage(t));
      if (!this.memoryTours.some(t => t.id === this.activeTourId)) {
        this.activeTourId = this.memoryTours[0]?.id || '';
      }
      this.saveToLocal();
      this.notifyChanges();
      return this.memoryTours;
    } else if (this.memoryTours.length > 0) {
      this.memoryTours = this.memoryTours.filter(t => !isExcludedTourPackage(t));
      this.saveToLocal();
      for (const local of this.memoryTours) {
        this.syncToCloud(local);
      }
    }

    return this.memoryTours;
  }

  // Merge stops found in Supabase shows table into existing or newly discovered tour packages
  public incorporateShowsFromDb(showsData: any[], targetToursList: TourPackageRecord[] = this.memoryTours) {
    if (!Array.isArray(showsData) || showsData.length === 0) return;

    // Purge any community or legacy mock seed tours from targetToursList immediately
    for (let i = targetToursList.length - 1; i >= 0; i--) {
      if (isExcludedTourPackage(targetToursList[i])) {
        targetToursList.splice(i, 1);
      }
    }

    // Group shows by tour_id if present
    const stopsByTourId = new Map<string, TourPackageStop[]>();
    const tourMetaMap = new Map<string, {
      tourTitle: string;
      headliner: string;
      publicationStatus?: 'embargoed_private' | 'confirmed_routing' | 'public_announced';
      embargoUntilDate?: string;
      organizerPromoterId?: string;
      creatorId?: string;
      tourManagerId?: string;
      lineupBandIds?: string[];
      status?: TourPackageStatus;
    }>();

    for (const s of showsData) {
      if (!s) continue;

      // STRICTLY EXCLUDE COMMUNITY DIRECTORY / COMMUNITY SUBMITTED SHOWS FROM TOUR MANAGER PACKAGES
      // Shows entered into the community show list (like Dying Fetus) are public database entries only,
      // not booked tour packages, and must NEVER be imported as tour packages or map tour layers.
      const isCommunityOnly = Boolean(
        s.is_community_submitted === true ||
        s.is_community_flyer === true ||
        s.is_community === true ||
        s.source === 'community' ||
        s.source === 'events_directory' ||
        s.band_id === 'community_hub' ||
        (s.band_id && String(s.band_id).startsWith('community')) ||
        (typeof s.id === 'string' && (s.id.includes('sh_comm_') || s.id.includes('df000') || s.id.startsWith('evt_'))) ||
        (s.headliner && (s.headliner.toLowerCase().includes('dying fetus') || s.headliner.toLowerCase().includes('dying'))) ||
        (s.festival_name && (s.festival_name.toLowerCase().includes('us and canada') || s.festival_name.toLowerCase().includes('canada tour'))) ||
        (s.show_name && (s.show_name.toLowerCase().includes('dying fetus') || s.show_name.toLowerCase().includes('dying'))) ||
        (s.headliner && s.headliner.toLowerCase().includes('vader')) ||
        (s.festival_name && (s.festival_name.toLowerCase().includes('reign forever') || s.festival_name.toLowerCase().includes('kingdom of blood'))) ||
        (s.headliner && (s.headliner.toLowerCase().includes('nile') || s.headliner.toLowerCase().includes('nekrogoblikon') || s.headliner.toLowerCase().includes('havok')))
      );

      if (isCommunityOnly && !s.is_managed_client_booking && !s.booked_personally) {
        continue;
      }

      let tourId = '';
      let stopId = s.id;
      let tourTitle = s.tour_name || '';
      let extra: any = {};

      if (s.additional_notes) {
        try {
          extra = typeof s.additional_notes === 'string' ? JSON.parse(s.additional_notes) : s.additional_notes;
          if (extra.tour_id) tourId = extra.tour_id;
          if (extra.stop_id) stopId = extra.stop_id;
          if (extra.tour_title || extra.tourTitle) tourTitle = extra.tour_title || extra.tourTitle;
        } catch (_) {}
      }

      // If no explicit tour_id in additional_notes, try matching show_name (e.g. "Tour Title - City")
      if (!tourTitle && s.show_name && s.show_name.includes(' - ')) {
        const titlePart = s.show_name.split(' - ')[0].trim();
        if (titlePart.length > 3) tourTitle = titlePart;
      }

      if (!tourId && tourTitle) {
        tourId = `tour-pkg-${tourTitle.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
      }

      if (!tourId) {
        // Assign to active or primary headline tour if headliner matches
        const headliner = (s.headliner || s.name || '').toLowerCase();
        const matched = targetToursList.find(t => (t.headlinerClientName || '').toLowerCase() === headliner);
        if (matched) {
          tourId = matched.id;
          tourTitle = matched.title;
        }
      }

      // Check if this tour belongs to a community show / external list or retired mock seed tour
      if (
        (tourId && isExcludedTourPackage({ id: tourId, title: tourTitle, headlinerClientName: s.headliner })) ||
        (typeof stopId === 'string' && LEGACY_MOCK_SEED_STOP_IDS.has(stopId.toLowerCase().trim()))
      ) {
        continue;
      }

      if (tourId) {
        const isShowEmbargoed = isShowEmbargoedOrDraft(s);
        const resolvedHeadliner = s.headliner || s.name || 'Headliner Band';
        const resolvedPubStatus =
          s.publication_status ||
          extra.publication_status ||
          extra.publicationStatus ||
          (isShowEmbargoed ? 'embargoed_private' : 'public_announced');
        
        if (!tourMetaMap.has(tourId)) {
          tourMetaMap.set(tourId, {
            tourTitle: tourTitle || `${resolvedHeadliner} Tour 2026`,
            headliner: resolvedHeadliner,
            publicationStatus: resolvedPubStatus,
            embargoUntilDate: s.embargo_until_date || extra.embargo_until_date,
            organizerPromoterId: extra.organizer_promoter_id || s.promoter_id || undefined,
            creatorId: extra.creator_id || s.creator_id || undefined,
            tourManagerId: extra.tour_manager_id || undefined,
            lineupBandIds: Array.isArray(extra.lineup_band_ids)
              ? extra.lineup_band_ids
              : s.band_id
                ? [s.band_id]
                : [],
            status: normalizeTourStatus(extra.tour_status || 'ACTIVE'),
          });
        }

        const stop: TourPackageStop = {
          id: stopId || `stop_${s.id}`,
          date: s.date || s.show_date || new Date().toISOString().split('T')[0],
          venueName: s.venue_name || s.venue || s.name || 'Venue',
          city: s.city || 'Tour City',
          state: s.state_province || s.state || 'USA',
          grossDeal: s.guarantee_amount || 2000,
          loadInTime: extra.load_in_time || '15:00',
          soundcheckTime: extra.soundcheck_time || '17:30',
          doorsTime: s.doors_time || '19:00',
          showStartTime: s.set_time || '20:00',
          curfewTime: extra.curfew_time || '23:30',
          venueContactName: s.promoter_contact || '',
          venueContactPhone: extra.venue_phone || '',
          venueContactEmail: extra.venue_email || '',
          parkingNotes: s.parking_arrangements || '',
          hospitalityNotes: extra.hospitality || '',
          status: extra.stop_status || (s.status === 'Active' ? 'confirmed' : (s.status === 'Embargoed' ? 'advancing' : 'advancing')),
          advancingDone: extra.advancing_done ?? true,
          merchCutVenuePct: extra.merchCutVenuePct ?? 0
        };

        if (!stopsByTourId.has(tourId)) {
          stopsByTourId.set(tourId, []);
        }
        stopsByTourId.get(tourId)!.push(stop);
      }
    }

    // Merge extracted stops and statuses into target tours or instantiate newly discovered tours
    stopsByTourId.forEach((extractedStops, tourId) => {
      let tour = targetToursList.find(t => t.id === tourId);
      const meta = tourMetaMap.get(tourId);

      if (isExcludedTourPackage({ id: tourId, title: meta?.tourTitle, headlinerClientName: meta?.headliner })) {
        return;
      }

      if (!tour && meta) {
        // Instantiate new TourPackageRecord dynamically from Supabase shows
        tour = {
          id: tourId,
          title: meta.tourTitle || 'Headline Tour 2026',
          headlinerClientName: meta.headliner || 'Headliner Band',
          publicationStatus: meta.publicationStatus || 'public_announced',
          embargoUntilDate: meta.embargoUntilDate || new Date().toISOString().slice(0, 16),
          status: meta.status || 'ACTIVE',
          organizer_promoter_id: meta.organizerPromoterId,
          creator_id: meta.creatorId,
          tour_manager_id: meta.tourManagerId,
          lineup_band_ids: meta.lineupBandIds || [],
          bands: [
            {
              id: `pkg-b-${tourId}-1`,
              bandId: meta.lineupBandIds?.[0],
              name: meta.headliner || 'Headliner Band',
              role: 'headliner',
              setMinutes: 60,
              guarantee: 2500,
              guaranteeType: 'percentage',
              percentageSplit: 60,
              contactName: 'Tour Director',
              contactPhone: '',
              contactEmail: '',
              sharedGearNotes: 'Provides full stage backline.',
              membersCount: 4,
              avatarColor: 'from-amber-600 to-yellow-950',
              city: 'USA'
            }
          ],
          stops: [],
          vehicles: [...DEFAULT_SEED_VEHICLES],
          backlineConfig: { ...DEFAULT_BACKLINE_CONFIG },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        targetToursList.unshift(tour);
      }

      if (tour) {
        const existingStopIds = new Set(tour.stops.map(st => st.id));
        const newStops = [...tour.stops];
        for (const es of extractedStops) {
          if (!existingStopIds.has(es.id)) {
            newStops.push(es);
            existingStopIds.add(es.id);
          } else {
            // Update in-place while preserving locally scouted/assigned venue names if DB show contains placeholder '?' or 'Venue'
            const idx = newStops.findIndex(st => st.id === es.id);
            if (idx >= 0) {
              const existing = newStops[idx];
              const isDbPlaceholder = !es.venueName || es.venueName === '?' || es.venueName === 'Venue' || es.venueName === 'TBD';
              const finalVenueName = isDbPlaceholder && existing.venueName && existing.venueName !== '?' ? existing.venueName : es.venueName;
              newStops[idx] = { ...existing, ...es, venueName: finalVenueName };
            }
          }
        }
        // Sort stops by date
        newStops.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        tour.stops = newStops;

        if (meta?.publicationStatus) {
          tour.publicationStatus = meta.publicationStatus;
        }
        if (meta?.embargoUntilDate) {
          tour.embargoUntilDate = meta.embargoUntilDate;
        }
      }
    });

    // Purge any community or legacy mock seed tours from targetToursList and memoryTours
    for (let i = targetToursList.length - 1; i >= 0; i--) {
      if (isExcludedTourPackage(targetToursList[i])) {
        targetToursList.splice(i, 1);
      }
    }
    this.memoryTours = this.memoryTours.filter(t => !isExcludedTourPackage(t));

    this.saveToLocal();
    this.notifyChanges();
  }

  private async syncToCloud(tour: TourPackageRecord) {
    if (isExcludedTourPackage(tour)) return;

    const isPublished = tour.publicationStatus === 'public_announced';
    const isEmbargoed = tour.publicationStatus === 'embargoed_private';

    // 1. Push to server persistent API endpoint
    try {
      const token = await getSupabaseAccessToken();
      if (token) {
        authFetch('/api/tour-packages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tour })
        }).catch(() => {});
      }
    } catch (_) {}

    // 2. Sync all stops directly to Supabase `shows` table with embargo & publication flags
    try {
      if (Array.isArray(tour.stops) && tour.stops.length > 0) {
        const { data: sessionData } = await supabase.auth.getSession();
        const sessionUserId = sessionData?.session?.user?.id || localStorage.getItem('nexus_auth_user_id') || '';
        let sharedTourFlyerUrl = '';
        if (typeof (tour as any).flyerUrl === 'string' && (tour as any).flyerUrl.trim()) {
          const uploaded = await ensureShowFlyerUploaded({ id: tour.id, name: tour.title, flyer_url: (tour as any).flyerUrl }, sessionUserId || tour.id);
          sharedTourFlyerUrl = typeof uploaded?.flyer_url === 'string' && !uploaded.flyer_url.startsWith('data:') ? uploaded.flyer_url : '';
        }

        for (const stop of tour.stops) {
          const hexId = (stop.id || '').replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 32);
          const stopUuid = hexId.slice(0, 8) + '-' + hexId.slice(8, 12) + '-4' + hexId.slice(13, 16) + '-a' + hexId.slice(17, 20) + '-' + hexId.slice(20, 32);

          const showRecord: Record<string, any> = {
            id: stopUuid,
            ...(sessionUserId ? { creator_id: sessionUserId } : {}),
            show_name: `${tour.title} - ${stop.city || 'Tour Stop'}`,
            headliner: tour.headlinerClientName || 'Headliner Band',
            date: stop.date,
            show_date: stop.date,
            venue_name: stop.venueName || 'Venue',
            venue: stop.venueName || 'Venue',
            city: stop.city || 'Tour City',
            state_province: stop.state || 'USA',
            country: 'USA',
            guarantee_amount: stop.grossDeal || 2000,
            doors_time: stop.doorsTime || '19:00',
            set_time: stop.showStartTime || '20:00',
            promoter_contact: stop.venueContactName || '',
            parking_arrangements: stop.parkingNotes || '',
            status: 'Active',
            is_managed_client_booking: true,
            ...(sharedTourFlyerUrl ? { flyer_url: sharedTourFlyerUrl } : {}),
            additional_notes: JSON.stringify({
              tour_id: tour.id,
              tour_title: tour.title,
              tour_status: tour.status || 'ACTIVE',
              ...(tour.organizer_promoter_id ? { organizer_promoter_id: tour.organizer_promoter_id } : {}),
              ...((tour.creator_id || sessionUserId) ? { creator_id: tour.creator_id || sessionUserId } : {}),
              ...(tour.tour_manager_id ? { tour_manager_id: tour.tour_manager_id } : {}),
              lineup_band_ids: deriveLineupBandIds(tour.bands, tour.lineup_band_ids),
              stop_id: stop.id,
              load_in_time: stop.loadInTime,
              soundcheck_time: stop.soundcheckTime,
              curfew_time: stop.curfewTime,
              hospitality: stop.hospitalityNotes,
              venue_email: stop.venueContactEmail,
              venue_phone: stop.venueContactPhone,
              stop_status: stop.status,
              publication_status: tour.publicationStatus,
              is_published: isPublished,
              embargo_until_date: tour.embargoUntilDate
            }),
            support_lineup: Array.isArray(tour.bands) ? tour.bands.map(b => b.name).join(', ') : ''
          };

          await supabase.from('shows').upsert(showRecord, { onConflict: 'id' });
        }
        invalidateSupabaseQueryCache('shows:');
      }
    } catch (_) {}

    // 3. Attempt direct Supabase tour_packages table upsert
    try {
      const lineupIds = deriveLineupBandIds(tour.bands, tour.lineup_band_ids);
      const enrichedTour: TourPackageRecord = {
        ...tour,
        status: normalizeTourStatus(tour.status),
        lineup_band_ids: lineupIds,
      };
      const fullPayload: Record<string, any> = {
        id: enrichedTour.id,
        title: enrichedTour.title,
        headliner_client_name: enrichedTour.headlinerClientName,
        publication_status: enrichedTour.publicationStatus,
        embargo_until_date: enrichedTour.embargoUntilDate,
        status: enrichedTour.status,
        ...(enrichedTour.organizer_promoter_id ? { organizer_promoter_id: enrichedTour.organizer_promoter_id } : {}),
        ...(enrichedTour.creator_id ? { creator_id: enrichedTour.creator_id } : {}),
        ...(enrichedTour.tour_manager_id ? { tour_manager_id: enrichedTour.tour_manager_id } : {}),
        lineup_band_ids: lineupIds,
        bands: enrichedTour.bands,
        stops: enrichedTour.stops,
        vehicles: enrichedTour.vehicles,
        backline_config: enrichedTour.backlineConfig,
        data: enrichedTour,
        payload: enrichedTour,
        updated_at: enrichedTour.updatedAt || new Date().toISOString()
      };
      if (enrichedTour.routeConfig) {
        fullPayload.route_config = enrichedTour.routeConfig;
        fullPayload.tour_shape = enrichedTour.routeConfig.tourShape;
        fullPayload.start_city = enrichedTour.routeConfig.startCity;
        fullPayload.fly_out_city = enrichedTour.routeConfig.flyOutCity;
        fullPayload.ideal_min_miles = enrichedTour.routeConfig.idealMinMiles;
        fullPayload.ideal_max_miles = enrichedTour.routeConfig.idealMaxMiles;
        fullPayload.ceiling_miles = enrichedTour.routeConfig.ceilingMiles;
        fullPayload.off_day_policy = enrichedTour.routeConfig.offDayPolicy;
        fullPayload.must_visit_cities = enrichedTour.routeConfig.mustVisitCities;
      }

      const { error } = await supabase
        .from('tour_packages')
        .upsert(fullPayload, { onConflict: 'id' });

      if (error) {
        await supabase
          .from('tour_packages')
          .upsert({
            id: enrichedTour.id,
            title: enrichedTour.title,
            headliner_client_name: enrichedTour.headlinerClientName,
            publication_status: enrichedTour.publicationStatus,
            embargo_until_date: enrichedTour.embargoUntilDate,
            bands: enrichedTour.bands,
            stops: enrichedTour.stops,
            vehicles: enrichedTour.vehicles,
            backline_config: enrichedTour.backlineConfig,
            data: enrichedTour,
            payload: enrichedTour,
            updated_at: enrichedTour.updatedAt || new Date().toISOString()
          }, { onConflict: 'id' });
      }
    } catch (_) {}

    // 4. Notify app to retroactively refresh shows state across all feeds
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shows_updated_from_tour_manager', {
        detail: { tour, stops: tour.stops }
      }));
    }
  }

  private async deleteFromCloud(tourId: string) {
    try {
      const token = await getSupabaseAccessToken();
      if (token) {
        authFetch(`/api/tour-packages/${tourId}`, { method: 'DELETE' }).catch(() => {});
      }
      await supabase.from('tour_packages').delete().eq('id', tourId);
    } catch (_) {}
  }

  public subscribeToTourRealtime(
    tourId: string | null | undefined,
    onRemoteChange?: (payload: any) => void
  ): () => void {
    const cleanTourId = normalizeScopeId(tourId);
    if (!cleanTourId || !supabase) return () => {};

    const channelName = `staged_tours_${cleanTourId}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tour_packages',
          filter: `id=eq.${cleanTourId}`,
        },
        (payload: any) => {
          try {
            if (payload?.eventType === 'DELETE') {
              const removedId = String(payload?.old?.id || cleanTourId);
              this.memoryTours = this.memoryTours.filter((t) => t.id !== removedId);
              if (this.activeTourId === removedId) {
                this.activeTourId = this.memoryTours[0]?.id || '';
              }
              this.saveToLocal();
              this.notifyChanges();
              onRemoteChange?.(payload);
              return;
            }
            if (payload?.new) {
              const incoming = this.normalizeTour(payload.new);
              if (isExcludedTourPackage(incoming)) return;
              const existingIdx = this.memoryTours.findIndex((t) => t.id === incoming.id);
              if (existingIdx >= 0) {
                const localTime = new Date(this.memoryTours[existingIdx].updatedAt || 0).getTime();
                const remoteTime = new Date(incoming.updatedAt || 0).getTime();
                if (remoteTime >= localTime) {
                  this.memoryTours[existingIdx] = incoming;
                }
              } else {
                this.memoryTours.unshift(incoming);
              }
              this.saveToLocal();
              this.notifyChanges();
              onRemoteChange?.(payload);
            }
          } catch (err) {
            console.warn('[tourPackageManager] Realtime staged_tours update error:', err);
          }
        }
      )
      .on('broadcast', { event: 'tour_updated' }, (payload: any) => {
        void this.pullFromCloud()
          .then(() => onRemoteChange?.(payload))
          .catch(() => {});
      })
      .subscribe();

    return () => {
      try {
        supabase.removeChannel(channel);
      } catch (_) {}
    };
  }

  public subscribeToPromoterToursRealtime(
    promoterId: string | null | undefined,
    onRemoteChange?: () => void
  ): () => void {
    const cleanPromoterId = normalizeScopeId(promoterId);
    if (!cleanPromoterId || !supabase) return () => {};

    const channel = supabase
      .channel(`staged_tours_promoter_${cleanPromoterId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tour_packages',
          filter: `organizer_promoter_id=eq.${cleanPromoterId}`,
        },
        (payload: any) => {
          try {
            if (payload?.eventType === 'DELETE') {
              const removedId = String(payload?.old?.id || '');
              if (removedId) {
                this.memoryTours = this.memoryTours.filter((t) => t.id !== removedId);
                this.saveToLocal();
                this.notifyChanges();
                onRemoteChange?.();
              }
              return;
            }
            if (payload?.new) {
              const incoming = this.normalizeTour(payload.new);
              if (isExcludedTourPackage(incoming)) return;
              const idx = this.memoryTours.findIndex((t) => t.id === incoming.id);
              if (idx >= 0) {
                this.memoryTours[idx] = incoming;
              } else {
                this.memoryTours.unshift(incoming);
              }
              this.saveToLocal();
              this.notifyChanges();
              onRemoteChange?.();
            }
          } catch (_) {}
        }
      )
      .subscribe();

    return () => {
      try {
        supabase.removeChannel(channel);
      } catch (_) {}
    };
  }

  private saveToLocal() {
    const scopeId = this.resolveScopeUserId();
    const allToursKey = scopedKey(LOCAL_STORAGE_KEY_ALL_TOURS_BASE, scopeId);
    const activeTourKey = scopedKey(LOCAL_STORAGE_KEY_ACTIVE_TOUR_ID_BASE, scopeId);
    if (!allToursKey || !activeTourKey) return;
    try {
      localStorage.setItem(allToursKey, JSON.stringify(this.memoryTours));
      localStorage.setItem(activeTourKey, this.activeTourId);
    } catch {}
  }

  private notifyChanges() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tour_manager_packages_updated', {
        detail: {
          tours: this.memoryTours,
          activeTourId: this.activeTourId
        }
      }));
    }
  }
}

export const tourPackageManager = new TourPackageManagerService();
