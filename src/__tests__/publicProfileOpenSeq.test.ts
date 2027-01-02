import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useModalStore } from '../store/useModalStore';

describe('Public profile monotonic seq & Community Bands scroll restoration', () => {
  it('increments publicProfileRequest.seq monotonically across consume and closeAllModals', () => {
    const startSeq = useModalStore.getState().publicProfileSeq;

    useModalStore.getState().openPublicProfile({ profile: { id: 'band-1', name: 'Jungle Rot' } });
    const req1 = useModalStore.getState().publicProfileRequest;
    expect(req1?.seq).toBe(startSeq + 1);

    // Simulates UniversalSocialFeed consuming the first profile open
    useModalStore.getState().consumePublicProfileRequest();
    expect(useModalStore.getState().publicProfileRequest).toBeNull();
    expect(useModalStore.getState().publicProfileSeq).toBe(startSeq + 1);

    // Second single click must NOT reset seq back to 1
    useModalStore.getState().openPublicProfile({ profile: { id: 'band-2', name: 'Exhumed' } });
    const req2 = useModalStore.getState().publicProfileRequest;
    expect(req2?.seq).toBe(startSeq + 2);
    expect(req2!.seq).toBeGreaterThan(req1!.seq);

    // closeAllModals must clear the pending request without resetting the sequence counter
    useModalStore.getState().closeAllModals();
    expect(useModalStore.getState().publicProfileRequest).toBeNull();
    expect(useModalStore.getState().publicProfileSeq).toBe(startSeq + 2);

    // Third single click after closeAllModals still produces a strictly higher seq
    useModalStore.getState().openPublicProfile({ profile: { id: 'band-3', name: 'Virulent Excision' } });
    const req3 = useModalStore.getState().publicProfileRequest;
    expect(req3?.seq).toBe(startSeq + 3);
    expect(req3!.seq).toBeGreaterThan(req2!.seq);

    // Passing null clears the request without resetting the sequence counter
    useModalStore.getState().openPublicProfile(null);
    expect(useModalStore.getState().publicProfileRequest).toBeNull();
    expect(useModalStore.getState().publicProfileSeq).toBe(startSeq + 3);

    useModalStore.getState().openPublicProfile({ profile: { id: 'band-4', name: 'Immortal' } });
    const req4 = useModalStore.getState().publicProfileRequest;
    expect(req4?.seq).toBe(startSeq + 4);

    useModalStore.getState().consumePublicProfileRequest();
  });

  it('deduplicates UniversalSocialFeed profile opens strictly by seq without blind 300ms time lock', () => {
    const feedPath = path.resolve(process.cwd(), 'src/components/social/UniversalSocialFeed.tsx');
    const source = fs.readFileSync(feedPath, 'utf8');

    expect(source).not.toContain('__isOpeningProfileModal');
    expect(source).toContain('__lastOpenedPublicProfileSeq');
    expect(source).toContain('publicProfileRequest.seq === lastHandledPublicProfileSeqRef.current');
  });

  it('opens public profile before closing CommunityBandCuratorModal and restores list scroll position', () => {
    const modalPath = path.resolve(
      process.cwd(),
      'src/components/social/modals/CommunityBandCuratorModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    const openIdx = source.indexOf('useModalStore.getState().openPublicProfile({ profile: detailPayload });');
    expect(openIdx).toBeGreaterThan(-1);
    const snippetAfterOpen = source.slice(openIdx, openIdx + 200);
    expect(snippetAfterOpen).toContain('onClose();');

    expect(source).toContain('persistedBandsListScrollTop');
    expect(source).toContain('listScrollContainerRef');
    expect(source).toContain('useLayoutEffect');
    expect(source).toContain('captureListScrollTop');
    expect(source).toContain('resetListScrollTop');
  });
});
