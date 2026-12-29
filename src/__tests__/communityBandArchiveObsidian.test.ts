import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  isNetworkOrConnectivityError,
  enqueueOfflineAction,
  getOfflineQueue,
  saveOfflineQueue,
} from '../services/offlineSyncService';
import {
  COMMUNITY_BAND_DRAFT_KEY,
  buildOfflineUrlPrefill,
  clearCommunityBandDraft,
  findSimilarCommunityBands,
  getPendingSyncBandTokens,
  isBandPendingOfflineSync,
  loadCommunityBandDraft,
  parseBandSourceUrl,
  saveCommunityBandDraft,
  type CommunityBandDraft,
} from '../utils/bandProfileUtils';
import type { CommunityBandRecord } from '../lib/communityBands';

const makeBand = (overrides: Partial<CommunityBandRecord> = {}): CommunityBandRecord => ({
  id: 'band-1',
  name: 'Cryptopsy',
  genre: 'Technical Death Metal',
  country: 'Canada',
  city: 'Montreal',
  bio: 'Canadian technical death metal pioneers.',
  discography: [],
  lineup: [],
  created_at: new Date().toISOString(),
  verification_status: 'community_archive',
  ...overrides,
});

const makeDraft = (overrides: Partial<CommunityBandDraft> = {}): CommunityBandDraft => ({
  name: '',
  genre: 'Death Metal',
  microGenres: [],
  foundedYear: '',
  bandStatus: 'active',
  city: '',
  stateProvince: '',
  country: 'USA',
  recordLabel: '',
  bio: '',
  avatarUrl: '',
  coverUrl: '',
  spotifyUrl: '',
  bandcampUrl: '',
  metalArchivesUrl: '',
  youtubeUrl: '',
  lineup: [],
  albums: [],
  savedAt: new Date().toISOString(),
  ...overrides,
});

describe('Community Band Archive Editor (Obsidian 2.0 & Blackout Offline Queue)', () => {
  beforeEach(() => {
    saveOfflineQueue([]);
    clearCommunityBandDraft();
  });

  it('recognizes Supabase egress blackout and network errors as queueable offline writes', () => {
    expect(
      isNetworkOrConnectivityError({
        status: 402,
        code: 'exceed_cached_egress_quota',
        message: 'Supabase egress quota exceeded',
      })
    ).toBe(true);

    expect(
      isNetworkOrConnectivityError({
        code: 'EGRESS_CIRCUIT_BREAKER',
        message: 'Supabase egress circuit breaker active',
      })
    ).toBe(true);

    expect(
      isNetworkOrConnectivityError({
        message: 'Failed to fetch',
      })
    ).toBe(true);
  });

  it('queues community band and release upserts offline and flags matching bands as pending sync', () => {
    enqueueOfflineAction({
      id: 'offline-band-1',
      table: 'bands',
      action: 'upsert',
      payload: { id: 'community-band-blackout-1', name: 'Obsidian Rift', genre: 'Death Metal' },
      eqFilters: [],
      timestamp: new Date().toISOString(),
    });

    enqueueOfflineAction({
      id: 'offline-release-1',
      table: 'releases',
      action: 'upsert',
      payload: {
        id: 'rel-blackout-1',
        band_id: 'band-with-release-only',
        title: 'Demo 2026',
        release_year: 2026,
      },
      eqFilters: [],
      timestamp: new Date().toISOString(),
    });

    const queue = getOfflineQueue();
    expect(queue.some((q) => q.table === 'bands' && q.payload?.id === 'community-band-blackout-1')).toBe(
      true
    );
    expect(queue.some((q) => q.table === 'releases' && q.payload?.id === 'rel-blackout-1')).toBe(true);

    const pendingTokens = getPendingSyncBandTokens();
    expect(
      isBandPendingOfflineSync({ id: 'community-band-blackout-1', name: 'Obsidian Rift' }, pendingTokens)
    ).toBe(true);
    expect(
      isBandPendingOfflineSync({ id: 'band-with-release-only', name: 'Other Band' }, pendingTokens)
    ).toBe(true);
    expect(isBandPendingOfflineSync({ id: 'synced-band', name: 'Synced Band' }, pendingTokens)).toBe(false);
  });

  it('detects exact, normalized, and similar duplicate bands with country boost and excludeBandId', () => {
    const existing: CommunityBandRecord[] = [
      makeBand({ id: 'b-1', name: 'The Black Dahlia Murder', country: 'USA' }),
      makeBand({ id: 'b-2', name: 'Dying Fetus', country: 'USA' }),
      makeBand({ id: 'b-3', name: 'Dying Fetus', country: 'Germany' }),
      makeBand({ id: 'b-4', name: 'Suffocation', country: 'USA' }),
    ];

    const normMatches = findSimilarCommunityBands('Black Dahlia Murder!', 'USA', existing);
    expect(normMatches[0]?.band.id).toBe('b-1');
    expect(normMatches[0]?.reason).toBe('Same name & country');

    const countryMatches = findSimilarCommunityBands('Dying Fetus', 'Germany', existing);
    expect(countryMatches[0]?.band.id).toBe('b-3');
    expect(countryMatches[0]?.reason).toBe('Same name & country');

    const fuzzyMatches = findSimilarCommunityBands('Suffocaton', 'USA', existing);
    expect(fuzzyMatches.some((m) => m.band.id === 'b-4' && m.reason === 'Similar name')).toBe(true);

    const excluded = findSimilarCommunityBands('Suffocation', 'USA', existing, 'b-4');
    expect(excluded.some((m) => m.band.id === 'b-4')).toBe(false);
  });

  it('auto-saves meaningful drafts locally, ignores empty drafts, and strips oversized inline base64 images', () => {
    expect(saveCommunityBandDraft(makeDraft())).toBe(false);
    expect(loadCommunityBandDraft()).toBeNull();

    const giantBase64 = `data:image/png;base64,${'A'.repeat(160_000)}`;
    const saved = saveCommunityBandDraft(
      makeDraft({
        name: 'Tomb Mold',
        city: 'Toronto',
        country: 'Canada',
        avatarUrl: giantBase64,
        coverUrl: 'https://example.com/banner.jpg',
      })
    );
    expect(saved).toBe(true);
    expect(localStorage.getItem(COMMUNITY_BAND_DRAFT_KEY)).toBeTruthy();

    const restored = loadCommunityBandDraft();
    expect(restored?.name).toBe('Tomb Mold');
    expect(restored?.city).toBe('Toronto');
    expect(restored?.avatarUrl).toBe('');
    expect(restored?.coverUrl).toBe('https://example.com/banner.jpg');

    clearCommunityBandDraft();
    expect(loadCommunityBandDraft()).toBeNull();
  });

  it('parses Metal-Archives and Bandcamp URLs for offline-safe prefill and ignores invalid URLs', () => {
    const maParsed = parseBandSourceUrl('https://www.metal-archives.com/bands/Dying_Fetus/75');
    expect(maParsed?.source).toBe('metal-archives');
    expect(maParsed?.extractedName).toBe('Dying Fetus');
    expect(maParsed?.metalArchivesUrl).toContain('metal-archives.com/bands/Dying_Fetus/75');

    const maPrefill = buildOfflineUrlPrefill('https://www.metal-archives.com/bands/Dying_Fetus/75');
    expect(maPrefill?.name).toBe('Dying Fetus');
    expect(maPrefill?.metalArchivesUrl).toContain('metal-archives.com');

    const bcParsed = parseBandSourceUrl('gorguts.bandcamp.com/album/obscura');
    expect(bcParsed?.source).toBe('bandcamp');
    expect(bcParsed?.extractedName).toBe('Gorguts');
    expect(bcParsed?.bandcampUrl).toBe('https://gorguts.bandcamp.com');

    expect(parseBandSourceUrl('https://example.com/random')).toBeNull();
    expect(buildOfflineUrlPrefill('not-a-band-url')).toBeNull();
  });

  it('uses Obsidian 2.0 surfaces, canonical accents, duplicate guard, draft resume, URL auto-fill, curation filters, and claims view', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/CommunityBandCuratorModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    // Canonical workspace theming & Obsidian 2.0 matte hierarchy
    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');

    // Clean 3-tab accessible switcher & live readiness meter
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('editorReadiness');

    // Blackout-resilient HTTPS Image URL toggle
    expect(source).toContain('showImageUrlInputs');
    expect(source).toContain('Image URLs');

    // Duplicate guard on create
    expect(source).toContain('findSimilarCommunityBands');
    expect(source).toContain('Possible duplicate archive found');
    expect(source).toContain('Open Existing');

    // Auto-saved drafts & pending-sync indicators
    expect(source).toContain('Resume Draft');
    expect(source).toContain('Draft saved');
    expect(source).toContain('Pending sync');
    expect(source).toContain('Pending Sync');

    // Metal-Archives / Bandcamp URL Auto-Fill
    expect(source).toContain('Auto-Fill from URL');
    expect(source).toContain('buildOfflineUrlPrefill');

    // Quick "Needs Info" curation filters & one-tap focus actions
    expect(source).toContain('Needs Info');
    expect(source).toContain('Needs Logo');
    expect(source).toContain('Needs Bio');
    expect(source).toContain('Needs Lineup');
    expect(source).toContain('Needs Releases');
    expect(source).toContain('+ Logo');
    expect(source).toContain('+ Bio');
    expect(source).toContain('+ Lineup');
    expect(source).toContain('+ Releases');

    // Obsidian 2.0 Pending Band Claims view
    expect(source).toContain('Pending Band Claims');
    expect(source).toContain('Lineup slot binding');

    // Preserved anchor IDs and footer workflow
    expect(source).toContain('id="curator-band-bio"');
    expect(source).toContain('id="btn-import-discography-hub"');
    expect(source).toContain('Back to List');
    expect(source).toContain('Sync Status');
    expect(source).toContain('Create Archive');
    expect(source).toContain('Save Archive');

    // Legacy visual clutter & flashing dots removed
    expect(source).not.toContain('>SUPABASE<');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('animate-bounce');
    expect(source).not.toContain('animate-pulse');
  });

  it('upgrades BandClaimHandoverModal to Obsidian 2.0 with monogram fallback and canonical workspace accents', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/BandClaimHandoverModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');

    // Resilient monogram fallback replaces fragile Unsplash fallback
    expect(source).toContain('bandInitials');
    expect(source).toContain('referrerPolicy="no-referrer"');
    expect(source).not.toContain('images.unsplash.com');
    expect(source).not.toContain('shadow-[0_0_');

    // Core claim handover workflows preserved
    expect(source).toContain('Claim Roster Slot');
    expect(source).toContain('Claim Band Page');
    expect(source).toContain('Continue to Proof');
    expect(source).toContain('Submit Verification Claim');
    expect(source).toContain('Approve Slot');
  });

  it('upgrades MetalArchivesImportModal to Obsidian 2.0 with accessible tabs and preserved DOM anchors', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/MetalArchivesImportModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');

    // Accessible tablist & clean headers without legacy clutter
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).not.toContain('animate-spin-slow');
    expect(source).not.toContain('Live Sync + Vision OCR');
    expect(source).not.toContain('🌐');
    expect(source).not.toContain('🍎');

    // Preserved DOM IDs for scraper/import flows
    expect(source).toContain('id="metal_archives_modal_dialog"');
    expect(source).toContain('id="tab_search_url_btn"');
    expect(source).toContain('id="tab_direct_paste_btn"');
    expect(source).toContain('id="search_query_url_input"');
    expect(source).toContain('id="fetch_scrape_submit_btn"');
    expect(source).toContain('id="parse_pasted_text_btn"');
    expect(source).toContain('id="staged_preview_container"');
    expect(source).toContain('id="metal_archives_import_confirm_btn"');
  });

  it('upgrades EventsDirectoryModal to Obsidian 2.0 matte surfaces, canonical workspace accents, and accessible tabs', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/EventsDirectoryModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');

    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('referrerPolicy="no-referrer"');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('#00ffcc');

    // Preserved flyer test IDs & core tabs
    expect(source).toContain('show-card-flyer-bg');
    expect(source).toContain('archive-card-flyer-bg');
    expect(source).toContain('archive-tour-card-flyer-bg');
    expect(source).toContain('tour-card-flyer-bg');
    expect(source).toContain('Box Office');
    expect(source).toContain('Single Shows');
    expect(source).toContain('Tours');
    expect(source).toContain('Tickets & Resale');
    expect(source).toContain('Share & Earn');
    expect(source).toContain('Street Team');
    expect(source).toContain('Archives');
  });

  it('upgrades CreateCommunityShowModal to Obsidian 2.0 across Single Show and Tour Batch tabs with canonical accents', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/CreateCommunityShowModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');

    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('referrerPolicy="no-referrer"');
    expect(source).not.toContain('#090a0f');
    expect(source).not.toContain('#0d1017');
    expect(source).not.toContain('#0f131a');
    expect(source).not.toContain('h-1 w-full bg-gradient-to-r');
    expect(source).not.toContain('shadow-emerald-400/20');

    // Preserved core controls & batch workflows
    expect(source).toContain('Single Show');
    expect(source).toContain('Tour Dates (Batch)');
    expect(source).toContain('Paste JSON');
    expect(source).toContain('Quick-Paste Tour Dates');
    expect(source).toContain('Save & Create All');
  });

  it('upgrades EventCompanionModal to Obsidian 2.0 matte surfaces, canonical workspace accents, and accessible tabs', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/EventCompanionModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('border-white/[0.08]');

    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('aria-selected');
    expect(source).toContain('tabular-nums');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('#00ffcc');

    // Preserved Pit Wall & Companion anchors
    expect(source).toContain('id="venue-pit-wall-input"');
    expect(source).toContain('id="venue-pit-wall-send-btn"');
    expect(source).toContain('Access &amp; Tickets');
    expect(source).toContain('Lineup &amp; Setlists');
    expect(source).toContain('Venue Pit Wall');
  });

  it('upgrades BandBookingModal to Obsidian 2.0 with ObsidianToggleSwitch, canonical accents, and Rules-of-Hooks safety', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/BandBookingModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('ObsidianToggleSwitch');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('border-white/[0.08]');

    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('aria-selected');
    expect(source).toContain('referrerPolicy="no-referrer"');
    expect(source).toContain('tabular-nums');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('from-emerald-500 via-cyan-500 to-rose-500');

    // Rules-of-Hooks invariant: no React hook call after early `if (!isOpen) return null;`
    const earlyReturnIdx = source.indexOf('if (!isOpen) return null;');
    expect(earlyReturnIdx).toBeGreaterThan(-1);
    const afterEarlyReturn = source.slice(earlyReturnIdx);
    expect(afterEarlyReturn).not.toMatch(/\buse(State|Effect|Memo|Callback|Ref)\s*\(/);
  });

  it('upgrades MerchDropModal to Obsidian 2.0 matte surfaces and canonical accents without legacy glows', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/MerchDropModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('ObsidianToggleSwitch');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('tabular-nums');

    expect(source).not.toContain('#090a0f');
    expect(source).not.toContain('#0d0f17');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('from-rose-600 to-orange-600');
  });

  it('upgrades UploadClipModal to pure matte Obsidian 2.0 surfaces while preserving composer contracts', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/UploadClipModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('referrerPolicy="no-referrer"');
    expect(source).toContain('aria-pressed');

    expect(source).not.toContain('#090a0f');
    expect(source).not.toContain('#0d0f17');
    expect(source).not.toContain('#11131b');
    expect(source).not.toContain('#12151f');
    expect(source).not.toContain('#141720');
    expect(source).not.toContain('#161924');
    expect(source).not.toContain('#1d2230');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain("style={{ height: '210px' }}");
  });

  it('upgrades Band ShowsView to Obsidian 2.0 matte surfaces, canonical band accents, and accessible pipeline tabs', () => {
    const viewPath = path.resolve(
      process.cwd(),
      'src/components/portals/Band/ShowsView.tsx'
    );
    const source = fs.readFileSync(viewPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('#39ff14');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('aria-selected');
    expect(source).toContain('tabular-nums');

    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('bg-gradient-to-');
    expect(source).not.toContain('#000090');
    expect(source).not.toContain('#f9f90b');
    expect(source).not.toContain('calendar-pulse-border');

    // Preserved core sub-components & resize contracts
    expect(source).toContain('ShowsFilterHeader');
    expect(source).toContain('ShowsEmptyState');
    expect(source).toContain('ConfirmDialog');
  });

  it('upgrades Band BlackBookView to Obsidian 2.0 across directory, modals, and promoter drawer without legacy glows', () => {
    const viewPath = path.resolve(
      process.cwd(),
      'src/components/portals/Band/BlackBookView.tsx'
    );
    const source = fs.readFileSync(viewPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('data-obsidian-workspace={workspaceTheme.key}');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('#39ff14');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('aria-selected');
    expect(source).toContain('referrerPolicy="no-referrer"');
    expect(source).toContain('tabular-nums');

    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('bg-gradient-to-');
    expect(source).not.toContain('bg-[#primary]');
    expect(source).not.toContain('zinc-850');
    expect(source).not.toContain('zinc-750');
    expect(source).not.toContain('localStorage');

    // Preserved Batch 2 verification contracts
    expect(source).toContain('Queue Closure Report');
    expect(source).toContain('Ownership Verification Claim');
  });

  it('upgrades LeftProfileDrawer to Obsidian 2.0 with Rules-of-Hooks safety and preserved admin moderation gate', () => {
    const drawerPath = path.resolve(
      process.cwd(),
      'src/components/social/drawers/LeftProfileDrawer.tsx'
    );
    const source = fs.readFileSync(drawerPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('referrerPolicy="no-referrer"');

    // Rules-of-Hooks invariant: no hook after early `if (!leftDrawerOpen) return null;`
    const earlyReturnIdx = source.indexOf('if (!leftDrawerOpen) return null;');
    expect(earlyReturnIdx).toBeGreaterThan(-1);
    const afterEarlyReturn = source.slice(earlyReturnIdx);
    expect(afterEarlyReturn).not.toMatch(/\buse(State|Effect|Memo|Callback|Ref)\s*\(/);

    // Preserved admin moderation gate
    expect(source).toContain('isClientAdmin(userProfile) && onOpenAdminConsole');
    expect(source).toContain('Ban Control & Moderation');

    // Legacy tokens removed
    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('#030303');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('zinc-850');
    expect(source).not.toContain('zinc-750');
  });

  it('upgrades SettingsWorkspace to Obsidian 2.0 while preserving SettingsShell and neon-green hero frame', () => {
    const settingsPath = path.resolve(
      process.cwd(),
      'src/components/SettingsWorkspace.tsx'
    );
    const source = fs.readFileSync(settingsPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#111116');
    expect(source).toContain('neon-green-chase-border');
    expect(source).toContain('<SettingsShell');
    expect(source).toContain('useSessionStore');
    expect(source).toContain('useNotificationStore');

    expect(source).not.toContain('#090a0f');
    expect(source).not.toContain('#0e1017');
    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
  });

  it('upgrades LabelDashboardViewV2 to Obsidian 2.0 with accessible tabs and preserved orange hero frame', () => {
    const labelPath = path.resolve(
      process.cwd(),
      'src/components/portals/Label/LabelDashboardViewV2.tsx'
    );
    const source = fs.readFileSync(labelPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('orange-chase-border');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('aria-selected');

    expect(source).not.toContain('LabelSettingsDrawer');
    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('blur-[');
    expect(source).not.toContain('zinc-850');
    expect(source).not.toContain('zinc-805');
    expect(source).not.toContain('zinc-650');
  });

  it('upgrades CreativeDashboardViewV2 to Obsidian 2.0 with accessible tabs and zero legacy glow or #00ffcc tokens', () => {
    const creativePath = path.resolve(
      process.cwd(),
      'src/components/portals/Creative/CreativeDashboardViewV2.tsx'
    );
    const source = fs.readFileSync(creativePath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('aria-selected');

    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('drop-shadow-[0_0_');
    expect(source).not.toContain('blur-[');
  });

  it('upgrades PromoterDashboardViewV2 to Obsidian 2.0 with accessible tabs and preserved decoupled store contracts', () => {
    const promoterPath = path.resolve(
      process.cwd(),
      'src/components/portals/Promoter/PromoterDashboardViewV2.tsx'
    );
    const source = fs.readFileSync(promoterPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('#0a0a0d');
    expect(source).toContain('#0d0d11');
    expect(source).toContain('#111116');
    expect(source).toContain('border-white/[0.08]');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tab"');
    expect(source).toContain('aria-selected');
    expect(source).toContain("import PromoterOperationsEngine from './PromoterOperationsEngine'");
    expect(source).toContain('useSessionStore');
    expect(source).toContain('useShowsStore');
    expect(source).toContain('useNotificationStore');

    expect(source).not.toContain('PromoterPortalView');
    expect(source).not.toContain('#00ffcc');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('animate-ping');
    expect(source).not.toContain('shadow-[0_0_');
    expect(source).not.toContain('drop-shadow-[0_0_');
    expect(source).not.toContain('blur-[');
    expect(source).not.toContain('zinc-850');
  });
});




