import { describe, it, expect, beforeEach } from 'vitest';
import {
  useSessionStore,
  sanitizePlaceholderFields,
} from '../store/useSessionStore';
import {
  useShowsStore,
  selectPublicAnnouncedShows,
  attachLegacyShowsBridges,
} from '../store/useShowsStore';
import {
  useNotificationStore,
  attachLegacyNotificationBridges,
} from '../store/useNotificationStore';
import { getRoleAccentTheme } from '../components/social/player/useSceneRadioPlayer';

describe('Phase 2A Zustand Stores & Guardrails', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.getState().logout();
    useShowsStore.setState({
      workspaceShows: [],
      publicShows: [],
      publicShowsLoading: false,
      publicShowsError: null,
      showsRevision: 0,
      lastInvalidationReason: null,
    });
    useNotificationStore.setState({
      toast: null,
      items: [],
      activeUserStorageKey: null,
      lastAllReadAt: 0,
      lastAllReadScopeKey: null,
    });
  });

  describe('useSessionStore hydration & placeholder guardrails', () => {
    it('prevents placeholder strings like "My Record Label" from overwriting real hydrated values during remote/IDB merges', () => {
      const existing = {
        id: 'u-1',
        name: 'Miguel Medina',
        label_company_name: 'Apex Brutality Records',
        label_metadata: {
          label_company_name: 'Apex Brutality Records',
        },
      };
      const sanitized = sanitizePlaceholderFields(
        {
          label_company_name: 'My Record Label',
          name: 'New User',
          label_metadata: {
            label_company_name: 'Pro Label',
          },
        },
        existing
      );

      expect(sanitized.label_company_name).toBe('Apex Brutality Records');
      expect(sanitized.name).toBe('Miguel Medina');
      expect((sanitized.label_metadata as any).label_company_name).toBe('Apex Brutality Records');
    });

    it('allows explicit user-initiated patchUserProfile edits to change or intentionally clear fields', () => {
      useSessionStore.getState().loginSession({
        id: 'u-1',
        name: 'Miguel Medina',
        email: 'miguel@example.com',
        role: 'owner',
        active_workspace: 'label',
        label_company_name: 'Apex Brutality Records',
      } as any);

      // Explicit user edit intentionally clearing label_company_name must NOT be blocked
      useSessionStore.getState().patchUserProfile({ label_company_name: '' });
      expect(useSessionStore.getState().userProfile?.label_company_name).toBe('');

      // Explicit user edit setting custom text must succeed
      useSessionStore.getState().patchUserProfile({ label_company_name: 'My Record Label' });
      expect(useSessionStore.getState().userProfile?.label_company_name).toBe('My Record Label');
    });

    it('resets hydrationStatus to cold on logout() and blocks stale in-flight remote/IDB writes', () => {
      useSessionStore.getState().loginSession({
        id: 'u-42',
        name: 'Brutal Artist',
        email: 'artist@example.com',
        role: 'owner',
        active_workspace: 'band',
        label_company_name: 'Obsidian Records',
      } as any);

      const capturedEpoch = useSessionStore.getState().sessionEpoch;
      expect(useSessionStore.getState().hydrationStatus).toBe('local');
      expect(useSessionStore.getState().isLoggedOut).toBe(false);

      // User logs out while a remote profile/label fetch is still in flight
      useSessionStore.getState().logout();

      expect(useSessionStore.getState().isLoggedOut).toBe(true);
      expect(useSessionStore.getState().hydrationStatus).toBe('cold');
      expect(useSessionStore.getState().userProfile).toBeNull();
      expect(useSessionStore.getState().sessionEpoch).toBeGreaterThan(capturedEpoch);

      // Stale in-flight remote merge must be rejected
      const remoteWritten = useSessionStore.getState().mergeRemoteProfile(
        { id: 'u-42', name: 'Stale Write', label_company_name: 'Stale Label' },
        'label_hydration',
        capturedEpoch
      );
      const idbWritten = useSessionStore.getState().mergeIdbSnapshot(
        { id: 'u-42', name: 'Stale IDB' },
        capturedEpoch
      );

      expect(remoteWritten).toBe(false);
      expect(idbWritten).toBe(false);
      expect(useSessionStore.getState().userProfile).toBeNull();
      expect(useSessionStore.getState().hydrationStatus).toBe('cold');
    });

    it('preserves dynamic workspace accent colors across all 6 workspaces for Scene Radio', () => {
      useSessionStore.getState().loginSession({
        id: 'u-accents',
        name: 'Multi-Portal User',
        email: 'multi@example.com',
        role: 'owner',
        active_workspace: 'industry_pro',
      } as any);

      const expectedHex: Record<string, string> = {
        band: '#39ff14',
        promoter: '#facc15',
        label: '#f97316',
        creative: '#ec4899',
        fan_only: '#22d3ee',
        industry_pro: '#a855f7',
      };

      for (const [workspace, hex] of Object.entries(expectedHex)) {
        useSessionStore.getState().switchWorkspace(workspace as any);
        const state = useSessionStore.getState();
        const theme = getRoleAccentTheme(
          state.activeWorkspace,
          state.userProfile?.active_workspace,
          state.userProfile?.account_type
        );
        expect(theme.accentHex).toBe(hex);
      }
    });
  });

  describe('useShowsStore public community shows & embargo gating', () => {
    it('keeps community shows public by default while excluding embargoed/private stops from public views', () => {
      const publicShow = {
        id: 'sh_public_1',
        venue: 'Reggies Rock Club',
        city: 'Chicago',
        date: '2026-12-30',
        status: 'Active',
        is_published: true,
      } as any;

      const embargoedShow = {
        id: 'sh_embargo_1',
        venue: 'Secret Club',
        city: 'Austin',
        date: '2027-01-15',
        status: 'Embargoed',
        is_published: false,
        publication_status: 'embargoed_private',
      } as any;

      useShowsStore.getState().setWorkspaceShows([publicShow, embargoedShow]);
      const publicOnly = selectPublicAnnouncedShows(useShowsStore.getState().workspaceShows);

      expect(publicOnly.map((s) => s.id)).toEqual(['sh_public_1']);
      expect(useShowsStore.getState().workspaceShows).toHaveLength(2);
    });

    it('updates show publication status via applyTourPackageUpdate and strips newly embargoed stops from publicShows', () => {
      const show = {
        id: 'stop-1',
        venue: 'Subterranean',
        city: 'Chicago',
        date: '2026-12-31',
        status: 'Active',
        is_published: true,
        additional_notes: JSON.stringify({ tour_id: 'tour-99' }),
      } as any;

      useShowsStore.setState({
        workspaceShows: [show],
        publicShows: [show],
      });

      useShowsStore.getState().applyTourPackageUpdate({
        tour: {
          id: 'tour-99',
          title: 'Winter Onslaught',
          publicationStatus: 'embargoed_private',
          embargoUntilDate: '2027-02-01',
          stops: [],
        },
      });

      const updatedShow = useShowsStore.getState().workspaceShows[0] as any;
      expect(updatedShow.status).toBe('Embargoed');
      expect(updatedShow.publication_status).toBe('embargoed_private');
      expect(useShowsStore.getState().publicShows).toHaveLength(0);
      expect(useShowsStore.getState().showsRevision).toBe(1);
    });
  });

  describe('useNotificationStore & legacy CustomEvent bridges', () => {
    it('routes legacy CustomEvent dispatches into Zustand stores cleanly', () => {
      const bus = new EventTarget();
      attachLegacyNotificationBridges(bus);
      attachLegacyShowsBridges(bus);

      bus.dispatchEvent(
        new CustomEvent('nexus_core_toast', {
          detail: { message: 'Bridge Toast Works', type: 'error' },
        })
      );
      expect(useNotificationStore.getState().toast?.message).toBe('Bridge Toast Works');
      expect(useNotificationStore.getState().toast?.type).toBe('error');

      bus.dispatchEvent(
        new CustomEvent('nexus_add_notification', {
          detail: { title: 'Forum Reply', message: 'Check this riff', type: 'comment' },
        })
      );
      expect(useNotificationStore.getState().items).toHaveLength(1);
      expect((useNotificationStore.getState().items[0] as any).title).toBe('Forum Reply');
      expect(useNotificationStore.getState().items[0].message).toBe('Check this riff');

      bus.dispatchEvent(new CustomEvent('nexus_all_read'));
      expect(useNotificationStore.getState().items[0].is_read).toBe(true);

      const revBefore = useShowsStore.getState().showsRevision;
      bus.dispatchEvent(new CustomEvent('COMMUNITY_SHOWS_UPDATED'));
      expect(useShowsStore.getState().showsRevision).toBe(revBefore + 1);
    });
  });
});
