import { describe, it, expect } from 'vitest';
import {
  MAX_CLIP_VIDEO_SIZE_BYTES,
  MAX_UPLOAD_SIZE_BYTES,
  guardAndPrepareUpload,
  guardAndPrepareVideoUpload,
} from '../../lib/uploadGuard';
import {
  isClipOwnedByActiveIdentity,
  normalizeClipsApiResponse,
  resolveClipIdentityScope,
} from '../../components/social/utils/clipsPersistenceService';

describe('Clips P0/P1/P2 Invariants', () => {
  describe('1. Video vs. non-video upload ceilings', () => {
    it('allows 12 MB video/mp4 under the 50 MB clip limit and rejects >50 MB videos', async () => {
      const twelveMbVideo = new Blob([new Uint8Array(12 * 1024 * 1024)], {
        type: 'video/mp4',
      });
      const okRes = await guardAndPrepareVideoUpload(twelveMbVideo, {
        bucketName: 'clips',
        pathOrToken: 'pit_clip.mp4',
        emitToast: false,
      });
      expect(okRes.ok).toBe(true);
      expect(okRes.byteSize).toBe(12 * 1024 * 1024);

      const oversizedVideo = new Blob([new Uint8Array(MAX_CLIP_VIDEO_SIZE_BYTES + 1024)], {
        type: 'video/mp4',
      });
      const rejectedRes = await guardAndPrepareVideoUpload(oversizedVideo, {
        bucketName: 'clips',
        pathOrToken: 'too_big.mp4',
        emitToast: false,
      });
      expect(rejectedRes.ok).toBe(false);
      expect(rejectedRes.payload).toBeNull();
      expect(rejectedRes.errorMessage).toMatch(/50 MB limit/i);
    });

    it('keeps MAX_UPLOAD_SIZE_BYTES at 5 MB and continues rejecting >5 MB non-video uploads', async () => {
      expect(MAX_UPLOAD_SIZE_BYTES).toBe(5 * 1024 * 1024);
      const oversizedDoc = new Blob([new Uint8Array(MAX_UPLOAD_SIZE_BYTES + 2048)], {
        type: 'application/pdf',
      });
      const res = await guardAndPrepareUpload(oversizedDoc, {
        bucketName: 'clips',
        pathOrToken: 'stage_plot.pdf',
        emitToast: false,
      });
      expect(res.ok).toBe(false);
      expect(res.errorMessage).toMatch(/5 MB limit/i);
    });
  });

  describe('2. GET /api/clips response normalization', () => {
    it('extracts arrays from { clips: [...] } and raw [...], and returns [] for invalid shapes', () => {
      const rowA = { id: 'clip-a', caption: 'Live set' };
      const rowB = { id: 'clip-b', caption: 'Soundcheck' };

      expect(normalizeClipsApiResponse({ clips: [rowA, rowB] })).toEqual([rowA, rowB]);
      expect(normalizeClipsApiResponse([rowA])).toEqual([rowA]);
      expect(normalizeClipsApiResponse(null)).toEqual([]);
      expect(normalizeClipsApiResponse({})).toEqual([]);
      expect(normalizeClipsApiResponse({ clips: 'not-an-array' })).toEqual([]);
    });
  });

  describe('3. Band vs. personal identity scoping & ownership', () => {
    it('tags band workspace uploads with band_id + workspace_type="band" and personal uploads with band_id=null', () => {
      const user = { id: 'user-abc', full_name: 'Alex Rivera', avatar_url: 'https://cdn.example.com/u.png' };
      const band = { id: 'band-99', name: 'Cryptic Hammer', avatar_url: 'https://cdn.example.com/b.png' };

      const bandScope = resolveClipIdentityScope(user, band, 'band');
      expect(bandScope.isBandWorkspace).toBe(true);
      expect(bandScope.bandId).toBe('band-99');
      expect(bandScope.workspaceType).toBe('band');
      expect(bandScope.creatorName).toBe('Cryptic Hammer');

      const personalScope = resolveClipIdentityScope(user, band, 'fan');
      expect(personalScope.isBandWorkspace).toBe(false);
      expect(personalScope.bandId).toBeNull();
      expect(personalScope.workspaceType).toBe('fan');
      expect(personalScope.creatorName).toBe('Alex Rivera');
    });

    it('matches ownership by active band_id or user_id without hardcoded Miguel/goregrind bypasses', () => {
      const user = { id: 'user-abc', email: 'fan@example.com' };
      const band = { id: 'band-99', name: 'Cryptic Hammer' };

      expect(
        isClipOwnedByActiveIdentity({ id: 'c10', band_id: 'band-99', user_id: 'someone-else' }, user, band, 'band')
      ).toBe(true);

      expect(
        isClipOwnedByActiveIdentity({ id: 'c11', user_id: 'user-abc' }, user, band, 'fan')
      ).toBe(true);

      // Must NOT grant ownership via hardcoded legacy owner IDs or emails
      expect(
        isClipOwnedByActiveIdentity(
          {
            id: 'c12',
            user_id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
            creator: 'miguel',
            email: 'goregrindsickness@gmail.com',
          },
          user,
          band,
          'band'
        )
      ).toBe(false);
    });
  });
});
